// Whether the search box's question readers answer a text today: the misses digest's "Reads now".
//
// A miss logged in October may have been answered by a reader built since, and a digest that keeps
// listing it sends the owner to build something that exists. So each phrasing is run again through
// the same readers the box runs (the order in CommandPalette.tsx, as the corpus test pins it). Only
// the question readers: a name, a team or a page found by the shell's own lists is not checked here,
// so a name miss never reads as answered. Loaded by /admin alone, on demand, since it pulls in every
// parser.

import {
  finderSuggestions, leaderSuggestions, paRecordQuestion, playerQuestionRows, recordSuggestions, scopedRankSuggestions,
  teamRankSuggestions, type FinderSection,
} from './finderSearch'
import { mightBeFinderQuestion } from './finderGate'
import type { RosterPlayer } from './league/playerQuestion'

export function readsNow(section: string, text: string, roster: readonly RosterPlayer[]): boolean {
  if (section !== 'wpbl' && section !== 'mlb') return false
  const s = section as FinderSection
  return playerQuestionRows(s, text, roster, id => id).length > 0
    || paRecordQuestion(s, text) != null
    || recordSuggestions(s, text).length > 0
    || teamRankSuggestions(s, text).length > 0
    || scopedRankSuggestions(s, text).length > 0
    || leaderSuggestions(s, text).length > 0
    || (mightBeFinderQuestion(text) && finderSuggestions(s, text).length > 0)
}
