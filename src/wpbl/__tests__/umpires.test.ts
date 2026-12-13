import { describe, it, expect } from 'vitest'
import {
  scoreCalls, umpireLines, umpireGame, umpireSeason, teamFavor, plateUmpireMap, countBefore,
  type CalledPitch,
} from '../derive/umpireCalls'

// The zone's size from where the pitches were (derive/umpireCalls.ts, Dec 12, 2026): each call
// against the other umpires' calls on pitches in the same place, relative to the batter's zone.

const heightOf = () => 66
/** A call on the inside corner (an inch inside the edge, ball counted), at the middle of the zone. */
const EDGE = 17 / 24 + 2.9 / 24
const pitch = (game_id: string, code: 'K' | 'B', side: number, extra: Partial<CalledPitch> = {}): CalledPitch =>
  ({ game_id, code, batter_id: 'b', side, height: 2.5, ...extra })
const many = (k: number, make: (i: number) => CalledPitch) => Array.from({ length: k }, (_, i) => make(i))

describe('countBefore', () => {
  it('walks the sequence up to the pitch, fouls stopping at two strikes', () => {
    expect(countBefore('BKFFBP', 1)).toEqual({ balls: 0, strikes: 0 })
    expect(countBefore('BKFFBP', 5)).toEqual({ balls: 1, strikes: 2 })
    // An unknown letter does not move the count.
    expect(countBefore('BXK', 3)).toEqual({ balls: 1, strikes: 0 })
  })
})

describe('scoreCalls', () => {
  it('finds the umpire who calls more strikes than the others on pitches in the same place', () => {
    // Every umpire sees the same mix: half on the edge, half down the middle. Big calls the edge a
    // strike; the others call it a ball. All call the middle a strike.
    const games = (g: string, edgeCode: 'K' | 'B') => [
      ...many(60, () => pitch(g, edgeCode, EDGE - 0.02)), ...many(60, () => pitch(g, 'K', 0)),
    ]
    const calls = [...games('big1', 'K'), ...games('big2', 'K'), ...games('a1', 'B'), ...games('c1', 'B')]
    const umps = new Map([['big1', 'Big'], ['big2', 'Big'], ['a1', 'Ames'], ['c1', 'Cole']])
    const lines = umpireLines(scoreCalls(calls, umps, heightOf), heightOf)
    const big = lines.find(l => l.umpire === 'Big')!
    expect(big.aboveExpected).toBeGreaterThan(100)
    expect(big.games).toBe(2)
    expect(big.calls).toBe(240)
    for (const l of lines.filter(x => x.umpire !== 'Big')) expect(l.aboveExpected).toBeLessThan(0)
  })

  it('does not charge an umpire for where the pitches in their games happened to be', () => {
    // Everyone calls the middle a strike and a foot outside a ball. Busy's games have far more
    // pitches down the middle, so its raw called-strike rate is much higher, and it is the
    // pitchers' doing.
    const calls = [
      ...many(150, () => pitch('u1', 'K', 0)), ...many(30, () => pitch('u1', 'B', 2)),
      ...many(30, () => pitch('v1', 'K', 0)), ...many(150, () => pitch('v1', 'B', 2)),
      ...many(30, () => pitch('w1', 'K', 0)), ...many(150, () => pitch('w1', 'B', 2)),
    ]
    const lines = umpireLines(scoreCalls(calls, new Map([['u1', 'Busy'], ['v1', 'Vale'], ['w1', 'Webb']]), heightOf), heightOf)
    const busy = lines.find(l => l.umpire === 'Busy')!, vale = lines.find(l => l.umpire === 'Vale')!
    expect(busy.called / busy.calls - vale.called / vale.calls).toBeGreaterThan(0.6)
    for (const l of lines) expect(Math.abs(l.aboveExpected)).toBeLessThan(1)
  })

  it('reads the place against the batter, so a high strike to a short hitter is a high pitch', () => {
    // 3.3 feet up is inside a 6-footer's zone and over a 5'2" hitter's. The others call it a strike
    // on the tall hitter and a ball on the short one; Tall calls it a strike on both.
    const h = (id: string | null) => (id === 'short' ? 62 : 72)
    const at = (g: string, batter: string, code: 'K' | 'B') => many(40, () => pitch(g, code, 0, { batter_id: batter, height: 3.3 }))
    const calls = [
      ...at('t1', 'tall', 'K'), ...at('t1', 'short', 'K'),
      ...at('a1', 'tall', 'K'), ...at('a1', 'short', 'B'), ...at('c1', 'tall', 'K'), ...at('c1', 'short', 'B'),
    ]
    const lines = umpireLines(scoreCalls(calls, new Map([['t1', 'Tall'], ['a1', 'Ames'], ['c1', 'Cole']]), h), h)
    const tall = lines.find(l => l.umpire === 'Tall')!
    expect(tall.aboveExpected).toBeGreaterThan(30)
    expect(tall.strikesOutside).toBe(40)
    expect(tall.high).toBe(40)
  })

  it('prices each strike above expected by the count it came in', () => {
    const calls = [
      ...many(40, () => pitch('big1', 'K', EDGE - 0.02, { play_sequence: 1, pitch_index: 1 })),
      ...many(40, () => pitch('a1', 'B', EDGE - 0.02, { play_sequence: 1, pitch_index: 1 })),
    ]
    const scored = scoreCalls(calls, new Map([['big1', 'Big'], ['a1', 'Ames']]), heightOf, {
      countOf: () => ({ balls: 0, strikes: 0 }), costs: new Map([['0-0', 0.05]]),
    })
    const big = umpireLines(scored, heightOf).find(l => l.umpire === 'Big')!
    expect(big.runImpact).toBeCloseTo(big.aboveExpected * 0.05, 9)
    expect(umpireLines(scoreCalls(calls, new Map([['big1', 'Big']]), heightOf), heightOf)[0].runImpact).toBeNull()
  })

  it('skips games with no plate umpire, baseline included', () => {
    expect(scoreCalls([pitch('g9', 'K', 0)], new Map([['g1', 'Ann']]), heightOf)).toEqual([])
  })
})

describe('umpireGame', () => {
  it('is the umpire line summed over one game, from the same scored calls', () => {
    const calls = [
      ...many(30, () => pitch('g1', 'K', EDGE - 0.02)), ...many(30, () => pitch('g2', 'B', EDGE - 0.02)),
      ...many(30, () => pitch('g3', 'B', EDGE - 0.02)), ...many(30, () => pitch('g3', 'K', 0)),
    ]
    const scored = scoreCalls(calls, new Map([['g1', 'Ann'], ['g2', 'Ann'], ['g3', 'Bea']]), heightOf)
    const ann = umpireLines(scored, heightOf).find(l => l.umpire === 'Ann')!
    expect(umpireGame(scored, 'g1', heightOf)!.aboveExpected + umpireGame(scored, 'g2', heightOf)!.aboveExpected)
      .toBeCloseTo(ann.aboveExpected, 9)
    expect(umpireGame(scored, 'g9', heightOf)).toBeNull()
  })
})

describe('teamFavor', () => {
  // Two teams. Big calls the edge a strike; the others a ball. Big's game puts Hawks on the mound
  // for twice as many edge pitches, so the extra strikes go Hawks' way.
  const half = (g: string, bat: 'H' | 'O', code: 'K' | 'B', k: number) =>
    many(k, () => pitch(g, code, EDGE - 0.02, { batter_id: bat }))
  const calls = [
    ...half('big1', 'O', 'K', 60), ...half('big1', 'H', 'K', 30),
    ...half('a1', 'O', 'B', 45), ...half('a1', 'H', 'B', 45),
    ...half('c1', 'O', 'B', 45), ...half('c1', 'H', 'B', 45),
  ]
  const teams = (p: CalledPitch) => ({ batting: p.batter_id!, pitching: p.batter_id === 'H' ? 'O' : 'H' })
  const scored = scoreCalls(calls, new Map([['big1', 'Big'], ['a1', 'Ames'], ['c1', 'Cole']]), heightOf, {
    teamsOf: teams, countOf: () => ({ balls: 0, strikes: 0 }), costs: new Map([['0-0', 0.1]]),
  })
  const favor = teamFavor(scored)

  it('gives the net to the team that pitched more of the big zone', () => {
    expect(favor.map(f => f.teamId)).toEqual(['H', 'O'])
    expect(favor[0].net).toBeGreaterThan(0)
  })

  it('centers every column so the teams sum to zero', () => {
    const sum = (f: (x: typeof favor[number]) => number) => favor.reduce((a, x) => a + f(x), 0)
    expect(sum(x => x.net)).toBeCloseTo(0, 9)
    expect(sum(x => x.pitching.aboveExpected)).toBeCloseTo(0, 9)
    expect(sum(x => x.batting.aboveExpected)).toBeCloseTo(0, 9)
    expect(sum(x => x.pitching.runs)).toBeCloseTo(0, 9)
    expect(favor.find(x => x.teamId === 'H')!.pitching.calls).toBe(150)
  })

  it('leaves out calls whose teams it cannot name', () => {
    expect(teamFavor(scoreCalls(calls, new Map([['big1', 'Big']]), heightOf))).toEqual([])
  })
})

describe('plateUmpireMap', () => {
  it('drops games with no plate umpire and trims names', () => {
    expect([...plateUmpireMap([
      { game_id: 'g1', ump_home: ' Kate Hart ' }, { game_id: 'g2', ump_home: null }, { game_id: 'g3', ump_home: '  ' },
    ])]).toEqual([['g1', 'Kate Hart']])
  })
})

describe('umpireSeason by slice', () => {
  // Six games, two of them playoff games. Each umpire works a regular season game and a playoff
  // game or two regular season ones, so every slice leaves somebody out.
  const games = [
    { id: 'r1', game_type: 'regular' }, { id: 'r2', game_type: 'regular' }, { id: 'r3', game_type: 'regular' },
    { id: 'r4', game_type: 'regular' }, { id: 'p1', game_type: 'postseason' }, { id: 'p2', game_type: 'postseason' },
  ].map(g => ({
    ...g, status: 'final', counts_in_standings: g.game_type === 'regular', home_team_id: 'H', away_team_id: 'A',
    home_score: 3, away_score: 2,
  })) as unknown as Parameters<typeof umpireSeason>[2]
  const umps = new Map([['r1', 'Ann'], ['p1', 'Ann'], ['r2', 'Bea'], ['p2', 'Bea'], ['r3', 'Cal'], ['r4', 'Cal']])
  const calls = games.flatMap(g => many(40, i => pitch(g.id, (g.id === 'r1' || g.id === 'p2') === (i % 2 === 0) ? 'K' : 'B', EDGE - 0.02)))

  it('sums only the slice, against expected rates from every game', () => {
    const both = umpireSeason(calls, null, games, umps, 'all', heightOf)
    const regular = umpireSeason(calls, null, games, umps, 'regular', heightOf)
    const post = umpireSeason(calls, null, games, umps, 'postseason', heightOf)
    expect(new Set(regular.calls.map(c => c.game_id))).toEqual(new Set(['r1', 'r2', 'r3', 'r4']))
    expect(new Set(post.calls.map(c => c.game_id))).toEqual(new Set(['p1', 'p2']))
    // The same call, the same expected rate, whichever slice it is summed in.
    const exp = (s: typeof both) => s.calls.filter(c => c.game_id === 'r1').map(c => c.expected)
    expect(exp(regular)).toEqual(exp(both))
    expect(regular.lines.find(l => l.umpire === 'Ann')!.games).toBe(1)
    expect(both.lines.find(l => l.umpire === 'Ann')!.games).toBe(2)
    expect(post.lines.map(l => l.umpire).sort()).toEqual(['Ann', 'Bea'])
    // No play log: no teams to split by.
    expect(both.favor).toEqual([])
  })

  it("adds a game's figure up to its umpire's line under any slice that holds it", () => {
    for (const scope of ['regular', 'postseason', 'all'] as const) {
      const zone = umpireSeason(calls, null, games, umps, scope, heightOf)
      for (const line of zone.lines) {
        const ids = [...new Set(zone.calls.filter(c => c.umpire === line.umpire).map(c => c.game_id))]
        const sum = ids.reduce((a, id) => a + umpireGame(zone.calls, id, heightOf)!.aboveExpected, 0)
        expect(sum).toBeCloseTo(line.aboveExpected, 9)
      }
    }
  })

  it('reads the count and the batting team off the play log when it has one', () => {
    const plays = games.map(g => ({ game_id: g.id, sequence: 1, team_id: 'A', pitch_sequence: 'BKP' })) as unknown as Parameters<typeof umpireSeason>[1]
    const located = games.map(g => pitch(g.id, 'K', 0, { play_sequence: 1, pitch_index: 2 }))
    const zone = umpireSeason(located, plays, games, umps, 'all', heightOf)
    expect(zone.favor.map(f => f.teamId).sort()).toEqual(['A', 'H'])
  })
})
