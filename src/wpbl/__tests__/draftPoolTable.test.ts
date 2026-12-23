import { describe, it, expect } from 'vitest'
import {
  returningRows, newRow, trackedShown, sortPool, nextSort, matchesPosition, matchesNew, poolCounts, offSide, phoneCols, poolLayout, POOL_COLS, type PoolRow,
} from '../draftPoolTable'
import type { InternationalEvent } from '../../intl/wbsc/international'
import type { WpblPlayer } from '../types'

const row = (id: string, more: Partial<PoolRow>): PoolRow =>
  ({ id, pos: 'SS', side: 'hitting', bat: null, pit: null, tracked: new Map(), events: null, eventCount: 0, ...more })
const bat = (pa: number, ops: number) => ({ pa, avg: null, obp: null, slg: null, ops, hr: 0, sb: 0 })
const pit = (outs: number, era: number) => ({ g: 1, outs, era, whip: 1, so: 1, bb: 1 })
const ids = (rows: PoolRow[]) => rows.map(r => r.id).join('')

describe('the pool before anything loads', () => {
  it("is the league's 31 in its order, 8 of them pitchers", () => {
    const rows = returningRows(new Map(), new Map(), new Map(), new Map())
    expect(rows).toHaveLength(31)
    expect(rows.slice(0, 8).every(r => r.side === 'pitching')).toBe(true)
    expect(rows.filter(r => r.side === 'pitching')).toHaveLength(8)
  })
})

describe('tracked figures', () => {
  const stat = (key: string, n: number, gate: number) => ({ key, value: 70, n, gate, rank: null, of: 0, pct: null })
  it('show from half the ranking gate', () => {
    const got = trackedShown([{ playerId: 'a', role: 'hitting', stats: [stat('exit', 15, 30), stat('maxExit', 14, 30)] }])
    expect([...got.get('a')!.keys()]).toEqual(['hitting:exit'])
  })
})

describe('sorting', () => {
  const rows = [row('a', { bat: bat(50, 0.5) }), row('b', {}), row('c', { bat: bat(20, 0.9) }), row('d', { bat: bat(20, 0.7) })]
  it('puts a player with no figure last both ways', () => {
    expect(ids(sortPool(rows, { key: 'ops', asc: false }, POOL_COLS.hitting))).toBe('cdab')
    expect(ids(sortPool(rows, { key: 'ops', asc: true }, POOL_COLS.hitting))).toBe('adcb')
  })
  it('puts an average from a small sample after every full one, both ways, and a count where it falls', () => {
    const few = [row('x', { bat: bat(6, 1.2) }), ...rows]
    expect(ids(sortPool(few, { key: 'ops', asc: false }, POOL_COLS.hitting))).toBe('cdaxb')
    expect(ids(sortPool(few, { key: 'ops', asc: true }, POOL_COLS.hitting))).toBe('adcxb')
    expect(ids(sortPool(few, { key: 'pa', asc: true }, POOL_COLS.hitting))).toBe('xcdab')
  })
  it("keeps the league's order for a tie, and in a table without the column", () => {
    expect(ids(sortPool(rows, { key: 'pa', asc: false }, POOL_COLS.hitting))).toBe('acdb')
    expect(ids(sortPool(rows, { key: 'ops', asc: false }, POOL_COLS.pitching))).toBe('abcd')
  })
  it('goes best first, reversed, then back to the league', () => {
    const era = { key: 'p-era', asc: true }
    const one = nextSort(null, era), two = nextSort(one, era)
    expect([one, two, nextSort(two, era)]).toEqual([{ key: 'p-era', asc: true }, { key: 'p-era', asc: false }, null])
  })
})

describe('the layout', () => {
  it('follows the text size, not just the window', () => {
    // A 1258px card at the desktop's 20px rem holds every column; the same card at Large text does not.
    expect([poolLayout(1258 / 20), poolLayout(1258 / 23)]).toEqual(['wide', 'mid'])
    expect(poolLayout(343 / 16)).toBe('rows')
  })
})

describe('the position filter', () => {
  it('finds a two-way player at both, and never narrows "IF" to a spot', () => {
    expect([matchesPosition('OF/RHP', 'P'), matchesPosition('OF/RHP', 'OF'), matchesPosition('OF/RHP', 'IF')]).toEqual([true, true, false])
    expect([matchesPosition('IF/OF', 'IF'), matchesPosition('IF/OF', 'SS')]).toEqual([true, false])
    expect([matchesPosition('', 'all'), matchesPosition('', 'P')]).toEqual([true, false])
  })
})

describe('a new player with no listed position', () => {
  const pitched = row('p', { pos: '', bat: bat(29, 1.1), pit: pit(27, 3.89) }), batted = row('b', { pos: '', bat: bat(74, 1) })
  const listed = row('l', { pos: 'C', bat: bat(5, 1) }), blank = row('x', { pos: '' })
  const seen = (f: string) => ids([pitched, batted, listed, blank].filter(r => matchesNew(r, f)))
  it('is found under Pitchers by having pitched, and is never hidden by a position nobody ruled out', () => {
    expect([seen('all'), seen('P'), seen('C'), seen('SS')]).toEqual(['pblx', 'px', 'pblx', 'pbx'])
  })
  it('counts in the pool only as a pitcher, until drafted', () => {
    expect(poolCounts([row('a', { pos: 'RHP/OF' })], [pitched, batted, listed, blank], new Set())).toEqual({ P: 2, C: 1, IF: 0, OF: 1 })
    expect(poolCounts([row('a', { pos: 'RHP/OF' })], [pitched], new Set(['p']))).toEqual({ P: 1, C: 0, IF: 0, OF: 1 })
  })
})

describe('the other side of a game', () => {
  it('needs real work, unless the league lists both', () => {
    expect(offSide(row('a', { pit: pit(8, 9) }), 'hitting')).toBeNull()
    expect(offSide(row('a', { pit: pit(9, 9) }), 'hitting')).toBe('3.0 IP, 9.00 ERA')
    expect(offSide(row('a', { pos: 'RHP/OF', bat: bat(2, 0.5) }), 'pitching')).toBe('2 PA, .500 OPS')
  })
})

describe('a new player', () => {
  const event = (year: number, b: object | null, p: object | null) => ({ year, batting: b, pitching: p }) as unknown as InternationalEvent
  const line = (pa: number, ab: number, h: number, tb: number) => ({ pa, ab, h, tb, bb: pa - ab, hbp: 0, sf: 0, hr: 0, sb: 0 })
  const who = (position: string | null, world_cup: InternationalEvent[] | null, regional: InternationalEvent[] | null = null) =>
    ({ id: 'n', name: 'Ana Ruiz', position, pool: { country: 'USA', world_cup, regional } }) as unknown as WpblPlayer

  it('is a whole row of dashes with no events', () => {
    const r = newRow(who(null, null))
    expect(r).toMatchObject({ pos: '', bat: null, pit: null, events: null })
    expect(POOL_COLS.new.every(c => c.value(r) == null)).toBe(true)
  })

  it('combines every event, World Cup and regional', () => {
    const r = newRow(who(null, [event(2024, line(10, 8, 4, 6), null)], [event(2023, line(5, 4, 0, 0), { g: 2, outs: 27, er: 5, h: 9, bb: 0, so: 11 })]))
    expect(r.events).toBe('2 events, 2023–2024')
    expect(r.bat).toMatchObject({ pa: 15, slg: 0.5 })
    expect(r.pit!.era).toBeCloseTo(3.89, 2)
  })

  it('leads with pitching on a phone when listed as a pitcher', () => {
    expect(phoneCols('new', newRow(who('RHP', null))).map(c => c.head)).toEqual(['IP', 'ERA', 'K', 'PA'])
  })
})
