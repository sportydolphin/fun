// The 2027 draft pool's rows and columns, apart from the table that draws them so the rules can be
// tested: which side a player's numbers come from, what a sample has to be, how a column sorts.
//
// THE LEAGUE'S ORDER IS THE DEFAULT. The pool is a list the league published, and any other opening
// order would read as our ranking of it.
import { battingFromCounts, pitchingFromCounts, plateAppearances, fmtRate, fmtTwo, ERA_BASIS_CANONICAL, type WpblBattingCounts, type WpblPitchingCounts } from './stats'
import { avgOf, obpOf, slgOf, perInnings } from '../league/rates'
import { outsToIp } from './innings'
import { fmtSpeed } from '../lib/units'
import { DRAFT_POOL_RETURNING, club2026 } from './offseason2027'
import { listedGroups, positionParts, NEED_GROUPS, type NeedGroup } from './draftNeeds'
import { OFF_SIDE_PA, OFF_SIDE_OUTS } from './draftBoard'
import type { UnitSystem } from '../UnitsContext'
import type { PoolTracked } from './api/draftTracked'
import type { WpblPlayer } from './types'

export type PoolSide = 'pitching' | 'hitting'

interface BatNumbers { pa: number; avg: number | null; obp: number | null; slg: number | null; ops: number | null; hr: number; sb: number }
interface PitNumbers { g: number; outs: number; era: number | null; whip: number | null; so: number; bb: number }

export interface PoolRow {
  id: string
  /** Undefined until the players load. */
  player?: WpblPlayer
  /** As the league lists it; empty for a new player it named no position for. */
  pos: string
  /** The side the league files the player under. */
  side: PoolSide
  bat: BatNumbers | null
  pit: PitNumbers | null
  /** Tracked figures whose sample is big enough to show, by `side:key`. */
  tracked: ReadonlyMap<string, number>
  /** A new player's national-team events: "4 events, 2016–2026". */
  events: string | null
  eventCount: number
}

/**
 * A tracked figure shows from HALF its ranking gate (15 balls in play for exit velocity, 38 pitches
 * for a fastball), the player page's own line for a provisional mark. The full gate would leave most
 * of the pool blank, and these are the players with the least 2026 playing time.
 */
export function trackedShown(rows: readonly PoolTracked[]): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>()
  for (const r of rows) {
    const mine = out.get(r.playerId) ?? new Map<string, number>()
    for (const s of r.stats) if (s.gate > 0 && s.n * 2 >= s.gate) mine.set(`${r.role}:${s.key}`, s.value)
    out.set(r.playerId, mine)
  }
  return out
}

const NONE: ReadonlyMap<string, number> = new Map()

/** The league's 31, in its order. Drawable before anything has loaded. */
export function returningRows(
  byId: ReadonlyMap<string, WpblPlayer>, batting: ReadonlyMap<string, WpblBattingCounts>, pitching: ReadonlyMap<string, WpblPitchingCounts>,
  tracked: ReadonlyMap<string, ReadonlyMap<string, number>>,
): PoolRow[] {
  return DRAFT_POOL_RETURNING.map(({ id, group, pos }) => {
    const b = batting.get(id), p = pitching.get(id)
    const bt = b && battingFromCounts(b), pt = p && pitchingFromCounts(p)
    const pa = bt ? plateAppearances(bt) : 0
    return {
      id, player: byId.get(id), pos, side: group === 'Pitchers' ? 'pitching' : 'hitting',
      bat: bt && pa ? { pa, avg: bt.avg, obp: bt.obp, slg: bt.slg, ops: bt.ops, hr: bt.hr, sb: bt.sb } : null,
      pit: pt && (pt.outs || pt.bf) ? { g: pt.g, outs: pt.outs, era: pt.era, whip: pt.whip, so: pt.so, bb: pt.bb } : null,
      tracked: tracked.get(id) ?? NONE, events: null, eventCount: 0,
    }
  })
}

/**
 * A player the league named for the draft who has no WPBL season. EVERY NATIONAL-TEAM EVENT WE HOLD,
 * COMBINED: the latest alone is a week of games, and one new player's was a 4.000 slugging average on
 * four plate appearances. Their own table, never the returning players' columns, since the two were
 * not played against the same teams. Everything absent is a dash.
 */
export function newRow(player: WpblPlayer): PoolRow {
  const pos = player.position ?? ''
  const events = [...(player.pool?.world_cup ?? []), ...(player.pool?.regional ?? [])]
  const b = { pa: 0, ab: 0, h: 0, bb: 0, hbp: 0, sf: 0, tb: 0, hr: 0, sb: 0 }
  const p = { g: 0, outs: 0, er: 0, h: 0, bb: 0, so: 0 }
  for (const e of events) {
    if (e.batting) for (const k of Object.keys(b) as (keyof typeof b)[]) b[k] += e.batting[k]
    if (e.pitching) for (const k of Object.keys(p) as (keyof typeof p)[]) p[k] += e.pitching[k]
  }
  const obp = obpOf(b), slg = slgOf(b)
  const years = events.map(e => e.year)
  const from = Math.min(...years), to = Math.max(...years)
  return {
    id: player.id, player, pos, side: listedGroups(pos)[0] === 'P' ? 'pitching' : 'hitting',
    bat: b.pa ? { pa: b.pa, avg: avgOf(b), obp, slg, ops: obp != null && slg != null ? obp + slg : null, hr: b.hr, sb: b.sb } : null,
    pit: p.outs ? { g: p.g, outs: p.outs, era: perInnings(p.er, p.outs, ERA_BASIS_CANONICAL), whip: (p.h + p.bb) / (p.outs / 3), so: p.so, bb: p.bb } : null,
    tracked: NONE,
    events: events.length ? `${events.length} ${events.length === 1 ? 'event' : 'events'}, ${from === to ? from : `${from}–${to}`}` : null,
    eventCount: events.length,
  }
}

// ─── Columns ─────────────────────────────────────────────────────────────────────────────────────

export interface PoolCol {
  key: string
  head: string
  /** The figure in full, for the header's title and the phone's Sort menu. */
  title: string
  /** Null draws a dash and sorts last. */
  value: (r: PoolRow) => number | null
  show: (v: number, units: UnitSystem) => string
  /** Lower is better, so the first press puts the lowest on top. */
  asc?: boolean
  /** An average, so it needs a sample (`isThin`). */
  rate?: PoolSide
  /** Only in the widest layout (`poolLayout`): the ones a narrower table can spare. */
  wide?: boolean
}

const int = (v: number) => String(v)
const bat = (key: keyof BatNumbers, head: string, title: string, show: PoolCol['show'], more?: Partial<PoolCol>): PoolCol =>
  ({ key, head, title, value: r => r.bat?.[key] ?? null, show, ...more })
const pit = (key: keyof PitNumbers, head: string, title: string, show: PoolCol['show'], more?: Partial<PoolCol>): PoolCol =>
  ({ key: `p-${key}`, head, title, value: r => r.pit?.[key] ?? null, show, ...more })
const radar = (side: PoolSide, stat: string, head: string, title: string, show: PoolCol['show'], more?: Partial<PoolCol>): PoolCol =>
  ({ key: stat, head, title, value: r => r.tracked.get(`${side}:${stat}`) ?? null, show, ...more })

const IP = pit('outs', 'IP', 'Innings pitched', v => outsToIp(v))
const ERA = pit('era', 'ERA', 'Earned run average', v => fmtTwo(v), { asc: true, rate: 'pitching' })
const K = pit('so', 'K', 'Strikeouts', int)
const FASTBALL = radar('pitching', 'fbVelo', 'Fastball', 'Fastball velocity', (v, u) => fmtSpeed(v, u))
const PA = bat('pa', 'PA', 'Plate appearances', int)
const AVG = bat('avg', 'AVG', 'Batting average', v => fmtRate(v), { rate: 'hitting' })
const OBP = bat('obp', 'OBP', 'On-base percentage', v => fmtRate(v), { rate: 'hitting' })
const SLG = bat('slg', 'SLG', 'Slugging percentage', v => fmtRate(v), { rate: 'hitting' })
const OPS = bat('ops', 'OPS', 'On-base plus slugging', v => fmtRate(v), { rate: 'hitting' })
const EXIT = radar('hitting', 'exit', 'Exit velo', 'Exit velocity', (v, u) => fmtSpeed(v, u))

/** The sample an average needs, the same cut as the Draft chart's "20+ PA / 5+ IP" (DraftValue.tsx). */
export const THIN_PA = 20, THIN_IP = 5
/** Whether a row's average in this column is from too few chances: it is drawn gray, and a sort lists
 *  it after every full sample, since a .500 on six plate appearances otherwise led the pool. */
export function isThin(r: PoolRow, col: Pick<PoolCol, 'rate'>): boolean {
  if (!col.rate) return false
  return col.rate === 'hitting' ? (r.bat?.pa ?? 0) < THIN_PA : (r.pit?.outs ?? 0) < THIN_IP * 3
}

/** The other side of a player's game, when it is real work: under three games' worth, a pitcher's one
 *  plate appearance would read as a .000 hitter. Words under the name, since a column of its own was a
 *  dash for all but a few. */
export function offSide(r: PoolRow, shown: PoolSide): string | null {
  if (shown === 'pitching') return r.bat && (r.bat.pa >= OFF_SIDE_PA || r.pos.includes('/')) ? `${r.bat.pa} PA, ${fmtRate(r.bat.ops)} OPS` : null
  return r.pit && (r.pit.outs >= OFF_SIDE_OUTS || r.pos.includes('/')) ? `${outsToIp(r.pit.outs)} IP, ${fmtTwo(r.pit.era)} ERA` : null
}

export const POOL_COLS: Readonly<Record<PoolSide | 'new', readonly PoolCol[]>> = {
  pitching: [
    pit('g', 'G', 'Games pitched', int, { wide: true }), IP, ERA,
    pit('whip', 'WHIP', 'Walks and hits per inning', v => fmtTwo(v), { asc: true, rate: 'pitching' }), K,
    pit('bb', 'BB', 'Walks', int, { asc: true, wide: true }), FASTBALL,
    radar('pitching', 'maxVelo', 'Max velo', 'Max velocity', (v, u) => fmtSpeed(v, u), { wide: true }),
    radar('pitching', 'spin', 'Spin', 'Spin rate', v => Math.round(v).toLocaleString('en-US'), { wide: true }),
    radar('pitching', 'whiff', 'Whiff%', 'Whiff rate', v => (100 * v).toFixed(1)),
  ],
  hitting: [
    PA, AVG, { ...OBP, wide: true }, { ...SLG, wide: true }, OPS, bat('hr', 'HR', 'Home runs', int),
    bat('sb', 'SB', 'Stolen bases', int, { wide: true }), EXIT,
    radar('hitting', 'maxExit', 'Max EV', 'Max exit velocity', (v, u) => fmtSpeed(v, u), { wide: true }),
  ],
  new: [PA, AVG, { ...OBP, wide: true }, { ...SLG, wide: true }, OPS, IP, ERA, K],
}

/**
 * How much of a table the card has room for, by its width in REM: the columns hold type, so what fits
 * depends on the reader's text size as much as on the window. By breakpoint, the 760px table was right
 * at the default size and ran its figures together at Large text and on a zoomed desktop.
 * - rows: no table, a list with four figures a player (every phone);
 * - narrow: the main columns; mid: and room under the name for a two-way player's other side; wide: every column.
 */
export type PoolLayout = 'rows' | 'narrow' | 'mid' | 'wide'
export const poolLayout = (rem: number): PoolLayout => (rem < 40 ? 'rows' : rem < 50 ? 'narrow' : rem < 62 ? 'mid' : 'wide')

/** A phone row's four figures, and the shorter names two of them go by there. */
export const PHONE_COLS: Readonly<Record<PoolSide | 'new', readonly PoolCol[]>> = {
  pitching: [IP, ERA, K, { ...FASTBALL, head: 'FB' }],
  hitting: [PA, AVG, OPS, { ...EXIT, head: 'EV' }],
  new: [PA, AVG, OPS, IP],
}
/** A new pitcher leads with pitching; nobody new has a tracked pitch. */
export const phoneCols = (table: PoolSide | 'new', r: PoolRow): readonly PoolCol[] =>
  table === 'new' && r.side === 'pitching' ? [IP, ERA, K, PA] : PHONE_COLS[table]

// ─── The position filter and the sort ────────────────────────────────────────────────────────────

/** 'all', a group (`NeedGroup`) or one infield position. */
export type PositionFilter = string
const INFIELD = ['1B', '2B', '3B', 'SS'] as const
export const POSITION_FILTERS: readonly { value: PositionFilter; label: string }[] = [
  { value: 'all', label: 'All positions' },
  ...NEED_GROUPS.flatMap(g => [{ value: g.key as string, label: g.label }, ...(g.key === 'IF' ? INFIELD.map(p => ({ value: p as string, label: p })) : [])]),
]

/** Whether a listing passes. A player listed only "IF" is an infielder and not a shortstop: the
 *  league did not say which, so neither does the filter. */
export function matchesPosition(pos: string, f: PositionFilter): boolean {
  if (f === 'all') return true
  return (INFIELD as readonly string[]).includes(f) ? positionParts(pos).includes(f) : listedGroups(pos).includes(f as NeedGroup)
}

/** Whether a new player passes. The league has named most of them with no position, and a filter that
 *  read that as "none" hid a national-team pitcher from Pitchers. One with no listing is a pitcher if
 *  they have pitched (`OFF_SIDE_OUTS`), and stays in view under every other position unless their
 *  numbers are all pitching: nothing says they do not play there. */
export function matchesNew(r: PoolRow, f: PositionFilter): boolean {
  if (f === 'all' || listedGroups(r.pos).length) return matchesPosition(r.pos, f)
  return f === 'P' ? hasPitched(r) || !r.bat && !r.pit : !!r.bat || !r.pit
}
const hasPitched = (r: PoolRow) => (r.pit?.outs ?? 0) >= OFF_SIDE_OUTS

/** Players still to be drafted at each position, for the Pool column. A player counts at each position
 *  listed; a new one with none counts only as a pitcher who has pitched, since a guess at the rest
 *  would put one player at every position. */
export function poolCounts(returning: readonly PoolRow[], fresh: readonly PoolRow[], drafted: { has(id: string): boolean }): Record<NeedGroup, number> {
  const out: Record<NeedGroup, number> = { P: 0, C: 0, IF: 0, OF: 0 }
  for (const r of [...returning, ...fresh]) {
    if (drafted.has(r.id)) continue
    const listed = listedGroups(r.pos)
    for (const g of listed.length ? listed : hasPitched(r) ? ['P' as const] : []) out[g]++
  }
  return out
}

export interface PoolSort { key: string; asc: boolean }

/** A header's next press: best first, then reversed, then back to the league's order. */
export function nextSort(cur: PoolSort | null, col: Pick<PoolCol, 'key' | 'asc'>): PoolSort | null {
  const first = !!col.asc
  if (cur?.key !== col.key) return { key: col.key, asc: first }
  return cur.asc === first ? { key: col.key, asc: !first } : null
}

export const NAME_COL = { key: 'name', asc: true } as const

/** `rows` in the sort's order. A table without that column keeps the league's order, as does a tie,
 *  and a small sample (`isThin`), then a player with no figure, is last whichever way it runs. */
export function sortPool(rows: readonly PoolRow[], sort: PoolSort | null, cols: readonly PoolCol[]): PoolRow[] {
  if (!sort) return [...rows]
  const way = sort.asc ? 1 : -1
  if (sort.key === NAME_COL.key) {
    // By last name, the way a roster is read.
    const last = (r: PoolRow) => (r.player?.name ?? '').split(' ').slice(1).join(' ')
    return [...rows].sort((a, b) => way * last(a).localeCompare(last(b)))
  }
  const col = cols.find(c => c.key === sort.key)
  if (!col) return [...rows]
  return [...rows].sort((a, b) => {
    const va = col.value(a), vb = col.value(b)
    if (va == null || vb == null) return Number(va == null) - Number(vb == null)
    const thin = Number(isThin(a, col)) - Number(isThin(b, col))
    if (thin) return thin
    return way * (va - vb)
  })
}

/** "2026 BOS · B/T L/L · Age 23", or a new player's country. */
export function poolFacts(p: WpblPlayer): string {
  const team = club2026(p.id)
  const hand = p.bats || p.throws ? `B/T ${p.bats ?? '—'}/${p.throws ?? '—'}` : null
  return [p.pool ? p.pool.country : team && `2026 ${team}`, hand, p.age != null ? `Age ${p.age}` : null].filter(Boolean).join(' · ')
}
