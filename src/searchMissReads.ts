// Whether the search box's question readers answer a text today: the misses digest's "Reads now".
//
// A miss logged in October may have been answered by a reader built since, and a digest that keeps
// listing it sends the owner to build something that exists. So each phrasing is run again through
// the same readers the box runs (searchReaders.ts). Only the question readers: a name, a team or a
// page found by the shell's own lists is not checked here, so a name miss never reads as answered.
// Loaded by /admin alone, on demand, since it pulls in every parser.

import { paRecordQuestion, playerQuestionRows, type FinderSection } from './finderSearch'
import { anyQuestionRow } from './searchReaders'
import type { RosterPlayer } from './league/playerQuestion'

export function readsNow(section: string, text: string, roster: readonly RosterPlayer[]): boolean {
  if (section !== 'wpbl' && section !== 'mlb') return false
  const s = section as FinderSection
  return playerQuestionRows(s, text, roster, id => id).length > 0
    || paRecordQuestion(s, text) != null
    || anyQuestionRow(s, text)
}
