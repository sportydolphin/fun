import type { WpblValueTotals } from '../derive/playerValue'
import {
  type WpblBattingTotals, type WpblPitchingTotals, type WpblFieldingTotals,
} from '../stats'
import { HIT_COLS, PIT_COLS, OVR_COLS, type Col } from '../statColumns'
import { FLD_COLS } from './columns'

// This tab has two independent axes, not one list of boards.
//
// `side` is which half of the game you're looking at. It's the reader's main choice and it
// outlives everything else: the season table splits on it, and so do the tracked boards, which
// is why no board asks the Hitting/Pitching question again one level down.
//
// `source` is where the numbers come from: the box scores we aggregate all season, the
// play-by-play read one pitch at a time, or the feed's TrackMan radar. Switching it keeps your
// side, so "Pitching → Tracked" reads as the same subject measured another way rather than a
// jump somewhere else.
//
// Ordered by how much of the season each one can speak for: Season (every game), Pitch by
// pitch (every game, one row deeper), Tracked (a handful of games, and hidden until that
// changes; see trackingWorthShowing). The pitch board is labeled "Pitch by pitch", not
// "Pitches", which beside the side named Pitching reads as "you are about to leave the
// hitters". The internal value stays 'pitches' so the board-usage analytics keep one name.
//
// FIELDING IS THE THIRD SIDE, on screen as well as in here (Oct 2026). It was a tab in the board row
// for a while, because a third option did not fit a phone beside Sort and Filters (390px in a 351px
// row); those two are one pill now, which is what made the room. Leaders, Players, Teams and Find
// answer it (`sideOn`). Every other board reads `boardSide`, the last of Hitting or Pitching the
// reader chose, and moving to one of them while on Fielding drops the switch back to it.
//
// OVERALL IS THE FOURTH, and the first (Oct 2026). Every other side splits a player in half, so a
// two-way player's season was never added up anywhere, and the value figures (wins added, run
// value, baserunning, the catcher's arm) lived one side at a time on Run value. Overall puts them
// in one row per player. It is where Leaders and Players open, and only those two answer it
// (`sideOn`): Teams, Bests, Find and the play-by-play boards rank something Overall has no row for.
export type Side = 'overall' | 'hitting' | 'pitching' | 'fielding'
/** The side every board other than the season tables speaks. */
export type BallSide = 'hitting' | 'pitching'
export type Totals = WpblBattingTotals | WpblPitchingTotals | WpblFieldingTotals | WpblValueTotals
export type Source = 'leaders' | 'season' | 'bests' | 'find' | 'tracked' | 'pitches' | 'runs' | 'draft' | 'charts' | 'umpires'

export type Mode = 'players' | 'teams'

// The deep-link contract: a link asks for 'hitting'/'pitching' with a column, and a legacy
// ?view=tracking URL asks for 'tracking'. Resolved onto the axes above.
export type Group = 'hitting' | 'pitching' | 'tracking' | 'pitches' | 'runs' | 'findings'

// A tracking link names no side, so it lands on whichever one the reader already had open.
export function axesOf(g: Group): { side?: Side; source: Source } {
  if (g === 'tracking') return { source: 'tracked' }
  if (g === 'pitches') return { source: 'pitches' }
  if (g === 'runs') return { source: 'runs' }
  // Findings is folded into Run value (see PlayValue.tsx). The group stays in the union rather
  // than being deleted: nothing in the app constructs it, but a bookmark or a stale link still
  // can, and the honest answer is the board its cards moved to.
  if (g === 'findings') return { source: 'runs' }
  return { side: g, source: 'season' }
}

// ─── Standard and Advanced ─────────────────────────────────────────────────────
// Two views of each board, the split FanGraphs and Baseball-Reference use. With the advanced
// stats added in v1.97.0 the full hitting table reached 1,833px, which scrolled sideways on
// every desktop; each view alone fits. A column can be in both (the slash line, ERA, WHIP, IP),
// because a rate stat read with no context beside it is a number with nothing to compare it to.
//
// THE ORDER IS THE ONE READERS ALREADY KNOW, and each list is left to right. Standard follows
// Baseball-Reference and MLB.com: playing time, the counting line in box-score order, the slash
// line, then the tail B-Ref ends on (TB, GDP, HBP, SH, SF, IBB). Advanced follows FanGraphs:
// discipline rates first, the slash line, then the one-number answer last (wOBA and wRC+ for
// hitters, ERA and FIP for pitchers), with B-Ref's OPS+ and ERA+ where FanGraphs puts its own
// indexes. A fan who reads those sites finds each column where their eye already goes.
//
// A key in NEITHER list is appended to Standard, so a column added later shows up somewhere
// rather than silently nowhere.
//
// PITCHING HAS TWO MORE, Relief and Situational (Dec 2026), Baseball-Reference's pitching tabs of
// those names in one word each. The play log's mound counts (derive/mound.ts) brought fifteen columns
// to a side whose Advanced view already held twenty-four, and a reliever's line (SV, HLD, BS, SD, MD,
// IR) read beside a starter's K% is a column of dashes for half the rows either way.
//
// WIN PROB IS THE FIFTH (Dec 2026), FanGraphs' Win Probability tab on both ball sides: RE24 and WPA
// were ten-row lists on Run value, which ranked ten players and nobody else. Players only: a team's
// wins added is its record, so the Teams board does not offer it (`viewsFor`).
//
// TRACKED IS THE SIXTH (Dec 2026): each player's TrackMan season, read from `wpbl_tracked_seasons`
// (statColumns.ts, `trackedColumns`), the way FanGraphs puts Statcast in a tab of its main
// leaderboard. On Teams too since Dec 13, 2026, Hitting and Pitching only (each team's rows are
// stored beside the players', `trackedTeamRows`). One stored season at a time: there are no stored
// rows for every season at once or a last-games cut, so the switch draws it disabled there (`viewOptions`).
export type View = 'standard' | 'advanced' | 'relief' | 'situational' | 'winprob' | 'tracked'
type ViewOrder = { standard: readonly string[]; advanced: readonly string[]; relief?: readonly string[]; situational?: readonly string[]; winprob?: readonly string[]; tracked?: readonly string[] }
export const VIEW_ORDER: Record<Side, ViewOrder> = {
  // FanGraphs' order: playing time, then the runs a player made (batting, the bases, the glove, the
  // position, pitching), then WAR last, the one-number answer, with wins added after it as the
  // second opinion. Advanced takes the glove apart and shows the two adjustments every row carries.
  overall: {
    standard: ['pa', 'ip', 'bat', 'bsr', 'fld', 'pos', 'pit', 'batWar', 'pitWar', 'war', 'wpa', 'pli', 'gmli', 'ir', 'irsPct'],
    advanced: ['pa', 'ip', 'rng', 'err', 'dp', 'ofArm', 'cArm', 'cBlk', 'fld', 'gdp', 'lgAdj', 'rep', 'war'],
  },
  hitting: {
    standard: ['g', 'pa', 'ab', 'r', 'h', '2b', '3b', 'hr', 'rbi', 'sb', 'cs', 'bb', 'so',
      'avg', 'obp', 'slg', 'ops', 'tb', 'gdp', 'hbp', 'sh', 'sf', 'ibb', 'lob'],
    advanced: ['pa', 'bbPct', 'kPct', 'avg', 'obp', 'slg', 'ops', 'opsPlus', 'iso', 'xbh', 'babip',
      'gbPct', 'ldPct', 'fbPct', 'puPct', 'pPerPa', 'swingPct', 'whiffPct', 'sbPct', 'woba', 'wrcPlus'],
    // LOB is a team column (the Teams board's), and drops out of a player's view with no gap.
    situational: ['pa', 'rispPa', 'rispAvg', 'rispOps', 'r3', 'r3s', 'r3Pct', 'rbi', 'rbi2', 'gdp', 'lob'],
    winprob: ['pa', 're24', 'rew', 'wpa', 'wpaMinus', 'wpaPlus', 'pli', 'wpaLi', 'clutch'],
    tracked: ['pa', 'bip', 'ev', 'maxEv', 'hardHitPct', 'xba', 'xslg', 'xwoba', 'chasePct', 'zContactPct'],
  },
  pitching: {
    standard: ['w', 'l', 'era', 'g', 'gs', 'sv', 'ip', 'h', 'r', 'er', 'hr', 'bb', 'so', 'hbp',
      'bk', 'wp', 'bf', 'p', 'whip', 'k9'],
    advanced: ['ip', 'bf', 'pPerBf', 'pPerIp', 'k9', 'kbb', 'hr9', 'kPct', 'bbPct', 'kbbPct', 'strikePct', 'whiffPct', 'cswPct', 'whip',
      'babip', 'lobPct', 'ir', 'irsPct', 'gbPct', 'ldPct', 'fbPct', 'puPct', 'eraPlus', 'era', 'fip'],
    relief: ['g', 'gs', 'ip', 'sv', 'hld', 'bs', 'sd', 'md', 'ir', 'irsPct', 'era', 'whip'],
    situational: ['ip', 'bf', 'inn123', 'cleanPct', 'loOnPct', 'fStrikePct', 'putAwayPct', 'threeBallPct',
      'sbA', 'csA', 'sbPctA', 'pko', 'po'],
    winprob: ['ip', 'bf', 're24', 'rew', 'wpa', 'wpaMinus', 'wpaPlus', 'pli', 'wpaLi', 'clutch'],
    tracked: ['ip', 'tPitches', 'fbVelo', 'maxVelo', 'spin', 'xWhiffPct', 'zonePct', 'chasePct', 'xba', 'xslg', 'xwoba', 'tempo', 'tempoOn'],
  },
  // Inn comes from the play log rather than the line. Tracked (Dec 2026) is the radar's: outfield
  // catches against the league's catch model, and catchers' pop times (derive/trackedFielding.ts).
  fielding: {
    standard: ['g', 'inn', 'tc', 'po', 'a', 'e', 'dp', 'fpct', 'der', 'pb', 'sba', 'cs', 'csPct', 'cera'],
    advanced: [],
    tracked: ['g', 'inn', 'ofChances', 'catchPct', 'xCatchPct', 'popThrows', 'pop', 'exchange'],
  },
}
const VIEW_LABELS: Record<View, string> = { standard: 'Standard', advanced: 'Advanced', relief: 'Relief', situational: 'Situational', winprob: 'Win Prob', tracked: 'Tracked' }
const ALL_VIEWS: readonly View[] = ['standard', 'advanced', 'relief', 'situational', 'winprob', 'tracked']
/** Views that are a player's alone: a team's wins added is its record. */
const PLAYER_VIEWS: ReadonlySet<View> = new Set(['winprob'])
/** Whether the Teams board has a view on a side. Tracked fielding is a player's: the catch figures
 *  rank nobody, and a team's pop time is one or two catchers'. */
const teamHas = (side: Side, v: View) => !PLAYER_VIEWS.has(v) && !(v === 'tracked' && side === 'fielding')
/** The views a side has, in switch order: Standard always, and each other one that names columns.
 *  Win Prob is a player's, so the Teams board leaves it out, and Tracked on Fielding. */
export function viewsFor(side: Side, mode: Mode = 'players'): View[] {
  return ALL_VIEWS.filter(v => v === 'standard' || ((VIEW_ORDER[side][v]?.length ?? 0) > 0 && (mode !== 'teams' || teamHas(side, v))))
}
/** Why the Tracked view is off on this slice, or null where it is on. */
export const trackedOffHint = (everySeason: boolean, recent: boolean): string | null =>
  everySeason ? 'One season only' : recent ? 'Full season only' : null
/** The switch's options. A view the slice cannot show stays drawn, disabled with `off` as its hint,
 *  so the switch keeps its width as the season menu moves. */
export const viewOptions = (side: Side, mode: Mode = 'players', trackedOff: string | null = null) =>
  viewsFor(side, mode).map(v => (v === 'tracked' && trackedOff
    ? { value: v, label: VIEW_LABELS[v], disabled: true, hint: trackedOff }
    : { value: v, label: VIEW_LABELS[v] }))
/** A `cols=` value read back: a view's name, or Standard for anything else. */
/** Where a view opens when the sort is not in it: the side's headline where the view has it, or
 *  this. Situational has no ERA, and a sort the view cannot show bounces the reader back out. */
const VIEW_HEAD: Partial<Record<Side, Partial<Record<View, string>>>> = {
  hitting: { situational: 'rispOps', winprob: 'wpa', tracked: 'xwoba' },
  pitching: { situational: 'loOnPct', winprob: 'wpa', tracked: 'xWhiffPct' },
  fielding: { tracked: 'ofChances' },
}
export const viewHead = (side: Side, view: View): string | undefined => VIEW_HEAD[side]?.[view]
export const parseView = (v: string | null): View => (ALL_VIEWS as readonly string[]).includes(v ?? '') ? v as View : 'standard'
// THE SIDE OF THE GAME IS ONE SWITCH, on every board, in the same place, with all three sides in it.
// Fielding was a board in the tab row until Oct 2026 while Hitting and Pitching were this switch,
// so the three answers to one question lived in two places, and opening Fielding made the switch
// vanish and the controls after it slide left. A board that cannot answer a side keeps the option
// drawn, so the switch is the same width everywhere, and draws it disabled (`pickSide`). From Oct
// to Nov 2026 pressing it opened Leaders on that side instead, and readers took that for a bug:
// pressing Overall on Teams moved them off the board they had chosen. The disabled pill is in
// `text.disabled`, not faded with opacity, and says which boards answer it on hover.
// Find is the exception: a tool, not a board, so its sides are in its own Question card, without
// Overall (Nov 10, 2026), and the bar leaves this switch off there.
export const SIDES: { value: Side; label: string }[] = [
  { value: 'overall', label: 'Overall' },
  { value: 'hitting', label: 'Hitting' }, { value: 'pitching', label: 'Pitching' }, { value: 'fielding', label: 'Fielding' },
]
// ─── What the control bar draws on each board ──────────────────────────────────
// ONE TABLE, read by the bar, the tab and the phone's Filters sheet alike (Dec 7, 2026). Until then
// the answer was spread over seven checks in three files, and they disagreed: the desktop drew the
// Regular season / Playoffs / Both chips on six boards where all three were disabled, while a phone
// drew nothing there, and on Umpires the lit chip said Regular season over a board that counted the
// playoffs too. Each control now follows one rule:
//   - it works on this board: drawn live;
//   - some of its options work: drawn whole, the rest disabled with a hint, so it keeps its width
//     across boards (the side switch; disabled rather than removed to stop the row reflowing,
//     Nov 7, 2026);
//   - nothing works: not drawn. A board with a fixed slice says which games it counts as a plain
//     label in the slice's place (`SLICE_LABEL`).

/** The games a board counts: the slice the reader picks, or the one it always counts. */
export type SliceRule = 'pick' | 'regular' | 'all'
export interface BoardControls {
  /** The sides it answers. Empty for a board with no side (Umpires: a called pitch is both at once). */
  sides: readonly Side[]
  /** Where its side switch is: the bar, or the board's own form (Find's Question card, Nov 10, 2026). */
  sideSwitch: 'bar' | 'board'
  slice: SliceRule
  /** "All seasons" in the year menu (`useWpblSeason(…, { all })`). */
  allSeasons: boolean
  /** The last 5 / last 10 games cut, on Hitting and Pitching (derive/recent.ts). */
  recent: boolean
  /** Team, position, the 2027 roster and Qualified in the bar. Charts keeps its own in the board. */
  filters: boolean
}
/** A board as the tab row names it: the season tables are two boards, Players and Teams. */
export type BoardKey = Exclude<Source, 'season'> | Mode
const BALL: readonly Side[] = ['hitting', 'pitching']
const ALL_SIDES: readonly Side[] = ['overall', 'hitting', 'pitching', 'fielding']
export const BOARD_CONTROLS: Record<BoardKey, BoardControls> = {
  // Overall only where a player is ranked: a team's wins added is just its record.
  leaders: { sides: ALL_SIDES, sideSwitch: 'bar', slice: 'pick', allSeasons: true, recent: true, filters: false },
  players: { sides: ALL_SIDES, sideSwitch: 'bar', slice: 'pick', allSeasons: true, recent: true, filters: true },
  teams: { sides: ['hitting', 'pitching', 'fielding'], sideSwitch: 'bar', slice: 'pick', allSeasons: true, recent: false, filters: false },
  // Bests reads batting and pitching lines only. Its two slices are separate books: a playoff
  // record folded into the regular season's would overwrite a league record with a playoff one.
  bests: { sides: BALL, sideSwitch: 'bar', slice: 'pick', allSeasons: true, recent: false, filters: false },
  // Searches the fielding lines a night at a time too. Its team picker is its own.
  find: { sides: ['hitting', 'pitching', 'fielding'], sideSwitch: 'board', slice: 'pick', allSeasons: true, recent: false, filters: false },
  // Its run values are fit to the regular season's league, and Overall is both ways in runs.
  runs: { sides: ['overall', 'hitting', 'pitching'], sideSwitch: 'bar', slice: 'regular', allSeasons: false, recent: false, filters: false },
  charts: { sides: BALL, sideSwitch: 'bar', slice: 'pick', allSeasons: true, recent: false, filters: false },
  pitches: { sides: BALL, sideSwitch: 'bar', slice: 'pick', allSeasons: false, recent: false, filters: false },
  // One question about one season's draft, asked of the regular season.
  draft: { sides: BALL, sideSwitch: 'bar', slice: 'regular', allSeasons: false, recent: false, filters: false },
  // Expected rates come from every game whatever the slice; the slice picks which calls are summed
  // (derive/umpireCalls.ts).
  umpires: { sides: [], sideSwitch: 'bar', slice: 'pick', allSeasons: false, recent: false, filters: false },
  // The radar covered the playoffs too (10 games in 2026), each slice its own board.
  tracked: { sides: BALL, sideSwitch: 'bar', slice: 'pick', allSeasons: false, recent: false, filters: false },
}
export const boardKey = (source: Source, mode: Mode = 'players'): BoardKey => (source === 'season' ? mode : source)
/** The board's names as the tab rows draw them, for the hints that list them. */
const BOARD_LABEL: Record<BoardKey, string> = {
  leaders: 'Leaders', players: 'Players', teams: 'Teams', bests: 'Bests', find: 'Find', runs: 'Run value',
  charts: 'Charts', pitches: 'Pitch by pitch', draft: 'Draft', umpires: 'Umpires', tracked: 'Tracked',
}
/** What a fixed slice is called where its control would be. */
export const SLICE_LABEL: Record<Exclude<SliceRule, 'pick'>, string> = { regular: 'Regular season', all: 'Regular season and playoffs' }

/** Whether a board answers a side. */
export function sideOn(side: Side, source: Source, mode: Mode = 'players'): boolean {
  return BOARD_CONTROLS[boardKey(source, mode)].sides.includes(side)
}
/** The hint on a side the board cannot answer: the boards that do. */
export function sideHint(side: Side): string {
  const on = (Object.keys(BOARD_CONTROLS) as BoardKey[]).filter(k => BOARD_CONTROLS[k].sides.includes(side)).map(k => BOARD_LABEL[k])
  return `${on.length > 1 ? `${on.slice(0, -1).join(', ')} and ${on[on.length - 1]}` : on[0] ?? ''} only`
}
/** The controls as they apply on a board and a side. Overall is the one side with rules of its own:
 *  its run values are fit to one regular season, so it takes no cut and no "All seasons", and there
 *  is no rate to qualify for. It takes the playoffs, priced at that season's rates. */
export function controlsOn(source: Source, mode: Mode, side: Side): BoardControls & { qualified: boolean; switchInBar: boolean } {
  const c = BOARD_CONTROLS[boardKey(source, mode)]
  const overall = side === 'overall'
  return {
    ...c,
    slice: c.slice,
    allSeasons: c.allSeasons && !overall,
    recent: c.recent && (side === 'hitting' || side === 'pitching'),
    qualified: c.filters && !overall,
    switchInBar: c.sideSwitch === 'bar' && c.sides.length > 0,
  }
}
/** Where a board opens, and what an address with no `side` means on it. Hitting everywhere, since
 *  every board answers it: opening Leaders and Players on Overall meant the tab's first view
 *  changed side from board to board (Nov 9, 2026). An old Overall link with no `side` now opens on
 *  Hitting; the arguments stay so a board can open elsewhere again without touching the callers. */
export const defaultSide = (_source?: Source, _mode?: Mode): Side => 'hitting'
/** The side a linked column belongs to, for an address that names a column and no side: every link
 *  written before Overall existed, when a missing side meant Hitting. */
export function sideOfSort(key: string): Side | undefined {
  for (const s of ['hitting', 'pitching', 'fielding', 'overall'] as const) {
    if (Object.prototype.hasOwnProperty.call(DERIVED_SORTS[s], key) || colsFor(s).some(c => c.key === key)) return s
  }
  return undefined
}
const viewCols = (side: Side, view: View): readonly string[] => VIEW_ORDER[side][view] ?? []
const namedAnywhere = (side: Side, key: string) => viewsFor(side).some(v => viewCols(side, v).includes(key))
export function inView(side: Side, view: View, key: string): boolean {
  if (!namedAnywhere(side, key)) return view === 'standard'
  return viewCols(side, view).includes(key)
}
/** A view's columns in its own order, plus (on Standard) anything no list names. */
export function orderForView<C extends { key: string }>(side: Side, view: View, cols: C[]): C[] {
  const byKey = new Map(cols.map(c => [c.key, c]))
  const named = viewCols(side, view).map(k => byKey.get(k)).filter((c): c is C => !!c)
  if (view !== 'standard') return named
  return [...named, ...cols.filter(c => !namedAnywhere(side, c.key))]
}
// ON A PHONE, PLAYING TIME GOES TO THE END OF HITTING'S STANDARD. B-Ref's order opens on G, PA and
// AB, and a phone shows about five columns beside the name and the sorted one, so the board's first
// screen was three columns of playing time and none of production (Dec 13, 2026). PA stays in front:
// it is the count a reader checks a rate against. A desktop shows the whole row and keeps B-Ref's.
const PHONE_TAIL: Partial<Record<Side, Partial<Record<View, readonly string[]>>>> = {
  hitting: { standard: ['g', 'ab'] },
}
/** A view's columns in the order a phone draws them: PHONE_TAIL's keys moved to the end. */
export function phoneOrder<C extends { key: string }>(side: Side, view: View, cols: C[]): C[] {
  const tail = PHONE_TAIL[side]?.[view]
  if (!tail) return cols
  return [...cols.filter(c => !tail.includes(c.key)), ...cols.filter(c => tail.includes(c.key))]
}
/** The view a sort column lives in, preferring the one already showing, then the switch's order. */
export function viewFor(side: Side, key: string, current: View): View {
  if (viewsFor(side).includes(current) && inView(side, current, key)) return current
  return viewsFor(side).find(v => inView(side, v, key)) ?? 'standard'
}

// Resolve a requested column into the sort state the table should adopt. Direction comes from
// the column itself (`lowerBetter` → ascending, so ERA/WHIP lead with the best), which is why a
// link only has to name a column and never a direction. An unknown or absent key falls back to
// the side's `HEADLINE` column.
//
// The columns spliced in at render time (they need the league's own weights, or the reader's
// ERA basis) are not in HIT_COLS / PIT_COLS, so without this list a shared `?sort=fip` link was
// "unknown" and landed on ERA. Each maps to its `lowerBetter`. A key added to hitCols / pitCols
// and not here still renders and sorts on click, it just cannot be linked to.
// A team's record (TEAM_RECORD_COLS), which leads the Teams board on every side but Overall.
/** The Tracked view's columns (trackedColumns.ts) and their directions, true for ascending: here so a
 *  link can sort by one without the first load carrying the columns themselves. */
export const TRACKED_SORTS: Record<'hitting' | 'pitching' | 'fielding', Record<string, boolean>> = {
  hitting: { bip: false, ev: false, maxEv: false, hardHitPct: false, xba: false, xslg: false, xwoba: false, chasePct: true, zContactPct: false },
  pitching: { tPitches: false, fbVelo: false, maxVelo: false, spin: false, xWhiffPct: false, zonePct: false, chasePct: false, xba: true, xslg: true, xwoba: true, tempo: true, tempoOn: true },
  fielding: { ofChances: false, catchPct: false, xCatchPct: false, popThrows: false, pop: true, exchange: true },
}
const TEAM_RECORD_SORTS = { teamWl: false, teamRs: false, teamRa: true, teamDiff: false, teamPyth: false, teamLuck: false }
const DERIVED_SORTS: Record<Side, Record<string, boolean>> = {
  hitting: { lob: false, opsPlus: false, woba: false, wrcPlus: false, ...TRACKED_SORTS.hitting, ...TEAM_RECORD_SORTS },
  pitching: { eraPlus: false, fip: true, k9: false, hr9: true, ...TRACKED_SORTS.pitching, ...TEAM_RECORD_SORTS },
  fielding: { der: false, ...TRACKED_SORTS.fielding, ...TEAM_RECORD_SORTS },
  overall: {},
}
// The column each side opens on. ONE NAME, read by the cold load, the side switch and the view
// switch alike: the cold load used to take the first column in HIT_COLS (AVG) while the two
// switches hard-coded OPS, so the board opened on one headline and came back from Pitching on
// another. Both views carry both of these, which is what lets the view switch fall back to them.
const HEADLINE: Record<Side, string> = { overall: 'war', hitting: 'ops', pitching: 'era', fielding: 'fpct' }

/** A side's module-scope columns. The render-time ones (OPS+, FIP and the rest) are DERIVED_SORTS. */
function colsFor(side: Side): Col<never>[] {
  return (side === 'pitching' ? PIT_COLS : side === 'fielding' ? FLD_COLS : side === 'overall' ? OVR_COLS : HIT_COLS) as unknown as Col<never>[]
}

export function defaultSort(side: Side, key?: string): { key: string; asc: boolean } {
  if (key && Object.prototype.hasOwnProperty.call(DERIVED_SORTS[side], key)) return { key, asc: DERIVED_SORTS[side][key] }
  const cols = colsFor(side)
  const col = (key ? cols.find(c => c.key === key) : undefined) ?? cols.find(c => c.key === HEADLINE[side])!
  return { key: col.key, asc: !!col.lowerBetter }
}
