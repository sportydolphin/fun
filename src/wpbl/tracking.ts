import { regularSeasonLines, type WpblSeasonGame } from './season'
import { pitchTypeKey, pitchTypeLabel } from './trackingReadings'
import type { WpblTrackingBoardRows, WpblTrackHighlight, WpblPlayer, WpblPitchingLine } from './types'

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
// a reliever's 4 pitches ranked beside a starter's 600 on "Most spin". Scaled with the games
// tracked, as the batting title's bar scales with games played, so April's board is not empty:
// 2.5 a tracked game is 75 pitches over 2026's 30 regular-season games: about two starts.
export const TRACKED_PITCHES_PER_GAME = 2.5
export const TRACKED_MIN_PITCHES_FLOOR = 20

/** The fewest tracked pitches a pitcher's average needs to rank on the board. */
export function trackedMinPitches(trackedGames: number): number {
  return Math.max(TRACKED_MIN_PITCHES_FLOOR, Math.round(TRACKED_PITCHES_PER_GAME * trackedGames))
}

// The same idea for a batter's average exit velocity: one tracked ball in play a game, 30 over 2026's
// regular season, which 41 of its 74 tracked batters reach. A regular puts two or three a game in play.
export const TRACKED_BALLS_PER_GAME = 1
export const TRACKED_MIN_BALLS_FLOOR = 10

/** The fewest tracked balls in play a batter's average exit velocity needs to rank. */
export function trackedMinBalls(trackedGames: number): number {
  return Math.max(TRACKED_MIN_BALLS_FLOOR, Math.round(TRACKED_BALLS_PER_GAME * trackedGames))
}

export interface VeloLeader { player: WpblPlayer | null; name: string; teamId: string | null; maxVelo: number; avgVelo: number; count: number }
export interface SpinLeader { player: WpblPlayer | null; name: string; teamId: string | null; avgSpin: number; maxSpin: number; count: number }
export interface FastballLeader { player: WpblPlayer | null; name: string; teamId: string | null; avgFb: number; count: number }
export interface ExitLeader { player: WpblPlayer | null; name: string; teamId: string | null; avgExit: number; maxExit: number; count: number }
export interface PitchHit  { player: WpblPlayer | null; name: string; teamId: string | null; velo: number; pitchType: string | null; gameId: string }
export interface BattedBall { player: WpblPlayer | null; name: string; teamId: string | null; exit: number | null; distance: number | null; launch: number | null; hitType: string | null; gameId: string }

export interface TrackingBoard {
  pitchCount: number
  hitCount: number
  gameCount: number              // distinct games with any tracking data (drives the coverage note)
  veloLeaders: VeloLeader[]      // pitchers ranked by their hardest pitch
  spinLeaders: SpinLeader[]      // pitchers ranked by average spin, at least `minPitches` of it
  fastballLeaders: FastballLeader[] // pitchers ranked by average fastball, at least `minPitches` fastballs
  exitLeaders: ExitLeader[]      // batters ranked by average exit velocity, at least `minBalls` balls
  minPitches: number             // the floor for an average to rank (trackedMinPitches)
  minBalls: number               // the floor for a batter's average (trackedMinBalls)
  fastestPitches: PitchHit[]     // the single fastest pitches in the league
  hardestHits: BattedBall[]      // batted balls ranked by exit velocity
  longestHits: BattedBall[]      // batted balls ranked by distance
}

const EMPTY: TrackingBoard = {
  pitchCount: 0, hitCount: 0, gameCount: 0, veloLeaders: [], spinLeaders: [], fastballLeaders: [], exitLeaders: [],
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
): TrackingBoard {
  const tracked = regularSeasonLines(data.games, games)
  const groups = regularSeasonLines(data.pitchers, games)
  const highlights = regularSeasonLines(data.highlights, games)
  const batterGroups = regularSeasonLines(data.batters, games)
  // The box lines are the per-game "unnamed starter" rescue below, so they have to be cut to
  // the same set of games or the rescue can reach into a postseason box score.
  pitching = regularSeasonLines(pitching, games)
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
  for (const { g, pid } of groupAtt) {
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
      return { player: p, name: p?.name ?? '—', teamId: p?.team_id ?? null, maxVelo: a.veloMax, avgVelo: a.veloSum / a.n, count: a.n }
    })
    .sort((a, b) => b.maxVelo - a.maxVelo || b.avgVelo - a.avgVelo)

  const gameCount = tracked.filter(g => g.pitches > 0 || g.batted > 0).length
  const minPitches = trackedMinPitches(gameCount)
  const spinLeaders: SpinLeader[] = [...agg.entries()]
    .filter(([, a]) => a.spins >= minPitches)
    .map(([pid, a]) => {
      const p = pById.get(pid) ?? null
      return { player: p, name: p?.name ?? '—', teamId: p?.team_id ?? null, avgSpin: a.spinSum / a.spins, maxSpin: a.spinMax, count: a.spins }
    })
    .sort((a, b) => b.avgSpin - a.avgSpin)

  // A pitcher's average over every pitch ranks one who throws more breaking balls slower for it,
  // so the velocity average is the fastball's alone, on the same floor as spin.
  const fastballLeaders: FastballLeader[] = [...agg.entries()]
    .filter(([, a]) => a.fb >= minPitches)
    .map(([pid, a]) => {
      const p = pById.get(pid) ?? null
      return { player: p, name: p?.name ?? '—', teamId: p?.team_id ?? null, avgFb: a.fbSum / a.fb, count: a.fb }
    })
    .sort((a, b) => b.avgFb - a.avgFb)

  // ── Batters' exit velocity, per group: id, then name. No rescue: a ball in play always names
  //    its batter; the unnamed rows are pitchers'. ──
  const minBalls = trackedMinBalls(gameCount)
  const bat = new Map<string, { n: number; sum: number; max: number }>()
  for (const g of batterGroups) {
    const pid = resolve(g.batter_id, g.batter_name)?.id
    if (!pid) continue
    const a = bat.get(pid) ?? { n: 0, sum: 0, max: 0 }
    a.n += g.balls; a.sum += g.exit_sum; a.max = Math.max(a.max, g.exit_max)
    bat.set(pid, a)
  }
  const exitLeaders: ExitLeader[] = [...bat.entries()]
    .filter(([, a]) => a.n >= minBalls)
    .map(([pid, a]) => {
      const p = pById.get(pid) ?? null
      return { player: p, name: p?.name ?? '—', teamId: p?.team_id ?? null, avgExit: a.sum / a.n, maxExit: a.max, count: a.n }
    })
    .sort((a, b) => b.avgExit - a.avgExit)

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
      return { player: p, name: p?.name ?? (r.pitcher_name ? fmtFeedName(r.pitcher_name) : 'Unknown'), teamId: p?.team_id ?? null, velo: r.release_speed!, pitchType: prettyType(r.pitch_type), gameId: r.game_id }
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
      gameId: r.game_id,
    }
  }
  const hardestHits = highlights
    .filter(r => r.exit_speed != null && r.exit_speed > 0)
    .map(toBall).sort((a, b) => (b.exit ?? 0) - (a.exit ?? 0)).slice(0, 12)
  const longestHits = highlights
    .filter(r => r.distance != null && r.distance > 0)
    .map(toBall).sort((a, b) => (b.distance ?? 0) - (a.distance ?? 0)).slice(0, 12)

  // The counts come from the per-game totals, not the lists: a pitch is a board pitch, a batted
  // ball any row with an exit velocity or a distance. The coverage note counts the games that
  // carry either, so it stays honest as the feed adds games.
  const pitchCount = tracked.reduce((n, g) => n + g.pitches, 0)
  const hitCount = tracked.reduce((n, g) => n + g.batted, 0)

  return { pitchCount, hitCount, gameCount, veloLeaders, spinLeaders, fastballLeaders, exitLeaders, minPitches, minBalls, fastestPitches, hardestHits, longestHits }
}
