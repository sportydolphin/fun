import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { PlayRecord } from '../derive/playFielding'
import { applyPlayCorrections, type WpblPlayCorrection } from '../playCorrections'
import type { WpblBattingLine, WpblGame, WpblGamePlay, WpblPitchingLine, WpblPlayer, WpblTeam } from '../types'

// The play-by-play of a real final (Aug 23, 2026) on the page, with RetroWPBL's record of it and without.
const read = <T,>(f: string): T => JSON.parse(readFileSync(join(__dirname, '../../../archive', f), 'utf8'))
const GAME = read<WpblGame[]>('wpbl-2026/wpbl_games.json').find(g => g.id.startsWith('8d40b5fb'))!
const ofGame = <T extends { game_id: string }>(f: string) => read<T[]>(`wpbl-2026/${f}`).filter(r => r.game_id === GAME.id)
const plays = applyPlayCorrections(ofGame<WpblGamePlay>('wpbl_game_plays.json'), read<WpblPlayCorrection[]>('wpbl-2026/wpbl_play_corrections.json'))
  .sort((a, b) => a.sequence - b.sequence)
const lines = { batting: ofGame<WpblBattingLine>('wpbl_batting_lines.json'), pitching: ofGame<WpblPitchingLine>('wpbl_pitching_lines.json') }
const players = read<WpblPlayer[]>('wpbl/wpbl_players.json')
const teams = read<WpblTeam[]>('wpbl/wpbl_teams.json')
const RECORDS = ofGame<PlayRecord & { game_id: string; sequence: number; batted_ball: PlayRecord['type'] }>('wpbl_play_details.json')
  .map((d): PlayRecord => ({ play_sequence: d.sequence, type: d.batted_ball, bunt: d.bunt, location: d.location, fielding: d.fielding }))

let records: PlayRecord[] = RECORDS
// Watch on a play is the owner's for now (PlayClips.tsx).
vi.mock('../../lib/admin', () => ({ useIsAdmin: () => false }))
vi.mock('../api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api')>(),
  fetchWpblAllPlayers: () => Promise.resolve(players),
  fetchWpblRoster: () => Promise.resolve([]),
  fetchWpblGameLines: () => Promise.resolve(lines),
  fetchWpblGamePlays: () => Promise.resolve(plays),
  fetchWpblGameTracking: () => Promise.resolve([]),
  fetchWpblGameDetails: () => Promise.resolve(null),
  fetchWpblGameFielding: () => Promise.resolve(records),
  fetchWpblGameRevisions: () => Promise.resolve([]),
  fetchWpblVideos: () => Promise.resolve([]),
  getCachedWpblVideos: () => [],
  fetchWpblArticles: () => Promise.resolve([]),
  getCachedWpblArticles: () => [],
  fetchWpblAllRunValuePlays: () => Promise.resolve([]),
  getCachedWpblAllRunValuePlays: () => [],
}))
vi.mock('../api/trackedBalls', () => ({ fetchWpblGameBalls: () => Promise.resolve([]) }))

const { default: GameDetailModal } = await import('../gameDetail/GameDetailModal')

/** The log's text with every half-inning open. An id of its own each time: the sheet caches a game it has read. */
async function log(id: string): Promise<string> {
  const game = { ...GAME, id }
  render(<GameDetailModal game={game} teams={teams} games={[game]} onClose={() => {}} />)
  fireEvent.click(await screen.findByText('Play-by-Play'))
  fireEvent.click(await screen.findByText(/Expand all/i))
  await screen.findAllByText(/grounded out/)
  return document.body.textContent ?? ''
}
beforeEach(() => { localStorage.clear() })

describe('the play-by-play of a final', () => {
  it('names the fielders and how a hit left the bat', async () => {
    records = RECORDS
    const text = await log('scored')
    expect(text).toMatch(/grounded out, shortstop to first/)
    expect(text).toMatch(/sacrificed, pitcher to first/)
    expect(text).toMatch(/singled to \w+ on a line drive/)
    // A foul tip's letters once stayed in the sentence.
    expect(text).not.toMatch(/\(\d-\d [A-Z]*T/)
  })

  it('keeps the league\'s words when the read comes back empty', async () => {
    records = []
    const text = await log('unscored')
    expect(text).toMatch(/grounded out to shortstop/)
    expect(text).not.toMatch(/on a (?:line drive|ground ball)|shortstop to first(?! )/)
  })
})
