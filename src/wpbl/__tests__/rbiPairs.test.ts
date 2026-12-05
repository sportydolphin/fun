import { describe, expect, it } from 'vitest'
import { rbiPairs, runnersScored } from '../derive/rbiPairs'
import { rbiPairsOf } from '../player/DroveIn'
import type { WpblGame, WpblRunValuePlay } from '../types'

const game = (id: string, game_type = 'regular') =>
  ({ id, game_type, status: 'final', home_team_id: 'h', away_team_id: 'a', home_score: 0, away_score: 0 }) as unknown as WpblGame
let seq = 0
const play = (o: Partial<WpblRunValuePlay>): WpblRunValuePlay => ({
  game_id: 'g1', sequence: ++seq, inning: 1, half: 'top', team_id: 'a', batter_id: 'b1', batter_name: 'Cy Moe',
  pitcher_id: 'p', pitcher_name: 'P', outs: 0, first_base: '', second_base: '', third_base: '',
  event_type: 'single', runs_scored: 0, narrative: 'Cy Moe singled (0-0 P).', pitch_sequence: 'P', ...o,
})
const players = [{ id: 'b1', name: 'Cy Moe' }, { id: 'r1', name: 'Ann Lee' }, { id: 'r2', name: 'Bea Cruz' }]

describe('runnersScored', () => {
  it('reads each runner in order and leaves out a run on an error', () => {
    expect(runnersScored('Cy Moe doubled (0-0 P); Ann Lee scored; Bea Cruz scored on a throwing error by ss.'))
      .toEqual(['Ann Lee'])
  })
})

describe('rbiPairs', () => {
  it('credits each RBI to the runner it brought home, never the batter on a home run', () => {
    seq = 0
    const plays = [
      play({ first_base: 'Ann Lee', second_base: 'Bea Cruz', runs_scored: 2, event_type: 'double',
        narrative: 'Cy Moe doubled, 2 RBI (0-0 P); Bea Cruz scored; Ann Lee scored.' }),
      play({ inning: 2, first_base: 'Ann Lee', runs_scored: 1, event_type: 'home_run',
        narrative: 'Cy Moe homered, 2 RBI (0-0 P); Ann Lee scored.' }),
    ]
    const pairs = rbiPairs(plays, [game('g1')], players)
    expect(pairs).toEqual([
      { batterId: 'b1', runnerId: 'r1', runnerName: 'Ann Lee', n: 2 },
      { batterId: 'b1', runnerId: 'r2', runnerName: 'Bea Cruz', n: 1 },
    ])
    const name = (id: string) => players.find(p => p.id === id)?.name
    expect(rbiPairsOf(pairs, 'r1', name).drivenInBy).toEqual([{ name: 'Cy Moe', n: 2 }])
  })

  it('leaves the postseason out of the regular season', () => {
    seq = 0
    const plays = [play({ game_id: 'g9', first_base: 'Ann Lee', runs_scored: 1, event_type: 'double',
      narrative: 'Cy Moe doubled, RBI (0-0 P); Ann Lee scored.' })]
    expect(rbiPairs(plays, [game('g9', 'postSeason')], players)).toEqual([])
  })
})
