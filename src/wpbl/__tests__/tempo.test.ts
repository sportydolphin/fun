import { describe, expect, it } from 'vitest'
import { median, pitcherTempo, tempoGaps, tempoMinGaps, type TempoPitch, type TempoPlay } from '../derive/tempo'

const at = (s: number) => new Date(Date.UTC(2026, 7, 1, 0, 0, s)).toISOString()
const pitch = (s: number, over: Partial<TempoPitch> = {}): TempoPitch => ({
  game_id: 'g', pitcherId: 'p', batterId: 'b', at: at(s), call: 'ball', intentional: false, speed: 60, playSequence: 1, ...over,
})
const plays: TempoPlay[] = [
  { game_id: 'g', sequence: 1, first_base: '', second_base: '', third_base: '' },
  { game_id: 'g', sequence: 2, first_base: 'Val Perez', second_base: '', third_base: '' },
]

describe('pitcherTempo', () => {
  it('times same-batter gaps, split by the bases before the play', () => {
    const t = pitcherTempo([pitch(0), pitch(15), pitch(100, { playSequence: 2 }), pitch(120, { playSequence: 2 })], plays)
    // The 85 s gap from 15 to 100 is past the cap; the rest are timed by their play's bases.
    expect(t.get('p')).toEqual({ empty: [15], on: [20] })
  })

  it('skips a gap after a foul or an unknown call', () => {
    const t = pitcherTempo([pitch(0, { call: 'foul' }), pitch(20), pitch(40, { call: null }), pitch(55)], plays)
    expect(t.get('p')).toEqual({ empty: [20], on: [] })
  })

  it('skips intentional balls, unread pitches, unlinked pitches and a new batter or pitcher', () => {
    const t = pitcherTempo([
      pitch(0), pitch(6, { intentional: true }), pitch(12), pitch(25, { speed: null }), pitch(40),
      pitch(55, { playSequence: null }), pitch(70), pitch(85, { batterId: 'c' }), pitch(100, { batterId: 'c', pitcherId: 'q' }),
    ], plays)
    // 40 after the unread 25 is timed (only the later pitch needs a reading and a play), and so
    // is 70 after the unlinked 55.
    expect(t.get('p')).toEqual({ empty: [15, 15], on: [] })
    expect(t.has('q')).toBe(false)
  })

  it('keys by the caller\'s key, still needing one pitcher on both ends', () => {
    const t = pitcherTempo([pitch(0), pitch(16), pitch(30, { pitcherId: 'q' })], plays, () => 'nyc')
    expect(t.get('nyc')).toEqual({ empty: [16], on: [] })
  })
})

describe('median and gates', () => {
  it('takes the middle value', () => {
    expect(median([])).toBeNull()
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 3, 2])).toBe(2.5)
  })
  it('asks more of runners on, and holds a short slice at the floor', () => {
    expect(tempoMinGaps('empty', 30)).toBe(21)
    expect(tempoMinGaps('on', 30)).toBe(36)
    expect(tempoMinGaps('empty', 10)).toBe(20)
  })
})

describe('tempoGaps', () => {
  it('keeps each timed gap with the pitch that ended it, for Bests', () => {
    const p2 = pitch(15), p4 = pitch(120, { playSequence: 2 })
    const gaps = tempoGaps([pitch(0), p2, pitch(100, { playSequence: 2 }), p4], plays)
    expect(gaps).toEqual([{ pitch: p2, gap: 15, on: false }, { pitch: p4, gap: 20, on: true }])
  })
})
