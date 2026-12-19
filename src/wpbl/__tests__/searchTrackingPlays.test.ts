import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WpblGame, WpblPlayer, WpblTeam } from '../types'

// A tracked record is one ball or one pitch, so its row opens that at-bat. The href's `#play-N` only
// reaches a new tab: an in-app open rewrites the address without its fragment (entryUrl.ts), so a
// click has to hand the play over with `requestPlay`. Until Dec 2026 "lowest xba hit" opened the
// game on its Recap, and "fastest pitch" carried no play at all.

const requestPlay = vi.fn()
const topBalls = vi.fn()
vi.mock('../entryUrl', () => ({ requestPlay: (...a: unknown[]) => requestPlay(...a) }))
vi.mock('../searchPitchTypes', async (importOriginal) => ({
  ...await importOriginal<typeof import('../searchPitchTypes')>(), wpblPitchTypeAnswers: async () => [],
}))
vi.mock('../api/trackedBalls', () => ({
  fetchWpblTopBalls: async (...a: unknown[]) => {
    topBalls(...a)
    return [{
      game_id: 'g1', play_sequence: 42, season: 2026, postseason: false, batter_id: 'p1', team_id: 'SF',
      pitcher_id: null, pitcher_team_id: null, result: 'double', batter_out: false, exit: 61, launch: 52, distance: 140, xba: 0.04, xslg: 0.08,
    }]
  },
}))
vi.mock('../api/tracking', () => ({
  fetchWpblPitchPlaces: async () => new Map([['act-1', { game_id: 'g1', play_sequence: 7 }]]),
}))
vi.mock('../api', () => ({
  fetchWpblTrackingBoard: async () => ({ games: [], pitchers: [], batters: [], highlights: [] }),
  fetchWpblAllLines: async () => ({ batting: [], pitching: [] }),
  fetchWpblAllPlayers: async () => [],
  fetchWpblTrackedBoard: async () => ({ current: false, rows: [] }),
}))
vi.mock('../tracking', () => ({
  aggregateTracking: () => ({
    fastestPitches: [{ player: null, name: 'Ayami Sato', teamId: 'LA', velo: 81, pitchType: 'Fastball', gameId: 'g1', activityId: 'act-1' }],
    hardestHits: [], longestHits: [],
  }),
}))

const { wpblTrackingAnswers } = await import('../searchTracking')

const teams = [
  { id: 'SF', name: 'San Francisco Firebells', abbr: 'SF' },
  { id: 'LA', name: 'Los Angeles Queens', abbr: 'LA' },
] as unknown as WpblTeam[]
const games = [{
  id: 'g1', game_date: '2026-08-30', home_team_id: 'SF', away_team_id: 'LA', status: 'final', home_score: 3, away_score: 2,
}] as unknown as WpblGame[]
const players = [{ id: 'p1', name: 'Kelsie Whitmore', team_id: 'SF' }] as unknown as WpblPlayer[]
const ctx = { games, teams, players, units: 'imperial' as const }

describe('tracked records open their play', () => {
  beforeEach(() => requestPlay.mockClear())

  it('lowest xba hit', async () => {
    const [group] = await wpblTrackingAnswers('lowest xba hit 2026', ctx)
    const row = group.rows[0]
    expect(row.href).toMatch(/#play-42$/)
    expect(row.play).toEqual({ gameId: 'g1', sequence: 42 })
    row.open()
    expect(requestPlay).toHaveBeenCalledWith('g1', 42)
  })

  it('"incl playoffs" reads both kinds of game', async () => {
    topBalls.mockClear()
    const [group] = await wpblTrackingAnswers('lowest xba hit 2026 incl playoffs', ctx)
    expect(group.rows).toHaveLength(1)
    // null: no filter on the kind of game.
    expect(topBalls.mock.calls[0][1]).toBeNull()
  })

  it('fastest pitch, through the pitch link', async () => {
    const [group] = await wpblTrackingAnswers('fastest pitch 2026', ctx)
    const row = group.rows[0]
    expect(row.href).toMatch(/#play-7$/)
    row.open()
    expect(requestPlay).toHaveBeenCalledWith('g1', 7)
  })
})
