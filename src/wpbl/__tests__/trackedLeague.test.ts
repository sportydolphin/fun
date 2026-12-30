import { describe, expect, it } from 'vitest'
import { trackedLeague } from '../derive/trackedLeague'
import type { TrackedRowRole, TrackedStat } from '../derive/trackedSeasonRow'

const stats = (rows: [key: string, value: number, n: number][]) =>
  new Map(rows.map(([key, value, n]): [string, TrackedStat] => [key, { key, value, n, gate: 0, rank: null, of: 0, pct: null }]))
type By = Record<TrackedRowRole, Map<string, Map<string, TrackedStat>>>
const by = (o: Partial<By>): By =>
  ({ hitting: new Map(), pitching: new Map(), fielding: new Map(), team_hitting: new Map(), team_pitching: new Map(), ...o })

describe('trackedLeague', () => {
  it('weighs each team by its own sample', () => {
    const lg = trackedLeague(by({ team_hitting: new Map([['BOS', stats([['exit', 70, 300]])], ['SF', stats([['exit', 74, 100]])]]) }), 'hitting')
    expect(lg.get('exit')).toMatchObject({ value: 71, n: 400 })
  })

  // Balls in play are the expected stats' gate, not what they are over: strikeouts and walks count.
  it('weighs xBA by at-bats and xwOBA by plate appearances, one figure for both sides', () => {
    const rows = by({
      team_hitting: new Map([['BOS', stats([['xba', 0.9, 1], ['kPct', 0.1, 100], ['bbPct', 0, 100]])]]),
      team_pitching: new Map([
        ['BOS', stats([['xba', 0.3, 10], ['xwoba', 0.4, 10], ['kPct', 0.1, 100], ['bbPct', 0.5, 100]])],
        ['SF', stats([['xba', 0.4, 90], ['xwoba', 0.5, 90], ['kPct', 0.1, 300], ['bbPct', 0.5, 300]])],
      ]),
    })
    for (const side of ['hitting', 'pitching'] as const) {
      expect(trackedLeague(rows, side).get('xba')!.value).toBeCloseTo((0.3 * 50 + 0.4 * 150) / 200)
      expect(trackedLeague(rows, side).get('xwoba')!.value).toBeCloseTo((0.4 * 100 + 0.5 * 300) / 400)
    }
  })

  it('has no figure for a max or a median', () => {
    const lg = trackedLeague(by({ team_pitching: new Map([['BOS', stats([['maxVelo', 82, 900], ['tempo', 15, 200], ['spin', 1800, 900]])]]) }), 'pitching')
    expect([...lg.keys()]).toEqual(['spin'])
  })

  it('pools fielding from the fielders, who have no team rows', () => {
    const lg = trackedLeague(by({ fielding: new Map([['a', stats([['catchPct', 0.5, 30]])], ['b', stats([['catchPct', 0.8, 10]])]]) }), 'fielding')
    expect(lg.get('catchPct')!.value).toBeCloseTo(0.575)
  })
})
