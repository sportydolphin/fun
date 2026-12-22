import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { WpblGame, WpblGamePitch, WpblGamePlay, WpblPitchingLine, WpblPlayer, WpblTeam } from '../types'
import { pitchesByPlay, ballInPlay } from '../derive/pitchLinks'
import { UnitsProvider } from '../../UnitsContext'

// TrackMan on the play-by-play, through wpbl_pitch_links. What is pinned: a ball in play shows the
// radar's reading of THAT pitch, never a foul's from earlier in the at-bat, and a pitch reaches its
// play only through its link (the radar's own play_id names no play of ours).

const NY = { id: 'NY', abbr: 'NY', name: 'Heights' } as WpblTeam
const LA = { id: 'LA', abbr: 'LA', name: 'Queens' } as WpblTeam

const GAME = {
  id: 'g1', game_date: '2026-08-27', start_time: null,
  home_team_id: 'NY', away_team_id: 'LA', venue: null,
  status: 'final', home_score: 0, away_score: 0, innings: 7, notes: null,
  home_line: [{ inning: 1, runs: 0 }], away_line: [{ inning: 1, runs: 0 }],
} as WpblGame

const play = (over: Partial<WpblGamePlay>): WpblGamePlay => ({
  id: `p${over.sequence}`, game_id: 'g1', sequence: 1, inning: 1, half: 'top',
  team_id: 'LA', batter_name: null, batter_id: null, pitcher_name: null, pitcher_id: null,
  outs: 0, first_base: null, second_base: null, third_base: null, bases_loaded: false,
  narrative: '', event_type: null, is_hit: false, is_scoring_play: false, runs_scored: 0,
  pitch_sequence: null, balls: 0, strikes: 0,
  ...over,
} as WpblGamePlay)

const PLAYS: WpblGamePlay[] = [
  play({ sequence: 1, batter_name: 'Ashton Lansdell', narrative: 'Ashton Lansdell singled to center field (0-2 FK).', pitch_sequence: 'FKP' }),
  play({ sequence: 2, batter_name: 'Jamie Mackay', narrative: 'Jamie Mackay struck out swinging (0-2 FKS).', pitch_sequence: 'FKS', outs: 1 }),
]

const pitch = (id: string, seq: number, at: number, code: string, over: Partial<WpblGamePitch> = {}): WpblGamePitch => ({
  activity_id: id, game_id: 'g1', play_id: `tm-${id}`, kind: 'pitch', sequence: null, occurred_at: null,
  release_speed: 70, spin_rate_rpm: null, pitch_type: 'Fastball', pitcher_name: null, batter_name: null,
  exit_speed: null, launch_angle: null, distance: null, side: 0, height: 2.5,
  link: { play_sequence: seq, pitch_index: at, code, match: 'exact' },
  ...over,
})

const TRACKING: WpblGamePitch[] = [
  // Lansdell's foul was hit hard and far; the single after it was the at-bat's result.
  pitch('a', 1, 1, 'F', { exit_speed: 66, launch_angle: 53, distance: 186 }),
  pitch('b', 1, 2, 'K', { pitch_type: 'ChangeUp', release_speed: 61 }),
  pitch('c', 1, 3, 'P', { exit_speed: 97.7, launch_angle: 16.3, distance: 256.9 }),
  // Mackay's foul carries a reading too, and his at-bat ended in a strikeout: no ball in play.
  pitch('d', 2, 1, 'F', { exit_speed: 74, launch_angle: 39, distance: 226 }),
  // A pitch the alignment could not place: it reaches no play.
  pitch('e', 2, 9, 'B', { link: null }),
]

describe('pitches by play', () => {
  it('groups linked pitches under their play in pitch order, and drops the unlinked', () => {
    const byPlay = pitchesByPlay([...TRACKING].reverse())
    expect([...byPlay.keys()].sort()).toEqual([1, 2])
    expect(byPlay.get(1)!.map(p => [p.index, p.type])).toEqual([[1, 'Fastball'], [2, 'Changeup'], [3, 'Fastball']])
    expect(byPlay.get(2)!.map(p => p.index)).toEqual([1])
  })

  it('reads a game cached before the link was read as unlinked', () => {
    const old = { ...TRACKING[0] } as Partial<WpblGamePitch>
    delete old.link
    expect(pitchesByPlay([old as WpblGamePitch]).size).toBe(0)
  })

  it('takes the ball in play off the last pitch only, never a foul', () => {
    const byPlay = pitchesByPlay(TRACKING)
    expect(ballInPlay('FKP', byPlay.get(1))?.exit).toBe(97.7)
    expect(ballInPlay('FKS', byPlay.get(2))).toBeNull()
    // The radar missed the pitch put in play: nothing, rather than the foul before it.
    expect(ballInPlay('FKP', byPlay.get(1)!.slice(0, 2))).toBeNull()
  })
})

// Watch on a play is the owner's for now (PlayClips.tsx).
vi.mock('../../lib/admin', () => ({ useIsAdmin: () => false }))
vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>()
  const LINE = { id: 'l1', game_id: 'g1', player_id: 'x', team_id: 'NY', outs: 21, pitches: 90 } as WpblPitchingLine
  return {
    ...actual,
    fetchWpblAllPlayers: () => Promise.resolve([] as WpblPlayer[]),
    fetchWpblRoster: () => Promise.resolve([] as WpblPlayer[]),
    fetchWpblGameLines: () => Promise.resolve({ batting: [], pitching: [LINE] }),
    fetchWpblGamePlays: () => Promise.resolve(PLAYS),
    fetchWpblGameTracking: () => Promise.resolve(TRACKING),
    fetchWpblGameDetails: () => Promise.resolve(null),
    fetchWpblGameFielding: () => Promise.resolve([]),
    fetchWpblGameRevisions: () => Promise.resolve([]),
    fetchWpblGameRecapPlays: () => Promise.resolve([]),
    fetchWpblVideos: () => Promise.resolve([]),
    getCachedWpblVideos: () => [],
    fetchWpblArticles: () => Promise.resolve([]),
    getCachedWpblArticles: () => [],
    fetchWpblAllRunValuePlays: () => Promise.resolve([]),
    getCachedWpblAllRunValuePlays: () => [],
  }
})

// The stored xBA of Lansdell's single (wpbl_tracked_balls); the strikeout has no ball.
vi.mock('../api/trackedBalls', () => ({
  fetchWpblGameBalls: () => Promise.resolve([{ game_id: 'g1', play_sequence: 1, xba: 0.812 }]),
}))

const { default: GameDetailModal } = await import('../gameDetail/GameDetailModal')

describe('the play-by-play', () => {
  it('shows the radar on the play the ball was put in play on, and only there', async () => {
    render(<UnitsProvider><GameDetailModal game={GAME} teams={[NY, LA]} games={[GAME]} onClose={() => {}} /></UnitsProvider>)
    await userEvent.click(await screen.findByText('Play-by-Play'))
    await userEvent.click(await screen.findByText(/Top 1st/i))
    expect(await screen.findByText('Exit 98 mph · Launch 16° · 257 ft · xBA .812')).toBeTruthy()
    expect(screen.queryByText(/Exit 74/)).toBeNull()
    expect(screen.queryByText(/Exit 66/)).toBeNull()
  })
})
