import { describe, it, expect } from 'vitest'
import { eraScale, panelRates, pitchingRuns, rankTracked, trackedSplits, xEra } from '../derive/trackedSeason'
import { EMPTY_XLINE, isBarrel, type ExpectedStats, type PricedBall, type XLine } from '../derive/expectedStats'
import { emptyDiscipline } from '../derive/discipline'
import type { WpblBattingLine, WpblPitchingLine } from '../types'
import { TRACKED_SEASONS_VERSION, TRACKED_STATS, trackedSeasonsCurrent } from '../derive/trackedSeasonRow'
import type { ExplorerPitch } from '../derive/pitchExplorer'
import { PANEL_SECTIONS } from '../player/panelSections'
import type { WpblGame } from '../types'

type Fig = Map<string, { gate: number; byPlayer: Map<string, { value: number; n: number }> }>
const fig = (key: string, gate: number, rows: [string, number, number][]): Fig =>
  new Map([[key, { gate, byPlayer: new Map(rows.map(([id, value, n]) => [id, { value, n }])) }]])

describe('rankTracked', () => {
  it('ranks the qualified only, and prints the rest with no percentile', () => {
    const rows = rankTracked({ hitting: fig('exit', 30, [['a', 75, 40], ['b', 70, 35], ['c', 90, 5]]), pitching: new Map(), fielding: new Map() }, 2026, 'regular')
    const stat = (id: string) => rows.find(r => r.player_id === id)!.stats[0]
    expect(stat('a')).toMatchObject({ rank: 1, of: 2, pct: 1 })
    expect(stat('b')).toMatchObject({ rank: 2, of: 2, pct: 0 })
    // The fastest number, on five balls: shown, not ranked, and not counted in anyone's field.
    expect(stat('c')).toMatchObject({ value: 90, n: 5, rank: null, pct: null, of: 2 })
  })

  it('places a player at half the gate or more among the qualified, as provisional only', () => {
    const rows = rankTracked({
      hitting: fig('exit', 30, [['a', 75, 40], ['b', 70, 35], ['c', 72, 15], ['d', 99, 14]]), pitching: new Map(), fielding: new Map(),
    }, 2026, 'regular')
    const stat = (id: string) => rows.find(r => r.player_id === id)!.stats[0]
    // Between the two qualified hitters, and still no rank or percentile.
    expect(stat('c')).toMatchObject({ rank: null, pct: null, provisional: 0.5 })
    // Under half the gate: nothing to place, however good the number.
    expect(stat('d').provisional).toBeUndefined()
    expect(stat('a').provisional).toBeUndefined()
  })

  it('reads a low-is-better stat the right way round', () => {
    const rows = rankTracked({ hitting: fig('chase', 10, [['a', 0.2, 20], ['b', 0.3, 20], ['c', 0.4, 20]]), pitching: new Map(), fielding: new Map() }, 2026, 'regular')
    const a = rows.find(r => r.player_id === 'a')!.stats[0]
    expect(a.rank).toBe(1)
    expect(a.pct).toBe(1)
  })

  it('ties at the printed precision, sharing the better rank and the middle of the block', () => {
    // 0.3001 and 0.2999 both print as 30.0%: the same figure to a reader, so the same place.
    const rows = rankTracked({
      hitting: new Map(),
      pitching: fig('zone', 10, [['a', 0.3001, 20], ['b', 0.2999, 20], ['c', 0.5, 20]]),
      fielding: new Map(),
    }, 2026, 'regular')
    const s = (id: string) => rows.find(r => r.player_id === id)!.stats[0]
    expect(s('c').rank).toBe(1)
    expect(s('a').rank).toBe(2)
    expect(s('b').rank).toBe(2)
    expect(s('a').pct).toBeCloseTo(0.25)
  })

  it('prints an unranked stat for everyone and ranks nobody on it', () => {
    // The outfield's catch rates: one season's chances do not measure the fielder (trackedSeasonRow.ts).
    const rows = rankTracked({ hitting: new Map(), pitching: new Map(), fielding: fig('catchPct', 10, [['a', 0.9, 40], ['b', 0.7, 30]]) }, 2026, 'regular')
    for (const r of rows) expect(r.stats[0]).toMatchObject({ rank: null, pct: null, of: 0, gate: 0 })
    expect(rows.find(r => r.player_id === 'a')!.stats[0].value).toBe(0.9)
  })

  it('ranks pop time low to high past its five throws', () => {
    const rows = rankTracked({ hitting: new Map(), pitching: new Map(), fielding: fig('pop', 5, [['a', 2.2, 8], ['b', 2.5, 11], ['c', 1.9, 2]]) }, 2026, 'regular')
    const s = (id: string) => rows.find(r => r.player_id === id)!.stats[0]
    expect(s('a')).toMatchObject({ rank: 1, of: 2 })
    expect(s('b')).toMatchObject({ rank: 2, of: 2 })
    expect(s('c')).toMatchObject({ rank: null, n: 2 })
  })

  it("keeps a two-way player's roles apart", () => {
    const rows = rankTracked({ hitting: fig('exit', 1, [['a', 70, 5]]), pitching: fig('spin', 1, [['a', 2000, 5]]), fielding: new Map() }, 2026, 'all')
    expect(rows.map(r => `${r.player_id}:${r.role}:${r.scope}`)).toEqual(['a:hitting:all', 'a:pitching:all'])
  })
})

describe('TRACKED_STATS', () => {
  it('names each stat once per role, since a row finds its figure by key', () => {
    const ids = TRACKED_STATS.map(d => `${d.role}:${d.key}`)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('draws only ranked stats on the percentile panel, each one stored', () => {
    for (const sections of Object.values(PANEL_SECTIONS)) {
      for (const s of sections) {
        for (const key of s.keys) {
          const def = TRACKED_STATS.find(d => d.role === s.role && d.key === key)
          expect(def, `${s.role}:${key}`).toBeDefined()
          expect(def?.ranked, `${s.role}:${key}`).not.toBe(false)
        }
      }
    }
  })
})

describe('trackedSplits', () => {
  const games = [{ id: 'g1', game_date: '2026-07-01', status: 'final', game_type: 'regular' }] as unknown as WpblGame[]
  const pitch = (o: Partial<ExplorerPitch>): ExplorerPitch => ({
    id: Math.random().toString(), game_id: 'g1', batterId: 'b', type: 'Fastball', estimated: false,
    call: 'ball', final: false, pa: null, event: null, ...o,
  }) as ExplorerPitch

  it('counts swings, whiffs and the plate appearance under the pitch it ended on', () => {
    const out = trackedSplits([
      pitch({ call: 'swinging' }),
      pitch({ call: 'foul' }),
      pitch({ type: 'Slider', call: 'inplay', final: true, pa: { ab: 1, h: 1, hr: 0, xbh: 1, bb: 0, so: 0 }, event: 'double' }),
      pitch({ type: 'Curveball', call: null }),
    ], games, 'regular').get('b')!
    expect(out.map(t => t.group)).toEqual(['fastball', 'breaking'])
    expect(out[0]).toMatchObject({ pitches: 2, called: 2, swings: 2, whiffs: 1, ab: 0 })
    expect(out[1]).toMatchObject({ pitches: 2, called: 1, swings: 1, ab: 1, h: 1, tb: 2 })
  })

  it('leaves out an estimated type and anything outside the three groups', () => {
    const out = trackedSplits([pitch({ estimated: true }), pitch({ type: 'Other' }), pitch({ type: 'Knuckleball' })], games, 'regular')
    expect(out.size).toBe(0)
  })
})

describe('trackedSeasonsCurrent', () => {
  const row = (inputs_at: string, version = TRACKED_SEASONS_VERSION) => ({ version, inputs_at })
  it('holds only while every row was read at or past the marker, at this version', () => {
    expect(trackedSeasonsCurrent([row('2026-12-12T22:18:22.713Z')], '2026-12-12T22:18:22.713535+00:00')).toBe(true)
    expect(trackedSeasonsCurrent([row('2026-12-12T22:18:22.713Z')], '2026-12-12T22:19:00Z')).toBe(false)
    expect(trackedSeasonsCurrent([row('2026-12-12T22:19:00Z', TRACKED_SEASONS_VERSION - 1)], '2026-12-12T22:18:00Z')).toBe(false)
    expect(trackedSeasonsCurrent([], '2026-12-12T22:18:00Z')).toBe(false)
    expect(trackedSeasonsCurrent([row('2026-12-12T22:19:00Z')], null)).toBe(false)
  })
})

describe('panelRates', () => {
  const ball = (batter: string, xba: number, xslg: number, launch: number): PricedBall =>
    ({ game_id: 'g', sequence: 1, batter_id: batter, pitcher_id: 'p', exit: 90, launch, result: 'out', xba, xwoba: 0, xslg })
  const run = (src: Partial<Parameters<typeof panelRates>[2]>) => {
    const hitting: Fig = new Map(), pitching: Fig = new Map()
    const gates: Record<string, number> = {}
    panelRates((fig, key, gate, id, value, n) => {
      if (!id || value == null) return
      const f = fig.get(key) ?? { gate, byPlayer: new Map() }
      f.byPlayer.set(id, { value, n }); fig.set(key, f); gates[key] = gate
    }, { hitting, pitching }, {
      balls: null, discipline: null, batting: [], pitching: [], pitches: [],
      lineKey: l => l.player_id, pitchKey: p => p.pitcherId, ...src,
    }, stat => ({ barrel: 30, whiffHit: 27, whiffPit: 75, kHit: 33, kPit: 57, bbPit: 60, extension: 75 })[stat])
    const at = (f: Fig, key: string, id: string) => f.get(key)?.byPlayer.get(id)
    return { hit: (k: string, id: string) => at(hitting, k, id), pit: (k: string, id: string) => at(pitching, k, id), gates }
  }

  it('reads a barrel as xBA .500 and xSLG 1.500, both ends in', () => {
    expect(isBarrel(0.5, 1.5)).toBe(true)
    expect(isBarrel(0.499, 2)).toBe(false)
    expect(isBarrel(0.9, 1.499)).toBe(false)
  })

  it('counts barrels and sweet spots over each batter\'s priced balls', () => {
    const r = run({ balls: [ball('a', 0.8, 2.5, 28), ball('a', 0.3, 0.4, 8), ball('a', 0.2, 0.2, -10), ball('a', 0.1, 0.1, 33)] })
    expect(r.hit('barrel', 'a')).toEqual({ value: 0.25, n: 4 })
    expect(r.hit('sweetSpot', 'a')).toEqual({ value: 0.5, n: 4 })
    expect(r.gates.barrel).toBe(30)
    expect(r.gates.sweetSpot).toBe(0)
  })

  it('takes K% and BB% off the box score, per plate appearance and per batter faced', () => {
    const bat = { player_id: 'a', team_id: 'SF', ab: 8, bb: 1, hbp: 0, sf: 1, sh: 0, so: 2 } as WpblBattingLine
    const pit = (bf: number | null, so: number, bb: number) => ({ player_id: 'p', team_id: 'SF', bf, so, bb }) as WpblPitchingLine
    const r = run({ batting: [bat, bat], pitching: [pit(20, 5, 2), pit(null, 9, 9)] })
    expect(r.hit('kPct', 'a')).toEqual({ value: 0.2, n: 20 })
    expect(r.hit('bbPct', 'a')).toEqual({ value: 0.1, n: 20 })
    // The line with no batters faced is left out whole, not counted on top of someone else's.
    expect(r.pit('kPct', 'p')).toEqual({ value: 0.25, n: 20 })
    expect(r.pit('bbPct', 'p')).toEqual({ value: 0.1, n: 20 })
    expect(r.gates.bbPct).toBe(60)
  })

  it('averages extension over the pitches that have one, and Whiff% over swings', () => {
    const pt = (ext: number | null) => ({ pitcherId: 'p', extension: ext }) as ExplorerPitch
    const c = { ...emptyDiscipline(), swings: 10, whiffs: 3 }
    const r = run({ pitches: [pt(6), pt(5), pt(null), pt(0)], discipline: { hitting: new Map([['a', c]]), pitching: new Map([['p', c]]) } })
    expect(r.pit('extension', 'p')).toEqual({ value: 5.5, n: 2 })
    expect(r.hit('whiff', 'a')).toEqual({ value: 0.3, n: 10 })
    expect(r.pit('whiff', 'p')).toEqual({ value: 0.3, n: 10 })
  })
})

describe('xERA and pitching run value', () => {
  // A league line shaped like 2026's: 2,166 batters faced, 605 hits, 277 walks, 57 home runs.
  const league: XLine = { ...EMPTY_XLINE, pa: 2166, ab: 1850, wDen: 2166, xh: 605, xtb: 860, xhr: 57, reach: 300, wNum: 700, xwNum: 700 }
  const x = { league, scale: 1.1, batting: new Map(), pitching: new Map(), balls: [] } as unknown as ExpectedStats
  const lines = [{ bf: 2166, outs: 1224, er: 365, r: 475 }] as WpblPitchingLine[]
  const line = (f: number, hr = f): XLine => ({
    ...EMPTY_XLINE, wDen: 60, pa: 60, xh: (605 / 2166) * 60 * f, xtb: (860 / 2166) * 60 * f, xhr: (57 / 2166) * 60 * hr, reach: (300 / 2166) * 60 * f,
  })

  it("puts the league's own line at the league's ERA", () => {
    const s = eraScale(lines, x)!
    expect(s.lgEra).toBeCloseTo((365 / (1224 / 3)) * 7, 6)
    expect(xEra(league, s)).toBeCloseTo(s.lgEra, 6)
  })

  it('rises with runners allowed and never goes below zero', () => {
    const s = eraScale(lines, x)!
    const eras = [0, 0.2, 0.6, 1, 1.4].map(f => xEra(line(f), s)!)
    for (let i = 1; i < eras.length; i++) expect(eras[i]).toBeGreaterThan(eras[i - 1])
    expect(eras[0]).toBe(0)
    expect(eras[1]).toBeGreaterThan(0)
  })

  it('has nothing to say without innings or with no outs', () => {
    expect(eraScale([], x)).toBeNull()
    const s = eraScale(lines, x)!
    expect(xEra({ ...EMPTY_XLINE, wDen: 5, xh: 5, xtb: 5 }, s)).toBeNull()
  })

  it("is runs saved against the league's rate, and nothing for an average pitcher", () => {
    expect(pitchingRuns({ ...EMPTY_XLINE, wDen: 100, wNum: (700 / 2166) * 100 }, league)).toBeCloseTo(0, 9)
    expect(pitchingRuns({ ...EMPTY_XLINE, wDen: 100, wNum: (700 / 2166) * 100 - 5 }, league)).toBeCloseTo(5, 9)
    expect(pitchingRuns(EMPTY_XLINE, league)).toBeNull()
  })
})
