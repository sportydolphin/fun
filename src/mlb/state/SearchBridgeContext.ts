import { useSyncExternalStore } from 'react'
import type { RecentSearchItem } from '../storage/recentSearches'
import type { GameQuery, ParsedFinder, RankSide, SlateQuery } from '../../league/finderParse'
import type { PlayerQuestion } from '../../league/playerQuestion'
import type { ListSuggestion } from '../../finderSearch'
import type { FinderSide } from '../../league/finder'
import type { PlayerPart } from '../../lib/playerParts'
import type { FirstQuestion } from '../../league/firsts'
import type { PaRecordQuestion } from '../../league/paRecords'
export type { RecentSearchItem } from '../storage/recentSearches'

export interface PlayerBridgeItem {
  id: number
  fullName: string
  primaryPosition?: { abbreviation?: string; name?: string; code?: string }
  currentTeam?: { id?: number }
  active?: boolean
  mlbDebutDate?: string
  lastPlayedDate?: string
}

export interface TeamBridgeItem {
  id: number
  name: string
  abbreviation: string
  division?: { name?: string }
  league?: { name?: string }
}

/**
 * The page the box was opened on, as a group of next steps at the top of the empty box: on a player,
 * "Compare with…" and the parts of the card; on a team, its next game and its page's parts; on a
 * game, the two teams. Each section builds it from what it already holds, never from a read, so the
 * group is there the moment the box opens and nothing under it moves when it lands.
 */
export interface PaletteContext {
  /** The page's own name, "Kelsie Whitmore", "Boston Hunters". */
  label: string
  rows: PaletteContextRow[]
}

export interface PaletteContextRow {
  key: string
  title: string
  subtitle?: string
  /** Which of the palette's icons; the palette owns them, so no section ships an icon component. */
  icon?: 'compare' | 'part' | 'game' | 'series' | 'club'
  avatar?: SearchResultAvatar
  /** A page to open. */
  href?: string
  /** Text to put in the box instead of leaving it: "Whitmore vs ". */
  fill?: string
  /** A part of the page in view to scroll to (`requestSectionScroll`). */
  scrollTo?: string
}

/** A row the section works out for the palette from typed text: a pair's compare page, a game. */
/** The stat two compared players are asked about, and which way ("who has more"). */
export interface CompareStat { ask: PlayerStatAsk; order: 'more' | 'fewer' | null }

export interface CompareRow {
  title: string; subtitle: string; href: string
  /** Two players on one stat ("Whitmore or Sato more HR"): both figures, from the board. */
  answer?: string
  /** A game under way right now, which the palette puts above everything else. */
  live?: boolean
  /** Not a game but what the day holds instead: "Opening Day", "No games". */
  note?: boolean
}

/** A ranking typed in the box, in the section's own stats-table terms: `sort` is the column key
 *  the row's link sorts on, so the peek ranks exactly what the link opens. */
export interface LeaderAsk {
  side: RankSide; sort: string; dir: 'asc' | 'desc' | null; season: number | null; career: boolean; post?: boolean
  /** One team's players only ("Heights ERA leader"), WPBL's. */
  teamId?: string
}

/** Who leads a ranking, as the stats table would put them first. `others` is how many share the
 *  lead on the number as printed. */
export interface LeaderPeek {
  name: string; others: number; value: string
  /** The year the board was read for, so the row can name it rather than say "this season" (which
   *  between seasons is last year). Null for an all-time board. */
  season?: number | null
}

/** A question answered with one play: a first, or a plate-appearance record. Also the row that
 *  stands for the rest of a shared record, which opens the Find board instead of a play. */
/** A Find question that names players ("Sato vs hunters", "Whitmore off Schroder"), as a row. A
 *  matchup is a batter against a pitcher; the rest are one player's question. */
/** A Find question as the box's chips hold it (src/searchChips.ts): the parser's reading, and for a
 *  named player's question the players and their names (`PlayerQuestion`, read against the roster). */
export type FindReading = Omit<ParsedFinder, 'ignored'> & Partial<Pick<PlayerQuestion, 'kind' | 'playerId' | 'batterId' | 'pitcherId' | 'record' | 'rank'>> & {
  /** Player id to the name the question can be typed with ("Kelsie Whitmore"). */
  names?: Record<string, string>
}

export interface PlayerQuestionRow {
  key: string; title: string; subtitle: string; href: string
  matchup: boolean
  /** The question as the parser read it, with the players' names, for the box's chips. */
  reading?: FindReading
}

/** A Find row's answer ("7 times · last Sep 2"), and the one night or play it names, if it names one,
 *  which the row then opens instead of the board. */
export interface FindAnswer {
  text: string
  target: { href: string; play: boolean; open: () => void } | null
}

export interface PlayAnswer {
  key: string
  /** "First home run", "Longest at-bat". */
  title: string
  /** "Kelsie Whitmore · May 30, 2026", what the row says under its title. */
  detail: string
  /** The game at that play (`#play-N`), for a new tab and for Recent; or the Find board. */
  href: string
  /** Hands the play to the game about to open, since an in-app open drops the fragment. */
  open: () => void
  /** The play it opens, when it opens one, for the clip pinned to it (a row of its own under it). */
  play?: { gameId: string; sequence: number }
}

/** A group of answer rows the section reads from text alone: "Video", "Games", "Streaks". `icon`
 *  names the row's glyph, so the shell draws it without the section importing an icon set. */
export interface AnswerGroup {
  label: string; icon: 'video' | 'game' | 'streak' | 'standings' | 'league' | 'pitches' | 'tracked' | 'lineup' | 'roster' | 'umpires'; rows: PlayAnswer[]
  /** The reader took every word typed, so its rows answer the whole question, not a shorter one,
   *  and a finish of the letters does not go above them (`byFinish`). */
  whole?: boolean
}

/** A stat typed beside a name ("Whitmore avg"): the column it means on each side the section's
 *  table has one for, the side the word leans to, and the span typed with it, if any. */
export interface PlayerStatAsk {
  columns: Partial<Record<RankSide, string>>; lean: FinderSide | null; season: number | 'career' | null; post?: boolean
  /** No stat typed, only a name: the row's season line instead (WPBL's `wpblPlayerLine`). */
  line?: true
  /** A day beside the name ("Whitmore today"): the player's line in that day's game instead. */
  day?: SlateQuery
  /** A stat only the field records ("Bryant errors"): its field (`e`, `fpct`), or `line` for the
   *  fielding line itself ("Bryant fielding"). The boards rank no fielding, so it has no column. */
  fielding?: string
}

// A self-describing toolbar search result. Produced by whichever section owns search
// so the always-loaded toolbar can render it WITHOUT statically importing that section's
// lazy chunk. The avatar is described by primitive data (image URL + colors), never a
// component or ReactNode. The MLB side keeps its own richer player/team dropdown
// (playerResults/teamResults above); the WPBL section drives this generic `resultRows`
// path instead, since its ids, headshots, and logos are its own (not StatsAPI-shaped).
export interface SearchResultAvatar {
  imageUrl?: string          // portrait/logo; falls back to `fallbackText` when absent
  fallbackText?: string      // initials (player) or abbr (team)
  bg?: string                // backing/fill color (team color)
  ring?: string              // optional 2px border color (team secondary)
  fit?: 'cover' | 'contain'  // cover = headshot fills; contain = logo centered
  circle?: boolean           // circle vs rounded square
}
export interface SearchResultRow {
  key: string
  title: string
  subtitle?: string
  avatar: SearchResultAvatar
  onSelect: () => void
  /** The row's own address, for a new tab or a copied link. A plain pick still runs `onSelect`,
   *  which opens it in place with whatever the section keeps beside it (the year typed, Recent). */
  href?: string
  /** Found only by the forgiving pass (lib/fuzzyName.ts): a slip the exact search missed. Carried
   *  onto the pick, so /admin can say how often that pass is the one that answered. */
  forgiving?: boolean
  /** The player is in a game under way: "At bat · Bottom 6, 1-2", "Pitching · Top 3 · 41 pitches". */
  live?: string
  /** The row is the answer to every word typed, not a name found in them: a roster question's list
   *  ("Hunters outfield"). The palette marks any other name row with the narrowing words it skipped. */
  readsAll?: boolean
  /** With `readsAll`: the rows go first in the box, under this heading ("2026 draft"). */
  leadsAs?: string
}

/** The card beside the list on a desktop for the lit player or team row: who it is and the season
 *  in figures, so arrowing through the names answers the quick look without opening a page. */
export interface SearchPreview {
  /** Absent on a ranking's card, which keeps the row's own title and subtitle. */
  title?: string
  /** "#3 · CF · San Francisco Firebells", or a team's record and place. */
  kicker?: string
  avatar?: SearchResultAvatar
  /** The team's color, for the band behind the picture. */
  color?: string
  /** The figures in groups, each headed like a stat table ("2026 hitting"). */
  lines: { label: string; stats: { label: string; value: string }[] }[]
  facts: { label: string; value: string }[]
  /** A ranking's card: the top of its board, as the table ranks it. */
  /** A play's card: the play-by-play line, as the game's log prints it. */
  quote?: string
  /** A play's card: the picture of the clip pinned to the play. */
  image?: { src: string; label: string }
  /** A question's card: rows under three heads, the lead ("#", "Date"), the name and the figure. */
  table?: { lead?: string; name?: string; column: string; rows: { place: string; title: string; subtitle?: string; value: string; avatar?: SearchResultAvatar; mark?: boolean }[] }
}

export interface SearchBridgeState {
  query: string
  /** A year typed beside the name ("Ohtani 2023"), so a player picked from the results opens on
   *  that season, or 'career' for "Ohtani career". Null when neither was typed. Neither is in
   *  `query`, which is names only. */
  querySeason: number | 'career' | null
  /** A part of the card typed beside the name ("Ohtani splits"), for the player row to open at.
   *  Not in `query` either. */
  queryPart: PlayerPart | null
  /** The words as typed, where `query` is the names in them, or a finished phrase's. A question that
   *  is not a name ("Hunters outfield", a roster question) is read from these: while it was typed, the
   *  box finished "outfield" as a stat and sent only "hunters" (Dec 6, 2026). */
  queryTyped: string
  playerResults: PlayerBridgeItem[]
  teamResults: TeamBridgeItem[]
  /** Which of the current results came from the forgiving pass, not the exact one. */
  resultsForgiving: { players: boolean; teams: boolean }
  searching: boolean
  handleSelectPlayer: ((p: PlayerBridgeItem, season?: number | 'career' | null) => void) | null
  handleSelectTeam: ((t: TeamBridgeItem) => void) | null
  isRegistered: boolean
  // Which section currently owns the toolbar search, which decides how the results dropdown
  // renders ('mlb' = the player/team fields above; 'wpbl' = the generic `resultRows`).
  source: 'mlb' | 'wpbl' | null
  resultRows: SearchResultRow[]
  // WPBL-native recents for the empty-query dropdown, as self-describing rows (the MLB
  // `recentSearches` below is numeric-id shaped and renders from the MLB color/logo maps).
  recentRows: SearchResultRow[]
  // WPBL's players to suggest in an empty box when there are no recents to show (the WAR leaders).
  suggestedRows: SearchResultRow[]
  // WPBL's players other readers searched for most (wpbl/mostSearched.ts), shown under Recent.
  popularRows: SearchResultRow[]
  recentSearches: RecentSearchItem[]
  handleSelectRecent: ((item: RecentSearchItem) => void) | null
  clearRecentSearches: (() => void) | null
  /** The games under way now, for the empty box's first group. Each section keeps it current
   *  itself (WPBL from its live poll, MLB from a schedule read once search has been used). */
  liveNowRows: CompareRow[]
  /** One recent out, by its row's key: the × on a Recent row. */
  removeRecentSearch: ((rowKey: string) => void) | null
  /** Two names typed as "A vs B", resolved against the section's players. Null when either half
   *  names nobody, or before a section has registered. A promise because MLB's is a network call.
   *  `bare` is two words typed with nothing joining them ("whitmore sato"), a pair only when each is a
   *  whole word of a different player's name: WPBL's alone. */
  resolveCompare: ((a: string, b: string, season: number | null, stat?: CompareStat, bare?: boolean) => Promise<CompareRow | null>) | null
  /** "Benites vs": the players to set beside one name, nearest on their main figure first, each a
   *  compare row. Empty when the name finds nobody. WPBL's; MLB leaves it null. */
  resolveComparePeers: ((name: string, season: number | null) => Promise<CompareRow[]>) | null
  /** "SF vs NY sep 9", "Dodgers last night": the games asked for, from the section's schedule. */
  resolveGames: ((q: GameQuery) => Promise<CompareRow[]>) | null
  /** "today", "live", "scores": every game on that day, live ones first. With none, one `note` row
   *  for what the day holds instead (the next games, or Opening Day). */
  resolveSlate: ((q: SlateQuery) => Promise<CompareRow[]>) | null
  /** How many seasons the section has on record, or null when it does not say. WPBL's stats table
   *  ranks one season at a time, so "most hr all time" is that table only while there is one. */
  seasonCount: number | null
  /** The section's seasons on record, newest first, for the search box's season chip. */
  seasons: readonly number[] | null
  /** The leader of a ranking row, for the row to say who leads and by what. */
  resolveLeader: ((ask: LeaderAsk) => Promise<LeaderPeek | null>) | null
  /** The answer to a stat typed beside a name, for one player row (its `key`): ".312 AVG · 2026".
   *  Null when the player has no such number in the span. */
  resolvePlayerStat: ((rowKey: string, ask: PlayerStatAsk) => Promise<string | null>) | null
  /** The same stat's season game by game, for the row's sparkline (WPBL's `wpblPlayerSeries`): null
   *  where the lines cannot draw a line that ends on the row's figure. */
  resolvePlayerSeries: ((rowKey: string, ask: PlayerStatAsk) => Promise<number[] | null>) | null
  /** "Hunters players over .300": how many of the board's pool pass, and who leads them. */
  resolveList: ((ask: ListSuggestion['ask']) => Promise<string | null>) | null
  /** "first home run", "firsts": each first asked, from the section's play log. Null where the
   *  section has no play log (MLB). */
  resolveFirsts: ((ask: FirstQuestion) => Promise<PlayAnswer[]>) | null
  /** "longest at-bat", "most fouls in a PA": the play that holds it, each of up to three that share
   *  it, then the Find board for the rest. Null where the section has no play log (MLB). */
  resolvePaRecord: ((ask: PaRecordQuestion) => Promise<PlayAnswer[]>) | null
  /** A Find question naming players, read against the section's roster. Null where the section has
   *  none to offer (MLB, until its Find takes a player). */
  resolvePlayerQuestion: ((text: string) => Promise<PlayerQuestionRow[]>) | null
  /** What a Find link answers, in one line ("7 times · last Sep 2"), read off the link itself so it is
   *  the board's own count. Null for a link that is not Find's, and null where the section does not
   *  answer (MLB, for now). */
  resolveFindAnswer: ((href: string) => Promise<FindAnswer | null>) | null
  /** Told once a box's text first reads as a question, so the section can build what its answers
   *  read (the play log's plate appearances) while the reader is still typing, rather than in one
   *  long task the moment they stop. Null where nothing needs warming. */
  warmQuestions: (() => void) | null
  /** Told the link of the row Enter would open, once it has been lit a moment, so the section can
   *  start that sheet's reads and code before the pick (a game's box score, a player's pitches).
   *  Null where nothing needs warming. */
  warmPick: ((href: string) => void) | null
  /** Told each settled text and whether the box had an answer for it, so the section can count the
   *  search and keep the text of a real miss. Null where the section counts nothing. */
  noteSettled: ((text: string, answered: boolean) => void) | null
  /** The page at this address as a group for the empty box, or null for a page with none. Asked
   *  once, as the box opens: the address cannot change while it is open. */
  resolveContext: ((pathname: string) => PaletteContext | null) | null
  /** "Hunters highlights", "longest game", "Hunters streak": groups of rows the section reads off the
   *  text with its own data (src/wpbl/searchMore.ts). Null where the section has none (MLB). */
  resolveMore: ((text: string) => Promise<AnswerGroup[]>) | null
  /** The desktop preview card for a player or team row, by the row's key. Null where the section has
   *  none, and the answer is null for a row it cannot describe. */
  resolvePreview: ((rowKey: string) => Promise<SearchPreview | null>) | null
  /** The preview card for a ranking row: the top of the board it opens. */
  resolveBoardPreview: ((ask: LeaderAsk) => Promise<SearchPreview | null>) | null
  /** The preview card for a Find row, by its link: the count and the latest matches. */
  resolveFindPreview: ((href: string) => Promise<SearchPreview | null>) | null
  /** The preview card for a row that opens one play (a first, a record): the play and its moment. */
  resolvePlayPreview: ((gameId: string, sequence: number) => Promise<SearchPreview | null>) | null
  /** The preview card for a row that opens a Players or Teams board by link (a team ranking, a
   *  position ranking); `title` is the row's, for the team a question named. */
  resolveLinkPreview: ((href: string, title: string) => Promise<SearchPreview | null>) | null
}

const DEFAULT: SearchBridgeState = {
  query: '',
  querySeason: null,
  queryPart: null,
  queryTyped: '',
  seasonCount: null,
  seasons: null,
  playerResults: [],
  teamResults: [],
  resultsForgiving: { players: false, teams: false },
  searching: false,
  handleSelectPlayer: null,
  handleSelectTeam: null,
  isRegistered: false,
  source: null,
  resultRows: [],
  recentRows: [],
  suggestedRows: [],
  popularRows: [],
  recentSearches: [],
  handleSelectRecent: null,
  clearRecentSearches: null,
  removeRecentSearch: null,
  liveNowRows: [],
  resolveCompare: null,
  resolveComparePeers: null,
  resolveGames: null,
  resolveSlate: null,
  resolveLeader: null,
  resolvePlayerStat: null,
  resolvePlayerSeries: null,
  resolveList: null,
  resolveFirsts: null,
  resolveMore: null,
  resolvePaRecord: null,
  resolvePlayerQuestion: null,
  resolveFindAnswer: null,
  warmQuestions: null,
  warmPick: null,
  noteSettled: null,
  resolveContext: null,
  resolvePreview: null,
  resolveBoardPreview: null,
  resolveFindPreview: null,
  resolvePlayPreview: null,
  resolveLinkPreview: null,
}

let _state: SearchBridgeState = { ...DEFAULT }
const _listeners = new Set<() => void>()

const _notify = () => _listeners.forEach(f => f())

function _subscribe(cb: () => void): () => void {
  _listeners.add(cb)
  return () => _listeners.delete(cb)
}

function _snapshot(): SearchBridgeState {
  return _state
}

export function updateSearchBridge(partial: Partial<SearchBridgeState>): void {
  // Nothing new, nobody told. Every subscriber re-renders on a notify, and the app shell is one.
  if ((Object.keys(partial) as (keyof SearchBridgeState)[]).every(k => _state[k] === partial[k])) return
  _state = { ..._state, ...partial }
  _notify()
}

export function setSearchQuery(q: string, season: number | 'career' | null = null, part: PlayerPart | null = null, typed: string = q): void {
  if (_state.query === q && _state.querySeason === season && _state.queryPart === part && _state.queryTyped === typed) return
  _state = { ..._state, query: q, querySeason: season, queryPart: part, queryTyped: typed }
  _notify()
}

/** A section handing the toolbar search back (it unmounted, or went behind the other section):
 *  everything it published cleared, and the typed words with it. Each section used to list the
 *  fields to clear by hand, and a field one of them started publishing stayed on the bar after it
 *  left until someone remembered to add it there too. */
export function releaseSearchBridge(): void {
  _state = { ...DEFAULT }
  _notify()
}

export function useSearchBridge(): SearchBridgeState {
  return useSyncExternalStore(_subscribe, _snapshot)
}

// The toolbar search has been focused at least once this session. Kept OUT of the bridge state on
// purpose: it changes once, and a field there would re-render every subscriber for a fact only a
// section's lazy data loading cares about. Sticky, so a section that mounts after the first focus
// still learns of it.
let _searchFocused = false
const _focusListeners = new Set<() => void>()

/** Called by the shell when the toolbar search input takes focus. */
export function noteSearchFocus(): void {
  if (_searchFocused) return
  _searchFocused = true
  _focusListeners.forEach(l => l())
  _focusListeners.clear()
}

/** Runs `cb` once, the first time the search is focused (at once if it already has been). Returns
 *  an unsubscribe. For data a section's search rows want but nothing else on the page does, so
 *  only readers who actually search pay for it. */
export function onFirstSearchFocus(cb: () => void): () => void {
  if (_searchFocused) { cb(); return () => {} }
  _focusListeners.add(cb)
  return () => { _focusListeners.delete(cb) }
}

const _querySnapshot = () => _state.query
const _registeredSnapshot = () => _state.isRegistered
const _sourceSnapshot = () => _state.source

/** Only whether a section answers, and which: what the app shell needs. The shell used to read the
 *  whole bridge, which changes on every keystroke, so every key re-rendered the toolbar and the rest
 *  of the shell; the search box reads the whole bridge itself (Nov 30, 2026). */
export function useSearchBridgeRegistered(): boolean {
  return useSyncExternalStore(_subscribe, _registeredSnapshot)
}
export function useSearchBridgeSource(): SearchBridgeState['source'] {
  return useSyncExternalStore(_subscribe, _sourceSnapshot)
}

/** Only the typed query: a component that publishes the rest of the bridge should read just this,
 *  or every one of its own publishes re-renders it. */
export function useSearchBridgeQuery(): string {
  return useSyncExternalStore(_subscribe, _querySnapshot)
}

const _querySeasonSnapshot = () => _state.querySeason

/** Only the typed year ("Whitmore 2026"), for the same reason as useSearchBridgeQuery. */
export function useSearchBridgeQuerySeason(): number | 'career' | null {
  return useSyncExternalStore(_subscribe, _querySeasonSnapshot)
}

const _queryTypedSnapshot = () => _state.queryTyped
/** The words as typed (`queryTyped`), for a section reading a question that is not a name. */
export function useSearchBridgeQueryTyped(): string {
  return useSyncExternalStore(_subscribe, _queryTypedSnapshot)
}
