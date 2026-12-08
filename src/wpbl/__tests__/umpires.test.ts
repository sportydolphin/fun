import { describe, it, expect } from 'vitest'
import { umpireTakes, umpireLines, umpireSeason, plateUmpireMap, scoreTakes, umpireGame, teamFavor, type UmpirePlay } from '../derive/umpires'

let n = 0
const pa = (game: string, seq: string, event: string | null = null, pitcher = 'p1', batter = `b${n++ % 7}`): UmpirePlay => ({
  game_id: game, pitch_sequence: seq, pitcher_id: pitcher, batter_id: batter, event_type: event,
})
const many = (k: number, make: () => UmpirePlay) => Array.from({ length: k }, make)

describe('umpireTakes', () => {
  it('records each ball and called strike at the count it was thrown in', () => {
    const takes = umpireTakes([pa('g1', 'BKFFBP')], new Map([['g1', 'A. Umpire']]))
    expect(takes.map(t => [`${t.count.balls}-${t.count.strikes}`, t.called])).toEqual([
      ['0-0', false], ['1-0', true], ['1-2', false],
    ])
  })

  it('skips swings, hit batters, unknown letters and games with no plate umpire', () => {
    const umps = new Map([['g1', 'A. Umpire']])
    expect(umpireTakes([pa('g1', 'SFH')], umps)).toEqual([])
    expect(umpireTakes([pa('g2', 'BBBB')], umps)).toEqual([])
    // An unknown letter does not move the count.
    expect(umpireTakes([pa('g1', 'BXK')], umps).map(t => t.count)).toEqual([{ balls: 0, strikes: 0 }, { balls: 1, strikes: 0 }])
  })
})

describe('umpireLines', () => {
  it('finds the umpire who calls more strikes than the league on the same pitches', () => {
    // Three umpires see the same kind of plate appearance: a take at 0-0 and one at 1-0 or 0-1.
    // Big calls the 0-0 take a strike every time; the other two call it a ball.
    const plays = [
      ...many(60, () => pa('big1', 'KBP')), ...many(60, () => pa('big2', 'KBP')),
      ...many(60, () => pa('a1', 'BKP')), ...many(60, () => pa('a2', 'BKP')),
      ...many(60, () => pa('c1', 'BKP')), ...many(60, () => pa('c2', 'BKP')),
    ]
    const umps = new Map([['big1', 'Big'], ['big2', 'Big'], ['a1', 'Ames'], ['a2', 'Ames'], ['c1', 'Cole'], ['c2', 'Cole']])
    const lines = umpireLines(plays, umps)
    expect(lines[0].umpire).toBe('Big')
    expect(lines[0].aboveExpected).toBeGreaterThan(50)
    expect(lines[0].games).toBe(2)
    expect(lines[0].takes).toBe(240)
    for (const l of lines.slice(1)) expect(l.aboveExpected).toBeLessThan(0)
  })

  it('does not charge an umpire for the counts their games happened to reach', () => {
    // Everyone calls a 0-0 take a ball and a 1-0 take a strike. Busy's games reach 1-0 far more
    // often, so its raw called-strike rate is much higher, and it is the count's doing.
    const plays = [
      ...many(150, () => pa('u1', 'BKP')),
      ...many(30, () => pa('v1', 'BKP')), ...many(120, () => pa('v1', 'BP')),
      ...many(30, () => pa('w1', 'BKP')), ...many(120, () => pa('w1', 'BP')),
    ]
    const umps = new Map([['u1', 'Busy'], ['v1', 'Vale'], ['w1', 'Webb']])
    const lines = umpireLines(plays, umps)
    const busy = lines.find(l => l.umpire === 'Busy')!
    const vale = lines.find(l => l.umpire === 'Vale')!
    expect(busy.called / busy.takes - vale.called / vale.takes).toBeGreaterThan(0.3)
    for (const l of lines) expect(Math.abs(l.aboveExpected)).toBeLessThan(0.1 * l.takes)
  })

  it('prices strikes above expected by the count, and reads the games for the context columns', () => {
    const plays = [
      ...many(40, () => pa('x1', 'KKK', 'strikeout')),
      ...many(40, () => pa('y1', 'BBBB', 'walk')),
      ...many(40, () => pa('z1', 'BKBKBK', 'strikeout')),
    ]
    const umps = new Map([['x1', 'Xu'], ['y1', 'Young'], ['z1', 'Zane']])
    const costs = new Map(['0-0', '0-1', '0-2', '1-0', '1-1', '2-1', '2-2', '1-2', '3-0', '3-1', '2-0', '3-2'].map(k => [k, 0.1]))
    const lines = umpireLines(plays, umps, { costs, runsByGame: new Map([['x1', 9]]) })
    const xu = lines.find(l => l.umpire === 'Xu')!
    expect(xu.runImpact).not.toBeNull()
    // More strikes than expected, each worth a tenth of a run to the batting side.
    expect(xu.runImpact!).toBeCloseTo(xu.aboveExpected * 0.1, 6)
    expect(xu.pa).toBe(40)
    expect(xu.strikeouts).toBe(40)
    expect(xu.runs).toBe(9)
    expect(xu.scoredGames).toBe(1)
    const young = lines.find(l => l.umpire === 'Young')!
    expect(young.walks).toBe(40)
    expect(young.scoredGames).toBe(0)
    // No cost table, no run impact.
    expect(umpireLines(plays, umps)[0].runImpact).toBeNull()
  })

  it('sums to about zero across the league, since every umpire is measured against the rest', () => {
    const seqs = ['BKP', 'KBP', 'BBKP', 'KKBK', 'BKBBP', 'BBBB']
    const plays = Array.from({ length: 600 }, (_, i) => pa(`g${i % 12}`, seqs[(i * 7 + (i % 12)) % seqs.length], null, `p${i % 5}`, `b${i % 9}`))
    const umps = new Map(Array.from({ length: 12 }, (_, i) => [`g${i}`, `Ump ${i % 4}`] as [string, string]))
    const total = umpireLines(plays, umps).reduce((a, l) => a + l.aboveExpected, 0)
    const takes = umpireLines(plays, umps).reduce((a, l) => a + l.takes, 0)
    expect(Math.abs(total)).toBeLessThan(0.05 * takes)
  })
})

describe('umpireGame', () => {
  it('is the umpire line summed over one game, from the same scored takes', () => {
    const plays = [
      ...many(40, () => pa('big1', 'KBP')), ...many(40, () => pa('big2', 'KBP')),
      ...many(40, () => pa('a1', 'BKP')), ...many(40, () => pa('c1', 'BKP')),
    ]
    const umps = new Map([['big1', 'Big'], ['big2', 'Big'], ['a1', 'Ames'], ['c1', 'Cole']])
    const scored = scoreTakes(plays, umps)
    const one = umpireGame(scored, 'big1')!
    const two = umpireGame(scored, 'big2')!
    const season = umpireLines(plays, umps).find(l => l.umpire === 'Big')!
    expect(one.umpire).toBe('Big')
    expect(one.takes).toBe(80)
    expect(one.aboveExpected + two.aboveExpected).toBeCloseTo(season.aboveExpected, 9)
    expect(umpireGame(scored, 'nope')).toBeNull()
  })
})

describe('teamFavor', () => {
  // Two teams, every game between them. Big calls the 0-0 take a strike; the others a ball. Big's
  // games put Hawks on the mound for twice as many takes, so the extra strikes go Hawks' way.
  const half = (game: string, bat: string, seq: string, k: number) =>
    many(k, () => ({ ...pa(game, seq, null, bat === 'H' ? 'pO' : 'pH'), team_id: bat }))
  const plays = [
    ...half('big1', 'O', 'KBP', 60), ...half('big1', 'H', 'KBP', 30),
    ...half('a1', 'O', 'BKP', 45), ...half('a1', 'H', 'BKP', 45),
    ...half('c1', 'O', 'BKP', 45), ...half('c1', 'H', 'BKP', 45),
  ]
  const umps = new Map([['big1', 'Big'], ['a1', 'Ames'], ['c1', 'Cole']])
  const scored = scoreTakes(plays, umps, new Map([['0-0', 0.1], ['1-0', 0.1], ['0-1', 0.1]]))
  const bat = (t: { battingTeam: string | null }) => t.battingTeam
  const pitch = (t: { battingTeam: string | null }) => (t.battingTeam === 'H' ? 'O' : t.battingTeam === 'O' ? 'H' : null)
  const favor = teamFavor(scored, bat, pitch)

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
    expect(favor.find(x => x.teamId === 'H')!.pitching.takes).toBe(plays.filter(p => p.team_id === 'O').length * 2)
  })

  it('leaves out takes whose teams it cannot name', () => {
    expect(teamFavor(scored, () => null, pitch)).toEqual([])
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
  })) as unknown as Parameters<typeof umpireSeason>[1]
  const umps = new Map([['r1', 'Ann'], ['p1', 'Ann'], ['r2', 'Bea'], ['p2', 'Bea'], ['r3', 'Cal'], ['r4', 'Cal']])
  let seq = 0
  const plays = games.flatMap(g => Array.from({ length: 40 }, (_, i) => ({
    game_id: g.id, sequence: seq++, inning: 1 + Math.floor(i / 6), half: i % 2 ? 'bottom' : 'top', team_id: i % 2 ? 'H' : 'A',
    batter_id: `b${i % 9}`, batter_name: null, pitcher_id: i % 2 ? 'pa' : 'ph', pitcher_name: null,
    outs: i % 3, first_base: null, second_base: null, third_base: null,
    event_type: i % 4 === 0 ? 'walk' : 'strikeout', runs_scored: 0, narrative: null,
    pitch_sequence: (g.id === 'r1' || g.id === 'p2') ? 'KBKBC' : 'BKBBKS',
  }))) as unknown as Parameters<typeof umpireSeason>[0]

  it('sums only the slice, against expected rates from every game', () => {
    const both = umpireSeason(plays, games, umps, 'all')
    const regular = umpireSeason(plays, games, umps, 'regular')
    const post = umpireSeason(plays, games, umps, 'postseason')
    expect(new Set(regular.scored.map(t => t.gameId))).toEqual(new Set(['r1', 'r2', 'r3', 'r4']))
    expect(new Set(post.scored.map(t => t.gameId))).toEqual(new Set(['p1', 'p2']))
    // The same take, the same expected rate, whichever slice it is summed in.
    const exp = (s: typeof both) => s.scored.filter(t => t.gameId === 'r1').map(t => t.expected)
    expect(exp(regular)).toEqual(exp(both))
    expect(regular.lines.find(l => l.umpire === 'Ann')!.games).toBe(1)
    expect(both.lines.find(l => l.umpire === 'Ann')!.games).toBe(2)
    expect(post.lines.map(l => l.umpire).sort()).toEqual(['Ann', 'Bea'])
  })

  it("adds a game's figure up to its umpire's line under any slice that holds it", () => {
    for (const scope of ['regular', 'postseason', 'all'] as const) {
      const zone = umpireSeason(plays, games, umps, scope)
      for (const line of zone.lines) {
        const ids = [...new Set(zone.scored.filter(t => t.umpire === line.umpire).map(t => t.gameId))]
        const sum = ids.reduce((a, id) => a + umpireGame(zone.scored, id)!.aboveExpected, 0)
        expect(sum).toBeCloseTo(line.aboveExpected, 9)
      }
    }
  })
})
