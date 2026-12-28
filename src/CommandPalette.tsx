import React, { startTransition, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { unrepeated } from './searchRepeat'
import { Box, Dialog, GlobalStyles, IconButton, Typography, alpha, useMediaQuery, type Theme } from '@mui/material'
import { Link as LinkIcon, ManageSearch, Search, Article, Close, Leaderboard, CompareArrows, Groups, SportsBaseball, MenuBook, Person, TravelExplore, EmojiEvents, Tune, Flag, PlayCircleOutlined, Timeline, Event } from '@mui/icons-material'
import { setSearchQuery, type CompareRow, type CompareStat, type PlayAnswer, type LeaderAsk, type LeaderPeek, type PlayerQuestionRow, type PlayerStatAsk, type SearchBridgeState, type SearchResultRow, type PaletteContext, type PaletteContextRow } from './mlb/state/SearchBridgeContext'
import type { NavSection } from './sectionNav'
import { boardColumn, listSuggestions, type ListSuggestion, unrecordedSuggestions, paRecordQuestion, peekText, positionRankSuggestions, recordSuggestions, scopedRankSuggestions, clubPageSuggestions, definitionSuggestions, ruleSuggestions, finderSuggestions, leaderSuggestions, matchupSuggestions, sectionClubs, teamRankSuggestions, type FinderSection } from './finderSearch'
import { otherSectionPlayer, type OtherSectionRow } from './otherSection'
import { requestSectionScroll } from './lib/sectionScroll'
import { clearRecentQuestions, removeRecentQuestion, getRecentQuestions, getRowPicks, mergeRecent, recordRecentQuestion, recordRowPick, type RecentQuestion } from './lib/recentQuestions'
import { editDistance, matchRanges } from './lib/fuzzyName'
import { completeQuestion, typedPastStat, nameWords, narrowingPhrases, parseBarePair, parseCompareOpen, parseCompareText, parseStatCompare, parseGameQuery, parseLeagueText, parseSlateQuery, slateLabel as slateLabelOf, todayIso, typedDay, typedPart, typedPostseason, typedSeason, typedStat } from './league/finderParse'
import { mightBeFinderQuestion } from './finderGate'
import { groupOrder, type GroupSlot } from './searchGroupOrder'
import { anyQuestionRow, questionRows, QUESTION_READERS, RELATED_READERS, type ReaderKind, type ReaderRow } from './searchReaders'
import { firstFindText, occurrenceTitle, parseFirstText } from './league/firsts'
import { isModified, linkTo, navigate } from './nav'
import { track, EVENTS } from './lib/analytics'
import { chromePx, typePx } from './ui/scale'
import { ACCENT_EDGE, ICON_SIZE, TYPE_SCALE } from './ui/card'
import { pressable } from './ui/interaction'
import { SearchAvatar } from './ui/SearchAvatar'
import { canMorph, pickTransition } from './ui/pickStart'
import './ui/pickMorph.css'
import { VISUALLY_HIDDEN } from './ui/heading'
import { SearchPreviewPane, SearchPreviewStrip, STRIP_SX, type PreviewShape } from './SearchPreviewPane'
import { CHIPS_SX, QuestionChipsBar, type ChipPick } from './ui/searchChipsBar'
import { boxTopHref, type ChipReading } from './searchChips'
import { CURRENT_SEASON } from './mlb/constants'
import { WPBL_NAV, WPBL_AWARDS_PATH, WPBL_GAMES_BASE, WPBL_PLAYERS_BASE, wpblAskPath, wpblPathFor } from './wpbl/routes'
import { askFromLeader, askSlugFor } from './wpbl/ask'
import { WPBL_FINDER_CLUBS } from './wpbl/finderLink'
import { WPBL_FOOTER_PAGES } from './wpbl/morePages'
import { MLB_NAV, MLB_VIEW_PATHS, MLB_MORE } from './mlb/routes'
import { parseDeepLink, requestDeepLink } from './mlb/state/deepLink'

// The site's search: one box for a player, a team, a page, or a stat question.
//
// IT IS THE ONLY SEARCH. The field in the toolbar, the icon it folds to, "/" and Ctrl+K (Cmd+K) all
// open this (App.tsx). It drives the shared search bridge, so each section answers exactly as its
// own search always has: WPBL's rows and recents come from WpblApp, MLB's player and team results,
// recents from MlbStats, and every pick runs that section's own handler, which is
// what keeps the section's open events (`wpbl_search_picked`, `mlb_player_opened` from
// `header_search` or `recent`) counting the same things they did before the field became a button.
// On top of that it finds every tab and More page by name, and a stat question typed as words,
// which opens the Find board already asking it (src/finderSearch.ts).
//
// ITS OWN ANALYTICS ARE THREE EVENTS, and between them they account for every open:
// `command_palette_opened` (with how), then exactly one of `command_palette_picked` (what kind of
// row, where in the list, how much had been typed) or `command_palette_dismissed` (how much had
// been typed and how many rows were on offer when the reader gave up). An example question is a
// pick that keeps the palette open, so it can be followed by a second pick. See ADMIN_ANALYTICS.md.
//
// LAZY, and mounted only once it has been opened: nothing here is on the first paint, and the
// shell is the entry chunk.

// 'suggestion' is a player the empty box offers that the reader did not open before: WPBL's "Most
// searched" and "WAR leaders" (from Nov 30, 2026; they were 'recent' until then, which counted them
// as the reader's own). Before Oct 2026 it was MLB's "Your team" / "Trending" rows.
export type PickKind = 'club_page' | 'game' | 'matchup' | 'compare' | 'finder' | 'leader' | 'team_rank' | 'record' | 'first' | 'definition' | 'result' | 'other_section' | 'recent' | 'suggestion' | 'page' | 'action' | 'example' | 'context'

/** Something the site DOES rather than a page it has: dark mode, settings, feedback. The shell owns
 *  each one (its dialogs and the theme live there), so it hands them in. */
export interface PaletteAction {
  key: string
  title: string
  hint: string
  /** What a reader might type for it, besides the title. */
  words: string[]
  run: () => void
}

/** A group the palette shows before anything is typed: the recents, or players to suggest. Built by
 *  the shell from the search bridge, since only it holds both sections' shapes. */
export interface PaletteIdleGroup {
  label: string
  kind: 'recent' | 'suggestion'
  rows: SearchResultRow[]
  onClear?: () => void
  /** One row out of the list, by its key: Recent's × and Shift+Delete. */
  onRemove?: (rowKey: string) => void
}

interface Item {
  key: string
  kind: PickKind
  title: string
  subtitle?: string
  href?: string
  /** An address for a new tab only: a plain pick runs `onOpen` and nothing navigates to it. */
  tabHref?: string
  /** What Copy link copies when it is not the row's own link: a WPBL ranking's answer page
   *  (/wpbl/ask/most-home-runs-2026), which says the answer, where the Stats board it opens is the
   *  table. Only once the leader is read, since the address needs the year it was read for. */
  shareHref?: string
  avatar?: SearchResultRow['avatar']
  icon?: React.ReactNode
  /** Everything a pick does other than the navigation itself, which a link does on its own. */
  onOpen: () => void
  /** A player or team row only the forgiving pass found (SearchResultRow.forgiving). */
  forgiving?: boolean
  /** The section's own key for a player or team row, so the palette can note when it was opened. */
  rowKey?: string
  /** For a question row: the scroll its page is opened at, kept with it in Recent. */
  scrollTo?: string
  /** A question picked from Recent, which moves back to the front when asked again. */
  question?: RecentQuestion
  /** The row's answer to the question ("Jaida Lee leads with 23", "4 times · last Aug 30"), drawn
   *  on a line of its own between the title and the subtitle. Never kept in Recent: it goes stale. */
  answer?: string
  /** The answer is the row's season line rather than an answer to a typed stat: it reads in the
   *  subtitle's ink, since the name is what was asked for. */
  quiet?: boolean
  /** The name words typed, for a player or team row found by name: their letters are bolded in the
   *  title (`matchRanges`). Absent on a row the forgiving pass found, whose letters may not line up. */
  highlight?: string
  /** The section has been asked for this row's answer and has not replied: the answer's line is
   *  held open so the rows under it do not move when it lands. */
  pending?: boolean
  /** The question's own link, kept in Recent, when the row opens the one night or play it found
   *  instead (a Find answer's target). */
  questionHref?: string
  /** The one play the row opens (a first, a record), for its preview card. */
  play?: { gameId: string; sequence: number }
  /** An answer to an earlier spelling of the text, held on screen until this text's own lands
   *  (`useHeldLookup`). Enter waits for it rather than opening the older question. */
  stale?: boolean
  /** The finished question a row answers when it came from completing what was typed
   *  (`completeQuestion`): Tab writes it into the box, so the reader learns the phrase. */
  completes?: string
  /** The preview card's key, given outright: an example's answer (exampleCard). */
  previewOf?: string
  /** Across both columns of a grid group, for the row that ends it. */
  span?: true
  /** Takes the row out of Recent: its ×, or Shift+Delete while it is lit. */
  onRemove?: () => void
  /** A miss's closest reading, with the word it left out: offered, but the text still counts as
   *  missed, so /admin keeps hearing what the box could not read. */
  closest?: string
  /** Offered under a stat answer as the same question at another grain (`Related`). Reported on
   *  the pick, so /admin can count picks from a related question. */
  related?: boolean
  /** A closest reading's ranking, for its board card: the typed text's own rankings are in
   *  `leaderAsks`, which the closest readings (read only on a miss) are not. */
  leaderAsk?: LeaderAsk
  /** The stat question the row answers, as the parser read it: the chips under the field say it,
   *  piece by piece (src/searchChips.ts). */
  reading?: ChipReading
  /** A player's stat game by game (`resolvePlayerSeries`), drawn beside the answer. */
  spark?: number[]
  /** What the row shows when its group's label already says the rest: "Pitching games" under
   *  "Kelsie Whitmore vs Hunters". `title` stays whole for Recent, /admin and a screen reader. */
  shortTitle?: string
}

/** No game under way: one empty list, so the box's memo keeps its identity. */
const NO_LIVE: CompareRow[] = []

/** A term asked about in words ("what is lob") that the glossary has: an answer, not a guess. */
const termAsked = (d: { asked: boolean; rows: unknown[] }) => d.asked && d.rows.length > 0

/** The pause after the list settles before the question's chips change, so they never move the
 *  list between two keys of one word. */
const CHIPS_AFTER_MS = 300
/** How many recents show before anything is typed, players, teams and questions together: few,
 *  so the example questions below them stay in view on a phone. */
const PALETTE_RECENTS = 3
/** How many player rows answer a stat typed beside a name. A common surname is several players, and
 *  on MLB each answer is a call, so only the rows a reader is likely to be choosing between. */
const ANSWERED_ROWS = 3
/** Rows that open Find and get their count, for the same reason: the first few are the choice. */
const ANSWERED_FIND_ROWS = 4
/** A row whose link is a Find question the section can count. A plate-appearance record's own rows
 *  name their play already, and its "N tied" row's link asks a wider question than its title. */
// THE CLIP UNDER A PLAY: the section's own row (`clip-` key), drawn as video under the play it shows.
const isClip = (r: PlayAnswer) => r.key.startsWith('clip-')
/** The rows a related question is offered under: an answer to a stat question. */
const RELATED_FROM = new Set<string>(['leader', 'record', 'team_rank'])

const clipItem = (r: PlayAnswer, kind: PickKind): Item => ({
  key: r.key, kind, title: r.title, answer: r.detail, subtitle: 'Video', href: r.href, onOpen: r.open,
  icon: <PlayCircleOutlined sx={{ fontSize: ICON_SIZE.md }} />,
})

// Not a milestone still to come, which links to Find but answers "7 so far · 93 to go" itself.
const findAnswerable = (i: { key: string; href?: string }) =>
  !!i.href && i.href.includes('board=find') && !i.key.startsWith('parecord-') && !i.key.startsWith('first-')
const QUESTION_KINDS = new Set<PickKind>(['leader', 'finder', 'definition'])
const QUESTION_ICON: Record<RecentQuestion['kind'], React.ReactNode> = {
  leader: <Leaderboard sx={{ fontSize: ICON_SIZE.md }} />,
  finder: <ManageSearch sx={{ fontSize: ICON_SIZE.md }} />,
  definition: <MenuBook sx={{ fontSize: ICON_SIZE.md }} />,
}

/** How long after the last key a section is asked for an answer. MLB's answers are network calls,
 *  so it waits for the reader to pause; WPBL's are computed in the browser in a few milliseconds
 *  from data already in hand, and a quarter second there was most of the wait for every row. */
const SETTLE_MS: Record<NavSection, number> = { wpbl: 80, mlb: 250 }
/** The sections whose rows have preview cards (useWpblSearch's resolve*Preview). MLB has none yet;
 *  a section added here gets the wide box from the first frame. */
const PREVIEW_SECTIONS: ReadonlySet<NavSection> = new Set(['wpbl'])
/** How long a lit row must have been on screen before a row arriving above it may no longer take
 *  the highlight. Under it, the reader cannot have seen the first one: the list is still settling. */
const LIT_HOLD_MS = 300
/** How long typed text must sit unchanged before a miss shows the examples. On the way to "most
 *  walks", "most w" matches nothing, and the fifteen example rows flashed in for that one key. */
const MISS_SETTLE_MS = 450
/** The box's type. 1rem on a phone, never under 16px at the default text size: iOS Safari zooms the
 *  whole page into an input set smaller than that when it takes focus, which every search did at
 *  0.95rem (Nov 30, 2026). The ghost finish uses the same, or it would not line up with the letters. */
const INPUT_TYPE = { xs: '1rem', sm: TYPE_SCALE.title } as const
/** How long an Enter on a held row waits for the row's own answer before it is dropped. */
const ENTER_WAIT_MS = 1500
/** How soon after a Find row first shows its Never may still move it down: past this, it has been seen. */
const NEVER_MOVE_MS = 400
/** The preview card's wait after the lit row moves, and how many name rows it reads ahead. */
const PREVIEW_DELAY_MS = 40
/** A lone word a question starts with, never a name to look for in the other section. */
const LEAD_WORDS_TYPED = /^(?:most|best|top|highest|lowest|fewest|least|worst|who|what|how|when|where|which|first|last|next|longest|biggest)$/i

/** Typed text compared as words: case and runs of spaces aside. */
const foldTyped = (t: string) => t.toLowerCase().replace(/\s+/g, ' ')
/** A phone's card waits for a pause in the typing. Its one card is the top row's, which changes with
 *  nearly every letter of a name, so at the desktop's wait each mid-word top row was read (a board
 *  load, a play-log lookup) and thrown away a key later, on the slowest CPU the box runs on. A thumb
 *  types a key every 150 to 250ms; past that is a pause. */
const PHONE_PREVIEW_DELAY_MS = 250
const PREVIEW_AHEAD = 4
/** How long a row stays lit before its sheet is warmed. Past the phone's typing pause: on a slow
 *  phone a key's own work stretches the gap after it past 250ms, and a mid-word row got read. */
const WARM_DELAY_MS = 400
/** Marks a ranking row's preview key, which is its board link, apart from a row key. */
const BOARD_PREVIEW = 'board'
const FIND_PREVIEW = 'find'
const PLAY_PREVIEW = 'play'
const LINK_PREVIEW = 'link'
/** Joins the parts of a cache key; no row key or question can contain it. */
const KEY_SEP = '\u0001'
/** The card a preview key will have, so it is drawn empty in that shape while it is read. */
const previewShape = (key: string): PreviewShape =>
  key.startsWith(PLAY_PREVIEW) ? 'play' : !key.startsWith('player-') && !key.startsWith('team-') ? 'table' : 'line'

/**
 * Answers to row keys, kept BY KEY for as long as `scope` stands, rather than by the text they were
 * asked for. A key names its whole question (a Find link, a leader board's link), so an answer read
 * for one text is right for any other text that offers the same row: backspacing, or typing on past
 * a name, shows the answer at once instead of dropping it and asking again. Until Nov 2026 each was
 * kept with its text, so every keystroke blanked every subtitle and a row's answer arrived only
 * after two quarter-second waits in a row (one for the named-player rows, then one for the counts).
 * A new `scope` (the section's resolver, rebuilt when its data changes) starts over.
 */
function useKeyedAnswers<T>(keys: readonly string[], ask: ((key: string) => Promise<T | null>) | null, delay: number, scope: unknown): Record<string, T | null> {
  const store = useMemo(() => ({ scope, done: new Map<string, T | null>(), pending: new Set<string>() }), [scope])
  const [, bump] = useReducer((n: number) => n + 1, 0)
  const askRef = useRef(ask)
  askRef.current = ask
  const keyList = keys.join('\n')
  const asking = !!ask
  useEffect(() => {
    if (!asking) return
    const todo = keyList.split('\n').filter(k => k && !store.done.has(k) && !store.pending.has(k))
    if (!todo.length) return
    const t = setTimeout(() => {
      const run = askRef.current
      if (!run) return
      todo.forEach(k => store.pending.add(k))
      Promise.all(todo.map(k => run(k).catch(() => null).then(v => { store.done.set(k, v); store.pending.delete(k) })))
        .then(bump)
    }, delay)
    return () => clearTimeout(t)
  }, [keyList, asking, delay, store])
  // Null is an answer too (the section had nothing to say), so the row stops holding a line for it.
  const out: Record<string, T | null> = {}
  for (const k of keys) {
    if (store.done.has(k)) out[k] = store.done.get(k) ?? null
  }
  return out
}

/** One text is the other typed on or backed off: the same question on its way, not a new one. */
function sameQuestionOnItsWay(a: string, b: string): boolean {
  const n = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()
  const x = n(a), y = n(b)
  return !!x && !!y && (x.startsWith(y) || y.startsWith(x))
}

/**
 * A lookup asked of the section a beat after the last key (a compare, a first, a player's question),
 * with its last answer held on screen while the next is worked out. `key` names the question, null
 * when the text asks none; an answer for the same key is current whatever text it was read for.
 * WHY THE HOLD: until Nov 30, 2026 each answer was kept with its text and dropped on the next key, so
 * every keystroke took the Compare and named-player rows away and put them back 100 to 250ms later,
 * and between the two "whitmore 2 hit games" showed the Find rows that leave the name out. An answer
 * to an earlier spelling of the same question (`sameQuestionOnItsWay`) now stays, marked `stale`,
 * until its successor lands; text that starts over drops it at once.
 */
function useHeldLookup<T>(text: string, key: string | null, ask: () => Promise<T | null>, delay: number, scope: unknown, waiting?: Map<string, boolean>, name?: string): { value: T; stale: boolean } | null {
  const [got, setGot] = useState<{ text: string; key: string; value: T | null; scope: unknown } | null>(null)
  const askRef = useRef(ask)
  askRef.current = ask
  useEffect(() => {
    if (key == null) return
    let live = true
    const t = setTimeout(() => {
      // A failure is no answer, so a held row never outlives a question that could not be read.
      askRef.current().catch(() => null).then(value => { if (live) setGot({ text, key, value, scope }) })
    }, delay)
    return () => { live = false; clearTimeout(t) }
  }, [text, key, delay, scope])
  // Out until this key's answer is in, null or not: the list is not final while it is (`busy`), and
  // until Dec 1, 2026 a slow one ("most steals of home" for "stolen") landed after the list looked
  // done, so the row a reader saw lead depended on how fast the play log read.
  if (waiting && name) waiting.set(name, key != null && !(got && got.key === key && got.scope === scope))
  if (key == null || !got || got.scope !== scope || got.value == null) return null
  if (got.key === key) return { value: got.value, stale: false }
  return sameQuestionOnItsWay(got.text, text) ? { value: got.value, stale: true } : null
}

interface Group { label: string; items: Item[]; onClear?: () => void; /** Two columns from `sm` up. */ grid?: boolean }

interface PageEntry { label: string; hint?: string; href: string }

/** Whether Find reads all of `text` and its last word ends a narrowing phrase ("at home", "vs lhp",
 *  "in august"), so the phrase is whole as typed: not a guess at the letters like "catcher a". */
function findReadsToTheEnd(section: FinderSection, text: string): boolean {
  const end = foldTyped(text).trim()
  if (!narrowingPhrases(text).some(ph => end.endsWith(foldTyped(ph).trim()))) return false
  return questionRows(section, text, {}, rd => rd.kind === 'finder').some(r => !r.subtitle.includes('Ignored:'))
}

/**
 * THE LIKELIEST FINISH LEADS. While the box finishes a word, each group reads every finish, and the
 * groups' own order put a record for the second finish above the ranking for the first: "stolen" led
 * with Most steals of home over Most stolen bases, "strike" with Most strikes thrown over Most
 * strikeouts (scorecard, Dec 1, 2026). So the groups holding finished rows trade places among
 * themselves by their likeliest finish, and the rows inside each by theirs; every other group keeps
 * its slot, and ties keep the usual order.
 */
function byFinish(groups: Group[], completions: readonly string[], shorter: ReadonlySet<string> = new Set()): Group[] {
  const rankOf = (i: Item) => {
    const r = i.completes ? completions.indexOf(i.completes) : -1
    return r < 0 ? Infinity : r
  }
  // A group read off the typed text by a reader that skips the words it does not know answers a
  // shorter question than the finish: "most fouls in a" was Most fouls on the Pitch by pitch board,
  // above Most fouls in a plate appearance (scorecard, Dec 1, 2026). It goes after the finishes.
  const best = (g: Group) => (shorter.has(g.label) ? completions.length : Math.min(...g.items.map(rankOf)))
  const slots = groups.map((g, i) => ({ g, i, r: best(g) })).filter(x => x.r !== Infinity)
  if (slots.length === 0) return groups
  const order = [...slots].sort((a, b) => a.r - b.r || a.i - b.i)
  const out = [...groups]
  slots.forEach((x, k) => {
    const g = order[k].g
    out[x.i] = { ...g, items: g.items.map((item, j) => ({ item, j })).sort((a, b) => rankOf(a.item) - rankOf(b.item) || a.j - b.j).map(x => x.item) }
  })
  return out
}

const BOARD_PAGES: Record<NavSection, PageEntry[]> = {
  wpbl: [
    { label: 'Leaders', hint: 'Stats', href: '/wpbl/stats?board=leaders' },
    { label: 'Players', hint: 'Stats: the season table', href: '/wpbl/stats?board=players' },
    { label: 'Team stats', hint: 'Stats: the four teams', href: '/wpbl/stats?board=teams' },
    // A side of Leaders rather than a board of its own, but "fielding" is what a reader types for
    // it, and it found nothing until Nov 2026 because MLB's Fielding board is the only one named so.
    { label: 'Fielding', hint: 'Stats: leaders', href: '/wpbl/stats?board=leaders&side=fielding' },
    { label: 'Bests', hint: 'Stats: the best single games', href: '/wpbl/stats?board=bests' },
    { label: 'Find', hint: 'Stats: search every box-score line', href: '/wpbl/stats?board=find' },
    { label: 'Run value', hint: 'Stats: run values and constants', href: '/wpbl/stats?board=runs' },
    { label: 'Charts', hint: 'Stats: two stats plotted', href: '/wpbl/stats?board=charts' },
    { label: 'Pitch by pitch', hint: 'Stats: the counts', href: '/wpbl/stats?board=pitches' },
    { label: 'Umpires', hint: 'Stats: plate umpires, called strikes vs expected', href: '/wpbl/stats?board=umpires' },
  ],
  mlb: [
    { label: 'Leaders', hint: 'Stats', href: MLB_VIEW_PATHS.leaderboard },
    { label: 'Players', hint: 'Stats: the season table', href: MLB_VIEW_PATHS.stats },
    { label: 'Team stats', hint: 'Stats: all thirty teams', href: MLB_VIEW_PATHS.teamStats },
    { label: 'Fielding', hint: 'Stats', href: MLB_VIEW_PATHS.fielding },
    { label: 'Bests', hint: 'Stats: the best single games', href: MLB_VIEW_PATHS.bests },
    { label: 'Find', hint: 'Stats: search every box-score line', href: MLB_VIEW_PATHS.find },
  ],
}

const TAB_PAGES: Record<NavSection, PageEntry[]> = {
  wpbl: WPBL_NAV.map(n => ({ label: n.label, href: wpblPathFor(n.key) })),
  mlb: MLB_NAV.map(n => ({
    label: n.label,
    href: n.key === 'stats' ? MLB_VIEW_PATHS.leaderboard : n.key === 'home' ? MLB_VIEW_PATHS.home : MLB_VIEW_PATHS[n.key],
  })),
}

const MORE_PAGES: Record<NavSection, PageEntry[]> = {
  // The footer's list, not the menu's: Data sources and Open data are kept out of the menu, and the
  // menu's list left them unfindable here too, though PAGE_WORDS already named "Data sources".
  // The ballot is a modal over Home with its own address, so neither list carries it.
  wpbl: [
    ...WPBL_FOOTER_PAGES.map(p => ({ label: p.label, hint: p.hint, href: p.href })),
    { label: 'Awards', hint: 'League awards and fan vote', href: WPBL_AWARDS_PATH },
    // Reached from the Pitch by pitch board, so no menu or footer lists it either.
    { label: 'Pitch explorer', hint: 'Pitch locations by player or team', href: '/wpbl/pitches' },
  ],
  mlb: MLB_MORE.map(p => ({ label: p.label, hint: p.hint, href: p.href })),
}

/** One thing the box can do, shown before anything is typed: what to type, and what it gets.
 *  `lead` marks the few the empty box shows; "?" and a miss show them all. */
interface Example {
  q: string; what: string; icon: React.ReactNode; lead?: true
  /** The reader whose answer is the lit example's card (exampleCard). Named, not guessed: "Road ERA"
   *  also reads as the plain ERA leaderboard, which is not what it answers. */
  card?: ExampleCard
  /** Its heading in the full list ("?"). */
  group: ExampleGroup
}
/** The full list's headings, in the order they show. */
const EXAMPLE_GROUPS = ['Players', 'Rankings', 'Records', 'Games and plays', 'Teams', 'Terms and pages'] as const
type ExampleGroup = typeof EXAMPLE_GROUPS[number]
type ExampleCard = 'leader' | 'team' | 'position' | 'scoped' | 'find'

const ic = (Icon: typeof Search) => <Icon sx={{ fontSize: ICON_SIZE.md }} />

// THE EMPTY BOX IS THE MANUAL. Until Oct 2026 it showed the section's tabs (already on screen in
// the toolbar) and three stat questions, so a reader who opened it had no way to learn it also takes
// a player's stat, a game, a series, a team's page, a definition or the other league's names. One
// row per thing it understands, in roughly the order a reader reaches for them, each a real query
// that answers (pinned in commandPaletteExamples.test.ts). A pick types it into the box rather than
// opening it, so the reader sees the answer form and learns the phrasing.
//
// Names are durable ones: WPBL's are the first season's, which stay on record; MLB's are not
// Yankees, per CLAUDE.md. No year anywhere, which would go stale every spring.
//
// A RANGE, NOT A SAMPLE (Nov 20, 2026). Sixteen rows showed one of each kind and hid most of what the box
// reads: a split, a matchup, a position, a situation, a kind of play, a record at each grain. Each row
// now names its kind in a label, grouped players, rankings, records, plays, games and teams, the site.
const EXAMPLES: Record<NavSection, Example[]> = {
  wpbl: [
    { q: 'Whitmore', what: 'Player', icon: ic(Person), group: 'Players' },
    { q: 'Whitmore avg', what: 'Player stat', icon: ic(Person), lead: true, group: 'Players' },
    { q: 'Hondras vs RHP', what: 'Player split', icon: ic(Person), group: 'Players' },
    { q: 'Benites last 5 games', what: 'Recent games', icon: ic(Person), group: 'Players' },
    // A pair worth weighing, checked against the season (Dec 8, 2026): "Whitmore vs Ibarra" set the
    // league's best two-way player beside a 3-for-27 hitter. The compare is the top two hitters by
    // OPS, neither a pitcher (a pitcher's name reads as batter vs pitcher first); the matchup is the
    // home run leader against the innings leader, 13 plate appearances apart.
    { q: 'Benites vs Sato', what: 'Batter vs pitcher', icon: ic(CompareArrows), group: 'Players' },
    { q: 'Benites vs Lansdell', what: 'Compare players', icon: ic(CompareArrows), lead: true, group: 'Players' },
    { q: 'Most strikeouts', what: 'Leaderboard', icon: ic(Leaderboard), lead: true, card: 'leader', group: 'Rankings' },
    { q: 'Best catcher', what: 'By position', icon: ic(Leaderboard), card: 'position', group: 'Rankings' },
    { q: 'Road ERA', what: 'Home or road', icon: ic(Leaderboard), card: 'scoped', group: 'Rankings' },
    { q: 'Avg with RISP', what: 'By situation', icon: ic(Leaderboard), card: 'scoped', group: 'Rankings' },
    { q: 'Most 2 out RBI', what: 'RBI by situation', icon: ic(Leaderboard), card: 'scoped', group: 'Rankings' },
    { q: 'Most grand slams', what: 'By kind of play', icon: ic(Leaderboard), card: 'scoped', group: 'Rankings' },
    { q: 'SF team ERA', what: 'Team rankings', icon: ic(Groups), card: 'team', group: 'Rankings' },
    { q: 'League OBP', what: 'League average', icon: ic(Leaderboard), group: 'Rankings' },
    { q: 'Most hits in a game', what: 'Single-game record', icon: ic(EmojiEvents), lead: true, group: 'Records' },
    { q: 'Most runs in an inning', what: 'Inning record', icon: ic(EmojiEvents), card: 'find', group: 'Records' },
    { q: 'Longest at-bat', what: 'At-bat record', icon: ic(EmojiEvents), group: 'Records' },
    { q: 'Hunters 100th hit', what: 'Firsts and milestones', icon: ic(Flag), group: 'Records' },
    { q: 'First playoff home run', what: 'Postseason firsts', icon: ic(Flag), group: 'Records' },
    { q: '5 strikeouts no walks', what: 'Game lines', icon: ic(ManageSearch), lead: true, card: 'find', group: 'Games and plays' },
    { q: 'Walk-off home runs', what: 'Every play', icon: ic(ManageSearch), lead: true, card: 'find', group: 'Games and plays' },
    { q: 'Firebells last game', what: 'Game', icon: ic(SportsBaseball), lead: true, group: 'Games and plays' },
    { q: 'Firebells vs Hunters', what: 'Season series', icon: ic(CompareArrows), group: 'Games and plays' },
    { q: 'Queens last 10', what: 'Team record', icon: ic(Groups), card: 'find', group: 'Teams' },
    { q: 'SF roster', what: 'Team page', icon: ic(Groups), group: 'Teams' },
    { q: 'What is FIP', what: 'Definition', icon: ic(MenuBook), lead: true, group: 'Terms and pages' },
    { q: 'Standings', what: 'Page', icon: ic(Article), group: 'Terms and pages' },
    { q: 'Ohtani', what: 'MLB player', icon: ic(TravelExplore), group: 'Players' },
  ],
  mlb: [
    { q: 'Ohtani', what: 'Player', icon: ic(Person), group: 'Players' },
    { q: 'Ohtani HR', what: 'Player stat', icon: ic(Person), lead: true, group: 'Players' },
    { q: 'Ohtani splits', what: 'Player page', icon: ic(Person), group: 'Players' },
    { q: 'Ohtani vs Betts', what: 'Compare players', icon: ic(CompareArrows), lead: true, group: 'Players' },
    { q: 'Most home runs', what: 'Leaderboard', icon: ic(Leaderboard), lead: true, group: 'Rankings' },
    { q: 'Best shortstop', what: 'By position', icon: ic(Leaderboard), lead: true, group: 'Rankings' },
    { q: 'Dodgers vs Giants', what: 'Head to head', icon: ic(CompareArrows), group: 'Games and plays' },
    { q: 'Road ERA', what: 'Home or road', icon: ic(Leaderboard), group: 'Rankings' },
    { q: 'Dodgers team ERA', what: 'Team rankings', icon: ic(Groups), group: 'Rankings' },
    { q: 'Most strikeouts in a game', what: 'Single-game record', icon: ic(EmojiEvents), lead: true, group: 'Records' },
    { q: '10 strikeouts no walks', what: 'Game lines', icon: ic(ManageSearch), group: 'Games and plays' },
    { q: 'Dodgers last game', what: 'Game', icon: ic(SportsBaseball), lead: true, group: 'Games and plays' },
    { q: 'Dodgers roster', what: 'Team page', icon: ic(Groups), lead: true, group: 'Teams' },
    { q: 'What is wRC+', what: 'Definition', icon: ic(MenuBook), lead: true, group: 'Terms and pages' },
    { q: 'Playoff odds', what: 'Page', icon: ic(Article), group: 'Terms and pages' },
    { q: 'Kelsie Whitmore', what: 'WPBL player', icon: ic(TravelExplore), group: 'Players' },
  ],
}

/** A question reader's row as the palette draws it, for the passes that take rows from any reader
 *  (the closest reading, the related questions). The main groups build their own, with the answer
 *  and the reading each kind carries. */
const READER_ITEM: Record<ReaderKind, { kind: Item['kind']; icon: () => React.ReactElement; subtitle: (r: ReaderRow) => string }> = {
  record: { kind: 'record', icon: () => <EmojiEvents sx={{ fontSize: ICON_SIZE.md }} />, subtitle: r => r.subtitle },
  team_rank: { kind: 'team_rank', icon: () => <Groups sx={{ fontSize: ICON_SIZE.md }} />, subtitle: r => r.subtitle },
  scoped_rank: { kind: 'leader', icon: () => <Leaderboard sx={{ fontSize: ICON_SIZE.md }} />, subtitle: r => r.subtitle },
  position_rank: { kind: 'leader', icon: () => <Leaderboard sx={{ fontSize: ICON_SIZE.md }} />, subtitle: r => r.subtitle },
  leader: { kind: 'leader', icon: () => <Leaderboard sx={{ fontSize: ICON_SIZE.md }} />, subtitle: r => r.subtitle },
  finder: { kind: 'finder', icon: () => <ManageSearch sx={{ fontSize: ICON_SIZE.md }} />, subtitle: r => (r.subtitle ? `Find · ${r.subtitle}` : 'Find') },
}
function readerItem(r: ReaderRow): Item {
  const look = READER_ITEM[r.kind]
  return {
    key: r.key, kind: look.kind, title: r.title, subtitle: look.subtitle(r), href: r.href, icon: look.icon(),
    ...(r.scrollTo ? { scrollTo: r.scrollTo } : {}), ...(r.leaderAsk ? { leaderAsk: r.leaderAsk } : {}),
    onOpen: () => { if (r.scrollTo) requestSectionScroll(r.scrollTo) },
  }
}

/** For the test that keeps every example answering. */
export const PALETTE_EXAMPLES = EXAMPLES

/** AN EXAMPLE'S OWN ANSWER IN THE CARD. Lit, an example showed its words again beside the list, half
 *  the box saying what the row already said (Dec 4, 2026 audit). The rankings and the Find questions
 *  are read at once from the words, so their card is the answer the pick will show. A name's answer
 *  waits on the roster search, so those rows keep their own words. Pinned in commandPaletteExamples. */
const CARD_READER: Record<ExampleCard, ReaderKind> = { leader: 'leader', team: 'team_rank', position: 'position_rank', scoped: 'scoped_rank', find: 'finder' }

/** A WPBL ranking's answer page, once the year it was read for is known; undefined for a ranking
 *  with no page (every season, or a stat whose name the parser cannot read back). */
export function wpblAnswerHref(ask: LeaderAsk, field: string, season: number | null | undefined): string | undefined {
  if (season == null) return undefined
  const r = askFromLeader(ask, field, season)
  const slug = r && askSlugFor(r, WPBL_FINDER_CLUBS)
  return slug ? wpblAskPath(slug) : undefined
}

export function exampleCard(section: NavSection, ex: Example, seasonCount: number | null): Pick<Item, 'leaderAsk' | 'previewOf'> {
  const link = (r: { href: string; title: string } | undefined) => (r ? { previewOf: `${LINK_PREVIEW}${r.href}${KEY_SEP}${r.title}` } : {})
  const find = (r: { key: string; href: string } | undefined) => (r && findAnswerable(r) ? { previewOf: `${FIND_PREVIEW}${r.href}` } : {})
  const kind = ex.card ? CARD_READER[ex.card] : null
  if (!kind) return {}
  const r = QUESTION_READERS.find(rd => rd.kind === kind)!.read(section, ex.q, { seasonCount })[0]
  if (kind === 'leader') return r?.leaderAsk ? { leaderAsk: r.leaderAsk } : {}
  return kind === 'team_rank' || kind === 'position_rank' ? link(r) : find(r)
}

// What else a reader calls a page, by its label in either section. A page's own name is matched
// already; these are the words people use for what is on it ("wild card" is a standings question,
// "trades" is roster moves). A label missing from a section simply has nothing to match there.
const PAGE_WORDS: Record<string, string[]> = {
  'Scores': ['schedule', 'scoreboard', 'results', 'fixtures', 'calendar', 'games today', 'box scores', '2027 schedule', 'next season schedule',
    'season schedule', 'playoff schedule', 'postseason schedule'],
  'Standings': ['table', 'wild card', 'wildcard', 'division', 'race', 'seeding', 'games back', 'first place', 'in first', 'final standings'],
  'Teams': ['clubs', 'rosters'],
  'Stats': ['leaderboard', 'statistics', 'league leaders', 'leaders', 'stat leaders', 'stats leaders'],
  'Playoff odds': ['odds', 'chances', 'projections', 'magic number'],
  'Postseason bracket': ['bracket', 'playoffs', 'postseason', 'world series'],
  // WPBL's postseason lives here. Without "playoffs", the word fell through to MLB's bracket (Nov 2026).
  'Season recap': ['recap', 'review', 'year in review', 'champions', 'championship', 'playoffs', 'postseason',
    // The final's own words (Dec 6, 2026 probe): "finals" opened Scorigami, "playoff bracket" found a
    // pitcher whose name is near "bracket", and "champion", "championship game" and "title" missed.
    'champion', 'finals', 'final series', 'championship game', 'championship series', 'title', 'bracket', 'playoff bracket', 'who won',
    // The draft-value chart, which left Stats for this page in Dec 2026. Never a bare "draft": that is
    // a reader looking for the 2027 draft page.
    'draft value', 'draft position'],
  'Rules & glossary': ['rules', 'glossary', 'definitions'],
  'Compare players': ['compare', 'head to head', 'side by side'],
  'Batter vs pitcher': ['matchups', 'bvp', 'versus'],
  'Milestone Watch': ['milestones', 'approaching'],
  'Roster moves': ['trades', 'transactions', 'signings', 'call ups', 'injuries'],
  'Predictions': ['picks', 'pickem', 'predict'],
  // Percentiles are drawn on each player's page and nowhere else, so the list of players is the way in.
  'All players': ['players', 'roster', 'directory', 'percentiles', 'percentile rankings', 'percentile ranks'],
  'Pitch explorer': ['pitch locations', 'pitch location', 'pitch chart', 'pitch charts', 'heat map', 'heat maps', 'heatmap', 'heatmaps', 'zone chart', 'trackman'],
  'About the league': ['about', 'league', 'history', 'how it works',
    'how many teams', 'how many games', 'how many games in a season', 'how many players', 'number of teams', 'teams in the league'],
  'Charts & payroll': ['payroll', 'salaries', 'run differential', 'charts'],
  'Watch': ['videos', 'highlights', 'youtube', 'broadcasts'],
  'Photos': ['gallery', 'pictures'],
  'Reading': ['articles', 'news', 'writers'],
  'Data sources': ['sources', 'api', 'data', 'feeds'],
  // Until the 2027 draft is entered, the rookies are this page's to name (Dec 1, 2026: "rookies"
  // found nothing). Once picks are in, the name search lists them first.
  // And the offseason's other words for it (Dec 6, 2026 probe): "2027 draft", "free agents" and
  // "transactions" missed in WPBL's box or opened MLB's Roster moves.
  '2027 rosters': ['rookies', 'rookie', 'newcomers', 'new players', 're-signings',
    'free agents', 'free agency', 'transactions', 'trades', 'offseason',
    // Its calendar holds the draft application and the combine (Dec 6, 2026 probe: all missed).
    'combine', 'tryouts', 'tryout', 'draft application', 'apply', 'how to join', 'how to play in the wpbl'],
  // The draft's own words go to the draft page since it has one (Dec 16, 2026), not to Rosters.
  '2027 draft': ['draft', 'draft board', 'draft date', 'draft day', 'draft tracker', 'draft picks', 'draft order', 'draft pool', 'when is the draft', 'prospects', 'pool', 'picks'],
  'Open data': ['download', 'csv', 'json', 'export', 'dataset'],
  'Awards': ['fan awards', 'league awards', 'wpbl awards', 'vote', 'voting', 'ballot', 'poll'],
  'Charts': ['scatter', 'plot', 'graph', 'chart'],
  'Scorigami': ['final scores', 'every score', 'unique scores'],
  // Its "How run value works" holds the run expectancy table: "expectancy" and "re24" missed, and
  // "run expectancy" offered runs scored (Dec 6, 2026 probe).
  'Run value': ['run expectancy', 'expectancy', 're24', 'run expectancy table'],
  'Report cards': ['pythagorean', 'streaks', 'roster age'],
}

/** How well a page's name answers the query: a name that starts with it beats a word in it or a
 *  word people use for it, which beat a mention in the hint. Zero is no match. */
// Words in front of a page's name that name nothing: "the standings", "league standings", "wpbl
// schedule" found no page until Dec 1, 2026 (search scorecard).
// And the question a page answers asked as one: "who won the championship", "who is in first place".
/** The words a name or team follows as the other side of a question: "hr off whitmore". */
const SPLIT_WORDS: ReadonlySet<string> = new Set(['off', 'vs', 'versus', 'against', 'facing'])

/** What a team's name is followed by, most asked first, each a question the box answers whole:
 *  the game lookup reads the games, `clubPageSuggestions` the pages, Find the record. */
const TEAM_TAILS = ['last game', 'next game', 'roster', 'schedule', 'stats', 'leaders', 'last 10', 'score', 'today'] as const

/** How long a finished list stands before its text counts as a search: a pause, not a key on the way. */
const NOTE_SETTLED_MS = 700

const PAGE_FILLER = /^(?:(?:the|wpbl|league|full|all|current|who\s+won|who\s+is\s+in|whos\s+in|who's\s+in|who\s+is|whos|who's)\s+)+/

// A year around a page's name asks for the page: "standings 2026" and "2026 champion" missed.
const PAGE_YEAR = /^20\d\d\s+|\s+20\d\d$/g

function pageScore(p: PageEntry, typed: string): number {
  const q = typed.replace(PAGE_FILLER, '').replace(PAGE_YEAR, '') || typed
  const label = p.label.toLowerCase()
  // Without its own year too: "draft" and "2027 draft" tied with 2027 rosters, whose words start with
  // "draft" as well, and opened that page instead of the 2027 draft.
  if (label.startsWith(q) || label.replace(PAGE_YEAR, '').trim().startsWith(q)) return 3
  if (label.split(/\s+/).some(w => w.startsWith(q))) return 2
  // Three letters before a synonym answers, so "pi" on the way to a name does not offer Predictions.
  if (q.length >= 3 && PAGE_WORDS[p.label]?.some(w => w.startsWith(q) || q === w)) return 2
  // From three letters, as the other words are: "m" offered Team stats and Watch for the "m" in
  // "teams" and "games" (Dec 5, 2026 audit).
  if (q.length >= 3 && p.hint?.toLowerCase().includes(q)) return 1
  // A SLIP IN A PAGE'S NAME, from five letters: "stanidngs", "glosary", "scheudle". Below every match
  // as typed, so a correct spelling never shares the list with a near miss.
  // One slip in one word: two let "standingsqq" through as the standings.
  // And in the start of one still being typed: "stanid", "stadi", "scheu", "glosa" were blank boxes on
  // the way to the slips above (scorecard, Dec 1, 2026). The start may be a letter longer or shorter
  // than what was typed, for a letter left out or doubled. Only a name longer than the text, so
  // "standingsqq" stays no page.
  if (q.length >= 5 && !q.includes(' ')) {
    if ([label, ...(PAGE_WORDS[p.label] ?? [])].some(n => (Math.abs(n.length - q.length) <= 1 && editDistance(q, n, 1) <= 1)
      || (n.length > q.length && [-1, 0, 1].some(d => editDistance(q, n.slice(0, q.length + d), 1) <= 1)))) return 0.5
  }
  return 0
}

/** Every page a section has by name, the dated MLB scoreboard aside. */
const sectionPages = (s: NavSection): PageEntry[] => [...TAB_PAGES[s], ...BOARD_PAGES[s], ...MORE_PAGES[s]]

/** "scores yesterday", "tomorrow's games": MLB's scoreboard on that day. WPBL's Scores is the whole
 *  season on one page, so a day there is the game row's job (parseGameQuery), not a page's. */
const DAY_SHIFT: Record<string, number> = { yesterday: -1, 'last night': -1, today: 0, tonight: 0, tomorrow: 1 }
const DAY = '(yesterday|last night|today|tonight|tomorrow)'
const SCORES = '(?:scores?|scoreboard|results|games)'
const DATED_SCORES = new RegExp(`^(?:${SCORES}\\s+${DAY}|${DAY}(?:'?s)?\\s+${SCORES})$`)
function datedScores(section: NavSection, q: string): PageEntry | null {
  if (section !== 'mlb') return null
  const m = q.match(DATED_SCORES)
  if (!m) return null
  const word = m[1] ?? m[2]
  const d = new Date()
  d.setDate(d.getDate() + DAY_SHIFT[word])
  const iso = todayIso(d)
  const label = word === 'last night' ? 'yesterday' : word === 'tonight' ? 'today' : word
  return { label: `Scores ${label}`, hint: iso, href: `${MLB_VIEW_PATHS.scores}?date=${iso}` }
}

/** The team ids `text` names when it is a team and nothing else ("Dodgers", "SF", "Firebells
 *  score"), or null. A name two teams share is both. */
export function soleClub(text: string, clubs: readonly { id: string; names: string[] }[]): string[] | null {
  const t = text.trim().toLowerCase().replace(/^the\s+/, '').replace(/\s+(score|game|live|now)$/, '')
  if (!t) return null
  const ids = clubs.filter(c => c.names.some(n => n.toLowerCase() === t)).map(c => c.id)
  return ids.length ? ids : null
}

/** The year a leader was read for, as the row says it, or null when the section did not say. */
const peekSpan = (p: LeaderPeek | undefined): string | null =>
  !p || p.season === undefined ? null : p.season === null ? 'All time' : String(p.season)

/** A row that opens in place on a plain click but is a real link for a new tab: a player row,
 *  whose section opens the player itself, with the year typed and Recent, rather than by address. */
const tabLink = (href: string, open: (row: Element) => void) => ({
  component: 'a' as const,
  href,
  onClick: (e: React.MouseEvent) => {
    if (isModified(e)) return
    e.preventDefault()
    open(e.currentTarget)
  },
})

/** Kinds whose link opens as it always has: a game by its row's address has its own path below, and
 *  the other section and a part of the page open in place. */
const STILL_KINDS = new Set<PickKind>(['game', 'other_section', 'context'])

/**
 * How a WPBL pick moves (src/ui/pickMorph.tsx), or null for one that opens as it always has.
 * A team row morphs from its badge and name into the team page. A player or a game grows from its
 * card into the side panel on a desktop and from its row into the sheet on a phone (`panel`, a pick
 * that opens over the page), photo and name flying on top; a phone's sheet used to just rise, and
 * read as a new screen rather than the row opening (Dec 9, 2026). A question, a board or Find
 * crossfades the page area. MLB is left alone: it is being retired. `hero` is the destination's id, as its
 * `PickTarget` names it; `handoff`, a destination that opens itself a commit later (a game).
 */
function pickMotion(item: Item, section: 'wpbl' | 'mlb'): { to: string | null; hero: string | null; handoff?: boolean; panel?: boolean } | null {
  if (section !== 'wpbl' || item.kind === 'example' || !canMorph()) return null
  if (item.href) {
    const path = item.href.split(/[?#]/)[0]
    if (path.startsWith(`${WPBL_GAMES_BASE}/`)) return item.kind === 'game' ? { to: item.href, hero: `game-${path}`, handoff: true, panel: true } : null
    if (STILL_KINDS.has(item.kind) || path.startsWith(`${WPBL_PLAYERS_BASE}/`)) return null
    return { to: item.href, hero: null }
  }
  if (item.rowKey?.startsWith('team-')) return { to: null, hero: item.rowKey }
  return item.rowKey?.startsWith('player-') ? { to: null, hero: item.rowKey, panel: true } : null
}

// A PLAYER IN A GAME UNDER WAY says so on the answer line ("At bat · Bottom 6, 1-2"), in Recent and
// the suggestions as well as in the results: mid-game, where they are is the quick look a name is for.
const rowItem = (kind: 'result' | 'recent' | 'suggestion') => (r: SearchResultRow): Item => ({
  key: `${kind}-${r.key}`, kind, title: r.title, subtitle: r.subtitle, avatar: r.avatar, onOpen: r.onSelect, tabHref: r.href,
  forgiving: r.forgiving, rowKey: r.key, ...(r.live ? { answer: r.live } : {}),
})

/** A question from Recent, as a row: a link again, at the same scroll. */
const questionItem = (q: RecentQuestion): Item => ({
  key: `recent-q-${q.href}-${q.scrollTo ?? ''}`, kind: 'recent', title: q.title, subtitle: q.subtitle, href: q.href,
  icon: QUESTION_ICON[q.kind], scrollTo: q.scrollTo, question: q,
  onOpen: () => { if (q.scrollTo) requestSectionScroll(q.scrollTo) },
})

/** A season as a line, in the answer's ink: no axes and no numbers, since the figure beside it is
 *  the number. Hidden from a screen reader, which hears the figure. */
function Sparkline({ values }: { values: number[] }) {
  const lo = Math.min(...values), hi = Math.max(...values)
  const span = hi - lo || 1
  const points = values.map((v, i) => `${((i / (values.length - 1)) * 48).toFixed(1)},${(13 - ((v - lo) / span) * 12).toFixed(1)}`).join(' ')
  return (
    <svg className="cmdk-spark" viewBox="0 0 48 14" aria-hidden focusable="false" data-testid="cmdk-spark">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

/** A row's title with the typed letters bold, as most search boxes show them. Weight only, in the
 *  title's own ink: a tint would need its own contrast check in both themes. */
function Highlighted({ text, query }: { text: string; query: string }) {
  const ranges = matchRanges(text, query)
  if (!ranges.length) return <>{text}</>
  const out: React.ReactNode[] = []
  let from = 0
  for (const [s, e] of ranges) {
    if (s > from) out.push(text.slice(from, s))
    out.push(<mark key={s}>{text.slice(s, e)}</mark>)
    from = e
  }
  if (from < text.length) out.push(text.slice(from))
  return <>{out}</>
}

/** A page row's icon, by the name the section gave it (PaletteContextRow.icon). */
const CONTEXT_ICON: Record<NonNullable<PaletteContextRow['icon']>, React.ReactNode> = {
  compare: <CompareArrows sx={{ fontSize: ICON_SIZE.md }} />,
  part: <ManageSearch sx={{ fontSize: ICON_SIZE.md }} />,
  game: <SportsBaseball sx={{ fontSize: ICON_SIZE.md }} />,
  series: <CompareArrows sx={{ fontSize: ICON_SIZE.md }} />,
  club: <Groups sx={{ fontSize: ICON_SIZE.md }} />,
}

// THE BOX'S LOOK, WRITTEN ONCE. As sx on each element, MUI turned every style object into CSS again
// on every render of the box, and a key renders it about four times (the letter, the rows a moment
// later, the answers as they land): on a phone, more of a key's time than the search itself
// (Nov 30, 2026). The objects below are the sx they replaced, unchanged, made CSS once per theme by
// `unstable_sx`. A doubled class outranks MUI's own rule on its components (the dialog, its backdrop
// and paper) whichever stylesheet lands first.
const PALETTE_SX = {
  '.cmdk-root.cmdk-root': { zIndex: 1900 },
  // ABOVE EVERY SHEET: a player's or a game's sheet opens it from its own header (Nov 30, 2026),
  // and the shells sit at 1500 to 1700 (ModalShell), over MUI's 1300 for a dialog.
  '.cmdk-root .MuiDialog-container': { alignItems: 'flex-start' },
  // A DEEPER SCRIM, softened. MUI's half-black barely changes a page that is already near black,
  // so in the dark theme the results table behind read as part of the box (Nov 10, 2026 audit).
  // The blur only under a mouse: on a phone it redrew the whole page through a filter on every
  // frame of the fade, which is where the open stuttered, and 2px under 62% black barely shows.
  '.cmdk-backdrop.cmdk-backdrop': { bgcolor: 'rgba(0, 0, 0, 0.62)', '@media (hover: hover) and (pointer: fine)': { backdropFilter: 'blur(2px)' } },
  '.cmdk-paper.cmdk-paper': {
    // Near the top on a phone, so the rows sit above the on-screen keyboard rather than under it.
    m: 2, mt: { xs: 1.5, sm: '10vh' },
    // ONE HEIGHT, WHATEVER THE ROWS. Sized to its rows, the box grew and shrank as each answer
    // landed, and its footer moved by up to 596px while a page loaded under it (Nov 30, 2026
    // sweep, `?search=` routes). A fixed height keeps the input, the footer and the preview card
    // still; the list scrolls inside it.
    // EXCEPT ON A PHONE, which has no footer or card to keep still: the box ends at its last row, up
    // to the same cap. Held at full height, one answer floated at the top of a tall empty card with
    // the page dimmed behind it (Dec 4, 2026 audit). Only the bottom edge moves; the field and the
    // rows stay where they are.
    height: { xs: 'auto', sm: `min(${chromePx(560)}, 75vh)` },
    maxHeight: { xs: 'min(75vh, calc(100dvh - 24px))', sm: 'none' },
    borderRadius: 3, overflow: 'hidden', display: 'flex', flexDirection: 'column',
    width: `min(${chromePx(600)}, calc(100vw - 32px))`,
  },
  '.cmdk-paper.cmdk-paper.cmdk-wide': { width: `min(${chromePx(920)}, calc(100vw - 32px))` },
  // THE FIELD'S FOCUS is the header's bottom edge in the accent, drawn as a shadow so the box does not
  // move. The field has no border of its own, and the keyboard sweep found it showed no focus at all
  // (Dec 1, 2026). Its padding is the field's rather than the header's, so the line meets the field.
  '.cmdk-head': {
    display: 'flex', alignItems: 'center', gap: 1, pl: 2, pr: 1, py: 0.5, borderBottom: '1px solid', borderColor: 'divider',
    position: 'relative',
    '&:focus-within': { boxShadow: t => `inset 0 -2px 0 ${t.palette.primary.main}` },
  },
  // THE CHIPS BAR OPENS rather than appears. It arrives after a pause in the typing, under the eyes
  // of a reader looking at the rows, and drawn at once it shoved every row down 55px in one frame
  // (Dec 7, 2026). The grid row grows from nothing, so the rows glide down with it; the bar itself
  // keeps its own height and is clipped while it opens. Collapsed by styles.css under reduced motion.
  '@keyframes cmdkChipsOpen': { from: { gridTemplateRows: '0fr', opacity: 0 }, to: { gridTemplateRows: '1fr', opacity: 1 } },
  '.cmdk-chips-open': { display: 'grid', gridTemplateRows: '1fr', flexShrink: 0, animation: 'cmdkChipsOpen 180ms cubic-bezier(0.2, 0, 0, 1)' },
  '.cmdk-chips-open > div': { minHeight: 0, overflow: 'hidden' },
  // AN ANSWER ARRIVES. Its line is held open while it is asked, so nothing moves when it lands; the
  // figure alone fades in, so the eye catches it without a jump. Mounts once per answered row, not
  // on every new value, so a figure changing under the next letter does not blink.
  '@keyframes cmdkArrive': { from: { opacity: 0 }, to: { opacity: 1 } },
  '.cmdk-arrive': { animation: 'cmdkArrive 160ms ease-out' },
  // The season line draws left to right. A wipe rather than a dash offset, which needs the line's
  // length or SVG2's pathLength on a polyline; the clip reaches past the box for the round caps.
  // (The class's own rule is in ROW_CSS, beside its size.)
  '@keyframes cmdkDraw': { from: { clipPath: 'inset(-2px 100% -2px -2px)' }, to: { clipPath: 'inset(-2px -2px -2px -2px)' } },
  // STILL ASKING: the field's own underline runs while answers are out. Only once the field has been
  // still for a moment (the element is keyed to the text, so each key starts the wait again): a quick
  // answer never shows it, and typing does not set it flickering. A screen reader hears `aria-busy`
  // on the list instead. Gone under reduced motion, where the wait is zeroed and it would flash on
  // every key.
  '@keyframes cmdkBusyIn': { from: { opacity: 0 }, to: { opacity: 1 } },
  '@keyframes cmdkBusyRun': { from: { transform: 'translateX(-100%)' }, to: { transform: 'translateX(400%)' } },
  '.cmdk-busy': {
    position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, overflow: 'hidden', pointerEvents: 'none',
    opacity: 0, animation: 'cmdkBusyIn 120ms linear 300ms forwards',
    // The track: the accent faded over the paper, opaque, so it covers the focus line under it and
    // the accent segment shows against it.
    backgroundColor: 'background.paper',
    backgroundImage: (t: Theme) => `linear-gradient(${alpha(t.palette.primary.main, 0.3)}, ${alpha(t.palette.primary.main, 0.3)})`,
    '&::after': {
      content: '""', position: 'absolute', top: 0, bottom: 0, left: 0, width: '25%', bgcolor: 'primary.main',
      animation: 'cmdkBusyRun 1s cubic-bezier(0.4, 0, 0.2, 1) infinite',
    },
    '@media (prefers-reduced-motion: reduce)': { display: 'none' },
    '[data-reduce-motion="1"] &': { display: 'none' },
  },
  '.cmdk-field': { position: 'relative', flex: 1, minWidth: 0, display: 'flex' },
  '.cmdk-ghost': {
    position: 'absolute', inset: 0, py: 1, pointerEvents: 'none', whiteSpace: 'pre', overflow: 'hidden',
    fontSize: INPUT_TYPE, fontFamily: 'inherit', lineHeight: 'normal', display: 'flex', alignItems: 'center',
  },
  '.cmdk-ghost-typed': { color: 'transparent' },
  '.cmdk-ghost-rest': { color: 'text.secondary' },
  '.cmdk-input': {
    flex: 1, minWidth: 0, border: 'none', outline: 'none', bgcolor: 'transparent', p: 0, py: 1, m: 0,
    fontSize: INPUT_TYPE, fontFamily: 'inherit', color: 'text.primary',
    '&::placeholder': { color: 'text.secondary' },
    position: 'relative', lineHeight: 'normal',
  },
  '.cmdk-body': { display: 'flex', flex: 1, minHeight: 0 },
  '.cmdk-scroll': { overflowY: 'auto', flex: 1, minWidth: 0 },
  '.cmdk-empty': { m: 0, px: 2, pt: 2, pb: 0.5, fontSize: TYPE_SCALE.body, color: 'text.secondary', textAlign: 'center' },
  '.cmdk-side': { width: chromePx(320), flexShrink: 0, borderLeft: '1px solid', borderColor: 'divider', display: 'flex', flexDirection: 'column', minHeight: 0 },
  '.cmdk-group-head': { px: 2, pt: 1.25, pb: 0.5, display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' },
  '.cmdk-group-label': {
    fontSize: TYPE_SCALE.micro, fontWeight: 700, textTransform: 'uppercase', letterSpacing: typePx(1), color: 'text.secondary',
  },
  '.cmdk-clear': { cursor: 'pointer', '&:hover': { color: 'error.main' } },
  '.cmdk-grid': { display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } },
  '.cmdk-span': { gridColumn: '1 / -1' },
  '.cmdk-contents': { display: 'contents' },
} as const

/** Every result row's look, as MUI's dense ListItemButton drew it, with the row's own spacing. */
const ROW_CSS = (t: Theme) => ({
  '.cmdk-list': { listStyle: 'none', m: 0, p: 0, pb: 1, position: 'relative' },
  '.cmdk-row': {
    display: 'flex', alignItems: 'center', justifyContent: 'flex-start', position: 'relative', boxSizing: 'border-box',
    gap: t.spacing(1.25), py: 0.75, px: 2, minWidth: 0, textAlign: 'left', textDecoration: 'none', color: 'inherit',
    cursor: 'pointer', userSelect: 'none', WebkitTapHighlightColor: 'transparent', outline: 0,
    transition: t.transitions.create('background-color', { duration: t.transitions.duration.shortest }),
    '&:hover': { bgcolor: 'action.hover', '@media (hover: none)': { bgcolor: 'transparent' } },
    '&.Mui-selected': {
      bgcolor: alpha(t.palette.primary.main, t.palette.action.selectedOpacity),
      '&:hover': {
        bgcolor: alpha(t.palette.primary.main, t.palette.action.selectedOpacity + t.palette.action.hoverOpacity),
        '@media (hover: none)': { bgcolor: alpha(t.palette.primary.main, t.palette.action.selectedOpacity) },
      },
    },
  },
  '.cmdk-icon': {
    width: 32, height: 32, flexShrink: 0, borderRadius: 1.5, bgcolor: 'action.hover', color: 'text.secondary',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  },
  '.cmdk-text': { minWidth: 0 },
  // The top row on a phone wraps its card onto a line of its own, under the text, not the picture.
  // The text takes the rest of the first line from a zero basis, or its widest line wraps it under
  // the picture.
  '.cmdk-top': { flexWrap: 'wrap', rowGap: 0, pb: 1.25 },
  '.cmdk-top > .cmdk-text': { flex: '1 1 0' },
  '.cmdk-card': { flexBasis: '100%', minWidth: 0, pl: `calc(32px + ${t.spacing(1.25)})` },
  // Recent's ×: a thumb-sized target at the row's end, quiet until the row is under the pointer or lit.
  '.cmdk-remove': {
    ml: 'auto', flexShrink: 0, width: 32, height: 32, borderRadius: '50%', display: 'flex', alignItems: 'center',
    justifyContent: 'center', color: 'text.secondary',
    '&:hover': { bgcolor: 'action.hover', color: 'text.primary' },
  },
  // The theme's face and line height, which Typography gave the label and the empty line: the page
  // around them has neither, and MLB's line height differs from WPBL's. (Not the field, which
  // inherits its face as the Box it replaced did.)
  '.cmdk-group-label, .cmdk-empty, .cmdk-strip': { fontFamily: t.typography.fontFamily, lineHeight: t.typography.body1.lineHeight },
  '.cmdk-text > p': { m: 0, fontFamily: t.typography.fontFamily, letterSpacing: t.typography.body1.letterSpacing },
  '.cmdk-title': { fontWeight: 600, fontSize: TYPE_SCALE.body, lineHeight: 1.25 },
  '.cmdk-title-light': { fontWeight: 500 },
  '.cmdk-title mark': { bgcolor: 'transparent', color: 'inherit', fontWeight: 700 },
  '.cmdk-answer': { fontSize: TYPE_SCALE.meta, lineHeight: 1.3, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: ACCENT_EDGE },
  '.cmdk-answer.cmdk-quiet': { fontWeight: 400, color: 'text.secondary' },
  // Ornament, so raw px: the line sits in the answer's own line height, after the figure.
  // Beside the figure where there is room, under it where there is not (a phone): the figure itself
  // never breaks. It arrives with the answer, so either way nothing moves after. A class on the
  // line, not `:has()`: this sheet stays on the page, and a `:has()` in it is weighed on every
  // change to the page in WebKit and Firefox, where a pick's page got slower to ready (Dec 3, 2026).
  '.cmdk-answer.cmdk-with-line': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 0.75, rowGap: 0.25 },
  '.cmdk-spark': { flex: 'none', width: 48, height: 14, overflow: 'visible', animation: 'cmdkDraw 420ms cubic-bezier(0.2, 0, 0, 1)' },
  '.cmdk-sub': { fontSize: TYPE_SCALE.meta, color: 'text.secondary', lineHeight: 1.3 },
})

/** The stylesheet above, once per mount of the box; a theme change still redraws it (context). */
const PaletteStyles = React.memo(function PaletteStyles() {
  return <GlobalStyles styles={(t: Theme) => t.unstable_sx({ ...PALETTE_SX, ...ROW_CSS(t), ...STRIP_SX, ...CHIPS_SX })} />
})

// The paper's opening: A SHORT DROP INTO PLACE above a phone. Not on a phone: the keyboard rises in
// the same moment and moves the viewport, so a box also sliding there reads as two motions fighting;
// the fade alone is calmer. Opening only; the close is the quick fade. As an sx on the paper, since a
// keyframes rule needs emotion's scoping; one object per width, so it is the same one every render.
const PAPER_IN = (theme: Theme) => ({
  '@keyframes cmdkIn': {
    from: { transform: 'translateY(-6px) scale(0.985)' },
    to: { transform: 'none' },
  },
  [`${theme.breakpoints.up('sm')} and (prefers-reduced-motion: no-preference)`]: {
    animation: 'cmdkIn 180ms cubic-bezier(0.2, 0, 0, 1)',
  },
})
const PALETTE_SLOTS = {
  narrow: { backdrop: { className: 'cmdk-backdrop' }, paper: { className: 'cmdk-paper', sx: PAPER_IN } },
  wide: { backdrop: { className: 'cmdk-backdrop' }, paper: { className: 'cmdk-paper cmdk-wide', sx: PAPER_IN } },
} as const
// A `?search=` LINK OPENS THE BOX AS PART OF THE PAGE, not in answer to a tap, so it is drawn in
// place with no drop as well as no fade (`instant`). With the drop, a box that mounted late on a
// slow load moved its footer about 10px down and 5px left after first paint, which the replayed
// shift sweep failed on CI's runner (#499 at 960px, #500 at 760px). `instant` is set at each open
// and holds while the box is open, so the drop never starts partway through.
const PALETTE_SLOTS_INSTANT = {
  narrow: { backdrop: PALETTE_SLOTS.narrow.backdrop, paper: { className: 'cmdk-paper' } },
  wide: { backdrop: PALETTE_SLOTS.wide.backdrop, paper: { className: 'cmdk-paper cmdk-wide' } },
} as const

const SEARCH_ICON = <Search sx={{ fontSize: ICON_SIZE.md, color: 'text.secondary', flexShrink: 0 }} />
const PALETTE_FOOTER = (
  <Box sx={{ px: 2, py: 0.75, borderTop: '1px solid', borderColor: 'divider', display: { xs: 'none', sm: 'block' } }}>
    <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>
      ↑ ↓ to move · Enter to open · Tab to complete · ? for everything it understands
    </Typography>
  </Box>
)

export default function CommandPalette({ open, onClose, section, results: resultsNow, idle, context = null, searching, resolveCompare, resolveComparePeers, resolveGames, resolveSlate, liveNow = NO_LIVE, resolveLeader, resolvePlayerStat, resolvePlayerSeries, resolveList, resolveFirsts, resolvePaRecord, resolvePlayerQuestion, resolveFindAnswer, warmQuestions, warmPick, noteSettled, resolveMore, resolvePreview, resolveBoardPreview, resolveFindPreview, resolvePlayPreview, resolveLinkPreview, seasonCount = null, seasons = null, actions = [], takeTypeahead, instant = false }: {
  open: boolean
  /** Come up with no fade. For a `?search=` link, which opens the box during the page's own cold
   *  load: the main thread is busy then, so the 180ms fade ran for over a second on a phone with
   *  the page showing through the half-drawn box (Dec 1, 2026). A tap gets the fade. */
  instant?: boolean
  onClose: () => void
  section: NavSection
  /** The section's own player and team rows for the current text, from the search bridge. */
  results: SearchResultRow[]
  /** What to show before anything is typed, ahead of the pages. */
  idle: PaletteIdleGroup[]
  /** The page the box was opened on, as the first group of the empty box (PaletteContext). */
  context?: PaletteContext | null
  searching: boolean
  /** The section's "A vs B" lookup, from the search bridge. */
  resolveCompare?: SearchBridgeState['resolveCompare']
  resolveComparePeers?: SearchBridgeState['resolveComparePeers']
  /** The section's game lookup for "SF vs NY sep 9", from the search bridge. */
  resolveGames?: SearchBridgeState['resolveGames']
  /** The section's whole day of games for "today", "live", "scores", from the search bridge. */
  resolveSlate?: SearchBridgeState['resolveSlate']
  /** The games under way now, the empty box's first group, from the search bridge. */
  liveNow?: CompareRow[]
  /** Who leads a ranking row, from the search bridge. */
  resolveLeader?: SearchBridgeState['resolveLeader']
  /** The answer to a stat typed beside a name, for one player row, from the search bridge. */
  resolvePlayerStat?: SearchBridgeState['resolvePlayerStat']
  resolvePlayerSeries?: SearchBridgeState['resolvePlayerSeries']
  resolveList?: SearchBridgeState['resolveList']
  /** "first home run", "firsts": the play each happened on, from the search bridge (WPBL only). */
  resolveFirsts?: SearchBridgeState['resolveFirsts']
  /** "Hunters highlights", "longest game", "Hunters streak": groups the section reads off the text. */
  resolveMore?: SearchBridgeState['resolveMore']
  /** "longest at-bat", "most fouls in a PA": the plays that hold it, from the search bridge (WPBL only). */
  resolvePaRecord?: SearchBridgeState['resolvePaRecord']
  /** "Sato vs hunters", "Whitmore off Schroder": Find questions naming players (WPBL only). */
  resolvePlayerQuestion?: SearchBridgeState['resolvePlayerQuestion']
  /** "7 times · last Sep 2" for a row that opens Find, from the search bridge (WPBL only). */
  resolveFindAnswer?: SearchBridgeState['resolveFindAnswer']
  warmQuestions?: SearchBridgeState['warmQuestions']
  warmPick?: SearchBridgeState['warmPick']
  noteSettled?: SearchBridgeState['noteSettled']
  resolvePreview?: SearchBridgeState['resolvePreview']
  resolveBoardPreview?: SearchBridgeState['resolveBoardPreview']
  resolveFindPreview?: SearchBridgeState['resolveFindPreview']
  resolvePlayPreview?: SearchBridgeState['resolvePlayPreview']
  resolveLinkPreview?: SearchBridgeState['resolveLinkPreview']
  /** How many seasons the section has on record, from the search bridge. */
  seasonCount?: number | null
  /** Which, newest first, for the season chip. MLB's are the calendar's. */
  seasons?: readonly number[] | null
  /** The site's own actions (theme, settings, feedback), from the shell. */
  actions?: PaletteAction[]
  /** What was typed between the key that opened the box and the box being there to take it (the
   *  shell's typeahead buffer). Ends the keeping; the same text comes back until the box closes. */
  takeTypeahead?: () => string
}) {
  // THE LETTERS DRAW FIRST, THE ROWS AFTER. `typing` is the field, drawn on the key; `text` is the
  // same a moment later, in a render React drops when the next key lands, and every reader below
  // reads that. Before, each key ran every question reader before the letter could appear: on a
  // phone the box's own work was most of a key's time (Nov 30, 2026). The section's rows wait with
  // them, so the list never pairs one key's names with another's questions; `behind` holds Enter
  // and Tab until the rows have caught up with the field.
  const [typing, setText] = useState('')
  const deferred = useDeferredValue(typing)
  // A question typed twice is read once (searchRepeat.ts). `behind` compares the field as typed.
  const text = useMemo(() => unrepeated(deferred), [deferred])
  const results = useDeferredValue(resultsNow)
  const behind = deferred !== typing
  // The first text that reads as a question starts the section building what answers read, while
  // the reader is still typing. A name never does: most searches are names, and this reads the log.
  const looksAsked = !!warmQuestions && mightBeFinderQuestion(text)
  useEffect(() => { if (looksAsked) warmQuestions?.() }, [looksAsked, warmQuestions])
  // The questions and pick times, read fresh on every open: another tab may have asked one.
  const [recentQs, setRecentQs] = useState<RecentQuestion[]>([])
  const [rowPicks, setRowPicks] = useState<Record<string, number>>({})
  const [active, setActive] = useState(0)
  const settle = SETTLE_MS[section]
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  // Read at close, which runs from an effect cleanup, after this render's values are gone.
  const pickedRef = useRef(false)
  const chipEdits = useRef(0)
  const closeState = useRef<{ typed: number; shown: number; q?: string }>({ typed: 0, shown: 0 })

  // A fresh box on every open. On the way out: the shared query cleared, or the next section to
  // read the bridge would find this text in it, and a close without a pick reported.
  useEffect(() => {
    if (!open) return
    // The first open waits on this chunk, and a reader who pressed "/" and went straight on typing
    // had every letter of that wait dropped (Nov 10, 2026: "whitmore" in an empty box). The shell
    // keeps them, and they arrive here as if typed into the field.
    const typed = takeTypeahead?.() ?? ''
    setText(typed); setActive(0)
    if (typed) {
      setSearchQuery(nameWords(typed) ?? typed, typedSeason(typed), typedPart(typed), typed)
      setTimeout(() => inputRef.current?.setSelectionRange(typed.length, typed.length))
    }
    setRecentQs(getRecentQuestions(section)); setRowPicks(getRowPicks(section))
    pickedRef.current = false
    chipEdits.current = 0
    return () => {
      if (!pickedRef.current) {
        track(EVENTS.COMMAND_PALETTE_DISMISSED, { section, ...closeState.current })
      }
      setSearchQuery('')
    }
  }, [open, section, takeTypeahead])

  // The section's lookups below ("A vs B", "SF vs NY sep 9", a first, a player's question) are each
  // a `useHeldLookup`: asked a beat after the last key, the last answer held while the next is read.
  // A first is answered or it is no row: its link is the play, which only the answer knows.
  // THE QUESTION BEING TYPED, FINISHED: "inher" is "inherited runners" (completeQuestion). The readers
  // below ask about the typed text first and fall back to these, so a stat answers from its first
  // letters as a name does. Pure and cheap, so it runs on every key.
  // A NAME BEING TYPED IS NOT A QUESTION. "kelsie wh" is Kelsie Whitmore on the way, not her WHIP: when
  // the last word starts a word of a player the section found, after other words, nothing is
  // finished. A lone word keeps its finishes, which go after the players (`nameFirst` below).
  // The name must be a player the section found: "inherited run" and "most stolen ba" leave words
  // nameWords takes for a name, and read as one they lost their finishes (scorecard, Dec 1, 2026).
  const nameAndStat = useMemo(() => {
    if (/\s$/.test(text) || !typedStat(text) || typedPastStat(text)) return false
    // A name after "off" is the other side of the question, finished below ("hr off whit").
    if (text.toLowerCase().trim().split(/\s+/).slice(-3, -1).some(w => SPLIT_WORDS.has(w))) return false
    const name = nameWords(text)
    if (!name) return false
    const words = name.toLowerCase().split(/\s+/)
    return results.some(r => r.key.startsWith('player-')
      && words.every(w => r.title.toLowerCase().split(/[\s-]+/).some(t => t.startsWith(w))))
  }, [text, results])
  const completions = useMemo(() => {
    const words = text.toLowerCase().trim().split(/\s+/)
    const last = words[words.length - 1] ?? ''
    const head = words.slice(0, -1)
    // A word of the name the words before already typed is not one still to come: "sato s" is Sato's
    // strikeouts, and her own surname starting with "s" made it read as a name being typed.
    const naming = words.length > 1 && !/\s$/.test(text) && results.some(r => r.key.startsWith('player-')
      && r.title.toLowerCase().split(/[\s-]+/).some(w => w.startsWith(last) && w !== last && !head.some(h => w.startsWith(h))))
    // A TEAM AND THE START OF WHAT IS ASKED ABOUT IT: "firebells l" is the last game on the way, and
    // "firebells l" through "firebells last g" were No match though the whole question answers (Dec 5,
    // 2026 audit), as were roster, schedule and stats. Up to three words of the tail.
    if (!/\s$/.test(text)) {
      const clubs = sectionClubs(section)
      for (let k = 1; k <= Math.min(3, words.length - 1); k++) {
        const club = words.slice(0, -k).join(' ')
        if (!soleClub(club, clubs)) continue
        const tail = words.slice(-k).join(' ')
        const finished = TEAM_TAILS.filter(t => t.startsWith(tail) && t !== tail).slice(0, 3)
        if (finished.length) return finished.map(t => `${club} ${t}`)
      }
    }
    // A NAME BEING TYPED AFTER "OFF" IS THE QUESTION'S SUBJECT: "hr off whit" and "hr off bost" were
    // blank for every letter of the name (search scorecard, Dec 1, 2026), since nothing reads a name
    // half typed. The word is finished as the players and teams the name search found, so the
    // readers answer "hr off whitmore" and "hr off boston" on the way.
    if (words.slice(-3, -1).some(w => SPLIT_WORDS.has(w)) && !/\s$/.test(text)) {
      const head = words.slice(0, -1).join(' ')
      const finished = results.filter(r => r.key.startsWith('player-') || r.key.startsWith('team-'))
        .map(r => r.title.toLowerCase().split(/[\s-]+/).find(w => w.startsWith(last) && w !== last))
        .filter((w): w is string => !!w)
      if (finished.length) return [...new Set(finished)].slice(0, 2).map(w => `${head} ${w}`)
    }
    if (naming) return []
    // A NAME AND A WHOLE STAT IS ASKED, not being typed: the player's row answers it. Finished, "sato
    // strikeouts" was read as "sato strikeouts per inning" (Sato's most strikeouts in an inning) and
    // "whitmore home runs" as "... allowed", whose reading took "home" for at home (search scorecard,
    // Dec 1, 2026). Not a stat typed past ("whitmore walk-of"), which is a longer phrase on its way.
    if (nameAndStat) return []
    // One letter after a player the section found finishes too: with `naming` ruled out above, the
    // words before it are the whole name ("whitmore h" is her hits).
    return completeQuestion(text, 3, { letter: results.some(r => r.key.startsWith('player-')) })
  }, [text, results, nameAndStat, section])
  // "walk-of" on the way to "walk-offs": every reader sees "walk" and answers walks, so the typed
  // text's own rows are a misreading and the finish answers in their place (typedPastStat).
  const pastStat = useMemo(() => completions.length > 0 && typedPastStat(text), [completions, text])
  const typedFirst = useMemo(() => (resolveFirsts ? parseFirstText(text, sectionClubs(section)) : null), [text, resolveFirsts, section])
  // "first h" is "first home run" on the way (Nov 29, 2026: "first" and "first h" offered only the
  // examples). The finish is asked only when the letters are no first of their own, like the readers below.
  const firstFinish = useMemo(() => (resolveFirsts && !typedFirst
    ? completions.find(c => parseFirstText(c, sectionClubs(section))) ?? null : null), [resolveFirsts, typedFirst, completions, section])
  const firstAsk = useMemo(() => typedFirst ?? (firstFinish ? parseFirstText(firstFinish, sectionClubs(section)) : null), [typedFirst, firstFinish, section])
  // Which held lookups are still out for this text, written by each one as it renders (`busy`).
  const heldWaiting = useMemo(() => new Map<string, boolean>(), [])
  // A beat after the last key like every other lookup: each ask walks a season's play log, and
  // "first home run" read as a first at every letter from "first h" on.
  const firsts = useHeldLookup(text, firstAsk && resolveFirsts ? JSON.stringify(firstAsk) : null,
    () => (firstAsk && resolveFirsts ? resolveFirsts(firstAsk) : Promise.resolve(null)), settle, resolveFirsts, heldWaiting, 'firsts')
  // Whether the first asked of this text has come back, an empty answer included, which leaves
  // `firsts` null either way: a value of its own, so the rows below are read again when it lands.
  const firstsIn = !heldWaiting.get('firsts')
  // Video, game records and streaks: the section reads the words, so every settled text is asked, and
  // text that is none of them comes back empty without a read.
  // "league lo" asks the league's LOB% on the way to typing it: the one finished question this
  // asynchronous reader is given, since the league's figure is all it answers that the rows do not.
  const moreAsked = !resolveMore || text.trim().length < 3 ? null
    : parseLeagueText(text) ? text : completions.find(c => parseLeagueText(c)) ?? text
  const more = useHeldLookup(text, moreAsked,
    () => (moreAsked != null && resolveMore ? resolveMore(moreAsked) : Promise.resolve(null)), settle, resolveMore, heldWaiting, 'more')

  // A plate-appearance record, answered with its plays the same way.
  const paAsk = useMemo(() => (resolvePaRecord ? paRecordQuestion(section, text) : null), [text, section, resolvePaRecord])
  const paRecords = useHeldLookup(text, paAsk && resolvePaRecord ? JSON.stringify(paAsk) : null,
    () => (paAsk && resolvePaRecord ? resolvePaRecord(paAsk) : Promise.resolve(null)), settle, resolvePaRecord, heldWaiting, 'paRecords')

  // Or a finish of it: "firebells l" asks the last game on the way to typing it (TEAM_TAILS).
  const gameAsk = useMemo(() => {
    if (!resolveGames) return null
    const clubs = sectionClubs(section)
    return parseGameQuery(text, clubs) ?? completions.map(c => parseGameQuery(c, clubs)).find(Boolean) ?? null
  }, [text, section, resolveGames, completions])
  const gameRows = useHeldLookup(text, gameAsk ? JSON.stringify(gameAsk) : null,
    () => (gameAsk && resolveGames ? resolveGames(gameAsk) : Promise.resolve(null)), settle, resolveGames, heldWaiting, 'gameRows')
  // "today", "live", "scores": the day's games with no team named. Until Dec 2026 these offered the
  // Scores page at best and nothing for "live", the first thing a reader types once a season starts.
  const slateAsk = useMemo(() => (resolveSlate ? parseSlateQuery(text) : null), [text, resolveSlate])
  const slate = useHeldLookup(text, slateAsk ? JSON.stringify(slateAsk) : null,
    () => (slateAsk && resolveSlate ? resolveSlate(slateAsk) : Promise.resolve(null)), settle, resolveSlate, heldWaiting, 'slate')

  // A Find question naming players, read against the section's roster a beat after the last key. The
  // section reads the names out of the words, so the whole text is the question.
  // A half-typed last word ("whitmore 2 hi") reads nothing, so the finished questions are asked next,
  // as the Find rows they replace already are (`typedOrFinished`), and then the words before it: the
  // finisher has no phrase for "whitmore 2 hit g", which the Find parser reads as "2 hits" by
  // leaving the "g" out. Without both, the named rows gave way at every other letter to the ones that
  // leave the name out.
  const playerAsked = resolvePlayerQuestion && text.trim().split(/\s+/).length >= 2 ? text : null
  const playerQs = useHeldLookup(text, playerAsked, async () => {
    if (playerAsked == null || !resolvePlayerQuestion) return null
    const own = pastStat ? [] : await resolvePlayerQuestion(playerAsked)
    // A name and a whole stat ("whitmore home runs") is the player's row's, and the words before the
    // stat are a different question ("whitmore home" is at home).
    if (own.length || nameAndStat) return own
    const before = /\s$/.test(playerAsked) ? null : playerAsked.replace(/\s*\S+$/, '')
    const fallbacks = [...completions.slice(0, 2), ...(before && /\s/.test(before.trim()) ? [before] : [])]
    for (const c of fallbacks) {
      const rows = await resolvePlayerQuestion(c)
      if (rows.length) return rows
      // A likelier finish that is the name and a stat is the player row's to answer, so a later finish
      // does not lead in its place: "whitmore ho" is her home runs, and fell through to "whitmore
      // home steals", which led the box reading Never (Dec 5, 2026 audit).
      const name = nameWords(c)
      const left = name ? c.toLowerCase().replace(name.toLowerCase(), '').trim() : ''
      if (name && typedStat(c) && !/\d/.test(left) && left.split(/\s+/).length <= 2) break
    }
    return own
  }, settle, resolvePlayerQuestion, heldWaiting, 'playerQs')

  // Two teams read as a game question are not two players to compare: no lookup for them. Nor is a
  // player and a team ("Sato vs hunters"), which the player rows above answer: matched as a second
  // name, the team's word found whoever's name was nearest it.
  const comparePair = useMemo((): { a: string; b: string; season: number | null; stat?: CompareStat; bare?: true } | null => {
    const clubs = sectionClubs(section)
    if (!resolveCompare || parseGameQuery(text, clubs)) return null
    // Two names and one stat ("Whitmore or Sato more HR"): the stat goes with them, in the board's
    // columns, as a name and a stat does on a player row.
    const statPair = parseStatCompare(text)
    const columns: PlayerStatAsk['columns'] = {}
    if (statPair) for (const side of ['hitting', 'pitching', 'overall'] as const) {
      const col = statPair.stat[side] ? boardColumn(section, side, statPair.stat[side]!) : null
      if (col) columns[side] = col
    }
    const pair = parseCompareText(text) ?? (statPair && Object.keys(columns).length ? {
      a: statPair.a, b: statPair.b, season: statPair.season,
      stat: { ask: { columns, lean: statPair.stat.lean ?? null, season: statPair.season }, order: statPair.order },
    } : null)
    // "whitmore sato": two words and no join, which the section takes as a pair only when each is a
    // whole word of a different player's name. WPBL's: MLB's resolver reads a name loosely, over the
    // network, and would make a pair of any two words.
    // Not "benites versus", which asks for the second name (`peerAsk` below).
    const bare = !pair && section === 'wpbl' && !/\s$/.test(text) && !parseCompareOpen(text) ? parseBarePair(text) : null
    const asked = pair ?? (bare ? { ...bare, bare: true as const } : null)
    return asked && !soleClub(asked.a, clubs) && !soleClub(asked.b, clubs) ? asked : null
  }, [text, section, resolveCompare])
  // A beat after the last key, since MLB's answer is two network calls per try.
  const compare = useHeldLookup(text, comparePair ? JSON.stringify(comparePair) : null,
    () => (comparePair && resolveCompare
      ? (comparePair.stat ? resolveCompare(comparePair.a, comparePair.b, comparePair.season, comparePair.stat)
        : comparePair.bare ? resolveCompare(comparePair.a, comparePair.b, comparePair.season, undefined, true)
        : resolveCompare(comparePair.a, comparePair.b, comparePair.season))
      : Promise.resolve(null)), settle, resolveCompare, heldWaiting, 'compare')
  // ONE NAME AND "VS" asks who to set beside it: "sato vs" was a miss readers left twice (Dec 8, 2026),
  // and the player page's "Compare with…" fills exactly that. The section offers the players nearest
  // on the name's main figure, so the comparisons it suggests are ones worth making. Not a team:
  // "hunters vs" is a series on its way.
  const peerAsk = useMemo(() => {
    if (!resolveComparePeers || comparePair) return null
    const open = parseCompareOpen(text)
    return open && !soleClub(open.a, sectionClubs(section)) ? open : null
  }, [text, section, resolveComparePeers, comparePair])
  const peers = useHeldLookup(text, peerAsk ? JSON.stringify(peerAsk) : null,
    () => (peerAsk && resolveComparePeers ? resolveComparePeers(peerAsk.a, peerAsk.season) : Promise.resolve(null)), settle, resolveComparePeers, heldWaiting, 'peers')

  // "Whitmore avg": the player rows answer it in their subtitles, ".312 AVG · 2026", so a quick
  // question needs no click. Asked of the section for the first few player rows, a beat after the
  // last key, and kept by row and question, so the same row asked the same thing answers at once.
  const statAsk = useMemo<PlayerStatAsk | null>(() => {
    // "whitmore av" asks Whitmore's AVG on the way to typing it.
    const alias = (pastStat ? null : typedStat(text)) ?? (completions.length ? typedStat(completions[0]) : null)
    // "Bryant fielding", "Bryant errors": the fielding line, or the one figure, off the player's
    // fielding lines, since no board ranks fielding. On MLB a call per answered row, as its stat
    // answers already are.
    // "Whitmore today", "Sato last night": that day's line, ahead of any stat typed beside it, which
    // the line already carries. WPBL only, read off the box score it holds; MLB would be a call a row.
    const day = section === 'wpbl' && nameWords(text) ? typedDay(text) : null
    if (day) return { columns: {}, lean: null, season: null, day }
    const post = section === 'wpbl' && typedPostseason(text)
    const fieldingAsk = (fielding: string): PlayerStatAsk => ({ columns: {}, lean: null, season: typedSeason(text), fielding, ...(post ? { post } : {}) })
    // The stat as typed, never a finish: "Bryant fielding" finishes to "fielding percentage", and
    // the reader who typed only the part asked for the line.
    const asTyped = typedStat(text)
    const field = asTyped?.fielding && !asTyped.hitting && !asTyped.pitching && !asTyped.overall ? asTyped.fielding : 'line'
    if (typedPart(text) === 'fielding') return fieldingAsk(field)
    // A NAME ALONE ASKS FOR THE SEASON LINE (Nov 30, 2026). Nearly every search is a name (86 of 116
    // picks to Nov 29), and the row said only the number, position and team, so a quick look took a
    // click. WPBL only: its line is read off the boards search already loads, where MLB would make a
    // call per row for every name typed.
    if (!alias) return section === 'wpbl' && text.trim() ? { columns: {}, lean: null, season: typedSeason(text), line: true } : null
    const columns: PlayerStatAsk['columns'] = {}
    for (const side of ['hitting', 'pitching', 'overall'] as const) {
      const col = alias[side] ? boardColumn(section, side, alias[side]) : null
      if (col) columns[side] = col
    }
    if (!Object.keys(columns).length) return null
    // "Whitmore playoff hr": the postseason's line, on WPBL, the one section whose boards keep it.
    return { columns, lean: alias.lean ?? null, season: typedSeason(text), ...(post ? { post } : {}) }
  }, [text, section, completions, pastStat])
  // The question goes in the key, since one row is asked "avg" and then "hr" as the reader types.
  const statKey = statAsk ? JSON.stringify(statAsk) : null
  const lineAsk = !!statAsk?.line
  // No season line on a list that answers the question ("who did the Hunters keep"): only the first
  // rows would get one, so a list of ten had three rows taller than the rest.
  const listAnswer = lineAsk && results.length > 1 && !!results[0].readsAll
  const answerKeys = useMemo(() => (statKey && !listAnswer
    ? results.filter(r => r.key.startsWith('player-')).slice(0, ANSWERED_ROWS).map(r => `${statKey}${KEY_SEP}${r.key}`)
    : []), [results, statKey, listAnswer])
  const askPlayerStat = useMemo(() => (resolvePlayerStat ? (k: string) => {
    const [ask, rowKey] = k.split(KEY_SEP)
    return resolvePlayerStat(rowKey, JSON.parse(ask) as PlayerStatAsk)
  } : null), [resolvePlayerStat])
  const answerByKey = useKeyedAnswers(answerKeys, askPlayerStat, settle, resolvePlayerStat)
  // THE SEASON BEHIND A STAT, as a line beside it: the same rows and question, asked of the section
  // once the figure is there to end on. A season line (a name alone) has none.
  const seriesKeys = useMemo(() => (lineAsk ? [] : answerKeys.filter(k => answerByKey[k])), [lineAsk, answerKeys, answerByKey])
  const askSeries = useMemo(() => (resolvePlayerSeries ? (k: string) => {
    const [ask, rowKey] = k.split(KEY_SEP)
    return resolvePlayerSeries(rowKey, JSON.parse(ask) as PlayerStatAsk)
  } : null), [resolvePlayerSeries])
  const seriesByKey = useKeyedAnswers(seriesKeys, askSeries, 0, resolvePlayerSeries)

  // "Most home runs": the ranking row says who leads and with what, from the board it links to. The
  // row's key is its board's link, which names the whole ranking, so the peek is kept by it.
  // THE TEXT THE QUESTION ROWS READ: what was typed, unless no reader has a row for it, when it is
  // the finished questions. Never both, so "most strikeouts" keeps its own rows and a finish only
  // fills a silence. The readers here are the ones that answer at once; the section's own lookups
  // (names, games, plays) keep the typed text.
  const finishing = useMemo(() => {
    if (!completions.length) return false
    if (pastStat) return true
    // A page named in full ("fielding", "standings") is the answer, as the groups below treat it.
    const q = text.trim().toLowerCase()
    if (sectionPages(section).some(p => p.label.toLowerCase() === q || PAGE_WORDS[p.label]?.includes(q))) return false
    const pa = !!resolvePaRecord && !!paRecordQuestion(section, text)
    // Every question reader but Find, whose reading of a phrase's first letters is a guess (below).
    return !pa && !typedFirst && !matchupSuggestions(section, text).length && !clubPageSuggestions(section, text).length
      && !anyQuestionRow(section, text, { seasonCount }, rd => rd.kind !== 'finder')
      // Unless the last word closes a split, a place or a span Find read with every word: "Hunters at
      // home" finished "home" into home runs and put the team's home record sixth (Dec 6, 2026).
      && !findReadsToTheEnd(section, text)
      // A term asked about ("what is lob") is an answer. A term matched bare ("lob" is LOB) and a Find
      // reading ("catcher a" read as games at catcher) are guesses at the letters, kept beside the
      // finishes (LOB%, catcher arm) rather than standing in for them.
      && !termAsked(definitionSuggestions(section, text))
      // A rule asked about ("qualified") is an answer in its own words.
      && !ruleSuggestions(section, text).length
  }, [completions, pastStat, section, text, seasonCount, resolvePaRecord, typedFirst])
  /** Each reader's rows: the typed text's, or while finishing, those of every finished question
   *  that has any, a few at most, each marked with the finish it answers. */
  const readRows = useCallback(<T extends { key: string }>(read: (t: string) => T[], most = 3): (T & { completes?: string })[] => {
    if (!finishing) return read(text)
    const seen = new Set<string>()
    return completions
      .flatMap(c => read(c).map(r => ({ ...r, completes: c })))
      .filter(r => !seen.has(r.key) && !!seen.add(r.key))
      .slice(0, most)
  }, [finishing, completions, text])
  /** A reader whose typed rows are a guess (a bare term, a Find reading): those rows when there are
   *  any, else the finishes', so a finish never hides what the letters themselves matched. */
  const typedOrFinished = useCallback(<T extends { key: string }>(read: (t: string) => T[], most = 3): (T & { completes?: string })[] => {
    const own = pastStat ? [] : read(text)
    return own.length || !finishing ? own : readRows(read, most)
  }, [finishing, pastStat, text, readRows])
  // Their peeks are asked like any other ranking's.
  // ONE RANKING PER FINISH, FIVE FINISHES. "most" offered Most home runs, Most home runs allowed and
  // Most hits: two rows for the first finish, and strikeouts, the third, never showed (Dec 5, 2026
  // audit). A finish's other rankings ("... allowed") are a letter away once it is typed.
  const leaderRows = useMemo(() => {
    const read = (t: string) => leaderSuggestions(section, t, { seasonCount })
    if (!finishing) return readRows(read)
    const more = completeQuestion(text, 5, { letter: results.some(r => r.key.startsWith('player-')) })
    const finishes = completions.every((c, i) => more[i] === c) ? more : completions
    const seen = new Set<string>()
    return finishes.flatMap(c => read(c).slice(0, 1).map(r => ({ ...r, completes: c })))
      .filter(r => !seen.has(r.key) && !!seen.add(r.key))
      .slice(0, 5)
  }, [readRows, section, seasonCount, finishing, text, completions, results])
  const leaderAsks = useMemo(() => new Map(leaderRows.map(r => [r.key, r.ask])), [leaderRows])
  const leaderAsksRef = useRef(leaderAsks)
  leaderAsksRef.current = leaderAsks
  const askLeader = useMemo(() => (resolveLeader ? (k: string) => {
    const ask = leaderAsksRef.current.get(k)
    return ask ? resolveLeader(ask) : Promise.resolve(null)
  } : null), [resolveLeader])
  const peek = useKeyedAnswers<LeaderPeek>(leaderRows.map(r => r.key), askLeader, settle, resolveLeader)
  // "Hunters players over .300": a list off the board, answered with how many and who leads.
  const listRows = useMemo(() => (resolveList ? listSuggestions(section, text) : []), [section, text, resolveList])
  // Read once a section, not per key: the list is rebuilt on every keystroke.
  const exampleCards = useMemo(() => new Map(EXAMPLES[section].map(ex => [ex.q, exampleCard(section, ex, seasonCount)])), [section, seasonCount])
  const listAsks = useRef(new Map<string, ListSuggestion['ask']>())
  listAsks.current = new Map(listRows.map(r => [r.key, r.ask]))
  const askList = useMemo(() => (resolveList ? (k: string) => {
    const ask = listAsks.current.get(k)
    return ask ? resolveList(ask) : Promise.resolve(null)
  } : null), [resolveList])
  const listAnswers = useKeyedAnswers(listRows.map(r => r.key), askList, settle, resolveList)

  // A team playing RIGHT NOW: "Dodgers" offers their live game above everything else, with the score
  // and the inning. Asked of the section's own game lookup for today, only when the text is a team and
  // nothing more (a day or a second team is already a game question, answered by the rows above).
  // And A TEAM PLAYING TODAY at all (Dec 2026): its game before first pitch ("Today · 7:05 PM") and
  // after the final, in the Today group under any live game, so "Dodgers" on a game day is the game.
  const liveClub = useMemo(() => {
    const clubs = sectionClubs(section)
    return resolveGames && !parseGameQuery(text, clubs) ? soleClub(text, clubs) : null
  }, [text, section, resolveGames])
  // Games only, never the day's note: the lookup answers "Boston today" on an off day with "No game",
  // which typed is an answer, but under a team's name alone it led the box every day of the winter
  // ("hunters" opened Scores on "No game", Nov 30, 2026) instead of the team.
  const liveRows = useHeldLookup(text, liveClub ? JSON.stringify(liveClub) : null,
    () => (liveClub && resolveGames
      ? resolveGames({ clubs: [liveClub], when: { date: todayIso() } }).then(rows => rows.filter(r => !r.note))
      : Promise.resolve(null)), settle, resolveGames, heldWaiting, 'liveRows')

  // "Ohtani" on WPBL, "Whitmore" on MLB: one row into the other section, asked only once this one
  // has finished and found no player, and only for text that is a plain name (no stat, year or
  // number), so a question never costs a lookup in a section it is not about.
  // A draft pick found by name (WPBL's `newcomer-` rows) is the section's own player as much as one
  // with a page: "Rowan" there is no question for MLB.
  const ownPlayers = results.some(r => r.key.startsWith('player-') || r.key.startsWith('newcomer-'))
  const [elsewhere, setElsewhere] = useState<{ text: string; row: OtherSectionRow } | null>(null)
  useEffect(() => {
    const name = text.trim()
    // Nor a word a question starts with: "most" found MLB's Johnny Mostil (Dec 1, 2026).
    if (ownPlayers || searching || name.length < 3 || /\d/.test(name) || nameWords(text) != null || LEAD_WORDS_TYPED.test(name)) return
    let live = true
    const t = setTimeout(() => {
      otherSectionPlayer(section, name).then(row => { if (live && row) setElsewhere({ text, row }) }).catch(() => {})
    }, 300)
    return () => { live = false; clearTimeout(t) }
  }, [text, section, ownPlayers, searching])

  const change = (v: string) => {
    setText(v); setActive(0); lit.current = null; enterWhenFresh.current = null
    // "whitmore hr" searches names for "whitmore": the stat and any year are for the rows above,
    // and no player is called "whitmore hr". The year goes along on its own, so "Ohtani 2023"
    // opens Ohtani on 2023, and so does a part of the card: "Ohtani splits" opens him at the splits.
    // THE NAMES IN A QUESTION BEING TYPED. "whitmore av" searches "whitmore", from the finished
    // "whitmore avg". And a half-typed word is no name: "most hits in a ga" found Gabrielle Haas
    // from "ga" until the finish "most hits in a game" said the whole text is a question.
    v = unrepeated(v)
    const typed = nameWords(v)
    // After "off" the word is the other side's name: "hr off whi" searched "hr off whip", found no
    // one, and the box had nothing to finish Whitmore from (scorecard, Dec 1, 2026).
    const otherSide = v.toLowerCase().trim().split(/\s+/).slice(-3, -1).some(w => SPLIT_WORDS.has(w))
    const finished = otherSide ? undefined : completeQuestion(v, 1)[0]
    // A lone word is searched as typed: "ste" is Stephanie as much as steals.
    const names = !finished || !/\s/.test(v.trim()) ? typed ?? v
      : typed && nameWords(finished) === typed ? typed
      : nameWords(finished) ?? finished
    setSearchQuery(names, typedSeason(v), typedPart(v), v)
  }

  // ONE LETTER PAST A NAME THAT FOUND NO ONE is the start of a stat: "whitmore h" names no player, so
  // the names go out again without the letter, and `completions` finishes it as her hits (`letter`).
  // Only once the text as typed has come back empty, so "kelsie w" stays Kelsie Whitmore on the way.
  // Once per text: a name that finds no one without the letter either leaves the miss as it was.
  const retried = useRef<string | null>(null)
  useEffect(() => {
    const m = /^(.*\S)\s+([a-z])$/i.exec(text)
    if (!m || searching || retried.current === text || results.some(r => r.key.startsWith('player-'))) return
    // Words that already ask something are no name, and each retry is a search and a render: "hr w"
    // and "most hr in a" did both on every word of a question (Dec 5, 2026 search speed sweep).
    if (typedStat(m[1]) || LEAD_WORDS_TYPED.test(m[1].trim().split(/\s+/)[0]) || /\d/.test(m[1])) return
    retried.current = text
    setSearchQuery(m[1], typedSeason(text), typedPart(text))
  }, [text, results, searching])

  const rawGroups = useMemo<Group[]>(() => {
    const q = text.trim().toLowerCase()
    const pageItem = (p: PageEntry, i: number, owner: NavSection = section): Item => ({
      key: `page-${p.href}-${i}`, kind: 'page', title: p.label,
      subtitle: owner === section ? p.hint : [owner === 'mlb' ? 'MLB' : 'WPBL', p.hint].filter(Boolean).join(' · '), href: p.href,
      icon: <Article sx={{ fontSize: ICON_SIZE.md }} />,
      onOpen: () => {
        // MLB's `?open=` rows are a board over a tab, which the tab's owner opens on its next
        // mount or right away if it is mounted: the same intent the toolbar's More menu hands it.
        const link = owner === 'mlb' ? parseDeepLink(p.href) : null
        if (link) requestDeepLink(link)
      },
    })

    const suggestionItems: Item[] = EXAMPLES[section].map(ex => ({
      key: `ex-${ex.q}`, kind: 'example' as const, title: ex.q, subtitle: ex.what, icon: ex.icon, ...exampleCards.get(ex.q),
      onOpen: () => { change(ex.q); inputRef.current?.focus() },
    }))
    // The headline few, then "?" for the rest: the empty box and a miss both end on these.
    const leadSuggestions: Item[] = [
      ...suggestionItems.filter((_, i) => EXAMPLES[section][i].lead),
      // A ROW OF ITS OWN ACROSS BOTH COLUMNS. Titled "?" in one cell of the grid, it read as a stray
      // glyph left over at the end (Dec 4, 2026 audit). Its key stays 'ex-?' for the pick counts.
      { key: 'ex-?', kind: 'example' as const, title: 'All examples', icon: ic(Search), span: true,
        onOpen: () => { change('?'); inputRef.current?.focus() } },
    ]
    // "?" is a question about the box itself: the whole of the Suggestions list, with nothing else around it.
    // Under headings: one grid of 28 rows read as a wall, with nothing to scan by (Dec 4, 2026 audit).
    if (q === '?') {
      return EXAMPLE_GROUPS.map(label => ({ label, grid: true, items: suggestionItems.filter((_, i) => EXAMPLES[section][i].group === label) }))
        .filter(g => g.items.length)
    }

    const idleGroups = (): Group[] => {
      // Recent is the section's players and teams and this device's questions, as one list.
      const sectionRecent = idle.find(g => g.label === 'Recent')
      const recent = mergeRecent(sectionRecent?.rows ?? [], recentQs, rowPicks, PALETTE_RECENTS)
        .map((e): Item => ('row' in e
          ? { ...rowItem('recent')(e.row), onRemove: sectionRecent?.onRemove ? () => sectionRecent.onRemove!(e.row.key) : undefined }
          : { ...questionItem(e.question), onRemove: () => { removeRecentQuestion(section, e.question.href, e.question.scrollTo); setRecentQs(getRecentQuestions(section)) } }))
      const clearRecent = sectionRecent?.onClear || recentQs.length
        ? () => { sectionRecent?.onClear?.(); clearRecentQuestions(section); setRecentQs([]); setRowPicks({}) }
        : undefined
      // What was typed into the box by a "Compare with…" row is a question still being asked, so the
      // row keeps the box open and is counted as an example is (ADMIN_ANALYTICS: an example pick
      // is not an outcome). Every other page row leaves, as a 'context' pick.
      const pageItems: Item[] = (context?.rows ?? []).map((r: PaletteContextRow) => r.fill != null
        ? { key: `ctx-${r.key}`, kind: 'example' as const, title: r.title, subtitle: r.subtitle, icon: CONTEXT_ICON[r.icon ?? 'part'],
            onOpen: () => { change(r.fill!); inputRef.current?.focus() } }
        : { key: `ctx-${r.key}`, kind: 'context' as const, title: r.title, subtitle: r.subtitle, href: r.href, avatar: r.avatar,
            icon: r.avatar ? undefined : CONTEXT_ICON[r.icon ?? 'part'],
            onOpen: () => { if (r.scrollTo) requestSectionScroll(r.scrollTo) } })
      // A GAME UNDER WAY LEADS THE EMPTY BOX: mid-game, the score is the likeliest thing the box was
      // opened for. Kept by the section from its own poll, so it is there the moment the box opens.
      const live: Item[] = liveNow.map(r => ({
        key: `live-${r.href}`, kind: 'game' as const, title: r.title, subtitle: r.subtitle, href: r.href,
        icon: <SportsBaseball sx={{ fontSize: ICON_SIZE.md }} />, onOpen: () => {},
      }))
      return [
        { label: 'Live now', items: live },
        ...(context ? [{ label: context.label, items: pageItems }] : []),
        { label: 'Recent', items: recent, onClear: clearRecent },
        ...idle.filter(g => g !== sectionRecent).map(g => ({ label: g.label, items: g.rows.map(rowItem(g.kind)), onClear: g.onClear })),
        // The headline few, then "?" for the rest. Twenty-seven rows under the players pushed the
        // players a reader came for into a long manual nobody read (4 picks in 145 opens to Nov 29).
        { label: 'Suggestions', grid: true, items: leadSuggestions },
      ].filter(g => g.items.length)
    }
    if (!q) return idleGroups()

    const gameItem = (stale: boolean) => (r: CompareRow): Item => ({
      key: `game-${r.href}${r.note ? `-${r.title}` : ''}`, kind: 'game' as const, title: r.title, subtitle: r.subtitle, href: r.href,
      icon: r.note ? <Event sx={{ fontSize: ICON_SIZE.md }} /> : <SportsBaseball sx={{ fontSize: ICON_SIZE.md }} />, onOpen: () => {}, stale,
    })
    const asked = gameRows?.value ?? []
    const day = slate?.value ?? []
    // Live games lead, whichever lookup found them: a reader typing a team mid-game wants the game.
    const liveGames: Item[] = [
      ...asked.filter(r => r.live).map(gameItem(!!gameRows?.stale)),
      ...(liveRows?.value ?? []).filter(r => r.live).map(gameItem(!!liveRows?.stale)),
      ...day.filter(r => r.live).map(gameItem(!!slate?.stale)),
    ].filter((r, i, all) => all.findIndex(o => o.href === r.href) === i)
    const slateItems: Item[] = [
      ...day.filter(r => !r.live).map(gameItem(!!slate?.stale)),
      ...(liveRows?.value ?? []).filter(r => !r.live).map(gameItem(!!liveRows?.stale)),
    ]
    const slateLabel = slateAsk ? slateLabelOf(slateAsk) : 'Today'
    const games: Item[] = asked.filter(r => !r.live).map(gameItem(!!gameRows?.stale))
    const matchups: Item[] = matchupSuggestions(section, text).map(m => ({
      key: m.key, kind: 'matchup', title: m.title, subtitle: 'Season series · every meeting', href: m.href,
      icon: <CompareArrows sx={{ fontSize: ICON_SIZE.md }} />, onOpen: () => {},
    }))
    const compared: Item[] = compare ? [{
      key: `compare-${compare.value.href}`, kind: 'compare', title: compare.value.title, answer: compare.value.answer,
      subtitle: `Compare · ${compare.value.subtitle}`, href: compare.value.href,
      icon: <CompareArrows sx={{ fontSize: ICON_SIZE.md }} />, onOpen: () => {}, stale: compare.stale,
    }] : (peers?.value ?? []).map(r => ({
      key: `compare-${r.href}`, kind: 'compare' as const, title: r.title, answer: r.answer,
      subtitle: `Compare · ${r.subtitle}`, href: r.href,
      icon: <CompareArrows sx={{ fontSize: ICON_SIZE.md }} />, onOpen: () => {}, stale: peers!.stale,
    }))
    const clubPages: Item[] = typedOrFinished(t => clubPageSuggestions(section, t)).map(s => ({
      key: s.key, kind: 'club_page', title: s.title, subtitle: 'Team page', href: s.href, completes: s.completes,
      icon: <Groups sx={{ fontSize: ICON_SIZE.md }} />,
      onOpen: () => { if (s.scrollTo) requestSectionScroll(s.scrollTo) },
    }))
    const positionRanks: Item[] = readRows(t => positionRankSuggestions(section, t)).map(s => ({
      key: s.key, kind: 'leader', title: s.title, subtitle: s.subtitle, href: s.href, completes: s.completes,
      icon: <Leaderboard sx={{ fontSize: ICON_SIZE.md }} />, onOpen: () => {},
    }))
    const lists: Item[] = listRows.map(s => ({
      key: s.key, kind: 'leader', title: s.title, subtitle: s.subtitle, href: s.href,
      answer: listAnswers[s.key] ?? undefined, pending: !(s.key in listAnswers),
      icon: <Leaderboard sx={{ fontSize: ICON_SIZE.md }} />, onOpen: () => {},
    }))
    const leaders: Item[] = paAsk ? [] : [...lists, ...positionRanks, ...leaderRows.map(s => {
      const p = peek[s.key] ?? undefined
      return {
        key: s.key, kind: 'leader', title: s.title, href: s.href, completes: s.completes, reading: { kind: 'leader', p: s.parsed },
        shareHref: section === 'wpbl' ? wpblAnswerHref(s.ask, s.parsed.field, p?.season) : undefined,
        // The answer on its line, then which table it opens and which year. The year the leader was
        // read for wins over the guess made before it.
        answer: p ? peekText(p) : undefined, pending: !!resolveLeader && !(s.key in peek),
        // The slice rides along: a playoff ranking's year reads "2026 playoffs", not the season's.
        subtitle: [`${s.side} stats`, peekSpan(p) ? `${peekSpan(p)}${s.parsed.post ? ' playoffs' : ''}` : s.span].join(' · '),
        icon: <Leaderboard sx={{ fontSize: ICON_SIZE.md }} />,
        onOpen: () => {},
      } as Item
    })]
    // "hr vs boston": who has the most against them, on Find, beside the team's own total below.
    const scopedRanks: Item[] = (paAsk ? [] : readRows(t => scopedRankSuggestions(section, t))).map(s => ({
      key: s.key, kind: 'leader', title: s.title, subtitle: s.subtitle, href: s.href, completes: s.completes,
      icon: <Leaderboard sx={{ fontSize: ICON_SIZE.md }} />, onOpen: () => {},
    }))
    const teamRanks: Item[] = (paAsk ? [] : readRows(t => teamRankSuggestions(section, t))).map(s => ({
      key: s.key, kind: 'team_rank', title: s.title, subtitle: s.subtitle, href: s.href, completes: s.completes,
      icon: <Groups sx={{ fontSize: ICON_SIZE.md }} />, onOpen: () => {},
    }))
    const other: Item[] = elsewhere && elsewhere.text === text && !ownPlayers ? [{
      key: `other-${elsewhere.row.href}`, kind: 'other_section', title: elsewhere.row.title,
      subtitle: elsewhere.row.subtitle, href: elsewhere.row.href,
      icon: <SportsBaseball sx={{ fontSize: ICON_SIZE.md }} />, onOpen: () => {},
    }] : []
    // A plate-appearance record opens its play; the "N tied" row after the plays opens Find.
    const paRows: Item[] = (paRecords?.value ?? []).map(r => isClip(r) ? { ...clipItem(r, 'record'), stale: paRecords!.stale } : ({ stale: paRecords!.stale,
      key: r.key, kind: 'record', title: r.title,
      ...(r.detail.startsWith('Find · ') ? { subtitle: r.detail } : { answer: r.detail, subtitle: 'Record · Play-by-play' }),
      href: r.href, icon: <EmojiEvents sx={{ fontSize: ICON_SIZE.md }} />, onOpen: r.open, play: r.play,
    }))
    // Once it is a plate-appearance record, the single-game records, rankings and Find readings that
    // share its words ("most strikeouts", "most pitches") answer a question nobody asked.
    const records: Item[] = [...paRows, ...(paAsk ? [] : readRows(t => recordSuggestions(section, t))).map(s => ({
      key: s.key, kind: 'record' as const, title: s.title, subtitle: s.subtitle, href: s.href, scrollTo: s.scrollTo, completes: s.completes,
      icon: <EmojiEvents sx={{ fontSize: ICON_SIZE.md }} />,
      onOpen: () => { if (s.scrollTo) requestSectionScroll(s.scrollTo) },
    }))]
    // A first, a last and a milestone are the same row; the group says which was asked. One still to
    // come opens Find rather than a play, and says so.
    const firstGroup = firstAsk?.which === 'last' ? 'Latest' : typeof firstAsk?.which === 'number' ? 'Milestones' : 'Firsts'
    const firstRows: Item[] = (firsts?.value ?? []).map(f => isClip(f) ? { ...clipItem(f, 'first'), completes: firstFinish ?? undefined, stale: firsts!.stale } : ({ stale: firsts!.stale,
      key: f.key, kind: 'first', title: f.title, answer: f.detail, completes: firstFinish ?? undefined,
      subtitle: `${firstGroup} · ${f.href.includes('board=find') ? 'Find' : 'Play-by-play'}`, href: f.href,
      icon: <Flag sx={{ fontSize: ICON_SIZE.md }} />, onOpen: f.open, play: f.play,
    }))
    const moreGroups = (more?.value ?? []).map(g => ({
      label: g.label,
      items: g.rows.map((r): Item => ({
        key: r.key, kind: 'first', title: r.title, answer: r.detail, href: r.href, onOpen: r.open, stale: more!.stale, play: r.play,
        subtitle: g.icon === 'video' ? 'Video' : g.icon === 'game' ? 'Game Center' : g.icon === 'standings' ? 'Standings' : g.icon === 'league' ? 'League' : g.icon === 'pitches' ? 'Pitch by pitch' : g.icon === 'tracked' ? 'Tracked' : g.icon === 'umpires' ? 'Umpires' : g.icon === 'lineup' ? 'Lineup' : g.icon === 'roster' ? (r.href.startsWith('/wpbl/stats') ? 'Player' : 'Page') : 'Streak',
        icon: g.icon === 'video' ? <PlayCircleOutlined sx={{ fontSize: ICON_SIZE.md }} />
          : g.icon === 'game' ? <SportsBaseball sx={{ fontSize: ICON_SIZE.md }} />
          : g.icon === 'standings' || g.icon === 'league' || g.icon === 'pitches' || g.icon === 'tracked' || g.icon === 'lineup' || g.icon === 'umpires' ? <Leaderboard sx={{ fontSize: ICON_SIZE.md }} />
          : g.icon === 'roster' ? <Person sx={{ fontSize: ICON_SIZE.md }} /> : <Timeline sx={{ fontSize: ICON_SIZE.md }} />,
      })),
    }))
    const acts: Item[] = q.length < 2 ? [] : actions
      .filter(a => [a.title.toLowerCase(), ...a.words].some(w => w.startsWith(q) || (q.length >= 4 && q.includes(w))))
      .map(a => ({ key: `action-${a.key}`, kind: 'action', title: a.title, subtitle: a.hint, icon: <Tune sx={{ fontSize: ICON_SIZE.md }} />, onOpen: a.run }))
    // A definition is asked of the first finish that is a term, so "what is in" asks one term, unless
    // the letters themselves are one ("lob" is LOB, shown beside the finish LOB%).
    const ownTerm = { ...definitionSuggestions(section, text), c: undefined as string | undefined }
    const defined = !finishing || (ownTerm.rows.length && !pastStat) ? ownTerm
      : completions.map(c => ({ ...definitionSuggestions(section, c), c: c as string | undefined })).find(d => d.rows.length) ?? ownTerm
    const definitions: Item[] = defined.rows.map(s => ({
      key: s.key, kind: 'definition', title: s.title, subtitle: s.subtitle, href: s.href, scrollTo: s.scrollTo, completes: defined.c,
      icon: <MenuBook sx={{ fontSize: ICON_SIZE.md }} />,
      onOpen: () => requestSectionScroll(s.scrollTo),
    }))
    // The glossary's rules, asked in the words a reader uses for them ("qualified", "how many
    // innings"). A question about the league, answered by the page, so they go first.
    const rules: Item[] = [...ruleSuggestions(section, text).map(s => ({
      key: s.key, kind: 'definition' as const, title: s.title, subtitle: s.subtitle, href: s.href, scrollTo: s.scrollTo,
      icon: <MenuBook sx={{ fontSize: ICON_SIZE.md }} />,
      onOpen: () => requestSectionScroll(s.scrollTo),
    })), ...unrecordedSuggestions(section, text).map(s => ({
      key: s.key, kind: 'definition' as const, title: s.title, answer: 'Not in the league’s data', subtitle: 'Data sources', href: s.href,
      icon: <MenuBook sx={{ fontSize: ICON_SIZE.md }} />, onOpen: () => {}, quiet: true,
    }))]
    // A ranking is never also a line question ("top 10 ops" is not "an OPS of at least 10").
    // A team's first opens its play; beside it, the board of every one of them, the first at its top.
    // A FIRST THAT NEVER HAPPENED IS NO FIRST. "steals of home" reads as the last one, and with none in
    // the play log the lookup comes back empty, which left only a closest reading (scorecard, Dec 1,
    // 2026). Once it is in and empty, the text is read as the Find question it also is, which answers
    // Never.
    const firstNone = !!firstAsk && firstsIn && !firsts?.value?.length
    const firstFind = firstAsk && !firstNone ? firstFindText(firstAsk) : null
    const findReadings = firstFind ? finderSuggestions(section, firstFind.text).filter(s => s.parsed.side === firstFind.side).slice(0, 1)
      : !leaders.length && (!firstAsk || firstNone) && !paAsk
        ? typedOrFinished(t => (mightBeFinderQuestion(t) ? finderSuggestions(section, t) : []), 2) : []
    // And with no Find question either ("triple play": the feed has no column for one), the answer
    // itself: it has not happened. The league's own only; a team's or a player's first that never
    // came is the name search's to say.
    const neverFirst: Item[] = firstNone && !findReadings.length && firstAsk!.kinds.length === 1 && !firstAsk!.teamId && !firstAsk!.who
      ? [{ key: `first-never-${firstAsk!.kinds[0]}`, kind: 'first', title: occurrenceTitle(firstAsk!.kinds[0], firstAsk!.which, {}, firstAsk!.phase),
        answer: 'Never', subtitle: `${firstGroup} · Play-by-play`, icon: <Flag sx={{ fontSize: ICON_SIZE.md }} />, onOpen: () => {} }]
      : []
    const finder: Item[] = findReadings.map(s => ({
      key: s.key, kind: 'finder', title: s.title, subtitle: `Find · ${s.subtitle}`, href: s.href,
      completes: (s as { completes?: string }).completes, reading: { kind: 'find', p: s.parsed },
      icon: <ManageSearch sx={{ fontSize: ICON_SIZE.md }} />,
      onOpen: () => {
        track(EVENTS.SEARCH_FINDER_PICKED, {
          section, side: s.parsed.side, conditions: s.parsed.conditions.length,
          clubs: [s.parsed.teamId, s.parsed.oppId].filter(Boolean).length,
          venue: s.parsed.venue, ignored: s.parsed.ignored.length, from: 'palette',
        })
      },
    }))
    // NAMED PLAYERS: a batter against a pitcher leads the compare row for the same two names, and a
    // player's own question leads the Find readings, whose versions without the name ("Ignored:
    // whitmore") then answer a question nobody asked.
    const named = playerQs?.value ?? []
    const playerItem = (r: PlayerQuestionRow): Item => ({
      key: r.key, kind: 'finder', title: r.title, subtitle: `Find · ${r.subtitle}`, href: r.href,
      ...(r.reading ? { reading: { kind: 'find' as const, p: r.reading } } : {}),
      icon: <ManageSearch sx={{ fontSize: ICON_SIZE.md }} />, onOpen: () => {}, stale: playerQs!.stale,
    })
    // Two players compared on a stat are not a batter against a pitcher: "whitmore or sato more hr"
    // read as Whitmore's home runs off Sato (Dec 3, 2026).
    const matchupRows = comparePair?.stat ? [] : named.filter(r => r.matchup).map(playerItem)
    // ONE QUESTION AT SEVERAL GRAINS gets one heading. "Whitmore vs Hunters" read as four rows that
    // each began "Kelsie Whitmore vs Hunters (", and only the end told them apart (Dec 2026). When
    // every one of a player's rows is the same question, the question heads their group and each
    // row says only its grain.
    const own = named.filter(r => !r.matchup)
    const grains = own.length >= 2 ? own.map(r => r.title.match(/^(.+) \((.+)\)$/)) : []
    const oneQuestion = grains.length && grains.every(m => m && m[1] === grains[0]![1]) ? grains[0]![1] : null
    const ownRows = own.map((r, i) => (oneQuestion ? { ...playerItem(r), shortTitle: grains[i]![2].charAt(0).toUpperCase() + grains[i]![2].slice(1) } : playerItem(r)))
    // And while the section is still looking: a word Find left out may be a name the roster has not
    // brought yet. "whitmore 2 hit games" on a first visit offered every player's 2-hit games, "not
    // used: whitmore", until the roster landed (Dec 4, 2026 layout sweep).
    // And when the word left out is a player the section found: "whitmore s" read as every player's
    // steals of home, "Ignored: whitmore", above Whitmore's own row (Dec 5, 2026 audit).
    const unusedName = (f: { subtitle?: string }) => {
      const left = /Ignored: (.+)$/.exec(f.subtitle ?? '')?.[1].toLowerCase().split(/[\s,]+/).filter(Boolean)
      return !!left?.length && left.every(w => results.some(r => r.key.startsWith('player-') && r.title.toLowerCase().split(/[\s-]+/).some(t => t.startsWith(w))))
    }
    const findRows = [...(oneQuestion ? [] : ownRows), ...(named.length || searching ? finder.filter(f => !f.subtitle.includes('Ignored:')) : finder.filter(f => !unusedName(f)))]
    const seen = new Set<string>()
    const dated = datedScores(section, q)
    const pages: Item[] = [...(dated ? [dated] : []), ...sectionPages(section)]
      .map(p => ({ p, score: p === dated ? 4 : pageScore(p, q) }))
      .filter(x => x.score > 0 && !seen.has(x.p.href) && seen.add(x.p.href))
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map((x, i) => pageItem(x.p, i))
    // "scorigami" on MLB found nothing (Oct 2026): the page is WPBL's, and only the section's own
    // pages were searched. The other section's pages answer only when this one has none, and only
    // by name (score 2 and up), so a word in a hint never pulls in the other league.
    const otherSide: NavSection = section === 'mlb' ? 'wpbl' : 'mlb'
    const otherPages: Item[] = pages.length || q.length < 3 ? [] : sectionPages(otherSide)
      .map(p => ({ p, score: pageScore(p, q) }))
      .filter(x => x.score >= 2 && !seen.has(x.p.href) && seen.add(x.p.href))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((x, i) => pageItem(x.p, i, otherSide))

    // A PAGE NAMED IN FULL IS THE ANSWER. "Standings" on MLB led with Garrett Stallings, a fuzzy name
    // match, and left the page under every player (Nov 20, 2026). Typed exactly as a page is called
    // (its name or a word in PAGE_WORDS), the page goes first, unless a player or team has that very name.
    const namesPage = sectionPages(section).some(p => p.label.toLowerCase() === q || PAGE_WORDS[p.label]?.includes(q))
    const namesResult = results.some(r => r.title.toLowerCase() === q)
    const pagesGroup = { label: 'Pages', items: pages }
    const pagesFirst = namesPage && !namesResult && pages.length > 0
    // A term asked about in words ("what is OPS") is the answer; typed bare ("ops") it is more
    // likely the board, so it waits behind the rankings and the Find readings.
    const glossary = { label: 'Glossary', items: definitions }
    // WORDS A NAME ROW DID NOT READ. "Hunters vs LHP" found the team by its name and led with its page,
    // the arm dropped without a word (Dec 6, 2026). A row that answers less than was asked says what it
    // skipped, as the closest readings do, and goes after the rows that read every word. Not the words
    // of the row's own name ("June" is a month and a first name), nor a roster question's list, which
    // is the answer to all of it.
    const narrowing = narrowingPhrases(text)
    const skipped = (r: SearchResultRow) => (r.readsAll ? [] : narrowing.filter(ph => !foldTyped(r.title).includes(foldTyped(ph))))
    const markSkipped = (r: SearchResultRow, item: Item): Item => {
      const left = skipped(r)
      return left.length ? { ...item, subtitle: [`Ignored: ${left.join(', ')}`, item.subtitle].filter(Boolean).join(' · ') } : item
    }
    // A question the section answers with a list of players (WPBL's draftQuestion.ts) has its own heading
    // and every row it was given: a team's kept players are 10, two more than a name search shows.
    const leadsAs = results[0]?.leadsAs
    const playersGroup = { label: leadsAs ?? 'Players & teams', items: results.slice(0, leadsAs ? 10 : 8).map(r => markSkipped(r, (() => {
      const k = statKey ? `${statKey}${KEY_SEP}${r.key}` : null
      const asked = k != null && !!resolvePlayerStat && answerKeys.includes(k)
      const answer = (k != null && answerByKey[k]) || undefined
      const highlight = r.forgiving ? undefined : (nameWords(text) ?? text)
      // Live outranks the season line a name alone asks for; a stat typed beside the name keeps the
      // answer line, and where they are goes in front of the subtitle.
      if (r.live) {
        return lineAsk || !k
          ? { ...rowItem('result')(r), answer: r.live, highlight }
          : { ...rowItem('result')(r), answer, pending: asked && !(k in answerByKey), subtitle: [r.live, r.subtitle].filter(Boolean).join(' · '), highlight }
      }
      // THE FIGURE WAITS FOR ITS LINE, a beat at most (the same board, read already), so the answer
      // lands once and whole: drawn as the line arrived, the line then wrapped it on a phone and the
      // rows under it moved.
      const held = k != null && !!resolvePlayerSeries && seriesKeys.includes(k) && !(k in seriesByKey)
      return { ...rowItem('result')(r), answer: held ? undefined : answer, pending: asked && (!(k in answerByKey) || held), quiet: lineAsk, highlight,
        spark: (k != null && seriesByKey[k]) || undefined }
    })())) }
    // A FINISH IS A GUESS, A NAME IS WHAT WAS TYPED. "ste" finds Stephanie as typed and "steals" only
    // as a finish, so while finishing, the players the letters match go first and the finished
    // questions follow. One word only: after more words the text is a question, and a name its letters
    // found is the guess. Only a player row counts: a team or page the letters match keeps its place.
    const nameFirst = finishing && !/\s/.test(text.trim()) && results.some(r => r.key.startsWith('player-') && !skipped(r).length)
    // The order lives in searchGroupOrder.ts, which the corpus test reads too. "more" is several groups.
    const bySlot: Record<GroupSlot, Group[]> = {
      live: [{ label: 'Live now', items: liveGames }],
      slate: [{ label: slateLabel, items: slateItems }],
      pages: [pagesGroup],
      rules: [{ label: 'Rules', items: rules }],
      glossary: [glossary],
      games: [{ label: 'Games', items: games }],
      matchups: [{ label: 'Matchups', items: matchups }],
      teams: [{ label: 'Teams', items: clubPages }],
      batter_vs_pitcher: [{ label: 'Batter vs pitcher', items: matchupRows }],
      compare: [{ label: 'Compare', items: compared }],
      firsts: [{ label: firstGroup, items: [...firstRows, ...neverFirst] }],
      more: moreGroups,
      players: [playersGroup],
      records: [{ label: 'Records', items: records }],
      team_stats: [{ label: 'Team stats', items: teamRanks }],
      rankings: [{ label: 'Rankings', items: [...scopedRanks, ...leaders] }],
      own_question: oneQuestion ? [{ label: oneQuestion, items: ownRows }] : [],
      find: [{ label: 'Find', items: findRows }],
      other_section: [{ label: section === 'mlb' ? 'In the WPBL' : 'In MLB', items: [...other, ...otherPages] }],
      actions: [{ label: 'Actions', items: acts }],
    }
    let found = groupOrder({ pagesFirst, definitionAsked: defined.asked, plateAppearanceRecord: paRows.length > 0, nameFirst, playersLead: leadsAs != null })
      .flatMap(slot => bySlot[slot]).filter(g => g.items.length)
    // A group whose reader took every word answers the question typed, so it keeps its place: "night
    // games" and "game times" went under a finish's records (Dec 6, 2026 probe).
    if (finishing) found = byFinish(found, completions, new Set((more?.value ?? []).filter(g => !g.whole).map(g => g.label)))
    // RELATED QUESTIONS (Dec 2, 2026): under a stat answer, the same question at the other grains, a
    // season, one game and a team's, read by the readers that answer at once and offered only when
    // they answer, below the answer that leads. "Most home runs" offers the single-game record and
    // the team ranking; "most strikeouts in a game", the season leaders. Never while a phrase is
    // being finished, when the lead is a guess.
    const lead = found[0]?.items[0]
    if (lead && !finishing && RELATED_FROM.has(lead.kind)) {
      const listed = new Set(found.flatMap(g => g.items.map(i => i.href ?? i.key)))
      const base = text.trim().replace(/\s+(?:in\s+(?:a|one)\s+(?:game|season)|by\s+(?:a\s+)?team)$/i, '')
      const related: Item[] = []
      for (const t of [base, `${base} in a game`, `${base} by team`]) {
        if (related.length >= 3 || foldTyped(t) === foldTyped(text)) continue
        const rows: Item[] = RELATED_READERS.flatMap(rd => rd.read(section, t, { seasonCount }).slice(0, 1))
          .map(r => ({ ...readerItem(r), key: `related-${r.key}` }))
        const r = rows.find(i => !listed.has(i.href ?? i.key))
        if (r) { related.push({ ...r, related: true }); listed.add(r.href ?? r.key) }
      }
      if (related.length) found = [found[0], { label: 'Related', items: related }, ...found.slice(1)]
    }
    // A miss ends on the examples, not a blank box: what the box does understand, one pick from
    // trying it. Not while the section is still looking, or they flash in ahead of its rows.
    if (found.length || searching) return found
    // ONE LETTER IS NOT A MISS. "k" said No match and took the reader's recents and the most searched
    // players away on the first key (Dec 5, 2026 audit), so it keeps the empty box. Names are searched
    // from two letters (App.tsx): searching one cost 20 to 30ms of work a key averaged over a typed
    // question on the desktop, against a 50ms budget (search speed sweep, Dec 5, 2026).
    if (q.length === 1) return idleGroups()
    // AND ON THE CLOSEST READING FIRST (Dec 2026). The misses readers left were mostly a question the
    // box reads with one word too many: "least qualified strikeouts", "triples in playoffs". So the
    // text is read again with each word left out, by the readers that answer at once, and the rows
    // say which word they ignored, as the Find board's own box does.
    const words = text.trim().split(/\s+/)
    const closest: Item[] = []
    if (words.length >= 2 && words.length <= 6) {
      const seen = new Set<string>()
      for (let i = 0; i < words.length && closest.length < 3; i++) {
        const t = words.filter((_, j) => j !== i).join(' ')
        const ignored = `Ignored: ${words[i]}`
        // Every reader a miss could be one word from, a Find reading only its first, then the glossary.
        const near: Item[] = [
          ...QUESTION_READERS.filter(rd => rd.closest)
            .flatMap(rd => rd.read(section, t, { seasonCount }).slice(0, rd.kind === 'finder' ? 1 : undefined))
            .map(r => { const item = readerItem(r); return { ...item, subtitle: `${ignored} · ${item.subtitle}` } }),
          ...definitionSuggestions(section, t).rows.map((r): Item => ({ key: r.key, kind: 'definition', title: r.title, subtitle: `${ignored} · ${r.subtitle}`, href: r.href, scrollTo: r.scrollTo, icon: <MenuBook sx={{ fontSize: ICON_SIZE.md }} />, onOpen: () => requestSectionScroll(r.scrollTo) })),
        ]
        for (const r of near) {
          if (closest.length >= 3 || seen.has(r.key)) continue
          seen.add(r.key)
          closest.push({ ...r, key: `closest-${r.key}`, closest: words[i] })
        }
      }
    }
    return [
      ...(closest.length ? [{ label: 'Closest', items: closest }] : []),
      // The same few as the empty box, not all twenty: in two columns they filled the list to its
      // foot, and the reader who missed wants one way back in, not the manual ("?" is a row away).
      { label: 'Suggestions', grid: true, items: leadSuggestions },
    ]
  }, [text, results, idle, context, liveNow, section, searching, compare, peers, gameRows, liveRows, slate, slateAsk, recentQs, rowPicks, leaderRows, peek, statKey, lineAsk, comparePair?.stat, listRows, listAnswers, answerByKey, seriesByKey, seriesKeys, resolvePlayerSeries, answerKeys, resolveLeader, resolvePlayerStat, elsewhere, ownPlayers, actions, firsts, firstsIn, firstAsk, firstFinish, paRecords, paAsk, playerQs, more, finishing, pastStat, completions, readRows, typedOrFinished, seasonCount, exampleCards])

  // HAS IT EVER HAPPENED, answered in the row: every row that opens Find says how often and when last
  // ("Find · 7 times · last Sep 2 · ..."), so "has anyone ever" needs no tap, and "Never" is an
  // answer the link alone could not give. Read off each row's link by the section, so the count is the
  // board's own. Not a plate-appearance record's own rows, which already name the play. The first few
  // only, the rows a reader is choosing between; the answer goes after the kind of row, where a long
  // subtitle's cut cannot reach it, and Recent keeps the row without it, since it goes stale. Kept by
  // link (useKeyedAnswers), so a row the named-player rows push down keeps the count it already had.
  const findHrefs = useMemo(() => [...new Set(rawGroups.flatMap(g => g.items)
    .filter(findAnswerable).map(i => i.href!))].slice(0, ANSWERED_FIND_ROWS), [rawGroups])
  const byHref = useKeyedAnswers(findHrefs, resolveFindAnswer ?? null, settle, resolveFindAnswer)
  // A NEVER THAT LANDS LATE STAYS WHERE IT IS. A slow count ("Ibarra vs Whitmore", a matchup read off
  // the play log) came back Never 800ms after the last key and moved the row under the Compare row
  // the reader was already looking at (Nov 30, 2026 measurement). Demoted only when the answer lands
  // within NEVER_MOVE_MS of the row first showing; after that the row keeps its place and reads Never
  // in the quieter ink. Kept by link for the open, as the answers are.
  // DECIDED ONCE, WHEN THE ANSWER LANDS. The age was read again on every later render, so a row moved
  // down at 100ms counted as "seen" at 400ms and jumped back to the top (Dec 27, 2026).
  const pendingSince = useRef(new Map<string, number>())
  const stayPut = useRef(new Set<string>())
  useLayoutEffect(() => { if (open) { pendingSince.current.clear(); stayPut.current.clear() } }, [open])
  const groups = useMemo<Group[]>(() => {
    const asked = new Set(findHrefs)
    const now = performance.now()
    for (const href of findHrefs) {
      if (!(href in byHref)) { if (!pendingSince.current.has(href)) pendingSince.current.set(href, now); continue }
      const since = pendingSince.current.get(href)
      if (since == null) continue
      pendingSince.current.delete(href)
      if (byHref[href]?.text === 'Never' && now - since > NEVER_MOVE_MS) stayPut.current.add(href)
    }
    const demoted = (i: Item) => i.answer === 'Never' && !stayPut.current.has(i.questionHref ?? i.href ?? '')
    // A PLAYER'S RECORD KEEPS THE ORDER ASKED: "most hr in a game by Jaida Lee" is Never, and the home
    // runs allowed under it are another question, not a better answer to this one.
    const sinks = (i: Item) => demoted(i) && !(i.reading?.kind === 'find' && i.reading.p.record && i.reading.p.names)
    const decorated = rawGroups.map(g => ({
      ...g,
      items: g.items.map(i => {
        if (!findAnswerable(i) || !resolveFindAnswer) return i
        const href = i.href!
        const a = byHref[href]
        const out = { ...i, answer: a?.text, pending: asked.has(href) && !(href in byHref) }
        // ONE NIGHT OR ONE PLAY IS THE ANSWER ITSELF ("Once · Aug 22", a record held alone), so the
        // row opens it, at the box score on the line's team or the play-by-play at the play, rather
        // than a board that lists one row. Recent keeps the question.
        const target = a?.target
        if (!target) return out
        return {
          ...out, href: target.href, questionHref: href,
          subtitle: i.subtitle?.replace(/^Find\b/, target.play ? 'Play-by-play' : 'Box score'),
          onOpen: () => { i.onOpen(); target.open() },
        }
      })
        // A question that never happened is still an answer, but not the one to lead with: "Ayami
        // Sato vs Hunters · Never · Batting lines" sat above the pitching lines that had happened.
        .sort((a, b) => Number(sinks(a)) - Number(sinks(b))),
    }))
    // A whole group that never happened goes after the groups that did, ahead of the names and pages:
    // "Whitmore vs Ibarra" led with a batter-vs-pitcher row reading Never, over the comparison.
    const never = (g: Group) => g.items.length > 0 && g.items.every(demoted)
    const firstPlain = decorated.findIndex(g => g.items.some(i => i.kind === 'result' || i.kind === 'page' || i.kind === 'other_section' || i.kind === 'action'))
    const cut = firstPlain < 0 ? decorated.length : firstPlain
    const questions = decorated.slice(0, cut)
    return [...questions.filter(g => !never(g)), ...questions.filter(never), ...decorated.slice(cut)]
  }, [rawGroups, byHref, findHrefs, resolveFindAnswer])

  // Rows that answer the text, as against the examples a miss falls back to.
  // "?" asks for the examples, so they are its answer.
  const typedText = text.trim()
  // A miss's closest readings are not answers: they wait out the miss like the examples (so a slower
  // reader's row is not jumped by them), and the close still reports the text as missed.
  const answered = typedText === '?' || groups.some(g => g.items.some(i => i.kind !== 'example' && !i.closest))

  // A MISS SHOWS THE EXAMPLES ONLY ONCE THE TEXT HAS SETTLED. Until then the rows from before the
  // miss stay up, so typing through a word no row reads yet ("most w" on the way to "most walks")
  // does not swap the list for the fifteen examples and back. They are what was on screen a key ago,
  // not answers to this text, so Enter, Tab and the close report all go by `answered` above.
  const [settledText, setSettledText] = useState(text)
  useEffect(() => {
    const t = setTimeout(() => setSettledText(text), MISS_SETTLE_MS)
    return () => clearTimeout(t)
  }, [text])
  const lastAnswered = useRef<{ text: string; groups: Group[] }>({ text: '', groups: [] })
  const holding = !!typedText && !answered && settledText !== text && lastAnswered.current.groups.length > 0
  // THE WORDS SO FAR KEEP THEIR ANSWER. Once settled, a miss whose text goes on from text that was
  // answered ("whitmore facing schrod" after "whitmore", "lee home runs off sch" after "lee home
  // runs") keeps that answer up rather than going blank: the scorecard's first run (Dec 1, 2026)
  // found 10.4% of the prefixes readers pass through showed No match, and 92% of those had an answer
  // a few keys before. It is the best reading of what is typed, so Enter opens it as it opens a
  // closest reading; it is still no answer to this text, so the close reports a miss and Tab finishes
  // nothing. A closest reading of the whole text wins over it.
  // Only into new words, and from three letters: "standingsqq" is no question about the standings,
  // and the answer to "z" says nothing about "zzyzx".
  // FROM THE LONGEST TEXT THE NEW WORDS GO ON FROM, not only the last answered: "hr of" answered (a
  // finish of "of"), so "hr off w" did not go on from it and went blank, though "hr" had answered a
  // word before (scorecard, Dec 1, 2026). The answers of this open are kept by text for that.
  const answeredTexts = useRef(new Map<string, Group[]>())
  const carried = useMemo(() => {
    if (!typedText || answered || holding || groups.some(g => g.items.some(i => i.closest))) return null
    // The space after an answered text counts as the start of a new word: "100 at " went blank after
    // "100 at" answered (scorecard, Dec 1, 2026), since a finish reads nothing past whole words.
    const typed = foldTyped(text).replace(/^ /, '')
    let best: string | null = null
    for (const k of answeredTexts.current.keys()) {
      if (k.length >= 3 && typed.startsWith(`${k} `) && (!best || k.length > best.length)) best = k
    }
    return best ? answeredTexts.current.get(best)! : null
  }, [text, typedText, answered, holding, groups])
  const carrying = !!carried
  const shown = holding ? lastAnswered.current.groups : carried ?? groups
  useEffect(() => {
    if (!answered || !typedText) return
    lastAnswered.current = { text: typedText, groups }
    const kept = answeredTexts.current
    kept.delete(foldTyped(typedText))
    kept.set(foldTyped(typedText), groups)
    // A long question's worth of prefixes; the oldest go first.
    if (kept.size > 60) kept.delete(kept.keys().next().value!)
  }, [answered, typedText, groups])
  useEffect(() => { if (!open) { lastAnswered.current = { text: '', groups: [] }; answeredTexts.current.clear() } }, [open])

  const flat = useMemo(() => shown.flatMap(g => g.items), [shown])
  const current = Math.min(active, Math.max(0, flat.length - 1))

  // THE LIT ROW STAYS PUT when a row arrives above it. The answers land a beat after the last key,
  // some of them above the row already lit ("Whitmore vs Ibarra": the comparison, then the
  // batter-vs-pitcher row over it 6ms later), and a highlight kept by position moved onto the newcomer,
  // so Enter opened a row the reader had not seen lit. Kept by key once the reader has chosen it (the
  // arrows, the mouse) or it has been on screen long enough to be seen; a list still settling in its
  // first moments may still hand the highlight to a better row above. Nor does a highlight the reader
  // never chose follow a row down when its answer came back Never: the row that leads now is the one
  // the box means, and the demoted row is no longer what Enter should open.
  const lit = useRef<{ key: string; at: number; chosen: boolean } | null>(null)
  // Each open starts at the top row. Kept from the last open, the lit key walked the highlight down
  // to wherever that row now sits: under the page group (Nov 30, 2026), that was Recent's first row,
  // so Enter on a team's page opened a glossary question. Before the effect below, so it sees none.
  useLayoutEffect(() => { if (open) lit.current = null }, [open])
  const litKey = flat[current]?.key
  useLayoutEffect(() => {
    const was = lit.current
    if (was && litKey !== was.key) {
      const i = flat.findIndex(item => item.key === was.key)
      const demoted = i >= 0 && flat[i].answer === 'Never'
      if (i >= 0 && (was.chosen || (!demoted && performance.now() - was.at >= LIT_HOLD_MS))) { setActive(i); return }
    }
    if (litKey && (!was || was.key !== litKey)) lit.current = { key: litKey, at: performance.now(), chosen: false }
  }, [flat, litKey])
  const choose = (i: number) => {
    setActive(i)
    const key = flat[i]?.key
    lit.current = key ? { key, at: performance.now(), chosen: true } : null
  }

  // The typed text goes with a close ONLY when the box offered nothing for it, the rule
  // `wpbl_searched` keeps (docs/ADMIN_ANALYTICS.md): then the text is the finding, a player or a
  // spelling the search cannot reach. Anything that got an answer is described by its pick instead.
  closeState.current = typedText && !answered
    ? { typed: typedText.length, shown: 0, q: typedText.slice(0, 40) }
    : { typed: typedText.length, shown: flat.length }

  // THE PREVIEW CARD, on a desktop wide enough for it beside the list. Always there at that width, so
  // the box keeps one size as the reader types: a row with no card shows what it says of itself.
  // Read for the lit row and the first few rows that have a card, so arrowing down them is instant.
  // A player or team row's card is asked by its row key; a ranking row's by its board link, which
  // names the whole ranking (season and slice included), with BOARD_PREVIEW in front.
  const wide = useMediaQuery('(min-width: 1024px) and (hover: hover) and (pointer: fine)', { noSsr: true })
  // BY SECTION, NOT BY WHICH READERS HAVE ARRIVED. WPBL's search is a lazy chunk that hands its
  // card readers over once it loads, so a box opened before then drew 600px wide and jumped to 920px
  // on the first answer (Dec 4, 2026 audit). Until they arrive the card shows what the row says of itself.
  const previewing = wide && PREVIEW_SECTIONS.has(section)
  const litItem = flat[current] ?? null
  // A closest reading's ranking card: the ask rides on the row (`leaderAsk`).
  const closestAsksRef = useRef(new Map<string, LeaderAsk>())
  closestAsksRef.current = new Map(flat.flatMap(i => (i.leaderAsk ? [[i.key, i.leaderAsk] as const] : [])))
  const previewKeyOf = useCallback((i: Item | null): string | null => {
    if (!i) return null
    if (i.previewOf) return i.previewOf
    if (i.rowKey) return resolvePreview ? i.rowKey : null
    if (i.play) return resolvePlayPreview ? `${PLAY_PREVIEW}${i.play.gameId}${KEY_SEP}${i.play.sequence}` : null
    if (resolveBoardPreview && (leaderAsks.has(i.key) || i.leaderAsk)) return `${BOARD_PREVIEW}${i.key}`
    // A Find row by its question's link: one that opens the night or play it found keeps the
    // question in `questionHref`.
    const find = i.questionHref ?? (findAnswerable(i) ? i.href : undefined)
    if (find) return resolveFindPreview ? `${FIND_PREVIEW}${find}` : null
    // A team ranking or a position ranking: the board its link opens, with the row's title for
    // the team a question named.
    if ((i.kind === 'team_rank' || i.key.startsWith('pos-rank-')) && i.href && resolveLinkPreview) return `${LINK_PREVIEW}${i.href}${KEY_SEP}${i.title}`
    return null
  }, [resolvePreview, resolveBoardPreview, resolveFindPreview, resolvePlayPreview, resolveLinkPreview, leaderAsks])
  // ON A PHONE, THE TOP ROW'S CARD, inside the row (SearchPreviewStrip). The top row and not the lit
  // one: a tap lights the row it lands on a moment before it opens, and a card jumping there would
  // move the row under the finger. Only once something is typed: the empty box is Recent, a list to
  // pick from, not a search with a best answer.
  const topKey = !wide && typedText && (answered || holding || carrying) && flat[0]?.kind !== 'example' ? previewKeyOf(flat[0] ?? null) : null
  const previewKeys = useMemo(() => (previewing
    // An example's card only once it is lit: read ahead, every open of the empty box would read
    // the boards behind its first few examples for a reader who came for a name.
    ? [...new Set([litItem, ...flat.slice(0, PREVIEW_AHEAD * 2).filter(i => i.kind !== 'example')].map(previewKeyOf).filter((k): k is string => !!k))].slice(0, PREVIEW_AHEAD + 1)
    : topKey ? [topKey] : []), [previewing, flat, litItem, previewKeyOf, topKey])
  const askPreview = useMemo(() => (resolvePreview || resolveBoardPreview || resolveFindPreview || resolvePlayPreview || resolveLinkPreview ? (k: string) => {
    if (k.startsWith(LINK_PREVIEW)) {
      const [href, title] = k.slice(LINK_PREVIEW.length).split(KEY_SEP)
      return resolveLinkPreview ? resolveLinkPreview(href, title) : Promise.resolve(null)
    }
    if (k.startsWith(PLAY_PREVIEW)) {
      const [gameId, sequence] = k.slice(PLAY_PREVIEW.length).split(KEY_SEP)
      return resolvePlayPreview ? resolvePlayPreview(gameId, Number(sequence)) : Promise.resolve(null)
    }
    if (k.startsWith(FIND_PREVIEW)) return resolveFindPreview ? resolveFindPreview(k.slice(FIND_PREVIEW.length)) : Promise.resolve(null)
    if (!k.startsWith(BOARD_PREVIEW)) return resolvePreview ? resolvePreview(k) : Promise.resolve(null)
    const key = k.slice(BOARD_PREVIEW.length)
    const ask = leaderAsksRef.current.get(key) ?? closestAsksRef.current.get(key)
    return ask && resolveBoardPreview ? resolveBoardPreview(ask) : Promise.resolve(null)
  } : null), [resolvePreview, resolveBoardPreview, resolveFindPreview, resolvePlayPreview, resolveLinkPreview])
  const previews = useKeyedAnswers(previewKeys, askPreview, previewing ? PREVIEW_DELAY_MS : PHONE_PREVIEW_DELAY_MS, askPreview)
  const litPreviewKey = previewKeyOf(litItem)
  // THE LIT ROW'S SHEET, WARMED BEFORE ENTER, on every width: its reads and its code, so the pick
  // opens it finished. A game row has no preview card to start them, and a player's card waited on
  // its board and the league's lines, which no preview reads: on a phone at 2x a picked player was
  // ready about 1s after Enter, under 0.4s warmed (Dec 10, 2026). The lit row only, after a pause
  // longer than any gap between keys (`WARM_DELAY_MS`): each warm starts real reads, and a row a name
  // lights on its way to the one wanted, or the arrows pass over, should not cost them.
  const litHref = litItem?.kind !== 'example' ? litItem?.href ?? litItem?.tabHref ?? null : null
  useEffect(() => {
    if (!open || !litHref || !warmPick) return
    const t = window.setTimeout(() => warmPick(litHref), WARM_DELAY_MS)
    return () => window.clearTimeout(t)
  }, [open, litHref, warmPick])

  // Keep the lit row in view as the arrows move it. Optional, since jsdom has no scrollIntoView.
  useEffect(() => {
    listRef.current?.querySelector(`#cmdk-opt-${current}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [current])

  /** The one place a pick is counted, by click or by Enter alike. `rank` is the row's place in the
   *  whole list, counting from 0, which is how far the reader had to look. */
  const pick = (item: Item, open: () => void = item.onOpen) => {
    const typed = text.trim().length
    track(EVENTS.COMMAND_PALETTE_PICKED, {
      section, kind: item.kind, rank: flat.indexOf(item), typed,
      // Whether the palette's own top row was the one taken, which is what the ordering is for.
      top: flat[0] === item,
      // The row's own label (a player's name, "Most strikeouts"), so /admin's Search tab can say
      // what was searched for. It is the site's text, never the reader's: what they typed stays
      // unrecorded on any search that got an answer (docs/ADMIN_ANALYTICS.md section 3).
      title: item.title.slice(0, 60),
      // Found only by the forgiving pass: a search the typo would otherwise have lost. Absent, not
      // false, on every other pick, so the event stays as it was for those.
      ...(item.forgiving ? { forgiving: true } : {}),
      // Answered a question finished from what was typed (completeQuestion), so /admin can say how
      // often a reader takes a row before typing the whole phrase. Absent otherwise, like `forgiving`.
      ...(item.completes ? { completed: true } : {}),
      // Taken from a miss's closest readings: the word it ignored is the reader's, so only the fact.
      ...(item.closest ? { closest: true } : {}),
      ...(item.related ? { related: true } : {}),
      // Asked by changing the chips under the field, and how many times, before this pick.
      ...(chipEdits.current ? { chips: chipEdits.current } : {}),
    })
    if (item.kind === 'example') { item.onOpen(); return }
    // Into Recent: a question by its link, a player or team by when it was opened.
    const asked = item.question ?? (QUESTION_KINDS.has(item.kind) && item.href
      ? { kind: item.kind as RecentQuestion['kind'], title: item.title, subtitle: item.subtitle?.replace(/^(Box score|Play-by-play)\b/, 'Find'), href: item.questionHref ?? item.href, scrollTo: item.scrollTo }
      : null)
    if (asked) recordRecentQuestion(section, asked)
    else if (item.rowKey) recordRowPick(section, item.rowKey)
    pickedRef.current = true
    onClose()
    open()
  }

  const activate = (item: Item, row: Element | null = null) => {
    // A PICK THAT MOVES goes the same way, the box closing first, with the page built in a transition
    // typed as a pick and, for a team, a copy of the row left behind to morph into its header.
    const motion = pickMotion(item, section)
    if (motion) {
      pick(item, () => {
        if (motion.to) item.onOpen()
        const to = motion.to
        pickTransition(to ? () => navigate(to) : item.onOpen, motion.hero ? { row, id: motion.hero } : null, { handoff: motion.handoff, panel: motion.panel })
      })
      return
    }
    pick(item)
    // THE BOX CLOSES FIRST, THE PAGE RENDERS BEHIND IT. Navigated in the pick's own task, a game sheet
    // was built before the close could paint, which held the box on screen frozen for about 370ms on
    // a phone at 4x (Nov 30, 2026). As a transition, the close paints at once and the page is built in
    // slices behind it; a page still loading keeps the one beneath on screen rather than a fallback.
    if (item.href && item.kind !== 'example') { const to = item.href; startTransition(() => navigate(to)) }
  }

  // ENTER ON A HELD ROW WAITS FOR ITS OWN ANSWER. A row held from an earlier spelling ("whitmore vs
  // iba" still showing the answer to "whitmore vs ib") is the older question; Enter a beat after the
  // last key would open it. So the press is kept and spent on the lit row once nothing lit is held,
  // which is whatever the settled list leads with. Given up after ENTER_WAIT_MS, or on the next key.
  const enterWhenFresh = useRef<number | null>(null)
  const activateRef = useRef(activate)
  activateRef.current = activate
  useEffect(() => {
    const at = enterWhenFresh.current
    if (at == null) return
    const item = flat[current]
    if (performance.now() - at > ENTER_WAIT_MS) { enterWhenFresh.current = null; return }
    if (!item || item.stale || !answered || behind) return
    enterWhenFresh.current = null
    activateRef.current(item, listRef.current?.querySelector(`#cmdk-opt-${current}`) ?? null)
  }, [flat, current, answered, behind])

  // Said once to a screen reader through the status line, and to everyone as the button's title.
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(t)
  }, [copied])
  const copyLink = (item: Item) => {
    // A player or team row's page is its new-tab address (`tabHref`): a pick there runs the section's own open.
    const href = item.shareHref ?? item.href ?? item.tabHref
    if (!href || !navigator.clipboard) return
    void navigator.clipboard.writeText(new URL(href, location.origin).href).then(() => {
      setCopied(true)
      track(EVENTS.COMMAND_PALETTE_LINK_COPIED, { section, kind: item.kind, ...(item.shareHref ? { answer_page: true } : {}) })
    }).catch(() => {})
  }

  const removeRow = (item: Item) => {
    track(EVENTS.COMMAND_PALETTE_RECENT_REMOVED, { section })
    item.onRemove?.()
    inputRef.current?.focus()
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); choose((current + 1) % Math.max(1, flat.length)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); choose((current - 1 + flat.length) % Math.max(1, flat.length)) }
    // Shift+Delete forgets the lit recent, as a browser's address bar does with a suggestion.
    else if (e.key === 'Delete' && e.shiftKey && flat[current]?.onRemove) { e.preventDefault(); removeRow(flat[current]) }
    // Ctrl+C with nothing selected in the field copies the lit row's link; with letters selected it
    // copies them, as a field does.
    else if ((e.ctrlKey || e.metaKey) && e.key === 'c' && (flat[current]?.href || flat[current]?.tabHref) && flat[current].kind !== 'example'
      && e.currentTarget instanceof HTMLInputElement && e.currentTarget.selectionStart === e.currentTarget.selectionEnd) {
      e.preventDefault()
      copyLink(flat[current])
    }
    // Enter on a miss does nothing: the lit row is an example, and swapping the reader's text for it
    // would lose what they typed.
    else if (e.key === 'Enter' && flat[current] && (answered || !typedText || carrying || (!holding && !!flat[current].closest))) {
      e.preventDefault()
      if (flat[current].stale || behind) enterWhenFresh.current = performance.now()
      else activate(flat[current], listRef.current?.querySelector(`#cmdk-opt-${current}`) ?? null)
    }
    // TAB COMPLETES: the lit row's name goes into the box, so "whit" Tab is "Kelsie Whitmore" and the
    // reader can go on to type " avg" or " game log" after it. Only while something is typed, and
    // never Shift+Tab, so the key still leaves the box when there is nothing to complete.
    // A STAT QUESTION ASKED IN FULL TABS TO ITS CHIPS: its row's title is the board's statement of it
    // ("2+ home runs"), which written into the box would only say the question again worse,
    // and the chips are the way to change it without the mouse.
    else if (e.key === 'Tab' && !e.shiftKey && chipReading && flat[current]?.reading && !flat[current].completes) {
      const chip = document.querySelector<HTMLElement>('button.cmdk-chip')
      if (chip) { e.preventDefault(); chip.focus() }
    }
    else if (e.key === 'Tab' && !e.shiftKey && !behind && text.trim() && answered && flat[current] && flat[current].title.toLowerCase() !== text.trim().toLowerCase()) {
      e.preventDefault()
      // A row a finished question answers writes the question, "inher" Tab is "inherited runners";
      // the row's own title would be its heading ("Most inherited runners"), a different question.
      change(`${flat[current].completes ?? flat[current].title} `)
    }
  }

  // THE FINISH, SHOWN IN THE BOX. "inh" reads "inh" + "erited runners" in gray, the phrase Tab writes,
  // so a reader learns how a question is put without opening a row. Only a row a finished question
  // answers, and only when that phrase goes on from the letters as typed: a name's row ("whit" Tab is
  // "Kelsie Whitmore") rewrites the text rather than extending it, and gray text that disagreed with
  // what Tab does would teach the wrong thing. Not while the rows are held from an earlier key.
  const tabTo = answered && !holding && !behind ? flat[current]?.completes : undefined
  const ghost = tabTo && tabTo.length > typing.length && tabTo.toLowerCase().startsWith(typing.toLowerCase())
    ? tabTo.slice(typing.length) : ''
  // The overlay sits where the input draws its text, which is only true until that text scrolls
  // sideways in a narrow box; past that the gray would land on top of the letters.
  const [overflows, setOverflows] = useState(false)
  useLayoutEffect(() => {
    const el = inputRef.current
    setOverflows(!!el && el.scrollWidth > el.clientWidth)
  }, [typing])

  // One letter is never a miss: it keeps the empty box (rawGroups), with its examples and no "No match".
  const empty = typedText.length > 1 && !answered && !searching && !holding && !carrying && !flat.some(i => i.closest)
  // BUSY UNTIL THE LIST IS THE ANSWER TO THIS TEXT: a lookup out, a row held from an earlier
  // spelling, or a miss not yet settled (an answered list is final at once). A screen reader waits
  // on it, and the search scorecard (scripts/search-score.mjs) reads the rows only once it clears;
  // without it the scorecard graded whatever a key ago left on screen.
  const busy = !!typedText && (searching || holding || (!answered && settledText !== text) || flat.some(i => i.pending || i.stale)
    || [...heldWaiting.values()].some(Boolean))

  // A SETTLED QUERY AND WHETHER THE BOX ANSWERED IT, told to the section, which counts it
  // (`wpbl_searched`). Only the box knows: the section used to judge a miss from its own five readings,
  // so a records, TrackMan, pitch-rate or page answer was logged as a miss ("exit velocity" on
  // Dec 19, 2026, six days after it began answering). Once per text per open.
  const settledTexts = useRef<Set<string>>(new Set())
  useEffect(() => { if (!open) settledTexts.current.clear() }, [open])
  useEffect(() => {
    if (!open || !noteSettled || busy || typedText.length < 2 || typedText === '?' || settledTexts.current.has(typedText)) return
    const t = window.setTimeout(() => { settledTexts.current.add(typedText); noteSettled(typedText, answered) }, NOTE_SETTLED_MS)
    return () => window.clearTimeout(t)
  }, [open, noteSettled, busy, typedText, answered])

  // THE QUESTION AS CHIPS (src/searchChips.ts): the lit row's reading, once the list is the answer to
  // this text, and held through the keys after it, so the bar does not blink out and back on every
  // letter. Kept by its words, since the rows are rebuilt each render.
  // Only a row that answers the words as typed: one answering a finish of them ("s" lights "Most
  // strikeouts") would put chips on a question nobody has asked yet, and blink them in and out under
  // the letters of a name.
  const litReading = (!litItem?.completes && litItem?.reading) || null
  const litReadingKey = litReading ? JSON.stringify(litReading) : ''
  const [chipReading, setChipReading] = useState<{ key: string; reading: ChipReading } | null>(null)
  // AFTER A PAUSE, not between keys: "most hr" on the way to "most hr in a game" is a ranking for one
  // settled list, and the bar arriving and leaving there moved the list under the next letter (a
  // 264ms paint in CI's WebKit, Dec 2, 2026). Gone at once when the box is emptied.
  useEffect(() => {
    if (!typedText) { setChipReading(null); return }
    if (busy) return
    const t = setTimeout(() => setChipReading(was => (was?.key === litReadingKey ? was : litReading ? { key: litReadingKey, reading: litReading } : null)), CHIPS_AFTER_MS)
    return () => clearTimeout(t)
    // litReading is litReadingKey's object; the key says when it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, typedText, litReadingKey])
  // MLB's are the calendar's ten latest, which its Find and tables both read; WPBL's come with its data.
  const chipSeasons = useMemo(() => (section === 'mlb' ? Array.from({ length: 10 }, (_, i) => CURRENT_SEASON - i) : seasons ?? []), [seasons, section])
  // The row the box would lead with for a chip's new words: the section's player questions too, which
  // only it can read.
  const chipTop = useCallback(async (t: string) => {
    const named = resolvePlayerQuestion && t.trim().split(/\s+/).length >= 2 ? await resolvePlayerQuestion(t) : []
    return boxTopHref(section, t, named, seasonCount ?? undefined)
  }, [section, resolvePlayerQuestion, seasonCount])
  const onChipPick = (p: ChipPick) => {
    chipEdits.current += 1
    change(p.text)
    // Back to the field, at the end of the new words, so typing goes on from them. After the menu
    // is gone: while it is still there its focus trap takes focus straight back, and then it unmounts.
    setTimeout(() => {
      const el = inputRef.current
      el?.focus()
      el?.setSelectionRange(p.text.length, p.text.length)
    })
  }
  const listState = !typedText ? 'idle' : answered ? 'answered' : carrying ? 'carried' : flat.some(i => i.closest) ? 'closest' : 'miss'
  // WHAT A SCREEN READER HEARS AFTER A KEY (Dec 2, 2026). The lit row is read through the
  // combobox's active descendant, but nothing said how many rows there were or that there were none:
  // a blind reader typed into silence. Said once the list is final (`busy` clear) and has held for a
  // moment, so typing a word is one announcement and not one per letter.
  const rows = flat.filter(i => !i.closest).length
  const words = !typedText ? ''
    : listState === 'answered' ? (rows === 1 ? '1 result' : `${rows} results`)
    : listState === 'carried' ? `${rows === 1 ? '1 result' : `${rows} results`} for the earlier words`
    : listState === 'closest' ? 'No results. Closest reading listed'
    : 'No results'
  const [said, setSaid] = useState('')
  useEffect(() => {
    if (busy) return
    const t = setTimeout(() => setSaid(words), 450)
    return () => clearTimeout(t)
  }, [busy, words])
  let index = -1
  // The same element from render to render, so React leaves it be.
  const closeButton = useMemo(() => (
    // A phone has no Escape key, and the backdrop is a thin strip under a keyboard. A thumb's size
    // on a phone: MUI's small button is 28px there.
    <IconButton size="small" aria-label="Close search" onClick={onClose} sx={{ color: 'text.secondary', flexShrink: 0, p: { xs: 1.25, sm: 0.625 } }}>
      <Close sx={{ fontSize: ICON_SIZE.md }} />
    </IconButton>
  ), [onClose])

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth={false}
      aria-label="Search the site"
      // The frame's look is PaletteStyles below, written once rather than on each of the box's
      // renders (every key renders it about four times).
      className="cmdk-root"
      // Quicker than MUI's 225/195: the box answers a tap, and a long fade reads as lag.
      transitionDuration={{ enter: instant ? 0 : 180, exit: 120 }}
      slotProps={(instant ? PALETTE_SLOTS_INSTANT : PALETTE_SLOTS)[previewing ? 'wide' : 'narrow']}
    >
      <PaletteStyles />
      <div className="cmdk-head">
        {SEARCH_ICON}
        <div className="cmdk-field">
        {ghost && !overflows && (
          // The typed letters again, invisible, so the gray starts exactly where they end in any font.
          // Hidden from assistive tech: the combobox already names the lit row, which says the same.
          <div aria-hidden data-testid="cmdk-ghost" className="cmdk-ghost">
            <span className="cmdk-ghost-typed">{typing}</span>
            <span className="cmdk-ghost-rest">{ghost}</span>
          </div>
        )}
        <input
          className="cmdk-input"
          ref={inputRef}
          autoFocus
          value={typing}
          onChange={e => change(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Players, teams, games, stats"
          role="combobox"
          aria-label="Search players, teams, pages or a stat question"
          aria-expanded
          aria-controls="cmdk-list"
          aria-activedescendant={flat.length ? `cmdk-opt-${current}` : undefined}
          aria-autocomplete="list"
          enterKeyHint="go"
        />
        </div>
        {closeButton}
        {busy && <span key={typing} className="cmdk-busy" aria-hidden data-testid="cmdk-busy" />}
      </div>
      {chipReading && (
        <div className="cmdk-chips-open">
          <div><QuestionChipsBar section={section} reading={chipReading.reading} seasons={chipSeasons} top={chipTop} onPick={onChipPick} /></div>
        </div>
      )}
      <div className="cmdk-body">
      <div className="cmdk-scroll">
        {empty && (
          <p className="cmdk-empty">
            No match
          </p>
        )}
        <p role="status" aria-live="polite" aria-atomic="true" data-testid="cmdk-said" style={VISUALLY_HIDDEN}>{copied ? 'Link copied' : said}</p>
        <ul ref={listRef} id="cmdk-list" role="listbox" aria-label="Results" aria-busy={busy} data-state={listState} className="cmdk-list">
          {shown.map(g => (
            <React.Fragment key={g.label}>
              <li role="presentation" className="cmdk-group-head">
                <span className="cmdk-group-label">{g.label}</span>
                {g.onClear && (
                  <span className="cmdk-group-label cmdk-clear" {...pressable(() => {
                    track(EVENTS.COMMAND_PALETTE_RECENTS_CLEARED, { section })
                    g.onClear!()
                    inputRef.current?.focus()
                  })}>
                    Clear
                  </span>
                )}
              </li>
              <div role={g.grid ? 'group' : undefined} aria-label={g.grid ? g.label : undefined} className={g.grid ? 'cmdk-grid' : 'cmdk-contents'}>
              {g.items.map(item => {
                index += 1
                const i = index
                const selected = i === current
                const plainLink = item.href && item.kind !== 'example' ? linkTo(item.href, plain => { if (plain) pick(item) }) : null
                // A click on a pick that moves opens the way Enter does; any other keeps the link's own.
                const link = plainLink
                  ? { ...plainLink, onClick: (e: React.MouseEvent) => {
                    if (!isModified(e) && pickMotion(item, section)) { e.preventDefault(); activate(item, e.currentTarget); return }
                    plainLink.onClick(e)
                  } }
                  : item.tabHref ? tabLink(item.tabHref, el => activate(item, el)) : null
                // PLAIN ELEMENTS, STYLED BY THE LIST (ROW_SX). Each row was a ListItemButton holding
                // four sx objects, and since every key changes the bold letters on every row, all of
                // them re-ran MUI's style pipeline on every keystroke: the most time a profile of
                // typing found after the parsers (Nov 30, 2026). The look is the ListItemButton's.
                const Row = link ? 'a' : 'div'
                const card = i === 0 && topKey ? topKey : null
                return (
                  <Row
                    key={item.key}
                    id={`cmdk-opt-${i}`}
                    role="option"
                    aria-selected={selected}
                    data-kind={item.kind}
                    data-title={item.shortTitle ? item.title : undefined}
                    data-closest={item.closest ? '' : undefined}
                    data-related={item.related ? '' : undefined}
                    aria-label={item.shortTitle ? [item.title, item.subtitle].filter(Boolean).join(', ') : undefined}
                    className={`${selected ? 'cmdk-row Mui-selected' : 'cmdk-row'}${card ? ' cmdk-top' : ''}${item.span ? ' cmdk-span' : ''}`}
                    tabIndex={-1}
                    onMouseMove={() => { if (!selected) choose(i) }}
                    {...(link ? { href: link.href, onClick: link.onClick } : { onClick: (e: React.MouseEvent) => activate(item, e.currentTarget) })}
                  >
                    {item.avatar
                      ? <SearchAvatar avatar={item.avatar} size={32} pick />
                      : <div className="cmdk-icon">{item.icon}</div>}
                    <div className="cmdk-text">
                      <p className={item.highlight ? 'cmdk-title cmdk-title-light' : 'cmdk-title'} data-pick-name="">
                        {item.shortTitle ?? (item.highlight ? <Highlighted text={item.title} query={item.highlight} /> : item.title)}
                      </p>
                      {/* THE ANSWER ON A LINE OF ITS OWN, in the accent: it is what the row is for, and in
                          the middle of the gray subtitle it read as one more label. In full ink it still
                          matched the name above it and read as a second title (Nov 10, 2026 audit).
                          "Never" stays in the secondary ink, the quieter answer. Held open while it is
                          being asked. */}
                      {(item.answer || item.pending) && (
                        <p className={`${item.answer === 'Never' || item.quiet ? 'cmdk-answer cmdk-quiet' : 'cmdk-answer'}${item.spark ? ' cmdk-with-line' : ''}`}>
                          {item.answer ? <span className="cmdk-arrive">{item.answer}</span> : ' '}
                          {item.spark && <Sparkline values={item.spark} />}
                        </p>
                      )}
                      {item.subtitle && <p className="cmdk-sub" data-pick-meta="">{item.subtitle}</p>}
                    </div>
                    {/* Out of the tab order and hidden from the reader, like the row's own focus: the
                        list is one combobox, and a button inside an option is a control axe and screen
                        readers reject. The keyboard way is Shift+Delete on the lit row. */}
                    {/* THE LIT ROW'S LINK, to paste anywhere: the question it answers, as the page it opens.
                        Hidden from the reader and out of the tab order for the same reason as the
                        remove button below; the keyboard way is Ctrl+C with nothing selected. */}
                    {selected && link && !item.onRemove && (
                      <span className="cmdk-remove cmdk-copy" aria-hidden title="Copy link (Ctrl+C)"
                        onClick={e => { e.preventDefault(); e.stopPropagation(); copyLink(item) }}>
                        <LinkIcon sx={{ fontSize: ICON_SIZE.sm }} />
                      </span>
                    )}
                    {item.onRemove && (
                      <span className="cmdk-remove" aria-hidden title="Remove"
                        onClick={e => { e.preventDefault(); e.stopPropagation(); removeRow(item) }}>
                        <Close sx={{ fontSize: ICON_SIZE.sm }} />
                      </span>
                    )}
                    {/* After the ×, so on a phone the card wraps to a line of its own and the × keeps its place. */}
                    {card && (
                      <div className="cmdk-card">
                        <SearchPreviewStrip preview={previews[card] ?? null} loading={!(card in previews)} shape={previewShape(card)} />
                      </div>
                    )}
                  </Row>
                )
              })}
              </div>
            </React.Fragment>
          ))}
        </ul>
      </div>
      {previewing && (
        <div className="cmdk-side">
          <SearchPreviewPane
            // On a miss too, once the examples are up: the lit example's own words, as in the empty
            // box, rather than half a box left blank.
            row={answered || carrying || !typedText || empty || litItem?.closest ? litItem : null}
            preview={litPreviewKey ? previews[litPreviewKey] ?? null : null}
            loading={!!litPreviewKey && !(litPreviewKey in previews)}
            shape={litPreviewKey ? previewShape(litPreviewKey) : 'line'}
          />
        </div>
      )}
      </div>
      {PALETTE_FOOTER}
    </Dialog>
  )
}
