// Which games a day, "last" or "next" means. Apart from the parser (finderParse.ts, which reads the
// words) because MLB's section picks games without reading any: importing the parser for these two
// functions put its patterns in the section's own files, and Safari before 16.4 cannot load those.

/** When a game was asked for: a day, the latest one played, or the next one. */
export type GameWhen = { date: string } | 'last' | 'next'

/** A day as the schedules spell it. */
export const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** The games a `GameWhen` asks for, out of one pairing's or one team's games: every game on a day
 *  (a doubleheader is two), the latest played, the next to come, or with no day said, one of each.
 *  Played means started, so a game under way answers "last" as well as "today". */
export function pickGames<G>(games: readonly G[], when: GameWhen | null, today: string,
  dateOf: (g: G) => string, played: (g: G) => boolean): G[] {
  const sorted = [...games].sort((a, b) => dateOf(a).localeCompare(dateOf(b)))
  if (when && typeof when === 'object') return sorted.filter(g => dateOf(g) === when.date)
  const last = [...sorted].reverse().find(g => played(g) && dateOf(g) <= today)
  const next = sorted.find(g => !played(g) && dateOf(g) >= today)
  if (when === 'last') return last ? [last] : []
  if (when === 'next') return next ? [next] : []
  return [last, next].filter((g): g is G => g != null)
}

/** Today in the reader's own zone, as the schedules spell a day. */
export const todayIso = (now: Date = new Date()): string => isoDay(now)
