import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { TYPE_SCALE } from '../../ui/card'
import { Box, Typography, useMediaQuery } from '@mui/material'
import {
  fetchWpblAllPlayers, fetchWpblAllLines, fetchWpblTrackedGameCount,
  getCachedWpblAllPlayers, getCachedWpblAllLines, wpblStatsCacheAgeMs,
  fetchWpblAllRunValuePlays, getCachedWpblAllRunValuePlays,
  fetchWpblRunEnvironment, getCachedWpblRunEnvironment,
  fetchWpblAllFielding, getCachedWpblAllFielding,
  fetchWpblPlayerSeasons, getCachedWpblPlayerSeasons,
  fetchWpblTrackedBoard, getCachedWpblTrackedBoard, type WpblTrackedBoardRead,
} from '../api'
import type { TrackedRowRole, TrackedStat } from '../derive/trackedSeasonRow'
import { trackedLeague } from '../derive/trackedLeague'
import { useUnits } from '../../UnitsContext'
import { buildRunExpectancy, playRunValues } from '../derive/runExpectancy'
import { catcherEra, playerValueSeasons, leagueValueTotals, EMPTY_VALUE_TOTALS } from '../derive/playerValue'
import { runEnvironmentCurrent } from '../derive/runEnvironment'
import { storedSeasonClubs, viewPlayerSeasons } from '../derive/playerSeasons'
import { wobaWeights, fipWeights } from '../derive/linearWeights'
import { trackingWorthShowing } from '../tracking'
import { WPBL_ACCENT, outsToIp, wpblFullName } from '../constants'
import { buildPositionIndex } from '../positions'
import {
  aggregateBatting, aggregatePitching, aggregateFielding, catcherSteals, seasonClubs, sumFielding, withSeasonClubs,
  wpblQualifiers,
  type WpblBattingTotals, type WpblPitchingTotals, type WpblFieldingTotals,
} from '../stats'
import type { WpblTeam, WpblPlayer, WpblGame, WpblBattingLine, WpblPitchingLine, WpblFieldingLine } from '../types'
import { isPostseasonGame, type SeasonScope } from '../season'
import type { FinderScope } from '../../ui/finderBoard'
import {
  decodeFinderByClub, decodeFinderCuts, decodeFinderPer, decodeFinderQuery, encodeFinderQuery, finderFields, finderPitcherApplies, finderPlayerApplies,
  type FinderBoardSide, type FinderQuery,
} from '../derive/finder'
import { track, EVENTS } from '../../lib/analytics'
import { useWpblPlayerLink } from '../LinkContext'
import { TabTitle } from '../PageHeading'
import { useWpblSeason } from '../SeasonContext'
import { GameYearContext } from '../../ui/gameLine'
import { useEraBasis } from '../EraBasisContext'
import { OVR_COLS, hasLeagueFigure, hittingColumns, leagueLine, pitchingColumns, type Col } from '../statColumns'
import { trackedColumns } from './trackedColumns'
import { TABLE_CAP } from '../../ui/ExpandRow'
import { printedRanks } from '../../ui/leaders'
import { ActiveFilterChip } from '../../ui/FilterChip'
import { parsePositionFilter, positionFilterDef, positionOnSide, positionOptions, type PositionFilter } from '../../league/positionFilter'
import type { Side, BallSide, Totals, Source, Mode, Group, View } from './axes'
import { axesOf, viewHead, viewsFor, sideOn, controlsOn, SLICE_LABEL, defaultSide, inView, orderForView, phoneOrder, viewFor, viewOptions, defaultSort, trackedOffHint } from './axes'
import { FLD_COLS, FLD_TEAM_COLS, withEraBasis, statNames, cellText, CONTEXT_KEYS, OVERALL_PARTS, TEAM_RECORD_COLS, TEAM_RECORD_KEYS } from './columns'
import { teamDoublePlays } from '../derive/fielding'
import { playCountsBy, withPlayCounts } from '../derive/playCounts'
import { situationalCounts } from '../derive/situational'
import { recentGameIds, recentLines, recentParam, recentQualifiers, type RecentGames } from '../derive/recent'
import { ANALYSIS_TABS, ANALYSIS_SOURCES } from './boardTabs'
import { bestsGrainParam, type BestsGrain } from '../derive/bestsTracked'
import { STATS_PATH, boardParam, axesFromQuery } from './address'
import { fullBleedSx, NAME_W, NAME_INNER_MAX, TEAM_NAME_W, TEAM_NAME_INNER_MAX, statsFloor, useShortStatsPage } from './layout'
import type { RankMark, Row } from './shared'
import { BoardFooter, ViewTabs, type ExportKind } from './shared'
import { copyText, downloadCsv, exportFilename, toCsv, toTsv, type ExportCol } from '../../ui/exportTable'
import { SubViewFallback, StatsSkeleton } from './Skeleton'
import { StatsSheet, SortBody, FilterBody } from './Sheets'
import { StatList } from './RankedList'
import { useFullTable } from '../../ui/fullTable'
import { SeasonTable } from './SeasonTable'
import { ControlBar } from './ControlBar'
import { LeadersPane, BoardPane, type ChartInputs, type ChartFilters } from './Boards'
import { LeadersViewTabs, type LeaderView } from '../LeadersBoard'
import { buildRows } from './rows'
import type { RosterControl } from './shared'
import { useWpblRosterMoves } from '../useRosterMoves'
import {
  CLUB_CITIES, ROSTER_KIND_LABELS, parseRosterFilter, rosterFilterChoices, rosterFilterOffered,
  rosterFilterParam, rosterStatuses, type RosterFilter,
} from '../offseason2027'
import { useBoardLayout } from './useBoardLayout'
import { useFooterAside } from '../../ui/paneFooter'

// Complete season stat table for the WPBL: a sortable board of every hitting and
// pitching stat aggregated from box-score lines, mirroring the MLB Stats view. Fetches
// its own data so only this tab pays for it. Self-contained (no MLB coupling).

// Rate-stat qualifiers come from stats.ts (`wpblQualifiers`) and scale with the season, so
// every board that gates on them agrees about who qualifies.

// Whether this page-load has already logged an arrival at Stats. Module scope rather than a
// ref inside the component, because the tab's pane can unmount on the way out (on desktop only
// the active tab is rendered): a component-scoped flag would be born false on every visit, call
// every arrival 'open' and leave the two names measuring nothing.
let statsOpened = false

// How much of the list a phone gets before it asks. Ten is a leaderboard; thirty-four is a
// directory, and the difference matters more than the rows do: everything UNDER an uncapped list
// (the switch to the full grid, the count) is two thousand pixels down, so in practice nobody
// finds it. A capped list puts the whole board and everything it offers on one screen and a bit,
// and the reader who wants the rest asks for them.
const LIST_CAP = 10


/** What the table should be showing, when it's opened from somewhere else (a "Full stats"
 *  link). `token` increments on every such jump: see the effect below. */
export interface WpblStatsFocus {
  group: Group
  sortKey?: string  // a HIT_COLS / PIT_COLS key; falls back to the group's default column
  /** 'teams' opens the four-team comparison instead of the player board. */
  mode?: Mode
  /** Pre-select the team filter chip (players mode only). null clears it. */
  teamId?: string | null
  /** Force the Qualified filter on or off (players mode only). Left alone when omitted, so
   *  an ordinary jump still lands on whatever the season default is.
   *
   *  FALSE IS THE INTERESTING ONE, and the team page's roster link is why it exists. That
   *  card lists the whole roster, so "Full stats" landing on the qualified board would drop
   *  most of the names the reader had just been looking at: the door out of a 30-player list
   *  opening onto a 9-player one, with nothing on screen saying a filter had been applied. */
  qualified?: boolean
  /** A player to pick out on the board: a rank pressed on their card lands on the table sorted by
   *  that stat with their row tinted and scrolled to, the way MLB's stat card does. */
  playerId?: string
  token: number     // 0 = nothing requested yet
}

export default function WpblStatsView({
  teams, games: allGames, focus, active = true, newBoards, onBoardSeen, onOpenPlayer, onOpenTeam,
  onOpenGame,
}: {
  teams: WpblTeam[]
  games: WpblGame[]
  focus?: WpblStatsFocus
  /** Board keys that should wear a "new here" dot on their chip. The same news is one dot on
   *  the Stats pill a level up; these are the half that points the rest of the way to each
   *  board. Owned by WpblApp, from the registry in lib/seen.ts. */
  newBoards?: ReadonlySet<string>
  /** Called whenever the reader reaches a board, by any route. WpblApp records it, which drops
   *  the board from `newBoards` if it was there. */
  onBoardSeen?: (key: string) => void
  // Whether this pane is the one on screen. The pager keeps visited tabs mounted, so without
  // it every return to Stats after the first would go unrecorded (see the board log below).
  active?: boolean
  onOpenPlayer: (p: WpblPlayer) => void
  onOpenTeam?: (t: WpblTeam) => void
  /** Opens a game page. Only the Bests board wants one: every other board on this tab ranks
   *  people over a season, and that one ranks single NIGHTS, so each of its rows has a second
   *  destination. Optional, so the tab still renders in a test or in isolation; the link is a
   *  real href either way and keeps working under a modified click. */
  onOpenGame?: (g: WpblGame) => void
}) {
  const playerLink = useWpblPlayerLink()
  const isNarrow = useMediaQuery('(max-width:600px)')
  const { basis: eraBasis, offLeague: eraOffLeague, fmtEra } = useEraBasis()
  const scrollRef = useRef<HTMLDivElement>(null)

  // A deep link picks the starting axes; everything else defaults to the season hitting table.
  const seedAxes = axesOf(focus?.group ?? 'hitting')
  // A tracking link names no side, so in-session it keeps whichever one the reader had. On a
  // cold load there's nothing to keep, and an old ?view=tracking bookmark means the velocity
  // boards, so seed those rather than dropping it somewhere it has never been.
  // THE ADDRESS BAR WINS ON A COLD LOAD, and `focus` wins after that. They answer two different
  // questions: `focus` is an in-app jump ("Full stats" on a team), which arrives with a bumped
  // token and should always be obeyed; this is what the reader asked for by opening the link,
  // and it only exists at mount. Read once, for that reason.
  const fromUrl = useRef(axesFromQuery()).current
  // Leaders unless something asked for a board: the address, or an in-app jump (a player card's
  // rank, a team's "Full stats"), which always means a table sorted by a column.
  const [source, setSource] = useState<Source>(fromUrl.source ?? (focus?.token ? seedAxes.source : 'leaders'))
  // An in-app jump always names Hitting or Pitching; an address names a side or means the board's own.
  const jumped = !!focus?.token && !fromUrl.source
  const [side, setSide] = useState<Side>(
    fromUrl.side ?? (jumped ? seedAxes.side : undefined) ?? (focus?.group === 'tracking' ? 'pitching'
      : defaultSide(fromUrl.source ?? (focus?.token ? seedAxes.source : 'leaders'), fromUrl.mode)))
  // The last of Hitting and Pitching the reader chose, for every board but Fielding and for the
  // switch to come back to on the way out of it.
  const [ballSide, setBallSide] = useState<BallSide>(
    fromUrl.side === 'pitching' || (!fromUrl.side && seedAxes.side === 'pitching') ? 'pitching' : 'hitting')
  const boardSide: BallSide = side === 'fielding' || side === 'overall' ? ballSide : side
  // THE SIDE THE READER LAST ASKED FOR, which is not always the one showing: Players on Overall to
  // Teams has to drop to Hitting, since Teams has no Overall, and on the way back to Players the
  // switch read Hitting, as if the reader had changed it (Nov 7, 2026 audit). A board that answers
  // this side returns to it; one that cannot falls back to `ballSide`. Set by the switch, a link and
  // the address, never by a board change.
  const [chosenSide, setChosenSide] = useState<Side>(side)
  // Find answers Fielding as well, which no other board past the season tables does.
  const findSide: FinderBoardSide = side === 'fielding' ? 'fielding' : boardSide
  const [mode, setMode] = useState<Mode>(fromUrl.mode ?? 'players')
  // ONE SEASON, OR EVERY ONE. Every read below holds every game the league has played, so each is
  // cut to the year on screen before anything sums it, and `games` from here down is that year's
  // schedule: the qualifying bar, the postseason switch and the run environment all measure it.
  // EVERY SEASON (`?season=all`) is honored by the boards that rank lines or players: the Players
  // and Teams tables (career totals), Leaders, Bests, Find and Charts, and not on Overall, whose run
  // values are fit to one season's league. There the cut keeps every row, `games` is the whole
  // schedule, and the qualifying bar (wpblQualifiers, which scales with the games) is a career's.
  // The stored seasons are one year each, so every season is summed from the box-score lines.
  // Which boards take it, the slice and the cut is one table (axes.ts, `BOARD_CONTROLS`).
  const controls = controlsOn(source, mode, side)
  const boardTakesAll = controls.allSeasons
  const { season, all: everySeason, current, seasons, pick: pickSeason, cut, seasonGames: games } =
    useWpblSeason(allGames, { all: boardTakesAll })
  const multiSeason = seasons.length > 1
  // Seed from the shared session cache so swiping back to this tab (SwipeableViews
  // unmounts it on the way out) repaints instantly instead of flashing the spinner.
  const [roster, setPlayers] = useState<WpblPlayer[]>(() => getCachedWpblAllPlayers() ?? [])
  const [allLines, setLines] = useState<{ batting: WpblBattingLine[]; pitching: WpblPitchingLine[] }>(
    () => getCachedWpblAllLines() ?? { batting: [], pitching: [] })
  const lines = useMemo(
    () => ({ batting: cut(allLines.batting), pitching: cut(allLines.pitching) }), [allLines, cut])
  // Whether each read has answered. The lines are read only when something on screen needs them:
  // see `wantLines` below.
  const [playersIn, setPlayersIn] = useState(() => getCachedWpblAllPlayers() != null)
  const [linesIn, setLinesIn] = useState(() => getCachedWpblAllLines() != null)
  // EVERY PLAYER'S SEASON, STORED (derive/playerSeasons.ts): the Players and Leaders boards and the
  // Overall side are built from these rows whenever they describe the inputs as they stand, and the
  // box-score lines and the play log are then never read for them. When they do not (a game went
  // final or a play was corrected since the job last ran), everything below reads and builds
  // exactly as it did before the table existed. Held with the season it was read for, like the play
  // log, so a year picked from the menu reads its own.
  const [storedRead, setStoredRead] = useState(() => ({ season, read: season == null ? null : getCachedWpblPlayerSeasons(season) }))
  const storedHere = storedRead.season === season ? storedRead.read : null
  useEffect(() => {
    if (season == null) return
    let cancelled = false
    fetchWpblPlayerSeasons(season).then(r => { if (!cancelled) setStoredRead({ season, read: r }) })
    return () => { cancelled = true }
  }, [season])
  const storedCurrent = !!storedHere?.current
  // Settled once the read has answered either way; until then neither heavy read is started.
  const storedSettled = season == null || storedHere != null
  // THE BOARDS' PLAYERS CARRY THEIR TEAM FOR THE SEASON ON SCREEN, not the roster's: `team_id` on a
  // roster row is where a player is now, and the offseason moves it (`seasonClubs` in stats.ts).
  // Off the stored rows when they describe the year, which is when the lines are never read, else
  // off the lines. Every team chip, label, portrait ring and chart color below reads it from here.
  const clubs = useMemo(() => (storedCurrent
    ? storedSeasonClubs(storedHere!.rows)
    : seasonClubs(lines.batting, lines.pitching, roster)), [storedCurrent, storedHere, lines, roster])
  const players = useMemo(() => withSeasonClubs(roster, clubs), [roster, clubs])
  const rosterById = useMemo(() => new Map(roster.map(p => [p.id, p])), [roster])
  // A row opens the player page, which is about now: hand it the roster's record, not the relabeled one.
  const openPlayer = useCallback((p: WpblPlayer) => onOpenPlayer(rosterById.get(p.id) ?? p), [onOpenPlayer, rosterById])
  const stored = useMemo(
    () => (storedCurrent && playersIn ? viewPlayerSeasons(storedHere!.rows, players) : null),
    [storedCurrent, storedHere, playersIn, players])
  // Null until it lands. Read on mount but never awaited by the table: only the Fielding side
  // draws it, and the most-read tab's first paint should not wait on a side most visits never open.
  const [allFielding, setFielding] = useState<WpblFieldingLine[] | null>(() => getCachedWpblAllFielding())
  const fielding = useMemo(() => (allFielding ? cut(allFielding) : null), [allFielding, cut])
  // THE FIND BOARD'S QUESTION, seeded from the address bar exactly once, like the axes above.
  // `scope` is NOT held in here: the season slice is a control the whole tab shares (the chips
  // in the bar, the sheet on a phone), and duplicating it would give the board two answers to
  // one question. It is folded in where the query is used instead.
  const [findQuery, setFindQuery] = useState<Omit<FinderQuery, 'scope'>>(() => ({
    conditions: decodeFinderQuery(
      fromUrl.find ?? null,
      fromUrl.side === 'pitching' || fromUrl.side === 'fielding' ? fromUrl.side
        : !fromUrl.side && seedAxes.side === 'pitching' ? 'pitching' : 'hitting',
    ),
    per: decodeFinderPer(fromUrl.find ?? null),
    byClub: decodeFinderByClub(fromUrl.find ?? null),
    ...decodeFinderCuts(fromUrl.find ?? null),
    teamId: fromUrl.findTeam || null,
    oppId: fromUrl.findOpp || null,
    venue: fromUrl.findVenue ?? 'any',
    batterId: fromUrl.findBatter || null,
    pitcherId: fromUrl.findPitcher || null,
    playerId: fromUrl.findPlayer || null,
  }))
  // Matched to a team once the teams load (below): a link's `?team=` is the team's id in lower case.
  // Not on a Charts link, whose `team` and `who` are the chart's own (chartsClub below).
  const [teamId, setTeamId] = useState<string | null>(() => (fromUrl.source === 'charts' ? null : fromUrl.team ?? null))
  // A position or role, from the address only (the search writes it): the board has no picker for
  // it, so it shows as a chip that removes it. See src/league/positionFilter.ts.
  const [pos, setPos] = useState<PositionFilter | null>(() => parsePositionFilter(fromUrl.pos))
  // The filter as this side takes it: "Starters" picked on Pitching is kept while Hitting is on screen,
  // where it means nothing, and applies again on the way back.
  const posOn = positionOnSide(pos, side)
  // One row and one integer (see fetchWpblTrackedGameCount), read so the chip row can decide
  // whether Tracked is worth offering without loading the board to find out. Null
  // until it answers, and null means "do not offer": showing the chip and then discovering it
  // has two games in it is the outcome being avoided.
  // Phones get the ranked list; the grid is the reader's choice, shared with Find (src/ui/fullTable.ts).
  const [fullTable, setFullTable] = useFullTable()
  const [expanded, setExpanded] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const stuckMarkRef = useRef<HTMLDivElement>(null)
  const [barStuck, setBarStuck] = useState(false)
  // The phone's one sheet, open on its Sort or its Filter tab.
  const [sheetOpen, setSheetOpen] = useState<null | 'sort' | 'filter'>(null)
  const [trackedGames, setTrackedGames] = useState<number | null>(null)
  useEffect(() => {
    let cancelled = false
    fetchWpblTrackedGameCount().then(n => { if (!cancelled) setTrackedGames(n) }).catch(() => {})
    return () => { cancelled = true }
  }, [])
  // Is the control bar holding content under itself? Sticky gives no way to ask, so compare
  // the bar with a zero-height marker sitting immediately above it: the two tops agree until
  // the bar is pinned and the page has scrolled on without it. Cheaper than reading the
  // resolved `top` off the CSS variables on every scroll event, and it needs no threshold.
  //
  // A SIBLING MARKER, NOT THE BAR'S PARENT. Anything added above the bar inside the parent (the
  // page's <h1> is one) shifts the parent's top, so a parent comparison would be true at rest and
  // the bar would wear its pinned edge on a page nobody had scrolled.
  useEffect(() => {
    const onScroll = () => {
      const el = barRef.current
      const mark = stuckMarkRef.current
      if (!el || !mark) return
      setBarStuck(el.getBoundingClientRect().top > mark.getBoundingClientRect().top + 0.5)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  /**
   * WHICH SLICE OF THE SEASON THE BOARDS SHOW.
   *
   * DEFAULT IS REGULAR, EVEN DURING THE POSTSEASON, and that is the deliberate choice. "2026
   * stats" means the 30-game season everyone played; the bracket is 11 games at most and a
   * finalist plays 8. Defaulting to the postseason during it would open the section's
   * most-read tab on a leaderboard built from one or two games, where the rate-title
   * qualifier cannot activate and the top of every board is whoever went 2-for-3 last night.
   * The playoffs are worth having, as a slice a reader asks for.
   */
  const [scope, setScope] = useState<SeasonScope>(() => fromUrl.games ?? 'regular')
  // EACH PLAYER'S LAST N GAMES (derive/recent.ts), a further cut of the regular season. Held apart
  // from `scope` because only the Players and Leaders boards on Hitting and Pitching take it
  // (`BOARD_CONTROLS`); every other board keeps the regular season under it.
  const [recent, setRecent] = useState<RecentGames | null>(() => fromUrl.recent ?? null)
  const recentOkHere = controls.recent
  const recentN = recent != null && recentOkHere ? recent : null
  /** The one control's value and its setter: a cut, or a season slice. */
  const slice: SeasonScope | `last${RecentGames}` = recentN != null ? `last${recentN}` : scope
  const pickSlice = (v: string) => {
    const n = v === 'last5' ? 5 : v === 'last10' ? 10 : null
    setRecent(n)
    setScope(n != null ? 'regular' : v as SeasonScope)
  }

  /** Only offer the switch once there is a postseason to switch to. */
  const hasPostseason = useMemo(
    () => games.some(g => isPostseasonGame(g) && g.status === 'final'), [games])
  // A postseason that has not started yet must not strand a reader on an empty board if the
  // scope was set from a previous session or a re-render.
  //
  // ONLY ONCE THERE ARE GAMES TO ASK. Before they load, every season looks like one with no
  // postseason, and a `?games=post` link would be reset to the regular season on its way in.
  useEffect(() => { if (games.length && !hasPostseason && scope !== 'regular') setScope('regular') }, [games.length, hasPostseason, scope])

  const qual = useMemo(() => (recentN != null ? recentQualifiers(recentN) : wpblQualifiers(teams, games, scope)), [teams, games, scope, recentN])
  // Games that have actually been played, which is what the tracked count has to be a share
  // of: measured against the 30-game schedule instead, the bar could never be cleared in April.
  const showTracked = useMemo(
    () => trackedGames != null && trackingWorthShowing(trackedGames, games.filter(g => g.status === 'final').length),
    [trackedGames, games])
  useEffect(() => {
    // Any route onto a newly shipped board retires its dot, not just a tap on the chip: a
    // ?board= link and the back button both land here without going through selectBoard.
    onBoardSeen?.(source)
  }, [source, onBoardSeen])
  const trackedOffered = showTracked
  // The position each player has actually been playing, for the leaderboard sublabels.
  const positionIndex = useMemo(
    () => (stored ? stored.positions : buildPositionIndex(lines.batting, games)), [stored, lines.batting, games])
  const [qualified, setQualified] = useState(() => (fromUrl.source === 'charts' || !fromUrl.everyone) && qual.active)
  // NEXT SEASON'S ROSTERS, ON LAST SEASON'S PLAYERS BOARD (Nov 24, 2026): a team's 2027 roster, or a
  // status ("Draft eligible" is the draft pool), from the same `rosterStatuses` the player card and
  // the Rosters page read. Offered by the calendar and the schedule alone (`rosterFilterOffered`),
  // so the control is in the bar from the first paint and only its choices wait on the moves. The
  // state outlives a board or season that does not offer it, and applies only where it is offered.
  const [rosterNow] = useState(() => Date.now())
  const [rosterCut, setRosterCut] = useState<RosterFilter | null>(() => parseRosterFilter(fromUrl.roster))
  const rosterOffered = source === 'season' && mode === 'players'
    && rosterFilterOffered(everySeason ? null : season, current, rosterNow)
  const rosterOn = rosterOffered ? rosterCut : null
  const rosterMoves = useWpblRosterMoves(rosterOffered)
  const rosterMap = useMemo(() => (rosterMoves ? rosterStatuses(rosterMoves, rosterNow) : null), [rosterMoves, rosterNow])
  // The Charts board's Qualified and team chips. Their own state, not `qualified` and `teamId`:
  // a chart's team is a highlight over the whole league rather than a filter on the rows. Read from
  // the address only when it names Charts, where the writer below puts them.
  const chartsLink = fromUrl.source === 'charts'
  const [chartsEveryone, setChartsEveryone] = useState(() => chartsLink && !!fromUrl.everyone)
  const [chartsClub, setChartsClub] = useState<string | null>(() => (chartsLink ? fromUrl.team ?? null : null))
  const chartFilters = useMemo<ChartFilters>(() => ({
    everyone: chartsEveryone, setEveryone: setChartsEveryone, club: chartsClub, setClub: setChartsClub,
  }), [chartsEveryone, chartsClub])
  // `defaultSort` validates the key it is handed and falls back to the board's own default, so
  // a stale or hand-edited ?sort= lands on a sensible column rather than an empty sort.
  // A link that names a view and no sort (`?cols=situational`) opens on that view's own headline:
  // the side's would not be in it, and the board would fall back to Standard to show it.
  const openSort = fromUrl.sortKey ?? focus?.sortKey
    ?? (fromUrl.view && !inView(side, fromUrl.view, defaultSort(side).key) ? viewHead(side, fromUrl.view) : undefined)
  const [sortKey, setSortKey] = useState(() => defaultSort(side, openSort).key)
  const [sortAsc, setSortAsc] = useState(() => fromUrl.sortAsc ?? defaultSort(side, openSort).asc)
  // On the address as `cols=advanced` (or `relief`, `situational`), and it follows the sort as well:
  // a link sorted by wRC+ opens on Advanced because that is the only view with wRC+ in it.
  const [view, setView] = useState<View>(() => viewFor(side, sortKey, fromUrl.view ?? 'standard'))
  // Whatever moved the sort (the Rank by sheet, a link, a side switch), the sorted column has to
  // be on screen, or the board is ranked by a number nobody can see.
  useEffect(() => { setView(v => viewFor(side, sortKey, v)) }, [side, sortKey])
  // The other direction: a reader choosing a view whose columns do not include the sort. Re-sort
  // on that side's headline stat, which both views carry, rather than bouncing them back.
  const switchView = (v: View) => {
    if (v === view) return
    setView(v)
    if (!inView(side, v, sortKey)) {
      const head = defaultSort(side)
      const to = viewHead(side, v)
      const next = inView(side, v, head.key) || !to ? head : defaultSort(side, to)
      setSortKey(next.key); setSortAsc(next.asc)
    }
  }  // The Tracked view is one stored season's (axes.ts): a reader on it who picks All seasons or a
  // last-games cut lands on Standard, sorted by the side's headline, rather than on a table of dashes.
  const trackedOff = trackedOffHint(everySeason, recentN != null)
  useEffect(() => {
    if (!trackedOff || view !== 'tracked') return
    setView('standard')
    const head = defaultSort(side)
    setSortKey(head.key); setSortAsc(head.asc)
  }, [trackedOff, view, side])
  // LEADERS' OWN VIEW, Standard or Tracked (`cols=tracked`): the Players board's view follows its sort,
  // and Leaders has no sort, so it keeps its own. Held across Overall, which has no Tracked cards, and
  // across a slice the stored rows cannot answer, each of which draws Standard until it is left.
  const [leadersViewPick, setLeadersView] = useState<LeaderView>(
    () => ((fromUrl.source ?? 'leaders') === 'leaders' && fromUrl.view === 'tracked' ? 'tracked' : 'standard'))
  const leadersView: LeaderView = side !== 'overall' && !trackedOff ? leadersViewPick : 'standard'
  // BESTS' GRAIN, Game or the side's tracked event (`cols=pitch` / `cols=ball`): held here, as Leaders'
  // view is, so the address carries it and a trip to another board comes back to it.
  const [bestsGrain, setBestsGrain] = useState<BestsGrain>(
    () => (fromUrl.source === 'bests' && fromUrl.bestsGrain === 'tracked' ? 'tracked' : 'game'))


  // ── What board is being read ─────────────────────────────────────────────────
  // Stats is the most-opened tab in the section, and a path count cannot tell its boards apart,
  // so each board change is logged. Imperatively, at each place the board changes, rather than
  // from an effect on the axes, because the useful part is *why* it changed and only the caller
  // knows that.
  type BoardVia = 'open' | 'return' | 'link' | 'side' | 'source' | 'mode'
  const logBoard = (via: BoardVia, next?: { side?: Side; source?: Source; mode?: Mode }) =>
    track(EVENTS.WPBL_STATS_BOARD, {
      side:   next?.side   ?? side,
      source: next?.source ?? source,
      mode:   next?.mode   ?? mode,
      via,
    })
  // Set by the focus effect, consumed by the arrival effect below. A leader-card jump makes
  // this pane active AND re-seeds it in the same commit; both effects run, and without the
  // handoff the one visit would be logged twice, once per reason.
  const linkLogged = useRef(false)
  // The player a rank on their card came here for. Held WITH the board it was asked on and drawn
  // only while that board is still showing, so the reader's own next sort or side switch drops it
  // without anything having to remember to clear it.
  const [picked, setPicked] = useState<{ id: string; side: string; sortKey: string } | null>(null)

  // Re-focus the table whenever another surface sends us here. Keyed on `token`, NOT on the
  // group/column values: this panel stays mounted once visited, so seeding state at mount is
  // not enough (a second jump would be a no-op), while reacting to the values alone would
  // fight the reader's own sorting on every unrelated re-render. A token bump means "the
  // reader just asked for this view" and nothing else does.
  const requested = focus?.token ?? 0
  useEffect(() => {
    if (!focus || requested === 0) return
    const axes = axesOf(focus.group)
    // A link names Hitting or Pitching or no side at all, and every one of them leaves Fielding:
    // a side-less link (Tracked, Run value) lands on the switch's last side, not a hidden switch.
    const linkSide: BallSide = axes.side === 'pitching' || axes.side === 'hitting' ? axes.side : ballSide
    setSide(linkSide); setBallSide(linkSide); setChosenSide(linkSide)
    setSource(axes.source)
    // A link can also ask for the teams board, for the player board already narrowed to one
    // team, or for the qualified filter off: the states the team page links into. All three
    // are left alone when the link doesn't mention them, so an ordinary jump is unaffected.
    if (focus.mode) setMode(focus.mode)
    if (focus.teamId !== undefined) setTeamId(focus.teamId)
    if (focus.qualified !== undefined) setQualified(focus.qualified)
    // A jump never carries the 2027 cut, and one left on from earlier would hide most of the
    // players the jump was made to show.
    setRosterCut(null)
    // The card's ranks are regular-season ranks, so the board they open is too.
    if (focus.playerId) { setScope('regular'); setRecent(null) }
    linkLogged.current = true
    logBoard('link', { side: axes.side, source: axes.source, mode: focus.mode })
    if (axes.source !== 'season') return // the boards with no columns have nothing to sort
    // A tracking link (Home's banner, an old ?view=tracking) is the Players board's Tracked view,
    // on the side the reader had, sorted by that view's headline.
    const tracking = focus.group === 'tracking'
    if (tracking) { setMode('players'); setView('tracked') }
    const sortSide: Side = axes.side ?? (tracking ? linkSide : 'hitting')
    const next = defaultSort(sortSide, focus.sortKey ?? (tracking ? viewHead(sortSide, 'tracked') : undefined))
    setSortKey(next.key)
    setSortAsc(next.asc)
    setPicked(focus.playerId ? { id: focus.playerId, side: axes.side ?? 'hitting', sortKey: next.key } : null)
    // Once per jump: `requested` is the jump's token, and `focus` arrives with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requested])

  // Arriving at the tab: the first time counts as an open, every later one as a return. Both
  // report the board that was showing on arrival, which is the number that makes "boards read"
  // comparable to "tab views" without inferring the second from the first in SQL. Note the
  // board a return lands on is the default one, not the board that reader left: the unmount
  // takes the axes with it.
  useEffect(() => {
    if (!active) return
    if (linkLogged.current) { linkLogged.current = false; statsOpened = true; return }
    logBoard(statsOpened ? 'return' : 'open')
    statsOpened = true
    // On arriving at the tab only; logBoard reads the board showing at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  // Revalidate on mount, but skip the DB round trip entirely when the shared cache is
  // still fresh, so a quick swipe out and back is instant and silent. Box scores move
  // as games are played, so a stale cache (or a live game) still refreshes in the
  // background without gating the already-painted table behind the spinner.
  useEffect(() => {
    let cancelled = false
    fetchWpblAllPlayers().then(p => { if (!cancelled) { setPlayers(p); setPlayersIn(true) } })
    return () => { cancelled = true }
  }, [])
  // THE BOX-SCORE LINES, ONLY WHEN SOMETHING NEEDS THEM: a board the stored seasons do not cover
  // (Teams, Fielding, Bests, Find, the Analysis boards), or stored seasons that are not current.
  const boardNeedsLines = side === 'fielding' || (source === 'season' && mode === 'teams')
    || (source !== 'season' && source !== 'leaders' && source !== 'charts') || recentN != null
  const wantLines = boardNeedsLines || (storedSettled && !storedCurrent)
  useEffect(() => {
    if (!wantLines) return
    const STATS_STALE_MS = 30_000
    if (linesIn && wpblStatsCacheAgeMs() < STATS_STALE_MS) return
    let cancelled = false
    fetchWpblAllLines().then(l => { if (!cancelled) { setLines(l); setLinesIn(true) } })
    return () => { cancelled = true }
  }, [wantLines, linesIn])
  // The board the tab OPENED on waits for its own reads under the tab's skeleton, as it always has.
  // A board picked later that needs the lines shows its own spinner instead, below a control bar
  // that stays where it is.
  const [openedNeedingLines] = useState(boardNeedsLines)
  const loading = !playersIn || (!linesIn && (!stored || openedNeedingLines))
  useEffect(() => {
    let cancelled = false
    // An empty array rather than null on failure, so the side says "No stats yet" instead of
    // spinning for the rest of the visit.
    fetchWpblAllFielding().then(f => { if (!cancelled) setFielding(f) })
      .catch(() => { if (!cancelled) setFielding(prev => prev ?? []) })
    return () => { cancelled = true }
  }, [])

  // wOBA's and FIP's weights come from the league's run-expectancy table. Read as one priced row
  // (derive/runEnvironment.ts) when it describes the schedule this reader holds, and only
  // otherwise from the play log, the section's slowest read, which this board otherwise never
  // touches: after a game goes final and before the hourly job has priced it, or while a game is
  // live. Never awaited by the table either way; until the weights land those columns read as a
  // dash. The Run value board shares the play cache, so a reader who has been there pays nothing.
  const [runEnv, setRunEnv] = useState(() => getCachedWpblRunEnvironment())
  const [runEnvAsked, setRunEnvAsked] = useState(() => getCachedWpblRunEnvironment() != null)
  useEffect(() => {
    let cancelled = false
    fetchWpblRunEnvironment().then(e => { if (!cancelled) { setRunEnv(e); setRunEnvAsked(true) } })
    return () => { cancelled = true }
  }, [])
  const runEnvCurrent = runEnvironmentCurrent(runEnv, games)
  // Held with the season it was read for, since the read is one season's (fetchWpblPlayLog): a
  // year picked from the menu leaves this behind, `needPlays` turns true and the effect reads it.
  const [rvRead, setRvRead] = useState(() => ({ season, plays: getCachedWpblAllRunValuePlays(season) }))
  const allRvPlays = rvRead.season === season ? rvRead.plays : null
  const rvPlays = useMemo(() => (allRvPlays ? cut(allRvPlays) : null), [allRvPlays, cut])
  // Overall is built from the play log itself, so it asks whatever the priced row says. Neither is
  // asked while the stored seasons may yet answer both.
  // Never over every season: the run values are fit to one season's league, so Overall does not
  // take that pick, and Fielding's play-log columns (range, throw-outs) dash there.
  // The Advanced view's batted-ball shares (GB%, LD%, FB%, PU%) are counted off the plays too, so on
  // the lines path it reads them as well; the stored rows carry the counts.
  // A team's Situational row is the one play-log count no stored row carries (the rows are players'),
  // so the Teams board reads the plays for it whatever the stored seasons say.
  const teamPlays = source === 'season' && mode === 'teams' && view === 'situational'
  const needPlays = !everySeason && !rvPlays && storedSettled && (teamPlays || ((!storedCurrent || recentN != null)
    && ((runEnvAsked && !runEnvCurrent) || side === 'overall' || side === 'fielding' || (view !== 'standard' && view !== 'tracked')
      || (source === 'charts' && side === 'pitching'))))
  useEffect(() => {
    if (!needPlays) return
    let cancelled = false
    // An empty log on failure, so Overall says "No stats yet" rather than holding its skeleton.
    // The weighted columns read an empty log as no weights, and dash, as they did before.
    fetchWpblAllRunValuePlays(season).then(p => { if (!cancelled) setRvRead({ season, plays: p }) })
      .catch(() => { if (!cancelled) setRvRead(prev => (prev.season === season && prev.plays ? prev : { season, plays: [] })) })
    return () => { cancelled = true }
  }, [needPlays, season])
  // FIP's weights come from the same pass, and so dash until it lands, rather than falling back
  // to MLB's: a column whose numbers change under the reader once the plays arrive would be
  // worse than one that fills in.
  const rvValues = useMemo(() => {
    if (runEnvCurrent || !rvPlays || rvPlays.length === 0) return null
    return playRunValues(rvPlays, games, buildRunExpectancy(rvPlays, games))
  }, [runEnvCurrent, rvPlays, games])
  const wWeights = useMemo(
    () => (stored ? stored.weights.woba : runEnvCurrent ? runEnv!.woba_weights : rvValues ? wobaWeights(rvValues) : null),
    [stored, runEnvCurrent, runEnv, rvValues])
  const fWeights = useMemo(
    () => (stored ? stored.weights.fip : runEnvCurrent ? runEnv!.fip_weights : rvValues ? fipWeights(rvValues) : null),
    [stored, runEnvCurrent, runEnv, rvValues])

  // The Overall side's rows, over the slice showing. Built only once the side is asked for: it walks
  // the season's plays five times over, which is nothing beside the read, but there is no reason to
  // do it for a reader who never leaves Hitting. The playoffs are priced at the regular season's
  // rates (derive/playerValue.ts), so Playoffs and Both read in the season's units.
  const valueSeasons = useMemo(
    () => (stored ? stored.value(scope)
      : (side === 'overall' || side === 'fielding' || view === 'winprob') && rvPlays ? playerValueSeasons(rvPlays, games, players, lines, scope).seasons : null),
    [stored, side, view, rvPlays, games, players, lines, scope])
  // What the Fielding side reads from the plays: throw-outs per catcher, double plays per team. An
  // empty log is not an answer, so those cells dash rather than print a confident zero.
  const rngBy = useMemo(
    () => (valueSeasons && valueSeasons.length > 0 ? new Map(valueSeasons.map(s => [s.player.id, s.totals.rng])) : null),
    [valueSeasons])
  const armCs = useMemo(
    () => (valueSeasons && valueSeasons.length > 0 ? new Map(valueSeasons.map(s => [s.player.id, s.totals.armCs])) : null),
    [valueSeasons])
  // Inn: a stored row from before version 8 carries no `fieldOuts`, and is never read (the version
  // check), so an empty map here means the plays are to hand and nobody played the field.
  const fieldOutsBy = useMemo(
    () => (valueSeasons && valueSeasons.length > 0 ? new Map(valueSeasons.map(s => [s.player.id, s.totals.fieldOuts ?? {}])) : null),
    [valueSeasons])
  const teamDp = useMemo(
    () => (side !== 'fielding' ? null : stored ? stored.teamDp(scope) : rvPlays?.length ? teamDoublePlays(rvPlays, games, scope) : null),
    [side, stored, rvPlays, games, scope])

  // Every player's season on the slice showing, and the league's line over it: the stored rows when
  // current, else summed from the lines. The same totals either way (derive/playerSeasons.ts).
  // What the job counts off the play log (batted balls, the pitch mix, inherited runners), laid on
  // here the way the job lays it on (derive/playCounts.ts); null until the plays land, which leaves
  // those columns dashed rather than at 0%.
  const counts = useMemo(
    () => (stored || !rvPlays?.length ? null : playCountsBy(rvPlays, games, scope)),
    [stored, rvPlays, games, scope])
  // Each team's plate appearances with runners on, for the Teams board's Situational view.
  const teamSitu = useMemo(
    () => (teamPlays && side === 'hitting' && rvPlays?.length ? situationalCounts(rvPlays, games, scope).team : null),
    [teamPlays, side, rvPlays, games, scope])
  // A last-N cut: each player's own last N games, from the lines and the plays whatever the stored rows say.
  const recentKeep = useMemo(() => (recentN == null ? null : {
    batting: recentGameIds(lines.batting, games, recentN), pitching: recentGameIds(lines.pitching, games, recentN),
  }), [recentN, lines, games])
  const recentCounts = useMemo(
    () => (recentKeep && rvPlays?.length ? playCountsBy(rvPlays, games, 'regular', recentKeep) : null),
    [recentKeep, rvPlays, games])
  const recentSeasons = useMemo(() => {
    if (!recentKeep) return null
    const lay = <T extends { totals: WpblBattingTotals | WpblPitchingTotals; player: WpblPlayer }>(s: T, side: 'batting' | 'pitching'): T =>
      (recentCounts ? { ...s, totals: withPlayCounts(s.totals, recentCounts, side, s.player.id) } : s)
    return {
      batting: aggregateBatting(players, recentLines(lines.batting, recentKeep.batting), games, 'regular').map(s => lay(s, 'batting')),
      pitching: aggregatePitching(players, recentLines(lines.pitching, recentKeep.pitching), games, 'regular').map(s => lay(s, 'pitching')),
    }
  }, [recentKeep, recentCounts, players, lines, games])
  const batSeasons = useMemo(
    () => (recentSeasons ? recentSeasons.batting : stored ? stored.batting(scope) : aggregateBatting(players, lines.batting, games, scope)
      .map(s => (counts ? { ...s, totals: withPlayCounts(s.totals, counts, 'batting', s.player.id) } : s))),
    [recentSeasons, stored, players, lines.batting, games, scope, counts])
  const pitSeasons = useMemo(
    () => (recentSeasons ? recentSeasons.pitching : stored ? stored.pitching(scope) : aggregatePitching(players, lines.pitching, games, scope)
      .map(s => (counts ? { ...s, totals: withPlayCounts(s.totals, counts, 'pitching', s.player.id) } : s))),
    [recentSeasons, stored, players, lines.pitching, games, scope, counts])
  const league = useMemo(() => {
    if (stored) return stored.league(scope)
    const l = leagueLine(lines.batting, lines.pitching, games, scope)
    return counts
      ? { batting: withPlayCounts(l.batting, counts, 'batting', null), pitching: withPlayCounts(l.pitching, counts, 'pitching', null) }
      : l
  }, [stored, lines.batting, lines.pitching, games, scope, counts])
  // The Charts board plots the slice the bar shows, as the tables do (Dec 7, 2026; it was the
  // regular season whatever the chips said, under chips drawn disabled). It opens on the regular
  // season like every board, and its qualifying bar follows the slice, so a playoff chart is not
  // one dot per pitcher who threw an inning. From the stored rows when current, like everything
  // above, so the board reads nothing the tables have not.
  // On the lines path the play-log counts (Whiff% for Strike% vs Whiff%) are laid on as the tables
  // lay them, over the same slice; until the plays land those dots are simply not drawn.
  const chartCounts = useMemo(
    () => (source !== 'charts' || stored || !rvPlays?.length ? null : playCountsBy(rvPlays, games, scope)),
    [source, stored, rvPlays, games, scope])
  const chartInputs = useMemo<ChartInputs | null>(() => {
    if (source !== 'charts' || (!stored && !linesIn)) return null
    if (stored) return { batting: stored.batting(scope), pitching: stored.pitching(scope), league: stored.league(scope), fWeights }
    const lay = <T extends WpblBattingTotals | WpblPitchingTotals>(t: T, side: 'batting' | 'pitching', id: string | null) =>
      (chartCounts ? withPlayCounts(t, chartCounts, side, id) : t)
    const league = leagueLine(lines.batting, lines.pitching, games, scope)
    return {
      batting: aggregateBatting(players, lines.batting, games, scope).map(s => ({ ...s, totals: lay(s.totals, 'batting', s.player.id) })),
      pitching: aggregatePitching(players, lines.pitching, games, scope).map(s => ({ ...s, totals: lay(s.totals, 'pitching', s.player.id) })),
      league: { batting: lay(league.batting, 'batting', null), pitching: lay(league.pitching, 'pitching', null) },
      fWeights,
    }
  }, [source, stored, linesIn, players, lines, games, fWeights, chartCounts, scope])

  // THE TRACKED VIEW'S FIGURES: every player's and team's stored row for the season and slice
  // showing, read only once the view is asked for, one read for Players and Teams alike. Held with
  // the key it was read for, so a season or slice switch dashes the columns until its own rows land
  // rather than showing the last ones.
  const trackedKey = ((view === 'tracked' && source === 'season') || (leadersView === 'tracked' && source === 'leaders'))
    && !trackedOff && season != null ? `${season}:${scope}` : null
  const [trackedRead, setTrackedRead] = useState<{ key: string; read: WpblTrackedBoardRead } | null>(() => {
    const read = trackedKey && season != null ? getCachedWpblTrackedBoard(season, scope) : null
    return trackedKey && read ? { key: trackedKey, read } : null
  })
  useEffect(() => {
    if (!trackedKey || season == null) return
    let cancelled = false
    fetchWpblTrackedBoard(season, scope).then(read => { if (!cancelled) setTrackedRead({ key: trackedKey, read }) })
    return () => { cancelled = true }
  }, [trackedKey, season, scope])
  const trackedBy = useMemo(() => {
    if (!trackedRead || trackedRead.key !== trackedKey || !trackedRead.read.current) return null
    const by: Record<TrackedRowRole, Map<string, Map<string, TrackedStat>>> = {
      hitting: new Map(), pitching: new Map(), fielding: new Map(), team_hitting: new Map(), team_pitching: new Map(),
    }
    for (const r of trackedRead.read.rows) by[r.role]?.set(r.player_id, new Map(r.stats.map(st => [st.key, st])))
    return by
  }, [trackedRead, trackedKey])
  const { units } = useUnits()

  // The hitting and pitching columns, the league-relative ones included (OPS+, wOBA, wRC+, ERA+,
  // FIP and the reader's K and HR rates), are built in statColumns.ts, where the search box builds
  // the same ones to name a leader. The baseline is the same slice as the rows it ranks.
  const hitCols = useMemo<Col<WpblBattingTotals>[]>(() => {
    const cols: Col<WpblBattingTotals>[] = [...hittingColumns({ league, wWeights, fWeights, fmtEra, eraBasis }), ...trackedColumns<WpblBattingTotals>('hitting', units)]
    // Team rows only. Player LOB isn't reported by the feed, so on the player board this
    // column would be a solid stripe of dashes pretending to be a stat.
    if (mode === 'teams') {
      cols.splice(cols.findIndex(c => c.key === 'g'), 0, {
        key: 'lob', label: 'LOB',
        value: t => t.lob,
        // Never the default `String(v ?? 0)`: an unreported LOB must read as "unknown",
        // not as "nobody was left on".
        display: t => (t.lob == null ? '—' : String(t.lob)),
      })
    }
    return cols
  }, [league, mode, wWeights, fWeights, fmtEra, eraBasis, units])
  const pitCols = useMemo<Col<WpblPitchingTotals>[]>(
    () => [...pitchingColumns({ league, wWeights, fWeights, fmtEra, eraBasis }), ...trackedColumns<WpblPitchingTotals>('pitching', units)],
    [league, wWeights, fWeights, fmtEra, eraBasis, units])

  const fldCols = useMemo(() => (mode === 'teams' ? withEraBasis(FLD_TEAM_COLS, fmtEra)
    : [...withEraBasis(FLD_COLS, fmtEra), ...trackedColumns('fielding', units)]), [mode, fmtEra, units])
  const sideCols = useMemo(() => (side === 'hitting' ? hitCols : side === 'fielding' ? fldCols : side === 'overall' ? OVR_COLS : pitCols) as Col<Totals>[],
    [side, hitCols, pitCols, fldCols])
  // A team's record leads the Teams board on every side (TEAM_RECORD_COLS), and sorts like any column.
  const cols = useMemo(() => (mode === 'teams' ? [...TEAM_RECORD_COLS as Col<Totals>[], ...sideCols] : sideCols), [mode, sideCols])
  const activeCol = cols.find(c => c.key === sortKey) ?? cols[0]
  // Four rows: the section's screen-tall floor comes off while this board is up. See the hook.
  useShortStatsPage(active && source === 'season' && mode === 'teams')
  const teamById = useMemo(() => new Map(teams.map(t => [t.id, t])), [teams])
  // A link's `?team=` is lower case and may name no team at all (a hand-edited or stale link).
  // Matched once the teams are in, and dropped if nothing matches: a filter on a team that is not
  // there would show an empty board with nothing on it to say why.
  useEffect(() => {
    if (!teamId || !teams.length || teamById.has(teamId)) return
    setTeamId(teams.find(t => t.id.toLowerCase() === teamId.toLowerCase())?.id ?? null)
  }, [teamId, teams, teamById])
  useEffect(() => {
    if (!chartsClub || !teams.length || teamById.has(chartsClub)) return
    setChartsClub(teams.find(t => t.id.toLowerCase() === chartsClub.toLowerCase())?.id ?? null)
  }, [chartsClub, teams, teamById])

  // On phones the sorted column is pinned right after the name (a second frozen column) so
  // rank → name → its ranking value are always adjacent and the table can rest at its
  // natural left (G, AB, R, H…). Wide screens keep the plain single-scroll table.
  const pinActive = isNarrow
  // Teams mode only narrows on a phone; a wide screen has room for the full team name.
  const teamsNarrow = pinActive && mode === 'teams'
  const nameW = teamsNarrow ? TEAM_NAME_W : NAME_W
  const nameInnerMax = teamsNarrow ? TEAM_NAME_INNER_MAX : NAME_INNER_MAX
  // The record first in both views; `orderForView` would file keys it does not know under Standard's end.
  const tableView = mode === 'teams' && !viewsFor(side, 'teams').includes(view) ? 'standard' : view
  const viewCols = mode === 'teams'
    // A team's pitching W and L are its record again, so W-L stands for them.
    ? [...cols.filter(c => TEAM_RECORD_KEYS.has(c.key)), ...orderForView(side, tableView, sideCols).filter(c => side !== 'pitching' || (c.key !== 'w' && c.key !== 'l'))]
    : orderForView(side, view, cols)
  const hasViews = viewsFor(side, mode).length > 1
  const scrollCols = pinActive ? phoneOrder(side, tableView, viewCols).filter(c => c.key !== activeCol.key) : viewCols
  // The sort sheet's stats, under the name of the view that shows each, the one on screen first and
  // the rest in the switch's order; a stat in two views (the slash line) is listed in the first. Any
  // column no view names joins the first group, so nothing sortable drops out of the sheet.
  // Built only while the sheet is open, so not worth a memo.
  const sortGroups = () => {
    const labels = new Map(viewOptions(side, mode).map(o => [o.value, o.label]))
    const views = viewsFor(side, mode)
    const seen = new Set<string>()
    const groups = [tableView, ...views.filter(v => v !== tableView)].map(v => {
      const list = (v === tableView ? viewCols : orderForView(side, v, sideCols)).filter(c => !seen.has(c.key))
      for (const c of list) seen.add(c.key)
      return { title: labels.get(v) ?? 'Stats', cols: list }
    })
    groups[0].cols.push(...cols.filter(c => !seen.has(c.key)))
    return groups.filter(g => g.cols.length > 0)
  }

  // Flipping sides re-sorts on that side's headline stat. Safe to do even while the tracked
  // boards are showing: it leaves the table sorted sensibly for when the reader switches back.
  const switchSide = (s: Side, log = true) => {
    if (log && s !== side) logBoard('side', { side: s })
    // Only the reader's own press is a choice; a board moving the switch for them (log off) is not.
    if (log) setChosenSide(s)
    setSide(s)
    if (s === 'hitting' || s === 'pitching') setBallSide(s)
    const next = defaultSort(s)
    setSortKey(next.key); setSortAsc(next.asc)
    // The Find board's conditions are keyed to one side's fields: innings pitched and earned
    // runs are pitching-only, total bases and stolen bases hitting-only. Left alone, a
    // condition on a field the other side does not have survives the switch as a picker stuck
    // on a blank option and a query that silently matches nothing, which reads as a broken
    // board rather than as a stat that does not apply. Drop those on the switch; a shared field
    // (strikeouts, home runs, walks) stays and changes sense with the side.
    setFindQuery(prev => {
      const valid = new Set(finderFields(s === 'overall' ? 'hitting' : s, prev.per).map(f => f.key))
      const conditions = prev.conditions.filter(c => valid.has(c.field))
      return conditions.length === prev.conditions.length ? prev : { ...prev, conditions }
    })
  }
  // AN ADDRESS THE TAB IS MOVED TO, not only the one it mounted on. The league switch lands here
  // with the board and side MLB was showing (`/wpbl/stats?board=teams&side=pitching`, from
  // sectionSwitch.ts), and so do Back and Forward between two Stats entries. This view stays
  // mounted once visited, so without this it read `?board=` once and opened every later visit on
  // whatever board was last left, which is how the switch from MLB's Teams kept landing on
  // Leaders. An address with none of the board's own params says nothing and changes nothing:
  // a tap on the Stats tab from another WPBL tab arrives as a bare /wpbl/stats.
  const applyAddress = useRef<() => void>(() => {})
  applyAddress.current = () => {
    const sp = new URLSearchParams(window.location.search)
    if (!['board', 'side', 'sort', 'pos', 'roster', 'cols'].some(k => sp.has(k))) return
    const q = axesFromQuery()
    if (!q.source && !q.side && !q.sortKey && !sp.has('cols')) return
    // The writer leaves every default off, so a param that is absent IS the default.
    const nextSource = q.source ?? 'leaders'
    const nextSide: Side = q.side ?? defaultSide(nextSource, q.mode)
    setSource(nextSource)
    setMode(q.mode ?? 'players')
    setPos(parsePositionFilter(q.pos))
    setRosterCut(parseRosterFilter(q.roster))
    // THE FILTERS TOO, each absent param being its default. Until Dec 8, 2026 only the board, side,
    // sort and Find's question were applied here, so a search opened while Stats was up kept the
    // team the board already had: "queens whip leaders" drew the Firebells' pitchers under a row
    // that promised the Queens, and "best avg firebells" after a bare visit drew the whole league.
    if (nextSource === 'charts') {
      setChartsClub(q.team ?? null)
      setChartsEveryone(!!q.everyone)
    } else {
      setTeamId(q.team ?? null)
      setQualified(!q.everyone && qual.active)
    }
    setScope(q.games ?? 'regular')
    setRecent(q.recent ?? null)
    if (nextSide !== side) switchSide(nextSide, false)
    setChosenSide(nextSide)
    // After the switch, which re-sorts on the side's headline column: no `sort` is that column.
    const next = defaultSort(nextSide, q.sortKey)
    setSortKey(next.key); setSortAsc(q.sortAsc ?? next.asc)
    setView(viewFor(nextSide, next.key, q.view ?? 'standard'))
    if (nextSource === 'leaders') setLeadersView(q.view === 'tracked' ? 'tracked' : 'standard')
    // Find's question too, or a stat question typed into the search (src/finderSearch.ts) opened
    // the board still asking the previous one whenever Stats had been visited already, and Back
    // between two questions changed the address and nothing else. After the side switch, which
    // prunes conditions the new side lacks, so this lands whole.
    if (nextSource === 'find') {
      setFindQuery({
        conditions: decodeFinderQuery(q.find ?? null, nextSide === 'overall' ? 'hitting' : nextSide),
        per: decodeFinderPer(q.find ?? null),
        byClub: decodeFinderByClub(q.find ?? null),
        ...decodeFinderCuts(q.find ?? null),
        teamId: q.findTeam || null,
        oppId: q.findOpp || null,
        venue: q.findVenue ?? 'any',
        batterId: q.findBatter || null,
        pitcherId: q.findPitcher || null,
        playerId: q.findPlayer || null,
      })
    }
  }
  useEffect(() => {
    const onPop = () => applyAddress.current()
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // The two filters don't change which board is open, only what it shows, so they get their
  // own event rather than muddying the board counts. Both are here to answer one question
  // each: does a four-team league need a team filter, and does the qualified toggle earn
  // the space it takes on a phone.
  const filterTeam = (id: string | null) => {
    track(EVENTS.WPBL_STATS_FILTERED, { filter: 'team', on: id !== null, teamId: id, side })
    setTeamId(id)
  }
  const filterPos = (p: PositionFilter | null) => {
    track(EVENTS.WPBL_STATS_FILTERED, { filter: 'position', on: p !== null, pos: p, side })
    setPos(p)
  }
  const posChoices = positionOptions(side)
  const filterRoster = (value: string) => {
    const next = parseRosterFilter(value)
    track(EVENTS.WPBL_STATS_FILTERED, { filter: 'roster', on: next !== null, roster: value || null, side })
    setRosterCut(next)
  }
  const toggleQualified = () => {
    track(EVENTS.WPBL_STATS_FILTERED, { filter: 'qualified', on: !qualified, side })
    setQualified(q => !q)
  }
  // A heading is the sort control, so it has to be one for everybody: a tab stop, Enter or Space,
  // the sort state announced, and what the abbreviation stands for on hover. Kept a <th> rather than
  // wrapped in a button, so a screen reader still reads it as the column's header.
  const colNames = statNames(side, eraBasis)
  const headProps = (c: Col<Totals>) => ({
    tabIndex: 0,
    // The sorted column says which end is on top in words: the mark alone left a reversed sort on
    // a desktop to a caret flipping over (Dec 19, 2026). Highest or lowest rather than the sort
    // sheet's "Best first", which is wrong for a count no one wants the most of (GDP, a
    // pitcher's ER), where the leader order is still most first.
    title: c.key === sortKey ? `${colNames[c.key] ?? c.label} · ${sortAsc ? 'Lowest first' : 'Highest first'}` : colNames[c.key],
    'aria-sort': c.key === sortKey ? (sortAsc ? 'ascending' as const : 'descending' as const) : undefined,
    onClick: () => clickHeader(c),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); clickHeader(c) }
    },
  })
  const clickHeader = (c: Col<Totals>) => {
    // The column a reader sorts by is the stat they came for, which is the question the
    // frozen archive leaderboards will need answered. Only deliberate header taps are
    // logged: the re-sort switchSide does for them is a side effect of the board, not a choice.
    const asc = c.key === sortKey ? !sortAsc : (c.lowerBetter ?? false)
    track(EVENTS.WPBL_STATS_SORTED, { key: c.key, asc, side, mode })
    if (c.key === sortKey) setSortAsc(a => !a)
    else { setSortKey(c.key); setSortAsc(c.lowerBetter ?? false) }
  }

  // Picking from the sheet is a choice of STAT, never of direction: a menu that silently
  // reversed the list when you tapped the row already ticked would be a trap. Direction is its
  // own control below the stats, in the words a fan would use for it.
  const pickSort = (c: Col<Totals>) => {
    setSheetOpen(null)
    if (c.key === sortKey) return
    track(EVENTS.WPBL_STATS_SORTED, { key: c.key, asc: c.lowerBetter ?? false, side, mode })
    setSortKey(c.key)
    setSortAsc(c.lowerBetter ?? false)
  }
  // "Best first" is not a direction: for ERA and WHIP it is ascending and for everything else
  // it is descending. The column already knows which, so the reader never has to.
  /**
   * Mirror the view into the address bar, so a refresh lands where the reader was.
   *
   * `replaceState`, NEVER `pushState`. Sorting a column is not navigation: pushed, a reader who
   * tried four columns would need four Backs to leave the page, and the section's whole history
   * contract (see `closeTop` in WpblApp) is built on Back meaning "close the thing on top".
   *
   * THE EXISTING HISTORY STATE IS CARRIED THROUGH UNTOUCHED. WpblApp keeps its navigation
   * snapshot on `history.state.wpbl`, and passing anything else here, including the usual `{}`,
   * would wipe the entry's snapshot and leave Back rendering the wrong tab under this URL.
   *
   * ONLY ON THE STATS PATH, and only while this tab is the one on screen. The pager keeps every
   * visited tab mounted, so without the `active` guard a reader on Schedule would have their
   * URL quietly rewritten to the stats board by a component they cannot see. The path check is
   * the same rule one level down: a player modal opened from here owns the path, and its URL is
   * not ours to edit.
   */
  useEffect(() => {
    if (!active) return
    if (window.location.pathname.replace(/\/+$/, '') !== STATS_PATH) return
    const q = new URLSearchParams(window.location.search)
    const board = boardParam(source, mode)
    const def = defaultSort(side)
    // Only what the reader has actually changed. A default view keeps a bare /wpbl/stats, and a
    // link they paste carries only the part worth saying.
    const set = (k: string, v: string | null) => { if (v == null) q.delete(k); else q.set(k, v) }
    set('board', board === 'leaders' ? null : board)
    set('side', side === defaultSide(source, mode) ? null : side)
    // Not on Leaders, which has no sort: a stray ?sort= with no board reads as a Players link.
    set('sort', source === 'leaders' || sortKey === def.key ? null : sortKey)
    set('dir', source === 'leaders' || sortAsc === defaultSort(side, sortKey).asc ? null : (sortAsc ? 'asc' : 'desc'))
    // THE FIND BOARD'S QUESTION, and only while that board is the one open. Left on, a reader
    // who built a question and then walked to Players would carry `?q=so.gte.5` on a board that
    // has no idea what it means, and would paste it to somebody who lands on a table.
    const finding = source === 'find'
    set('q', finding ? encodeFinderQuery(findQuery) || null : null)
    set('team', finding ? findQuery.teamId : null)
    set('opp', finding ? findQuery.oppId : null)
    set('venue', finding && findQuery.venue !== 'any' ? findQuery.venue : null)
    // Only at the grain that asks it, so a link never carries a player its board ignores.
    const matchup = finding && findQuery.per === 'pa'
    set('bat', matchup ? findQuery.batterId ?? null : null)
    // A hitter's season can be against one pitcher too ("avg off Whitmore").
    set('pit', finding && finderPitcherApplies(findSide, findQuery.per) ? findQuery.pitcherId ?? null : null)
    set('by', finding && finderPlayerApplies(findSide, findQuery.per, findQuery.byClub) ? findQuery.playerId ?? null : null)
    set('pos', source === 'season' && mode === 'players' ? posOn : null)
    set('roster', rosterOn ? rosterFilterParam(rosterOn) : null)
    // THE FILTERS, which a reload used to drop: a link to Boston's playoff pitchers opened on the
    // whole league's regular season. Named as MLB's address names them. `team` is Find's own
    // param on Find (above), so the filter only writes it on the other boards.
    set('games', recentN != null ? recentParam(recentN) : scope === 'postseason' ? 'post' : scope === 'all' ? 'all' : null)
    const charting = source === 'charts'
    if (!finding) set('team', charting ? chartsClub?.toLowerCase() ?? null : teamId ? teamId.toLowerCase() : null)
    // Only when it differs from how the board opens: Qualified is the default once the bar is live.
    set('who', source === 'season' && !qualified && qual.active ? 'all' : charting && chartsEveryone ? 'all' : null)
    // Standard is the default, and a sort on an Advanced column says Advanced already.
    set('cols', source === 'leaders' ? (leadersView === 'tracked' ? 'tracked' : null)
      : source === 'bests' ? bestsGrainParam(boardSide, bestsGrain)
      : source === 'season' && hasViews && view !== 'standard' && viewFor(side, sortKey, 'standard') !== view ? view : null)
    const str = q.toString()
    const url = str ? `${window.location.pathname}?${str}` : window.location.pathname
    if (url === window.location.pathname + window.location.search) return
    window.history.replaceState(window.history.state, '', url)
  }, [active, source, mode, side, findSide, sortKey, sortAsc, findQuery, scope, recentN, posOn, rosterOn, teamId, qualified, qual.active, chartsClub, chartsEveryone, view, hasViews, leadersView, boardSide, bestsGrain])

  const bestAsc = activeCol.lowerBetter ?? false
  const bestFirst = sortAsc === bestAsc


  // Team LOB, keyed `${gameId}|${teamId}`. It has to come off the game row: the feed sends a
  // per-player `lob` but never fills it in, and summing the players wouldn't give the team
  // total anyway (see the note in sumBatting).
  const lobByGameTeam = useMemo(() => {
    const m = new Map<string, number>()
    for (const g of games) {
      if (g.home_lob != null) m.set(`${g.id}|${g.home_team_id}`, g.home_lob)
      if (g.away_lob != null) m.set(`${g.id}|${g.away_team_id}`, g.away_lob)
    }
    return m
  }, [games])

  // THE PHONE READS A LIST, NOT A GRID. Sixteen columns behind a 150px frozen name column show
  // four stats at a time on a 375px screen, so the one thing anyone comes here to do (rank the
  // league by a stat) would mean scrolling sideways to hunt for the column and tapping its header.
  // The list ranks by one stat, chosen from a control that says which, and carries three more
  // under each name for context; everything else about a player is one tap away on their card,
  // where it is better presented. Desktop keeps the table: there the grid fits, and comparing
  // across columns is the thing a grid is for.
  const listView = isNarrow && source === 'season' && !fullTable

  const builtRows = useMemo<Row[]>(() => buildRows({
    mode, side, players, lines, fielding, valueSeasons, batSeasons, pitSeasons, teams, teamById, teamId,
    qualified, qual, activeCol, sortAsc, onOpenPlayer: openPlayer, onOpenTeam, playerLink, lobByGameTeam, games, scope,
    positionIndex, pos: posOn, teamDp, armCs, fieldOutsBy, roster: rosterOn, rosterStatuses: rosterMap, teamSitu,
    valueOn: view === 'winprob' && recentN == null,
    trackedBy: view === 'tracked' ? trackedBy : null,
  }), [view, recentN, trackedBy, teamSitu, mode, side, players, lines, fielding, valueSeasons, batSeasons, pitSeasons, teams, teamById, teamId, qualified, qual, activeCol, sortAsc, openPlayer, onOpenTeam, playerLink, lobByGameTeam, games, scope, positionIndex, posOn, teamDp, armCs, fieldOutsBy, rosterOn, rosterMap])
  // THE LIST DROPS A ROW WITH NO NUMBER FOR ITS ONE STAT. It shows that stat alone, so a pitcher
  // with no WAR was a name beside a dash, and with ten of them the board's tail was a column of
  // dashes. The table keeps them: there the row has fifteen other columns to read.
  const rows = useMemo(
    () => listView ? builtRows.filter(r => cellText(activeCol, r.totals) !== '—') : builtRows,
    [listView, builtRows, activeCol])

  // Standard competition ranking (1, 2, T-3, T-3, 5), judged on the number AS SHOWN. Three hitters
  // printed at .400 and numbered 8, 9 and 10 claims an order the reader cannot see, which is
  // what B-Ref's and MLB.com's leaderboards mark as a tie. The raw values are the wrong test:
  // .4004 and .3996 both print .400, and two identical ERAs can differ in the last bit of a
  // float. A dash is never a tie, it is the absence of a number. The rule is `printedRanks`, the
  // one Leaders, Bests and Find use, so the boards cannot drift apart.
  const ranks = useMemo<RankMark[]>(
    () => printedRanks(rows.map(r => cellText(activeCol, r.totals))).map(r => ({ n: r.rank, tied: r.tied })),
    [rows, activeCol])

  // The league average, so a rate has something to be read against: a .400 OBP means little
  // until the header under OBP says the league is at .352, and it is the only honest explanation of
  // what 100 means for OPS+, wRC+ and ERA+. The same slice as the boards (`scope`), and the
  // whole league whatever the team filter says, the same baseline those three indexes use.
  const leagueTotals = useMemo<Totals>(() => {
    // The two views joined onto the box-score line: Win Prob's leverage and the Tracked figures.
    const withLeagueSums = <T extends object>(t: T) => ({
      ...t,
      ...(valueSeasons ? { value: leagueValueTotals(valueSeasons.map(s => s.totals)) } : null),
      ...(trackedBy ? { tracked: trackedLeague(trackedBy, side === 'hitting' ? 'hitting' : 'pitching') } : null),
    })
    return side === 'hitting' ? withLeagueSums(league.batting)
      : side === 'fielding' ? {
        ...sumFielding(fielding ?? [], games, scope),
        catching: {
          sba: [...catcherSteals(fielding ?? [], lines.batting, games, scope).byTeam.values()].reduce((a, b) => a + b, 0),
          cs: armCs ? [...armCs.values()].reduce((a, b) => a + b, 0) : null,
          cera: valueSeasons ? catcherEra(leagueValueTotals(valueSeasons.map(s => s.totals))) : null,
        },
        tracked: trackedBy && trackedLeague(trackedBy, 'fielding'),
      }
      // Every Overall run figure is against the average, so the league's is zero; only the rates
      // (pLI, gmLI, IR-S%) print, from every player's sums (`leagueValueTotals`).
      : side === 'overall' ? (valueSeasons ? leagueValueTotals(valueSeasons.map(s => s.totals)) : EMPTY_VALUE_TOTALS)
      : withLeagueSums(league.pitching)
  }, [side, league, fielding, lines.batting, armCs, games, scope, valueSeasons, trackedBy])
  // RATES ONLY. A league total of home runs is not an average of anything a row here holds,
  // and a per-player mean would be dragged down by every pitcher's empty batting line, so the
  // counting cells are left empty rather than holding a number that means something else.
  const leagueCell = (c: Col<Totals>) => (hasLeagueFigure(c) ? cellText(c, leagueTotals) : '')

  const teamChips = [...teams].sort((a, b) => a.abbr.localeCompare(b.abbr))

  // The 2027 filter's choices: the teams holding, and the statuses held by, at least one player with
  // a line this season, so no choice opens an empty board. Before the moves land, only the address's
  // own choice beside All, so a link to the draft pool says so while the board waits for it.
  const rosterClubName = (id: string) => CLUB_CITIES[id] ?? teamById.get(id)?.name ?? id
  const rosterChoiceOf = (f: RosterFilter): RosterControl['choices'][number] => {
    const value = rosterFilterParam(f)
    if (f.kind === 'any') return { value, label: 'Any team', shown: '2027: Any team', sheetLabel: 'Any team' }
    if (f.kind === 'status') {
      const word = ROSTER_KIND_LABELS[f.status]
      return { value, label: word, shown: `2027: ${word}`, sheetLabel: word, group: 'Status' }
    }
    const team = teamById.get(f.teamId)
    const city = rosterClubName(f.teamId)
    return { value, label: city, shown: `2027: ${city}`, sheetLabel: team ? wpblFullName(team) : city, group: 'Team', team }
  }
  const rosterControl = useMemo<RosterControl | null>(() => {
    if (!rosterOffered) return null
    const ids = new Set([...batSeasons, ...pitSeasons].map(s => s.player.id))
    const c = rosterMap ? rosterFilterChoices(rosterMap, ids) : { any: false, clubs: [], kinds: [] }
    const filters: RosterFilter[] = [
      ...(c.any ? [{ kind: 'any' } as const] : []),
      ...c.clubs.map(teamId => ({ kind: 'club', teamId }) as const),
      ...c.kinds.map(status => ({ kind: 'status', status }) as const),
    ]
    if (rosterCut && !filters.some(f => rosterFilterParam(f) === rosterFilterParam(rosterCut))) filters.push(rosterCut)
    return {
      value: rosterCut ? rosterFilterParam(rosterCut) : '',
      choices: [{ value: '', label: 'All', shown: '2027: All', sheetLabel: 'All players' }, ...filters.map(rosterChoiceOf)],
      onChange: filterRoster,
    }
    // rosterChoiceOf, rosterClubName and filterRoster are rebuilt every render from teamById and
    // the setters, which are listed; listing the functions would rebuild this on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rosterOffered, rosterMap, batSeasons, pitSeasons, rosterCut, teams, teamById, side])

  // The Tracked board led this row from Dec 11 to Dec 2026; its lists are Bests' Pitch and Batted ball
  // grains and Leaders' cards now, and its pitch-type table is on Pitch by pitch (docs/STATS_LAYOUT_PLAN.md).
  const analysisBoards = ANALYSIS_TABS
  const isAnalysis = ANALYSIS_SOURCES.has(source)
  const activeBoard = source === 'season' ? mode : isAnalysis ? 'analysis' : source
  // Which Analysis board the tab returns to: the last one read, for the session.
  // Null until one is read: the first board then.
  const [readAnalysis, setLastAnalysis] = useState<Source | null>(() => (ANALYSIS_SOURCES.has(source) ? source : null))
  useEffect(() => { if (ANALYSIS_SOURCES.has(source)) setLastAnalysis(source) }, [source])
  const lastAnalysis = readAnalysis ?? analysisBoards[0].key
  // The chosen tab is kept in view by PageTabs itself.
  const selectBoard = (k: string) => {
    const target: Source = k === 'players' || k === 'teams' ? 'season' : k === 'analysis' ? lastAnalysis : k as Source
    const nextMode: Mode = k === 'players' || k === 'teams' ? k : mode
    // The side the reader chose, where the board answers it, so Players to Teams on Fielding compares
    // the teams' gloves and Teams back to Players returns to Overall. Otherwise the last of Hitting
    // and Pitching, which every board answers. Moved for the reader, so never logged as a 'side'.
    const nextSide: Side = sideOn(chosenSide, target, nextMode) ? chosenSide : ballSide
    // One tap, one board event, named for the widest axis it moved.
    if (target !== source || nextMode !== mode) {
      logBoard(target !== source ? 'source' : 'mode', { source: target, mode: nextMode, side: nextSide })
    }
    if (nextSide !== side) switchSide(nextSide, false)
    // Win Prob is a player's view: Teams opens on Standard, sorted on its headline.
    if (target === 'season' && !viewsFor(nextSide, nextMode).includes(view)) {
      const head = defaultSort(nextSide)
      setView('standard'); setSortKey(head.key); setSortAsc(head.asc)
    }
    setSource(target)
    setMode(nextMode)
  }
  /** The side switch. A side this board cannot answer is drawn disabled and does nothing. It used to
   *  open Leaders on that side, which read as the tab jumping on its own: a reader on Teams who
   *  pressed Overall landed on a different board than the one they had picked (Nov 2026). */
  const pickSide = (s: Side) => {
    if (sideOn(s, source, mode)) switchSide(s)
  }

  // The Leaders board's rows: the same aggregates as the Players table, before its sort, its team
  // chip or its qualifier, which the board applies per card (rates only; see LeadersBoard.tsx).
  const leaderSeasons = useMemo(() => source !== 'leaders' ? { batting: [], pitching: [], fielding: [] } : (() => {
    const steals = side === 'fielding' ? catcherSteals(fielding ?? [], lines.batting, games, scope) : null
    const valueBy = valueSeasons ? new Map(valueSeasons.map(s => [s.player.id, s.totals])) : null
    // The Tracked cards' figures, on each player's totals as the Players table carries them.
    const tracked = leadersView === 'tracked' ? trackedBy : null
    const withTracked = <S extends { player: { id: string }; totals: object }>(list: S[], role: 'hitting' | 'pitching' | 'fielding'): S[] =>
      (tracked ? list.map(s => ({ ...s, totals: { ...s.totals, tracked: tracked[role].get(s.player.id) ?? null } })) : list)
    return {
    batting: withTracked(batSeasons, 'hitting'),
    pitching: withTracked(pitSeasons, 'pitching'),
    // With the catcher's line and the WAR engine's range, as the Players table carries them, for the
    // Caught Stealing % and Range Runs cards, over the same slice (`valueSeasons`).
    fielding: steals ? withTracked(aggregateFielding(players, fielding ?? [], lines.batting, lines.pitching, games, scope).map(s => {
      const sba = steals.byPlayer.get(s.player.id)
      const cs = armCs?.get(s.player.id) ?? (armCs ? 0 : null)
      const rngRuns = rngBy?.get(s.player.id) ?? null
      const v = valueBy?.get(s.player.id)
      return { ...s, totals: { ...s.totals, catching: sba == null ? null : { sba, cs, cera: v ? catcherEra(v) : null }, rngRuns } }
    }), 'fielding') : [],
    }
  })(), [source, side, players, lines, fielding, games, scope, batSeasons, pitSeasons, armCs, rngBy, valueSeasons, leadersView, trackedBy])
  // The Fielding cards' Tracked columns, which the Players table carries only on its Players mode.
  const leaderFldCols = useMemo(() => [...FLD_COLS, ...trackedColumns<WpblFieldingTotals>('fielding', units)], [units])
  // Standard and Tracked, over the cards: on the side's own top edge as the table's views are.
  const leadersViewTabs = <LeadersViewTabs side={side} view={leadersView} off={trackedOff} onChange={setLeadersView} />
  // "See all" on a card: the Players table sorted by that stat, showing the population the card
  // ranked, so its top five are the table's top five. A rate card ranked qualifiers and a counting
  // card ranked everyone.
  const seeAll = (key: string) => {
    selectBoard('players')
    setTeamId(null)
    setRosterCut(null)
    const col = cols.find(c => c.key === key)
    setQualified(col?.rate ? qual.active : false)
    setSortKey(key); setSortAsc(defaultSort(side, key).asc)
  }
  // The slice and the cut the cards were ranked on, so a link opened in a new tab lands on the same games.
  const gamesParam = recentN != null ? recentParam(recentN) : scope === 'postseason' ? 'post' : scope === 'all' ? 'all' : null
  const seeAllHref = (key: string) =>
    `${STATS_PATH}?board=players${side !== defaultSide('season') ? `&side=${side}` : ''}&sort=${key}${gamesParam ? `&games=${gamesParam}` : ''}`

  // Anything the reader has changed away from how the board opens. Drives the dot on the
  // Filters pill: `qualified` defaults to `qual.active`, so "on" is not the same as "set".
  // Scope counts as a filter on a phone, where it lives in the sheet: the dot is the only
  // thing saying a board is not showing the whole regular season, and a reader who set
  // Playoffs on one board and came back to it later has no other way to find out.
  // Only what the board takes counts (`BOARD_CONTROLS`): a slice left on Playoffs elsewhere does
  // not light the dot on a board that counts one fixed slice, and the team and the qualifying bar
  // only on the board that draws them.
  // A past year is a filter too, and on every board: the dot is what says this is not this season.
  const overall = side === 'overall'
  const filtersSet = season !== current || recentN != null || (controls.slice === 'pick' && scope !== 'regular')
    || (controls.filters && (teamId !== null || posOn !== null || rosterOn !== null || (controls.qualified && qualified !== qual.active)))
  // ON A PHONE EVERY FILTER THAT IS ON SAYS SO ABOVE THE BOARD, as a chip that clears it. The dot on
  // the Filters pill was the only sign until Dec 13, 2026: a board cut to New York read "7 players"
  // with nothing saying why, and clearing it took four taps through a three-screen sheet. The same
  // conditions as `filtersSet`, one chip each, so the dot and the chips cannot disagree.
  const activeFilters: { key: string; label: string; clear: () => void }[] = [
    ...(everySeason ? [{ key: 'season', label: 'All seasons', clear: () => pickSeason(null) }]
      : season !== current ? [{ key: 'season', label: String(season), clear: () => pickSeason(null) }] : []),
    ...(recentN != null ? [{ key: 'games', label: `Last ${recentN} games`, clear: () => pickSlice('regular') }]
      : controls.slice === 'pick' && scope !== 'regular'
        ? [{ key: 'games', label: scope === 'postseason' ? 'Playoffs' : 'Regular season and playoffs', clear: () => pickSlice('regular') }] : []),
    ...(controls.filters ? [
      ...(teamId !== null ? [{ key: 'team', label: teamById.get(teamId)?.abbr ?? teamId.toUpperCase(), clear: () => filterTeam(null) }] : []),
      ...(posOn !== null ? [{ key: 'pos', label: positionFilterDef(posOn).label, clear: () => filterPos(null) }] : []),
      ...(rosterControl && rosterControl.value !== ''
        ? [{ key: 'roster', label: rosterControl.choices.find(c => c.value === rosterControl.value)?.shown ?? '2027', clear: () => rosterControl.onChange('') }] : []),
      ...(controls.qualified && qualified !== qual.active ? [{ key: 'qualified', label: qualified ? 'Qualified' : 'Everyone', clear: toggleQualified }] : []),
    ] : []),
  ]
  // Whether the board has a Filters sheet: the team and the qualifying bar where the board has
  // them, the year once there is more than one, and the season slice or the cut wherever they do
  // something, the slice once there is a postseason.
  const canFilter = controls.filters || multiSeason || (controls.slice === 'pick' && hasPostseason) || recentOkHere
  // FIND'S FILTERS ARE PIECES OF ITS QUESTION ON A PHONE (roadmap 13g B, Dec 8, 2026): the year and
  // the games slice are "+ Add" choices and chips like any other, so the card has one way to change
  // the question, not a Filters sheet beside it. The desktop bar keeps both, where every board has them.
  const findScopes: FinderScope[] | undefined = isNarrow && source === 'find' ? [
    ...(multiSeason ? [{
      key: 'year', label: 'Season', text: everySeason ? 'All seasons' : season !== current ? String(season) : null,
      groups: [{ label: '', options: [
        { value: '', label: String(current) },
        ...(boardTakesAll ? [{ value: 'all', label: 'All seasons' }] : []),
        ...seasons.filter(y => y !== current).map(y => ({ value: String(y), label: String(y) })),
      ] }],
      value: everySeason ? 'all' : season !== current ? String(season) : '',
      pick: (v: string) => pickSeason(v === 'all' ? 'all' : v ? Number(v) : null),
    }] : []),
    ...(hasPostseason ? [{
      key: 'games', label: 'Games', text: scope === 'postseason' ? 'Playoffs' : scope === 'all' ? 'Regular season and playoffs' : null,
      groups: [{ label: '', options: [
        { value: '', label: 'Regular season' }, { value: 'postseason', label: 'Playoffs' }, { value: 'all', label: 'Both' },
      ] }],
      value: scope === 'regular' ? '' : scope,
      pick: (v: string) => setScope((v || 'regular') as SeasonScope),
    }] : []),
  ] : undefined

  // The three context stats: the preference list minus whatever is already the big number.
  //
  // OVERALL PICKS ITS PAIR FOR THE BOARD, NOT THE ROW. Picked per row, the first two that were not a
  // dash, one row read "+20.5 Bat · +1.5 Fld" and the next "1.48 Pos WAR · 0.31 Pit WAR", so the
  // line under the names was a different question on every row (Nov 7, 2026 audit). Ranked by WAR,
  // its two halves; ranked by anything else, the two of WAR's parts that move most across the board.
  // A row with a dash in the pair shows the other half alone.
  const contextCols = useMemo(() => {
    const byKey = (k: string) => cols.find(c => c.key === k)
    if (side === 'overall') {
      if (sortKey === 'war') return [byKey('batWar'), byKey('pitWar')].filter((c): c is Col<Totals> => !!c)
      const weight = (c: Col<Totals>) => rows.reduce((sum, r) => sum + Math.abs(c.value(r.totals) ?? 0), 0)
      return OVERALL_PARTS.filter(k => k !== sortKey)
        .map(byKey).filter((c): c is Col<Totals> => !!c)
        .sort((a, b) => weight(b) - weight(a))
        .slice(0, 2)
    }
    return CONTEXT_KEYS[side][activeCol.rate ? 'rate' : 'counting']
      .filter(k => k !== sortKey)
      .map(byKey)
      .filter((c): c is Col<Totals> => !!c)
      .slice(0, 3)
  }, [side, sortKey, cols, activeCol, rows])

  const pickedId = picked && mode === 'players' && picked.side === side && picked.sortKey === sortKey ? picked.id : null
  const pickedIdx = pickedId ? rows.findIndex(r => r.key === pickedId) : -1
  // Arriving from a rank on a player's card, the player has to be on screen: the cap stretches to
  // include them rather than land on a board that does not show who the reader came for.
  // The desktop table is capped too (TABLE_CAP), MLB's and this one alike; the phone's full table
  // is not, since it is sized to the screen and its foot is measured into that size.
  const tableCapped = !listView && !isNarrow
  const listCap = Math.max(listView ? LIST_CAP : TABLE_CAP, pickedIdx + 1)
  const capped = (listView || tableCapped) && !expanded && rows.length > listCap
  const visibleRows = capped ? rows.slice(0, listCap) : rows
  const pickedRef = useRef<HTMLElement | null>(null)
  // Centered, after the pane has had a frame to become the visible one. Keyed on the request too,
  // so pressing the same rank a second time scrolls back to the row.
  useEffect(() => {
    if (pickedIdx < 0) return
    const t = setTimeout(() => pickedRef.current?.scrollIntoView({ block: 'center', inline: 'nearest' }), 120)
    return () => clearTimeout(t)
  }, [pickedIdx, requested])
  const pickedTint = `linear-gradient(${WPBL_ACCENT}1c, ${WPBL_ACCENT}1c)`

  // Collapsing removes a screenful and a half from BELOW the reader, so the browser clamps
  // the scroll and leaves them staring at the page footer with the list they just closed
  // somewhere above. Put them back at the top of it. `scrollMarginTop` on the card is what
  // keeps the sticky control bar from landing on the first two rows.
  const collapseRef = useRef(false)
  const collapse = () => { collapseRef.current = true; setExpanded(false) }
  // After the DOM has shrunk and before it is painted. A rAF here fired against the OLD
  // layout, scrolled to the right place in it, and was then clamped back down when the page
  // lost 1,200px underneath: the reader ended up 66px above the first row instead of on it.
  useLayoutEffect(() => {
    if (expanded || !collapseRef.current) return
    collapseRef.current = false
    // The table closes inside its own scroll box, which has to go back to the top with it.
    scrollRef.current?.scrollTo({ top: 0 })
    listRef.current?.scrollIntoView({ block: 'start' })
  }, [expanded])

  // Shared by both boards so the count and the view switch cannot drift apart.
  //
  // It reads the population out in words, which is what lets the phone's Filters pill be one
  // pill with a dot instead of a row of chips that each have to announce themselves. "34
  // players · Boston · qualified only" is every filter's state AND what it did to the board,
  // in less room than the chips took to say only the first half.
  const noun = mode === 'teams' ? (rows.length === 1 ? 'team' : 'teams') : (rows.length === 1 ? 'player' : 'players')
  // The team's full name, not the nickname the chip shows: "Boston Hunters" is a sentence
  // and "Hunters" is a crossword clue.
  const teamWord = teamId ? (() => { const t = teamById.get(teamId); return t ? wpblFullName(t) : null })() : null
  const qualWord = mode === 'players' && qualified && !overall ? 'qualified only' : null
  const rosterWord = rosterOn ? rosterChoiceOf(rosterOn).shown : null
  // What the faded rows are, in the bar's own unit. The only place the qualifying bar is ever
  // stated as a number, so it is also the answer to "why is this player not on the qualified board".
  // A column with a bar of its own (the Tracked view's) names that one: its rows are faded by it.
  const colBar = activeCol.barOf
    ? rows.map(r => activeCol.barOf!(r.totals)).find(b => b != null) ?? null : null
  const qualBar = colBar ? colBar : side === 'hitting' ? `${qual.minPa} PA`
    : side === 'fielding' ? `${qual.minG} G` : `${outsToIp(qual.minOuts)} IP`
  const fadedWord = mode === 'players' && rows.some(r => !r.qualified)
    ? `faded: under ${qualBar}`
    : null
  // WHICH GAMES, IN WORDS. On a phone the scope chips live in the Filters sheet, and a sheet is
  // shut: a board counting the playoffs looks exactly like one counting the season, for the
  // reader most likely to have set it by accident. The pill's dot says only that SOMETHING is
  // not the default; this is the line that says what.
  const scopeWord = recentN != null ? `Last ${recentN} games` : everySeason
    ? (scope === 'postseason' ? 'All playoffs' : scope === 'all' ? 'All seasons + playoffs' : 'All seasons')
    : scope === 'postseason' ? `${season ?? ''} playoffs`.trim()
    : scope === 'all' ? `${season ?? ''} season + playoffs`.trim()
    : `${season ?? ''} season`.trim()
  // Only when the reader has moved OFF the league's basis, and only on the pitching side. Their
  // ERA no longer matches the one the league publishes, and that is worth a permanent three words
  // at the foot. On the league's own basis it would be noise on every board.
  const eraWord = side === 'pitching' && eraOffLeague ? `ERA per ${eraBasis}` : null

  // THE PHONE'S FULL TABLE SAYS ONLY WHAT IS NOT THE DEFAULT, and on a default board says nothing.
  // The board there is capped to the screen, so the foot's line of words was a row of players: the
  // count moved into the first column's heading (see the table), and what is left here is the
  // population's departures from the default, which is the half the Filters dot cannot spell out.
  // A reader who has set nothing gets one line of controls; one who has set something sees what.
  const phoneTable = isNarrow && source === 'season' && !listView
  const footWords = phoneTable
    ? [teamWord, rosterWord, qualified !== qual.active ? qualWord : null, fadedWord,
        scope !== 'regular' || recentN != null ? scopeWord : null, eraWord]
    : [capped ? `${visibleRows.length} of ${rows.length} ${noun}` : `${rows.length} ${noun}`,
        teamWord, rosterWord, qualWord, fadedWord, scopeWord, eraWord]
  // Labels only: "sort by any column heading" closed this line until Oct 21, 2026, an instruction
  // where every other word is a label (house rule: labels, not narration).
  const footText = (footWords.filter(Boolean) as string[]).join(' · ')

  // THE BOARD AS A FILE: every row, not the capped few on screen, in the board's own order and with
  // the view's columns, so the file is what "Show all" would draw. The player's name in full, never
  // the table's "F. Last", which is a fit for an 84px column and not a name.
  const exportBoard = async (kind: ExportKind): Promise<boolean> => {
    const exportCols: ExportCol<{ r: Row; i: number }>[] = [
      { label: 'Rank', cell: ({ i }) => ranks[i]?.n ?? null },
      mode === 'teams'
        ? { label: 'Team', cell: ({ r }) => r.label }
        : { label: 'Player', cell: ({ r }) => r.fullName ?? r.label },
      ...(mode === 'players' ? [
        { label: 'Team', cell: ({ r }: { r: Row }) => r.team?.abbr ?? null },
        { label: 'Pos', cell: ({ r }: { r: Row }) => r.sublabel ?? null },
        { label: 'Qualified', cell: ({ r }: { r: Row }) => (r.qualified ? 'Yes' : 'No') },
      ] : []),
      ...viewCols.map(c => ({ label: c.label, cell: ({ r }: { r: Row }) => cellText(c, r.totals) })),
    ]
    const indexed = rows.map((r, i) => ({ r, i }))
    const parts = ['wpbl', everySeason ? 'all-seasons' : season, recentN != null ? recentParam(recentN) : scope === 'regular' ? null : scope, side, mode,
      hasViews ? view : null, teamId, posOn, rosterOn ? `2027-${rosterFilterParam(rosterOn)}` : null]
    let how: string
    if (kind === 'copy') {
      how = (await copyText(toTsv(indexed, exportCols))) ? 'copy' : 'failed'
    } else {
      how = await downloadCsv(toCsv(indexed, exportCols), exportFilename(parts, 'csv'))
    }
    track(EVENTS.WPBL_STATS_EXPORTED, { kind, how, side, mode, view, rows: rows.length })
    return how !== 'failed'
  }

  // The desktop table's column sets, on the table's own top edge (the phone's are the View select).
  const viewTabs = source === 'season' && !isNarrow && hasViews
    ? <ViewTabs side={side} mode={mode} view={view} trackedOff={trackedOff} switchView={switchView} /> : null
  const boardFooter = (
    <BoardFooter footText={footText} phoneTable={phoneTable} isNarrow={isNarrow}
      onExport={source === 'season' ? exportBoard : undefined} />
  )

  // THE SITE FOOTER STEPS ASIDE FOR THE PHONE'S FULL PLAYER TABLE. The board there is pinned under the bar
  // and has to fit above everything that follows it, or it stops being pinned before the reader
  // stops scrolling and its headers slide behind the bar (see the cap on the scroll box). The footer
  // was most of what followed: 139px of links, plus its gutters, reserved on every phone, which left
  // four or five rows of players. Its links are all in the bottom nav's More sheet as well.
  //
  // SAFE FOR THE CRAWLER BY CONSTRUCTION: the full table is a preference stored in localStorage and
  // off by default, and Googlebot has neither, so it only ever renders the ranked list and the
  // footer's links under it. It hides this tab's own footer and no other, whether or not the tab is
  // on screen, so a swipe draws the board as it will land (src/ui/paneFooter.tsx).
  //
  // PLAYERS ONLY. The teams board is four rows, never meets its cap, and hiding the footer there
  // just ended the page in a blank band above the nav.
  const hideSiteFooter = phoneTable && mode === 'players'
  useFooterAside(hideSiteFooter)
  const { scrollX, boardPinned } = useBoardLayout({
    loading, pinActive, listView, source, mode, side, view, sortKey, rows,
    scrollRef, barRef, stuckMarkRef,
  })

  // The section's skeleton, not a spinner: the players and lines are a SECOND read after the
  // section's own, so a spinner here replaced the skeleton with a box 200px tall and the board
  // then landed where the skeleton had been.
  if (loading) {
    return <StatsSkeleton newBoards={newBoards} />
  }

  return (
    // Every game date says its year while the boards span seasons (Bests, Find).
    //
    // STRETCHED TO FILL THE TAB, which is what gives the pinned board somewhere to stay pinned.
    //
    // A sticky element stops sticking when its containing block runs out, and the board is the
    // last thing in this box, so its containing block ended exactly where it did: zero travel,
    // and the board slid up behind the bar the moment the page moved. The room it needs is
    // already on the page and in the wrong place. `/wpbl` floors every tab of its swipe pager
    // at a screenful so a short tab is still a full-screen swipe target (`minHeight` in
    // SwipeableViews), and that floor is a flex container, so growing into it moves the slack
    // from AFTER this box to INSIDE it. The page gets no longer, and the board gets exactly as
    // much room to hold its position as the tab had going spare.
    //
    // Inert wherever the parent is not a flex container, which is every other caller.
    <GameYearContext.Provider value={everySeason}>
    <Box sx={{ flexGrow: 1, minHeight: statsFloor(source === 'season' && mode === 'teams') }}>
      {/* The page's one <h1>: /wpbl/stats, the section's most-searched term. It sits above the
          sticky control bar and scrolls away with the content, leaving the bar to pin; the
          bar's top offset is unaffected because this is not sticky itself.

          FULL BLEED, like everything under it. This tab's content is wider than the page
          column, so a heading left in that column would start well right of the board tabs
          and the table beneath it and read as floating. Same measure as the table
          (`fullBleedSx`), not the bar's, which is deliberately wider still and gives the
          difference back as padding, so the two agree on where content starts. */}
      {/* Spacing only: TabTitle applies the phone rule LAST, since when it hides it is absolute
          positioning at 1px square and has to beat the width and margins the full-bleed rule
          sets. Drawn on a phone once the nav is at the foot of the screen, as every tab title. */}
      <TabTitle sx={{ ...fullBleedSx, mb: 1 }}>WPBL Stats</TabTitle>
      <ControlBar newBoards={newBoards} activeBoard={activeBoard} selectBoard={selectBoard} isAnalysis={isAnalysis}
        analysisBoards={analysisBoards} source={source} isNarrow={isNarrow} stuckMarkRef={stuckMarkRef}
        barRef={barRef} barStuck={barStuck} mode={mode} side={side} pickSide={pickSide} hasViews={hasViews}
        view={view} trackedOff={trackedOff} switchView={switchView} listView={listView} setFullTable={setFullTable} canFilter={canFilter} sheetOpen={sheetOpen} setSheetOpen={setSheetOpen}
        activeCol={activeCol} filtersSet={filtersSet} hasPostseason={hasPostseason} controls={controls}
        scope={slice} setScope={pickSlice} teamId={teamId} teamChips={teamChips} filterTeam={filterTeam}
        qualified={qualified} toggleQualified={toggleQualified} pos={posOn} posChoices={posChoices} filterPos={filterPos}
        roster={rosterControl}
        multiSeason={multiSeason} />

      {/* ON A PHONE EACH FILTER THAT IS ON SAYS SO ABOVE THE BOARD (activeFilters): the pickers are in
          the Filters sheet, and a board of four catchers with nothing on screen saying why reads as a
          board missing players. The desktop's own selects already show them. */}
      {isNarrow && canFilter && source !== 'find' && activeFilters.length > 0 && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mb: 1 }}>
          {activeFilters.map(f => <ActiveFilterChip key={f.key} label={f.label} onClear={f.clear} />)}
        </Box>
      )}

      {/* Tracked and Pitches each render their own boards (league tiles + ranked leaders)
          rather than the shared table: a different shape of data, not more columns. Both read
          the same `side` as the table, so switching Hitting/Pitching above carries straight
          through instead of being asked again inside them. */}
      {source === 'leaders' ? (
        <LeadersPane side={side} view={leadersView} viewSwitch={leadersViewTabs} valueSeasons={valueSeasons} fielding={fielding} linesIn={linesIn}
          waiting={(recentN != null && !linesIn) || (leadersView === 'tracked' && trackedRead?.key !== trackedKey)}
          leaderSeasons={leaderSeasons} league={leagueTotals} hitCols={hitCols} pitCols={pitCols} fldCols={leaderFldCols} qual={qual}
          onOpenPlayer={openPlayer} seeAll={seeAll} seeAllHref={seeAllHref} />
      ) : source !== 'season' ? (
        <BoardPane source={source} side={side} boardSide={boardSide} findSide={findSide} teams={teams}
          players={players} lines={lines} fielding={fielding} linesIn={linesIn} games={games} scope={scope}
          findQuery={findQuery} setFindQuery={setFindQuery} onFindSide={pickSide} findScopes={findScopes} trackedOffered={trackedOffered} bestsGrain={bestsGrain} onBestsGrain={setBestsGrain} charts={chartInputs} chartFilters={chartFilters}
          onOpenPlayer={openPlayer} onOpenGame={onOpenGame} onOpenTeam={onOpenTeam} />
      ) : (side === 'fielding' && fielding == null) || (side === 'overall' && valueSeasons == null) || (boardNeedsLines && !linesIn)
        || (rosterOn && !rosterMap) ? (
        // Only if the side is picked before its read (started on mount) has landed, or the box-score
        // lines a board needs and the stored seasons do not carry.
        <SubViewFallback />
      ) : rows.length === 0 ? (
        <>
          {/* The view tabs stay over an empty board: they live on the table, and a view with no rows
              (a slice the radar did not cover) would otherwise leave no way back to Standard. */}
          {viewTabs}
          <Box sx={{ textAlign: 'center', py: 6, color: 'text.secondary' }}>
            <Typography sx={{ fontSize: TYPE_SCALE.title, fontWeight: 700 }}>{qualified ? 'No qualified players' : 'No stats'}</Typography>
          </Box>
        </>
      ) : listView ? (
        // No inner scroller here, unlike the table: a vertical list inside a vertical page is
        // two scrolls under one thumb, and the one your finger lands on is never the one you
        // meant. The control bar above is sticky, so the sort control stays reachable anyway.
        <StatList listRef={listRef} mode={mode} activeCol={activeCol} leagueCell={leagueCell} bestFirst={bestFirst}
          visibleRows={visibleRows} ranks={ranks} pickedId={pickedId} pickedRef={pickedRef} pickedTint={pickedTint}
          contextCols={contextCols} contextCap={side === 'overall' ? 2 : 3}
          rows={rows} listCap={listCap} capped={capped} noun={noun}
          setExpanded={setExpanded} collapse={collapse} boardFooter={boardFooter} />
      ) : (
        <SeasonTable listRef={listRef} pinActive={pinActive} scrollRef={scrollRef} boardPinned={boardPinned}
          hideSiteFooter={hideSiteFooter} nameW={nameW} nameInnerMax={nameInnerMax} teamsNarrow={teamsNarrow}
          rows={rows} noun={noun} mode={mode} headProps={headProps} activeCol={activeCol} sortKey={sortKey}
          bestFirst={bestFirst} scrollCols={scrollCols} leagueCell={leagueCell} visibleRows={visibleRows} ranks={ranks}
          pickedId={pickedId} pickedRef={pickedRef} pickedTint={pickedTint} clickHeader={clickHeader} scrollX={scrollX}
          tableCapped={tableCapped} listCap={listCap} capped={capped} setExpanded={setExpanded} collapse={collapse}
          viewTabs={viewTabs}
          boardFooter={boardFooter} />
      )}

      {sheetOpen && (
        <StatsSheet tab={source === 'season' ? sheetOpen : 'filter'} side={side}
          onClose={() => setSheetOpen(null)}
          // No Sort tab on a desktop, where the sheet opens only once the filters fold into it
          // and the column headers already sort.
          sort={source === 'season' && isNarrow ? (
            <SortBody groups={sortGroups()} sortKey={sortKey} side={side} eraBasis={eraBasis} bestFirst={bestFirst}
              onPick={pickSort} onDirection={best => setSortAsc(best ? bestAsc : !bestAsc)} />
          ) : null}
          filter={canFilter ? (
            <FilterBody teams={teamChips} teamId={teamId} onTeam={filterTeam} pos={posOn} posChoices={posChoices} onPos={filterPos}
              roster={rosterControl}
              qualified={qualified} onQualified={toggleQualified}
              scope={(hasPostseason || recentOkHere) && controls.slice === 'pick' ? slice : null} onScope={pickSlice}
              fixedScope={hasPostseason && controls.slice !== 'pick' ? SLICE_LABEL[controls.slice] : null}
              hasPostseason={hasPostseason} recentOk={recentOkHere}
              season={multiSeason ? (everySeason ? 'all' : season) : null} seasons={seasons} onSeason={pickSeason}
              offerAll={boardTakesAll}
              showWho={controls.filters} showQualified={controls.qualified}
              bar={qual.active ? qualBar : null} />
          ) : null}
          />
      )}

    </Box>
    </GameYearContext.Provider>
  )
}
