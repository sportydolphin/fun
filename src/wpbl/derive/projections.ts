// Projections for the next season: each player's rates pulled toward the league by how much a
// season this short can be trusted, with World Cup lines as extra, discounted evidence, and a range
// from simulating the season many times. Owner-only on /admin until the 2027 rosters fill out.
//
// HOW FAR TO PULL IS MEASURED, NOT BORROWED. Marcel's 1200 PA, and MLB's stabilization points
// (K% near 60 PA, OBP near 460), assume MLB's talent spread. This league's is much wider: measured
// on the 2026 season, K% needs about 35 PA and OBP about 94 before a player's own line counts for
// half. Borrowed constants would flatten every 2026 regular into the league average. So
// `regressionPoints` measures each rate's point every time it runs, by method of moments: the
// spread of players' rates, minus the spread pure chance would give them at their PA, is the
// spread in talent, and the point is p(1 - p) over that. The floor and the cap keep one odd
// season from turning regression off or swallowing everyone; both are wide of anything measured.
//
// ONE PRIOR PER PLAYER FROM THE WORLD CUP, TRANSLATED AND DISCOUNTED. A World Cup line is a
// different environment (2026: slugging about 20% lower, walks higher), so each rate is first
// scaled by the ratio between the two settings for the players who have both, then counted at
// `wcWeight` of its PA. The same 18 players showed walks and slugging carrying over (r .53, .59)
// and K% and OBP barely (.21, .16), which is why the weight is a setting the page shows beside that
// check rather than a constant.
//
// TRACKMAN REPLACES PART OF THE LINE WHERE IT PREDICTS BETTER, AND NOWHERE ELSE. A rate the radar
// reads sooner than the box score does (a hitter's strikeouts from how often they miss) is fit as a
// straight line across the season's players and blended into the player's own line at a weight the
// check measured (`TRACKED_EVIDENCE`, `npm run projection-check`). Blended, not added: the radar saw
// the same trips, so adding would claim twice the evidence and narrow the range.
//
// THE RANGE IS A SEASON, NOT TALENT ALONE. Each draw picks a talent from each rate's posterior and
// then plays a season of PAs at it, so the 10th to 90th percentile carries both what we do not know
// about the player and the luck of 30 games. That is the honest width: most of it is the luck.
//
// The slash line and wOBA go through `battingFromCounts` and `woba`, FIP through
// `pitchingFromCounts` and `fip`, so a projection reads on the same definitions as every stat on
// the site. No runtime imports beyond pure modules.
import {
  battingFromCounts, fip, fipConstant, pitchingFromCounts,
  type FipWeights, type WpblBattingCounts, type WpblPitchingCounts,
} from '../stats'
import { woba, wobaContext, wrcPlus, type WobaWeights } from './linearWeights'
import { log5, seriesWinProb } from './seriesOdds'
import type { InternationalEvent } from '../../intl/wbsc/international'

// ─── Events ───────────────────────────────────────────────────────────────────

/** A hitter's line as the outcomes the model projects, per plate appearance. `bb` carries HBP:
 *  both put the batter on first without a ball in play, and HBP alone is too rare to measure. */
export const BAT_KEYS = ['k', 'bb', 's1', 'xbh', 'hr'] as const
/** A pitcher's, per batter faced. `h` is hits other than home runs. */
export const PIT_KEYS = ['k', 'bb', 'hr', 'h'] as const
export type BatKey = typeof BAT_KEYS[number]
export type PitKey = typeof PIT_KEYS[number]

export type Events<K extends string> = { n: number } & Record<K, number>

interface BatCountsLike { ab: number; h: number; doubles: number; triples: number; hr: number; bb: number; hbp: number; so: number; sf: number; sh: number }
interface PitCountsLike { bf: number; h: number; hr: number; bb: number; hbp: number; so: number }

export function batEvents(c: BatCountsLike): Events<BatKey> {
  return {
    n: c.ab + c.bb + c.hbp + c.sf + c.sh,
    k: c.so, bb: c.bb + c.hbp, s1: c.h - c.doubles - c.triples - c.hr, xbh: c.doubles + c.triples, hr: c.hr,
  }
}

export function pitEvents(c: PitCountsLike): Events<PitKey> {
  return { n: c.bf, k: c.so, bb: c.bb + c.hbp, hr: c.hr, h: c.h - c.hr }
}

export function addEvents<K extends string>(keys: readonly K[], a: Events<K> | null, b: Events<K> | null): Events<K> | null {
  if (!a || !b) return a ?? b
  const out = { n: a.n + b.n } as Events<K>
  for (const k of keys) (out as Record<K, number>)[k] = a[k] + b[k]
  return out
}

/** Every count in a line times `f`: a line counted at a fraction of its weight. */
export function scaleEvents<K extends string>(keys: readonly K[], e: Events<K>, f: number): Events<K> {
  const out = { n: e.n * f } as Events<K>
  for (const k of keys) (out as Record<K, number>)[k] = e[k] * f
  return out
}

/**
 * Each year between a line and the newest season counts it this much less: Marcel's 5/4/3, about
 * 0.8 a year. Borrowed, not measured: 18 players with both lines cannot measure a decay, and one
 * WPBL season cannot measure year to year at all. Without it a 2016 World Cup counted as much as
 * 2024's, and Mia Valcke's ten-year-old line was most of her projection. The same decay ages the
 * last WPBL season once the next one starts (`blendSeasons`).
 */
export const YEAR_DECAY = 0.8

/** A player's World Cup events as one line per role, each event discounted by its age. `season` may
 *  carry a fraction: the share of the next season played (`seasonProgress`). */
export function worldCupEvents(
  events: readonly InternationalEvent[], season: number,
): { bat: Events<BatKey> | null; pit: Events<PitKey> | null } {
  let bat: Events<BatKey> | null = null
  let pit: Events<PitKey> | null = null
  for (const e of events) {
    const f = YEAR_DECAY ** Math.max(0, season - e.year)
    if (e.batting) bat = addEvents(BAT_KEYS, bat, scaleEvents(BAT_KEYS, batEvents({ ...e.batting, sf: e.batting.sf ?? 0, sh: e.batting.sh ?? 0 }), f))
    if (e.pitching) pit = addEvents(PIT_KEYS, pit, scaleEvents(PIT_KEYS, pitEvents(e.pitching), f))
  }
  return { bat: bat && bat.n > 0 ? bat : null, pit: pit && pit.n > 0 ? pit : null }
}

// ─── In-season ────────────────────────────────────────────────────────────────
//
// ONCE THE SEASON STARTS, ITS LINE JOINS THE LAST ONE, WHICH AGES AS THE GAMES ARE PLAYED. The new
// season's line counts in full: it is the player as they are now. The last season's counts
// YEAR_DECAY ** progress, where progress is the share of the new season's games played, so the
// projection on the first day is the preseason one and by the last day the old line counts as a
// year old. Aging it all at once on opening day would drop every regular's evidence by a fifth for
// the sake of a handful of trips. The regression points, the World Cup translation and the
// replacement center stay measured on the last full season: a few weeks of a new one is too thin to
// measure a talent spread from, and it is the same league.

/** The share of a season's regular-season games played: `played` of `scheduled`, 0 before any. */
export function seasonProgress(played: number, scheduled: number): number {
  return scheduled > 0 ? Math.min(1, Math.max(0, played / scheduled)) : 0
}

/** The season being played added to the last one at its age: `YEAR_DECAY ** yearsBack`. */
export function blendSeasons<K extends string>(
  keys: readonly K[], now: Events<K> | null, before: Events<K> | null, yearsBack: number,
): Events<K> | null {
  return addEvents(keys, now, before ? scaleEvents(keys, before, YEAR_DECAY ** Math.max(0, yearsBack)) : null)
}

// ─── Regression ───────────────────────────────────────────────────────────────

/** Below this, a player's rate is mostly noise and only blurs the talent spread being measured. */
export const MEASURE_MIN_N = 10
/** The point is never under this, so a season with a freak spread still regresses everyone. */
export const MIN_POINT = 20
/** Nor over this: a rate whose talent spread measures as nothing still lets a full season speak. */
export const MAX_POINT = 1200

export interface RateModel<K extends string> {
  /** League rate per PA (or per BF). */
  lg: Record<K, number>
  /** PA (or BF) at which a player's own rate counts for half. */
  point: Record<K, number>
  /** Players the points were measured from. */
  players: number
}

/** Each rate's league average and regression point, measured from this season's players. */
export function regressionPoints<K extends string>(keys: readonly K[], players: Events<K>[]): RateModel<K> {
  const used = players.filter(p => p.n >= MEASURE_MIN_N)
  const total = used.reduce((s, p) => s + p.n, 0)
  const lg = {} as Record<K, number>
  const point = {} as Record<K, number>
  for (const k of keys) {
    const p = total > 0 ? used.reduce((s, x) => s + x[k], 0) / total : 0
    lg[k] = p
    // PA-weighted spread of the players' rates, and what binomial chance alone would give.
    const observed = total > 0 ? used.reduce((s, x) => s + x.n * (x[k] / x.n - p) ** 2, 0) / total : 0
    const chance = total > 0 ? (used.length / total) * p * (1 - p) : 0
    const talent = observed - chance
    const raw = talent > 0 ? (p * (1 - p)) / talent : MAX_POINT
    point[k] = Math.min(MAX_POINT, Math.max(MIN_POINT, raw))
  }
  return { lg, point, players: used.length }
}

// ─── Replacement ──────────────────────────────────────────────────────────────

/**
 * A player with no WPBL or World Cup line is regressed toward the players the league drafted after this round in
 * the season projected from, not toward the league average. The league average is the 2026 regulars,
 * and a team re-signs about ten of them; the players a 2027 draft adds come from the pool behind
 * those. 2026's first two rounds were 39 picks, about the 40 a team may keep, and the picks after them
 * hit for a wRC+ near 70 and pitched to a FIP near 7, against 100 and the league's. Centered on the
 * league, every unproven pick read as an average regular and a team's depth was priced as starters.
 * Measured from the draft rather than from who was let go: a team's choice of whom to keep saw the
 * season, so the released players carry its bad luck and would center too low.
 * Not for a World Cup player: the 29 hitters and 17 pitchers of 2026 with a World Cup line, projected
 * from it alone, played to the league's center (bias near 0). This center put them about 5 times
 * on base in 100 trips too low and raised the error for both roles. A national team is the
 * league's core, not its depth.
 */
export const REPLACEMENT_AFTER_ROUND = 2
/** Below this many pooled trips the center is the league's: too few to say where the pool sits. */
export const REPLACEMENT_MIN_N = 200

/** The pooled rate of each outcome over `lines`, or null when they hold too few trips. */
export function replacementRates<K extends string>(keys: readonly K[], lines: readonly Events<K>[]): Record<K, number> | null {
  const n = lines.reduce((s, e) => s + e.n, 0)
  if (n < REPLACEMENT_MIN_N) return null
  const out = {} as Record<K, number>
  for (const k of keys) out[k] = lines.reduce((s, e) => s + e[k], 0) / n
  return out
}

// ─── World Cup translation ────────────────────────────────────────────────────

/** A player counts toward the translation with at least this much of each. */
export const TRANSLATE_MIN_WPBL = 30
export const TRANSLATE_MIN_WC = 15
/** A ratio outside this says the sample is broken, not that the settings differ that much. */
const FACTOR_RANGE: [number, number] = [0.25, 4]

/**
 * How far two leagues' rates plausibly sit apart, as a standard deviation of the log of their ratio:
 * 0.5 lets a rate run about 65% higher or 40% lower before the evidence has to argue for more. A
 * measured ratio is pulled toward 1 by its own noise against this (`shrinkFactor`), so a ratio
 * read off a handful of events stays near 1 and one read off hundreds stands as measured.
 *
 * WHY: the 2026 home-run ratio read 2.25 off 18 players with few home runs between them, and
 * applied to Olivia Pichardo's 3 home runs in 29 World Cup PA it projected a .869 slugging hitter
 * from three swings. The ratio may well be real (the WPBL's parks and pitching are not the World
 * Cup's); a sample that small cannot say how big.
 */
export const TRANSLATE_SPREAD = 0.5

/** A measured ratio, pulled toward 1 on the log scale by its Poisson noise: each side's count of
 *  the event contributes 1 / count to the variance of the log ratio. */
export function shrinkFactor(raw: number, wpblCount: number, wcCount: number): number {
  if (!(raw > 0) || wpblCount <= 0 || wcCount <= 0) return 1
  const noise = 1 / wpblCount + 1 / wcCount
  const prior = TRANSLATE_SPREAD ** 2
  return Math.exp(Math.log(raw) * prior / (prior + noise))
}

export interface Translation<K extends string> {
  /** Multiply a World Cup rate by this to read it in WPBL terms. 1 where nothing could be measured.
   *  The measured ratio after `shrinkFactor`. */
  factor: Record<K, number>
  /** The ratio as measured, before the pull toward 1, and the events behind it on each side. */
  raw: Record<K, number>
  counts: Record<K, { wpbl: number; wc: number }>
  /** Correlation between the two settings' rates, null with too few players: the evidence for `wcWeight`. */
  r: Record<K, number | null>
  players: number
}

export interface TranslationPair<K extends string> { wpbl: Events<K>; wc: Events<K> }

function corr(xs: number[], ys: number[]): number | null {
  const n = xs.length
  if (n < 5) return null
  const mx = xs.reduce((a, b) => a + b, 0) / n
  const my = ys.reduce((a, b) => a + b, 0) / n
  let sxy = 0, sxx = 0, syy = 0
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2 }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null
}

/** The ratio between the settings, from the SAME players in both, so it is the setting that differs
 *  and not who was in it. */
export function worldCupTranslation<K extends string>(keys: readonly K[], pairs: TranslationPair<K>[]): Translation<K> {
  const used = pairs.filter(p => p.wpbl.n >= TRANSLATE_MIN_WPBL && p.wc.n >= TRANSLATE_MIN_WC)
  const factor = {} as Record<K, number>
  const raw = {} as Record<K, number>
  const counts = {} as Record<K, { wpbl: number; wc: number }>
  const r = {} as Record<K, number | null>
  const wN = used.reduce((s, p) => s + p.wpbl.n, 0)
  const cN = used.reduce((s, p) => s + p.wc.n, 0)
  for (const k of keys) {
    const wX = used.reduce((s, p) => s + p.wpbl[k], 0)
    const cX = used.reduce((s, p) => s + p.wc[k], 0)
    const w = wN > 0 ? wX / wN : 0
    const c = cN > 0 ? cX / cN : 0
    raw[k] = w > 0 && c > 0 ? Math.min(FACTOR_RANGE[1], Math.max(FACTOR_RANGE[0], w / c)) : 1
    factor[k] = shrinkFactor(raw[k], wX, cX)
    counts[k] = { wpbl: wX, wc: cX }
    r[k] = corr(used.map(p => p.wc[k] / p.wc.n), used.map(p => p.wpbl[k] / p.wpbl.n))
  }
  return { factor, raw, counts, r, players: used.length }
}

// ─── TrackMan ─────────────────────────────────────────────────────────────────

/** One stored tracked figure (`wpbl_tracked_seasons`): its value and its own sample. */
export interface TrackedFigure { value: number; n: number }

/** A figure's own sample under this says nothing about the player, so the line stands alone. */
export const TRACKED_MIN_N = 10
/** Fewer players than this with both a line and the figure, and there is no fit to trust. */
const TRACKED_MIN_PLAYERS = 8

/** A rate read from a tracked figure: a straight line fit across the season's players. */
export interface TrackedLine<K extends string = string> {
  key: K
  figure: string
  intercept: number
  slope: number
  players: number
}

/** For each rate, the TrackMan rate and how much of the player's own line it replaces. */
export type TrackedBlend<K extends string> = Partial<Record<K, { rate: number; weight: number }>>

/**
 * Each rate's line on one figure, by least squares across the players who have both, weighted by
 * trips since a rate over more trips is a firmer point. The figure's own noise pulls the slope
 * toward flat, which is what a prediction from a noisy figure should do.
 */
export function trackedFit<K extends string>(
  k: K, figure: string, players: [string, Events<K>][],
  figures: ReadonlyMap<string, ReadonlyMap<string, TrackedFigure>>, model: RateModel<K>,
): TrackedLine<K> | null {
  const pts: { x: number; y: number; w: number }[] = []
  for (const [id, e] of players) {
    const f = figures.get(id)?.get(figure)
    if (!f || f.n < TRACKED_MIN_N || e.n < MEASURE_MIN_N || !Number.isFinite(f.value)) continue
    pts.push({ x: f.value, y: e[k] / e.n, w: e.n })
  }
  if (pts.length < TRACKED_MIN_PLAYERS) return null
  const W = pts.reduce((s, p) => s + p.w, 0)
  const mx = pts.reduce((s, p) => s + p.w * p.x, 0) / W
  const my = pts.reduce((s, p) => s + p.w * p.y, 0) / W
  const sxx = pts.reduce((s, p) => s + p.w * (p.x - mx) ** 2, 0)
  const sxy = pts.reduce((s, p) => s + p.w * (p.x - mx) * (p.y - my), 0)
  if (!(sxx > 0)) return null
  const slope = sxy / sxx
  // Centered on the league's rate, so a player at the figure's average reads as the league.
  return { key: k, figure, slope, intercept: model.lg[k] - slope * mx, players: pts.length }
}

/** The rate a player's figure reads as, or null where the figure's sample is too thin to say. */
export function trackedRate(line: TrackedLine, figure: TrackedFigure | null): number | null {
  if (!figure || figure.n < TRACKED_MIN_N || !Number.isFinite(figure.value)) return null
  return Math.min(0.95, Math.max(0.001, line.intercept + line.slope * figure.value))
}

/** Which stored figure (`TRACKED_STATS` key) reads a rate, and how much of the line it replaces. */
export interface TrackedEvidence { figure: string; weight: number }

/**
 * The rates the radar earned a say in, from `npm run projection-check` on 2026 (Dec 20, 2026): 60
 * random splits of the regular season, each half projecting the other, scored against the best the
 * box-score line could do alone at any regression. Two cleared it by a wide margin:
 *   - a hitter's K% from Whiff%, 0.75 of the line: 1.0 off an error of 78 (per 1000 trips), t 4.6.
 *     Z-Contact% did as well; Whiff% counts every swing, so it has the larger sample.
 *   - a pitcher's BB% from Chase%, 0.75: 1.7 off 66.7, t 6.1. A season's walks are few and noisy, and how
 *     often batters chase is counted on every pitch out of the zone, so it settles sooner.
 * Left out, each within noise of the line alone: a hitter's walks from Chase%, singles from xBA,
 * home runs from Barrel% or xSLG (the box score's home runs already predict best); a pitcher's K%
 * from the stuff grade (0.4 better, t 2.1) and hits from xBA against. Extra-base hits from
 * Hard-hit% measured 0.3 better (t 4.1), too small to be worth a second figure. Rerun the check
 * with 2027's radar, which can test a season against the next rather than halves of one.
 */
export const TRACKED_EVIDENCE: {
  bat: Partial<Record<BatKey, TrackedEvidence>>
  pit: Partial<Record<PitKey, TrackedEvidence>>
} = {
  bat: { k: { figure: 'whiff', weight: 0.75 } },
  pit: { bb: { figure: 'chase', weight: 0.75 } },
}

/** Each rate's line for the evidence in force, fit on the season's own players. */
export function trackedLines<K extends string>(
  evidence: Partial<Record<K, TrackedEvidence>>, players: [string, Events<K>][],
  figures: ReadonlyMap<string, ReadonlyMap<string, TrackedFigure>>, model: RateModel<K>,
): TrackedLine<K>[] {
  return (Object.keys(evidence) as K[]).flatMap(k => {
    const line = trackedFit(k, evidence[k]!.figure, players, figures, model)
    return line ? [line] : []
  })
}

/** A line with the radar's reading of it blended in: each rate's count moved `weight` of the way to
 *  the rate the figure reads, over the same trips. Blended, not added: the radar watched those
 *  trips, so counting both would claim twice the evidence and narrow every range. */
export function applyTracked<K extends string>(keys: readonly K[], e: Events<K>, blend: TrackedBlend<K> | null): Events<K> {
  if (!blend) return e
  const out = { n: e.n } as Events<K>
  for (const k of keys) {
    const t = blend[k]
    ;(out as Record<K, number>)[k] = t ? e[k] * (1 - t.weight) + e.n * t.rate * t.weight : e[k]
  }
  return out
}

/** One player's blend: each fitted rate their figures can read, at its weight. Null with none. */
export function trackedBlend<K extends string>(
  lines: readonly TrackedLine<K>[], evidence: Partial<Record<K, TrackedEvidence>>,
  figures: ReadonlyMap<string, TrackedFigure> | undefined,
): TrackedBlend<K> | null {
  const out: TrackedBlend<K> = {}
  let any = false
  for (const line of lines) {
    const rate = trackedRate(line, figures?.get(line.figure) ?? null)
    const w = evidence[line.key]?.weight ?? 0
    if (rate == null || w <= 0) continue
    out[line.key] = { rate, weight: w }
    any = true
  }
  return any ? out : null
}

// ─── Posterior ────────────────────────────────────────────────────────────────

export interface Posterior<K extends string> {
  /** Beta parameters per rate: the regressed rate is a / (a + b). */
  a: Record<K, number>
  b: Record<K, number>
  /** The player's own PA (or BF), the World Cup's before its discount, and after it. */
  own: number
  wc: number
  wcEff: number
}

/** The regressed rates, from the player's own line (with the radar's reading of it blended in where
 *  `tracked` gives one), the World Cup at `wcWeight`, and the center: the league, or `center` where
 *  the caller gives one (`replacementRates`, for a player with no WPBL or World Cup line). */
export function posterior<K extends string>(
  keys: readonly K[], model: RateModel<K>, own: Events<K> | null,
  wc: { events: Events<K>; translation: Translation<K>; weight: number } | null,
  tracked: TrackedBlend<K> | null = null,
  center: Record<K, number> | null = null,
): Posterior<K> {
  const c = center ?? model.lg
  const a = {} as Record<K, number>
  const b = {} as Record<K, number>
  const ownN = own?.n ?? 0
  const wcN = wc && wc.weight > 0 ? wc.events.n * wc.weight : 0
  const line = own ? applyTracked(keys, own, tracked) : null
  for (const k of keys) {
    const ownX = line?.[k] ?? 0
    const wcX = wc && wcN > 0 ? Math.min(wc.events[k] * wc.translation.factor[k], wc.events.n) * wc.weight : 0
    const prior = model.point[k]
    a[k] = ownX + wcX + prior * c[k]
    b[k] = ownN + wcN + prior - a[k]
  }
  return { a, b, own: ownN, wc: wc?.events.n ?? 0, wcEff: wcN }
}

export const mean = <K extends string>(p: Posterior<K>, k: K): number => p.a[k] / (p.a[k] + p.b[k])

// ─── Simulation ───────────────────────────────────────────────────────────────

/** Seeded, so the page draws the same ranges on every load and a test can pin them. */
export function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function normal(r: () => number): number {
  const u = 1 - r()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r())
}

// Marsaglia and Tsang. Shape under 1 is boosted, which the league prior keeps rare.
function gamma(shape: number, r: () => number): number {
  if (shape < 1) return gamma(shape + 1, r) * Math.pow(r(), 1 / shape)
  const d = shape - 1 / 3
  const c = 1 / Math.sqrt(9 * d)
  for (;;) {
    let x: number, v: number
    do { x = normal(r); v = 1 + c * x } while (v <= 0)
    v = v * v * v
    const u = r()
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v
  }
}

function beta(a: number, b: number, r: () => number): number {
  const x = gamma(Math.max(a, 1e-3), r)
  const y = gamma(Math.max(b, 1e-3), r)
  return x / (x + y)
}

/** One draw of a player's talent: a rate from each rate's posterior. */
function drawRates<K extends string>(keys: readonly K[], p: Posterior<K>, r: () => number): number[] {
  const rates = keys.map(k => beta(p.a[k], p.b[k], r))
  // Independent draws can sum past every trip; scale back rather than let "an out" go negative.
  const sum = rates.reduce((s, x) => s + x, 0)
  if (sum > 0.95) for (let i = 0; i < rates.length; i++) rates[i] *= 0.95 / sum
  return rates
}

/** One draw of a player's talent, by rate. */
export function drawTalent<K extends string>(keys: readonly K[], p: Posterior<K>, r: () => number): Record<K, number> {
  const rates = drawRates(keys, p, r)
  return Object.fromEntries(keys.map((k, i) => [k, rates[i]])) as Record<K, number>
}

/** Each rate's posterior mean. */
export function meanRates<K extends string>(keys: readonly K[], p: Posterior<K>): Record<K, number> {
  return Object.fromEntries(keys.map(k => [k, mean(p, k)])) as Record<K, number>
}

/** One season's outcomes: a talent from each rate's posterior, then `n` trips at it. */
function drawSeason<K extends string>(keys: readonly K[], p: Posterior<K>, n: number, r: () => number): Events<K> {
  const rates = drawRates(keys, p, r)
  const out = { n } as Events<K>
  for (const k of keys) (out as Record<K, number>)[k] = 0
  for (let t = 0; t < n; t++) {
    let u = r()
    for (let i = 0; i < keys.length; i++) {
      if (u < rates[i]) { (out as Record<K, number>)[keys[i]]++; break }
      u -= rates[i]
    }
  }
  return out
}

export interface Range { p10: number; p50: number; p90: number }

function range(xs: number[]): Range | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const at = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))]
  return { p10: at(0.1), p50: at(0.5), p90: at(0.9) }
}

// ─── Hitters ──────────────────────────────────────────────────────────────────

/** The league's shape the model does not project, held at the league's own: how a ball in play
 *  that went for extra bases splits into doubles and triples, and how many trips are sacrifices. */
export interface BatShape { tripleShare: number; hbpShare: number; sfPerPa: number; shPerPa: number }

export function batShape(league: WpblBattingCounts): BatShape {
  const pa = league.ab + league.bb + league.hbp + league.sf + league.sh
  const xbh = league.doubles + league.triples
  const onFree = league.bb + league.hbp
  return {
    tripleShare: xbh > 0 ? league.triples / xbh : 0,
    hbpShare: onFree > 0 ? league.hbp / onFree : 0,
    sfPerPa: pa > 0 ? league.sf / pa : 0,
    shPerPa: pa > 0 ? league.sh / pa : 0,
  }
}

/** Events back into a counting line, so `battingFromCounts` computes the slash line exactly as the
 *  site does. Fractional counts are fine: every rate is a ratio of sums. */
export function batCounts(e: Events<BatKey>, shape: BatShape): WpblBattingCounts {
  const sf = e.n * shape.sfPerPa
  const sh = e.n * shape.shPerPa
  const hbp = e.bb * shape.hbpShare
  const triples = e.xbh * shape.tripleShare
  return {
    g: 0, ab: e.n - e.bb - sf - sh, r: 0, h: e.s1 + e.xbh + e.hr, doubles: e.xbh - triples, triples, hr: e.hr,
    rbi: 0, bb: e.bb - hbp, so: e.k, sb: 0, hbp, cs: 0, sf, sh, gdp: 0, ibb: 0,
  }
}

export interface BatLeague {
  counts: WpblBattingCounts
  /** The league's runs, which wRC+ is centered on. */
  weights: WobaWeights | null
}

export interface BatProjection {
  avg: number | null; obp: number | null; slg: number | null; ops: number | null
  kPct: number; bbPct: number
  woba: number | null; wrcPlus: number | null
  /** A season's OPS and wRC+, 10th to 90th percentile. */
  opsRange: Range | null
  wrcRange: Range | null
  /** How much of the projection is the player's own line: own / (own + league), by OBP's point. */
  ownShare: number
}

export interface ProjectOptions {
  /** Trips in the simulated season. */
  n: number
  draws?: number
  seed?: number
}

export function projectHitter(
  post: Posterior<BatKey>, model: RateModel<BatKey>, league: BatLeague, opts: ProjectOptions,
): BatProjection {
  const shape = batShape(league.counts)
  const lgTotals = battingFromCounts(league.counts)
  const ctx = wobaContext(lgTotals, league.weights)
  const expected = { n: 1000 } as Events<BatKey>
  for (const k of BAT_KEYS) expected[k] = 1000 * mean(post, k)
  const t = battingFromCounts(batCounts(expected, shape))

  const r = rng(opts.seed ?? 1)
  const ops: number[] = []
  const wrc: number[] = []
  for (let i = 0; i < (opts.draws ?? 1000); i++) {
    const s = battingFromCounts(batCounts(drawSeason(BAT_KEYS, post, opts.n, r), shape))
    if (s.ops != null) ops.push(s.ops)
    const w = wrcPlus(s, league.weights, ctx)
    if (w != null) wrc.push(w)
  }
  // The OBP-ish rates' points average near one another, so on-base's own point stands for the line.
  const pt = (model.point.bb + model.point.s1 + model.point.k) / 3
  const evidence = post.own + post.wcEff
  return {
    avg: t.avg, obp: t.obp, slg: t.slg, ops: t.ops,
    kPct: mean(post, 'k'), bbPct: mean(post, 'bb'),
    woba: woba(t, league.weights, ctx), wrcPlus: wrcPlus(t, league.weights, ctx),
    opsRange: range(ops), wrcRange: range(wrc),
    ownShare: evidence / (evidence + pt),
  }
}

// ─── Pitchers ─────────────────────────────────────────────────────────────────

export interface PitLeague {
  counts: WpblPitchingCounts
  weights: FipWeights | null
}

/** Events back into a pitching line. Outs come from the league's outs per non-hit, non-free trip,
 *  so double plays and errors stay at the league's rate rather than vanishing. HBP is split off
 *  `bb` at the league's share, as FIP counts both. */
export function pitCounts(e: Events<PitKey>, league: WpblPitchingCounts): WpblPitchingCounts {
  const lgOther = league.bf - league.h - league.bb - league.hbp
  const outsPer = lgOther > 0 ? league.outs / lgOther : 1
  const free = league.bb + league.hbp
  const hbpShare = free > 0 ? league.hbp / free : 0
  const hbp = e.bb * hbpShare
  const h = e.h + e.hr
  const outs = (e.n - h - e.bb) * outsPer
  return {
    g: 0, outs, h, r: 0, er: 0, bb: e.bb - hbp, so: e.k, hr: e.hr, w: 0, l: 0, s: 0, bf: e.n,
    pitches: 0, strikes: 0, gs: 0, hbp, wp: 0, bk: 0, sh: 0,
  }
}

export interface PitProjection {
  kPct: number; bbPct: number; hrPct: number
  /** Opponents' on-base, from the projected hits and free passes. */
  oppObp: number
  fip: number | null
  /** A season's FIP, 10th to 90th percentile. On the canonical basis, like the stored ERA. */
  fipRange: Range | null
  ownShare: number
}

export function projectPitcher(
  post: Posterior<PitKey>, model: RateModel<PitKey>, league: PitLeague, opts: ProjectOptions,
): PitProjection {
  const lgTotals = pitchingFromCounts(league.counts)
  const constant = fipConstant(lgTotals, league.weights)
  const expected = { n: 1000 } as Events<PitKey>
  for (const k of PIT_KEYS) expected[k] = 1000 * mean(post, k)
  const t = pitchingFromCounts(pitCounts(expected, league.counts))

  const r = rng(opts.seed ?? 1)
  const fips: number[] = []
  for (let i = 0; i < (opts.draws ?? 1000); i++) {
    const s = pitchingFromCounts(pitCounts(drawSeason(PIT_KEYS, post, opts.n, r), league.counts))
    const f = fip(s, league.weights, constant)
    if (f != null) fips.push(f)
  }
  const pt = (model.point.k + model.point.bb + model.point.hr) / 3
  const evidence = post.own + post.wcEff
  return {
    kPct: mean(post, 'k'), bbPct: mean(post, 'bb'), hrPct: mean(post, 'hr'),
    oppObp: mean(post, 'bb') + mean(post, 'h') + mean(post, 'hr'),
    fip: fip(t, league.weights, constant),
    fipRange: range(fips),
    ownShare: evidence / (evidence + pt),
  }
}

// ─── Team strength ────────────────────────────────────────────────────────────
//
// A TEAM IS ITS PLAYERS WEIGHTED BY HOW MUCH THEY PLAY, AND AN EMPTY SPOT PLAYS AT REPLACEMENT.
// Summing every projection flat would count a twentieth man like the cleanup hitter, and leaving
// out the spots nobody has signed yet would make a half-built team look like its best half. So each
// team's players go best first onto the ranks of a playing-time curve measured from the season
// projected from (rank 1 is each team's most-used player, rank 2 the next), and a rank no player
// fills is played at the replacement center. Best first is an assumption: a manager plays the better
// player, mostly, and a projection is the best guess at which one that is.

/** Each depth-chart rank's mean share of its team's trips, from each team's players' trips. */
export function playingTimeCurve(teams: readonly (readonly number[])[]): number[] {
  const used = teams.filter(t => t.reduce((s, x) => s + x, 0) > 0)
  const out: number[] = Array.from({ length: Math.max(0, ...used.map(t => t.length)) }, () => 0)
  for (const t of used) {
    const total = t.reduce((s, x) => s + x, 0)
    const ranked = [...t].sort((a, b) => b - a)
    for (let i = 0; i < ranked.length; i++) out[i] += ranked[i] / total / used.length
  }
  return out
}

export interface DepthSlot { id: string | null; value: number; share: number }
export interface DepthChart {
  slots: DepthSlot[]
  /** Runs above average per team trip: each slot's value times its share. */
  value: number
  /** Ranks played at replacement. */
  open: number
}

/** A team's players, best first, on the curve's ranks; ranks left over go to replacement. `value` is
 *  runs above average per trip. Players past the curve's end play no share. */
export function depthChart(
  players: readonly { id: string; value: number }[], curve: readonly number[], replacement: number,
): DepthChart {
  const open = Math.max(0, curve.length - players.length)
  const all = [...players, ...Array.from({ length: open }, () => ({ id: null, value: replacement }))]
    .sort((a, b) => b.value - a.value)
  const slots = all.map((p, i) => ({ id: p.id, value: p.value, share: curve[i] ?? 0 }))
  return { slots, value: slots.reduce((s, x) => s + x.share * x.value, 0), open }
}

/** Runs above average per trip for a set of rates, with the league's context worked out once, since
 *  the rating draws value every slot of every team a thousand times. Null without the league's weights.
 *  `hit`: a hitter's, the wRAA rate. `pit`: a pitcher's runs saved per batter faced, the wOBA it
 *  allows read as a hitter's line with its non-HR hits split into singles and extra bases at the
 *  league's share. Hitting's scale, so a run saved and a run scored weigh the same on a team. */
export function runValuer(league: BatLeague): {
  hit: (rates: Record<BatKey, number>) => number
  pit: (rates: Record<PitKey, number>) => number
} | null {
  const lg = league.counts
  const ctx = wobaContext(battingFromCounts(lg), league.weights)
  if (!ctx || !league.weights) return null
  const shape = batShape(lg)
  const xbh = lg.doubles + lg.triples
  const singles = lg.h - xbh - lg.hr
  const s1Share = singles + xbh > 0 ? singles / (singles + xbh) : 0.8
  const wobaOf = (e: Events<BatKey>) => woba(battingFromCounts(batCounts(e, shape)), league.weights, ctx) ?? ctx.lgWoba
  return {
    hit: rates => {
      const e = { n: 1000 } as Events<BatKey>
      for (const k of BAT_KEYS) e[k] = 1000 * rates[k]
      return (wobaOf(e) - ctx.lgWoba) / ctx.scale
    },
    pit: rates => {
      const h = 1000 * rates.h
      const e: Events<BatKey> = {
        n: 1000, k: 1000 * rates.k, bb: 1000 * rates.bb, hr: 1000 * rates.hr, s1: h * s1Share, xbh: h * (1 - s1Share),
      }
      return (ctx.lgWoba - wobaOf(e)) / ctx.scale
    },
  }
}

/** A hitter's projected runs above average per plate appearance, the wRAA rate. */
export function hitterRuns(post: Posterior<BatKey>, league: BatLeague): number | null {
  return runValuer(league)?.hit(meanRates(BAT_KEYS, post)) ?? null
}

/** A pitcher's projected runs saved per batter faced (`runValuer`'s `pit`). */
export function pitcherRuns(post: Posterior<PitKey>, league: BatLeague): number | null {
  return runValuer(league)?.pit(meanRates(PIT_KEYS, post)) ?? null
}

/** A team's depth chart for the rating draws: each slot's share of trips and the talent behind it. */
export interface TeamSlots {
  hit: readonly { share: number; post: Posterior<BatKey> }[]
  pit: readonly { share: number; post: Posterior<PitKey> }[]
}

/**
 * Team ratings as drawn from what the projections do not know: each draw picks every slot's talent
 * from its posterior, so a team of thin samples and open spots spreads wide and one of proven
 * regulars stays near its projection. `toRating` turns a draw's runs per trip (scored above
 * average, saved) into a win expectation, as the Team strength card does with the mean.
 *
 * WHY: played on the mean ratings alone, the odds carried only a 15-game season's luck, as if each
 * team's strength were known, and read surer than the model is. Every open spot is its own unknown
 * player. What this leaves out: who actually plays (injuries, a manager's choices) and any error the
 * model makes for every player alike, so the odds are still a little sure.
 */
export function ratingDraws(
  teams: readonly TeamSlots[], valuer: NonNullable<ReturnType<typeof runValuer>>,
  toRating: (team: number, hit: number, pit: number) => number, draws = 1000, seed = 1,
): number[][] {
  const r = rng(seed)
  return Array.from({ length: draws }, () => teams.map((t, i) => {
    const hit = t.hit.reduce((s, x) => s + x.share * valuer.hit(drawTalent(BAT_KEYS, x.post, r)), 0)
    const pit = t.pit.reduce((s, x) => s + x.share * valuer.pit(drawTalent(PIT_KEYS, x.post, r)), 0)
    return toRating(i, hit, pit)
  }))
}

// ─── Standings and odds ───────────────────────────────────────────────────────
//
// A SEASON PLAYED OUT MANY TIMES ON THE TEAM RATINGS. Each game goes to a side by log5 on the two
// ratings (seriesOdds.ts, which prices the real postseason the same way), so the range of wins and
// the odds carry the luck of a 15-game season, which is most of the spread in a league this small.
// They do not carry doubt about the ratings themselves, so they read a little surer than they are.
// Ties for a seed go by a coin, where the league breaks them by head to head and run difference: a
// tie is common in 15 games, and a coin is the honest stand-in before any game has been played.

export interface SeasonFormat {
  /** Regular-season games each pair of teams plays, while there is no schedule to play instead. */
  gamesPerPair: number
  /** Once the season has a schedule: each team's wins so far, and the games left by team index.
   *  Played games stay as they ended; only the rest are simulated. */
  schedule?: { wins: readonly number[]; remaining: readonly (readonly [number, number])[] }
  /** The semifinal pairings by seed, 1-based. */
  pairs: readonly (readonly [number, number])[]
  /** Wins to take a semifinal, and the final. */
  semiWins: number
  finalWins: number
}

export interface SeasonOdds {
  /** Mean regular-season wins, and their 10th to 90th percentile. */
  wins: number
  winsRange: Range
  /** Chance of the 1 seed, of reaching the final and of the title. */
  first: number
  final: number
  title: number
}

/** Every team's season, by team index. `ratings` is a list of draws, each a win expectation per team
 *  (Pythagenpat's); simulation `s` plays on draw `s` mod their count, so one draw is the ratings taken
 *  as known and many carry the doubt about them (`ratingDraws`). */
export function seasonOdds(ratings: readonly (readonly number[])[], format: SeasonFormat, sims = 10000, seed = 1): SeasonOdds[] {
  const n = ratings[0]?.length ?? 0
  const r = rng(seed)
  let R = ratings[0] ?? []
  const game = (a: number, b: number) => log5(R[a], R[b])
  const winsSeen: number[][] = R.map(() => [])
  const first = R.map(() => 0), final = R.map(() => 0), title = R.map(() => 0)
  const series = (a: number, b: number, need: number) => (r() < seriesWinProb(need, need, game(a, b)) ? a : b)
  for (let s = 0; s < sims; s++) {
    R = ratings[s % ratings.length]
    const wins = R.map((_, i) => format.schedule?.wins[i] ?? 0)
    if (format.schedule) {
      for (const [a, b] of format.schedule.remaining) wins[r() < game(a, b) ? a : b]++
    } else {
      for (let a = 0; a < n; a++) {
        for (let b = a + 1; b < n; b++) {
          const p = game(a, b)
          for (let g = 0; g < format.gamesPerPair; g++) wins[r() < p ? a : b]++
        }
      }
    }
    const tiebreak = R.map(() => r())
    const seeds = R.map((_, i) => i).sort((a, b) => wins[b] - wins[a] || tiebreak[b] - tiebreak[a])
    first[seeds[0]]++
    const finalists = format.pairs.map(([x, y]) => series(seeds[x - 1], seeds[y - 1], format.semiWins))
    for (const f of finalists) final[f]++
    if (finalists.length === 2) title[series(finalists[0], finalists[1], format.finalWins)]++
    for (let i = 0; i < n; i++) winsSeen[i].push(wins[i])
  }
  return winsSeen.map((_, i) => ({
    wins: winsSeen[i].reduce((t, x) => t + x, 0) / sims,
    winsRange: range(winsSeen[i])!,
    first: first[i] / sims, final: final[i] / sims, title: title[i] / sims,
  }))
}

// ─── Returning production ─────────────────────────────────────────────────────

export interface ClubShareInput {
  teamId: string
  playerId: string
  pa: number
  outs: number
  /** Null when the stored WAR is not current: the share then reads as a dash, never as zero. */
  war: number | null
}

export interface ClubReturning {
  teamId: string
  players: number
  back: number
  pa: { back: number; total: number }
  outs: { back: number; total: number }
  war: { back: number; total: number } | null
  /** Players another team had in 2026 that this one holds now (a trade, later a pick or a
   *  signing), with what they produced there. Kept apart from `back` so the shares stay a share of
   *  this team's own 2026. */
  added: { players: number; pa: number; outs: number; war: number | null }
}

/** What share of each team's 2026 the players it still holds account for, and what it took on from
 *  other teams. A player's lines are filed under their 2026 team; `held` maps each player on a 2027
 *  roster to the team holding them. A traded player is a loss to the first and an addition to the
 *  second, never "back" for either: without the addition a trade read as production leaving the
 *  league, which is how Boston looked after the Nov 21 trade for Alyssa Zettlemoyer. */
export function returningProduction(rows: ClubShareInput[], held: ReadonlyMap<string, string>): ClubReturning[] {
  const by = new Map<string, ClubReturning & { warOk: boolean; addedWarOk: boolean }>()
  const club = (teamId: string) => {
    let c = by.get(teamId)
    if (!c) by.set(teamId, c = {
      teamId, players: 0, back: 0, pa: { back: 0, total: 0 }, outs: { back: 0, total: 0 },
      war: { back: 0, total: 0 }, added: { players: 0, pa: 0, outs: 0, war: 0 }, warOk: true, addedWarOk: true,
    })
    return c
  }
  for (const r of rows) {
    const c = club(r.teamId)
    const now = held.get(r.playerId)
    const isBack = now === r.teamId
    c.players++
    if (isBack) c.back++
    c.pa.total += r.pa; c.outs.total += r.outs
    if (isBack) { c.pa.back += r.pa; c.outs.back += r.outs }
    if (r.war == null) c.warOk = false
    else if (c.war) { c.war.total += r.war; if (isBack) c.war.back += r.war }
    if (now && !isBack) {
      const to = club(now)
      to.added.players++; to.added.pa += r.pa; to.added.outs += r.outs
      if (r.war == null) to.addedWarOk = false
      else if (to.added.war != null) to.added.war += r.war
    }
  }
  return [...by.values()].map(({ warOk, addedWarOk, ...c }) => ({
    ...c, war: warOk ? c.war : null, added: { ...c.added, war: addedWarOk ? c.added.war : null },
  }))
}
