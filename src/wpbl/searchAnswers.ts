// The search box's two answers on WPBL: a stat typed beside a name ("Whitmore avg" -> ".312 AVG ·
// 2026") and who leads a ranking row ("Most home runs", "Highest wRC+", "Most WAR" -> who, and with
// what).
//
// BOTH READ THE STATS TABLE'S OWN COLUMNS AND RULES. The columns are statColumns.ts's, the same
// builders the table calls, so OPS+, wRC+ and FIP are measured against the same league and WAR is
// the Overall side's own figure. The year is cut with `inSeason` against the whole schedule, the
// qualifying bar applies to every hitting and pitching sort as the table's default does (and to
// none on Overall, as there), nulls sink and ties go to the bigger sample. The leader a row names is
// the first row of the board its link opens, or the row is wrong in a way nobody would report.
//
// WHAT IS READ FOLLOWS WHAT IS STORED. Every player's season is totaled by a job into
// `wpbl_player_seasons` (derive/playerSeasons.ts), WAR and the season's weights included, so when
// those rows describe the inputs as they stand the answer costs one small read and no engine. Only
// when they do not (a game went final, or a play was corrected, since the job last ran) does it read
// what the table would: the box-score lines, the run values (the priced row, or the play log) for
// wOBA, wRC+ and FIP, and the play log for WAR, so only a question about WAR or WPA pays for that.
// Loaded by WpblApp on the first answer asked for, so none of this is in the section's first chunk.

import { OVR_COLS, hittingColumns, leagueLine, pitchingColumns, type Col, type WpblLeagueLine } from './statColumns'
import { aggregateBatting, aggregatePitching, fmtRate, plateAppearances, seasonClubs, sumFielding, wpblQualifiers, type EraBasis, type FipWeights, type WpblBattingTotals, type WpblFieldingTotals, type WpblPitchingTotals } from './stats'
import { countsInStandings, currentSeason, gamesInSeason, inSeason, seasonCut, seasonGames, seasonOf, seasonsOnRecord, standingsFinals, type SeasonScope } from './season'
import { computeStandings, fetchWpblAllLines, fetchWpblAllRunValuePlays, fetchWpblPlayerSeasons, fetchWpblRunEnvironment } from './api'
import { viewPlayerSeasons, type PlayerSeasonsView } from './derive/playerSeasons'
import { playCountsBy, withPlayCounts } from './derive/playCounts'
import { plateAppearanceLinesInSteps } from '../league/inningLines'
import { WPBL_LEAGUE } from './league'
import { compareRows, overallSample } from './leaderOrder'
import type { WobaWeights } from './derive/linearWeights'
import { runEnvironmentCurrent, type WpblRunEnvironment } from './derive/runEnvironment'
import { buildRunExpectancy, playRunValues } from './derive/runExpectancy'
import { fipWeights, wobaWeights } from './derive/linearWeights'
import { leagueValueTotals, playerValueSeasons, type WpblValueTotals } from './derive/playerValue'
import type { WpblBattingLine, WpblFieldingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblRunValuePlay, WpblTeam } from './types'
import type { RankSide } from '../league/finderParse'
import type { LeaderAsk, LeaderPeek, PlayerStatAsk } from '../mlb/state/SearchBridgeContext'

export interface WpblLines { batting: WpblBattingLine[]; pitching: WpblPitchingLine[] }
type Totals = WpblBattingTotals | WpblPitchingTotals | WpblValueTotals

/** One span's stats table, as the board would build it: its columns and every player's totals. */
export interface WpblBoard {
  /** "2026", or "career" for every season. */
  span: string
  /** A career over more than one season, which the table shows as "All seasons" (`season=all`). */
  every: boolean
  /** Every player's regular-season totals, by player id. */
  batting: Map<string, WpblBattingTotals>
  pitching: Map<string, WpblPitchingTotals>
  columns: Record<RankSide, Col<Totals>[]>
  /** WAR and its parts by player id, or null when the play log was not read for this board. */
  value: Map<string, WpblValueTotals> | null
  /** The span's own run values, for a surface that builds the columns over another slice (the
   *  player card's playoffs). Null where they could not be read, when the columns dash. */
  weights: { woba: WobaWeights | null; fip: FipWeights | null }
  qual: ReturnType<typeof wpblQualifiers>
  /** The whole league's regular-season line, the one the plus columns are measured against. */
  league: WpblLeagueLine
  /** Each player's team for the span (`seasonClubs`), which a team's ranking filters on as the
   *  Stats board's `team=` does. The roster's `team_id` is where a player is NOW: filtered on it, an
   *  offseason trade moved a whole 2026 season onto the new team's ranking (Dec 7, 2026). */
  clubs: ReadonlyMap<string, string>
  /** Team games played: two per counted final, the per-game figures' denominator. */
  teamGames: number
}

/** Every column the league's run values feed, which is what decides whether they are needed. */
const WEIGHTED = new Set(['woba', 'wrcPlus', 'fip'])

export interface WpblBoardInput {
  /** The year, or null for every season. */
  season: number | null
  schedule: WpblGame[]
  players: WpblPlayer[]
  teams: WpblTeam[]
  /** Every season's lines; cut here. */
  lines: WpblLines
  env: WpblRunEnvironment | null
  /** The span's plays, or null when the question needs none. */
  plays: WpblRunValuePlay[] | null
  fmtEra: (v: number | null) => string
  eraBasis: EraBasis
  /** The slice: the regular season (the table's default) or the playoffs ("playoff hr leaders"). WAR
   *  is regular season only, like every engine it is built from, so a playoff board has none. */
  scope?: SeasonScope
}

/** The board for one span, from data already read. Pure, so a test can hand it everything. */
export function buildWpblBoard(i: WpblBoardInput): WpblBoard {
  const steps = boardSteps(i)
  for (;;) {
    const r = steps.next()
    if (r.done) return r.value
  }
}

/**
 * `buildWpblBoard` with `pause()` between its engines, and the season's plate-appearance lines built a
 * few games at a time first (`plateAppearanceLinesInSteps`), into the store the engines read.
 *
 * WHERE A READER IS WAITING ON SOMETHING ELSE. Built from the play log, the board is the run values,
 * WAR, the play-log counts and the aggregates, about 300ms in one task on a desktop and well past
 * half a second on a phone (Dec 9, 2026), and the player card asks for it while its own reads are
 * landing, so that task held up the card. Each engine is still one task; the longest is WAR's.
 */
export async function buildWpblBoardInSteps(i: WpblBoardInput, pause: () => Promise<void>): Promise<WpblBoard> {
  const steps = boardSteps(i)
  for (;;) {
    const r = steps.next()
    if (r.done === true) return r.value
    const warm: BoardStep = r.value
    if (warm) await plateAppearanceLinesInSteps(WPBL_LEAGUE, warm.plays, warm.games, pause)
    else await pause()
  }
}

/** The build, yielding between engines: null for a pause, or the plays and games to warm the lines on. */
type BoardStep = { plays: WpblRunValuePlay[]; games: WpblGame[] } | null
function* boardSteps(i: WpblBoardInput): Generator<BoardStep, WpblBoard> {
  const cut = (ls: WpblLines): WpblLines => i.season == null ? ls
    : { batting: inSeason(ls.batting, i.schedule, i.season), pitching: inSeason(ls.pitching, i.schedule, i.season) }
  const lines = cut(i.lines)
  // The kept slices (`seasonGames`, `seasonCut`), so the play-log engines below read the lines the
  // search box and Find already built on the same arrays rather than building their own.
  const games = i.season == null ? i.schedule : seasonGames(i.schedule, i.season)
  // EVERY SEASON IS THE TABLE'S "ALL SEASONS", which reads no play log (StatsView's `needPlays`): no
  // run values, so wOBA, wRC+ and FIP dash, no batted-ball shares and no WAR. Read here, they would
  // answer a figure the board the row opens never shows.
  const every = everySeason(i.season, i.schedule)
  const plays = every ? null : i.plays && i.season != null ? seasonCut(i.plays, i.schedule, i.season) : i.plays
  if (plays?.length) yield { plays, games }
  // As StatsView picks them: the stored row when it describes this schedule, else the plays.
  const current = !every && runEnvironmentCurrent(i.env, games)
  const values = !current && plays?.length ? playRunValues(plays, games, buildRunExpectancy(plays, games)) : null
  if (values) yield null
  const wWeights = current ? i.env!.woba_weights : values ? wobaWeights(values) : null
  const fWeights = current ? i.env!.fip_weights : values ? fipWeights(values) : null
  const scope = i.scope ?? 'regular'
  const value = plays?.length
    ? new Map(playerValueSeasons(plays, games, i.players, lines, scope).seasons.map(s => [s.player.id, s.totals]))
    : null
  if (value) yield null
  // Batted balls, the pitch mix and inherited runners, from the same plays and the same count as the
  // stored rows (derive/playCounts.ts); without the plays they stay null, which ranks nobody rather
  // than everybody at 0%.
  const counts = plays?.length ? playCountsBy(plays, games, scope) : null
  if (counts) yield null
  const both = <T extends WpblBattingTotals | WpblPitchingTotals>(t: T, side: 'batting' | 'pitching', id: string | null): T =>
    (counts ? withPlayCounts(t, counts, side, id) : t)
  const league = leagueLine(lines.batting, lines.pitching, games, scope)
  return board(i, games, {
    batting: new Map(aggregateBatting(i.players, lines.batting, games, scope)
      .map(s => [s.player.id, both(s.totals, 'batting', s.player.id)])),
    pitching: new Map(aggregatePitching(i.players, lines.pitching, games, scope)
      .map(s => [s.player.id, both(s.totals, 'pitching', s.player.id)])),
    league: { batting: both(league.batting, 'batting', null), pitching: both(league.pitching, 'pitching', null) },
    wWeights, fWeights, value, clubs: seasonClubs(lines.batting, lines.pitching, i.players),
  })
}

/** The same board from a season's stored rows (derive/playerSeasons.ts), already known current. */
export function storedWpblBoard(i: Omit<WpblBoardInput, 'lines' | 'env' | 'plays'>, stored: PlayerSeasonsView): WpblBoard {
  const games = i.season == null ? i.schedule : gamesInSeason(i.schedule, i.season)
  const scope = i.scope ?? 'regular'
  return board(i, games, {
    batting: new Map(stored.batting(scope).map(s => [s.player.id, s.totals])),
    pitching: new Map(stored.pitching(scope).map(s => [s.player.id, s.totals])),
    league: stored.league(scope),
    wWeights: stored.weights.woba, fWeights: stored.weights.fip,
    value: new Map(stored.value(scope).map(s => [s.player.id, s.totals])),
    clubs: stored.clubs,
  })
}

function board(
  i: Pick<WpblBoardInput, 'season' | 'teams' | 'fmtEra' | 'eraBasis' | 'scope'>,
  games: WpblGame[],
  d: {
    batting: Map<string, WpblBattingTotals>; pitching: Map<string, WpblPitchingTotals>; league: WpblLeagueLine
    wWeights: WobaWeights | null; fWeights: FipWeights | null; value: Map<string, WpblValueTotals> | null
    clubs: ReadonlyMap<string, string>
  },
): WpblBoard {
  const ctx = { league: d.league, wWeights: d.wWeights, fWeights: d.fWeights, fmtEra: i.fmtEra, eraBasis: i.eraBasis }
  return {
    span: `${i.season == null ? 'career' : String(i.season)}${i.scope === 'postseason' ? ' playoffs' : ''}`,
    every: everySeason(i.season, games),
    batting: d.batting, pitching: d.pitching, value: d.value,
    weights: { woba: d.wWeights, fip: d.fWeights },
    columns: {
      hitting: hittingColumns(ctx) as Col<Totals>[],
      pitching: pitchingColumns(ctx) as Col<Totals>[],
      overall: OVR_COLS as Col<Totals>[],
    },
    // The bar is measured in the span's own games, as the table measures it in the season on screen.
    qual: wpblQualifiers(i.teams, games, i.scope ?? 'regular'),
    league: d.league,
    clubs: d.clubs,
    // Team games in the slice: the regular season's finals, or the playoffs' decided games.
    teamGames: (i.scope === 'postseason' ? games.filter(g => g.status === 'final' && !countsInStandings(g)).length : standingsFinals(games).length) * 2,
  }
}

/** The year whose stored rows answer a span: the season itself, or for a career the only season
 *  the league has played, since a career of one year is that year. Null when a career spans more,
 *  which the stored rows cannot answer: WAR is not a sum of seasons. */
export function storedSpan(season: number | null, schedule: WpblGame[]): number | null {
  if (season != null) return season
  const years = new Set(schedule.map(seasonOf))
  const [only] = years
  return years.size === 1 && only != null ? only : null
}

/** A career span over more than one season on record: the stats table's "All seasons". */
function everySeason(season: number | null, schedule: WpblGame[]): boolean {
  return season == null && seasonsOnRecord(schedule).length > 1
}

/** What a question needs read, by the columns it names. */
export function boardNeeds(sides: Partial<Record<RankSide, string>>): { weights: boolean; plays: boolean } {
  return {
    weights: Object.values(sides).some(k => !!k && WEIGHTED.has(k)),
    plays: !!sides.overall,
  }
}

/** Reads what a question needs and builds its board. The reads are the app's cached ones. */
export async function loadWpblBoard(base: Omit<WpblBoardInput, 'lines' | 'env' | 'plays'>, need: { weights: boolean; plays: boolean }): Promise<WpblBoard> {
  const year = storedSpan(base.season, base.schedule)
  const stored = year == null ? null : await fetchWpblPlayerSeasons(year).catch(() => null)
  if (stored?.current) return storedWpblBoard(base, viewPlayerSeasons(stored.rows, base.players))
  // Nothing from the play log over every season, which buildWpblBoard would leave unread anyway.
  if (everySeason(base.season, base.schedule)) need = { weights: false, plays: false }
  const [lines, env] = await Promise.all([
    fetchWpblAllLines(),
    need.weights ? fetchWpblRunEnvironment().catch(() => null) : Promise.resolve(null),
  ])
  const games = base.season == null ? base.schedule : seasonGames(base.schedule, base.season)
  const readPlays = need.plays || (need.weights && !runEnvironmentCurrent(env, games))
  // An empty log on failure: the weighted columns and WAR then read as a dash, and offer nothing.
  const plays = readPlays ? await fetchWpblAllRunValuePlays(base.season).catch(() => []) : null
  return plays?.length
    ? buildWpblBoardInSteps({ ...base, lines, env, plays }, nextTask)
    : buildWpblBoard({ ...base, lines, env, plays })
}

/**
 * A new task as soon as the page has none waiting. Not `setTimeout(0)`: nested past five deep, the
 * browser holds each one at least 4ms, and the board's two dozen pauses then added a tenth of a
 * second to a player card that waits on the board (its rank bar) before it is drawn.
 */
function nextTask(): Promise<void> {
  if (typeof MessageChannel === 'undefined') return new Promise(resolve => setTimeout(resolve, 0))
  return new Promise(resolve => {
    const ch = new MessageChannel()
    ch.port1.onmessage = () => { ch.port1.close(); resolve() }
    ch.port2.postMessage(null)
  })
}

/** The span a question asks about: the year typed, the current season, or null for every season. */
export function askedSeason(season: number | 'career' | null, schedule: WpblGame[]): number | null | undefined {
  if (season === 'career') return null
  return season ?? currentSeason(schedule) ?? undefined
}

function column(board: WpblBoard, side: RankSide, key: string): Col<Totals> | null {
  return board.columns[side].find(c => c.key === key) ?? null
}

function cell(col: Col<Totals>, t: Totals): string {
  if (col.display) return col.display(t)
  const v = col.value(t)
  return v == null ? '—' : String(v)
}

/** A team's players for the board's span: each one's team that season, the roster's only for a
 *  player with no line in it (who is on no board anyway). */
export const boardTeamOf = (board: Pick<WpblBoard, 'clubs'>, p: Pick<WpblPlayer, 'id' | 'team_id'>): string | null =>
  board.clubs.get(p.id) ?? p.team_id

const onTeam = (board: WpblBoard, teamId: string) => (p: WpblPlayer) => boardTeamOf(board, p) === teamId

type Ranked = { id: string; name: string; totals: Totals; sample: number; v: number }

/** Every player the stats table would list for this sort, in its order: the qualified pool when the
 *  bar is in force, nulls dropped, ties to the bigger sample. The one ranking the leader peek and a
 *  player's rank both read, so "leads with 11" and "1st" cannot disagree. */
function rankedRows(board: WpblBoard, players: readonly WpblPlayer[], side: RankSide, col: Col<Totals>, dir: 'asc' | 'desc' | null,
  keep?: (player: WpblPlayer, totals: Totals) => boolean): Ranked[] {
  const { qual } = board
  type Row = Omit<Ranked, 'v'> & { qualified: boolean }
  const byId = new Map(players.map(p => [p.id, p]))
  const rowsOf = <T extends Totals>(m: Map<string, T>, sample: (t: T) => number, qualified: (t: T) => boolean): Row[] =>
    [...m].flatMap(([id, t]) => {
      const p = byId.get(id)
      return p ? [{ id, name: p.name, totals: t as Totals, sample: sample(t), qualified: qualified(t) }] : []
    })
  // No qualifier on Overall: every figure there is a total against an average player.
  const rows = side === 'overall'
    ? rowsOf(board.value ?? new Map<string, WpblValueTotals>(), t => overallSample(t, col.key), () => true)
    : side === 'hitting'
    ? rowsOf(board.batting, t => plateAppearances(t), t => plateAppearances(t) >= qual.minPa)
    : rowsOf(board.pitching, t => t.outs, t => t.outs >= qual.minOuts)
  // The table's qualified chip starts lit whenever the bar is in force, and filters every sort. A
  // position filter (`keep`) narrows the same pool, as the board's `pos=` does before its chip.
  const kept = keep ? rows.filter(r => keep(byId.get(r.id)!, r.totals)) : rows
  const pool = qual.active ? kept.filter(r => r.qualified) : kept
  const asc = dir ? dir === 'asc' : !!col.lowerBetter
  return pool
    .map(r => ({ ...r, v: col.value(r.totals) }))
    .filter((r): r is typeof r & { v: number } => r.v != null)
    .sort((a, b) => compareRows(a.v, b.v, asc, a.sample, b.sample, a.name, b.name))
}

/** "1st of 72", "T-3rd of 72": a place on the board, tied when another row prints the same figure,
 *  and how many the board ranks, so a place reads against its field ("3rd" of 4 is not 3rd of 72). */
function placeText(ranked: Ranked[], col: Col<Totals>, id: string): string | null {
  const at = ranked.findIndex(r => r.id === id)
  if (at < 0) return null
  const shown = cell(col, ranked[at].totals)
  const first = ranked.findIndex(r => cell(col, r.totals) === shown)
  const tied = ranked.filter(r => cell(col, r.totals) === shown).length > 1
  const n = first + 1
  const ten = n % 100
  const suffix = ten >= 11 && ten <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'
  return `${tied ? 'T-' : ''}${n}${suffix} of ${ranked.length}`
}

/**
 * ".312 AVG · 2026 · 3rd" for one player, or null when they have no such number on the board. A word
 * that names a stat on both sides ("strikeouts") is read on the side the player has lines on, and on
 * the word's lean when they have both: two-way players are common in this league. The place is the
 * player's row on the board the leader row opens; a player under the qualifying bar has none, which
 * is the table's rule too. Asked for in the Nov 20, 2026 probe ("where does Whitmore rank in HR").
 */
export function wpblPlayerAnswer(player: WpblPlayer, ask: PlayerStatAsk, board: WpblBoard, players: readonly WpblPlayer[] = []): string | null {
  const read = answerColumn(player, ask, board)
  if (!read) return null
  const { side, col, value } = read
  const place = players.length ? placeText(rankedRows(board, players, side, col, null), col, player.id) : null
  return [`${value} ${col.label}`, board.span, place].filter(Boolean).join(' · ')
}

/** The side and column a player's stat question reads, and the figure, or null with none. */
function answerColumn(player: WpblPlayer, ask: PlayerStatAsk, board: WpblBoard): { side: RankSide; col: Col<Totals>; value: string } | null {
  const own = { hitting: board.batting.get(player.id), pitching: board.pitching.get(player.id), overall: board.value?.get(player.id) }
  // A side the player barely plays is not theirs: "sato hr" read Ayami Sato's two plate appearances
  // as "0 HR" (Nov 30, 2026), when a pitcher's home runs are the ones allowed. The word's lean only
  // decides for a two-way player with a real sample on both sides, the bar the season line uses.
  const sample = { hitting: own.hitting ? plateAppearances(own.hitting) : 0, pitching: battersFaced(own.pitching) }
  const plays = (s: 'hitting' | 'pitching') => sample[s] >= LINE_MIN_SAMPLE || sample[s] >= sample[s === 'hitting' ? 'pitching' : 'hitting']
  const sides = (['hitting', 'pitching', 'overall'] as const).filter(s => ask.columns[s] && own[s])
  const played = sides.filter(s => s === 'overall' || plays(s))
  const side = played.length > 1 ? (played.includes('overall') ? 'overall' : ask.lean ?? 'hitting') : played[0] ?? sides[0]
  if (!side) return null
  const col = column(board, side, ask.columns[side]!)
  if (!col) return null
  const value = cell(col, own[side]!)
  if (value === '—') return null
  return { side, col, value }
}

/**
 * THE SEASON GAME BY GAME, for the sparkline beside a player's stat in the search box: the same
 * column over the player's lines up to each game, so a count climbs as a total and a rate runs as
 * the rate stood after that night. Through the board's own column, ERA basis and league line
 * included. NULL RATHER THAN A LINE THE FIGURE DOES NOT END ON: when the last point does not print
 * the figure the row shows (the stored season and the lines disagree, a column the lines alone
 * cannot fill, WAR, which is the season's and not a sum of nights), and under three games, which is
 * no line. Regular season or playoffs as the board was built.
 */
export function wpblPlayerSeries(player: WpblPlayer, ask: PlayerStatAsk, board: WpblBoard, lines: WpblLines,
  schedule: WpblGame[], season: number | null, scope: SeasonScope = 'regular'): number[] | null {
  const read = answerColumn(player, ask, board)
  if (!read || read.side === 'overall') return null
  const { side, col, value } = read
  const games = (season == null ? schedule : gamesInSeason(schedule, season))
    .filter(g => g.status === 'final' && (scope === 'regular' ? countsInStandings(g) : !countsInStandings(g)))
  const order = new Map([...games].sort((a, b) => a.game_date.localeCompare(b.game_date) || a.id.localeCompare(b.id)).map((g, i) => [g.id, i]))
  const mine = (side === 'hitting' ? lines.batting : lines.pitching)
    .filter(l => l.player_id === player.id && order.has(l.game_id))
    .sort((a, b) => order.get(a.game_id)! - order.get(b.game_id)!)
  if (mine.length < 3) return null
  const out: number[] = []
  let last: Totals | null = null
  for (let i = 1; i <= mine.length; i++) {
    const prefix = mine.slice(0, i)
    const totals = side === 'hitting'
      ? aggregateBatting([player], prefix as WpblBattingLine[], games, scope)[0]?.totals
      : aggregatePitching([player], prefix as WpblPitchingLine[], games, scope)[0]?.totals
    if (!totals) continue
    last = totals
    const v = col.value(totals)
    // A rate with nothing under it yet (no at-bat in the first game) starts the line later.
    if (v == null) { if (out.length) out.push(out[out.length - 1]); continue }
    out.push(v)
  }
  return out.length >= 3 && last && cell(col, last) === value ? out : null
}

/** The figure a player is matched on for "X vs": the one stat that sums up a side. */
const PEER_COLUMN = { hitting: 'ops', pitching: 'era' } as const

/** One player to set beside another: who, and the figure they were matched on (".854 OPS"). */
export interface WpblPeer { player: WpblPlayer; shown: string }

/**
 * "Benites vs": who to set beside a player, the qualified players nearest them on their main side's
 * headline figure (OPS, or ERA), nearest first. "Whitmore vs Ibarra" was the box's own example of a
 * comparison until Dec 8, 2026: the league's best two-way player beside a 3-for-27 hitter, two names
 * with nothing to weigh against each other. The side is the bigger sample, as a name's own line
 * picks it (`wpblPlayerLine`), so a two-way player is matched where they played most. Ranked from
 * the board's own qualified pool, so every name offered is on the table the comparison opens beside.
 * Empty for a player with no line in the span.
 */
export function wpblComparePeers(player: WpblPlayer, players: readonly WpblPlayer[], board: WpblBoard, n = 3): { side: 'hitting' | 'pitching'; self: string; peers: WpblPeer[] } | null {
  const bat = board.batting.get(player.id)
  const pit = board.pitching.get(player.id)
  const pa = bat ? plateAppearances(bat) : 0
  const bf = battersFaced(pit)
  if (!pa && !bf) return null
  const side = bf > pa ? 'pitching' : 'hitting'
  const col = column(board, side, PEER_COLUMN[side])
  const mine = side === 'hitting' ? bat : pit
  const v = col && mine ? col.value(mine) : null
  if (!col || !mine || v == null) return null
  const byId = new Map(players.map(p => [p.id, p]))
  const ranked = rankedRows(board, players, side, col, null).filter(r => r.id !== player.id)
  // Nearest on the figure, the board's own order breaking a tie, so a tie offers the bigger sample.
  const near = ranked.map((r, i) => ({ r, i, d: Math.abs(r.v - v) })).sort((x, y) => x.d - y.d || x.i - y.i)
  return {
    side,
    self: `${cell(col, mine)} ${col.label}`,
    peers: near.slice(0, n).flatMap(({ r }) => {
      const p = byId.get(r.id)
      return p ? [{ player: p, shown: `${cell(col, r.totals)} ${col.label}` }] : []
    }),
  }
}

/**
 * "Kelsie Whitmore 11 HR · Ayami Sato 2 HR · 2026": two players on one stat, from the board, both on
 * ONE side: the word's lean when both have a line there, else the side both have. Never Whitmore's
 * home runs hit beside Sato's allowed, which would compare two different stats. The better figure
 * first, or the one asked for ("fewer"). A player with no line on that side is said in words, not
 * as a 0 the data does not hold. Null when neither has one.
 */
export function wpblCompareAnswer(a: WpblPlayer, b: WpblPlayer, ask: PlayerStatAsk, board: WpblBoard, order: 'more' | 'fewer' | null = null): string | null {
  const own = (p: WpblPlayer) => ({ hitting: board.batting.get(p.id), pitching: board.pitching.get(p.id), overall: board.value?.get(p.id) })
  const ta = own(a), tb = own(b)
  const sides = (['hitting', 'pitching', 'overall'] as const).filter(s => ask.columns[s])
  const both = sides.filter(s => ta[s] && tb[s])
  const side = (ask.lean && both.includes(ask.lean) ? ask.lean : both[0]) ?? (ask.lean && sides.includes(ask.lean) ? ask.lean : sides[0])
  if (!side) return null
  const col = column(board, side, ask.columns[side]!)
  if (!col) return null
  const read = (p: WpblPlayer, t: Totals | undefined) => {
    const shown = t ? cell(col, t) : '—'
    return { p, shown, v: t && shown !== '—' ? col.value(t) : null }
  }
  const rows = [read(a, ta[side]), read(b, tb[side])]
  if (rows.every(r => r.v == null)) return null
  const asc = order === 'fewer' ? true : order === 'more' ? false : !!col.lowerBetter
  rows.sort((x, y) => (x.v == null ? 1 : y.v == null ? -1 : asc ? x.v - y.v : y.v - x.v))
  const word = side === 'pitching' ? 'pitching' : side === 'hitting' ? 'batting' : 'WAR'
  return [...rows.map(r => (r.v == null ? `${r.p.name}: no ${word} line` : `${r.p.name} ${r.shown} ${col.label}`)), board.span].join(' · ')
}

/**
 * "Hunters players over .300": how many of the board's own pool pass the figure, of how many, and
 * who leads them ("4 of 9 players · Denae Benites leads with .552"), or "None of 9 players". The pool
 * is the one the board lists for the team (`team=`, the player's team, as its filter reads it) under
 * its qualifying bar, and the figure is compared as the board prints it, so the count is the rows a
 * reader would count on the page. Null when the board has no such column.
 */
export function wpblListAnswer(ask: { side: 'hitting' | 'pitching'; sort: string; op: 'gt' | 'gte' | 'lt' | 'lte'; value: string; teamId: string | null; noun: string },
  players: readonly WpblPlayer[], board: WpblBoard): string | null {
  const col = column(board, ask.side, ask.sort)
  if (!col) return null
  const down = ask.op === 'lt' || ask.op === 'lte'
  const pool = rankedRows(board, players, ask.side, col, down ? 'asc' : 'desc', ask.teamId ? onTeam(board, ask.teamId) : undefined)
  const want = Number(ask.value.replace(/^\./, '0.'))
  const printed = (r: Ranked) => Number(cell(col, r.totals).replace(/,/g, '').replace(/^\./, '0.').replace(/^-\./, '-0.'))
  const pass = pool.filter(r => {
    const v = printed(r)
    return ask.op === 'gt' ? v > want : ask.op === 'gte' ? v >= want : ask.op === 'lt' ? v < want : v <= want
  })
  const of = `of ${pool.length} ${ask.noun}`
  if (!pass.length) return `None ${of}`
  const top = pass[0]
  const tied = pass.filter(r => cell(col, r.totals) === cell(col, top.totals)).length - 1
  const lead = tied ? `${top.name} and ${tied} more lead with` : `${top.name} leads with`
  return `${pass.length} ${of} · ${lead} ${cell(col, top.totals)}`
}

/** Batters faced, or the outs and the batters who reached where a line does not carry it. */
const battersFaced = (t: WpblPitchingTotals | undefined) => (t ? t.bf || t.outs + t.h + t.bb : 0)

/** The stats a player row shows when only a name was typed, by side, from the board's own columns. */
const LINE_COLUMNS = { hitting: ['avg', 'hr', 'rbi'], pitching: ['era', 'so', 'ip'] } as const
/** Plate appearances or batters faced for a side to count in a two-way player's line. */
const LINE_MIN_SAMPLE = 20

/**
 * ".287 AVG · 3 HR · 12 RBI · 2026": a player's season on their row when the reader typed only a
 * name, which is nearly every search (86 of 116 picks to Nov 29, 2026), so a quick look needs no
 * click. A hitter's line, a pitcher's, or for a two-way player with a real sample on each side the
 * bigger side's line and the other's headline figure (".308 AVG · 0 HR · 2 RBI · 9.00 ERA").
 * Through the board's columns, so a figure reads as the stats table reads it, ERA on the reader's
 * basis included. Null for a player with no line in the span.
 */
export function wpblPlayerLine(player: WpblPlayer, board: WpblBoard): string | null {
  const bat = board.batting.get(player.id)
  const pit = board.pitching.get(player.id)
  const pa = bat ? plateAppearances(bat) : 0
  const bf = pit?.bf ?? 0
  const sides = ([['hitting', pa, bat], ['pitching', bf, pit]] as const)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .filter(([, n], i) => i === 0 || n >= LINE_MIN_SAMPLE)
  // The second side gives its headline figure only: all six ran to two lines on a phone.
  const parts = sides.flatMap(([side, , t], i) => LINE_COLUMNS[side].slice(0, i ? 1 : undefined).flatMap(key => {
    const col = column(board, side, key)
    const value = col && t ? cell(col, t) : '—'
    return value === '—' ? [] : [`${value} ${col!.label}`]
  }))
  return parts.length ? [...parts, board.span].join(' · ') : null
}

/** The fielding line's figures, in the card's Fielding table order, and a field's label there. */
const FIELDING_LINE: (keyof WpblFieldingTotals)[] = ['fpct', 'e', 'po', 'a']
const FIELDING_LABEL: Partial<Record<keyof WpblFieldingTotals, string>> = {
  fpct: 'FPCT', e: 'E', po: 'PO', a: 'A', tc: 'TC', dp: 'DP', pb: 'PB', sba: 'SBA', g: 'G',
}

/**
 * "Bryant fielding" (`field` is `line`) and "Bryant errors" (`e`): the player's fielding over the
 * span, the figures the card's Fielding table prints. Summed here from the lines rather than read off
 * a board, because no board ranks fielding: a fielding average over every position at once compares
 * a catcher with a left fielder. So there is no place on it either. Null for a player with no chances.
 */
export function wpblFieldingAnswer(player: WpblPlayer, field: string, lines: readonly WpblFieldingLine[], schedule: WpblGame[],
  season: number | null, post = false): string | null {
  const mine = lines.filter(l => l.player_id === player.id)
  const t = sumFielding(season == null ? mine : inSeason(mine, schedule, season), schedule, post ? 'postseason' : 'regular')
  if (!t.tc && !t.pb && !t.sba) return null
  const span = `${season == null ? 'career' : String(season)}${post ? ' playoffs' : ''}`
  const shown = (k: keyof WpblFieldingTotals) => {
    const v = t[k]
    if (k === 'fpct') return typeof v === 'number' ? `${fmtRate(v)} FPCT` : null
    return typeof v === 'number' && FIELDING_LABEL[k] ? `${v} ${FIELDING_LABEL[k]}` : null
  }
  const keys = field === 'line' ? FIELDING_LINE : [field as keyof WpblFieldingTotals]
  const parts = keys.map(shown).filter((s): s is string => s != null)
  return parts.length ? [...parts, span].join(' · ') : null
}

/** Who tops the stats table the row links to, ranked as that table ranks. */
export function wpblLeaderPeek(ask: LeaderAsk, players: WpblPlayer[], board: WpblBoard): LeaderPeek | null {
  const col = column(board, ask.side, ask.sort)
  if (!col) return null
  const ranked = rankedRows(board, players, ask.side, col, ask.dir ?? null, ask.teamId ? onTeam(board, ask.teamId) : undefined)
  const top = ranked[0]
  if (!top) return null
  const value = cell(col, top.totals)
  if (value === '—') return null
  const others = ranked.slice(1).filter(r => cell(col, r.totals) === value).length
  return { name: top.name, others, value }
}

/**
 * The top of the board a ranking row opens, for the search box's preview card: the first `n` rows,
 * ranked and qualified as the table is, each with its place ("T-2" when another row prints the same
 * figure). Through the same `rankedRows` as the leader peek, so the card and the row agree.
 */
export function wpblLeaderTop(ask: LeaderAsk, players: WpblPlayer[], board: WpblBoard, n = 5,
  keep?: (player: WpblPlayer, totals: Totals) => boolean): { column: string; rows: { id: string; place: string; name: string; value: string }[] } | null {
  const col = column(board, ask.side, ask.sort)
  if (!col) return null
  const team = ask.teamId
  const ranked = rankedRows(board, players, ask.side, col, ask.dir ?? null,
    team ? (p, t) => boardTeamOf(board, p) === team && (!keep || keep(p, t)) : keep)
  const values = ranked.map(r => cell(col, r.totals))
  const rows = ranked.slice(0, n).flatMap((r, i) => {
    if (values[i] === '—') return []
    const first = values.indexOf(values[i])
    const tied = values.filter(v => v === values[i]).length > 1
    return [{ id: r.id, place: `${tied ? 'T-' : ''}${first + 1}`, name: r.name, value: values[i] }]
  })
  return rows.length ? { column: col.label, rows } : null
}

/** One league figure: what the row says, and the board it opens. */
export interface WpblLeagueAnswer { key: string; title: string; detail: string; href: string }

/**
 * "League AVG .247 · 2026", "HR per team game 0.85 · 2026": the league's own line, through the same
 * column the table prints, so a league ERA is on the reader's ERA basis like every other. A count per
 * game is the count over team games; a rate has no per-game form and offers nothing. With no stat it
 * is the league's line on each side. `columns` is the board column per side, or none for the line.
 */
export function wpblLeagueAnswers(ask: { columns: Partial<Record<LeagueSide, string>>; lean: LeagueSide | null; perGame: boolean; post?: boolean },
  board: WpblBoard): WpblLeagueAnswer[] {
  const span = board.span
  const year = span.split(' ')[0]
  // The Overall side has no Teams board, so its league figure opens the Players board, where the
  // same number heads the column.
  const hrefFor = (side: LeagueSide, sort?: string) => {
    const params = new URLSearchParams({ board: side === 'overall' ? 'players' : 'teams', side, ...(sort ? { sort } : {}) })
    if (year !== 'career') params.set('season', year)
    else if (board.every) params.set('season', 'all')
    if (ask.post) params.set('games', 'post')
    return `/wpbl/stats?${params}`
  }
  const totals: Record<LeagueSide, Totals | null> = {
    hitting: board.league.batting as Totals, pitching: board.league.pitching as Totals,
    // Regular season only, like every Overall figure; null when the board did not read the plays.
    overall: board.value && !ask.post ? leagueValueTotals(board.value.values()) as Totals : null,
  }
  const sides = (Object.keys(ask.columns) as LeagueSide[])
  if (!sides.length) {
    // The line itself: the slash line and the run environment.
    const pick = (side: 'hitting' | 'pitching', keys: string[]) => keys.flatMap(k => {
      const col = column(board, side, k)
      const v = col ? cell(col, totals[side]!) : '—'
      return v === '—' ? [] : [`${v} ${col!.label}`]
    })
    const bat = pick('hitting', ['avg', 'obp', 'slg', 'ops'])
    const pit = pick('pitching', ['era', 'whip', 'k9'])
    return [
      ...(bat.length ? [{ key: `league-line-hitting-${span}`, title: 'League hitting', detail: `${bat.join(' · ')} · ${span}`, href: hrefFor('hitting') }] : []),
      ...(pit.length ? [{ key: `league-line-pitching-${span}`, title: 'League pitching', detail: `${pit.join(' · ')} · ${span}`, href: hrefFor('pitching') }] : []),
    ]
  }
  const side = sides.length > 1 ? (ask.lean ?? 'hitting') : sides[0]
  const col = column(board, side, ask.columns[side]!)
  const lg = totals[side]
  if (!col || !lg) return []
  if (ask.perGame) {
    if (side === 'overall') return []
    const v = col.value(lg)
    if (RATE_COLUMNS.has(col.key) || v == null || !board.teamGames) return []
    return [{ key: `league-pg-${side}-${col.key}-${span}`, title: `${col.label} per team game`, detail: `${(v / board.teamGames).toFixed(2)} · ${span}`, href: hrefFor(side, col.key) }]
  }
  const shown = cell(col, lg)
  if (shown === '—') return []
  return [{ key: `league-${side}-${col.key}-${span}`, title: `League ${col.label}`, detail: `${shown} · ${span}`, href: hrefFor(side, col.key) }]
}

// Figures that are already a rate, so a per-game form of them means nothing.
export const RATE_COLUMNS = new Set(['avg', 'obp', 'slg', 'ops', 'era', 'whip', 'k9', 'bb9', 'hr9', 'kbb', 'babip', 'iso', 'woba', 'wrcPlus', 'opsPlus', 'eraPlus', 'fip', 'kPct', 'bbPct', 'sbPct', 'kbbPct', 'strikePct', 'cswPct', 'lobPct', 'gbPct', 'ldPct', 'fbPct', 'puPct', 'cleanPct', 'loOnPct', 'threeBallPct', 'sbPctA', 'r3Pct'])

type LeagueSide = 'hitting' | 'pitching' | 'overall'


/** The preview card's figures by side: a season's headline eight, two rows of four on the card. */
const PREVIEW_COLUMNS = {
  hitting: ['g', 'avg', 'obp', 'slg', 'hr', 'rbi', 'sb', 'ops'],
  pitching: ['g', 'w', 'l', 'era', 'ip', 'so', 'bb', 'whip'],
} as const

/**
 * The desktop preview card's figures for a player: the bigger side's eight, and a two-way player's
 * other side as well once it has a real sample (LINE_MIN_SAMPLE), as the row's season line does.
 * Through the board's columns, so a figure reads exactly as the stats table prints it. Empty for a
 * player with no line in the span.
 */
export function wpblPreviewLines(player: WpblPlayer, board: WpblBoard): { label: string; stats: { label: string; value: string }[] }[] {
  const bat = board.batting.get(player.id)
  const pit = board.pitching.get(player.id)
  const sides = ([['hitting', bat ? plateAppearances(bat) : 0, bat], ['pitching', pit?.bf ?? 0, pit]] as const)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .filter(([, n], i) => i === 0 || n >= LINE_MIN_SAMPLE)
  return sides.map(([side, , t]) => ({
    label: `${board.span} ${side}`,
    stats: PREVIEW_COLUMNS[side].flatMap(key => {
      const col = column(board, side, key)
      return col && t ? [{ label: col.label, value: cell(col, t) }] : []
    }),
  }))
}

const ordinal = (n: number) => {
  const ten = n % 100
  return `${n}${ten >= 11 && ten <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`
}
const shortDate = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/**
 * The desktop preview card for a club: its place and record in the current season, the standings'
 * own figures, and its last result (a playoff game included) and next game. The table is the
 * regular-season finals only (`computeStandings` reads `standingsFinals`), cut to the season first,
 * since `games` is every season's schedule. Null before the team has a season.
 */
export function wpblClubPreview(team: WpblTeam, teams: WpblTeam[], games: WpblGame[], abbr: (id: string) => string) {
  const season = currentSeason(games)
  if (season == null) return null
  const year = gamesInSeason(games, season)
  const table = computeStandings(teams, year)
  const at = table.findIndex(r => r.team.id === team.id)
  const row = table[at]
  if (!row) return null
  const mine = year.filter(g => g.home_team_id === team.id || g.away_team_id === team.id)
  const last = mine.filter(g => g.status === 'final').sort((a, b) => b.game_date.localeCompare(a.game_date))[0]
  const next = mine.filter(g => g.status === 'scheduled').sort((a, b) => a.game_date.localeCompare(b.game_date))[0]
  const result = (g: WpblGame) => {
    const home = g.home_team_id === team.id
    const us = (home ? g.home_score : g.away_score) ?? 0
    const them = (home ? g.away_score : g.home_score) ?? 0
    return `${us > them ? 'W' : 'L'} ${us}–${them} ${home ? 'vs' : 'at'} ${abbr(home ? g.away_team_id : g.home_team_id)}`
  }
  const facts = [
    ...(last ? [{ label: 'Last', value: `${shortDate(last.game_date)} · ${result(last)}` }] : []),
    ...(next ? [{ label: 'Next', value: `${shortDate(next.game_date)} · ${next.home_team_id === team.id ? 'vs' : 'at'} ${abbr(next.home_team_id === team.id ? next.away_team_id : next.home_team_id)}` }] : []),
  ]
  const diff = row.runsFor - row.runsAgainst
  return {
    kicker: `${row.wins}–${row.losses} · ${ordinal(at + 1)}${row.gamesBack ? ` · ${row.gamesBack.toFixed(1)} GB` : ''}`,
    lines: [{
      label: `${season} standings`,
      stats: [
        { label: 'W', value: String(row.wins) },
        { label: 'L', value: String(row.losses) },
        { label: 'PCT', value: fmtRate(row.pct) },
        { label: 'GB', value: row.gamesBack ? row.gamesBack.toFixed(1) : '—' },
        { label: 'RS', value: String(row.runsFor) },
        { label: 'RA', value: String(row.runsAgainst) },
        // A true minus, as the Teams board draws its signed figures.
        { label: 'DIFF', value: diff > 0 ? `+${diff}` : diff < 0 ? `−${-diff}` : '0' },
        { label: 'STRK', value: row.streak ? `${row.streak.type}${row.streak.count}` : '—' },
      ],
    }],
    facts,
  }
}
