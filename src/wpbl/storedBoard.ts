// The stats table as data: one span's columns and every player's totals, and the table's own ranking
// of them. Split out of searchAnswers.ts (Dec 19, 2026) so the Discord bot's /ask can rank at the
// edge from the stored season rows, the same code the search box and the answer pages rank with, so
// the three cannot disagree about who leads.
//
// RUNS IN A PAGES FUNCTION (functions/discord/wpbl.ts), so it imports nothing that reaches the
// Supabase client or a Vite asset: no ./api, no ./constants (the logos). searchAnswers.ts holds
// everything that reads, and builds a board from the lines when the stored rows are stale.

import { OVR_COLS, hittingColumns, pitchingColumns, type Col, type WpblLeagueLine } from './statColumns'
import { plateAppearances, wpblQualifiers, type EraBasis, type FipWeights, type WpblBattingTotals, type WpblPitchingTotals } from './stats'
import { countsInStandings, gamesInSeason, seasonsOnRecord, standingsFinals, type SeasonScope } from './season'
import type { PlayerSeasonsView } from './derive/playerSeasons'
import { compareRows, overallSample } from './leaderOrder'
import type { WobaWeights } from './derive/linearWeights'
import type { WpblValueTotals } from './derive/playerValue'
import type { WpblGame, WpblPlayer, WpblTeam } from './types'
import type { RankSide } from '../league/finderParse'
import type { LeaderAsk } from '../mlb/state/SearchBridgeContext'

export type Totals = WpblBattingTotals | WpblPitchingTotals | WpblValueTotals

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
/** What a board is built for: the span, its schedule and players, and how ERA prints. */
export interface StoredBoardInput {
  /** The year, or null for every season. */
  season: number | null
  schedule: WpblGame[]
  players: WpblPlayer[]
  teams: WpblTeam[]
  fmtEra: (v: number | null) => string
  eraBasis: EraBasis
  /** The slice: the regular season (the table's default) or the playoffs ("playoff hr leaders"). WAR
   *  is regular season only, like every engine it is built from, so a playoff board has none. */
  scope?: SeasonScope
}

/** The same board from a season's stored rows (derive/playerSeasons.ts), already known current. */
export function storedWpblBoard(i: StoredBoardInput, stored: PlayerSeasonsView): WpblBoard {
  const games = i.season == null ? i.schedule : gamesInSeason(i.schedule, i.season)
  const scope = i.scope ?? 'regular'
  return assembleBoard(i, games, {
    batting: new Map(stored.batting(scope).map(s => [s.player.id, s.totals])),
    pitching: new Map(stored.pitching(scope).map(s => [s.player.id, s.totals])),
    league: stored.league(scope),
    wWeights: stored.weights.woba, fWeights: stored.weights.fip,
    value: new Map(stored.value(scope).map(s => [s.player.id, s.totals])),
    clubs: stored.clubs,
  })
}

export function assembleBoard(
  i: Pick<StoredBoardInput, 'season' | 'teams' | 'fmtEra' | 'eraBasis' | 'scope'>,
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
/** A career span over more than one season on record: the stats table's "All seasons". */
export function everySeason(season: number | null, schedule: WpblGame[]): boolean {
  return season == null && seasonsOnRecord(schedule).length > 1
}

export function column(board: WpblBoard, side: RankSide, key: string): Col<Totals> | null {
  return board.columns[side].find(c => c.key === key) ?? null
}

export function cell(col: Col<Totals>, t: Totals): string {
  if (col.display) return col.display(t)
  const v = col.value(t)
  return v == null ? '—' : String(v)
}

/** A team's players for the board's span: each one's team that season, the roster's only for a
 *  player with no line in it (who is on no board anyway). */
export const boardTeamOf = (board: Pick<WpblBoard, 'clubs'>, p: Pick<WpblPlayer, 'id' | 'team_id'>): string | null =>
  board.clubs.get(p.id) ?? p.team_id

export const onTeam = (board: WpblBoard, teamId: string) => (p: WpblPlayer) => boardTeamOf(board, p) === teamId

export type Ranked = { id: string; name: string; totals: Totals; sample: number; v: number }

/** Every player the stats table would list for this sort, in its order: the qualified pool when the
 *  bar is in force, nulls dropped, ties to the bigger sample. The one ranking the leader peek and a
 *  player's rank both read, so "leads with 11" and "1st" cannot disagree. */
export function rankedRows(board: WpblBoard, players: readonly WpblPlayer[], side: RankSide, col: Col<Totals>, dir: 'asc' | 'desc' | null,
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

