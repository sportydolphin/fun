// THE SEARCH BOX'S QUESTION READERS, LISTED ONCE, in the order the box ranks their groups.
//
// Every pass that asks "what do these words answer" used to name the readers itself: the check for a
// miss, the closest reading of one, the related questions under an answer, a chip's lead row, the
// misses digest, and the corpus test, each its own hand-picked list in its own order. A reader added
// to one was missing from the rest: the closest-reading pass never had the rankings against a team
// or by position, so a miss one word away from one could not offer it (Dec 6, 2026). A pass now picks
// readers by what they are for, and a new reader joins every pass it fits.
//
// The rows are plain data. Icons, answers and what a pick does stay in CommandPalette.tsx.

import {
  finderSuggestions, leaderSuggestions, positionRankSuggestions, recordSuggestions, scopedRankSuggestions, teamRankSuggestions,
  type FinderSection, type LeaderOptions, type LeaderSuggestion,
} from './finderSearch'
import { mightBeFinderQuestion } from './finderGate'

/** Which reader a row came from, which decides its group, its icon and its link's board. */
export type ReaderKind = 'record' | 'team_rank' | 'scoped_rank' | 'position_rank' | 'leader' | 'finder'

export interface ReaderRow {
  kind: ReaderKind
  key: string
  title: string
  subtitle: string
  href: string
  /** A record's part of its page to open at. */
  scrollTo?: string | null
  /** A leader row's ranking, for the section to name the leader. */
  leaderAsk?: LeaderSuggestion['ask']
}

interface Reader {
  kind: ReaderKind
  read: (section: FinderSection, text: string, opts: LeaderOptions) => ReaderRow[]
  /** Offered as the closest reading of a miss, the text read again with one word left out. */
  closest: boolean
  /** Its place among the related questions under a stat answer, which go season, one game, a team
   *  ("most home runs" offers the single-game record and the team ranking), or null for none. */
  related: number | null
}

/** The readers in the box's group order: Records, Team stats, Rankings, Find. The first to answer leads. */
export const QUESTION_READERS: readonly Reader[] = [
  {
    kind: 'record', closest: true, related: 2,
    read: (s, t) => recordSuggestions(s, t).map(r => ({ kind: 'record', key: r.key, title: r.title, subtitle: r.subtitle, href: r.href, scrollTo: r.scrollTo })),
  },
  {
    kind: 'team_rank', closest: true, related: 3,
    read: (s, t) => teamRankSuggestions(s, t).map(r => ({ kind: 'team_rank', key: r.key, title: r.title, subtitle: r.subtitle, href: r.href })),
  },
  {
    kind: 'scoped_rank', closest: true, related: null,
    read: (s, t) => scopedRankSuggestions(s, t).map(r => ({ kind: 'scoped_rank', key: r.key, title: r.title, subtitle: r.subtitle, href: r.href })),
  },
  {
    kind: 'position_rank', closest: true, related: null,
    read: (s, t) => positionRankSuggestions(s, t).map(r => ({ kind: 'position_rank', key: r.key, title: r.title, subtitle: r.subtitle ?? '', href: r.href })),
  },
  {
    kind: 'leader', closest: true, related: 1,
    read: (s, t, o) => leaderSuggestions(s, t, o).map(r => ({ kind: 'leader', key: r.key, title: r.title, subtitle: `${r.side} stats`, href: r.href, leaderAsk: r.ask })),
  },
  {
    kind: 'finder', closest: true, related: null,
    read: (s, t) => (mightBeFinderQuestion(t) ? finderSuggestions(s, t) : [])
      .map(r => ({ kind: 'finder', key: r.key, title: r.title, subtitle: r.subtitle, href: r.href })),
  },
]

/** Every row the question readers have for `text`, in the box's order, from the readers `which` picks. */
export function questionRows(section: FinderSection, text: string, opts: LeaderOptions = {},
  which: (r: Reader) => boolean = () => true): ReaderRow[] {
  return QUESTION_READERS.filter(which).flatMap(r => r.read(section, text, opts))
}

/** The readers the related questions read, in that pass's order. */
export const RELATED_READERS: readonly Reader[] = QUESTION_READERS.filter(r => r.related != null)
  .sort((a, b) => a.related! - b.related!)

/** Whether any question reader answers `text`: the first reader with a row says so, the rest are not run. */
export function anyQuestionRow(section: FinderSection, text: string, opts: LeaderOptions = {},
  which: (r: Reader) => boolean = () => true): boolean {
  return QUESTION_READERS.filter(which).some(r => r.read(section, text, opts).length > 0)
}
