// A name typed with a slip in it: "Whitmor", "Ohatni", "Freddy Freman".
//
// THE SEARCH'S SECOND TRY, NEVER ITS FIRST. Both sections match names by plain substring, which is
// exact and cheap and must stay what answers a correct spelling: a fuzzy pass run alongside it
// would put "Ohl" next to "Oh" for a reader who typed exactly what they meant. So the sections call
// this only when the substring pass found nothing, which is also the one case that used to end in
// an empty box (and, on WPBL, in admin's list of queries that matched nothing).
//
// Every word typed has to land on a word of the name, either as the start of it (a name still being
// typed) or within a small edit distance of it or of its start. The allowance grows with the word,
// because one slip in a four-letter word is a quarter of it and in a nine-letter word is not.
// IMPORTS NOTHING, so both sections and the shell can use it without pulling in either section.

/** Lowercase, accents folded, punctuation gone: "José Ramírez" and "jose ramirez" are one name. */
export function foldName(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim()
}

/** Edits allowed for a typed word of this length. Under four letters a slip is not told apart from
 *  a different word, so short words must be exact. */
function allowance(len: number): number {
  return len < 4 ? 0 : len < 7 ? 1 : 2
}

/** Optimal string alignment distance: insertions, deletions, substitutions and one swap of
 *  neighbors, which is the commonest slip ("Ohatni"). Gives up past `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > max) return max + 1
  // Three rows, reused, rather than a fresh grid per call: search runs this against every surname
  // and stat word on each keystroke, and the grid's arrays were most of its cost (Nov 30, 2026).
  const n = b.length
  if (ROW.length <= n) { ROW = new Array<number>(n + 1); PREV = new Array<number>(n + 1); PREV2 = new Array<number>(n + 1) }
  let prev2 = PREV2, prev = PREV, row = ROW
  for (let j = 0; j <= n; j++) prev[j] = j
  for (let i = 1; i <= a.length; i++) {
    row[0] = i
    let rowMin = i
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1)
      row[j] = v
      if (v < rowMin) rowMin = v
    }
    if (rowMin > max) return max + 1
    const t = prev2; prev2 = prev; prev = row; row = t
  }
  return prev[n] > max ? max + 1 : prev[n]
}
let ROW: number[] = [], PREV: number[] = [], PREV2: number[] = []

/** How well one typed word fits one word of a name: 3 for its start, 2 for one slip of the whole
 *  word and 1.5 for two, 1 for a slip of its start (a name still being typed, with a slip in it), 0
 *  for no fit. The fewer slips win: "scihano" is one swap from Schiano and two letters from Shimano,
 *  and until Dec 1, 2026 the two tied and the roster's order picked Shimano (search scorecard). */
function wordFit(typed: string, word: string): number {
  if (word.startsWith(typed)) return 3
  const max = allowance(typed.length)
  if (!max) return 0
  const d = editDistance(typed, word, max)
  if (d <= max) return d <= 1 ? 2 : 1.5
  // The start may be a letter longer or shorter than the typed word: "mcul" left a letter out of
  // McCullough's "mccu" and matched no start of the same length (search scorecard, Dec 1, 2026).
  if (word.length > typed.length && [0, 1, -1].some(d => editDistance(typed, word.slice(0, typed.length + d), max) <= max)) return 1
  return 0
}

/** How well `query` fits `name`, 0 for not at all. Every typed word must fit a different word of
 *  the name. */
export function fuzzyNameScore(name: string, query: string): number {
  const typed = foldName(query).split(' ').filter(Boolean)
  const words = foldName(name).split(' ').filter(Boolean)
  if (!typed.length || !words.length || typed.length > words.length) return 0
  const used = new Set<number>()
  let score = 0
  for (const t of typed) {
    let best = 0, at = -1
    words.forEach((w, i) => {
      if (used.has(i)) return
      const f = wordFit(t, w)
      if (f > best) { best = f; at = i }
    })
    if (!best) return 0
    used.add(at)
    score += best
  }
  return score
}

/** `items` that fit `query`, best first. `namesOf` is every name an item answers to (a team's city,
 *  nickname and abbreviation), and the best of them counts. */
export function fuzzyMatches<T>(items: readonly T[], query: string, namesOf: (t: T) => string[]): T[] {
  return items
    .map(item => ({ item, score: Math.max(0, ...namesOf(item).map(n => fuzzyNameScore(n, query))) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(x => x.item)
}

/**
 * Where the typed words sit in a name, as [start, end) ranges of the name as written, for the search
 * rows to bold: "zett" in "Alyssa Zettlemoyer", "benitez" in "Samaria Benítez". Folded like every
 * match here, so an accent or an apostrophe typed or left out still lines up.
 *
 * A word lands on the start of a word of the name. Only a single typed word may land inside one
 * ("sullivan" in "O'Sullivan"), as the search's own substring pass lets it; with several words, the
 * one that is not part of the name ("Whitmore avg") would otherwise light up three letters of it.
 */
export function matchRanges(name: string, query: string): [number, number][] {
  // The folded name, one entry per character kept, each pointing back at its place in `name`.
  const at: number[] = []
  let folded = ''
  for (let i = 0; i < name.length; i++) {
    const f = foldName(name[i])
    if (f) { folded += f; at.push(i) }
    else if (/\s/.test(name[i]) && folded && !folded.endsWith(' ')) { folded += ' '; at.push(i) }
  }
  const typed = foldName(query).split(' ').filter(Boolean)
  const out: [number, number][] = []
  for (const w of typed) {
    let pos = -1
    for (let i = folded.indexOf(w); i >= 0; i = folded.indexOf(w, i + 1)) {
      if (i === 0 || folded[i - 1] === ' ') { pos = i; break }
    }
    if (pos < 0 && typed.length === 1) pos = folded.indexOf(w)
    if (pos >= 0) out.push([at[pos], at[pos + w.length - 1] + 1])
  }
  out.sort((a, b) => a[0] - b[0])
  return out.reduce<[number, number][]>((m, r) => {
    const last = m[m.length - 1]
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
    else m.push(r)
    return m
  }, [])
}

/**
 * A name as the play log writes it, found on one game's sheet. The log and the box score spell
 * people differently: "Samaria Benitez" for Samaria Benítez, "Val Perez" for Valerie Perez, "Emi
 * Saki" for Emi Saiki, "Suzu Naraski" for Suzu Narasaki. Matched exactly, these dropped a third of
 * 2026's substitutions, and every one left a position blank for the rest of the game (Dec 4, 2026,
 * measured against RetroWPBL's fielders).
 *
 * Exact after folding accents and case first; then a fuzzy fit, every word of the written name to a
 * different word of one sheet name, with as many words on each side, and only if one name fits best.
 * A sheet is about two dozen people, so a slip cannot reach someone else, and "Kim" alone, which two
 * players share, fits neither.
 */
export function sheetMatcher<T>(entries: readonly (readonly [string, T])[]): (written: string) => T | null {
  const exact = new Map<string, T | null>()
  for (const [name, v] of entries) {
    const k = foldName(name)
    exact.set(k, exact.has(k) ? null : v)
  }
  return (written) => {
    const k = foldName(written)
    if (!k) return null
    if (exact.has(k)) return exact.get(k) ?? null
    const words = k.split(' ').length
    let best = 0, hit: T | null = null, tie = false
    for (const [name, v] of entries) {
      if (foldName(name).split(' ').length !== words) continue
      const s = fuzzyNameScore(name, written)
      if (s > best) { best = s; hit = v; tie = false } else if (s > 0 && s === best) tie = true
    }
    return tie ? null : hit
  }
}
