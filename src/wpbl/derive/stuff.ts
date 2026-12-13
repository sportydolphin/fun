// ─── Stuff: the whiff rate a pitch's movement earns, wherever it was thrown ────────
//
// WHY A MODEL AND NOT THE PITCHER'S OWN WHIFFS. A pitcher's Whiff% needs about 175 swings to read
// as the pitcher at 0.7 (`npm run tracking-reliability`), and one pitch type of one pitcher rarely
// sees that many in a 15-game season. Velocity, spin and break settle within a few pitches. So the
// grade prices a pitch by its traits, from this league's own swings: how often the league missed
// pitches that moved like this one.
//
// WHY WHIFFS AND NOT RUNS. The Tracked plan meant to fit run value, and on 2026 that does not work:
// fit to each pitch's runs (pitchValue.ts) the model predicted held-out games worse than the league
// average at every setting tried. Fit to whiffs it beats the average, and a pitcher's grade from
// half the season's games predicts their Whiff% in the other half at r = 0.64, against 0.37 from
// their actual whiffs (`npm run stuff-check`, Dec 12, 2026). Run value can come back with 2027's
// pitches; rerun the check with `--target runs` first.
//
// THE MODEL is a kernel average, like expected stats': every swing at a pitch of the same group
// (fastball, breaking ball, offspeed) weighs in by how close its traits are, in standard deviations,
// and the group's league rate holds the estimate where neighbors are few (`prior`). Its traits:
// speed, spin, horizontal break turned to the arm side (TrackMan signs it toward third base, so a
// lefty's reads backwards), vertical break, extension, and for anything but a fastball the gap to
// the pitcher's own fastball, which is most of what a changeup is.
//
// WHAT IT CANNOT SEE. No location: a stuff grade is the pitch before the pitcher aims it, so a pitch
// buried in the dirt and one down the middle with the same movement grade alike. No release height
// or side: the feed does not carry them.

export type PitchGroup = 'fastball' | 'breaking' | 'offspeed'

/** The pitch-type keys (`normType`) each group takes; Other is left out. */
export function pitchGroupOf(type: string): PitchGroup | null {
  if (type === 'Fastball') return 'fastball'
  if (type === 'Slider' || type === 'Curveball') return 'breaking'
  if (type === 'ChangeUp' || type === 'Splitter') return 'offspeed'
  return null
}

/** One pitch's traits, as the model reads them. */
export interface StuffTraits {
  group: PitchGroup
  speed: number
  spin: number
  /** Inches toward the pitcher's arm side. */
  armBreak: number
  /** Inches, total break with gravity in it, as TrackMan gives it. */
  vbreak: number
  extension: number
  /** The pitcher's average fastball speed minus this pitch's. Read only off a fastball. */
  speedGap: number
}

export interface StuffOptions {
  /** The kernel's width, in standard deviations of each trait. */
  bandwidth: number
  /** Pitches' worth of the group's league average mixed into every estimate. */
  prior: number
}

/** Picked by `npm run stuff-check` on 2026's pitches. Rerun it before changing one. */
export const STUFF_MODEL: StuffOptions = { bandwidth: 0.75, prior: 20 }

export interface StuffModel {
  /** The group's league whiff rate on swings. */
  league: Record<PitchGroup, number>
  /** A pitch's chance of a whiff if swung at. `skip` names a training swing to leave out (itself,
   *  when grading one: a pitcher's own pitches are their nearest neighbors). */
  predict(t: StuffTraits, skip?: number): number
}

const DIMS = (g: PitchGroup) => (g === 'fastball' ? 5 : 6)
const vec = (t: StuffTraits): number[] =>
  [t.speed, t.spin, t.armBreak, t.vbreak, t.extension, t.speedGap].slice(0, DIMS(t.group))

/**
 * Turn the radar's reading into traits, or null when one is missing. `throws` signs the break;
 * `fastball` is the pitcher's average fastball speed (null: the league's).
 */
export function stuffTraits(
  p: { type: string; speed: number | null; spin: number | null; hbreak: number | null; vbreak: number | null; extension: number | null },
  throws: string | null | undefined, fastball: number | null,
): StuffTraits | null {
  const group = pitchGroupOf(p.type)
  if (!group || p.speed == null || p.spin == null || p.hbreak == null || p.vbreak == null || p.extension == null) return null
  if (throws !== 'R' && throws !== 'L') return null
  return {
    group, speed: p.speed, spin: p.spin,
    armBreak: throws === 'R' ? p.hbreak : -p.hbreak,
    vbreak: p.vbreak, extension: p.extension,
    speedGap: group === 'fastball' || fastball == null ? 0 : fastball - p.speed,
  }
}

/** Fit to swings: `y` is 1 for a whiff, 0 for a foul or a ball in play. */
export function fitStuffModel(
  training: readonly { traits: StuffTraits; y: number }[], opts: StuffOptions = STUFF_MODEL,
): StuffModel {
  const groups: PitchGroup[] = ['fastball', 'breaking', 'offspeed']
  const fit = new Map<PitchGroup, { idx: number[]; x: Float64Array[]; y: Float64Array; mean: number[]; sd: number[]; mu: number }>()
  const league = { fastball: 0, breaking: 0, offspeed: 0 } as Record<PitchGroup, number>
  for (const g of groups) {
    const idx: number[] = []
    training.forEach((t, i) => { if (t.traits.group === g) idx.push(i) })
    const d = DIMS(g)
    const raw = idx.map(i => vec(training[i].traits))
    const mean = Array.from({ length: d }, (_, k) => raw.reduce((a, r) => a + r[k], 0) / Math.max(1, raw.length))
    const sd = Array.from({ length: d }, (_, k) =>
      Math.sqrt(raw.reduce((a, r) => a + (r[k] - mean[k]) ** 2, 0) / Math.max(1, raw.length - 1)) || 1)
    const x = Array.from({ length: d }, (_, k) => Float64Array.from(raw, r => (r[k] - mean[k]) / sd[k]))
    const y = Float64Array.from(idx, i => training[i].y)
    const mu = y.length ? y.reduce((a, b) => a + b, 0) / y.length : 0
    league[g] = mu
    fit.set(g, { idx, x, y, mean, sd, mu })
  }
  const inv = 1 / (2 * opts.bandwidth * opts.bandwidth)
  // Past this squared distance a weight is under e^-12 of the center's: not worth the exponential.
  const cut = 24 * opts.bandwidth * opts.bandwidth
  return {
    league,
    predict(t, skip) {
      const f = fit.get(t.group)!
      const q = vec(t).map((v, k) => (v - f.mean[k]) / f.sd[k])
      const d = q.length
      let sw = 0, swy = 0
      for (let j = 0; j < f.y.length; j++) {
        if (skip != null && f.idx[j] === skip) continue
        let dist = 0
        for (let k = 0; k < d && dist < cut; k++) { const e = f.x[k][j] - q[k]; dist += e * e }
        if (dist >= cut) continue
        const w = Math.exp(-dist * inv)
        sw += w; swy += w * f.y[j]
      }
      return (swy + opts.prior * f.mu) / (sw + opts.prior)
    },
  }
}

/** A tracked pitch, as much of it as the grade needs (an `ExplorerPitch` is one). */
export interface StuffPitch {
  id: string
  pitcherId: string | null
  /** `normType`'s key. */
  type: string
  speed: number | null
  spin: number | null
  hbreak: number | null
  vbreak: number | null
  extension: number | null
  /** The scorer's call; a swing is `swinging`, `foul` or `inplay`. */
  call: string | null
}

/** One pitcher's grade on one pitch type. */
export interface StuffRow {
  /** The pitcher, or whatever `groupOf` grouped on. */
  pitcherId: string
  type: string
  /** Pitches of the type with every trait read. */
  pitches: number
  /** The average chance of a whiff if swung at, over those pitches. */
  xWhiff: number
  swings: number
  whiffs: number
}

const swingOf = (call: string | null) => call === 'swinging' || call === 'foul' || call === 'inplay'

/**
 * Every pitcher's grade on each pitch type, over the pitches of `slice`.
 *
 * THE MODEL IS FIT TO THE WHOLE SEASON, both kinds of game, as expected stats' is: a slice picks
 * which pitches are graded, not what a whiff is worth, so a playoff slider is graded by the same
 * league as a July one. `season` is also what each pitcher's fastball speed is read from, and it has
 * to hold their whole season for that. Each training swing is graded without itself.
 */
export function stuffByPitchType<P extends StuffPitch>(
  season: readonly StuffPitch[], slice: readonly P[],
  throwsOf: (pitcherId: string) => string | null | undefined, opts: StuffOptions = STUFF_MODEL,
  /** What a row is: the pitcher (the default), or for the stored team rows the team on the mound.
   *  The model and each pitch's traits are the pitcher's either way. Null leaves the pitch out. */
  groupOf: (p: P) => string | null = p => p.pitcherId,
): { rows: StuffRow[]; league: Record<PitchGroup, number> } {
  const fb = new Map<string, { n: number; s: number }>()
  for (const p of season) {
    if (!p.pitcherId || p.type !== 'Fastball' || p.speed == null) continue
    const a = fb.get(p.pitcherId) ?? { n: 0, s: 0 }
    a.n++; a.s += p.speed; fb.set(p.pitcherId, a)
  }
  const traitsOf = (p: StuffPitch): StuffTraits | null => {
    if (!p.pitcherId) return null
    const f = fb.get(p.pitcherId)
    // Five fastballs before their average is the pitcher's; fewer, and a changeup's gap is a guess.
    return stuffTraits(p, throwsOf(p.pitcherId), f && f.n >= 5 ? f.s / f.n : null)
  }
  const training: { traits: StuffTraits; y: number }[] = []
  const trainedAt = new Map<string, number>()
  for (const p of season) {
    if (!swingOf(p.call)) continue
    const traits = traitsOf(p)
    if (!traits) continue
    trainedAt.set(p.id, training.length)
    training.push({ traits, y: p.call === 'swinging' ? 1 : 0 })
  }
  const model = fitStuffModel(training, opts)
  const acc = new Map<string, StuffRow>()
  for (const p of slice) {
    const traits = traitsOf(p)
    const owner = groupOf(p)
    if (!traits || !owner) continue
    const k = `${owner}:${p.type}`
    const a = acc.get(k) ?? { pitcherId: owner, type: p.type, pitches: 0, xWhiff: 0, swings: 0, whiffs: 0 }
    a.pitches++
    a.xWhiff += model.predict(traits, trainedAt.get(p.id))
    if (swingOf(p.call)) { a.swings++; if (p.call === 'swinging') a.whiffs++ }
    acc.set(k, a)
  }
  const rows = [...acc.values()].map(a => ({ ...a, xWhiff: a.xWhiff / a.pitches })).sort((a, b) => b.xWhiff - a.xWhiff)
  return { rows, league: model.league }
}
