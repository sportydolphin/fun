// The prospects table's columns, filters and sort, apart from React so the tests can pin them.
import {
  avg, bbPct, era, ip, kPct, obp, pct, rate3, fixed2, slg, whip, ageIn, SOURCE_LABELS,
  type Batting, type Pitching, type ScoutSummary,
} from './lines'
import { countryName } from '../intl/countries'

export type Role = 'hitters' | 'pitchers'

export interface Column {
  key: string
  label: string
  /** The sort value: higher sorts first unless `asc`. Null sorts last either way. */
  value: (s: ScoutSummary) => number | string | null
  show: (s: ScoutSummary) => string
  asc?: boolean
  /** Text columns sit left; numbers right. */
  text?: boolean
}

const b = (s: ScoutSummary): Batting => s.batting as Batting
const p = (s: ScoutSummary): Pitching => s.pitching as Pitching
const ops = (x: Batting) => { const o = obp(x), g = slg(x); return o === null || g === null ? null : o + g }
const years = (s: ScoutSummary) => (s.first === s.last ? String(s.last) : `${s.first}–${s.last}`)

const COMMON: Column[] = [
  { key: 'country', label: 'Country', value: s => countryName(s.person.country) || null, show: s => countryName(s.person.country) || '—', asc: true, text: true },
  { key: 'sources', label: 'Sources', value: s => s.sources.length, show: s => s.sources.map(x => SOURCE_LABELS[x] ?? x).join(', '), text: true },
  { key: 'years', label: 'Years', value: s => s.last, show: years },
  { key: 'age', label: 'Age', value: s => ageIn(s.person.birth_date, 2027), show: s => String(ageIn(s.person.birth_date, 2027) ?? '—'), asc: true },
]

export const HITTER_COLUMNS: Column[] = [
  ...COMMON,
  { key: 'g', label: 'G', value: s => b(s).g, show: s => String(b(s).g) },
  { key: 'pa', label: 'PA', value: s => b(s).pa, show: s => String(b(s).pa) },
  { key: 'avg', label: 'AVG', value: s => avg(b(s)), show: s => rate3(avg(b(s))) },
  { key: 'obp', label: 'OBP', value: s => obp(b(s)), show: s => rate3(obp(b(s))) },
  { key: 'slg', label: 'SLG', value: s => slg(b(s)), show: s => rate3(slg(b(s))) },
  { key: 'ops', label: 'OPS', value: s => ops(b(s)), show: s => rate3(ops(b(s))) },
  { key: 'd', label: '2B', value: s => b(s).d, show: s => String(b(s).d) },
  { key: 't', label: '3B', value: s => b(s).t, show: s => String(b(s).t) },
  { key: 'hr', label: 'HR', value: s => b(s).hr, show: s => String(b(s).hr) },
  { key: 'bb', label: 'BB', value: s => b(s).bb, show: s => String(b(s).bb) },
  { key: 'so', label: 'SO', value: s => b(s).so, show: s => String(b(s).so), asc: true },
  { key: 'sb', label: 'SB', value: s => b(s).sb, show: s => String(b(s).sb) },
]

export const PITCHER_COLUMNS: Column[] = [
  ...COMMON,
  { key: 'g', label: 'G', value: s => p(s).g, show: s => String(p(s).g) },
  { key: 'gs', label: 'GS', value: s => p(s).gs, show: s => String(p(s).gs) },
  { key: 'ip', label: 'IP', value: s => p(s).outs, show: s => ip(p(s).outs) },
  { key: 'era', label: 'ERA', value: s => era(p(s)), show: s => fixed2(era(p(s))), asc: true },
  { key: 'whip', label: 'WHIP', value: s => whip(p(s)), show: s => fixed2(whip(p(s))), asc: true },
  { key: 'kpct', label: 'K%', value: s => kPct(p(s)), show: s => pct(kPct(p(s))) },
  { key: 'bbpct', label: 'BB%', value: s => bbPct(p(s)), show: s => pct(bbPct(p(s))), asc: true },
  { key: 'so', label: 'SO', value: s => p(s).so, show: s => String(p(s).so) },
  { key: 'bb', label: 'BB', value: s => p(s).bb, show: s => String(p(s).bb), asc: true },
]

export const columnsFor = (role: Role): Column[] => (role === 'hitters' ? HITTER_COLUMNS : PITCHER_COLUMNS)

export interface Filters {
  role: Role
  query: string
  source: string | 'all'
  since: number
  /** Plate appearances for hitters, innings for pitchers. */
  min: number
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

export function filterRows(rows: readonly ScoutSummary[], f: Filters): ScoutSummary[] {
  const q = fold(f.query.trim())
  return rows.filter(s => {
    if (f.role === 'hitters' ? !s.batting : !s.pitching) return false
    if (f.role === 'hitters' ? (s.batting as Batting).pa < f.min : (s.pitching as Pitching).outs < f.min * 3) return false
    if (s.last < f.since) return false
    if (f.source !== 'all' && !s.sources.includes(f.source)) return false
    if (q && !fold(s.person.name).includes(q) && !fold(countryName(s.person.country)).includes(q)) return false
    return true
  })
}

export function sortRows(rows: readonly ScoutSummary[], col: Column, flip: boolean): ScoutSummary[] {
  const dir = (col.asc ? 1 : -1) * (flip ? -1 : 1)
  return [...rows].sort((x, y) => {
    const a = col.value(x), c = col.value(y)
    if (a === null && c === null) return x.person.name.localeCompare(y.person.name)
    if (a === null) return 1
    if (c === null) return -1
    const d = typeof a === 'string' || typeof c === 'string' ? String(a).localeCompare(String(c)) : a - c
    return d ? d * dir : x.person.name.localeCompare(y.person.name)
  })
}
