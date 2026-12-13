import { describe, it, expect } from 'vitest'
import { rankTracked, trackedSplits } from '../derive/trackedSeason'
import { TRACKED_SEASONS_VERSION, TRACKED_STATS, trackedSeasonsCurrent } from '../derive/trackedSeasonRow'
import type { ExplorerPitch } from '../derive/pitchExplorer'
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

  it('keeps the player strip to the figures it had, with the table-only ones stored beside them', () => {
    const strip = (role: string) => TRACKED_STATS.filter(d => d.role === role && d.strip).map(d => d.key)
    expect(strip('hitting')).toEqual(['exit', 'hardHit', 'xwoba', 'chase', 'zoneContact'])
    expect(strip('pitching')).toEqual(['fbVelo', 'spin', 'xwoba', 'zone', 'chase', 'xWhiff'])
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
