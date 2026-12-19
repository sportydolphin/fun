import { scopedLines, type SeasonScope, type WpblSeasonGame } from './season'
import { fmtSpeed } from '../lib/units'
import type { UnitSystem } from '../UnitsContext'
import { pitchTypeKey, pitchTypeLabel } from './trackingReadings'
import type { WpblTrackingBoardRows, WpblTrackHighlight, WpblPlayer, WpblPitchingLine, WpblTrackBatter } from './types'
import type { WpblContactBall } from './api/tracking'

// Season-wide aggregation of the feed's TrackMan tracking into velocity / spin / batted-ball
// leaderboards, from the server's per-game groups (WpblTrackingBoardRows; the views group and
// this decides). Attribution mirrors the Game Center Pitch Data logic (see
// gameDetail/PitchData.tsx): each row's pitcher/batter is resolved by the feed id (= our api_id)
// first, then by a forgiving name match, and the per-game "unnamed starter" pitches are
// rescued when exactly one box pitcher in that game has no tracking of their own.

// ── name helpers (local copies, same shape as GameDetail / firsts, kept inline so this
//    stays a self-contained WPBL module) ──
const normName = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
const within1 = (a: string, b: string): boolean => {
  if (a === b) return true
  const la = a.length, lb = b.length
  if (Math.abs(la - lb) > 1) return false
  let i = 0
  while (i < la && i < lb && a[i] === b[i]) i++
  if (la === lb) return a.slice(i + 1) === b.slice(i + 1)
  return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1)
}
// feed spells names "Last, First" → "First Last"
const fmtFeedName = (n: string): string => {
  const [last, first] = n.split(',').map(s => s.trim())
  return first ? `${first} ${last}` : n
}
const namesMatch = (a: string, b: string): boolean => {
  a = normName(a); b = normName(b)
  if (a === b) return true
  const [af, ...ar] = a.split(' '); const al = ar.join(' ')
  const [bf, ...br] = b.split(' '); const bl = br.join(' ')
  if (!al || !bl) return false
  const firstOk = af === bf || af.startsWith(bf) || bf.startsWith(af) || within1(af, bf)
  return (al === bl || within1(al, bl)) && firstOk
}

// Tidy the feed's pitch-type / hit-type labels: drop "Undefined" and "Other", fold the alternate
// fastball spellings (pitchTypeKey, which the location map shares), and space out CamelCase
// ("LineDrive" → "Line Drive").
export function prettyType(t: string | null): string | null {
  const k = pitchTypeKey(t)
  return k && pitchTypeLabel(k)
}

// ── Is there enough tracking to show? ────────────────────────────────────────────
//
// The league published TrackMan for two games in early August 2026 and then nothing until all
// 40 arrived on Dec 8-10 (scripts/watch-wpbl-tracking.mjs runs daily to notice). Two games of radar,
// ranked as season leaderboards beside a board covering all sixteen, invites a comparison that
// is not there: a hitter's "hardest hit" is the hardest of the two games anyone measured.
//
// So the surface is DATA-GATED, not deleted. The same reasoning retired the Home teaser card
// in August, and the lesson recorded from that one was that hiding is fine as long as
// something is watching for the return, which now something is. Cross the bar and the chip
// comes back on its own; a ?view=tracking link opens it either way.
export const TRACKED_MIN_GAMES = 4
export const TRACKED_MIN_SHARE = 0.25

/** Whether the tracked sample is broad enough to advertise. Needs both a floor (four games,
 *  so a two-game batch never qualifies) and a share of the season (so it does not start
 *  passing in April purely because only three games have been played). */
export function trackingWorthShowing(trackedGames: number, finalGames: number): boolean {
  if (trackedGames < TRACKED_MIN_GAMES) return false
  // No finals recorded yet: the floor alone decides, rather than dividing by zero into true.
  if (finalGames <= 0) return true
  return trackedGames >= TRACKED_MIN_SHARE * finalGames
}

// An average ranks only over enough pitches to mean something. With every 2026 game tracked,
// a reliever's 4 pitches ranked beside a starter's 600 on "Highest average spin rate". Scaled with the games
// tracked, as the batting title's bar scales with games played, so April's board is not empty:
// 2.5 a tracked game is 75 pitches over 2026's 30 regular-season games: about two starts.
export const TRACKED_PITCHES_PER_GAME = 2.5
export const TRACKED_MIN_PITCHES_FLOOR = 20

/** The fewest tracked pitches a pitcher's average needs to rank on the board. */
export function trackedMinPitches(trackedGames: number): number {
  return Math.max(TRACKED_MIN_PITCHES_FLOOR, Math.round(TRACKED_PITCHES_PER_GAME * trackedGames))
}

// The same idea for a batter's average exit velocity: one tracked ball in play a game, 30 over 2026's
// regular season, which 17 of its 50 batters with a tracked fair ball reach (the most is 48). A
// regular puts one or two fair balls a game in play.
// Measured by `npm run tracking-reliability` (Dec 12, 2026, fair balls only): 30 balls makes exit
// velocity 0.73 reliable and hard-hit rate 0.78, past the 0.7 bar the non-discipline gates use, and
// the pitchers' 75 pitches are far past what speed and spin need. Launch angle is 0.50 at 30 balls
// and needs 71 for 0.7, so a launch-angle column needs a gate of its own. A new column takes its gate
// from that script, not from these.
export const TRACKED_BALLS_PER_GAME = 1
export const TRACKED_MIN_BALLS_FLOOR = 10

/** The fewest tracked balls in play a batter's average exit velocity needs to rank. */
export function trackedMinBalls(trackedGames: number): number {
  return Math.max(TRACKED_MIN_BALLS_FLOOR, Math.round(TRACKED_BALLS_PER_GAME * trackedGames))
}

/** Savant's sweet spot, in degrees of launch, both ends in. */
export const SWEET_SPOT = { min: 8, max: 32 } as const

// K% and BB% for the percentile panel (docs/SAVANT_PLAN.md), per plate appearance for a hitter and
// per batter faced for a pitcher, off the box score. Gated per game PLAYED, since neither needs the
// radar. Measured by `npm run tracking-reliability` on 2026's regular season (Dec 13, 2026), at the
// 0.5 bar because 0.7 ranks one player or none (the owner's rule, Dec 12):
//
//   Hitting K%    0.50 at 33 plate appearances → 1.1 a game   (33 hitters)
//   Pitching K%   0.50 at 56 batters faced     → 1.9 a game   (17 pitchers)
//   Pitching BB%  0.50 at 59 batters faced     → 2.0 a game   (17 pitchers)
//
// A hitter's BB% showed no spread between hitters beyond chance (1,373 plate appearances for 0.5),
// so it is stored unranked. Re-measure each season with the script.
//
// Batting run value (WAR's batting runs, per plate appearance) is the same kind of figure and gated
// the same way: 0.50 at 49 plate appearances → 1.6 a game (18 hitters); 0.7 needs 114, past the most
// anyone had (69). A pitcher's run value needs 209 batters faced for 0.5 against a high of 133, and
// baserunning showed no spread beyond chance, so both are stored unranked.
export const OUTCOME_GATES = {
  hitting: { kPct: { perGame: 1.1, floor: 10 }, runs: { perGame: 1.6, floor: 15 } },
  pitching: { kPct: { perGame: 1.9, floor: 20 }, bbPct: { perGame: 2, floor: 20 } },
} as const satisfies Record<'hitting' | 'pitching', Partial<Record<OutcomeKey, { perGame: number; floor: number }>>>
type OutcomeKey = 'kPct' | 'bbPct' | 'runs'

/** The fewest plate appearances (batters faced, for a pitcher) a K%, a BB% or a run value needs to rank. */
export function outcomeMin(side: 'hitting' | 'pitching', key: OutcomeKey, gamesPlayed: number): number {
  const g = (OUTCOME_GATES[side] as Partial<Record<OutcomeKey, { perGame: number; floor: number }>>)[key]
  if (!g) throw new Error(`No ${side} gate for ${key}: measure one with npm run tracking-reliability first.`)
  return Math.max(g.floor, Math.round(g.perGame * gamesPlayed))
}

// `key` is what a leader was grouped on: the player's id, or under `keyOf` whatever it returned (the
// stored team rows group on the team the player was on in each game).
export interface VeloLeader { key: string; player: WpblPlayer | null; name: string; teamId: string | null; maxVelo: number; avgVelo: number; count: number }
export interface SpinLeader { key: string; player: WpblPlayer | null; name: string; teamId: string | null; avgSpin: number; maxSpin: number; count: number }
export interface FastballLeader { key: string; player: WpblPlayer | null; name: string; teamId: string | null; avgFb: number; count: number }
export interface ExitLeader { key: string; player: WpblPlayer | null; name: string; teamId: string | null; avgExit: number; maxExit: number; count: number; hard: number }

// ─── Quality of contact ────────────────────────────────────────────────────────

/** A hard-hit ball, in mph. MLB's is 95, which 13 of this league's 1,890 fair balls in 2026
 *  reached; 85 is about its top quarter (437, 23%). The SQL twin is `hard` in
 *  wpbl_tracking_batters (migration 20261211044659): change both or neither. */
export const WPBL_HARD_HIT_MPH = 85

/** The cutoff as a reader sees it: "85", not fmtSpeed's "85.0". */
export const hardHitText = (u: UnitSystem): string => fmtSpeed(WPBL_HARD_HIT_MPH, u, 0)

/** Statcast's launch-angle bands, by the radar's angle rather than its hit_type, which is
 *  'Undefined' on every foul. The SQL twin is the band counts in wpbl_tracking_batters. */
export const ANGLE_BANDS = { liner: 10, fly: 25, popup: 50 } as const

/** Fair balls summed: one batter's, or the league's. */
export interface ContactLine {
  balls: number
  exitSum: number
  hard: number
  angles: number
  angleSum: number
  grounders: number
  liners: number
  flies: number
  popups: number
}

export const EMPTY_CONTACT: ContactLine = { balls: 0, exitSum: 0, hard: 0, angles: 0, angleSum: 0, grounders: 0, liners: 0, flies: 0, popups: 0 }

/** The board's per-game batter rows summed (any subset: one batter's, or everyone's). */
export function contactFromGroups(rows: WpblTrackBatter[]): ContactLine {
  const c = { ...EMPTY_CONTACT }
  for (const r of rows) {
    c.balls += r.balls; c.exitSum += r.exit_sum; c.hard += r.hard
    c.angles += r.angles; c.angleSum += r.angle_sum
    c.grounders += r.grounders; c.liners += r.liners; c.flies += r.flies; c.popups += r.popups
  }
  return c
}

/** One batter's fair balls summed, the same arithmetic as the view's. */
export function contactFromBalls(balls: WpblContactBall[]): ContactLine {
  const c = { ...EMPTY_CONTACT }
  for (const b of balls) {
    c.balls++; c.exitSum += b.exit
    if (b.exit >= WPBL_HARD_HIT_MPH) c.hard++
    if (b.launch != null) {
      c.angles++; c.angleSum += b.launch
      if (b.launch < ANGLE_BANDS.liner) c.grounders++
      else if (b.launch < ANGLE_BANDS.fly) c.liners++
      else if (b.launch < ANGLE_BANDS.popup) c.flies++
      else c.popups++
    }
  }
  return c
}

/** One pitch type, one pitcher, over the season: the league's pitch-type table. */
export interface PitchTypeRow { player: WpblPlayer | null; name: string; teamId: string | null; type: string; count: number; avgVelo: number; avgSpin: number | null; avgBreak: number | null }
export interface PitchHit  { player: WpblPlayer | null; name: string; teamId: string | null; velo: number; pitchType: string | null; gameId: string; activityId: string }
export interface BattedBall { player: WpblPlayer | null; name: string; teamId: string | null; exit: number | null; distance: number | null; launch: number | null; hitType: string | null; gameId: string; activityId: string }

export interface TrackingBoard {
  pitchCount: number
  hitCount: number
  gameCount: number              // distinct games with any tracking data (drives the coverage note)
  veloLeaders: VeloLeader[]      // pitchers ranked by their hardest pitch
  spinLeaders: SpinLeader[]      // pitchers ranked by average spin, at least `minPitches` of it
  fastballLeaders: FastballLeader[] // pitchers ranked by average fastball, at least `minPitches` fastballs
  exitLeaders: ExitLeader[]      // batters ranked by average exit velocity, at least `minBalls` balls
  hardHitLeaders: ExitLeader[]   // the same batters ranked by their share of hard-hit balls
  league: ContactLine            // every fair ball of the season's games that count
  pitchTypes: PitchTypeRow[]     // each pitcher's feed-typed pitches, by type (rows.pitchTypes)
  minTyped: number               // the floor for one pitcher's pitch type to rank
  minPitches: number             // the floor for an average to rank (trackedMinPitches)
  minBalls: number               // the floor for a batter's average (trackedMinBalls)
  fastestPitches: PitchHit[]     // the single fastest pitches in the league
  hardestHits: BattedBall[]      // batted balls ranked by exit velocity
  longestHits: BattedBall[]      // batted balls ranked by distance
}

const EMPTY: TrackingBoard = {
  pitchCount: 0, hitCount: 0, gameCount: 0, veloLeaders: [], spinLeaders: [], fastballLeaders: [], exitLeaders: [],
  hardHitLeaders: [], league: EMPTY_CONTACT, pitchTypes: [], minTyped: 0,
  minPitches: 0, minBalls: 0, fastestPitches: [], hardestHits: [], longestHits: [],
}

/**
 * `games` IS REQUIRED, for the reason `sumBatting` and friends take it (see season.ts). These
 * are season leaderboards: the fastest pitch of the season, the hardest ball hit in it. A
 * tracking row carries a `game_id` and nothing else about its game, so it cannot say for itself
 * whether it belongs in one, and this signature previously had no way to ask. That cost nothing
 * only because the league published tracking for Aug 1 and Aug 2 and then stopped; the day it
 * publishes a postseason game, a playoff pitch tops the season's velocity board with nothing
 * saying so. An optional parameter would make forgetting it silent, which is the whole point.
 */
export function aggregateTracking(
  data: WpblTrackingBoardRows,
  players: WpblPlayer[],
  pitching: WpblPitchingLine[],
  games: WpblSeasonGame[],
  scope: SeasonScope = 'regular',
  /** Every player's average, below the gates too: the stored tracked seasons print a figure for a
   *  player who does not qualify (derive/trackedSeason.ts). The board never asks for it. */
  { ungated = false, keyOf }: {
    ungated?: boolean
    /** Group the velocity and exit-speed figures on something other than the player: called with the
     *  player each group was attributed to and its game, after attribution, so a team's figures take
     *  the same named and rescued pitches a player's do. Null drops the group. */
    keyOf?: (playerId: string, gameId: string) => string | null
  } = {},
): TrackingBoard {
  const keyed = (pid: string, gameId: string) => (keyOf ? keyOf(pid, gameId) : pid)
  // The Stats bar's slice. The postseason is its own board, never folded in unasked: the same
  // rule as every season total, and `scopedLines` fails closed on it (season.ts says why).
  const cutTo = <T extends { game_id: string }>(rows: T[]) => scopedLines(rows, games, scope)
  const tracked = cutTo(data.games)
  const groups = cutTo(data.pitchers)
  const highlights = cutTo(data.highlights)
  const batterGroups = cutTo(data.batters)
  // The box lines are the per-game "unnamed starter" rescue below, so they have to be cut to
  // the same set of games or the rescue can reach into a box score of the other slice.
  pitching = cutTo(pitching)
  if (tracked.length === 0 && groups.length === 0 && highlights.length === 0) return EMPTY

  const byApi = new Map<string, WpblPlayer>()
  const byNorm = new Map<string, WpblPlayer>()
  const pById = new Map<string, WpblPlayer>()
  for (const p of players) {
    // EVERY feed id she has held, not just the current one. The league mints a new player id
    // per team and again for the postseason, and a tracking row is keyed on whichever was
    // current when the pitch was thrown: mapping only `api_id` drops a traded pitcher's earlier
    // work onto the name matcher and, when two players share a name, onto nobody.
    for (const a of [...(p.api_ids ?? []), p.api_id]) if (a) byApi.set(a, p)
    byNorm.set(normName(p.name), p)
    pById.set(p.id, p)
  }
  const resolveByName = (feedName: string): WpblPlayer | null => {
    const disp = fmtFeedName(feedName)
    const exact = byNorm.get(normName(disp))
    if (exact) return exact
    const cands = players.filter(p => namesMatch(disp, p.name))
    return cands.length === 1 ? cands[0] : null
  }
  const resolve = (id: string | null, name: string | null): WpblPlayer | null =>
    id && byApi.has(id) ? byApi.get(id)! : name ? resolveByName(name) : null

  // ── Pitch attribution, per group: id → name → (per-game rescue below). A group is one
  //    pitcher's board pitches in one game: a velocity thrown to a batter, either kind (a pitch
  //    put in play counts). The feed's "rest_reconciliation" warmup/bullpen rows carry no batter
  //    and never reach a group, so they cannot count toward the velo leaders or be rescued onto
  //    a real pitcher (they were once dumped on the game's one un-tracked box pitcher). ──
  const groupAtt = groups.map(g => ({ g, pid: resolve(g.pitcher_id, g.pitcher_name)?.id ?? null }))

  // Per-game single-candidate rescue for the unnamed-starter pitches: if exactly one box
  // pitcher in the game has no tracking attributed to them, the game's unnamed pitches are
  // provably theirs.
  const attributedByGame = new Map<string, Set<string>>()
  for (const a of groupAtt) if (a.pid) {
    const s = attributedByGame.get(a.g.game_id) ?? new Set<string>()
    s.add(a.pid); attributedByGame.set(a.g.game_id, s)
  }
  const boxByGame = new Map<string, Set<string>>()
  for (const pl of pitching) {
    const s = boxByGame.get(pl.game_id) ?? new Set<string>()
    s.add(pl.player_id); boxByGame.set(pl.game_id, s)
  }
  const rescued = new Map<string, string>()
  for (const gameId of new Set(groupAtt.filter(a => !a.pid).map(a => a.g.game_id))) {
    const box = boxByGame.get(gameId); if (!box) continue
    const attributed = attributedByGame.get(gameId) ?? new Set<string>()
    const missing = [...box].filter(id => !attributed.has(id))
    if (missing.length === 1) rescued.set(gameId, missing[0])
  }
  for (const a of groupAtt) if (!a.pid) a.pid = rescued.get(a.g.game_id) ?? null

  // ── Per-pitcher velo / spin aggregates ──
  const agg = new Map<string, { n: number; veloSum: number; veloMax: number; spins: number; spinSum: number; spinMax: number; fb: number; fbSum: number }>()
  for (const { g, pid: who } of groupAtt) {
    const pid = who ? keyed(who, g.game_id) : null
    if (!pid) continue
    const a = agg.get(pid) ?? { n: 0, veloSum: 0, veloMax: 0, spins: 0, spinSum: 0, spinMax: 0, fb: 0, fbSum: 0 }
    a.n += g.pitches; a.veloSum += g.velo_sum; a.veloMax = Math.max(a.veloMax, g.velo_max)
    if (g.fastballs > 0) { a.fb += g.fastballs; a.fbSum += g.fb_velo_sum ?? 0 }
    if (g.spins > 0) { a.spins += g.spins; a.spinSum += g.spin_sum ?? 0; a.spinMax = Math.max(a.spinMax, g.spin_max ?? 0) }
    agg.set(pid, a)
  }

  const veloLeaders: VeloLeader[] = [...agg.entries()]
    .filter(([, a]) => a.n > 0)
    .map(([pid, a]) => {
      const p = pById.get(pid) ?? null
      return { key: pid, player: p, name: p?.name ?? '—', teamId: p?.team_id ?? null, maxVelo: a.veloMax, avgVelo: a.veloSum / a.n, count: a.n }
    })
    .sort((a, b) => b.maxVelo - a.maxVelo || b.avgVelo - a.avgVelo)

  const gameCount = tracked.filter(g => g.pitches > 0 || g.batted > 0).length
  const minPitches = trackedMinPitches(gameCount)
  const spinLeaders: SpinLeader[] = [...agg.entries()]
    .filter(([, a]) => a.spins > 0 && (ungated || a.spins >= minPitches))
    .map(([pid, a]) => {
      const p = pById.get(pid) ?? null
      return { key: pid, player: p, name: p?.name ?? '—', teamId: p?.team_id ?? null, avgSpin: a.spinSum / a.spins, maxSpin: a.spinMax, count: a.spins }
    })
    .sort((a, b) => b.avgSpin - a.avgSpin)

  // A pitcher's average over every pitch ranks one who throws more breaking balls slower for it,
  // so the velocity average is the fastball's alone, on the same floor as spin.
  const fastballLeaders: FastballLeader[] = [...agg.entries()]
    .filter(([, a]) => a.fb > 0 && (ungated || a.fb >= minPitches))
    .map(([pid, a]) => {
      const p = pById.get(pid) ?? null
      return { key: pid, player: p, name: p?.name ?? '—', teamId: p?.team_id ?? null, avgFb: a.fbSum / a.fb, count: a.fb }
    })
    .sort((a, b) => b.avgFb - a.avgFb)

  // ── Batters' exit velocity, per group: id, then name. No rescue: a ball in play always names
  //    its batter; the unnamed rows are pitchers'. ──
  const minBalls = trackedMinBalls(gameCount)
  const bat = new Map<string, { n: number; sum: number; max: number; hard: number }>()
  for (const g of batterGroups) {
    const who = resolve(g.batter_id, g.batter_name)?.id
    const pid = who ? keyed(who, g.game_id) : null
    if (!pid) continue
    const a = bat.get(pid) ?? { n: 0, sum: 0, max: 0, hard: 0 }
    a.n += g.balls; a.sum += g.exit_sum; a.max = Math.max(a.max, g.exit_max); a.hard += g.hard
    bat.set(pid, a)
  }
  const exitLeaders: ExitLeader[] = [...bat.entries()]
    .filter(([, a]) => a.n > 0 && (ungated || a.n >= minBalls))
    .map(([pid, a]) => {
      const p = pById.get(pid) ?? null
      return { key: pid, player: p, name: p?.name ?? '—', teamId: p?.team_id ?? null, avgExit: a.sum / a.n, maxExit: a.max, count: a.n, hard: a.hard }
    })
    .sort((a, b) => b.avgExit - a.avgExit)
  const hardHitLeaders = [...exitLeaders].sort((a, b) => b.hard / b.count - a.hard / a.count || b.avgExit - a.avgExit)
  const league = contactFromGroups(batterGroups)

  // ── The league's pitch types: each pitcher's sliders, curveballs and the rest, from the feed's
  //    own types. Attributed like the velocity groups, the unnamed-starter rescue included. A third
  //    of the pitch floor, since a type is a share of what a pitcher throws. ──
  const minTyped = Math.max(10, Math.round(minPitches / 3))
  const typeAgg = new Map<string, { pid: string; type: string; n: number; velo: number; spins: number; spin: number; breaks: number; hb: number }>()
  for (const r of cutTo(data.pitchTypes ?? [])) {
    const pid = resolve(r.pitcher_id, r.pitcher_name)?.id ?? rescued.get(r.game_id)
    const type = pitchTypeKey(r.pitch_type)
    if (!pid || !type) continue
    const k = `${pid}|${type}`
    const a = typeAgg.get(k) ?? { pid, type, n: 0, velo: 0, spins: 0, spin: 0, breaks: 0, hb: 0 }
    a.n += r.pitches; a.velo += r.velo_sum; a.spins += r.spins; a.spin += r.spin_sum ?? 0
    a.breaks += r.breaks; a.hb += r.hbreak_sum ?? 0
    typeAgg.set(k, a)
  }
  const pitchTypes: PitchTypeRow[] = [...typeAgg.values()]
    .filter(a => a.n >= minTyped)
    .map(a => {
      const p = pById.get(a.pid) ?? null
      return {
        player: p, name: p?.name ?? '—', teamId: p?.team_id ?? null, type: a.type, count: a.n,
        avgVelo: a.velo / a.n, avgSpin: a.spins ? a.spin / a.spins : null, avgBreak: a.breaks ? a.hb / a.breaks : null,
      }
    })
    .sort((a, b) => b.avgVelo - a.avgVelo)

  // ── The lists of single events, from the highlight rows: the server keeps each season's and
  //    each kind of game's top 12 of every list, so the top 12 of the games that count are here. ──
  const fastestPitches: PitchHit[] = highlights
    .filter(r => r.release_speed != null && r.release_speed > 0 && r.batter_name != null)
    .sort((a, b) => (b.release_speed ?? 0) - (a.release_speed ?? 0))
    .slice(0, 12)
    .map(r => {
      const found = resolve(r.pitcher_id, r.pitcher_name)
      const pid = found?.id ?? rescued.get(r.game_id) ?? null
      const p = pid ? pById.get(pid) ?? null : null
      return { player: p, name: p?.name ?? (r.pitcher_name ? fmtFeedName(r.pitcher_name) : 'Unknown'), teamId: p?.team_id ?? null, velo: r.release_speed!, pitchType: prettyType(r.pitch_type), gameId: r.game_id, activityId: r.activity_id }
    })

  // ── Batted balls, attributed to the batter. Exit velocity and distance are independent
  //    feed fields (a tracked ball may carry one without the other), so the two boards are
  //    gated separately: hardest-hit needs an exit-velo reading, longest needs a distance.
  //    (A HR with a distance but no exit velo must still rank on the longest board.) ──
  const toBall = (r: WpblTrackHighlight): BattedBall => {
    const player = resolve(r.batter_id, r.batter_name)
    return {
      player,
      name: player?.name ?? (r.batter_name ? fmtFeedName(r.batter_name) : 'Unknown'),
      teamId: player?.team_id ?? null,
      exit: r.exit_speed, distance: r.distance, launch: r.launch_angle, hitType: prettyType(r.hit_type),
      gameId: r.game_id, activityId: r.activity_id,
    }
  }
  // Fair balls only: a highlight row can be here for its pitch speed and be a foul.
  const hardestHits = highlights
    .filter(r => r.fair && r.exit_speed != null && r.exit_speed > 0)
    .map(toBall).sort((a, b) => (b.exit ?? 0) - (a.exit ?? 0)).slice(0, 12)
  const longestHits = highlights
    .filter(r => r.fair && r.distance != null && r.distance > 0)
    .map(toBall).sort((a, b) => (b.distance ?? 0) - (a.distance ?? 0)).slice(0, 12)

  // The counts come from the per-game totals, not the lists: a pitch is a board pitch, a batted
  // ball any row with an exit velocity or a distance. The coverage note counts the games that
  // carry either, so it stays honest as the feed adds games.
  const pitchCount = tracked.reduce((n, g) => n + g.pitches, 0)
  const hitCount = tracked.reduce((n, g) => n + g.batted, 0)

  return {
    pitchCount, hitCount, gameCount, veloLeaders, spinLeaders, fastballLeaders, exitLeaders, hardHitLeaders, league,
    pitchTypes, minTyped, minPitches, minBalls, fastestPitches, hardestHits, longestHits,
  }
}
