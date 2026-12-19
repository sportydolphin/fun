import { SWEET_SPOT, aggregateTracking, outcomeMin, trackedMinBalls, trackedMinPitches, type TrackingBoard } from '../tracking'
import { expectedStats, fitContactModel, isBarrel, joinBalls, xRates, type ContactModel, type ExpectedStats, type PricedBall, type XLine } from './expectedStats'
import { wobaWeights } from './linearWeights'
import { buildRunExpectancy, playRunValues, type RunValueGame } from './runExpectancy'
import { countValues } from './countValue'
import { pitchWorthKey, pitchWorths } from './pitchValue'
import type { WpblValueTotals } from './playerValue'
import { runEnvironmentCurrent, type WpblRunEnvironment } from './runEnvironment'
import { explorerPitches, type ExplorerPitch } from './pitchExplorer'
import { DISCIPLINE_RATES, disciplineMin, rateOf, tallyDisciplineBy, type DisciplineCounts, type DisciplineRate } from './discipline'
import { pitchGroupOf, stuffByPitchType, type PitchGroup, type StuffRow } from './stuff'
import { defenseIndex } from './fielding'
import { MIN_POP_THROWS, outfieldLines, popLines, type CatchModel, type CatcherThrow, type FieldedBall } from './trackedFielding'
import { median, pitcherTempo, tempoMinGaps } from './tempo'
import { hitterZoneMaps } from './zoneMap'
import { TEAM_ROLE, TRACKED_STATS, type TrackedArsenalType, type TrackedRole, type TrackedSeasonRow, type TrackedSplit } from './trackedSeasonRow'
import { pitchArsenal } from './pitchArsenal'
import { isSwing } from './discipline'
import { battingTeamOf, pitchingTeamOf, totalBases } from './pitchExplorer'
import { countsInStandings, scopedLines, seasonOf, type SeasonScope } from '../season'
import { ERA_BASIS_CANONICAL, plateAppearances, seasonClubs, withSeasonClubs } from '../stats'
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
  games: WpblGame[], scope: SeasonScope, opts: Parameters<typeof aggregateTracking>[5] = {},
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
  /** Who each play is filed under: its batter and pitcher, or for the team rows their teams. The
   *  wOBA weights are priced from the plays as they are, whoever they are filed under. */
  relabel?: (p: WpblLogPlay) => WpblLogPlay,
): ExpectedStats | null {
  const sGames = seasonGames(games, season)
  const byId = new Map(sGames.map(g => [g.id, g]))
  const regular = seasonPlays.filter(p => { const g = byId.get(p.game_id); return g ? countsInStandings(g) : true })
  const w = runEnvironmentCurrent(env, sGames) && env
    ? env.woba_weights
    : wobaWeights(playRunValues(regular, sGames, buildRunExpectancy(regular, sGames)))
  if (!w) return null
  const sliced = scopedLines(seasonPlays, games, scope)
  return expectedStats(relabel ? sliced.map(relabel) : sliced, fit.joined, fit.model, w, k => fit.index.get(k))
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
export function trackedStuff(
  seasonPitches: ExplorerPitch[], games: WpblGame[], scope: SeasonScope, players: WpblPlayer[],
  groupOf?: (p: ExplorerPitch) => string | null,
) {
  const throws = new Map(players.map(p => [p.id, p.throws]))
  return stuffByPitchType(seasonPitches, scopedLines(seasonPitches, games, scope), id => throws.get(id), undefined, groupOf)
}

// ─── Each player's figures and percentiles, for the stored seasons ────────────────

const SPLIT_GROUPS: readonly PitchGroup[] = ['fastball', 'breaking', 'offspeed']

/**
 * Each hitter's season by the group of the pitch: the pitches seen and swung at, and every plate
 * appearance by the pitch it ended on. FEED TYPES ONLY: a hitter's pitches come from every pitcher
 * they faced, too few of any one to estimate an untyped pitch from, so an untyped one is left out
 * rather than guessed (83% of 2026's carry a type).
 */
export function trackedSplits(seasonPitches: readonly ExplorerPitch[], games: WpblGame[], scope: SeasonScope): Map<string, TrackedSplit[]> {
  const by = new Map<string, Map<PitchGroup, TrackedSplit>>()
  for (const p of scopedLines([...seasonPitches], games, scope)) {
    if (!p.batterId || p.estimated) continue
    const group = pitchGroupOf(p.type)
    if (!group) continue
    const mine = by.get(p.batterId) ?? new Map<PitchGroup, TrackedSplit>()
    const t = mine.get(group) ?? { group, pitches: 0, called: 0, swings: 0, whiffs: 0, ab: 0, h: 0, hr: 0, bb: 0, so: 0, tb: 0 }
    t.pitches++
    if (p.call) {
      t.called++
      if (isSwing(p.call)) t.swings++
      if (p.call === 'swinging') t.whiffs++
    }
    if (p.final && p.pa) {
      t.ab += p.pa.ab; t.h += p.pa.h; t.hr += p.pa.hr; t.bb += p.pa.bb; t.so += p.pa.so
      t.tb += totalBases(p)
    }
    mine.set(group, t)
    by.set(p.batterId, mine)
  }
  const out = new Map<string, TrackedSplit[]>()
  for (const [pid, m] of by) out.set(pid, SPLIT_GROUPS.flatMap(g => m.get(g) ?? []))
  return out
}

/** Raw figures per stat key, per player, with each stat's gate. */
type Figures = Map<string, { gate: number; byPlayer: Map<string, { value: number; n: number }> }>
export type Put = (fig: Figures, key: string, gate: number, id: string | null | undefined, value: number | null, n: number) => void

/**
 * The percentile panel's rates (docs/SAVANT_PLAN.md), filed by `keyOf` under a player or a team:
 * Barrel% and Sweet-spot% over the priced balls, Whiff% over the swings, K% and BB% off the box
 * score, extension over the pitches. `gate` is the side's bar for a stat, or 0 for the team rows.
 */
export function panelRates(
  put: Put, fig: { hitting: Figures; pitching: Figures },
  src: {
    balls: readonly PricedBall[] | null
    discipline: { hitting: Map<string, DisciplineCounts>; pitching: Map<string, DisciplineCounts> } | null
    batting: readonly WpblBattingLine[]; pitching: readonly WpblPitchingLine[]
    pitches: readonly ExplorerPitch[]
    lineKey: (l: Pick<WpblBattingLine, 'player_id' | 'team_id'>) => string | null
    pitchKey: (p: ExplorerPitch) => string | null
  },
  gate: (stat: 'barrel' | 'whiffHit' | 'whiffPit' | 'kHit' | 'kPit' | 'bbPit' | 'extension') => number,
) {
  const tally = <T>(rows: Iterable<T>, keyOf: (r: T) => string | null | undefined, add: (a: number[], r: T) => void, size: number) => {
    const m = new Map<string, number[]>()
    for (const r of rows) {
      const k = keyOf(r)
      if (!k) continue
      add(m.get(k) ?? m.set(k, new Array(size).fill(0)).get(k)!, r)
    }
    return m
  }
  if (src.balls) {
    // [balls, barrels, sweet spots]. Filed by the ball's batter, which the team rows have already
    // relabeled to the batter's team.
    const byBatter = tally(src.balls, b => b.batter_id, (a, b) => {
      a[0]++
      if (isBarrel(b.xba, b.xslg)) a[1]++
      if (b.launch >= SWEET_SPOT.min && b.launch <= SWEET_SPOT.max) a[2]++
    }, 3)
    for (const [k, [n, barrels, sweet]] of byBatter) {
      put(fig.hitting, 'barrel', gate('barrel'), k, barrels / n, n)
      put(fig.hitting, 'sweetSpot', 0, k, sweet / n, n)
    }
  }
  if (src.discipline) {
    for (const [k, c] of src.discipline.hitting) put(fig.hitting, 'whiff', gate('whiffHit'), k, rateOf(c, 'whiff'), DISCIPLINE_RATES.whiff.den(c))
    for (const [k, c] of src.discipline.pitching) put(fig.pitching, 'whiff', gate('whiffPit'), k, rateOf(c, 'whiff'), DISCIPLINE_RATES.whiff.den(c))
  }
  // [plate appearances, strikeouts, walks]
  for (const [k, [pa, so, bb]] of tally<WpblBattingLine>(src.batting, src.lineKey, (a, l) => { a[0] += plateAppearances(l); a[1] += l.so; a[2] += l.bb }, 3)) {
    put(fig.hitting, 'kPct', gate('kHit'), k, so / pa, pa)
    put(fig.hitting, 'bbPct', 0, k, bb / pa, pa)
  }
  // [batters faced, strikeouts, walks]. A line without its batters faced is left out whole, so the
  // strikeouts are never over a short denominator (2026 has none).
  for (const [k, [bf, so, bb]] of tally<WpblPitchingLine>(src.pitching.filter(l => l.bf != null), src.lineKey, (a, l) => { a[0] += l.bf ?? 0; a[1] += l.so; a[2] += l.bb }, 3)) {
    put(fig.pitching, 'kPct', gate('kPit'), k, so / bf, bf)
    put(fig.pitching, 'bbPct', gate('bbPit'), k, bb / bf, bf)
  }
  // [pitches, feet]
  for (const [k, [n, feet]] of tally(src.pitches.filter(p => p.extension != null && p.extension > 0), src.pitchKey, (a, p) => { a[0]++; a[1] += p.extension! }, 2)) {
    put(fig.pitching, 'extension', gate('extension'), k, feet / n, n)
  }
}

// ─── xERA and the run values (docs/SAVANT_PLAN.md, step 1b) ──────────────────────

/** What puts a pitcher's expected line on the ERA scale, for one slice. */
export interface EraScale {
  /** The slice's league ERA, per `ERA_BASIS_CANONICAL` innings. */
  lgEra: number
  /** Base Runs' advancement multiplier, fit so the league's expected line scores the league's runs. */
  advance: number
  /** The league's expected runs per expected out, which `lgEra` stands for. */
  lgPerOut: number
}

/** Base Runs' parts from an expected line: runners (A), advancement before the multiplier (B), outs
 *  (C) and home runs (D). Outs are the plate appearances that neither hit nor reached, so a sacrifice
 *  counts as one, as it is. */
function baseRunsParts(t: XLine): { a: number; b: number; c: number; d: number } {
  return {
    a: t.xh + t.reach - t.xhr,
    b: 1.4 * t.xtb - 0.6 * t.xh - 3 * t.xhr + 0.1 * t.reach,
    c: t.wDen - t.xh - t.reach,
    d: t.xhr,
  }
}

function runsPerOut(t: XLine, advance: number): number | null {
  const { a, b, c, d } = baseRunsParts(t)
  const bb = b * advance
  if (c <= 0 || bb + c <= 0) return null
  return ((a * bb) / (bb + c) + d) / c
}

/** The slice's constants, from the box score's innings, runs and batters faced and the league's
 *  expected line. A pitching line without batters faced is left out whole. */
export function eraScale(lines: readonly WpblPitchingLine[], x: ExpectedStats): EraScale | null {
  let er = 0, outs = 0, bf = 0, r = 0
  for (const l of lines) {
    if (l.bf == null) continue
    er += l.er; outs += l.outs; bf += l.bf; r += l.r
  }
  if (outs === 0 || bf === 0) return null
  // The league's runs over the expected line's own plate appearances, at the box score's rate, and the
  // multiplier that makes Base Runs score exactly that: A·B/(B + C) + D = R, solved for B.
  const { a, b, c, d } = baseRunsParts(x.league)
  const target = (r / bf) * x.league.wDen - d
  if (b <= 0 || target <= 0 || a <= target) return null
  const advance = (target * c) / (a - target) / b
  const lgPerOut = runsPerOut(x.league, advance)
  if (!lgPerOut) return null
  return { lgEra: (er / (outs / 3)) * ERA_BASIS_CANONICAL, advance, lgPerOut }
}

/**
 * xERA: a pitcher's expected runs per out against the league's, on the league's ERA. The runs are Base
 * Runs over the expected line, each tracked ball counted as its expected hits, total bases and home
 * runs (the contact model's), the walks, hit batters and strikeouts as they were. The league's own line
 * comes out at the league's ERA, and the box score's earned share and outs per inning cancel in the ratio.
 *
 * NOT A STRAIGHT LINE FROM xwOBA, WHICH IS SAVANT'S SHAPE. In this league's run environment linear
 * weights reach zero runs near a .250 xwOBA, so a straight line put 2026's best contact against (.254,
 * a 1.83 ERA) at 0.07 and anything lower below zero. Base Runs scores runners by how many get on and
 * how far they are moved, so a pitcher who allows few of either is never scored below zero. Its ranks
 * can differ a little from xwOBA's, since home runs and walks weigh differently in the two.
 */
export function xEra(t: XLine, s: EraScale): number | null {
  const mine = runsPerOut(t, s.advance)
  return mine == null ? null : (s.lgEra * mine) / s.lgPerOut
}

/** Runs against an average pitcher over the batters faced, on linear weights: the mirror of WAR's
 *  batting runs (wRAA), so a batter's run value and the pitcher's add to nothing over the league. */
export function pitchingRuns(t: XLine, league: XLine): number | null {
  if (t.wDen <= 0 || league.wDen <= 0) return null
  return -(t.wNum - (league.wNum / league.wDen) * t.wDen)
}

const RUN_GROUP_KEY: Record<PitchGroup, string> = { fastball: 'fbRuns', breaking: 'brRuns', offspeed: 'osRuns' }

/**
 * Each pitcher's run value by group of pitch: every pitch priced off the count it moved
 * (derive/pitchValue.ts), from the pitcher's side. The run table and the count prices are the regular
 * season's whatever the slice, as WAR prices the playoffs. Feed types only, like the splits.
 */
export function pitchGroupRuns(
  seasonPlays: readonly WpblLogPlay[], games: WpblGame[], season: number, scope: SeasonScope,
  seasonPitches: readonly ExplorerPitch[], keyOf: (p: ExplorerPitch) => string | null,
): Map<string, Map<PitchGroup, { n: number; runs: number }>> {
  const out = new Map<string, Map<PitchGroup, { n: number; runs: number }>>()
  const sGames = seasonGames(games, season) as RunValueGame[]
  const byId = new Map(sGames.map(g => [g.id, g]))
  const regular = seasonPlays.filter(p => { const g = byId.get(p.game_id); return g ? countsInStandings(g) : false })
  if (regular.length === 0) return out
  const table = buildRunExpectancy(regular, sGames)
  const counts = countValues(playRunValues(regular, sGames, table))
  // Every game of the slice read as one that counts, so the playoffs are priced too (`playRunValues`
  // keeps the regular season only).
  const every = sGames.map(g => ({ ...g, counts_in_standings: true, game_type: 'regular' })) as RunValueGame[]
  const worths = pitchWorths(playRunValues(scopedLines([...seasonPlays], games, scope), every, table), counts)
  for (const p of scopedLines([...seasonPitches], games, scope)) {
    const group = p.estimated ? null : pitchGroupOf(p.type)
    const key = keyOf(p)
    if (!group || !key || p.playSequence == null || p.pitchIndex == null) continue
    const w = worths.get(pitchWorthKey(p.game_id, p.playSequence, p.pitchIndex))
    if (w == null) continue
    const mine = out.get(key) ?? new Map<PitchGroup, { n: number; runs: number }>()
    const t = mine.get(group) ?? { n: 0, runs: 0 }
    t.n++; t.runs -= w
    mine.set(group, t)
    out.set(key, mine)
  }
  return out
}

/** WAR's parts the panel's Value rows read, one player's (`playerValueSeasons`). */
export type ValueParts = Pick<WpblValueTotals, 'pa' | 'bat' | 'bsr' | 'fld' | 'rng' | 'err' | 'dp' | 'ofArm' | 'cArm' | 'cBlk'>

const round = (v: number, places: number) => Math.round(v * 10 ** places) / 10 ** places

/** Every player's ranked stats from the raw figures, by `TRACKED_STATS`. */
export function rankTracked(figures: Record<TrackedRole, Figures>, season: number, scope: SeasonScope): TrackedSeasonRow[] {
  const rows = new Map<string, TrackedSeasonRow>()
  for (const def of TRACKED_STATS) {
    const f = figures[def.role].get(def.key)
    if (!f) continue
    const shown = (v: number) => round(def.percent ? 100 * v : v, def.places)
    const ranks = def.ranked !== false
    const gate = ranks ? f.gate : 0
    const field = ranks ? [...f.byPlayer.values()].filter(x => x.n >= f.gate).map(x => shown(x.value)) : []
    for (const [pid, x] of f.byPlayer) {
      const k = `${pid}|${def.role}`
      const row = rows.get(k) ?? { season, scope, player_id: pid, role: def.role, stats: [] }
      rows.set(k, row)
      let rank: number | null = null, pct: number | null = null, provisional: number | undefined
      const mine = shown(x.value)
      const better = field.filter(v => (def.better === 'high' ? v > mine : v < mine)).length
      const worse = field.filter(v => (def.better === 'high' ? v < mine : v > mine)).length
      if (ranks && x.n >= f.gate) {
        const tied = Math.max(0, field.length - better - worse - 1)
        rank = better + 1
        pct = field.length <= 1 ? 1 : Math.max(0, Math.min(1, (worse + 0.5 * tied) / (field.length - 1)))
      } else if (ranks && field.length > 0 && x.n >= f.gate / 2) {
        // Where the figure would sit among the qualified, for the panel's hollow circle. Half the
        // gate first: below it a handful of balls ranks anywhere (two balls in play can top the
        // league), and the panel draws an empty track instead. Never a rank, and never `pct`, so
        // nothing that sorts or names a leader can read it.
        const tied = field.length - better - worse
        provisional = Math.max(0, Math.min(1, (worse + 0.5 * tied) / field.length))
      }
      row.stats.push({ key: def.key, value: x.value, n: x.n, gate, rank, of: field.length, pct, ...(provisional != null ? { provisional } : null) })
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
  /** The season's tracked balls in play with their hang time, and the throws the radar timed. */
  fielded?: FieldedBall[]
  throws?: CatcherThrow[]
  /** The league's catch model, fit on every season (`fitCatchModel`). */
  catchModel?: CatchModel | null
  /** Each player's WAR parts for this slice, by id (`playerValueSeasons`, run by the job: the WAR
   *  engine stays out of the Tracked board's chunk, which shares this file). */
  value?: ReadonlyMap<string, ValueParts>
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
  const hitting: Figures = new Map(), pitching: Figures = new Map(), fielding: Figures = new Map()
  const put = (fig: Figures, key: string, gate: number, pid: string | undefined | null, value: number | null, n: number) => {
    if (!pid || value == null || !Number.isFinite(value) || n <= 0) return
    const f = fig.get(key) ?? { gate, byPlayer: new Map() }
    f.byPlayer.set(pid, { value, n })
    fig.set(key, f)
  }

  for (const l of board.exitLeaders) {
    put(hitting, 'exit', gated.minBalls, l.player?.id, l.avgExit, l.count)
    put(hitting, 'hardHit', gated.minBalls, l.player?.id, l.hard / l.count, l.count)
    put(hitting, 'maxExit', gated.minBalls, l.player?.id, l.maxExit, l.count)
  }
  for (const l of board.fastballLeaders) put(pitching, 'fbVelo', gated.minPitches, l.player?.id, l.avgFb, l.count)
  // Every pitch, not just fastballs: a pitcher's top speed is whatever they threw hardest.
  for (const l of board.veloLeaders) put(pitching, 'maxVelo', gated.minPitches, l.player?.id, l.maxVelo, l.count)
  for (const l of board.spinLeaders) put(pitching, 'spin', gated.minPitches, l.player?.id, l.avgSpin, l.count)

  let x: ExpectedStats | null = null
  if (i.fit) {
    x = trackedXStats(i.fit, i.seasonPlays, i.games, i.season, i.scope, i.env)
    const minBip = trackedMinBalls(g)
    if (x) {
      for (const [role, m] of [['hitting', x.batting], ['pitching', x.pitching]] as const) {
        for (const [pid, t] of m) {
          const fig = role === 'hitting' ? hitting : pitching, r = xRates(t, x.scale)
          put(fig, 'xwoba', minBip, pid, r.xwoba, t.bip)
          put(fig, 'wobaGap', minBip, pid, r.woba != null && r.xwoba != null ? r.woba - r.xwoba : null, t.bip)
          put(fig, 'xba', minBip, pid, r.xba, t.bip)
          put(fig, 'xslg', minBip, pid, r.xslg, t.bip)
        }
      }
      const scale = eraScale(scopedLines(i.pitching, i.games, i.scope), x)
      for (const [pid, t] of x.pitching) {
        if (scale) put(pitching, 'xera', minBip, pid, xEra(t, scale), t.bip)
        put(pitching, 'pitRuns', 0, pid, pitchingRuns(t, x.league), t.wDen)
      }
    }
  }
  if (i.seasonPitches.length > 0) {
    for (const [pid, m] of pitchGroupRuns(i.seasonPlays, i.games, i.season, i.scope, i.seasonPitches, p => p.pitcherId)) {
      for (const [group, t] of m) put(pitching, RUN_GROUP_KEY[group], 0, pid, t.runs, t.n)
    }
  }

  const d = i.seasonPitches.length > 0 ? trackedDiscipline(i.seasonPitches, i.games, i.scope) : null
  // The stuff grade, fit once: a pitcher's xWhiff% below and each pitch type's in the arsenal.
  const stuff = d ? trackedStuff(i.seasonPitches, i.games, i.scope, i.players).rows as StuffRow[] : []
  // K% and BB% gate on the games played, not the games tracked: the box score has every one.
  const batting = scopedLines(i.batting, i.games, i.scope), pitchingLines = scopedLines(i.pitching, i.games, i.scope)
  const played = new Set(batting.map(l => l.game_id)).size
  panelRates(put, { hitting, pitching }, {
    balls: x?.balls ?? null, discipline: d, batting, pitching: pitchingLines,
    pitches: scopedLines(i.seasonPitches, i.games, i.scope), lineKey: l => l.player_id, pitchKey: p => p.pitcherId,
  }, stat => {
    switch (stat) {
      case 'barrel': return trackedMinBalls(g)
      case 'whiffHit': return disciplineMin('hitting', 'whiff', g)
      case 'whiffPit': return disciplineMin('pitching', 'whiff', g)
      case 'kHit': return outcomeMin('hitting', 'kPct', played)
      case 'kPit': return outcomeMin('pitching', 'kPct', played)
      case 'bbPit': return outcomeMin('pitching', 'bbPct', played)
      case 'extension': return trackedMinPitches(g)
    }
  })

  if (d) {
    const rate = (fig: Figures, role: 'hitting' | 'pitching', counts: Map<string, DisciplineCounts>, k: DisciplineRate) => {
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
    for (const r of stuff) {
      const a = byPitcher.get(r.pitcherId) ?? { n: 0, sum: 0 }
      a.n += r.pitches; a.sum += r.xWhiff * r.pitches
      byPitcher.set(r.pitcherId, a)
    }
    const gate = trackedMinPitches(g)
    for (const [pid, a] of byPitcher) put(pitching, 'xWhiff', gate, pid, a.sum / a.n, a.n)
  }

  // Tempo, from the same scoped pitches and the plays' bases.
  if (i.seasonPitches.length > 0) {
    const timed = pitcherTempo(scopedLines(i.seasonPitches, i.games, i.scope), i.seasonPlays)
    const emptyGate = tempoMinGaps('empty', g), onGate = tempoMinGaps('on', g)
    for (const [pid, t] of timed) {
      put(pitching, 'tempo', emptyGate, pid, median(t.empty), t.empty.length)
      put(pitching, 'tempoOn', onGate, pid, median(t.on), t.on.length)
    }
  }

  // WAR's parts. Fielding only for a player who fielded: a designated hitter's zero is no figure.
  if (i.value) {
    const batGate = outcomeMin('hitting', 'runs', played)
    for (const [pid, v] of i.value) {
      put(hitting, 'batRuns', batGate, pid, v.bat, v.pa)
      put(hitting, 'bsrRuns', 0, pid, v.bsr, v.pa)
      if (v.rng || v.err || v.dp || v.ofArm || v.cArm || v.cBlk) put(fielding, 'fldRuns', 0, pid, v.fld, v.pa)
    }
  }

  // The radar's fielding: outfield chances against the league's catch model, and pop times on
  // steals of second. Both credit whoever the box score and the log put at the position.
  const plays = scopedLines(i.seasonPlays, i.games, i.scope)
  if (i.catchModel && i.fielded?.length) {
    const fielderAt = defenseIndex(i.batting, i.seasonPlays, i.players)
    for (const [pid, l] of outfieldLines(i.catchModel, scopedLines(i.fielded, i.games, i.scope), plays, i.games, fielderAt)) {
      put(fielding, 'oaa', 0, pid, l.outs - l.expected, l.chances)
      put(fielding, 'catchPct', 0, pid, l.outs / l.chances, l.chances)
      put(fielding, 'xCatchPct', 0, pid, l.expected / l.chances, l.chances)
    }
  }
  if (i.throws?.length) {
    for (const [pid, l] of popLines(scopedLines(i.throws, i.games, i.scope), plays, i.games, i.batting, i.players)) {
      put(fielding, 'pop', MIN_POP_THROWS, pid, l.pop, l.throws)
      if (l.exchange != null) put(fielding, 'exchange', MIN_POP_THROWS, pid, l.exchange, l.exchanges)
    }
  }

  const rows = rankTracked({ hitting, pitching, fielding }, i.season, i.scope)
  if (i.seasonPitches.length > 0) {
    const splits = trackedSplits(i.seasonPitches, i.games, i.scope)
    for (const r of rows) {
      if (r.role !== 'hitting') continue
      const mine = splits.get(r.player_id)
      if (mine) r.splits = mine
      splits.delete(r.player_id)
    }
    // A hitter with typed pitches and no ranked figure still has the split.
    for (const [player_id, mine] of splits) {
      rows.push({ season: i.season, scope: i.scope, player_id, role: 'hitting', stats: [], splits: mine })
    }
  }
  // Each pitcher's pitch types, as the Tracked board's table draws them, at its own floor.
  if (i.seasonPitches.length > 0) {
    const arsenals = new Map<string, TrackedArsenalType[]>()
    for (const { pitcherId, ...t } of pitchArsenal(i.seasonPitches, i.games, i.scope, stuff, gated.minTyped)) {
      const mine = arsenals.get(pitcherId) ?? []
      mine.push(t)
      arsenals.set(pitcherId, mine)
    }
    for (const r of rows) {
      if (r.role !== 'pitching') continue
      const mine = arsenals.get(r.player_id)
      if (mine) r.arsenal = mine.sort((a, b) => b.pitches - a.pitches)
      arsenals.delete(r.player_id)
    }
    for (const [player_id, mine] of arsenals) {
      rows.push({ season: i.season, scope: i.scope, player_id, role: 'pitching', stats: [], arsenal: mine.sort((a, b) => b.pitches - a.pitches) })
    }
  }
  // Each hitter's zone maps, at each stat's own floor (derive/zoneMap.ts).
  if (i.seasonPitches.length > 0) {
    const zones = hitterZoneMaps(scopedLines(i.seasonPitches, i.games, i.scope))
    for (const r of rows) {
      if (r.role !== 'hitting') continue
      const mine = zones.get(r.player_id)
      if (mine) r.zones = mine
      zones.delete(r.player_id)
    }
    for (const [player_id, mine] of zones) {
      rows.push({ season: i.season, scope: i.scope, player_id, role: 'hitting', stats: [], zones: mine })
    }
  }
  return rows
}

// ─── Each team's figures, for the Teams table's Tracked view ──────────────────────
//
// THE SAME FUNCTIONS, FILED UNDER THE TEAM. Every pitch, ball and play is attributed exactly as for
// the players (named, then rescued), and then filed under the team that player was on in that game:
// the box-score line's team, the one fact about a team on a date the feed gets right (src/wpbl/CLAUDE.md).
// A play or pitch with no line to read falls back to its half-inning, the way the pitch explorer files
// a pitch. A team's season is not its players' seasons added up: a traded player's figures belong to
// two teams, and a rate or an expected stat does not add across players anyway.
//
// NO GATES. A team's season is every ball its hitters put in play, about 400 in 2026, far past every
// player gate (`npm run tracking-reliability`), so every team prints and ranks among the four.

/**
 * Every team's tracked figures for one season and slice, as `team_hitting` and `team_pitching` rows
 * whose `player_id` is the team's id. Fielding has no team row: the catch figures rank nobody, and a
 * team's pop times are one or two catchers'.
 */
export function trackedTeamRows(i: TrackedSeasonInputs): TrackedSeasonRow[] {
  const players = trackedPlayers(i.players, i.batting, i.pitching)
  const teamAt = new Map<string, string>()
  for (const l of [...i.batting, ...i.pitching]) if (l.team_id) teamAt.set(`${l.player_id}|${l.game_id}`, l.team_id)
  const gameById = new Map(i.games.map(g => [g.id, g]))
  const lineTeam = (pid: string | null | undefined, gameId: string) => (pid ? teamAt.get(`${pid}|${gameId}`) ?? null : null)
  const battingTeam = (pid: string | null | undefined, p: { game_id: string; half: string | null }) =>
    lineTeam(pid, p.game_id) ?? battingTeamOf(p, gameById)
  const pitchingTeam = (pid: string | null | undefined, p: { game_id: string; half: string | null }) =>
    lineTeam(pid, p.game_id) ?? pitchingTeamOf(p, gameById)

  const board = trackedBoard(i.track, i.pitchTypes, players, i.pitching, i.games, i.scope, { ungated: true, keyOf: lineTeam })
  if (board.gameCount === 0) return []
  const hitting: Figures = new Map(), pitching: Figures = new Map()
  const put = (fig: Figures, key: string, teamId: string | null, value: number | null, n: number) => {
    if (!teamId || value == null || !Number.isFinite(value) || n <= 0) return
    const f = fig.get(key) ?? { gate: 0, byPlayer: new Map() }
    f.byPlayer.set(teamId, { value, n })
    fig.set(key, f)
  }

  for (const l of board.exitLeaders) {
    put(hitting, 'exit', l.key, l.avgExit, l.count)
    put(hitting, 'hardHit', l.key, l.hard / l.count, l.count)
    put(hitting, 'maxExit', l.key, l.maxExit, l.count)
  }
  for (const l of board.fastballLeaders) put(pitching, 'fbVelo', l.key, l.avgFb, l.count)
  for (const l of board.veloLeaders) put(pitching, 'maxVelo', l.key, l.maxVelo, l.count)
  for (const l of board.spinLeaders) put(pitching, 'spin', l.key, l.avgSpin, l.count)

  let x: ExpectedStats | null = null
  if (i.fit) {
    const relabel = (p: WpblLogPlay): WpblLogPlay =>
      ({ ...p, batter_id: battingTeam(p.batter_id, p) ?? '', pitcher_id: pitchingTeam(p.pitcher_id, p) ?? '' })
    x = trackedXStats(i.fit, i.seasonPlays, i.games, i.season, i.scope, i.env, relabel)
    if (x) {
      for (const [fig, m] of [[hitting, x.batting], [pitching, x.pitching]] as const) {
        for (const [teamId, t] of m) {
          const r = xRates(t, x.scale)
          put(fig, 'xwoba', teamId, r.xwoba, t.bip)
          put(fig, 'wobaGap', teamId, r.woba != null && r.xwoba != null ? r.woba - r.xwoba : null, t.bip)
          put(fig, 'xba', teamId, r.xba, t.bip)
          put(fig, 'xslg', teamId, r.xslg, t.bip)
        }
      }
      const scale = eraScale(scopedLines(i.pitching, i.games, i.scope), x)
      for (const [teamId, t] of x.pitching) {
        if (scale) put(pitching, 'xera', teamId, xEra(t, scale), t.bip)
      }
    }
  }

  if (i.seasonPitches.length > 0) {
    const pitches = scopedLines(i.seasonPitches, i.games, i.scope)
    const batTeam = (p: ExplorerPitch) => battingTeam(p.batterId, p)
    const pitTeam = (p: ExplorerPitch) => pitchingTeam(p.pitcherId, p)
    const hit = tallyDisciplineBy(pitches, batTeam), pit = tallyDisciplineBy(pitches, pitTeam)
    for (const [fig, counts, k] of [[hitting, hit, 'chase'], [hitting, hit, 'zoneContact'], [pitching, pit, 'zone'], [pitching, pit, 'chase']] as const) {
      for (const [teamId, c] of counts) put(fig, k, teamId, rateOf(c, k), DISCIPLINE_RATES[k].den(c))
    }
    const byTeam = new Map<string, { n: number; sum: number }>()
    for (const r of trackedStuff(i.seasonPitches, i.games, i.scope, i.players, pitTeam).rows as StuffRow[]) {
      const a = byTeam.get(r.pitcherId) ?? { n: 0, sum: 0 }
      a.n += r.pitches; a.sum += r.xWhiff * r.pitches
      byTeam.set(r.pitcherId, a)
    }
    for (const [teamId, a] of byTeam) put(pitching, 'xWhiff', teamId, a.sum / a.n, a.n)
    for (const [teamId, t] of pitcherTempo(pitches, i.seasonPlays, pitTeam)) {
      put(pitching, 'tempo', teamId, median(t.empty), t.empty.length)
      put(pitching, 'tempoOn', teamId, median(t.on), t.on.length)
    }
  }
  const pitches = scopedLines(i.seasonPitches, i.games, i.scope)
  panelRates((fig, k, _gate, id, v, n) => put(fig, k, id ?? null, v, n), { hitting, pitching }, {
    balls: x?.balls ?? null,
    discipline: pitches.length > 0
      ? { hitting: tallyDisciplineBy(pitches, p => battingTeam(p.batterId, p)), pitching: tallyDisciplineBy(pitches, p => pitchingTeam(p.pitcherId, p)) }
      : null,
    batting: scopedLines(i.batting, i.games, i.scope), pitching: scopedLines(i.pitching, i.games, i.scope),
    pitches, lineKey: l => l.team_id ?? null, pitchKey: p => pitchingTeam(p.pitcherId, p),
  }, () => 0)

  return rankTracked({ hitting, pitching, fielding: new Map() }, i.season, i.scope)
    .map(r => ({ ...r, role: TEAM_ROLE[r.role as 'hitting' | 'pitching'] }))
}
