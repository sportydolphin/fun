import { endsInCalledThirdStrike, parsePlay } from './playByPlay'
import type { LinkedPitch } from './pitchLinks'
import type { WpblGamePlay } from '../types'

// A game's at-bats with every pitch the scorer logged and the radar's reading of it where there is
// one, for Pitch Data's location chart. The scorer's letter is always the call.

export interface AtBatPitch { n: number; code: string; calledThird: boolean; tracked: LinkedPitch | null }

export interface AtBat {
  sequence: number
  inning: number
  half: WpblGamePlay['half']
  batterId: string | null
  batter: string
  pitcher: string
  /** What happened, as the play-by-play says it: "walked", "singled to left field". */
  result: string
  pitches: AtBatPitch[]
}

/** Every at-bat with at least one pitch the radar placed. A play with no letters (a steal, a
 *  substitution) is not an at-bat, and one the radar missed has nothing to draw. */
export function gameAtBats(plays: readonly WpblGamePlay[], tracked: ReadonlyMap<number, LinkedPitch[]>): AtBat[] {
  return plays.flatMap(p => {
    const seq = p.pitch_sequence ?? '', readings = tracked.get(p.sequence) ?? []
    if (!seq || !p.batter_name || !p.pitcher_name || !readings.some(isLocated)) return []
    const byIndex = new Map(readings.map(r => [r.index, r]))
    const third = endsInCalledThirdStrike(p.narrative, seq)
    return [{
      sequence: p.sequence, inning: p.inning, half: p.half, batterId: p.batter_id,
      batter: p.batter_name, pitcher: p.pitcher_name, result: parsePlay(p.narrative, p.batter_name).what,
      pitches: [...seq].map((code, i) => ({
        n: i + 1, code, calledThird: third && i === seq.length - 1, tracked: byIndex.get(i + 1) ?? null,
      })),
    }]
  })
}

export const isLocated = (p: LinkedPitch | null): p is LinkedPitch & { side: number; height: number } =>
  p?.side != null && p.height != null

/** The pitchers in `atBats`, in the order each first appears. */
export const atBatPitchers = (atBats: readonly AtBat[]): string[] => [...new Set(atBats.map(a => a.pitcher))]

/** How many of each call, most first, over the pitches of `atBats`. Foul tips and swinging strikes
 *  stay apart, as the scorer logged them. */
export function callCounts(atBats: readonly AtBat[]): { code: string; n: number }[] {
  const m = new Map<string, number>()
  for (const a of atBats) for (const p of a.pitches) m.set(p.code, (m.get(p.code) ?? 0) + 1)
  return [...m].map(([code, n]) => ({ code, n })).sort((a, b) => b.n - a.n || a.code.localeCompare(b.code))
}
