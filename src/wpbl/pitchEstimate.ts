// Two things the radar does not hand a pitcher's page directly: a type for the pitches it left
// untyped, and the up-and-down movement MLB prints. Pure, so the tests can pin both.

import { pitchTypeKey } from './trackingReadings'

// ─── Untyped pitches ───────────────────────────────────────────────────────────
//
// WHY ESTIMATE AT ALL. 1,793 of 2026's 10,849 pitches have no type, and 1,588 of those are six
// whole games the league published untyped, not noise spread through the season. A pitcher who
// threw one of those games shows a third of the pitches as "Other", which reads as a pitch in the
// mix. The pitcher's own typed pitches say what the mix is: each untyped one takes the type of the seven
// typed pitches by the same pitcher it most resembles in velocity, spin and both breaks.
//
// HOW GOOD IT IS, measured Dec 11, 2026 by hiding one game at a time and estimating its typed
// pitches from the rest: the radar's own type 81% of the time, and 86% on the 87% of pitches where
// five of the seven neighbors agree. Only those are given a type; the rest stay untyped.
//
// WHERE IT MAY GO: one pitcher's own page, and the pitch explorer's pitcher view (/wpbl/pitches),
// which runs it per pitcher over that pitcher's whole record; both mark an estimate as one. Never
// the explorer's batter view, where one batter's pitches come from many arms. Never a league
// board or a count of the radar's types: `wpbl_tracking_pitch_types` and the fastball average
// read the feed's types alone, and nothing here writes anywhere.

/** Typed pitches a pitcher needs before the untyped ones are estimated from them. */
export const ESTIMATE_MIN_TYPED = 20
const K = 7
/** Neighbors of the seven that must agree. */
const AGREE = 5

export interface EstimablePitch {
  pitch_type: string | null
  release_speed: number | null
  spin: number | null
  hbreak: number | null
  vbreak: number | null
}

type Features = [number, number, number, number]
const featuresOf = (p: EstimablePitch): Features | null =>
  p.release_speed != null && p.spin != null && p.hbreak != null && p.vbreak != null
    ? [p.release_speed, p.spin, p.hbreak, p.vbreak] : null

/**
 * One pitcher's pitches, each untyped one given the type its nearest typed neighbors agree on.
 * The rest come back as they were. `estimated` marks the ones this filled. Expects one pitcher's
 * pitches: across pitchers, one's slider is another's changeup.
 */
export function estimatePitchTypes<T extends EstimablePitch>(rows: T[]): (T & { estimated: boolean })[] {
  const typed: { f: Features; t: string }[] = []
  for (const r of rows) {
    const t = pitchTypeKey(r.pitch_type), f = featuresOf(r)
    if (t && f) typed.push({ f, t })
  }
  if (typed.length < ESTIMATE_MIN_TYPED) return rows.map(r => ({ ...r, estimated: false }))

  // Each feature in standard deviations of the pitcher's own pitches, so 1 mph and 1 rpm do not weigh alike.
  const mean = [0, 1, 2, 3].map(i => typed.reduce((s, x) => s + x.f[i], 0) / typed.length)
  const sd = [0, 1, 2, 3].map(i =>
    Math.sqrt(typed.reduce((s, x) => s + (x.f[i] - mean[i]) ** 2, 0) / typed.length) || 1)
  const z = (f: Features) => f.map((v, i) => (v - mean[i]) / sd[i])
  const pts = typed.map(x => ({ z: z(x.f), t: x.t }))

  return rows.map(r => {
    if (pitchTypeKey(r.pitch_type)) return { ...r, estimated: false }
    const f = featuresOf(r)
    if (!f) return { ...r, estimated: false }
    const q = z(f)
    const near = pts.map(p => ({ t: p.t, d: p.z.reduce((s, v, i) => s + (v - q[i]) ** 2, 0) }))
      .sort((a, b) => a.d - b.d).slice(0, K)
    const votes = new Map<string, number>()
    for (const n of near) votes.set(n.t, (votes.get(n.t) ?? 0) + 1)
    const [best, count] = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]
    return count >= AGREE ? { ...r, pitch_type: best, estimated: true } : { ...r, estimated: false }
  })
}

// ─── Up-and-down movement ──────────────────────────────────────────────────────
//
// The radar's vertical break is TOTAL break: how far the ball fell below the line it left the hand
// on, gravity included, so every pitch "drops" (a 2026 fastball averages -44.8 inches) and the one
// MLB calls rising reads as a smaller fall. MLB prints INDUCED break, the spin's share alone, with
// gravity's drop taken back out. TrackMan does that with the measured flight time; the feed does
// not send it, so it is estimated here from the release speed and the extension:
//
//   flight = (60.5 ft - extension - 1.4 ft of plate) / (release speed x 0.92)
//   gravity's drop = 1/2 g flight², in inches
//
// 0.92 is the share of its release speed a pitch keeps on average over the flight (drag, MLB's
// usual figure). 60.5 feet assumes the major-league mound. Checked on 2026's typed pitches:
// fastballs average +18 inches, changeups +15, sliders +5, curveballs +1. That is MLB's ORDER,
// fastball highest and curveball lowest, so the chart reads the usual way, but every figure sits
// a few inches above MLB's (a curveball there is about -9), which is the estimate's flight time or
// the radar's own origin for break, and cannot be told apart without the feed's flight time. So
// the chart shows it as movement with no claim to MLB's numbers, and says it is estimated.

const G_FT = 32.174
const MOUND_FT = 60.5
const PLATE_FT = 17 / 12
const SPEED_KEPT = 0.92
/** For a pitch with no extension reading: the 2026 league's typical release point. */
const DEFAULT_EXTENSION_FT = 5.5

/** Gravity's drop over the pitch's flight, in inches, or null without a speed. */
export function gravityDrop(releaseMph: number | null, extensionFt: number | null): number | null {
  if (releaseMph == null || releaseMph <= 0) return null
  const ext = extensionFt != null && extensionFt > 0 && extensionFt < 10 ? extensionFt : DEFAULT_EXTENSION_FT
  const ftPerSec = releaseMph * 5280 / 3600 * SPEED_KEPT
  const t = (MOUND_FT - ext - PLATE_FT) / ftPerSec
  return 0.5 * G_FT * t * t * 12
}

/** The radar's total vertical break with gravity's estimated drop taken out: + is "rise". */
export function inducedBreak(vbreak: number | null, releaseMph: number | null, extensionFt: number | null): number | null {
  if (vbreak == null) return null
  const drop = gravityDrop(releaseMph, extensionFt)
  return drop == null ? null : vbreak + drop
}
