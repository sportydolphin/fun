import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { UnitsProvider } from '../../UnitsContext'
import { applyPlayCorrections, type WpblPlayCorrection } from '../playCorrections'
import type { WpblGame, WpblGamePlay } from '../types'

// The replay's screen, on the frozen 2026 season. The model under it is pinned by gameReplay.test.ts;
// this pins what the screen shows WHEN: nothing about the ending in the picker, the score behind the
// ball until the play is over, and "Final" on the last frame alone.

const DIR = join(__dirname, '..', '..', '..', 'archive')
const read = <T,>(f: string): T => JSON.parse(readFileSync(join(DIR, f), 'utf8'))
const games = read<WpblGame[]>('wpbl-2026/wpbl_games.json')
const plays = applyPlayCorrections(read<WpblGamePlay[]>('wpbl-2026/wpbl_game_plays.json'),
  read<WpblPlayCorrection[]>('wpbl-2026/wpbl_play_corrections.json'))
type Line = { game_id: string }
const batting = read<Line[]>('wpbl-2026/wpbl_batting_lines.json')
const pitching = read<Line[]>('wpbl-2026/wpbl_pitching_lines.json')
const players = read<unknown[]>('wpbl/wpbl_players.json')
const teams = read<unknown[]>('wpbl/wpbl_teams.json')

vi.mock('../api', async importOriginal => ({
  ...await importOriginal<typeof import('../api')>(),
  fetchWpblSchedule: async () => games,
  fetchWpblPlayLog: async () => plays,
  fetchWpblAllLines: async () => ({ batting, pitching }),
  fetchWpblAllPlayers: async () => players,
  fetchWpblTeams: async () => teams,
  fetchWpblGamePlays: async (id: string) => plays.filter(p => p.game_id === id).sort((a, b) => a.sequence - b.sequence),
  fetchWpblGameLines: async (id: string) => ({ batting: batting.filter(l => l.game_id === id), pitching: pitching.filter(l => l.game_id === id) }),
  fetchWpblGameTracking: async () => [],
  fetchWpblGameBalls: async () => [],
}))

const { default: AdminReplay } = await import('../replay/AdminReplay')

const moment = () => Number(screen.getByRole('slider', { name: 'Moment' }).getAttribute('aria-valuenow') ?? (screen.getByRole('slider', { name: 'Moment' }) as HTMLInputElement).value)
const last = () => Number((screen.getByRole('slider', { name: 'Moment' }) as HTMLInputElement).max)
const score = () => screen.getByRole('table').textContent!
const key = (k: string, more = {}) => fireEvent.keyDown(document.body, { key: k, ...more })
const open = async (search: string) => {
  window.history.replaceState(null, '', `/admin${search}`)
  render(<UnitsProvider><AdminReplay /></UnitsProvider>)
  // Not findBy: its polling would wait on the fake clock.
  await act(async () => { await vi.advanceTimersByTimeAsync(50) })
}

describe('/admin, Replay', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('lists every final and gives no score away', async () => {
    await open('?tab=replay')
    const options = within(screen.getByLabelText('Game')).getAllByRole('option').map(o => o.textContent!)
    expect(options).toHaveLength(40)
    for (const o of options) expect(o).toMatch(/^[A-Z][a-z]+ \d+, 2026 · [A-Z]+ at [A-Z]+( · Postseason)?$/)
    expect(options.some(o => o.startsWith('Aug 30, 2026 · NY at SF'))).toBe(true)
    expect(moment()).toBe(0)
    expect(document.body.textContent).not.toMatch(/Final|walk-off/)
  })

  it('opens on the moment in the address and steps by key', async () => {
    await open('?tab=replay&at=b7')
    const start = moment()
    expect(start).toBeGreaterThan(200)
    key('ArrowRight')
    expect(moment()).toBe(start + 1)
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(window.location.search).toContain('at=b7.2')
    key('ArrowLeft')
    expect(moment()).toBe(start)
    key('n')
    expect(moment()).toBeGreaterThan(start + 1)
    key('Home')
    expect(moment()).toBe(0)
  })

  it('keeps the score behind the last play until it is over, then says Final', async () => {
    await open('?tab=replay&at=b7')
    key('End')
    key('ArrowLeft')
    expect(moment()).toBe(last() - 1)
    const before = score()
    const notes = document.querySelectorAll('[data-note]').length
    key('ArrowRight')
    expect(moment()).toBe(last())
    expect(score()).toBe(before)
    expect(document.querySelectorAll('[data-note]')).toHaveLength(notes)
    expect(document.body.textContent).not.toMatch(/Final|homered|walk-off/)
    await act(async () => { await vi.advanceTimersByTimeAsync(6000) })
    expect(score()).toMatch(/Final/)
    expect(score()).not.toBe(before)
    expect(document.body.textContent).toMatch(/First walk-off in WPBL history/)
    expect(document.body.textContent).not.toMatch(/unearned/)
  })

  it('plays through on its own and stops at the end', async () => {
    // The last few pitches: the whole half is slow to draw 33 times on a busy machine.
    await open('?tab=replay&at=b7.28')
    key(' ')
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy()
    for (let i = 0; i < 40 && !screen.queryByRole('button', { name: 'Play' }); i++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    }
    expect(moment()).toBe(last())
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
  })
})
