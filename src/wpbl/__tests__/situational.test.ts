import { describe, expect, it } from 'vitest'
import { situationalCounts } from '../derive/situational'
import { situRates } from '../stats'
import type { WpblGame, WpblRunValuePlay } from '../types'

const game = (id: string, game_type = 'regular') =>
  ({ id, game_type, status: 'final', game_date: '2026-08-01', home_team_id: 'h', away_team_id: 'a', home_score: 2, away_score: 1 }) as unknown as WpblGame
let seq = 0
/** A plate appearance by the away team in the first. */
const pa = (o: Partial<WpblRunValuePlay>): WpblRunValuePlay => ({
  game_id: 'g1', sequence: ++seq, inning: 1, half: 'top', team_id: 'a', batter_id: 'b', batter_name: 'B',
  pitcher_id: 'p', pitcher_name: 'P', outs: 0, first_base: '', second_base: '', third_base: '',
  event_type: 'groundout', runs_scored: 0, narrative: 'Bo Lin grounded out (0-0 P).', pitch_sequence: 'P', ...o,
})

describe('situationalCounts', () => {
  it('counts the line with runners in scoring position, the runner on third, and two-out RBI', () => {
    seq = 0
    const plays = [
      // Runner on third, nobody out: a single scores her. A chance, converted, and a hit with RISP.
      pa({ third_base: 'Ann Lee', event_type: 'single', runs_scored: 1, narrative: 'Bo Lin singled, RBI (0-0 P); Ann Lee scored.' }),
      // Runner on second, one out: a walk. RISP, no at-bat, not a third-base chance.
      pa({ outs: 1, second_base: 'Cy Moe', event_type: 'walk', narrative: 'Bo Lin walked (3-0 BBBB).', pitch_sequence: 'BBBB' }),
      // Runner on third, two out: a double scores her. RISP and a two-out RBI, but not a chance.
      pa({ outs: 2, third_base: 'Dee Ray', event_type: 'double', runs_scored: 1, narrative: 'Bo Lin doubled, RBI (0-0 P); Dee Ray scored.' }),
      // Runner on third, one out: a strikeout. A chance missed.
      pa({ outs: 1, third_base: 'Eve Fox', event_type: 'strikeout', narrative: 'Bo Lin struck out (0-2 SSS).', pitch_sequence: 'SSS' }),
    ]
    const c = situationalCounts(plays, [game('g1')])
    const b = c.batting.get('b')!
    expect(b).toMatchObject({ rpa: 4, rab: 3, rh: 2, rtb: 3, rbb: 1, r3: 2, r3s: 1, rbi2: 1 })
    expect(c.team.get('a')).toEqual(b)
    expect(situRates(b)).toMatchObject({ rispAvg: 2 / 3, r3Pct: 0.5, rispOps: 3 / 4 + 3 / 3 })
  })

  it('leaves the postseason out of a regular-season count', () => {
    seq = 0
    const c = situationalCounts([pa({ game_id: 'g9', third_base: 'Ann Lee' })], [game('g9', 'postSeason')])
    expect(c.batting.size).toBe(0)
    expect(c.league.r3).toBe(0)
  })
})
