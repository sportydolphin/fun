import { describe, expect, it } from 'vitest'
import { moundCounts } from '../derive/mound'
import { moundRates } from '../stats'
import type { WpblGame, WpblRunValuePlay } from '../types'

const game = (id: string, home: number, away: number, game_type = 'regular') =>
  ({ id, game_type, status: 'final', home_team_id: 'h', away_team_id: 'a', home_score: home, away_score: away }) as unknown as WpblGame
let seq = 0
/** A play; `top` is the away team batting against the home pitcher. */
const play = (inning: number, half: 'top' | 'bottom', pitcher: string, o: Partial<WpblRunValuePlay>): WpblRunValuePlay => ({
  game_id: 'g1', sequence: ++seq, inning, half, team_id: half === 'top' ? 'a' : 'h', batter_id: 'b', batter_name: 'B',
  pitcher_id: pitcher, pitcher_name: pitcher, outs: 0, first_base: '', second_base: '', third_base: '',
  event_type: 'groundout', runs_scored: 0, narrative: 'Out (1-1 BK).', pitch_sequence: 'BKP', ...o,
})
const three = (inning: number, half: 'top' | 'bottom', pitcher: string, game_id = 'g1') =>
  [0, 1, 2].map(outs => play(inning, half, pitcher, { game_id, outs }))

describe('moundCounts', () => {
  it('counts innings begun, 1-2-3 innings, leadoff batters, and the running game', () => {
    seq = 0
    const plays = [
      ...three(1, 'top', 'hs'),
      play(1, 'bottom', 'as', { event_type: 'single', narrative: 'Ann Lee singled (0-0 P).', pitch_sequence: 'P',
        details: { battedBall: 'L', pickoffThrows: 0, runnerGoing: 0, autoBalls: 0, autoStrikes: 0 } }),
      play(1, 'bottom', 'as', { event_type: 'stolen_base', first_base: 'Ann Lee', narrative: 'Ann Lee stole second.', pitch_sequence: '' }),
      play(1, 'bottom', 'as', { second_base: 'Ann Lee', narrative: 'Bea Cruz out at first p to 1b, picked off.', event_type: 'out', pitch_sequence: '' }),
      play(1, 'bottom', 'as', { second_base: 'Ann Lee', details: { battedBall: 'G', pickoffThrows: 2, runnerGoing: 0, autoBalls: 0, autoStrikes: 0 } }),
      play(1, 'bottom', 'as', { outs: 1, second_base: 'Ann Lee' }),
      play(1, 'bottom', 'as', { outs: 2, second_base: 'Ann Lee' }),
    ]
    const m = moundCounts(plays, [game('g1', 0, 0)])
    expect(m.pitching.get('hs')).toMatchObject({ inn: 1, clean: 1, lo: 1, loOn: 0 })
    expect(m.pitching.get('as')).toMatchObject({ inn: 1, clean: 0, lo: 1, loOn: 1, sb: 1, po: 1, pko: 2 })
    expect(moundRates(m.pitching.get('as')!)).toMatchObject({ sbPctA: 1, loOnPct: 1, cleanPct: 0 })
  })

  it('gives a hold to a reliever who keeps a save chance, and a blown save to one who loses it', () => {
    seq = 0
    const plays = [
      // Home leads 2-0 from the first; the home starter goes five.
      play(1, 'bottom', 'as', { event_type: 'home_run', runs_scored: 1, narrative: 'Cy Moe homered, 2 RBI (0-0 P); Ann Lee scored.', pitch_sequence: 'P' }),
      ...three(1, 'bottom', 'as').map((p, i) => ({ ...p, outs: i })),
      ...[1, 2, 3, 4, 5].flatMap(i => three(i, 'top', 'hs')),
      // Sixth: a reliever comes in two up and gets three outs, then another finishes.
      ...three(6, 'top', 'hr1'),
      ...three(7, 'top', 'hr2'),
      // Game two: a reliever enters a run up in the seventh and gives up a two-run homer.
      play(7, 'top', 'hr1', { game_id: 'g2', event_type: 'single', narrative: 'Dee Ray singled (0-0 P).', pitch_sequence: 'P' }),
      play(7, 'top', 'hr1', { game_id: 'g2', first_base: 'Dee Ray', event_type: 'home_run', runs_scored: 1, narrative: 'Eve Fox homered, 2 RBI (0-0 P); Dee Ray scored.', pitch_sequence: 'P' }),
      ...three(7, 'top', 'hr1', 'g2'),
    ]
    // The second game's earlier innings are not on the log: hr1 is in relief because hs started.
    plays.unshift(play(1, 'top', 'hs', { game_id: 'g2', sequence: -1 }))
    plays.unshift(play(1, 'bottom', 'as', { game_id: 'g2', event_type: 'home_run', runs_scored: 0, narrative: 'Fay Gil homered (0-0 P).', pitch_sequence: 'P', sequence: -2 }))
    const m = moundCounts(plays, [game('g1', 2, 0), game('g2', 1, 2)])
    expect(m.pitching.get('hr1')).toMatchObject({ hld: 1, bs: 1 })
    expect(m.pitching.get('hr2')?.hld ?? 0).toBe(0)
    expect(m.pitching.get('hs')?.hld ?? 0).toBe(0)
  })

  it('leaves the postseason out of a regular-season count', () => {
    seq = 0
    const m = moundCounts(three(1, 'top', 'hs', 'g9'), [game('g9', 0, 0, 'postSeason')])
    expect(m.pitching.has('hs')).toBe(false)
  })
})

describe('catcherEra', () => {
  it('is earned runs per seven innings caught, and nothing without innings behind the plate', async () => {
    const { catcherEra } = await import('../derive/playerValue')
    expect(catcherEra({ cEr: 7, fieldOuts: { c: 21 } })).toBe(7)
    expect(catcherEra({ cEr: 3, fieldOuts: { ss: 30 } })).toBeNull()
    expect(catcherEra({ fieldOuts: { c: 21 } })).toBeNull()
  })
})
