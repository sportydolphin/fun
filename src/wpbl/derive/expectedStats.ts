// Expected stats from the radar: what each ball in play was worth by how it was hit, and what a
// player's line would be if every one had gone for its worth. The gap between the two is the part
// of a line the batter did not control: where the fielders stood, the wind, the park.
//
// THE LEAGUE'S OWN BALLS, NOT MLB'S TABLES. Statcast's expected stats are fit to major-league
// contact, and this league hits the ball slower (its hardest quarter starts near 85 mph, where
// MLB's hard-hit line is 95) into smaller, different parks. A ball at 80 mph and 15 degrees is a
// different thing here, so each ball is priced by the balls this league actually hit near it.
//
// THE MODEL. A kernel estimate: a ball's chance of each result comes from every other tracked
// ball, weighted by how close it came off the bat in exit speed and launch angle (a Gaussian in
// each), fit as a local plane rather than a plain average so the hardest-hit fly balls, whose
// neighbors are all slower, are not dragged toward them (a plain average priced 2026's power zone
// at 46 home runs against 57). A wider view of the same chart is mixed in as a prior, so a lonely
// corner (a ball chopped straight down) leans on the balls around it rather than on two neighbors.
// A ball is never its own neighbor: priced with itself in, every ball would be pulled toward what
// it actually did and the gap this exists to measure would shrink. Every setting comes from
// `npm run expected-check` (scripts/check-wpbl-expected.ts) on 2026's 1,769 balls: leave-one-out log
// loss 0.692 against 0.971 for the league's flat rates, calibrated by region, and spray angle as a
// third axis made the fit worse at every width tried. Its expected wOBA agrees with itself across
// random halves of the season far better than wOBA does (0.60 against 0.45), and predicts the
// other half's wOBA better than wOBA itself (0.51 against 0.45): it measures the batter more and
// the bounces less.
//
// WHAT COUNTS. Every plate appearance in the slice. A ball in play that the radar read and the
// pitch linker tied to its play (`wpbl_pitch_links`, code P) is priced; everything else counts as
// it happened, in both lines: walks, strikeouts, hit batters, and the balls in play the radar
// missed (about one in eight). So the gap between a line and its expected line comes from the
// tracked balls alone. A sacrifice fly counts as it happened too, since it was an out made on
// purpose, and sacrifice bunts and intentional walks are out of both lines, as in wOBA itself.
//
// PURE: arrays in, numbers out.
import { classifyPa } from './matchups'
import { isSacBunt } from '../../league/sacrifice'
import { isPlateAppearance } from '../league'
import type { WobaWeights } from './linearWeights'

export type ContactResult = 'out' | 'single' | 'double' | 'triple' | 'hr'
export const CONTACT_RESULTS: readonly ContactResult[] = ['out', 'single', 'double', 'triple', 'hr']
export type ContactProbs = Record<ContactResult, number>

/** A play, as much of one as this reads. */
export interface XPlay {
  game_id: string
  sequence: number
  batter_id: string | null
  pitcher_id: string | null
  event_type: string | null
  narrative: string | null
  pitch_sequence: string | null
}

/** One radar reading of a ball in play, already tied to its play. */
export interface XBall {
  game_id: string
  play_sequence: number
  exit: number
  launch: number
}

/** A training ball: how it was hit, and what came of it. */
export interface TrainingBall { exit: number; launch: number; result: ContactResult }

export interface ContactModelOptions {
  /** The kernel's width in mph and in degrees. */
  bandwidth: { exit: number; launch: number }
  /** How many balls' worth of the fallback are mixed into every estimate. */
  prior: number
  /** The fallback: the same kernel this many times wider (itself leaning on the league's rates),
   *  or 0 for the league's rates alone. */
  broad: number
  /** Local-linear rather than a plain average: fits a plane through the neighbors and reads it at
   *  the ball, which corrects the pull toward the middle at the edge of the chart, where every
   *  neighbor of the hardest-hit fly ball is a slower one. 0 is off; above 0 it is the ridge that
   *  keeps the plane's tilt in check where neighbors are few. */
  linear: number
}

/** Picked by `npm run expected-check` on 2026's balls; see the header. Rerun it before changing one. */
export const CONTACT_MODEL: ContactModelOptions = { bandwidth: { exit: 4, launch: 3 }, prior: 2, broad: 3, linear: 0.2 }

const INTENTIONAL = /\bintentionally walk/i

/** What a ball in play came to, for the batter: an out (errors and fielder's choices included, as
 *  in batting average) or a hit. Null for a play that is not a batted ball this prices: walks,
 *  strikeouts, sacrifices of either kind, and anything that is not a plate appearance. */
export function contactResult(p: XPlay): ContactResult | null {
  if (!isPlateAppearance(p) || isSacBunt(p)) return null
  const et = p.event_type ?? ''
  if (et === 'single') return 'single'
  if (et === 'double') return 'double'
  if (et === 'triple') return 'triple'
  if (et === 'home_run') return 'hr'
  if (et === 'strikeout' || et === 'walk' || et === 'hit_by_pitch' || et === 'sacrifice') return null
  const pa = classifyPa(p)
  return pa && pa.ab === 1 && pa.so === 0 ? 'out' : null
}

const ZERO = (): ContactProbs => ({ out: 0, single: 0, double: 0, triple: 0, hr: 0 })

export interface ContactModel {
  /** The balls it was fit to, in the order given. */
  size: number
  /** The league's rate of each result over those balls. */
  league: ContactProbs
  /** A ball's chances. `skip` names a training ball to leave out (itself, when pricing one of them). */
  predict(exit: number, launch: number, skip?: number): ContactProbs
}

/**
 * Fit the kernel to a set of balls. Sorted by exit speed so each estimate walks only the window
 * inside four bandwidths, where the weight is still worth adding (e^-8 beyond it). About 2 ms to
 * fit and 25 ms to price 2026's 1,769 balls in Chrome, once: each ball's price is kept.
 */
export function fitContactModel(balls: readonly TrainingBall[], opts: ContactModelOptions = CONTACT_MODEL): ContactModel {
  const n = balls.length
  const league = ZERO()
  for (const b of balls) league[b.result]++
  if (n > 0) for (const r of CONTACT_RESULTS) league[r] /= n
  const R = CONTACT_RESULTS.length
  const slot: Record<ContactResult, number> = { out: 0, single: 1, double: 2, triple: 3, hr: 4 }
  const lg = Float64Array.from(CONTACT_RESULTS, r => league[r])
  // Typed arrays and numeric result slots in the loops below: a string-keyed object updated per
  // neighbor was most of the cost.
  const order = balls.map((_, i) => i).sort((a, b) => balls[a].exit - balls[b].exit)
  const exits = Float64Array.from(order, i => balls[i].exit)
  const launches = Float64Array.from(order, i => balls[i].launch)
  const results = Uint8Array.from(order, i => slot[balls[i].result])
  const { exit: hE, launch: hL } = opts.bandwidth
  const wide = Math.max(1, opts.broad)
  // Past four widths a weight is under e^-8 of the center's: not worth adding.
  const reach = 4 * hE, reachL = 4 * hL
  const lowerBound = (x: number) => {
    let lo = 0, hi = n
    while (lo < hi) { const m = (lo + hi) >> 1; if (exits[m] < x) lo = m + 1; else hi = m }
    return lo
  }
  // THE WIDE KERNEL ON A GRID. Summed ball by ball it reaches across most of the chart, and it was
  // most of the 130 ms a board once took; counted into cells one narrow width on a side and summed
  // over the cells within three wide widths it costs a fraction of that, and the cells, a third of
  // its width, are too fine to move an estimate. A ball's own count is taken back out when it is
  // priced as itself.
  const cellE = (e: number) => Math.floor(e / hE), cellL = (l: number) => Math.floor(l / hL)
  const span = Math.ceil(3 * wide)
  // Dense, five counts a cell, padded by the kernel's span so a query never reads past it.
  let e0 = 0, l0 = 0, dimE = 0, dimL = 0
  let grid = new Float64Array(0)
  if (opts.broad > 0 && n > 0) {
    const ces = balls.map(b => cellE(b.exit)), cls = balls.map(b => cellL(b.launch))
    e0 = Math.min(...ces) - span; l0 = Math.min(...cls) - span
    dimE = Math.max(...ces) + span - e0 + 1; dimL = Math.max(...cls) + span - l0 + 1
    grid = new Float64Array(dimE * dimL * R)
    balls.forEach((b, i) => { grid[((ces[i] - e0) * dimL + (cls[i] - l0)) * R + slot[b.result]]++ })
  }
  // The wide weight is a product of one factor an axis, so a query needs one exponential per row
  // and per column of cells rather than one per cell.
  const we = new Float64Array(2 * span + 1), wl = new Float64Array(2 * span + 1)
  const axisWeights = (into: Float64Array, x: number, h: number, c0: number) => {
    for (let j = 0; j <= 2 * span; j++) {
      const d = ((c0 - span + j + 0.5) * h - x) / (h * wide)
      into[j] = Math.exp(-0.5 * d * d)
    }
  }
  const near = new Float64Array(R), far = new Float64Array(R), ne = new Float64Array(R), nl = new Float64Array(R)
  const local = new Float64Array(R), fallback = new Float64Array(R)
  // Each training ball's own estimate, without itself, kept once worked out: a board prices the
  // same balls again on every change of slice.
  const own = new Map<number, ContactProbs>()
  const model: ContactModel = {
    size: n,
    league,
    predict(exit, launch, skip) {
      if (skip != null) { const hit = own.get(skip); if (hit) return hit }
      near.fill(0); far.fill(0); ne.fill(0); nl.fill(0)
      // For the local-linear fit: the plane's moments, and each result's (ne, nl).
      let nearW = 0, farW = 0, se = 0, sl = 0, see = 0, sel = 0, sll = 0
      const linear = opts.linear > 0
      for (let k = lowerBound(exit - reach); k < n && exits[k] <= exit + reach; k++) {
        const dLaunch = launches[k] - launch
        if (dLaunch > reachL || dLaunch < -reachL) continue
        if (order[k] === skip) continue
        const de = (exits[k] - exit) / hE, dl = dLaunch / hL
        const w = Math.exp(-0.5 * (de * de + dl * dl))
        const r = results[k]
        near[r] += w
        nearW += w
        if (linear) {
          se += w * de; sl += w * dl; see += w * de * de; sel += w * de * dl; sll += w * dl * dl
          ne[r] += w * de; nl[r] += w * dl
        }
      }
      if (opts.broad > 0 && dimE > 0) {
        const ce0 = cellE(exit), cl0 = cellL(launch)
        axisWeights(we, exit, hE, ce0); axisWeights(wl, launch, hL, cl0)
        for (let j = 0; j <= 2 * span; j++) {
          const ge = ce0 - span + j - e0
          if (ge < 0 || ge >= dimE) continue
          for (let m = 0; m <= 2 * span; m++) {
            const gl = cl0 - span + m - l0
            if (gl < 0 || gl >= dimL) continue
            const base = (ge * dimL + gl) * R
            const v = we[j] * wl[m]
            for (let q = 0; q < R; q++) {
              const c = grid[base + q]
              if (c) { far[q] += v * c; farW += v * c }
            }
          }
        }
        if (skip != null) {
          // Its own count, at its own cell's weight from where it is priced.
          const b = balls[skip]
          const de = ((cellE(b.exit) + 0.5) * hE - exit) / (hE * wide), dl = ((cellL(b.launch) + 0.5) * hL - launch) / (hL * wide)
          const v = Math.exp(-0.5 * (de * de + dl * dl))
          far[slot[b.result]] -= v; farW -= v
        }
      }
      // The fallback: the wide kernel, leaning on the league with the same weight, or the league.
      for (let q = 0; q < R; q++) fallback[q] = opts.broad > 0 ? (far[q] + opts.prior * lg[q]) / (farW + opts.prior) : lg[q]
      // The neighbors' estimate: their average, or the local plane's height at the ball, which is
      // the average less the tilt times the neighbors' off-center lean. Clipped to [0, 1] and summed
      // back to 1.
      local.fill(0)
      if (nearW > 0) {
        if (linear) {
          const ridge = opts.linear * nearW
          // Centered moments of the two axes, shared by every result.
          const ae = see - (se * se) / nearW + ridge, al = sll - (sl * sl) / nearW + ridge, ael = sel - (se * sl) / nearW
          const d = ae * al - ael * ael
          let sum = 0
          for (let q = 0; q < R; q++) {
            const mean = near[q] / nearW
            // The result's tilt against each axis, around its weighted mean.
            const ce = ne[q] - mean * se, cl = nl[q] - mean * sl
            const be = d > 0 ? (al * ce - ael * cl) / d : 0, bl = d > 0 ? (ae * cl - ael * ce) / d : 0
            local[q] = Math.min(1, Math.max(0, mean - (be * se + bl * sl) / nearW))
            sum += local[q]
          }
          for (let q = 0; q < R; q++) local[q] = sum > 0 ? local[q] / sum : near[q] / nearW
        } else {
          for (let q = 0; q < R; q++) local[q] = near[q] / nearW
        }
      }
      const den = nearW + opts.prior
      const out = ZERO()
      CONTACT_RESULTS.forEach((r, q) => { out[r] = den > 0 ? (nearW * local[q] + opts.prior * fallback[q]) / den : fallback[q] })
      if (skip != null) own.set(skip, out)
      return out
    },
  }
  return model
}

/** The plays' balls in play that the radar read, each with its play's result. Keyed by play. */
export function joinBalls(plays: readonly XPlay[], balls: readonly XBall[]): Map<string, { ball: XBall; play: XPlay; result: ContactResult }> {
  const byPlay = new Map<string, XPlay>()
  for (const p of plays) byPlay.set(`${p.game_id}:${p.sequence}`, p)
  const out = new Map<string, { ball: XBall; play: XPlay; result: ContactResult }>()
  for (const b of balls) {
    const key = `${b.game_id}:${b.play_sequence}`
    const play = byPlay.get(key)
    const result = play ? contactResult(play) : null
    // One reading a play; a second (the linker never makes one) would count a ball twice.
    if (play && result && !out.has(key)) out.set(key, { ball: b, play, result })
  }
  return out
}

/** A player's line and its expected twin, as sums, so any slice can be added up. */
export interface XLine {
  pa: number
  ab: number
  /** Tracked balls in play, the ones priced. */
  bip: number
  h: number; xh: number
  tb: number; xtb: number
  /** Home runs, expected on a tracked ball: xERA's Base Runs scores a home run apart. */
  xhr: number
  /** wOBA's numerator before the OBP stretch, and its denominator. */
  wNum: number; xwNum: number; wDen: number
  /** Walks and hit batters: on base without a hit, so `xh + reach` over `wDen` is an expected OBP. */
  reach: number
}

export const EMPTY_XLINE: XLine = { pa: 0, ab: 0, bip: 0, h: 0, xh: 0, tb: 0, xtb: 0, xhr: 0, wNum: 0, xwNum: 0, wDen: 0, reach: 0 }

const BASES: Record<ContactResult, number> = { out: 0, single: 1, double: 2, triple: 3, hr: 4 }
const weightOf = (w: WobaWeights, r: ContactResult): number => (r === 'out' ? 0 : w[r])

/** One priced ball, for the single-ball lists (the unluckiest outs, the luckiest hits). */
export interface PricedBall {
  game_id: string
  sequence: number
  batter_id: string | null
  pitcher_id: string | null
  exit: number
  launch: number
  result: ContactResult
  /** The chance it was a hit. */
  xba: number
  /** Its expected wOBA value, on the stretched scale. */
  xwoba: number
  /** Its expected total bases. */
  xslg: number
}

// A BARREL is a ball whose own price is at least a .500 average and a 1.500 slugging, Savant's rule
// under its speed table (docs/SAVANT_PLAN.md). MLB's table starts at 98 mph, which almost no WPBL ball
// reaches, so the rule is read off this league's contact model instead: 75 of 2026's 1,306
// regular-season balls (5.7%), averaging 91.7 mph at 28 degrees, 65 of them hits (Dec 13, 2026).
export const BARREL_MIN_XBA = 0.5
export const BARREL_MIN_XSLG = 1.5
export const isBarrel = (xba: number, xslg: number): boolean => xba >= BARREL_MIN_XBA && xslg >= BARREL_MIN_XSLG

export interface ExpectedStats {
  batting: Map<string, XLine>
  pitching: Map<string, XLine>
  league: XLine
  balls: PricedBall[]
  /** wOBA's stretch onto the OBP scale, from the same plate appearances. */
  scale: number
}

/**
 * Every player's line and expected line over `plays` (already cut to the slice on screen).
 *
 * `model` is fit separately, on every tracked ball the league has, because how a ball off the bat
 * turns into a hit does not change with the slice: a playoff board is priced by the season's
 * contact, the same rule the Run value board follows. `skipOf` says which training ball a play's
 * ball is, so it is never its own neighbor.
 */
export function expectedStats(
  plays: readonly XPlay[],
  priced: Map<string, { ball: XBall; result: ContactResult }>,
  model: ContactModel,
  w: WobaWeights,
  skipOf: (key: string) => number | undefined = () => undefined,
): ExpectedStats {
  const batting = new Map<string, XLine>(), pitching = new Map<string, XLine>()
  const league: XLine = { ...EMPTY_XLINE }
  const balls: PricedBall[] = []
  const rows: { p: XPlay; d: XLine }[] = []
  // OBP's parts, for the stretch.
  let onBase = 0, obpDen = 0
  for (const p of plays) {
    if (!isPlateAppearance(p) || isSacBunt(p)) continue
    const et = p.event_type ?? ''
    if (et === 'walk' && INTENTIONAL.test(p.narrative ?? '')) continue
    const d: XLine = { ...EMPTY_XLINE }
    const key = `${p.game_id}:${p.sequence}`
    const tracked = priced.get(key)
    if (et === 'walk' || et === 'hit_by_pitch') {
      d.pa = 1; d.wDen = 1; d.reach = 1
      d.wNum = d.xwNum = et === 'walk' ? w.bb : w.hbp
      onBase++; obpDen++
    } else if (et === 'sacrifice') {
      d.pa = 1; d.wDen = 1
      obpDen++
    } else {
      const pa = classifyPa(p)
      if (!pa) continue
      const result = contactResult(p)
      d.pa = 1; d.ab = pa.ab; d.wDen = 1
      obpDen++
      if (result) {
        d.h = result === 'out' ? 0 : 1
        d.tb = BASES[result]
        d.wNum = weightOf(w, result)
        if (d.h) onBase++
        if (tracked && pa.ab === 1) {
          const pr = model.predict(tracked.ball.exit, tracked.ball.launch, skipOf(key))
          d.bip = 1
          d.xh = 1 - pr.out
          d.xtb = pr.single + 2 * pr.double + 3 * pr.triple + 4 * pr.hr
          d.xhr = pr.hr
          d.xwNum = w.single * pr.single + w.double * pr.double + w.triple * pr.triple + w.hr * pr.hr
          balls.push({
            game_id: p.game_id, sequence: p.sequence, batter_id: p.batter_id, pitcher_id: p.pitcher_id,
            exit: tracked.ball.exit, launch: tracked.ball.launch, result, xba: d.xh, xwoba: d.xwNum, xslg: d.xtb,
          })
        } else {
          d.xh = d.h; d.xtb = d.tb; d.xwNum = d.wNum; d.xhr = result === 'hr' ? 1 : 0
        }
      }
    }
    rows.push({ p, d })
  }
  const raw = rows.reduce((s, r) => s + r.d.wNum, 0) / Math.max(1, rows.reduce((s, r) => s + r.d.wDen, 0))
  const scale = raw > 0 && obpDen > 0 ? (onBase / obpDen) / raw : 1
  const add = (m: Map<string, XLine> | null, id: string | null, d: XLine) => {
    let t: XLine
    if (m == null) t = league
    else {
      if (!id) return
      t = m.get(id) ?? { ...EMPTY_XLINE }
      m.set(id, t)
    }
    t.pa += d.pa; t.ab += d.ab; t.bip += d.bip; t.h += d.h; t.xh += d.xh; t.tb += d.tb; t.xtb += d.xtb; t.xhr += d.xhr
    t.wNum += d.wNum; t.xwNum += d.xwNum; t.wDen += d.wDen; t.reach += d.reach
  }
  for (const { p, d } of rows) {
    add(batting, p.batter_id, d); add(pitching, p.pitcher_id, d); add(null, null, d)
  }
  for (const b of balls) b.xwoba *= scale
  return { batting, pitching, league, balls, scale }
}

/** The rates a board prints, from a line's sums. Null where the denominator is empty. */
export interface XRates { ba: number | null; xba: number | null; slg: number | null; xslg: number | null; woba: number | null; xwoba: number | null }
export function xRates(t: XLine, scale: number): XRates {
  const per = (n: number, d: number) => (d > 0 ? n / d : null)
  return {
    ba: per(t.h, t.ab), xba: per(t.xh, t.ab), slg: per(t.tb, t.ab), xslg: per(t.xtb, t.ab),
    woba: per(t.wNum * scale, t.wDen), xwoba: per(t.xwNum * scale, t.wDen),
  }
}
