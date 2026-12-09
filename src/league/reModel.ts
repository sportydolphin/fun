/**
 * Steadying the run-expectancy table: what `buildRunExpectancy` does with the averages it measures.
 *
 * WHY THE PLAIN AVERAGES ARE NOT ENOUGH. A cell is the mean of the runs that followed every time a
 * situation came up, and in a four-team league some situations come up ten times a season. Measured
 * on 2026 by resampling half-innings, "runner on 3rd, nobody out" was 2.30 give or take 0.58, and
 * the table on the site said a runner on 3rd with nobody out was worth more than runners on 1st and
 * 3rd with nobody out. Every run value on the site is priced off these cells, so that noise went
 * into the linear weights, wOBA, wRC+, WAR and the win model.
 *
 * WHAT STEADIES THEM. Every plate appearance also says where the inning went next: the situation the
 * next batter came up in, or the end of the inning, and the runs in between. Those steps chain into
 * a model of the whole inning (a Markov chain), which prices a rare situation from one step out of it
 * plus what the common situations it leads to are worth. That cut the 0.58 to 0.22.
 *
 * WHY NOT THE MODEL ALONE. It assumes an inning has no memory, and this league's innings do: measured
 * on 2026 it read 0.5 to 0.7 runs high in the crowded nobody-out cells (likely the pitching change a
 * crowded inning brings, which a chain cannot know about). Predicting held-out games, the model alone
 * was slightly WORSE than the plain averages. What did best was a blend: each cell is its own average
 * weighted by how often it came up, plus the model weighted as if it were `k` more plate appearances,
 * then held to the orders every real table obeys (`monotone`). A busy cell barely moves; a rare
 * one leans on the model.
 *
 * `k` IS CHOSEN BY THE SEASON'S OWN GAMES, leaving each game out in turn and predicting it from the
 * rest (`chooseK`), so it needs no hand-tuning when the league changes. Leave-one-game-out rather than
 * random folds so the answer is the same for every reader and every run.
 *
 * PURE and import-free: arrays in, numbers out.
 */

/** Situations as one index: outs * 8 + the bases bitmask. */
export const STATES = 24
const END = -1

/** One plate appearance in a measured half-inning, as the table's walk saw it. */
export interface ReObservation {
  game: string
  /** outs * 8 + bases, before the plate appearance. */
  state: number
  /** Runs from here to the end of the half-inning. */
  rest: number
  /** The situation the next batter came up in, or -1 when the inning ended first. */
  next: number
  /** Runs between this plate appearance and the next (steals and wild pitches in between too). */
  runs: number
}

/** Pseudo-counts tried for the blend, in plate appearances. Measured on 2026, anything from 5 to 40
 *  beat the plain averages, best near 10 to 20. */
export const K_CANDIDATES: readonly number[] = [5, 10, 15, 20, 25, 30, 40]
/** Used when the season is too short to choose (fewer than `MIN_GAMES_TO_CHOOSE` games). */
export const DEFAULT_K = 15
export const MIN_GAMES_TO_CHOOSE = 4

interface Totals {
  n: Float64Array
  sum: Float64Array
  sumSq: Float64Array
  /** Runs on the step out of each state, summed. */
  stepRuns: Float64Array
  /** Steps from each state to each next state, row-major [from * STATES + to]. */
  next: Float64Array
  /** Steps from each state that ended the inning. */
  end: Float64Array
}

const totals = (): Totals => ({
  n: new Float64Array(STATES), sum: new Float64Array(STATES), sumSq: new Float64Array(STATES),
  stepRuns: new Float64Array(STATES), next: new Float64Array(STATES * STATES), end: new Float64Array(STATES),
})

function add(t: Totals, o: ReObservation, sign = 1) {
  t.n[o.state] += sign
  t.sum[o.state] += sign * o.rest
  t.sumSq[o.state] += sign * o.rest * o.rest
  t.stepRuns[o.state] += sign * o.runs
  if (o.next === END) t.end[o.state] += sign
  else t.next[o.state * STATES + o.next] += sign
}

function minus(a: Totals, b: Totals): Totals {
  const out = totals()
  for (const k of Object.keys(out) as (keyof Totals)[]) for (let i = 0; i < out[k].length; i++) out[k][i] = a[k][i] - b[k][i]
  return out
}

const rawMeans = (t: Totals): (number | null)[] =>
  Array.from({ length: STATES }, (_, s) => (t.n[s] > 0.5 ? t.sum[s] / t.n[s] : null))

/** States from which the observed steps can reach the end of an inning. A state that cannot (only
 *  possible in a tiny sample, where every step out of it loops back) has no finite model value. */
function reachesEnd(t: Totals): boolean[] {
  const ok = Array.from({ length: STATES }, (_, s) => t.end[s] > 0.5)
  for (let changed = true; changed;) {
    changed = false
    for (let s = 0; s < STATES; s++) {
      if (ok[s] || t.n[s] < 0.5) continue
      for (let u = 0; u < STATES; u++) {
        if (ok[u] && t.next[s * STATES + u] > 0.5) { ok[s] = true; changed = true; break }
      }
    }
  }
  return ok
}

/** Solve A x = b in place by Gaussian elimination with partial pivoting. A is m x m, row-major. */
function solve(a: Float64Array, b: Float64Array[], m: number): void {
  for (let c = 0; c < m; c++) {
    let p = c
    for (let r = c + 1; r < m; r++) if (Math.abs(a[r * m + c]) > Math.abs(a[p * m + c])) p = r
    if (p !== c) {
      for (let j = 0; j < m; j++) { const t = a[c * m + j]; a[c * m + j] = a[p * m + j]; a[p * m + j] = t }
      for (const v of b) { const t = v[c]; v[c] = v[p]; v[p] = t }
    }
    const d = a[c * m + c]
    for (let r = c + 1; r < m; r++) {
      const f = a[r * m + c] / d
      if (f === 0) continue
      for (let j = c; j < m; j++) a[r * m + j] -= f * a[c * m + j]
      for (const v of b) v[r] -= f * v[c]
    }
  }
  for (let c = m - 1; c >= 0; c--) {
    for (const v of b) {
      let s = v[c]
      for (let j = c + 1; j < m; j++) s -= a[c * m + j] * v[j]
      v[c] = s / a[c * m + c]
    }
  }
}

/**
 * The chain's expected runs from each state: x_s = (runs on the step + x of where it went),
 * averaged over the steps seen out of s. A step into a state that cannot reach the end uses that
 * state's plain average instead, so one looping cell cannot poison the rest.
 */
function modelMeans(t: Totals, raw: (number | null)[]): (number | null)[] {
  const ok = reachesEnd(t)
  const ids = [...Array(STATES).keys()].filter(s => ok[s])
  const pos = new Map(ids.map((s, i) => [s, i]))
  const m = ids.length
  const out: (number | null)[] = new Array(STATES).fill(null)
  if (m === 0) return out
  const a = new Float64Array(m * m)
  const b = new Float64Array(m)
  ids.forEach((s, i) => {
    const n = t.n[s]
    a[i * m + i] = 1
    b[i] = t.stepRuns[s] / n
    for (let u = 0; u < STATES; u++) {
      const c = t.next[s * STATES + u]
      if (c < 0.5) continue
      const j = pos.get(u)
      if (j != null) a[i * m + j] -= c / n
      else b[i] += (c / n) * (raw[u] ?? 0)
    }
  })
  solve(a, [b], m)
  ids.forEach((s, i) => { out[s] = b[i] })
  return out
}

/**
 * Weighted monotone fit: another runner, or a runner a base further on, never lowers a value, and
 * another out never raises one. Greedy
 * pool-the-worst-violator over the partial order, weighted by how often each cell came up; with 24
 * cells and the handful of violations a blended table has, it settles in a few passes. Null cells
 * (never seen) take no part.
 */
export function monotone(values: (number | null)[], weights: ArrayLike<number>): (number | null)[] {
  const v = values.slice()
  const w = Array.from({ length: STATES }, (_, s) => Math.max(weights[s] ?? 0, 1))
  const group = v.map((_, i) => i)
  const members: number[][] = v.map((_, i) => [i])
  // Pairs [lower, upper] where the lower must not exceed the upper.
  const pairs: [number, number][] = []
  for (let o = 0; o < 3; o++) {
    for (let b = 0; b < 8; b++) {
      for (let bit = 1; bit <= 4; bit <<= 1) if (!(b & bit)) pairs.push([o * 8 + b, o * 8 + (b | bit)])
      // A runner moved up a base into an empty one: 1st to 2nd, 2nd to 3rd. True of every
      // published table, and the plain 2026 averages broke it (1st 0.60 against 2nd 0.53, two out).
      for (const bit of [1, 2]) if (b & bit && !(b & (bit << 1))) pairs.push([o * 8 + b, o * 8 + (b ^ bit | (bit << 1))])
      if (o < 2) pairs.push([(o + 1) * 8 + b, o * 8 + b])
    }
  }
  for (let guard = 0; guard < STATES * 4; guard++) {
    let worst = 1e-12, at: [number, number] | null = null
    for (const [lo, hi] of pairs) {
      const x = v[lo], y = v[hi]
      if (x == null || y == null || group[lo] === group[hi]) continue
      if (x - y > worst) { worst = x - y; at = [lo, hi] }
    }
    if (!at) break
    const [ga, gb] = [group[at[0]], group[at[1]]]
    const pooled = [...members[ga], ...members[gb]]
    const tw = pooled.reduce((s, i) => s + w[i], 0)
    const mean = pooled.reduce((s, i) => s + w[i] * (v[i] as number), 0) / tw
    for (const i of pooled) { v[i] = mean; group[i] = ga }
    members[ga] = pooled
    members[gb] = []
  }
  return v
}

function blended(t: Totals, k: number): (number | null)[] {
  const raw = rawMeans(t)
  const model = modelMeans(t, raw)
  return monotone(blendMeans(raw, model, t.n, k), t.n)
}

function blendMeans(raw: (number | null)[], model: (number | null)[], n: ArrayLike<number>, k: number): (number | null)[] {
  return raw.map((r, s) => {
    if (r == null) return null
    const mv = model[s]
    return mv == null ? r : (n[s] * r + k * mv) / (n[s] + k)
  })
}

/**
 * The blend weight that best predicts each game from the others. The squared error of a game's
 * plate appearances against a prediction p for their cell is sumSq - 2 p sum + n p^2, so a game's
 * own totals are all the scoring needs.
 */
export function chooseK(obs: readonly ReObservation[]): number {
  const games = new Map<string, Totals>()
  const all = totals()
  for (const o of obs) {
    let g = games.get(o.game)
    if (!g) games.set(o.game, g = totals())
    add(g, o)
    add(all, o)
  }
  if (games.size < MIN_GAMES_TO_CHOOSE) return DEFAULT_K
  const sse = new Array<number>(K_CANDIDATES.length).fill(0)
  for (const g of games.values()) {
    const train = minus(all, g)
    const raw = rawMeans(train)
    const model = modelMeans(train, raw)
    K_CANDIDATES.forEach((k, i) => {
      const pred = monotone(blendMeans(raw, model, train.n, k), train.n)
      for (let s = 0; s < STATES; s++) {
        const p = pred[s]
        if (p == null || g.n[s] < 0.5) continue
        sse[i] += g.sumSq[s] - 2 * p * g.sum[s] + g.n[s] * p * p
      }
    })
  }
  let best = 0
  for (let i = 1; i < sse.length; i++) if (sse[i] < sse[best] - 1e-9) best = i
  return K_CANDIDATES[best]
}

/**
 * The chain's run distribution from each state, in buckets 0..distMax with the last holding
 * everything at or above it. Solved one run total at a time: a step that scores j runs moves
 * the question from r to r - j, so only scoreless steps couple states at the same r.
 */
function modelDistributions(
  obs: readonly ReObservation[], t: Totals, rawProbs: (number[] | null)[], distMax: number,
): (number[] | null)[] {
  const ok = reachesEnd(t)
  const ids = [...Array(STATES).keys()].filter(s => ok[s])
  const pos = new Map(ids.map((s, i) => [s, i]))
  const m = ids.length
  const out: (number[] | null)[] = new Array(STATES).fill(null)
  if (m === 0) return out
  // Steps out of each modeled state, grouped by (next, runs).
  const steps: Map<string, number>[] = ids.map(() => new Map())
  for (const o of obs) {
    const i = pos.get(o.state)
    if (i == null) continue
    const key = `${o.next}|${o.runs}`
    steps[i].set(key, (steps[i].get(key) ?? 0) + 1)
  }
  const base = new Float64Array(m * m)
  ids.forEach((s, i) => {
    base[i * m + i] = 1
    for (const [key, c] of steps[i]) {
      const [next, runs] = key.split('|').map(Number)
      const j = next === END ? undefined : pos.get(next)
      if (runs === 0 && j != null) base[i * m + j] -= c / t.n[s]
    }
  })
  const x: Float64Array[] = []
  for (let r = 0; r < distMax; r++) {
    const b = new Float64Array(m)
    ids.forEach((s, i) => {
      let acc = 0
      for (const [key, c] of steps[i]) {
        const [next, runs] = key.split('|').map(Number)
        if (runs > r) continue
        if (next === END) { if (runs === r) acc += c; continue }
        const j = pos.get(next)
        if (j != null) { if (runs > 0) acc += c * x[r - runs][j] }
        else acc += c * (rawProbs[next]?.[r - runs] ?? 0)
      }
      b[i] = acc / t.n[s]
    })
    solve(base.slice(), [b], m)
    x.push(b)
  }
  ids.forEach((s, i) => {
    const d = new Array<number>(distMax + 1).fill(0)
    let below = 0
    for (let r = 0; r < distMax; r++) { d[r] = Math.max(0, x[r][i]); below += d[r] }
    d[distMax] = Math.max(0, 1 - below)
    out[s] = d
  })
  return out
}

export interface SmoothedCell {
  /** The plain average, as measured. */
  raw: number | null
  /** The chain's value, or null where it has none. */
  model: number | null
  /** What the site prices with: the blend, held monotone. Null only for a cell never seen. */
  re: number | null
  /** Run distribution in buckets 0..distMax (the last is "that many or more"), blended the same
   *  way. Null for a cell never seen. */
  probs: number[] | null
}

/**
 * The whole step: raw averages, the chain, the blend at the season's own `k`, the monotone fit,
 * and the blended run distributions. `counts[s]` is each state's raw histogram as measured.
 */
export function smoothRunExpectancy(
  obs: readonly ReObservation[], counts: readonly (readonly number[])[], distMax: number,
): { cells: SmoothedCell[]; k: number } {
  const t = totals()
  for (const o of obs) add(t, o)
  const k = chooseK(obs)
  const raw = rawMeans(t)
  const model = modelMeans(t, raw)
  const re = monotone(blendMeans(raw, model, t.n, k), t.n)
  const rawProbs = counts.map((d, s) => (t.n[s] > 0.5 ? d.map(c => c / t.n[s]) : null))
  const modelProbs = modelDistributions(obs, t, rawProbs, distMax)
  const cells = Array.from({ length: STATES }, (_, s): SmoothedCell => {
    const rp = rawProbs[s]
    const mp = modelProbs[s]
    const n = t.n[s]
    const probs = rp == null ? null : mp == null ? rp : rp.map((p, r) => (n * p + k * mp[r]) / (n + k))
    return { raw: raw[s], model: model[s], re: re[s], probs }
  })
  return { cells, k }
}

/** Exported for the tests: the blend at a given `k`, without choosing it. */
export function blendAt(obs: readonly ReObservation[], k: number): (number | null)[] {
  const t = totals()
  for (const o of obs) add(t, o)
  return blended(t, k)
}
