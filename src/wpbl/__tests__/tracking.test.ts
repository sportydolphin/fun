import { describe, it, expect } from 'vitest'
import { aggregateTracking, contactFromBalls, prettyType, trackedMinBalls, trackedMinPitches, TRACKED_MIN_PITCHES_FLOOR, WPBL_HARD_HIT_MPH } from '../tracking'
import { pitchTypeKey, trustedExit, trustedSpin } from '../trackingReadings'
import type { WpblSeasonGame } from '../season'
import type { WpblPlayer, WpblPitchingLine, WpblTrackHighlight, WpblTrackingBoardRows } from '../types'

// The TrackMan boards are SEASON boards: the fastest pitch of the season, the hardest ball hit
// in it. They had no way to say so until Sep 2026, because `aggregateTracking` took rows,
// players and pitching lines and no schedule, and a tracking row carries a `game_id` and
// nothing else about its game. It cost nothing only because the league published tracking for
// Aug 1 and Aug 2 and then stopped for five weeks. This pins the argument that fixes it.
//
// There is no other test file for this module; these cover the postseason rule, the attribution
// it depends on, the spin board's floor and which readings to believe.

const player = (over: Partial<WpblPlayer>): WpblPlayer => ({
  id: 'p1', name: 'Kate Blunt', team_id: 'BOS', position: 'RHP',
  api_id: null, api_ids: [], jersey_number: null,
  ...over,
} as WpblPlayer)

/** One tracking event, the way the views read it out of wpbl_pitch_tracking. */
type Row = Omit<WpblTrackHighlight, 'activity_id' | 'season'> & { spin_rate_rpm: number | null }
let seq = 0
const pitch = (over: Partial<Row>): Row => ({
  game_id: 'reg1', release_speed: 70, spin_rate_rpm: 1800, pitch_type: 'Fastball',
  pitcher_id: 'feed-blunt', pitcher_name: 'Blunt, Kate', batter_id: 'feed-b', batter_name: 'Someone, A',
  exit_speed: null, launch_angle: null, distance: null, hit_type: null, fair: true,
  ...over,
})

/** The views of migrations 20261208213618 and 20261211024617 over a handful of events: per-game
 *  totals, per-game pitcher and batter groups, and the highlight rows (here every event, a superset of the server's
 *  top 12s, which the board must sort and cut for itself either way). */
function views(rows: Row[]): WpblTrackingBoardRows {
  const board = (r: Row) => (r.release_speed ?? 0) > 0 && r.batter_name != null
  const batted = (r: Row) => (r.exit_speed ?? 0) > 0 || (r.distance ?? 0) > 0
  const games = [...new Set(rows.map(r => r.game_id))].map(game_id => ({
    game_id, season: 2026,
    pitches: rows.filter(r => r.game_id === game_id && board(r)).length,
    batted: rows.filter(r => r.game_id === game_id && batted(r)).length,
  }))
  const groups = new Map<string, Row[]>()
  for (const r of rows.filter(board)) {
    const k = `${r.game_id}|${r.pitcher_id}|${r.pitcher_name}`
    groups.set(k, [...(groups.get(k) ?? []), r])
  }
  const pitchers = [...groups.values()].map(g => {
    const spins = g.map(r => r.spin_rate_rpm ?? 0).filter(v => v > 0)
    return {
      game_id: g[0].game_id, season: 2026, pitcher_id: g[0].pitcher_id, pitcher_name: g[0].pitcher_name,
      pitches: g.length, velo_sum: g.reduce((n, r) => n + r.release_speed!, 0),
      velo_max: Math.max(...g.map(r => r.release_speed!)),
      spins: spins.length, spin_sum: spins.length ? spins.reduce((a, b) => a + b, 0) : null,
      spin_max: spins.length ? Math.max(...spins) : null,
      ...fastballs(g),
    }
  })
  // The batter view groups balls with an exit velocity, as wpbl_tracking_batters does.
  const bgroups = new Map<string, Row[]>()
  for (const r of rows.filter(r => (r.exit_speed ?? 0) > 0 && r.fair)) {
    const k = `${r.game_id}|${r.batter_id}|${r.batter_name}`
    bgroups.set(k, [...(bgroups.get(k) ?? []), r])
  }
  const batters = [...bgroups.values()].map(g => ({
    game_id: g[0].game_id, season: 2026, batter_id: g[0].batter_id, batter_name: g[0].batter_name,
    balls: g.length, exit_sum: g.reduce((n, r) => n + r.exit_speed!, 0), exit_max: Math.max(...g.map(r => r.exit_speed!)),
    ...viewContact(g),
  }))
  const highlights = rows.map(({ spin_rate_rpm: _spin, ...r }) => ({ ...r, activity_id: `a${++seq}`, season: 2026 }))
  return { games, pitchers, batters, highlights }
}
/** The contact columns of wpbl_tracking_batters (migration 20261211044659), from the same sums
 *  the batter page makes in contactFromBalls. */
function viewContact(g: Row[]) {
  const c = contactFromBalls(g.map(r => ({ game_id: r.game_id, season: 2026, exit: r.exit_speed!, launch: r.launch_angle, distance: r.distance, spray: null })))
  return { hard: c.hard, angles: c.angles, angle_sum: c.angleSum, grounders: c.grounders, liners: c.liners, flies: c.flies, popups: c.popups }
}
function fastballs(g: Row[]) {
  const fb = g.filter(r => pitchTypeKey(r.pitch_type) === 'Fastball')
  return { fastballs: fb.length, fb_velo_sum: fb.length ? fb.reduce((n, r) => n + r.release_speed!, 0) : null }
}

const PLAYOFF: WpblSeasonGame[] = [
  { id: 'reg1', game_type: 'regular', counts_in_standings: true },
  { id: 'post1', game_type: 'postSeason', counts_in_standings: true },
]
const NO_PITCHING: WpblPitchingLine[] = []

describe('the TrackMan boards and the postseason', () => {
  const blunt = player({ id: 'p1', api_id: 'feed-blunt' })

  it('leaves a playoff pitch off the velocity board', () => {
    const rows = [
      ...Array.from({ length: 3 }, () => pitch({ release_speed: 68 })),
      pitch({ game_id: 'post1', release_speed: 95 }),   // a playoff pitch, and the hardest thrown
    ]
    const board = aggregateTracking(views(rows), [blunt], NO_PITCHING, PLAYOFF)
    expect(board.pitchCount).toBe(3)
    expect(board.fastestPitches[0].velo).toBe(68)
    // The playoffs are their own board when the slice asks for them, and both together when it asks for all.
    const post = aggregateTracking(views(rows), [blunt], NO_PITCHING, PLAYOFF, 'postseason')
    expect(post.pitchCount).toBe(1)
    expect(post.fastestPitches[0].velo).toBe(95)
    expect(aggregateTracking(views(rows), [blunt], NO_PITCHING, PLAYOFF, 'all').pitchCount).toBe(4)
    expect(board.veloLeaders[0].maxVelo).toBe(68)
    expect(board.gameCount).toBe(1)
  })

  it('leaves a playoff batted ball off the hardest-hit and longest-hit boards', () => {
    const rows = [
      pitch({ exit_speed: 90, distance: 300 }),
      pitch({ game_id: 'post1', exit_speed: 110, distance: 450 }),
    ]
    const board = aggregateTracking(views(rows), [blunt], NO_PITCHING, PLAYOFF)
    expect(board.hardestHits.map(h => h.exit)).toEqual([90])
    expect(board.longestHits.map(h => h.distance)).toEqual([300])
  })

  // Fails OPEN, the same direction as everything else that takes a schedule: a game the caller
  // cannot place is counted, so a partial schedule over-counts rather than emptying the board.
  it('counts a game the schedule does not mention', () => {
    const rows = [pitch({ game_id: 'unknown', release_speed: 99 })]
    expect(aggregateTracking(views(rows), [blunt], NO_PITCHING, PLAYOFF).pitchCount).toBe(1)
  })

  // The league mints a new player id per team and again for the postseason, and a tracking row
  // is keyed on whichever was current when the pitch was thrown. Mapping only the CURRENT id
  // drops her earlier work onto the name matcher, which is a worse answer and sometimes none.
  it('attributes pitches thrown under an id the player no longer carries', () => {
    const traded = player({ id: 'p1', name: 'Diana Ibarra', api_id: 'new-id', api_ids: ['old-id', 'new-id'] })
    const rows = Array.from({ length: 4 }, () => pitch({ pitcher_id: 'old-id', pitcher_name: 'Nobody, Matching' }))
    const board = aggregateTracking(views(rows), [traded], NO_PITCHING, PLAYOFF)
    expect(board.veloLeaders[0].player?.id).toBe('p1')
  })

  // The starter the feed never named: their pitches carry neither id nor name, so they reach the
  // board as one nameless group per game. With exactly one box pitcher left without tracking,
  // the group is theirs, and so is a fastest pitch out of it.
  it('rescues an unnamed starter onto the one box pitcher without tracking', () => {
    const starter = player({ id: 'p2', name: 'Lilly Lane', api_id: 'feed-lane' })
    const rows = [
      pitch({ release_speed: 68 }),
      ...Array.from({ length: 3 }, () => pitch({ pitcher_id: null, pitcher_name: null, release_speed: 72 })),
    ]
    const box = [{ game_id: 'reg1', player_id: 'p1' }, { game_id: 'reg1', player_id: 'p2' }] as WpblPitchingLine[]
    const board = aggregateTracking(views(rows), [blunt, starter], box, PLAYOFF)
    expect(board.veloLeaders.map(l => [l.player?.id, l.count, l.avgVelo])).toEqual([['p2', 3, 72], ['p1', 1, 68]])
    expect(board.fastestPitches[0].player?.id).toBe('p2')
    expect(board.pitchCount).toBe(4)
  })

  it('averages spin over the pitches that carry one', () => {
    const rows = [
      ...Array.from({ length: 10 }, () => pitch({ spin_rate_rpm: 2000 })),
      pitch({ spin_rate_rpm: null }),
      ...Array.from({ length: 10 }, () => pitch({ spin_rate_rpm: 1000 })),
    ]
    const [leader] = aggregateTracking(views(rows), [blunt], NO_PITCHING, PLAYOFF).spinLeaders
    expect([leader.avgSpin, leader.maxSpin, leader.count]).toEqual([1500, 2000, 20])
  })
})

// With every 2026 game tracked, a reliever's 4 pitches averaged 1,748 rpm and ranked beside
// starters' 600. An average needs enough pitches under it, and the bar grows with the games.
describe('the spin board floor', () => {
  it('scales with the games tracked, from a floor', () => {
    expect(trackedMinPitches(1)).toBe(TRACKED_MIN_PITCHES_FLOOR)
    expect(trackedMinPitches(30)).toBe(75)
  })

  it('leaves an average under the floor off the board', () => {
    const blunt = player({ id: 'p1', api_id: 'feed-blunt' })
    const lane = player({ id: 'p2', name: 'Lilly Lane', api_id: 'feed-lane' })
    const rows = [
      ...Array.from({ length: TRACKED_MIN_PITCHES_FLOOR }, () => pitch({ spin_rate_rpm: 1700 })),
      ...Array.from({ length: 4 }, () => pitch({ pitcher_id: 'feed-lane', pitcher_name: 'Lane, Lilly', spin_rate_rpm: 2600 })),
    ]
    const board = aggregateTracking(views(rows), [blunt, lane], NO_PITCHING, PLAYOFF)
    expect(board.spinLeaders.map(l => l.player?.id)).toEqual(['p1'])
    expect(board.veloLeaders.map(l => l.player?.id).sort()).toEqual(['p1', 'p2'])
  })
})

// Two kinds of reading in the 2026 season are the radar's mistakes, and the game page reads them
// straight off the table. The board's views drop the same ones (migration 20261211014120).
describe('the season averages', () => {
  const blunt = player({ id: 'p1', api_id: 'feed-blunt' })
  const fox = player({ id: 'p2', api_id: 'feed-fox', name: 'Maggie Foxx' })

  it('averages fastballs alone, so breaking balls do not slow a pitcher down', () => {
    const rows = [
      ...Array.from({ length: 20 }, () => pitch({ release_speed: 72 })),
      ...Array.from({ length: 20 }, () => pitch({ release_speed: 60, pitch_type: 'Curveball' })),
    ]
    const board = aggregateTracking(views(rows), [blunt], NO_PITCHING, PLAYOFF)
    expect(board.fastballLeaders).toHaveLength(1)
    expect(board.fastballLeaders[0].avgFb).toBe(72)
    expect(board.fastballLeaders[0].count).toBe(20)
    expect(board.veloLeaders[0].avgVelo).toBe(66)
  })

  it('ranks a fastball average only over the floor', () => {
    const rows = Array.from({ length: 19 }, () => pitch({ release_speed: 80 }))
    expect(aggregateTracking(views(rows), [blunt], NO_PITCHING, PLAYOFF).fastballLeaders).toEqual([])
  })

  it("averages a batter's exit velocity over balls in play, past the floor, in the regular season", () => {
    const ball = (exit: number, game_id = 'reg1') =>
      pitch({ game_id, batter_id: 'feed-fox', batter_name: 'Foxx, Maggie', exit_speed: exit })
    const rows = [
      ...Array.from({ length: 5 }, () => ball(70)), ...Array.from({ length: 5 }, () => ball(80)),
      ball(104, 'post1'),
    ]
    const board = aggregateTracking(views(rows), [blunt, fox], NO_PITCHING, PLAYOFF)
    expect(board.minBalls).toBe(trackedMinBalls(1))
    expect(board.exitLeaders).toHaveLength(1)
    expect(board.exitLeaders[0]).toMatchObject({ name: 'Maggie Foxx', avgExit: 75, maxExit: 80, count: 10 })
    const short = aggregateTracking(views(rows.slice(1)), [blunt, fox], NO_PITCHING, PLAYOFF)
    expect(short.exitLeaders).toEqual([])
  })

  // 1,018 of 2026's 2,908 exit speeds were fouls, which the board counted as balls in play until
  // migration 20261211044659: a batter who fouled off a lot of pitches ranked low on the average,
  // and a long foul could top the longest hits.
  it('leaves fouls out of the average, the hard-hit count and the hardest and longest hits', () => {
    const ball = (exit: number, over: Partial<Row> = {}) =>
      pitch({ batter_id: 'feed-fox', batter_name: 'Foxx, Maggie', exit_speed: exit, launch_angle: 15, ...over })
    const rows = [
      ...Array.from({ length: 10 }, () => ball(70)),
      ...Array.from({ length: 2 }, () => ball(WPBL_HARD_HIT_MPH)),
      ball(99, { fair: false, distance: 400 }),
    ]
    const board = aggregateTracking(views(rows), [blunt, fox], NO_PITCHING, PLAYOFF)
    expect(board.exitLeaders[0]).toMatchObject({ count: 12, hard: 2, maxExit: WPBL_HARD_HIT_MPH })
    expect(board.hardestHits[0].exit).toBe(WPBL_HARD_HIT_MPH)
    expect(board.longestHits).toEqual([])
    expect(board.league).toMatchObject({ balls: 12, hard: 2, liners: 12 })
  })

  it('bands launch angles the way Statcast does', () => {
    const c = contactFromBalls([-5, 9.9, 10, 24.9, 25, 49.9, 50, null].map(launch =>
      ({ game_id: 'g', season: 2026, exit: 70, launch, distance: null, spray: null })))
    expect(c).toMatchObject({ balls: 8, angles: 7, grounders: 2, liners: 2, flies: 2, popups: 1 })
  })

  it("compares every pitcher's pitch types, from the feed's types alone", () => {
    const sl = (n: number, pitcher: string, velo: number) => Array.from({ length: n }, () => ({
      game_id: 'reg1', season: 2026, pitcher_id: pitcher, pitcher_name: null, pitch_type: 'Slider',
      pitches: 1, velo_sum: velo, spins: 1, spin_sum: 2200, breaks: 1, hbreak_sum: -10,
    }))
    const rows = { ...views([pitch({})]), pitchTypes: [...sl(12, 'feed-blunt', 62), ...sl(12, 'feed-fox', 64), ...sl(3, 'feed-fox', 70)] }
    const board = aggregateTracking(rows, [blunt, fox], NO_PITCHING, PLAYOFF)
    expect(board.pitchTypes.map(r => [r.name, r.type, r.count])).toEqual([['Maggie Foxx', 'Slider', 15], ['Kate Blunt', 'Slider', 12]])
    expect(board.pitchTypes[1]).toMatchObject({ avgVelo: 62, avgSpin: 2200, avgBreak: -10 })
  })
})

describe('TrackMan readings', () => {
  it('drops a spin rate read twice over', () => {
    expect(trustedSpin(1750)).toBe(1750)
    expect(trustedSpin(3557)).toBeNull()
    expect(trustedSpin(0)).toBeNull()
    expect(trustedSpin(null)).toBeNull()
  })

  it('drops an exit speed on a ball driven into the ground, and keeps hard honest contact', () => {
    expect(trustedExit(113.7, -26.7)).toBeNull()
    expect(trustedExit(104.9, 13.5)).toBe(104.9)
    expect(trustedExit(102.5, -10.4)).toBe(102.5)
    expect(trustedExit(110, null)).toBe(110)
  })

  it('gives each pitch one name', () => {
    expect(['FourSeamFastBall', 'TwoSeamFastBall', 'Fastball'].map(pitchTypeKey)).toEqual(['Fastball', 'Fastball', 'Fastball'])
    expect(['Undefined', 'Other', '', null].map(pitchTypeKey)).toEqual([null, null, null, null])
    expect(pitchTypeKey('Sinker')).toBe('Sinker')
    expect(prettyType('ChangeUp')).toBe('Changeup')
    expect(prettyType('LineDrive')).toBe('Line Drive')
    expect(prettyType('TwoSeamFastBall')).toBe('Fastball')
  })
})

describe('grouping on something other than the player', () => {
  it('files each game under what keyOf names, after attribution, so a traded pitcher counts for both teams', () => {
    const blunt = player({ id: 'p1', api_id: 'feed-blunt' })
    const games: WpblSeasonGame[] = [
      { id: 'g1', game_type: 'regular', counts_in_standings: true },
      { id: 'g2', game_type: 'regular', counts_in_standings: true },
    ]
    const rows = [
      pitch({ game_id: 'g1', release_speed: 66 }), pitch({ game_id: 'g1', release_speed: 68 }),
      pitch({ game_id: 'g2', release_speed: 72 }),
    ]
    const teamOf = (pid: string, gameId: string) => (pid === 'p1' ? (gameId === 'g1' ? 'NY' : 'BOS') : null)
    const board = aggregateTracking(views(rows), [blunt], NO_PITCHING, games, 'regular', { ungated: true, keyOf: teamOf })
    const by = new Map(board.veloLeaders.map(l => [l.key, l]))
    expect([...by.keys()].sort()).toEqual(['BOS', 'NY'])
    expect(by.get('NY')).toMatchObject({ count: 2, maxVelo: 68, avgVelo: 67 })
    expect(by.get('BOS')).toMatchObject({ count: 1, maxVelo: 72 })
    // Without it, one row on the player.
    expect(aggregateTracking(views(rows), [blunt], NO_PITCHING, games, 'regular', { ungated: true }).veloLeaders.map(l => l.key)).toEqual(['p1'])
  })
})
