// The scouting hub's lines (docs/SCOUTING_HUB.md): one person's stats from one event of one
// source, kept in the source's own field names and read here into one shape. Pure, so the page,
// the loader and the tests share it.

import { ERA_BASIS_CANONICAL } from '../wpbl/stats'

/** A row of `scout_all_lines()`: a WPBL season, or an event from a stored source. */
export interface ScoutLine {
  person_id: string
  source: string
  event_key: string
  season: number
  event: string
  team: string | null
  level: string
  batting: Record<string, number | unknown> | null
  pitching: Record<string, number | unknown> | null
  url: string | null
}

/** A row of `scout_all_people()`. */
export interface ScoutPerson {
  id: string
  name: string
  country: string | null
  wpbl_player_id: string | null
  bats: string | null
  throws: string | null
  position: string | null
  birth_date: string | null
  /** The year alone, where the source gives no date (WBSC's rosters). */
  birth_year: number | null
  rostered: boolean
}

export interface Batting { g: number; pa: number; ab: number; h: number; d: number; t: number; hr: number; bb: number; hbp: number; sf: number; sh: number; so: number; sb: number; cs: number; r: number; rbi: number }
export interface Pitching { g: number; gs: number; outs: number; h: number; r: number; er: number; bb: number; hbp: number; so: number; hr: number; bf: number }

const n = (o: Record<string, unknown> | null, k: string): number => {
  const v = o?.[k]
  return typeof v === 'number' && Number.isFinite(v) ? v : 0
}

/** A line's batting, whatever the source called its fields. Plate appearances are counted when
 *  the source does not give them (the WPBL's seasons don't), so every line has the same PA. */
export function battingOf(line: Pick<ScoutLine, 'batting'>): Batting | null {
  const b = line.batting
  if (!b) return null
  const ab = n(b, 'ab'), bb = n(b, 'bb'), hbp = n(b, 'hbp'), sf = n(b, 'sf'), sh = n(b, 'sh')
  // A source's own PA can be fewer than its parts (WBSC's 2018 World Cup has a line of 2 PA and
  // 3 AB), which would make OBP's denominator larger than the PA it qualifies on. The parts win.
  const pa = Math.max(n(b, 'pa'), ab + bb + hbp + sf + sh)
  if (pa === 0) return null
  return {
    g: n(b, 'g'), pa, ab, h: n(b, 'h'), d: n(b, 'doubles'), t: n(b, 'triples'), hr: n(b, 'hr'),
    bb, hbp, sf, sh, so: n(b, 'so'), sb: n(b, 'sb'), cs: n(b, 'cs'), r: n(b, 'r'), rbi: n(b, 'rbi'),
  }
}

export function pitchingOf(line: Pick<ScoutLine, 'pitching'>): Pitching | null {
  const p = line.pitching
  if (!p) return null
  const outs = n(p, 'outs'), bf = n(p, 'bf')
  if (outs === 0 && bf === 0) return null
  return {
    g: n(p, 'g'), gs: n(p, 'gs'), outs, h: n(p, 'h'), r: n(p, 'r'), er: n(p, 'er'), bb: n(p, 'bb'),
    hbp: n(p, 'hbp'), so: n(p, 'so'), hr: n(p, 'hr'), bf,
  }
}

const add = <T extends object>(a: T, b: T): T =>
  Object.fromEntries(Object.keys(a).map(k => [k, (a as Record<string, number>)[k] + (b as Record<string, number>)[k]])) as T

export const sumBatting = (xs: readonly Batting[]): Batting | null => xs.length ? xs.reduce(add) : null
export const sumPitching = (xs: readonly Pitching[]): Pitching | null => xs.length ? xs.reduce(add) : null

export const avg = (b: Batting): number | null => b.ab ? b.h / b.ab : null
export const obp = (b: Batting): number | null => {
  const d = b.ab + b.bb + b.hbp + b.sf
  return d ? (b.h + b.bb + b.hbp) / d : null
}
export const slg = (b: Batting): number | null => b.ab ? (b.h + b.d + 2 * b.t + 3 * b.hr) / b.ab : null

/** ERA on the WPBL's basis (`ERA_BASIS_CANONICAL`, 7 today), whatever basis the source printed:
 *  the World Cup and the WPBL play seven, and one basis is the only way two sources' ERAs sit in
 *  one column. Never a literal, so a change of the WPBL's basis moves this page with the rest. */
export const ERA_INNINGS = ERA_BASIS_CANONICAL
export const era = (p: Pitching): number | null => p.outs ? (p.er * ERA_INNINGS * 3) / p.outs : null
export const whip = (p: Pitching): number | null => p.outs ? ((p.h + p.bb) * 3) / p.outs : null
/** Batters faced, counted when the source left them out. Only ever an undercount. */
const faced = (p: Pitching): number => p.bf || p.outs + p.h + p.bb + p.hbp
export const kPct = (p: Pitching): number | null => faced(p) ? p.so / faced(p) : null
export const bbPct = (p: Pitching): number | null => faced(p) ? p.bb / faced(p) : null
export const ip = (outs: number): string => `${Math.floor(outs / 3)}.${outs % 3}`

/** ".412" under 1, "1.105" over it: a stat table's rate. */
export const rate3 = (x: number | null): string => {
  if (x === null) return '—'
  const s = x.toFixed(3)
  return x < 1 ? s.slice(1) : s
}
export const fixed2 = (x: number | null): string => (x === null ? '—' : x.toFixed(2))
export const pct = (x: number | null): string => (x === null ? '—' : `${(100 * x).toFixed(1)}`)

/** "45 PA, .312/.400/.500" and "20.1 IP, 2.10 ERA" over a person's lines, or null for neither. */
export function lineSummary(lines: readonly ScoutLine[]): { bat: string | null; pit: string | null } {
  const b = sumBatting(lines.map(battingOf).filter(x => x !== null))
  const p = sumPitching(lines.map(pitchingOf).filter(x => x !== null))
  return {
    bat: b && b.pa ? `${b.pa} PA, ${rate3(avg(b))}/${rate3(obp(b))}/${rate3(slg(b))}` : null,
    pit: p && p.outs ? `${ip(p.outs)} IP, ${fixed2(era(p))} ERA` : null,
  }
}

export const SOURCE_LABELS: Readonly<Record<string, string>> = {
  wpbl: 'WPBL',
  wbsc: 'World Cup',
  'wbsc-asia': 'Asia (WBSC)',
  'wbsc-americas': 'Americas (WBSC)',
  'wbsc-europe': 'Europe (WBSC)',
  venezuela: 'Venezuela',
  japan: 'Japan',
}

/** What the list shows of one person: every source summed, plus where and when they last played. */
export interface ScoutSummary {
  person: ScoutPerson
  sources: string[]
  first: number
  last: number
  teams: string[]
  batting: Batting | null
  pitching: Pitching | null
}

export function summarize(people: readonly ScoutPerson[], lines: readonly ScoutLine[]): ScoutSummary[] {
  const by = new Map<string, ScoutLine[]>()
  for (const l of lines) {
    const xs = by.get(l.person_id)
    if (xs) xs.push(l)
    else by.set(l.person_id, [l])
  }
  return people.flatMap(person => {
    const ls = by.get(person.id) ?? []
    if (!ls.length) return []
    const seasons = ls.map(l => l.season)
    const recent = [...ls].sort((a, b) => b.season - a.season)
    return [{
      person,
      sources: [...new Set(ls.map(l => l.source))].sort(),
      first: Math.min(...seasons),
      last: Math.max(...seasons),
      teams: [...new Set(recent.map(l => l.team).filter((t): t is string => !!t))],
      batting: sumBatting(ls.map(battingOf).filter((b): b is Batting => b !== null)),
      pitching: sumPitching(ls.map(pitchingOf).filter((p): p is Pitching => p !== null)),
    }]
  })
}

/** Age on June 1 of `season`, the middle of a WPBL summer. Null without a birth date. */
export function ageIn(birth: string | null, season: number): number | null {
  if (!birth) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(birth)
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  return season - y - (mo > 6 || (mo === 6 && d > 1) ? 1 : 0)
}

/** Age in `season` from a birth date, or from the year alone (the age reached during that year)
 *  when that is all the source gives. */
export function ageOf(p: Pick<ScoutPerson, 'birth_date' | 'birth_year'>, season: number): number | null {
  return ageIn(p.birth_date, season) ?? (p.birth_year ? season - p.birth_year : null)
}

/** RFC 4180 CSV: every field quoted, so a name with a comma or a quote survives Excel. */
export function toCsv(rows: readonly (readonly (string | number | null)[])[]): string {
  return rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n')
}
