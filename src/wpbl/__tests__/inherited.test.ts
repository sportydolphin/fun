import { describe, expect, it } from 'vitest'
import { inheritedRunners } from '../derive/inherited'
import type { WpblGame, WpblRunValuePlay } from '../types'

const game = (id: string, game_type = 'regular') => ({ id, game_type, status: 'final' }) as unknown as WpblGame
let seq = 0
const play = (o: Partial<WpblRunValuePlay>): WpblRunValuePlay => ({
  game_id: 'g1', sequence: ++seq, inning: 3, half: 'top', team_id: 'a', batter_id: 'b', batter_name: 'B',
  pitcher_id: 'sp', pitcher_name: 'Starter', outs: 0, first_base: '', second_base: '', third_base: '',
  event_type: 'single', runs_scored: 0, narrative: '', pitch_sequence: 'B', ...o,
})

describe('inheritedRunners', () => {
  it('credits the runners on base at a mid-inning change, and counts those who score on that watch', () => {
    seq = 0
    const plays = [
      play({ narrative: 'Ann Lee singled.' }),
      play({ first_base: 'Ann Lee', narrative: 'Bea Cruz walked.' }),
      play({ pitcher_id: 'rp', first_base: 'Bea Cruz', second_base: 'Ann Lee', narrative: 'Cy Moe singled, RBI; Ann Lee scored; Bea Cruz advanced to second.' }),
      play({ pitcher_id: 'rp', first_base: 'Cy Moe', second_base: 'Bea Cruz', narrative: 'Dee Ray struck out swinging.' }),
    ]
    expect(inheritedRunners(plays, [game('g1')]).get('rp')).toEqual({ ir: 2, is: 1 })
  })

  it('passes a runner still on to the next reliever, and inherits nobody between innings', () => {
    seq = 0
    const plays = [
      play({ first_base: 'Ann Lee', narrative: 'Out.' }),
      play({ pitcher_id: 'rp1', first_base: 'Ann Lee', narrative: 'Out.' }),
      play({ pitcher_id: 'rp2', first_base: 'Ann Lee', narrative: 'Eve Fox doubled; Ann Lee scored.' }),
      play({ pitcher_id: 'rp3', inning: 4, second_base: 'Gus Hart', narrative: 'Out.' }),
    ]
    const ir = inheritedRunners(plays, [game('g1')])
    expect(ir.get('rp1')).toEqual({ ir: 1, is: 0 })
    expect(ir.get('rp2')).toEqual({ ir: 1, is: 1 })
    expect(ir.has('rp3')).toBe(false)
  })

  it('follows a pinch runner, and leaves the postseason out', () => {
    seq = 0
    const plays = [
      play({ first_base: 'Ann Lee', narrative: 'Out.' }),
      play({ pitcher_id: 'rp', first_base: 'Ann Lee', narrative: 'Pat Dunn pinch ran for Ann Lee.' }),
      play({ pitcher_id: 'rp', first_base: 'Pat Dunn', narrative: 'Eve Fox tripled, RBI; Pat Dunn scored.' }),
      play({ game_id: 'g2', first_base: 'Ann Lee', narrative: 'Out.' }),
      play({ game_id: 'g2', pitcher_id: 'rp', first_base: 'Ann Lee', narrative: 'Eve Fox doubled; Ann Lee scored.' }),
    ]
    expect(inheritedRunners(plays, [game('g1'), game('g2', 'postSeason')]).get('rp')).toEqual({ ir: 1, is: 1 })
  })
})
