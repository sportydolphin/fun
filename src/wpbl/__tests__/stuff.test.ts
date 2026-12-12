import { describe, it, expect } from 'vitest'
import { fitStuffModel, pitchGroupOf, stuffByPitchType, stuffTraits, type StuffPitch, type StuffTraits } from '../derive/stuff'
import { pitchWorthKey, pitchWorths } from '../derive/pitchValue'
import type { CountValue } from '../derive/countValue'
import type { PlayRunValue } from '../derive/runExpectancy'
import type { WpblRunValuePlay } from '../types'

const fastball = (speed: number, spin = 2000): StuffTraits =>
  ({ group: 'fastball', speed, spin, armBreak: 5, vbreak: -45, extension: 5, speedGap: 0 })

describe('stuffTraits', () => {
  const raw = { type: 'ChangeUp', speed: 55, spin: 1500, hbreak: 8, vbreak: -60, extension: 5 }

  it('turns the break to the arm side, so a lefty reads like a righty', () => {
    expect(stuffTraits(raw, 'R', 65)!.armBreak).toBe(8)
    expect(stuffTraits(raw, 'L', 65)!.armBreak).toBe(-8)
  })

  it("reads an offspeed pitch's gap to the pitcher's fastball, and none on a fastball", () => {
    expect(stuffTraits(raw, 'R', 65)!.speedGap).toBe(10)
    expect(stuffTraits({ ...raw, type: 'Fastball' }, 'R', 65)!.speedGap).toBe(0)
  })

  it('gives up on a missing trait, an unknown hand or an ungrouped type', () => {
    expect(stuffTraits({ ...raw, spin: null }, 'R', 65)).toBeNull()
    expect(stuffTraits(raw, null, 65)).toBeNull()
    expect(stuffTraits({ ...raw, type: 'Other' }, 'R', 65)).toBeNull()
    expect(pitchGroupOf('Slider')).toBe('breaking')
  })
})

describe('fitStuffModel', () => {
  // Fast fastballs are missed, slow ones are not: the model has to find that and nothing else.
  const training = [
    ...Array.from({ length: 40 }, (_, i) => ({ traits: fastball(70 + (i % 5) * 0.1), y: 1 })),
    ...Array.from({ length: 40 }, (_, i) => ({ traits: fastball(55 + (i % 5) * 0.1), y: 0 })),
  ]
  const model = fitStuffModel(training, { bandwidth: 0.5, prior: 5 })

  it('learns the league rate as the group average', () => {
    expect(model.league.fastball).toBeCloseTo(0.5)
  })

  it('grades a pitch by its neighbors, shrunk toward the league', () => {
    expect(model.predict(fastball(70))).toBeGreaterThan(0.85)
    expect(model.predict(fastball(55))).toBeLessThan(0.15)
  })

  it('falls back to the league rate with no neighbors at all', () => {
    expect(model.predict({ ...fastball(62), spin: 99999 })).toBeCloseTo(0.5)
  })

  it('leaves a training pitch out of its own grade', () => {
    const lone = fitStuffModel([{ traits: fastball(60), y: 1 }, { traits: fastball(80), y: 0 }], { bandwidth: 0.5, prior: 1 })
    expect(lone.predict(fastball(60), 0)).toBeLessThan(lone.predict(fastball(60)))
  })
})

describe('stuffByPitchType', () => {
  const pitch = (id: string, pitcherId: string, speed: number, call: string | null): StuffPitch =>
    ({ id, pitcherId, type: 'Fastball', speed, spin: 2000, hbreak: 5, vbreak: -45, extension: 5, call })

  it("grades the slice's pitches with a model of the whole season, counting the actual whiffs", () => {
    const season = [
      ...Array.from({ length: 20 }, (_, i) => pitch(`a${i}`, 'ace', 70, i % 2 ? 'swinging' : 'foul')),
      ...Array.from({ length: 20 }, (_, i) => pitch(`b${i}`, 'bum', 55, i % 4 ? 'inplay' : 'ball')),
    ]
    const { rows } = stuffByPitchType(season, season.slice(0, 30), () => 'R', { bandwidth: 0.5, prior: 5 })
    const ace = rows.find(r => r.pitcherId === 'ace')!, bum = rows.find(r => r.pitcherId === 'bum')!
    expect(ace.pitches).toBe(20)
    expect(ace.swings).toBe(20)
    expect(ace.whiffs).toBe(10)
    expect(bum.pitches).toBe(10)
    expect(ace.xWhiff).toBeGreaterThan(bum.xWhiff)
    expect(rows[0].pitcherId).toBe('ace')
  })
})

describe('pitchWorths', () => {
  // THE INDEX IS THE LETTER: an unknown letter takes a place in `wpbl_pitch_links.pitch_index`
  // and no price, so the pitch after it keeps its own.
  const table: CountValue[] = []
  for (let b = 0; b <= 3; b++) for (let s = 0; s <= 2; s++) {
    table.push({ count: { balls: b, strikes: s }, key: `${b}-${s}`, n: 100, per: b * 0.1 - s * 0.1, walk: 0, strikeout: 0, hit: 0, ended: 0 })
  }
  const value = {
    play: { game_id: 'g', sequence: 7, pitch_sequence: 'BXKP' } as WpblRunValuePlay,
    runs: 0, outs: 0, bases: 0, before: 1, after: 1, afterBases: 0, afterOuts: 0, fieldingTeamId: null, value: 0.5,
  } as PlayRunValue

  it('files each pitch under its letter, skipping the unknown one', () => {
    const w = pitchWorths([value], table)
    expect(w.get(pitchWorthKey('g', 7, 1))).toBeCloseTo(0.1)
    expect(w.has(pitchWorthKey('g', 7, 2))).toBe(false)
    expect(w.get(pitchWorthKey('g', 7, 3))).toBeCloseTo(-0.1)
    expect(w.get(pitchWorthKey('g', 7, 4))).toBeCloseTo(0.5)
  })
})
