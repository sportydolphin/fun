import { describe, it, expect } from 'vitest'
import { runWpblFinder, EMPTY_FINDER_QUERY, decodeFinderQuery, encodeFinderQuery, finderFields, type FinderQuery } from '../derive/finder'
import { conditionsForPer, finderAsksStored, finderStoredCut, withoutStored, type FinderStoredFigure } from '../../league/finder'
import { finderStoredLookup } from '../finderStored'
import type { TrackedSeasonRow } from '../derive/trackedSeasonRow'
import type { WpblBattingLine, WpblGame, WpblPitchingLine, WpblPlayer } from '../types'

// FIND'S TRACKED STATS: a whole season's stored figure (`wpbl_tracked_seasons`), asked under its own
// gate, and never of a season a cut recounted.

const A = { id: 'a', name: 'Jaida Lee', team_id: 'NY' } as WpblPlayer
const B = { id: 'b', name: 'Ayami Sato', team_id: 'LA' } as WpblPlayer
const C = { id: 'c', name: 'Kelsie Rowe', team_id: 'LA' } as WpblPlayer
const PLAYERS = [A, B, C]
const GAMES = [{ id: 'g1', status: 'final', game_date: '2026-07-01', home_team_id: 'NY', away_team_id: 'LA', game_type: 'regular', counts_in_standings: true } as WpblGame]
const bat = (player_id: string): WpblBattingLine => ({
  id: player_id, game_id: 'g1', player_id, team_id: 'NY', ab: 4, r: 0, h: 1, doubles: 0, triples: 0, hr: 0, rbi: 0, bb: 0, so: 0,
  hbp: 0, sb: 0, cs: 0, sf: 0, sh: 0, ibb: 0, gdp: 0, tb: 1, lob: 0,
} as WpblBattingLine)
const pit = (player_id: string): WpblPitchingLine => ({
  id: player_id, game_id: 'g1', player_id, team_id: 'LA', outs: 15, bf: 20, h: 4, r: 1, er: 1, bb: 1, so: 5, hr: 0, pitches: 80,
  decision: null, gs: 1, hbp: 0, ibb: 0, wp: 0, bk: 0, strikes: 50, doubles: 0, triples: 0,
} as WpblPitchingLine)

const fig = (value: number, n: number, gate: number): FinderStoredFigure => ({ value, n, gate })
const stored = (by: Record<string, Record<string, FinderStoredFigure>>) =>
  (id: string) => (by[id] ? new Map(Object.entries(by[id])) : null)
const q = (o: Partial<FinderQuery> = {}): FinderQuery => ({ ...EMPTY_FINDER_QUERY, per: 'season', ...o })

describe('Find\'s stored season figures', () => {
  const XWOBA = { a: { xwoba: fig(0.412, 40, 30) }, b: { xwoba: fig(0.455, 12, 30) }, c: { xwoba: fig(0.351, 60, 30) } }

  it('are asked over a season, and never below their own gate', () => {
    const r = runWpblFinder('hitting', [bat('a'), bat('b'), bat('c')], [], PLAYERS, GAMES,
      q({ conditions: [{ field: 'xwoba', op: 'gte', value: 400 }] }), 50, null, { stored: stored(XWOBA) })
    // Sato's .455 is on 12 balls in play, under the 30 the Tracked view ranks at.
    expect(r.rows.map(x => [x.name, x.headline])).toEqual([['Jaida Lee', 412]])
  })

  it('order tempo quickest first', () => {
    const r = runWpblFinder('pitching', [], [pit('a'), pit('b'), pit('c')], PLAYERS, GAMES,
      q({ conditions: [{ field: 'tempo', op: 'lte', value: 200 }] }), 50, null,
      { stored: stored({ a: { tempo: fig(14.2, 30, 19) }, b: { tempo: fig(11.84, 25, 19) }, c: { tempo: fig(16, 40, 19) } }) })
    expect(r.rows.map(x => x.name)).toEqual(['Ayami Sato', 'Jaida Lee', 'Kelsie Rowe'])
    expect(r.rows[0].headline).toBe(118)
  })

  it('match nothing under a cut that recounts the season, and nothing without the stored rows', () => {
    const ask = { conditions: [{ field: 'xwoba', op: 'gte' as const, value: 300 }] }
    expect(runWpblFinder('hitting', [bat('a')], [], PLAYERS, GAMES, q({ ...ask, venue: 'home' }), 50, null, { stored: stored(XWOBA) }).total).toBe(0)
    expect(runWpblFinder('hitting', [bat('a')], [], PLAYERS, GAMES, q(ask)).total).toBe(0)
    expect(runWpblFinder('hitting', [bat('a')], [], PLAYERS, GAMES, q({ ...ask, teamId: 'NY' }), 50, null, { stored: stored(XWOBA) }).total).toBe(1)
  })

  it('are offered at the season grain only, and only where the section stores them', () => {
    const keys = (per: 'game' | 'season', st?: boolean) => finderFields('pitching', per, true, false, st).map(f => f.key)
    expect(keys('season')).toContain('tempo')
    expect(keys('game')).not.toContain('tempo')
    expect(keys('season', false)).not.toContain('tempo')
    expect(finderFields('hitting', 'season', true, true).map(f => f.key)).not.toContain('xwoba')
    expect(conditionsForPer('hitting', 'game', [{ field: 'xwoba', op: 'gte', value: 400 }])).toEqual([])
  })

  it('name the cut that keeps them off a question, and come off it', () => {
    expect(finderStoredCut('hitting', q())).toBeNull()
    expect(finderStoredCut('hitting', q({ teamId: 'NY' }))).toBeNull()
    expect(finderStoredCut('hitting', q({ hand: 'L' }))).toBe('Hand')
    expect(finderStoredCut('hitting', q({ conditions: [{ field: 'risp', op: 'eq', value: 1 }] }))).toBe('Situation')
    const both = q({ venue: 'home', conditions: [{ field: 'xwoba', op: 'gte', value: 400 }, { field: 'hr', op: 'gte', value: 1 }] })
    expect(withoutStored('hitting', both).conditions.map(c => c.field)).toEqual(['hr'])
    expect(finderAsksStored('hitting', both)).toBe(true)
    expect(finderAsksStored('hitting', q(), { key: 'ev', desc: true })).toBe(true)
  })

  it('travel in a link as the Tracked view names them', () => {
    const query = q({ conditions: [{ field: 'hardHitPct', op: 'gte', value: 400 }] })
    expect(decodeFinderQuery(encodeFinderQuery(query), 'hitting')).toEqual(query.conditions)
  })
})

describe('finderStoredLookup', () => {
  const row = (player_id: string, role: TrackedSeasonRow['role']): TrackedSeasonRow => ({
    season: 2026, scope: 'regular', player_id, role, stats: [{ key: 'tempo', value: 12, n: 30, gate: 19, rank: 1, of: 9, pct: 1 }],
  })

  it('reads the side\'s own rows, and takes the one season read for a row with no year', () => {
    const look = finderStoredLookup('pitching', [{ year: 2026, read: { current: true, rows: [row('a', 'pitching'), row('b', 'team_pitching')] } }])
    expect(look('a', null)?.get('tempo')?.value).toBe(12)
    expect(look('a', 2026)?.get('tempo')?.value).toBe(12)
    expect(look('b', null)).toBeNull()
  })

  it('leaves out rows of an older version', () => {
    const look = finderStoredLookup('pitching', [{ year: 2026, read: { current: false, rows: [row('a', 'pitching')] } }])
    expect(look('a', null)).toBeNull()
  })
})
