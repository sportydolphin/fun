import { catcherIndex, type CatcherSourceLine } from './catching'
import { errorFielders, reachedOnError, type FielderAt } from './fielding'
import { isPlateAppearance } from '../league'
import type { WpblRunValuePlay } from '../types'
import type { PlayFielders } from '../../league/types'

// ─── The radar's fielding: outfield catch probability and catcher pop time ──────
//
// OUTS ABOVE AVERAGE, FROM WHERE THE BALL CAME DOWN AND HOW LONG IT WAS UP. TrackMan's /hits gives
// every ball in play its landing distance, its direction and its hang time. An outfielder's chance
// is a fly ball or liner landing in the outfield; the league's out rate for a ball like it (how far
// the average outfielder at that position had to go, and how long they had) is its catch
// probability, and a player's outs above average are their catches minus the sum of those.
//
// WHAT IT IS NOT. Statcast measures the distance from where the fielder actually stood when the
// pitch was thrown. The radar here never saw the fielders, so the distance is from where the
// league's outfielders stood on average at each position (`OutfieldSpots`: the middle of the balls
// each caught). A fielder who plays deep gets no credit for the deep ball that was always theirs and
// no blame for the bloop in front of them; over a season that mostly washes out, but it is why this
// rates range and positioning together, as zone ratings did.
//
// WHOSE BALL. A catch is the catcher's, in the scorer's words ("flied out to cf"). A ball that fell
// in belongs to the position whose spot was nearest where it landed, or to the outfielder an error on
// it names. A ball an infielder caught is not an outfielder's chance at all, so it is left out, as
// is a home run. The radar's direction was checked against the scorer before any of this was built
// (Dec 13, 2026): of 285 caught fly balls, the left fielders' middle 80% sat from -37 to -18
// degrees, the center fielders' from -16 to 4, the right fielders' from 7 to 25.
//
// WHO WAS STANDING THERE comes from `defenseIndex`, the replay of the box score and the play log
// that the WAR engine's range credit uses, so a player's chances here and their innings there agree.
//
// POP TIME ONLY ON A STEAL OF SECOND. The radar times every throw it sees from the plate, 158 in
// 2026, and most are not steal attempts: the throw around the infield after a strikeout (2.7 s on
// average, a catcher in no hurry) and back-picks. A throw counts when the plate appearance it fell
// in holds exactly one attempt to steal second and that one throw, with no pickoff beside it and no
// strikeout on the very pitch: then the throw and the attempt are the same play. Savant times
// throws to second alone too, since a throw to third is a shorter one.

export type OutfieldPosition = 'lf' | 'cf' | 'rf'
export const OUTFIELD: readonly OutfieldPosition[] = ['lf', 'cf', 'rf']

/** A tracked ball in play with what the outfield needs: where it came down and how long it took. */
export interface FieldedBall {
  game_id: string
  play_sequence: number
  /** Degrees from straight away center, negative toward third base. */
  spray: number
  /** Feet from the plate to where it came down. */
  distance: number
  /** Seconds in the air. */
  hang: number
  launch: number
}

/** A throw the radar timed from the plate, tied to the pitch it followed. */
export interface CatcherThrow {
  game_id: string
  play_sequence: number
  /** 1 for the first pitch of the plate appearance. */
  pitch_index: number
  pop: number | null
  exchange: number | null
}

type Play = Pick<WpblRunValuePlay, 'game_id' | 'sequence' | 'team_id' | 'narrative' | 'event_type' | 'pitch_sequence'>
  & { is_hit?: boolean | null; details?: { fielders?: PlayFielders } | null }
type Game = { id: string; home_team_id?: string | null; away_team_id?: string | null }

// A ball an outfielder could have reached: in the air (Statcast's line-drive floor), past the
// infield dirt, and fair. A foul fly caught for an out is still a chance; one that fell untouched
// is 'Undefined' in /hits and never reaches here, so foul territory is left out on both sides.
export const MIN_LAUNCH = 10
export const MIN_DISTANCE = 150
export const MAX_SPRAY = 45

// The batter's own clause: "flied out to cf", "lined into double play ss to 1b", "popped up to 2b".
const CAUGHT = /\b(?:flied|lined|popped|fouled) (?:out|up|into (?:a )?double play),? (?:to )?(lf|cf|rf|1b|2b|3b|ss|p|c)\b/i
const HOMER = /\bhomered\b|\bhome run\b/i

export type BallFate =
  | { kind: 'caught'; pos: OutfieldPosition }
  | { kind: 'fell'; pos: OutfieldPosition | null }
  | { kind: 'skip' }

/** What became of a ball in the air, in the scorer's words: caught by an outfielder, fallen in
 *  (with the outfielder an error names, if one does), or not an outfielder's ball at all. */
export function ballFate(play: Pick<Play, 'narrative' | 'event_type'> & { is_hit?: boolean | null }): BallFate {
  const text = play.narrative ?? ''
  const own = text.split(';')[0]
  if (HOMER.test(own) || play.event_type === 'home_run') return { kind: 'skip' }
  const caught = CAUGHT.exec(own)
  if (caught) {
    const pos = caught[1].toLowerCase()
    return (OUTFIELD as readonly string[]).includes(pos) ? { kind: 'caught', pos: pos as OutfieldPosition } : { kind: 'skip' }
  }
  if (reachedOnError(text)) {
    const of = errorFielders(own).find(p => (OUTFIELD as readonly string[]).includes(p)) as OutfieldPosition | undefined
    return of ? { kind: 'fell', pos: of } : { kind: 'skip' }
  }
  if (play.is_hit) return { kind: 'fell', pos: null }
  // Any other ending (a ground-ball out, a fielder's choice) says the radar and the scorer are not
  // describing the same ball, and the scorer wins.
  return { kind: 'skip' }
}

/** Where a ball came down, in feet: x toward first base, y out toward center. */
export const landing = (b: Pick<FieldedBall, 'spray' | 'distance'>) => {
  const r = (b.spray * Math.PI) / 180
  return { x: b.distance * Math.sin(r), y: b.distance * Math.cos(r) }
}

export const isOutfieldChance = (b: FieldedBall) =>
  b.launch >= MIN_LAUNCH && b.distance >= MIN_DISTANCE && Math.abs(b.spray) <= MAX_SPRAY && b.hang > 0

export type OutfieldSpots = Record<OutfieldPosition, { x: number; y: number }>

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** A judged chance: the ball, the position it belonged to, how far that position's spot was from
 *  where it landed, and whether it was caught. */
export interface Chance { ball: FieldedBall; play: Play; pos: OutfieldPosition; reach: number; caught: boolean }

/** Where each outfield position stands on average: the middle of the balls it caught. */
export function outfieldSpots(judged: readonly { ball: FieldedBall; fate: BallFate }[]): OutfieldSpots | null {
  const spots: Partial<OutfieldSpots> = {}
  for (const pos of OUTFIELD) {
    const pts = judged.filter(j => j.fate.kind === 'caught' && j.fate.pos === pos).map(j => landing(j.ball))
    if (pts.length < 5) return null
    spots[pos] = { x: median(pts.map(p => p.x)), y: median(pts.map(p => p.y)) }
  }
  return spots as OutfieldSpots
}

const reachFrom = (spot: { x: number; y: number }, b: FieldedBall) => {
  const l = landing(b)
  return Math.hypot(l.x - spot.x, l.y - spot.y)
}

/** The position whose spot is nearest where the ball came down. */
export function nearestPosition(spots: OutfieldSpots, b: FieldedBall): OutfieldPosition {
  let best: OutfieldPosition = 'cf', d = Infinity
  for (const pos of OUTFIELD) {
    const r = reachFrom(spots[pos], b)
    if (r < d) { d = r; best = pos }
  }
  return best
}

/** Every outfield chance among the balls, with its position and reach. */
export function outfieldChances(balls: readonly FieldedBall[], plays: readonly Play[], spots?: OutfieldSpots | null): { chances: Chance[]; spots: OutfieldSpots | null } {
  const byKey = new Map(plays.map(p => [`${p.game_id}|${p.sequence}`, p]))
  const judged: { ball: FieldedBall; play: Play; fate: BallFate }[] = []
  for (const ball of balls) {
    if (!isOutfieldChance(ball)) continue
    const play = byKey.get(`${ball.game_id}|${ball.play_sequence}`)
    if (!play) continue
    const fate = ballFate(play)
    if (fate.kind !== 'skip') judged.push({ ball, play, fate })
  }
  const at = spots ?? outfieldSpots(judged)
  if (!at) return { chances: [], spots: null }
  const chances = judged.map(({ ball, play, fate }) => {
    const pos = fate.kind === 'skip' ? 'cf' : fate.pos ?? nearestPosition(at, ball)
    return { ball, play, pos, reach: reachFrom(at[pos], ball), caught: fate.kind === 'caught' }
  })
  return { chances, spots: at }
}

// ── The catch model ─────────────────────────────────────────────────────────────
//
// A logistic curve in the two things that decide a catch: the speed the fielder needed (reach over
// hang time) and the hang time itself, which buys time to read the ball and cover ground at full
// speed. Fit on every season's chances at once, as the expected-stats model is, since one season is
// a few hundred balls. A small ridge keeps a season with every short ball caught from running a
// coefficient off to infinity.

export interface CatchModel { spots: OutfieldSpots; coef: readonly number[]; n: number }

const features = (reach: number, hang: number) => [1, reach / Math.max(hang, 0.5), hang]
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z))

/** Fit by Newton's method (iteratively reweighted least squares). */
export function fitLogistic(xs: readonly number[][], ys: readonly number[], ridge = 1e-3, iters = 50): number[] {
  const k = xs[0]?.length ?? 0
  let w = new Array<number>(k).fill(0)
  for (let it = 0; it < iters; it++) {
    const g = new Array<number>(k).fill(0)
    const h = Array.from({ length: k }, () => new Array<number>(k).fill(0))
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i], p = sigmoid(x.reduce((s, v, j) => s + v * w[j], 0))
      const r = p * (1 - p)
      for (let a = 0; a < k; a++) {
        g[a] += (ys[i] - p) * x[a]
        for (let b = 0; b < k; b++) h[a][b] += r * x[a] * x[b]
      }
    }
    for (let a = 1; a < k; a++) { g[a] -= ridge * w[a]; h[a][a] += ridge }
    const step = solve(h, g)
    if (!step) break
    w = w.map((v, j) => v + step[j])
    if (Math.max(...step.map(Math.abs)) < 1e-9) break
  }
  return w
}

/** Gaussian elimination with partial pivoting; null when the system is singular. */
function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length
  const m = a.map((row, i) => [...row, b[i]])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r
    if (Math.abs(m[p][c]) < 1e-12) return null
    ;[m[c], m[p]] = [m[p], m[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = m[r][c] / m[c][c]
      for (let j = c; j <= n; j++) m[r][j] -= f * m[c][j]
    }
  }
  return m.map((row, i) => row[n] / row[i])
}

/** The league's catch model, from every chance it has. Null under a sample it could stand on. */
export function fitCatchModel(balls: readonly FieldedBall[], plays: readonly Play[]): CatchModel | null {
  const { chances, spots } = outfieldChances(balls, plays)
  if (!spots || chances.length < 100) return null
  const coef = fitLogistic(chances.map(c => features(c.reach, c.ball.hang)), chances.map(c => (c.caught ? 1 : 0)))
  return { spots, coef, n: chances.length }
}

/** The chance the average outfielder makes this catch. */
export const catchProbability = (m: CatchModel, reach: number, hang: number) =>
  sigmoid(features(reach, hang).reduce((s, v, j) => s + v * m.coef[j], 0))

export interface OutfieldLine { chances: number; outs: number; expected: number }

/** Each player's outfield chances, catches and expected catches over the balls handed in. */
export function outfieldLines(
  model: CatchModel, balls: readonly FieldedBall[], plays: readonly Play[], games: readonly Game[], fielderAt: FielderAt,
): Map<string, OutfieldLine> {
  const byGame = new Map(games.map(g => [g.id, g]))
  const out = new Map<string, OutfieldLine>()
  for (const c of outfieldChances(balls, plays, model.spots).chances) {
    const g = byGame.get(c.play.game_id)
    const team = c.play.team_id === g?.home_team_id ? g?.away_team_id : g?.home_team_id
    if (!team) continue
    const who = fielderAt(c.play.game_id, team, c.pos, c.play.sequence)
    if (!who) continue
    const line = out.get(who) ?? { chances: 0, outs: 0, expected: 0 }
    line.chances++
    if (c.caught) line.outs++
    line.expected += catchProbability(model, c.reach, c.ball.hang)
    out.set(who, line)
  }
  return out
}

// ── Pop time ────────────────────────────────────────────────────────────────────

const AT_SECOND = /\bstole second\b|\bout at second\b[^;]*\bcaught stealing\b/gi
const ANY_ATTEMPT = /\bstole (?:second|third|home)\b|\bcaught stealing\b/gi
const PICKOFF = /\bpick(?:ed)? ?off\b|\bpickoff\b/i
// A caught stealing thrown by someone other than the catcher: the chain starts at the pitcher.
const FROM_PITCHER = /\bout at second p to\b/i
const STRIKEOUT = /\bstruck out\b/i

const pitchesIn = (seq: string | null | undefined) => (seq ?? '').replace(/[^A-Za-z]/g, '').length

/** The throws that were a catcher's attempt to throw out a runner stealing second. */
export function stealThrows(throws: readonly CatcherThrow[], plays: readonly Play[]): CatcherThrow[] {
  const byGame = new Map<string, Play[]>()
  for (const p of plays) {
    const arr = byGame.get(p.game_id) ?? []
    arr.push(p); byGame.set(p.game_id, arr)
  }
  for (const arr of byGame.values()) arr.sort((a, b) => a.sequence - b.sequence)
  const perPa = new Map<string, number>()
  for (const t of throws) perPa.set(`${t.game_id}|${t.play_sequence}`, (perPa.get(`${t.game_id}|${t.play_sequence}`) ?? 0) + 1)

  const kept: CatcherThrow[] = []
  for (const t of throws) {
    if (t.pop == null || perPa.get(`${t.game_id}|${t.play_sequence}`) !== 1) continue
    const rows = byGame.get(t.game_id) ?? []
    const at = rows.findIndex(p => p.sequence === t.play_sequence)
    if (at < 0) continue
    const end = rows[at]
    // The rows of this plate appearance before the one that ended it: steals, pickoffs, changes.
    const before: Play[] = []
    for (let i = at - 1; i >= 0 && !isPlateAppearance(rows[i]); i--) before.push(rows[i])
    // The ending row's own clauses after the batter's ("…; X stole second").
    const tail = (end.narrative ?? '').split(';').slice(1).join(';')
    const texts = [...before.map(p => p.narrative ?? ''), tail]
    const all = texts.join(' | ')
    if (PICKOFF.test(all)) continue
    const attempts = (all.match(ANY_ATTEMPT) ?? []).length
    const second = (all.match(AT_SECOND) ?? []).length
    if (attempts !== 1 || second !== 1 || FROM_PITCHER.test(all)) continue
    // The throw on the strikeout's last pitch is the throw around the horn unless the strikeout
    // row itself has the steal in it.
    if (STRIKEOUT.test((end.narrative ?? '').split(';')[0]) && t.pitch_index >= pitchesIn(end.pitch_sequence)
      && !tail.match(ANY_ATTEMPT)) continue
    kept.push(t)
  }
  return kept
}

/** Savant's floor for a pop-time leaderboard: five throws to second. */
export const MIN_POP_THROWS = 5

export interface PopLine { throws: number; pop: number; exchange: number | null; exchanges: number; best: number }

/** Each catcher's throws on steals of second: average pop time, average exchange, best pop. */
export function popLines(
  throws: readonly CatcherThrow[], plays: readonly Play[], games: readonly Game[], lines: readonly CatcherSourceLine[],
  players: readonly { id: string; name: string }[],
): Map<string, PopLine> {
  const catcherAt = catcherIndex(lines, plays, players)
  const byGame = new Map(games.map(g => [g.id, g]))
  const byKey = new Map(plays.map(p => [`${p.game_id}|${p.sequence}`, p]))
  const acc = new Map<string, { n: number; pop: number; ex: number; exN: number; best: number }>()
  for (const t of stealThrows(throws, plays)) {
    const play = byKey.get(`${t.game_id}|${t.play_sequence}`), g = byGame.get(t.game_id)
    const team = play?.team_id === g?.home_team_id ? g?.away_team_id : g?.home_team_id
    if (!play || !team) continue
    const who = catcherAt(t.game_id, team, t.play_sequence)
    if (!who) continue
    const a = acc.get(who) ?? { n: 0, pop: 0, ex: 0, exN: 0, best: Infinity }
    a.n++; a.pop += t.pop!; a.best = Math.min(a.best, t.pop!)
    if (t.exchange != null) { a.ex += t.exchange; a.exN++ }
    acc.set(who, a)
  }
  const out = new Map<string, PopLine>()
  for (const [id, a] of acc) {
    out.set(id, { throws: a.n, pop: a.pop / a.n, exchange: a.exN ? a.ex / a.exN : null, exchanges: a.exN, best: a.best })
  }
  return out
}

