// /admin's weekly misses digest: the text the search box offered nothing for, grouped by phrasing.
//
// WHY GROUP BY SHAPE, NOT BY TEXT. A reader asking "Whitmore first hr" and another asking "Sato
// first hr" want the same reader built; listed as text they are two rows of one each, and the
// question that most needs building looks no bigger than a typo. So a player's name, a team, a year
// and a number each become a slot ("[player] first hr"), and the phrasings that share a shape are one
// group, counted by the browsers behind them.
//
// WHY NOT IN SQL. The names are the roster's, and the slots must match how the box itself reads a
// name (accents folded, a surname alone), which lives here in TypeScript. `admin_search_misses` hands
// over each week's text; everything after that is this file.
//
// IMPORTS NOTHING from either section, so the admin bundle pulls in a roster only when it passes one.

import { foldName } from './fuzzyName'

export interface WeekMiss {
  week: string
  section: string
  q: string
  events: number
  browsers: number
  last_at: string
  first_at: string
}

export interface MissDigestData {
  excluded_browsers: number
  /** Monday of each week in the window, newest first. */
  weeks: string[]
  misses: WeekMiss[]
}

export const EMPTY_MISS_DIGEST: MissDigestData = { excluded_browsers: 0, weeks: [], misses: [] }

/** What a slot stands for, as the digest prints it. */
export type MissSlot = 'player' | 'team' | 'year' | 'number'

export interface MissGroup {
  /** The shape every phrasing in the group shares: "[player] first hr". */
  shape: string
  section: string
  /** Distinct browsers over the group's phrasings that week. */
  browsers: number
  events: number
  /** The phrasings themselves, most browsers first. */
  phrasings: WeekMiss[]
  /** No phrasing of this shape missed in any earlier week. */
  isNew: boolean
}

export interface MissVocab {
  /** Full names, each also matched by its last word. */
  players: readonly string[]
  /** Every word or phrase that names a team: city, nickname, abbreviation. */
  teams: readonly string[]
}

/** Words a surname must not take over: a player called "Hit" would swallow every stat question. */
const NOT_A_NAME = new Set([
  'most', 'best', 'first', 'last', 'game', 'games', 'home', 'runs', 'run', 'hit', 'hits', 'out', 'outs',
  'walk', 'walks', 'save', 'saves', 'win', 'wins', 'loss', 'era', 'today', 'live', 'all', 'time',
])

interface Matcher { words: string[]; slot: MissSlot }

/** Phrases to slot, longest first, so "new york" is one team and not "new" and a stray "york". */
export function missMatchers(vocab: MissVocab): Matcher[] {
  const out: Matcher[] = []
  const seen = new Set<string>()
  const add = (phrase: string, slot: MissSlot) => {
    const words = foldName(phrase).split(' ').filter(Boolean)
    const key = words.join(' ')
    if (!words.length || seen.has(key)) return
    if (words.length === 1 && (NOT_A_NAME.has(key) || key.length < 3)) return
    seen.add(key)
    out.push({ words, slot })
  }
  for (const t of vocab.teams) add(t, 'team')
  for (const p of vocab.players) {
    add(p, 'player')
    const parts = foldName(p).split(' ')
    if (parts.length > 1) add(parts[parts.length - 1], 'player')
  }
  return out.sort((a, b) => b.words.length - a.words.length)
}

/** The shape of one miss: names, teams, years and numbers as slots, the rest as typed. */
export function missShape(q: string, matchers: readonly Matcher[]): string {
  // Matched folded, printed as typed: "pa/ip" must stay "pa/ip", not "paip".
  const typed = q.replace(/[’']s\b/g, '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/\s+/).filter(Boolean)
  const words = typed.map(foldName)
  const out: string[] = []
  for (let i = 0; i < words.length;) {
    const m = matchers.find(x => x.words.every((w, k) => words[i + k] === w))
    if (m) { out.push(`[${m.slot}]`); i += m.words.length; continue }
    const w = words[i]
    out.push(/^(19|20)\d\d$/.test(w) ? '[year]' : /^\d+(st|nd|rd|th)?$/.test(w) ? '[number]' : typed[i])
    i++
  }
  return out.join(' ')
}

/** Folds each group that reads as the start of a longer one into it: "can" and "cana" were
 *  "canada" still being typed when the box closed, and three rows of one say less than one of
 *  three. The longer shape with the most browsers takes it. */
function foldPrefixes(groups: MissGroup[]): MissGroup[] {
  const bySize = [...groups].sort((a, b) => a.shape.length - b.shape.length)
  const gone = new Set<MissGroup>()
  for (const g of bySize) {
    const into = groups
      .filter(o => o !== g && !gone.has(o) && o.section === g.section && o.shape.length > g.shape.length && o.shape.startsWith(g.shape))
      .sort((a, b) => b.browsers - a.browsers || b.shape.length - a.shape.length)[0]
    if (!into) continue
    into.browsers += g.browsers
    into.events += g.events
    into.phrasings.push(...g.phrasings)
    into.isNew &&= g.isNew
    gone.add(g)
  }
  return groups.filter(g => !gone.has(g))
}

/** One week's misses grouped by shape, biggest first. A shape is new when no earlier week in the
 *  window, nor any miss of its phrasings before the window, had it. */
export function digestWeek(data: MissDigestData, week: string, vocab: MissVocab): MissGroup[] {
  const matchers = missMatchers(vocab)
  const shapeOf = new Map<string, string>()
  const shape = (m: WeekMiss) => {
    const k = `${m.section}\u0000${m.q}`
    let s = shapeOf.get(k)
    if (s == null) { s = missShape(m.q, matchers); shapeOf.set(k, s) }
    return s
  }
  // Shapes seen before this week: in an earlier week of the window, or a phrasing whose first miss
  // ever came before the week began (which covers the weeks before the window).
  const earlier = new Set<string>()
  for (const m of data.misses) {
    if (m.week < week || m.first_at.slice(0, 10) < week) earlier.add(`${m.section}\u0000${shape(m)}`)
  }
  const groups = new Map<string, MissGroup>()
  for (const m of data.misses) {
    if (m.week !== week) continue
    const s = shape(m)
    const key = `${m.section}\u0000${s}`
    const g = groups.get(key) ?? { shape: s, section: m.section, browsers: 0, events: 0, phrasings: [], isNew: !earlier.has(key) }
    // Browsers are summed over phrasings: one browser typing two phrasings of a shape counts twice,
    // which is fine for ranking and says so nowhere it would mislead.
    g.browsers += m.browsers
    g.events += m.events
    g.phrasings.push(m)
    groups.set(key, g)
  }
  const folded = foldPrefixes([...groups.values()])
  for (const g of folded) g.phrasings.sort((a, b) => b.browsers - a.browsers || b.events - a.events || a.q.localeCompare(b.q))
  return folded.sort((a, b) =>
    b.browsers - a.browsers || b.events - a.events || b.phrasings.length - a.phrasings.length || a.shape.localeCompare(b.shape))
}

/** "Nov 24–30", or across a month "Nov 30–Dec 6": the week the digest shows. */
export function weekLabel(monday: string): string {
  const [y, mo, d] = monday.split('-').map(Number)
  const start = new Date(Date.UTC(y, mo - 1, d))
  const end = new Date(Date.UTC(y, mo - 1, d + 6))
  const month = (t: Date) => t.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })
  return start.getUTCMonth() === end.getUTCMonth()
    ? `${month(start)} ${start.getUTCDate()}–${end.getUTCDate()}`
    : `${month(start)} ${start.getUTCDate()}–${month(end)} ${end.getUTCDate()}`
}
