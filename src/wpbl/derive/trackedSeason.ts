import { aggregateTracking, trackedMinBalls, trackedMinPitches, type TrackingBoard } from '../tracking'
import { expectedStats, fitContactModel, joinBalls, xRates, type ContactModel, type ExpectedStats } from './expectedStats'
import { wobaWeights } from './linearWeights'
import { buildRunExpectancy, playRunValues } from './runExpectancy'
import { runEnvironmentCurrent, type WpblRunEnvironment } from './runEnvironment'
import { explorerPitches, type ExplorerPitch } from './pitchExplorer'
import { DISCIPLINE_RATES, disciplineMin, rateOf, tallyDisciplineBy, type DisciplineCounts, type DisciplineRate } from './discipline'
import { stuffByPitchType, type StuffRow } from './stuff'
import { countsInStandings, scopedLines, seasonOf, type SeasonScope } from '../season'
import { seasonClubs, withSeasonClubs } from '../stats'
import type { WpblLogPlay } from '../api/plays'
import type { WpblExplorerPitchRow, WpblPricedBallRow } from '../api/tracking'
import type { WpblBattingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblTrackingBoardRows, WpblTrackPitchType } from '../types'

// ─── The Tracked board's derivations, for the board and for the stored seasons ──────
//
// ONE PLACE FOR BOTH. The Tracked board (TrackingView.tsx) builds its cards from these, and
// scripts/compute-wpbl-tracked-seasons.ts runs the same functions over the same reads to store each
// player's figures and percentiles in `wpbl_tracked_seasons`, which the player page reads in a few
// rows instead of every pitch of the season (owner, Dec 12, 2026: speed on the reader's end first).
// Two copies would drift, and a player page that disagreed with the board it links to would be
// wrong in a way nothing reports.

/** One season's games, or the whole schedule for "every season" (null). */
export const seasonGames = <G extends Pick<WpblGame, 'game_date'>>(games: G[], season: number | null): G[] =>
  season == null ? games : games.filter(g => g.game_date != null && seasonOf({ game_date: g.game_date }) === season)

/** The roster labeled with the team each played for that season (`seasonClubs`); the lines are one
 *  season's already. */
export const trackedPlayers = (players: WpblPlayer[], batting: WpblBattingLine[], pitching: WpblPitchingLine[]): WpblPlayer[] =>
  withSeasonClubs(players, seasonClubs(batting, pitching, players))

/** The board's leader lists. Every row is one season's already (cut by the caller). */
export function trackedBoard(
  track: WpblTrackingBoardRows, pitchTypes: WpblTrackPitchType[], players: WpblPlayer[], pitching: WpblPitchingLine[],
  games: WpblGame[], scope: SeasonScope, opts: { ungated?: boolean } = {},
): TrackingBoard {
  return aggregateTracking({ ...track, pitchTypes }, players, pitching, games, scope, opts)
}

export interface ExpectedFit {
  joined: ReturnType<typeof joinBalls>
  index: Map<string, number>
  model: ContactModel
}

/** The contact model, fit once to every ball the league has tracked, both kinds of game, so a
 *  slice is priced by the same contact; the slice only picks which plate appearances are summed. */
export function fitExpected(plays: readonly WpblLogPlay[], priced: readonly WpblPricedBallRow[]): ExpectedFit | null {
  if (plays.length === 0 || priced.length === 0) return null
  const joined = joinBalls(plays as WpblLogPlay[], priced as WpblPricedBallRow[])
  const keys = [...joined.keys()]
  const index = new Map(keys.map((k, i) => [k, i]))
  const model = fitContactModel(keys.map(k => { const j = joined.get(k)!; return { exit: j.ball.exit, launch: j.ball.launch, result: j.result } }))
  return { joined, index, model }
}

/**
 * Expected stats for one season's plays and one slice. The wOBA weights are the Players board's:
 * the stored table while it is current for this season, else priced from the season's own
 * regular-season plays, the same rule as StatsView's.
 */
export function trackedXStats(
  fit: ExpectedFit, seasonPlays: WpblLogPlay[], games: WpblGame[], season: number | null,
  scope: SeasonScope, env: WpblRunEnvironment | null,
): ExpectedStats | null {
  const sGames = seasonGames(games, season)
  const byId = new Map(sGames.map(g => [g.id, g]))
  const regular = seasonPlays.filter(p => { const g = byId.get(p.game_id); return g ? countsInStandings(g) : true })
  const w = runEnvironmentCurrent(env, sGames) && env
    ? env.woba_weights
    : wobaWeights(playRunValues(regular, sGames, buildRunExpectancy(regular, sGames)))
  if (!w) return null
  return expectedStats(scopedLines(seasonPlays, games, scope), fit.joined, fit.model, w, k => fit.index.get(k))
}

/** The season's pitches, each tied to its play and its players. Feed pitch types only, as the
 *  pitch-type table reads them. The caller cuts the result to the season. */
export const trackedPitches = (rows: WpblExplorerPitchRow[], plays: WpblLogPlay[], players: WpblPlayer[]): ExplorerPitch[] =>
  explorerPitches(rows, plays, players, { estimate: false })

export interface TrackedDiscipline {
  hitting: Map<string, DisciplineCounts>
  pitching: Map<string, DisciplineCounts>
}

export function trackedDiscipline(seasonPitches: ExplorerPitch[], games: WpblGame[], scope: SeasonScope): TrackedDiscipline {
  const pitches = scopedLines(seasonPitches, games, scope)
  return {
    hitting: tallyDisciplineBy(pitches, p => p.batterId),
    pitching: tallyDisciplineBy(pitches, p => p.pitcherId),
  }
}

/** The stuff grade (stuff.ts): fit to the whole season's swings, graded over the slice. */
export function trackedStuff(seasonPitches: ExplorerPitch[], games: WpblGame[], scope: SeasonScope, players: WpblPlayer[]) {
  const throws = new Map(players.map(p => [p.id, p.throws]))
  return stuffByPitchType(seasonPitches, scopedLines(seasonPitches, games, scope), id => throws.get(id))
}

// ─── Each player's figures and percentiles, for the stored seasons ────────────────

/** Bump when a stored row's meaning changes (a stat added, a gate moved): a reader shows only rows
 *  of this version, so the strip waits for the job rather than mixing two definitions. */
export const TRACKED_SEASONS_VERSION = 1

export type TrackedRole = 'hitting' | 'pitching'

export interface TrackedStatDef {
  key: string
  role: TrackedRole
  label: string
  better: 'high' | 'low'
  /** Decimal places the figure prints at; ties are ranked at that precision, as percentiles.ts
   *  ranks them at their printed form. A share is stored from 0 to 1 and printed as a percent. */
  places: number
  percent?: boolean
  /** What `n` counts. */
  unit: string
}

/** The strip's stats, in render order. Only what the Tracked board ranks, by its own gates. */
export const TRACKED_STATS: readonly TrackedStatDef[] = [
  { key: 'exit', role: 'hitting', label: 'Exit velocity', better: 'high', places: 1, unit: 'balls in play' },
  { key: 'hardHit', role: 'hitting', label: 'Hard-hit%', better: 'high', places: 1, percent: true, unit: 'balls in play' },
  { key: 'xwoba', role: 'hitting', label: 'xwOBA', better: 'high', places: 3, unit: 'balls in play' },
  { key: 'chase', role: 'hitting', label: 'Chase%', better: 'low', places: 1, percent: true, unit: 'pitches out of the zone' },
  { key: 'zoneContact', role: 'hitting', label: 'Z-Contact%', better: 'high', places: 1, percent: true, unit: 'swings in the zone' },
  { key: 'fbVelo', role: 'pitching', label: 'Fastball velocity', better: 'high', places: 1, unit: 'fastballs' },
  { key: 'spin', role: 'pitching', label: 'Spin', better: 'high', places: 0, unit: 'pitches' },
  { key: 'xwoba', role: 'pitching', label: 'xwOBA against', better: 'low', places: 3, unit: 'balls in play' },
  { key: 'zone', role: 'pitching', label: 'Zone%', better: 'high', places: 1, percent: true, unit: 'located pitches' },
  { key: 'chase', role: 'pitching', label: 'Chase%', better: 'high', places: 1, percent: true, unit: 'pitches out of the zone' },
  { key: 'xWhiff', role: 'pitching', label: 'xWhiff%', better: 'high', places: 1, percent: true, unit: 'graded pitches' },
]

/** One stat for one player. `rank`, `of` and `pct` are null below the gate: a figure with its
 *  sample and no percentile, since there is no honest one (percentiles.ts says why). */
export interface TrackedStat {
  key: string
  value: number
  n: number
  gate: number
  rank: number | null
  of: number
  /** 0 = worst of the qualified, 1 = best; direction-aware, as percentiles.ts's. */
  pct: number | null
}

/** One player's role in one slice of one season. */
export interface TrackedSeasonRow {
  season: number
  scope: SeasonScope
  player_id: string
  role: TrackedRole
  stats: TrackedStat[]
}

/** Raw figures per stat key, per player, with each stat's gate. */
type Figures = Map<string, { gate: number; byPlayer: Map<string, { value: number; n: number }> }>

const round = (v: number, places: number) => Math.round(v * 10 ** places) / 10 ** places

/** Every player's ranked stats from the raw figures, by `TRACKED_STATS`. */
export function rankTracked(figures: Record<TrackedRole, Figures>, season: number, scope: SeasonScope): TrackedSeasonRow[] {
  const rows = new Map<string, TrackedSeasonRow>()
  for (const def of TRACKED_STATS) {
    const f = figures[def.role].get(def.key)
    if (!f) continue
    const shown = (v: number) => round(def.percent ? 100 * v : v, def.places)
    const field = [...f.byPlayer.values()].filter(x => x.n >= f.gate).map(x => shown(x.value))
    for (const [pid, x] of f.byPlayer) {
      const k = `${pid}|${def.role}`
      const row = rows.get(k) ?? { season, scope, player_id: pid, role: def.role, stats: [] }
      rows.set(k, row)
      let rank: number | null = null, pct: number | null = null
      if (x.n >= f.gate) {
        const mine = shown(x.value)
        const better = field.filter(v => (def.better === 'high' ? v > mine : v < mine)).length
        const worse = field.filter(v => (def.better === 'high' ? v < mine : v > mine)).length
        const tied = Math.max(0, field.length - better - worse - 1)
        rank = better + 1
        pct = field.length <= 1 ? 1 : Math.max(0, Math.min(1, (worse + 0.5 * tied) / (field.length - 1)))
      }
      row.stats.push({ key: def.key, value: x.value, n: x.n, gate: f.gate, rank, of: field.length, pct })
    }
  }
  return [...rows.values()].sort((a, b) => a.player_id.localeCompare(b.player_id) || a.role.localeCompare(b.role))
}

export interface TrackedSeasonInputs {
  season: number
  scope: SeasonScope
  /** The whole schedule. */
  games: WpblGame[]
  /** The roster as it stands. */
  players: WpblPlayer[]
  /** Every row below is this season's already. */
  track: WpblTrackingBoardRows
  pitchTypes: WpblTrackPitchType[]
  batting: WpblBattingLine[]
  pitching: WpblPitchingLine[]
  seasonPlays: WpblLogPlay[]
  seasonPitches: ExplorerPitch[]
  fit: ExpectedFit | null
  env: WpblRunEnvironment | null
}

/**
 * Every player's tracked figures for one season and slice, as the Tracked board computes them, and
 * where each stands among the players past the board's own gate for it.
 */
export function trackedSeasonRows(i: TrackedSeasonInputs): TrackedSeasonRow[] {
  const players = trackedPlayers(i.players, i.batting, i.pitching)
  const board = trackedBoard(i.track, i.pitchTypes, players, i.pitching, i.games, i.scope, { ungated: true })
  const gated = trackedBoard(i.track, i.pitchTypes, players, i.pitching, i.games, i.scope)
  const g = gated.gameCount
  if (g === 0) return []
  const hitting: Figures = new Map(), pitching: Figures = new Map()
  const put = (fig: Figures, key: string, gate: number, pid: string | undefined | null, value: number | null, n: number) => {
    if (!pid || value == null || !Number.isFinite(value) || n <= 0) return
    const f = fig.get(key) ?? { gate, byPlayer: new Map() }
    f.byPlayer.set(pid, { value, n })
    fig.set(key, f)
  }

  for (const l of board.exitLeaders) {
    put(hitting, 'exit', gated.minBalls, l.player?.id, l.avgExit, l.count)
    put(hitting, 'hardHit', gated.minBalls, l.player?.id, l.hard / l.count, l.count)
  }
  for (const l of board.fastballLeaders) put(pitching, 'fbVelo', gated.minPitches, l.player?.id, l.avgFb, l.count)
  for (const l of board.spinLeaders) put(pitching, 'spin', gated.minPitches, l.player?.id, l.avgSpin, l.count)

  if (i.fit) {
    const x = trackedXStats(i.fit, i.seasonPlays, i.games, i.season, i.scope, i.env)
    const minBip = trackedMinBalls(g)
    if (x) {
      for (const [role, m] of [['hitting', x.batting], ['pitching', x.pitching]] as const) {
        for (const [pid, t] of m) put(role === 'hitting' ? hitting : pitching, 'xwoba', minBip, pid, xRates(t, x.scale).xwoba, t.bip)
      }
    }
  }

  if (i.seasonPitches.length > 0) {
    const d = trackedDiscipline(i.seasonPitches, i.games, i.scope)
    const rate = (fig: Figures, role: TrackedRole, counts: Map<string, DisciplineCounts>, k: DisciplineRate) => {
      const gate = disciplineMin(role, k, g)
      for (const [pid, c] of counts) put(fig, k, gate, pid, rateOf(c, k), DISCIPLINE_RATES[k].den(c))
    }
    rate(hitting, 'hitting', d.hitting, 'chase')
    rate(hitting, 'hitting', d.hitting, 'zoneContact')
    rate(pitching, 'pitching', d.pitching, 'zone')
    rate(pitching, 'pitching', d.pitching, 'chase')

    // A pitcher's expected whiff rate over everything they threw: each type's grade weighted by how
    // many of it, so a mix that leans on breaking balls earns what those breaking balls earn.
    const byPitcher = new Map<string, { n: number; sum: number }>()
    for (const r of trackedStuff(i.seasonPitches, i.games, i.scope, i.players).rows as StuffRow[]) {
      const a = byPitcher.get(r.pitcherId) ?? { n: 0, sum: 0 }
      a.n += r.pitches; a.sum += r.xWhiff * r.pitches
      byPitcher.set(r.pitcherId, a)
    }
    const gate = trackedMinPitches(g)
    for (const [pid, a] of byPitcher) put(pitching, 'xWhiff', gate, pid, a.sum / a.n, a.n)
  }

  return rankTracked({ hitting, pitching }, i.season, i.scope)
}
