import { describe, it, expect } from 'vitest'
import { trackedBallRows, type BallReading } from '../derive/trackedBalls'
import { fitExpected } from '../derive/trackedSeason'
import { expectedStats } from '../derive/expectedStats'
import { recapOuts, type RecapBall } from '../derive/recapOuts'
import type { WpblLogPlay } from '../api/plays'
import type { WpblPricedBallRow } from '../api/tracking'
import type { WobaWeights } from '../derive/linearWeights'
import type { WpblBattingLine, WpblGame } from '../types'

// The stored balls (wpbl_tracked_balls) behind the play-by-play's xBA, the recap's two outs and the
// longest home run in search. Pinned: a ball's stored xBA is the one the Tracked board gives it, the
// team is the box-score line's, a batter who reached is never an out, and a playoff ball says so.

const game = (id: string, o: Partial<WpblGame> = {}) =>
  ({ id, game_date: '2026-07-01', status: 'final', home_team_id: 'NY', away_team_id: 'BOS', ...o } as WpblGame)
const GAMES = [game('g1'), game('g2', { game_date: '2026-09-20', game_type: 'postSeason', counts_in_standings: false })]

let seq = 0
const play = (game_id: string, event_type: string, batter_id = 'b1', narrative = ''): WpblLogPlay =>
  ({ game_id, sequence: ++seq, batter_id, pitcher_id: 'p1', event_type, narrative, pitch_sequence: 'BX' } as unknown as WpblLogPlay)

// A spread of balls, so the model has neighbors to price each one by.
const plays: WpblLogPlay[] = []
const readings: BallReading[] = []
const events = ['single', 'groundout', 'flyout', 'double', 'lineout', 'home_run', 'popup', 'single']
for (let i = 0; i < 40; i++) {
  const p = play(i % 5 === 0 ? 'g2' : 'g1', events[i % events.length])
  plays.push(p)
  readings.push({ game_id: p.game_id, play_sequence: p.sequence, exit: 60 + i, launch: -10 + i, distance: 100 + 6 * i })
}
const fc = play('g1', 'fielders_choice'), roe = play('g1', 'unknown', 'b1', 'Kate Blunt reached on an error by ss')
const unpriced = play('g1', 'home_run', 'b2')
plays.push(fc, roe, unpriced)
readings.push(
  { game_id: 'g1', play_sequence: fc.sequence, exit: 80, launch: 5, distance: 90 },
  { game_id: 'g1', play_sequence: roe.sequence, exit: 81, launch: 6, distance: 95 },
  // The radar's exit speed dropped as a misread: no xBA, but the distance stands.
  { game_id: 'g1', play_sequence: unpriced.sequence, exit: null, launch: 30, distance: 340 },
)
const priced: WpblPricedBallRow[] = readings.flatMap(r => (r.exit != null && r.launch != null
  ? [{ game_id: r.game_id, play_sequence: r.play_sequence, exit: r.exit, launch: r.launch }] : []))
// b1's line says the Hunters in both games; the roster could say anything now.
const batting = [
  { game_id: 'g1', player_id: 'b1', team_id: 'BOS' }, { game_id: 'g2', player_id: 'b1', team_id: 'BOS' },
  { game_id: 'g1', player_id: 'b2', team_id: 'NY' },
] as WpblBattingLine[]

describe('trackedBallRows: the pitcher\'s side', () => {
  // The search box's "hardest-hit ball off Sato" and "longest home run allowed by the Hunters" read
  // these two. The team in the field is the schedule's for the half, never a roster.
  it('stores the pitcher and the team in the field', () => {
    const top = { ...play('g1', 'single'), half: 'top', pitcher_id: 'p9' } as WpblLogPlay
    const bottom = { ...play('g1', 'double'), half: 'bottom', pitcher_id: 'p8' } as WpblLogPlay
    const out = trackedBallRows(null, [top, bottom], [top, bottom].map(p => ({ game_id: 'g1', play_sequence: p.sequence, exit: 90, launch: 20, distance: 250 })), GAMES, batting)
    expect(out.map(r => [r.pitcher_id, r.pitcher_team_id])).toEqual([['p9', 'NY'], ['p8', 'BOS']])
  })
})

describe('trackedBallRows', () => {
  const fit = fitExpected(plays, priced)!
  const rows = trackedBallRows(fit, plays, readings, GAMES, batting)
  const row = (p: WpblLogPlay) => rows.find(r => r.play_sequence === p.sequence)!

  it('stores the xBA the Tracked board gives each ball, its own training index skipped', () => {
    const W: WobaWeights = { bb: 0.7, hbp: 0.72, single: 0.9, double: 1.25, triple: 1.6, hr: 2.0,
      n: { bb: 99, hbp: 99, single: 99, double: 99, triple: 99, hr: 99, out: 99 } }
    const board = expectedStats(plays, fit.joined, fit.model, W, k => fit.index.get(k))
    expect(board.balls.length).toBe(priced.length)
    for (const b of board.balls) {
      expect(rows.find(r => r.game_id === b.game_id && r.play_sequence === b.sequence)?.xba).toBeCloseTo(b.xba, 12)
    }
  })

  it('keeps a home run the radar read no exit speed for, by its distance', () => {
    expect(row(unpriced)).toMatchObject({ result: 'hr', xba: null, distance: 340, team_id: 'NY', batter_id: 'b2' })
  })

  it('never calls a batter who reached an out', () => {
    expect(row(fc)).toMatchObject({ result: 'out', batter_out: false })
    expect(row(roe)).toMatchObject({ result: 'out', batter_out: false })
    expect(rows.find(r => r.result === 'out' && r.batter_out)).toBeTruthy()
  })

  it('takes the team from the line and the kind of game from the schedule', () => {
    expect(rows.filter(r => r.batter_id === 'b1').every(r => r.team_id === 'BOS')).toBe(true)
    expect(rows.filter(r => r.game_id === 'g2').every(r => r.postseason)).toBe(true)
    expect(rows.filter(r => r.game_id === 'g1').every(r => !r.postseason && r.season === 2026)).toBe(true)
  })

  it('stores no xBA without a fit', () => {
    expect(trackedBallRows(null, plays, readings, GAMES, batting).every(r => r.xba == null)).toBe(true)
  })
})

describe('recapOuts', () => {
  const ball = (play_sequence: number, o: Partial<RecapBall>): RecapBall =>
    ({ play_sequence, batter_id: 'b1', team_id: 'BOS', exit: 70, xba: 0.2, batter_out: true, ...o })
  const nameOf = (id: string) => (id === 'b1' ? 'Kelsie Whitmore' : 'Ashton Lansdell')

  it('picks the hardest-hit out and the highest-xBA out, among the batters put out', () => {
    const outs = recapOuts([
      ball(1, { exit: 99, xba: 0.9, batter_out: false }),   // reached on an error: not an out here
      ball(2, { exit: 95, xba: 0.3 }),
      ball(3, { exit: 80, xba: 0.8, batter_id: 'b2' }),
      ball(4, { exit: 101, xba: 0.95, batter_out: false }), // a hit
    ], nameOf)
    expect(outs?.hardest).toMatchObject({ sequence: 2, exit: 95, name: 'Kelsie Whitmore' })
    expect(outs?.unluckiest).toMatchObject({ sequence: 3, xba: 0.8, name: 'Ashton Lansdell' })
  })

  it('breaks a tie on the earlier play, and is null with no tracked out', () => {
    expect(recapOuts([ball(7, { exit: 90 }), ball(5, { exit: 90 })], nameOf)?.hardest?.sequence).toBe(5)
    expect(recapOuts([ball(1, { batter_out: false })], nameOf)).toBeNull()
    expect(recapOuts([], nameOf)).toBeNull()
    expect(recapOuts([ball(1, { exit: null, xba: 0.4 })], nameOf)).toMatchObject({ hardest: null, unluckiest: { xba: 0.4 } })
  })
})
