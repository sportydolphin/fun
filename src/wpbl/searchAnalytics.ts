import { parseCompareText, parseFinderText, parseLeaderText } from '../league/finderParse'
import { mightBeFinderQuestion } from '../finderGate'
import { WPBL_FINDER_OPTS, WPBL_FINDER_SIDES } from './finderLink'

/**
 * The props of one `wpbl_searched` event: a settled query and what answered it.
 *
 * THE TYPED TEXT IS KEPT ONLY WHEN NOTHING ANSWERED, because that is the one case where the
 * string itself is the finding: a player the roster is missing, or a spelling the filter cannot
 * reach, neither of which anyone will ever report. A query that did match is already described by
 * whichever row the reader picked, so storing it would be collecting freeform text for nothing.
 * docs/ADMIN_ANALYTICS.md says the same and asks that nobody "make it consistent".
 *
 * THE BOX DECIDES WHAT A MISS IS (`answered`), since Dec 21, 2026. This used to infer one from the
 * counts below, which know nothing of the records, TrackMan, pitch rates, games or pages the box also
 * answers from, so answered questions filled the list of things to fix.
 *
 * A STAT QUESTION IS AN ANSWER. Since the search became the palette (Oct 14, 2026),
 * "5 strikeouts no walks" matches no player and is answered by a Find row instead. Counted as a
 * miss it put the reader's question into admin's "Matched nothing" list, which exists to name
 * players and spellings to fix, and pushed the miss rate up for a reason that is not bad search.
 * `finder` is how many readings the palette offered, from the same parser it uses.
 */
export function wpblSearchedProps(q: string, players: number, teams: number, answered: boolean): Record<string, unknown> {
  const finder = mightBeFinderQuestion(q) ? parseFinderText(q, [], WPBL_FINDER_SIDES, WPBL_FINDER_OPTS).length : 0
  // The same holds for a ranking ("most strikeouts") and a pair ("Whitmore vs Ibarra"), both read
  // since Oct 14, 2026.
  const leaders = parseLeaderText(q).length
  const compare = parseCompareText(q) ? 1 : 0
  return { length: q.length, players, teams, finder, leaders, compare, ...(!answered ? { q: q.slice(0, 40) } : {}) }
}
