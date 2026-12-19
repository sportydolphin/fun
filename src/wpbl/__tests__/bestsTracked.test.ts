// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { bestsGrainParam, rankEvents, type TrackedEvent } from '../derive/bestsTracked'
import { axesFromQuery } from '../stats/address'
import type { WpblGame } from '../types'

const game = (id: string, date: string) => ({ id, game_date: date }) as WpblGame
const games = new Map([game('a', '2026-08-01'), game('b', '2026-08-20'), game('c', '2026-09-01')].map(g => [g.id, g]))
const ev = (key: string, value: number, gameId = 'a'): TrackedEvent =>
  ({ key, value, gameId, detail: '', player: null, name: key, teamId: null })
const tenths = (v: number) => v.toFixed(1)

describe('rankEvents', () => {
  it('ranks on the figure as drawn, so two that print alike tie', () => {
    const rows = rankEvents([ev('x', 71.24), ev('y', 71.21, 'b'), ev('z', 70)], games, tenths)
    expect(rows.map(r => [r.key, r.rank, r.tied])).toEqual([['x', 1, true], ['y', 1, true], ['z', 3, false]])
  })

  it('runs the cut through a tie and stops after it', () => {
    const rows = rankEvents([ev('a1', 9), ev('a2', 8), ev('a3', 8), ev('a4', 7)], games, tenths, false, 2)
    expect(rows.map(r => r.key)).toEqual(['a1', 'a2', 'a3'])
  })

  it('ranks the low end first when asked, the earlier game first among equals', () => {
    const rows = rankEvents([ev('late', 5.74, 'c'), ev('early', 5.74, 'a'), ev('slow', 9)], games, v => v.toFixed(2), true)
    expect(rows.map(r => r.key)).toEqual(['early', 'late', 'slow'])
  })

  it('drops an event whose game is not in the slice', () => {
    expect(rankEvents([ev('gone', 80, 'playoff')], games, tenths)).toEqual([])
  })
})

describe("Bests' grain on the address", () => {
  afterEach(() => window.history.replaceState(null, '', '/'))
  const at = (search: string) => { window.history.replaceState(null, '', `/wpbl/stats${search}`); return axesFromQuery() }

  it('spells the tracked grain by side', () => {
    expect(bestsGrainParam('pitching', 'tracked')).toBe('pitch')
    expect(bestsGrainParam('hitting', 'tracked')).toBe('ball')
    expect(bestsGrainParam('hitting', 'game')).toBeNull()
    expect(at('?board=bests&cols=pitch').bestsGrain).toBe('tracked')
    expect(at('?board=bests&cols=ball').bestsGrain).toBe('tracked')
    expect(at('?board=bests').bestsGrain).toBe('game')
  })

  it('opens an old Tracked board link on the Players board\'s Tracked view', () => {
    expect(at('?board=tracked&side=pitching')).toMatchObject({ source: 'season', mode: 'players', view: 'tracked', side: 'pitching' })
  })
})
