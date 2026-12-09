import { describe, it, expect } from 'vitest'
import {
  blendAt, chooseK, monotone, smoothRunExpectancy, DEFAULT_K, K_CANDIDATES, STATES,
  type ReObservation,
} from '../reModel'

// The steadying step behind the run-expectancy table, pinned on chains small enough to solve by
// hand and on simulated seasons for the properties every table must have.

const DIST_MAX = 8

/** A toy league: each plate appearance is an out, a single (runners move up one) or a walk
 *  (forced runners only). Seeded, so every run of the suite sees the same seasons. */
function season(games: number, seed: number): ReObservation[] {
  let x = seed
  const rnd = () => ((x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
  const out: ReObservation[] = []
  for (let g = 0; g < games; g++) {
    for (let half = 0; half < 14; half++) {
      const path: { state: number; runs: number }[] = []
      let outs = 0, bases = 0
      while (outs < 3) {
        const state = outs * 8 + bases
        const r = rnd()
        let runs = 0
        if (r < 0.62) outs++
        else if (r < 0.85) {
          runs = bases & 4 ? 1 : 0
          bases = ((bases << 1) | 1) & 7
        } else {
          const forced = bases === 7 ? 1 : 0
          runs = forced
          bases = bases & 1 ? (bases & 2 ? 7 : bases | 2) : bases | 1
        }
        path.push({ state, runs })
      }
      let rest = path.reduce((s, p) => s + p.runs, 0)
      path.forEach((p, i) => {
        const nx = path[i + 1]
        out.push({ game: `g${g}`, state: p.state, rest, next: nx ? nx.state : -1, runs: p.runs })
        rest -= p.runs
      })
    }
  }
  return out
}

const counts = (obs: ReObservation[]) => {
  const c = Array.from({ length: STATES }, () => new Array<number>(DIST_MAX + 1).fill(0))
  for (const o of obs) c[o.state][Math.min(Math.max(o.rest, 0), DIST_MAX)]++
  return c
}

/** Every pair the table must order: [lower, upper]. */
function violations(re: (number | null)[]): string[] {
  const bad: string[] = []
  for (let o = 0; o < 3; o++) {
    for (let b = 0; b < 8; b++) {
      const v = re[o * 8 + b]
      if (v == null) continue
      for (let bit = 1; bit <= 4; bit <<= 1) {
        const w = re[o * 8 + (b | bit)]
        if (!(b & bit) && w != null && w < v - 1e-9) bad.push(`${o} out ${b} > ${b | bit}`)
      }
      for (const bit of [1, 2]) {
        const w = b & bit && !(b & (bit << 1)) ? re[o * 8 + ((b ^ bit) | (bit << 1))] : null
        if (w != null && w < v - 1e-9) bad.push(`${o} out ${b} runner up`)
      }
      const w = o < 2 ? re[(o + 1) * 8 + b] : null
      if (w != null && w > v + 1e-9) bad.push(`${b}: ${o + 1} out > ${o} out`)
    }
  }
  return bad
}

describe('the chain', () => {
  it('solves an inning that can loop back on itself', () => {
    // From nobody on, nobody out: half the time the inning ends scoreless, half the time a run
    // scores and the same situation comes round again. x = (0 + (1 + x)) / 2, so x = 1.
    const obs: ReObservation[] = [
      { game: 'g', state: 0, rest: 1, next: 0, runs: 1 },
      { game: 'g', state: 0, rest: 0, next: -1, runs: 0 },
    ]
    const { cells } = smoothRunExpectancy(obs, counts(obs), DIST_MAX)
    expect(cells[0].raw).toBeCloseTo(0.5, 9)
    expect(cells[0].model).toBeCloseTo(1, 9)
    // The run distribution of that chain is geometric: P(r) = 1 / 2^(r + 1).
    // Blended with the measured [1/2, 1/2] at DEFAULT_K against n = 2 (one game is too few to choose).
    const probs = cells[0].probs!
    const mix = (raw: number, r: number) => (2 * raw + DEFAULT_K / 2 ** (r + 1)) / (2 + DEFAULT_K)
    expect(probs[0]).toBeCloseTo(mix(0.5, 0), 9)
    expect(probs[1]).toBeCloseTo(mix(0.5, 1), 9)
    expect(probs[2]).toBeCloseTo(mix(0, 2), 9)
    expect(probs.reduce((s, p) => s + p, 0)).toBeCloseTo(1, 9)
  })

  it('has no value for a state it has never seen', () => {
    const obs = season(6, 7)
    const { cells } = smoothRunExpectancy(obs, counts(obs), DIST_MAX)
    const unseen = cells.findIndex((_, s) => !obs.some(o => o.state === s))
    if (unseen >= 0) {
      expect(cells[unseen].re).toBeNull()
      expect(cells[unseen].probs).toBeNull()
    }
    expect(cells[0].re).not.toBeNull()
  })

  it('falls back to the average for a state whose every step loops back', () => {
    // Bases loaded, nobody out, and in this sample every plate appearance there was a walk: the
    // chain would never leave it. Its own average stands; the model has nothing to say.
    const obs: ReObservation[] = [
      { game: 'g', state: 7, rest: 3, next: 7, runs: 1 },
      { game: 'g', state: 7, rest: 2, next: 7, runs: 1 },
      { game: 'g', state: 0, rest: 0, next: -1, runs: 0 },
    ]
    const { cells } = smoothRunExpectancy(obs, counts(obs), DIST_MAX)
    expect(cells[7].model).toBeNull()
    expect(cells[7].raw).toBeCloseTo(2.5, 9)
    expect(Number.isFinite(cells[7].re)).toBe(true)
  })
})

describe('the blend', () => {
  it('never lets a runner, or a runner moving up, lower a value, or an out raise one, on any season', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const obs = season(8 + (seed % 20), seed)
      for (const k of [0, ...K_CANDIDATES, 1e6]) expect(violations(blendAt(obs, k)), `seed ${seed}, k ${k}`).toEqual([])
      const { cells } = smoothRunExpectancy(obs, counts(obs), DIST_MAX)
      expect(violations(cells.map(c => c.re))).toEqual([])
    }
  })

  it('keeps a busy cell at its own average', () => {
    const obs = season(30, 3)
    const { cells, k } = smoothRunExpectancy(obs, counts(obs), DIST_MAX)
    const n = obs.filter(o => o.state === 0).length
    expect(n).toBeGreaterThan(300)
    // Weighted n : k against the model, so the most it can move is k / (n + k) of the gap.
    const gap = Math.abs((cells[0].model ?? 0) - (cells[0].raw ?? 0))
    expect(Math.abs((cells[0].re ?? 0) - (cells[0].raw ?? 0))).toBeLessThanOrEqual(gap * k / (n + k) + 1e-9)
  })

  it('gives every reader the same table', () => {
    const obs = season(20, 11)
    const a = smoothRunExpectancy(obs, counts(obs), DIST_MAX)
    const b = smoothRunExpectancy([...obs], counts(obs), DIST_MAX)
    expect(b).toEqual(a)
  })

  it('blends each distribution into a whole', () => {
    const obs = season(20, 5)
    for (const c of smoothRunExpectancy(obs, counts(obs), DIST_MAX).cells) {
      if (!c.probs) continue
      expect(c.probs.reduce((s, p) => s + p, 0)).toBeCloseTo(1, 9)
      expect(Math.min(...c.probs)).toBeGreaterThanOrEqual(0)
    }
  })
})

describe('choosing k', () => {
  it('uses the default until there are enough games to leave one out', () => {
    expect(chooseK(season(3, 1))).toBe(DEFAULT_K)
  })

  it('picks one of its candidates from the season itself', () => {
    expect(K_CANDIDATES).toContain(chooseK(season(30, 2)))
  })
})

describe('the monotone fit', () => {
  it('pools a pair out of order at their weighted mean and leaves the rest alone', () => {
    const v: (number | null)[] = new Array(STATES).fill(null)
    v[4] = 2.3   // runner on 3rd, nobody out
    v[5] = 2.0   // 1st and 3rd, nobody out: should be worth at least as much
    const w = new Array(STATES).fill(0)
    w[4] = 10; w[5] = 30
    const out = monotone(v, w)
    expect(out[4]).toBeCloseTo((2.3 * 10 + 2.0 * 30) / 40, 9)
    expect(out[5]).toBeCloseTo(out[4]!, 9)
    expect(out[0]).toBeNull()
  })
})
