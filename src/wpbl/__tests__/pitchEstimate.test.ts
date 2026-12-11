import { describe, it, expect } from 'vitest'
import { estimatePitchTypes, gravityDrop, inducedBreak, ESTIMATE_MIN_TYPED } from '../pitchEstimate'

// Six of 2026's games came with no pitch types at all, so a pitcher who threw one showed a third
// of the pitches as "Other". These pin when a type is estimated, and when it is left alone.

const p = (pitch_type: string | null, release_speed: number, spin: number, hbreak: number, vbreak: number) =>
  ({ pitch_type, release_speed, spin, hbreak, vbreak })

const fastballs = Array.from({ length: 15 }, (_, i) => p('Fastball', 70 + (i % 3), 1900 + i * 10, 6, -44))
const curves = Array.from({ length: 15 }, (_, i) => p('Curveball', 60 + (i % 3), 2300 + i * 10, -12, -84))

describe('estimated pitch types', () => {
  it('gives an untyped pitch the type of the typed pitches it resembles, and marks it', () => {
    const out = estimatePitchTypes([...fastballs, ...curves, p(null, 71, 1950, 5, -45), p('Undefined', 61, 2350, -11, -83)])
    expect(out.slice(-2).map(r => [r.pitch_type, r.estimated])).toEqual([['Fastball', true], ['Curveball', true]])
    expect(out.slice(0, -2).every(r => !r.estimated)).toBe(true)
  })

  it('leaves a pitcher with too few typed pitches alone', () => {
    const few = [...fastballs.slice(0, ESTIMATE_MIN_TYPED - 1), p(null, 71, 1950, 5, -45)]
    expect(estimatePitchTypes(few)[few.length - 1]).toMatchObject({ pitch_type: null, estimated: false })
  })

  it('leaves a pitch the neighbors do not agree on untyped', () => {
    // The radar typed the same pitch both ways, four and four: its nearest seven cannot reach five.
    const mixed = [...Array(4).fill(p('Slider', 64, 2200, -8, -70)), ...Array(4).fill(p('Curveball', 64, 2200, -8, -70))]
    const out = estimatePitchTypes([...fastballs, ...curves, ...mixed, p(null, 64, 2200, -8, -70)])
    expect(out[out.length - 1].estimated).toBe(false)
  })

  it('leaves a pitch missing a reading untyped', () => {
    const out = estimatePitchTypes([...fastballs, ...curves, { pitch_type: null, release_speed: 71, spin: null, hbreak: 5, vbreak: -45 }])
    expect(out[out.length - 1].estimated).toBe(false)
  })
})

describe('induced break', () => {
  it("takes gravity's drop back out, more of it for a slower pitch", () => {
    expect(gravityDrop(70, 5.5)!).toBeGreaterThan(55)
    expect(gravityDrop(60, 5.5)!).toBeGreaterThan(gravityDrop(70, 5.5)!)
    expect(gravityDrop(null, 5.5)).toBeNull()
  })

  it('reads a 2026 fastball as rising and a curveball as not', () => {
    // The league's averages: fastballs -44.8 inches of total break at 70 mph, curveballs -83.5 at 61.
    expect(inducedBreak(-44.8, 70.1, 5.37)!).toBeGreaterThan(10)
    expect(inducedBreak(-83.5, 61, 5)!).toBeLessThan(5)
  })

  it('assumes a typical release point when the extension is missing or a misread', () => {
    expect(gravityDrop(70, null)).toBe(gravityDrop(70, 5.5))
    expect(gravityDrop(70, 40)).toBe(gravityDrop(70, 5.5))
  })
})
