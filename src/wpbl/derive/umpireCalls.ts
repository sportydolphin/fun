import { countKey, countValues, ALL_COUNTS, type Count, type CountValue } from './countValue'
import { PITCH_CODES, type PitchKind } from './pitches'
import { fullCountSwing } from './pitchValue'
import { buildRunExpectancy, playRunValues, type PlayRunValue, type RunValueGame } from './runExpectancy'
import type { WpblRunValuePlay } from '../types'
import { scopedLines, type SeasonScope } from '../season'
import { PLATE_HALF, DEFAULT_HEIGHT_IN, ZONE_BOTTOM_SHARE, ZONE_TOP_SHARE, BALL_RADIUS } from '../zoneGeometry'

// ─── Umpire calls graded against each batter's zone ──────────────────────────────
//
// The umpire board's one model. TrackMan locates 98% of 2026's balls and called strikes, so each is
// graded against the zone the rulebook gives THAT batter, and the zone's size is measured against
// the other umpires on pitches in the same place (below).
//
// THE ZONE IS ABS'S PROPORTIONS. The rule (OBR and WBSC 6.78) runs from the hollow under the
// kneecap to the midpoint between the shoulders and the belt, in the batter's stance. Nothing here
// sees a stance, so the edges are a share of standing height: 27% and 53.5%, the figures reported
// for MLB's challenge system. The umpires adjusted for height in 2026 (a pitch 3.3 feet up was a
// strike on 32% of takes to batters 5'4" or shorter and 70% to those 5'5" to 5'6"), so one zone for
// everybody would charge the short hitters' umpires with calls they got right.
//
// HEIGHTS ARE OURS (wpbl_players.height_in, scripts/wpbl-heights.json), found for 55 players from
// rosters, the Bullpen wiki and RetroWPBL's biofile. The dozen batters still without one get 5'6",
// about the league's middle.
//
// ANY PART OF THE BALL IS A STRIKE, so each edge moves out by the ball's radius. And a call within
// two inches of the edge is never counted against the umpire either way: the radar's error, the
// plate's depth (TrackMan measures at its front edge, ABS at its middle) and the stance all live
// there. Umpire Scorecards uses the same allowance for MLB.
//
// THE CALL IS THE SCORER'S LETTER at that place in the play (wpbl_pitch_links), as everywhere else.

// The zone's proportions, the default height and the ball live in zoneGeometry.ts, which every
// chart draws from, so the board and the charts cannot drift apart.
export { BALL_RADIUS, DEFAULT_HEIGHT_IN, ZONE_BOTTOM_SHARE, ZONE_TOP_SHARE } from '../zoneGeometry'
/** The allowance either side of the edge, in feet. */
export const CALL_ALLOWANCE = 2 / 12

export interface CalledPitch {
  game_id: string
  code: 'K' | 'B'
  batter_id: string | null
  side: number
  height: number
  /** Where the call sits in the play log (`wpbl_pitch_links`): the play, and the 1-based place in its
   *  `pitch_sequence`. Absent in a test that needs neither the count nor the teams. */
  play_sequence?: number | null
  pitch_index?: number | null
}

/** One batter's zone in feet: the plate's half width, the bottom and the top, before the ball. */
export function batterZone(heightIn: number | null | undefined): { half: number; bottom: number; top: number } {
  const ft = (heightIn ?? DEFAULT_HEIGHT_IN) / 12
  return { half: PLATE_HALF, bottom: ZONE_BOTTOM_SHARE * ft, top: ZONE_TOP_SHARE * ft }
}

export type Miss = 'wide' | 'high' | 'low'

/**
 * How far a pitch is outside the zone, in feet (negative inside: how far in from the nearest edge),
 * with the ball's radius counted and the edge it is past. Square corners: past two edges, the larger.
 */
export function zoneDistance(side: number, height: number, heightIn: number | null | undefined): { d: number; edge: Miss } {
  const z = batterZone(heightIn)
  const wide = Math.abs(side) - (z.half + BALL_RADIUS)
  const low = (z.bottom - BALL_RADIUS) - height
  const high = height - (z.top + BALL_RADIUS)
  if (wide >= low && wide >= high) return { d: wide, edge: 'wide' }
  return high >= low ? { d: high, edge: 'high' } : { d: low, edge: 'low' }
}

/** The grade of one call: right, a strike outside the zone (and which edge), or a ball inside it. */
export type CallGrade = { ok: true } | { ok: false; kind: 'strike'; edge: Miss } | { ok: false; kind: 'ball' }

export function gradeCall(p: Pick<CalledPitch, 'code' | 'side' | 'height'>, heightIn: number | null | undefined): CallGrade {
  const { d, edge } = zoneDistance(p.side, p.height, heightIn)
  if (p.code === 'K' && d > CALL_ALLOWANCE) return { ok: false, kind: 'strike', edge }
  if (p.code === 'B' && d < -CALL_ALLOWANCE) return { ok: false, kind: 'ball' }
  return { ok: true }
}

/** Calls over any set of pitches: an umpire's season, one game, the league. */
export interface CallTotals {
  calls: number
  correct: number
  /** Called strikes outside the zone, by the edge they were past. */
  strikesOutside: number
  wide: number
  high: number
  low: number
  /** Balls called on pitches inside the zone. */
  ballsInside: number
  /** Calls to a batter whose height was found, rather than the 5'6" stand-in. */
  measured: number
}

const emptyTotals = (): CallTotals => ({ calls: 0, correct: 0, strikesOutside: 0, wide: 0, high: 0, low: 0, ballsInside: 0, measured: 0 })

export function callTotals(pitches: readonly CalledPitch[], heightOf: (batterId: string | null) => number | null): CallTotals {
  const t = emptyTotals()
  for (const p of pitches) {
    const h = heightOf(p.batter_id)
    const g = gradeCall(p, h)
    t.calls++
    if (h != null) t.measured++
    if (g.ok === true) t.correct++
    else if (g.kind === 'ball') t.ballsInside++
    else { t.strikesOutside++; t[g.edge]++ }
  }
  return t
}

// ─── The zone's size: strikes above expected, from where the pitches were ─────────
//
// Correct% says whether each call matched the rulebook zone. "Above expected" says how big the
// zone played: called strikes against what the league's other umpires called on pitches in the
// same place, in the same count. Both read the same located calls, so the two never disagree about
// a pitch.
//
// LOCATION FIRST. Until Dec 12, 2026 a second model priced expected strikes from the count, the
// pitcher and the batter alone, built when only two games had locations. With TrackMan on 98% of
// 2026's takes, its blind spot measured: an umpire whose games saw more pitches in the zone read as
// a big zone (Pullano +6.5 a game by the count, +3.4 by location; Dine −5.2 and −8.5 the other way).
// The place a pitch crossed is what the umpire judged; the count only adjusts it (`scoreCalls`).
//
// THE PLACE IS RELATIVE TO THE BATTER: the signed distance from that batter's zone (`zoneDistance`,
// negative inside), to the inch, and the edge it is nearest or past. So a pitch at the knees of a
// tall hitter and one at the knees of a short one are the same pitch here, as they are to the umpire.
//
// LEAVE ONE OUT. Each umpire is measured against every OTHER umpire's calls. With nine umpires, one
// working five games is a sixth of the league; a baseline holding their own calls pulls their gap
// that far back to zero.

/** The crews' plate umpires, by game id. Blank names are dropped. */
export function plateUmpireMap(details: readonly { game_id: string; ump_home: string | null }[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const d of details) {
    const name = d.ump_home?.trim()
    if (name) out.set(d.game_id, name)
  }
  return out
}

/** The crews of the games in a season slice. Through `scopedLines`, so a game the schedule does not
 *  know stays in the regular season, as it does on every other board. */
export function plateUmpiresIn(
  plateUmpires: ReadonlyMap<string, string>, games: RunValueGame[], scope: SeasonScope,
): Map<string, string> {
  if (scope === 'all') return new Map(plateUmpires)
  const kept = scopedLines([...plateUmpires.keys()].map(game_id => ({ game_id })), games, scope)
  return new Map(kept.map(({ game_id }) => [game_id, plateUmpires.get(game_id)!]))
}

/** The bar for the board: two games behind the plate. One game is about 150 calls, a standard error
 *  of about 5 strikes on its own: one good or bad night, not a zone. */
export const UMPIRE_MIN_GAMES = 2

/** What a called strike instead of a ball costs the batting side in each count, in this league's
 *  runs. From the pitches themselves (`fullCountSwing`), so the counts where one side is a walk or
 *  a strikeout are priced at what those outcomes were worth. A count too rare to price is absent. */
export function strikeCosts(values: readonly PlayRunValue[], counts: readonly CountValue[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const c of ALL_COUNTS) {
    const swing = fullCountSwing(values, counts, c)
    if (swing != null) out.set(countKey(c), swing)
  }
  return out
}

/** The count before the pitch at 1-based `index` of a play's sequence, walked the way
 *  `paDecomposition` walks it: a foul advances strikes below two, an unknown letter is skipped. */
export function countBefore(seq: string, index: number): Count {
  let balls = 0, strikes = 0
  for (const ch of seq.slice(0, index - 1)) {
    const kind = PITCH_CODES[ch] as PitchKind | undefined
    if (kind === 'ball') { if (balls < 3) balls++ }
    else if (kind === 'called' || kind === 'swinging' || kind === 'foul') { if (strikes < 2) strikes++ }
  }
  return { balls, strikes }
}

/** A located call with its umpire, its expected strike chance and what a strike was worth. */
export interface ScoredCall extends CalledPitch {
  umpire: string
  /** The chance the other umpires call a pitch in this place a strike. */
  expected: number
  /** What a strike instead of a ball cost the batting side in this count; null when unpriced. */
  cost: number | null
  battingTeam: string | null
  pitchingTeam: string | null
}

/** Inches past the edge a bin is kept to: beyond a foot either way every umpire agrees. */
const BIN_REACH = 12
/** Calls a bin is shrunk toward its inch's rate over every edge with. */
const BIN_PRIOR = 5

const binOf = (p: Pick<CalledPitch, 'side' | 'height'>, heightIn: number | null) => {
  const { d, edge } = zoneDistance(p.side, p.height, heightIn)
  const inch = Math.max(-BIN_REACH, Math.min(BIN_REACH, Math.round(d * 12)))
  return { inch: String(inch), cell: `${edge}|${inch}` }
}

/** Every call by an umpire on the crews, scored against the other umpires. A call in a game with no
 *  plate umpire on record is nobody's and counts nowhere, baseline included. */
export function scoreCalls(
  pitches: readonly CalledPitch[],
  plateUmpires: ReadonlyMap<string, string>,
  heightOf: (batterId: string | null) => number | null,
  context: {
    countOf?: (p: CalledPitch) => Count | null
    costs?: ReadonlyMap<string, number>
    teamsOf?: (p: CalledPitch) => { batting: string; pitching: string } | null
  } = {},
): ScoredCall[] {
  const rows = pitches.flatMap(p => {
    const umpire = plateUmpires.get(p.game_id)
    return umpire ? [{ p, umpire, ...binOf(p, heightOf(p.batter_id)), k: p.code === 'K' ? 1 : 0 }] : []
  })
  type Rate = { n: number; k: number }
  const add = (m: Map<string, Rate>, key: string, k: number, sign = 1) => {
    const r = m.get(key) ?? { n: 0, k: 0 }
    r.n += sign; r.k += sign * k
    m.set(key, r)
  }
  const cells = new Map<string, Rate>(), inches = new Map<string, Rate>()
  const mineCells = new Map<string, Map<string, Rate>>(), mineInches = new Map<string, Map<string, Rate>>()
  for (const r of rows) {
    add(cells, r.cell, r.k); add(inches, r.inch, r.k)
    if (!mineCells.has(r.umpire)) { mineCells.set(r.umpire, new Map()); mineInches.set(r.umpire, new Map()) }
    add(mineCells.get(r.umpire)!, r.cell, r.k); add(mineInches.get(r.umpire)!, r.inch, r.k)
  }
  const rest = (all: Map<string, Rate>, mine: Map<string, Rate>, key: string): Rate => {
    const a = all.get(key), m = mine.get(key)
    return { n: (a?.n ?? 0) - (m?.n ?? 0), k: (a?.k ?? 0) - (m?.k ?? 0) }
  }
  const placed = rows.map(r => {
    const inch = rest(inches, mineInches.get(r.umpire)!, r.inch)
    const cell = rest(cells, mineCells.get(r.umpire)!, r.cell)
    // An inch no other umpire saw is called a strike inside and a ball outside: the rulebook's guess.
    const inchRate = inch.n ? inch.k / inch.n : Number(r.inch) <= 0 ? 1 : 0
    const count = context.countOf?.(r.p) ?? null
    return { ...r, place: (cell.k + inchRate * BIN_PRIOR) / (cell.n + BIN_PRIOR), count: count && countKey(count) }
  })

  // THEN THE COUNT. Every umpire's zone shrinks with two strikes and grows at 3-0, and those are the
  // counts where a call is worth the most (a strikeout, a walk). On place alone that league-wide
  // habit landed in every umpire's Runs: on Dec 12, 2026 all but one read negative, Pullano −1.6 on
  // 13.7 strikes above expected. So the place's odds are moved by how far the other umpires' calls
  // in that count ran from what place predicted. A call whose count is unknown keeps place alone.
  type CountTally = { n: number; k: number; place: number }
  const tallyAll = new Map<string, CountTally>(), tallyMine = new Map<string, Map<string, CountTally>>()
  const tally = (m: Map<string, CountTally>, key: string, r: (typeof placed)[number]) => {
    const t = m.get(key) ?? { n: 0, k: 0, place: 0 }
    t.n++; t.k += r.k; t.place += r.place
    m.set(key, t)
  }
  for (const r of placed) {
    if (!r.count) continue
    tally(tallyAll, r.count, r)
    if (!tallyMine.has(r.umpire)) tallyMine.set(r.umpire, new Map())
    tally(tallyMine.get(r.umpire)!, r.count, r)
  }
  const countShift = (umpire: string, key: string | null) => {
    if (!key) return 0
    const a = tallyAll.get(key), m = tallyMine.get(umpire)?.get(key)
    const n = (a?.n ?? 0) - (m?.n ?? 0)
    if (n <= 0) return 0
    const k = (a?.k ?? 0) - (m?.k ?? 0), placeMean = clampP(((a?.place ?? 0) - (m?.place ?? 0)) / n)
    return logit(clampP((k + placeMean * COUNT_PRIOR) / (n + COUNT_PRIOR))) - logit(placeMean)
  }

  return placed.map(r => {
    const teams = context.teamsOf?.(r.p) ?? null
    return {
      ...r.p, umpire: r.umpire,
      expected: expit(logit(clampP(r.place)) + countShift(r.umpire, r.count)),
      cost: r.count ? context.costs?.get(r.count) ?? null : null,
      battingTeam: teams?.batting ?? null, pitchingTeam: teams?.pitching ?? null,
    }
  })
}

/** Calls a count's shift is shrunk toward none with: a 3-0 count is reached a couple of hundred
 *  times a season, and most of those pitches are not close. */
const COUNT_PRIOR = 20
const logit = (p: number) => Math.log(p / (1 - p))
const expit = (x: number) => 1 / (1 + Math.exp(-x))
const clampP = (p: number) => Math.min(0.999, Math.max(0.001, p))

/** Everything the board says about a set of calls: right and wrong, and the zone's size. */
export interface ZoneTotals extends CallTotals {
  called: number
  /** Called strikes the other umpires would have called on the same pitches. */
  expected: number
  /** `called - expected`. Positive is a bigger zone. */
  aboveExpected: number
  /** Runs the strikes above expected took from the batting side, priced by the count. Null when no
   *  call in the set was priced (the play log has not landed, or none of its counts is known). */
  runImpact: number | null
}

export function zoneTotals(calls: readonly ScoredCall[], heightOf: (batterId: string | null) => number | null): ZoneTotals {
  let called = 0, expected = 0, impact = 0, priced = 0
  for (const c of calls) {
    if (c.code === 'K') called++
    expected += c.expected
    if (c.cost != null) { impact += ((c.code === 'K' ? 1 : 0) - c.expected) * c.cost; priced++ }
  }
  return {
    ...callTotals(calls, heightOf), called, expected, aboveExpected: called - expected,
    runImpact: priced ? impact : null,
  }
}

export interface UmpireLine extends ZoneTotals {
  umpire: string
  /** Games behind the plate with located calls. */
  games: number
}

/** One line per plate umpire, most correct first. */
export function umpireLines(calls: readonly ScoredCall[], heightOf: (batterId: string | null) => number | null): UmpireLine[] {
  const byUmp = new Map<string, ScoredCall[]>()
  for (const c of calls) {
    const list = byUmp.get(c.umpire) ?? []
    list.push(c)
    byUmp.set(c.umpire, list)
  }
  return [...byUmp]
    .map(([umpire, list]) => ({ umpire, games: new Set(list.map(c => c.game_id)).size, ...zoneTotals(list, heightOf) }))
    .sort((a, b) => b.correct / b.calls - a.correct / a.calls || a.umpire.localeCompare(b.umpire))
}

/** One game's calls, or null when it has none located. */
export function umpireGame(
  calls: readonly ScoredCall[], gameId: string, heightOf: (batterId: string | null) => number | null,
): (ZoneTotals & { umpire: string }) | null {
  const mine = calls.filter(c => c.game_id === gameId)
  return mine.length ? { umpire: mine[0].umpire, ...zoneTotals(mine, heightOf) } : null
}

/** One side of a team's favor: the calls on its pitchers, or on its hitters. */
export interface FavorSide {
  calls: number
  /** Strikes above expected on these calls, centered (see `teamFavor`). */
  aboveExpected: number
  /** What those strikes cost the batting side, in runs, centered the same way. */
  runs: number
}

export interface TeamFavor {
  teamId: string
  pitching: FavorSide
  batting: FavorSide
  /** Runs the calls moved toward the team: saved while pitching, minus lost while batting.
   *  Positive helped the team. The teams' nets sum to zero. */
  net: number
}

/**
 * Which teams the zone helped over a season, at the only grain where it is more than noise: a
 * single game is about 75 calls a side, and its favor is a run or two that the box score cannot
 * tell from a good night by the hitters, so nothing here is per game.
 *
 * CENTERED. Every umpire is measured against the OTHER umpires, so the league's strikes above
 * expected do not sum to exactly zero: the leave-one-out leftover. Summed by team, that leftover
 * would land on every team and read as the league's umpires shorting all four. Each call's residual
 * is taken net of the league's mean, which makes each column sum to zero across the teams; an
 * umpire's own line is not centered, because it claims only to be measured against the others.
 */
export function teamFavor(calls: readonly ScoredCall[]): TeamFavor[] {
  const rows = calls.filter(c => c.battingTeam && c.pitchingTeam)
  if (!rows.length) return []
  const residual = (c: ScoredCall) => (c.code === 'K' ? 1 : 0) - c.expected
  const meanStrike = rows.reduce((a, c) => a + residual(c), 0) / rows.length
  const priced = rows.filter(c => c.cost != null)
  const meanRuns = priced.length ? priced.reduce((a, c) => a + residual(c) * c.cost!, 0) / priced.length : 0
  const sides = new Map<string, { pitching: FavorSide; batting: FavorSide }>()
  const side = (id: string) => {
    let s = sides.get(id)
    if (!s) {
      s = { pitching: { calls: 0, aboveExpected: 0, runs: 0 }, batting: { calls: 0, aboveExpected: 0, runs: 0 } }
      sides.set(id, s)
    }
    return s
  }
  for (const c of rows) {
    const strike = residual(c) - meanStrike
    const runs = c.cost != null ? residual(c) * c.cost - meanRuns : 0
    for (const s of [side(c.pitchingTeam!).pitching, side(c.battingTeam!).batting]) {
      s.calls++; s.aboveExpected += strike; s.runs += runs
    }
  }
  return [...sides]
    .map(([teamId, s]) => ({ teamId, ...s, net: s.pitching.runs - s.batting.runs }))
    .sort((a, b) => b.net - a.net || a.teamId.localeCompare(b.teamId))
}

export interface UmpireSeason {
  calls: ScoredCall[]
  lines: UmpireLine[]
  favor: TeamFavor[]
}

/**
 * Everything the umpire surfaces show for one season: the season's located calls, its play log
 * (already cut; null while it loads, which leaves Runs and the teams empty), the schedule and the
 * season's plate umpires.
 *
 * THE SLICE PICKS WHICH CALLS ARE SUMMED, NOT WHAT THEY ARE MEASURED AGAINST. Every call is scored
 * once, over every game the season has, playoffs included: an umpire's zone in a playoff game is the
 * same zone, and a playoff baseline from ten games would be noise. So a game's figure
 * (`umpireGame`) adds up to its umpire's line under any slice that holds the game.
 */
export function umpireSeason(
  pitches: readonly CalledPitch[],
  plays: readonly WpblRunValuePlay[] | null,
  games: RunValueGame[],
  plateUmpires: ReadonlyMap<string, string>,
  scope: SeasonScope,
  heightOf: (batterId: string | null) => number | null,
): UmpireSeason {
  const values = plays?.length ? playRunValues([...plays], games, buildRunExpectancy([...plays], games)) : []
  const costs = values.length ? strikeCosts(values, countValues(values)) : undefined
  const byPlay = new Map((plays ?? []).map(p => [`${p.game_id}|${p.sequence}`, p]))
  const playOf = (c: CalledPitch) => (c.play_sequence == null ? undefined : byPlay.get(`${c.game_id}|${c.play_sequence}`))
  const byGame = new Map(games.map(g => [g.id, g]))
  const all = scoreCalls(pitches, plateUmpires, heightOf, {
    costs,
    countOf: c => {
      const seq = playOf(c)?.pitch_sequence
      return seq && c.pitch_index != null ? countBefore(seq, c.pitch_index) : null
    },
    teamsOf: c => {
      const batting = playOf(c)?.team_id, g = byGame.get(c.game_id)
      if (!batting || !g) return null
      const pitching = batting === g.home_team_id ? g.away_team_id : batting === g.away_team_id ? g.home_team_id : null
      return pitching ? { batting, pitching } : null
    },
  })
  const crews = plateUmpiresIn(plateUmpires, games, scope)
  const calls = all.filter(c => crews.has(c.game_id))
  return { calls, lines: umpireLines(calls, heightOf), favor: plays ? teamFavor(calls) : [] }
}

/** A batter's height by feed id, from every id each player has held (a traded player has two). */
export function heightsByFeedId(players: readonly { api_id?: string | null; api_ids?: readonly string[] | null; height_in?: number | null }[]): (batterId: string | null) => number | null {
  const m = new Map<string, number>()
  for (const p of players) {
    if (p.height_in == null) continue
    for (const id of [p.api_id, ...(p.api_ids ?? [])]) if (id) m.set(id, p.height_in)
  }
  return id => (id ? m.get(id) ?? null : null)
}

/** The share of calls right, as a percentage with one decimal, or the no-value dash. */
export const fmtCorrect = (t: Pick<CallTotals, 'calls' | 'correct'>) => (t.calls ? (100 * t.correct / t.calls).toFixed(1) : '—')
