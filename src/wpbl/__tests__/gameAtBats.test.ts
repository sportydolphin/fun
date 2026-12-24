import { describe, it, expect } from 'vitest'
import { atBatPitchers, callCounts, gameAtBats } from '../derive/gameAtBats'
import type { LinkedPitch } from '../derive/pitchLinks'
import type { WpblGamePlay } from '../types'

const play = (sequence: number, over: Partial<WpblGamePlay>): WpblGamePlay => ({
  sequence, inning: 1, half: 'top', batter_id: null, batter_name: 'Denae Benites', pitcher_name: 'Kelsie Whitmore',
  narrative: 'Denae Benites walked (3-1 BKBBB).', pitch_sequence: 'BKBBB', ...over,
}) as WpblGamePlay
const pitch = (index: number, side: number | null = 0): LinkedPitch => ({
  index, type: 'Fastball', speed: 70, side, height: 2.5, exit: null, launch: null, distance: null, at: null,
})

describe('gameAtBats', () => {
  it('keeps the scorer\'s every pitch, with the radar reading where there is one', () => {
    const [ab] = gameAtBats([play(1, {})], new Map([[1, [pitch(2)]]]))
    expect(ab.pitches.map(p => p.code).join('')).toBe('BKBBB')
    expect(ab.pitches.map(p => p.tracked != null)).toEqual([false, true, false, false, false])
    expect(ab.result).toBe('walked')
  })
  it('leaves out plays with no pitches and at-bats with none located', () => {
    const plays = [play(1, { pitch_sequence: null }), play(2, {}), play(3, {})]
    expect(gameAtBats(plays, new Map([[1, [pitch(1)]], [2, [pitch(1, null)]]]))).toEqual([])
  })
  it('lists pitchers in order of appearance and counts calls', () => {
    const plays = [play(1, {}), play(2, { pitcher_name: 'Liz Gilder', pitch_sequence: 'KP' }), play(3, {})]
    const abs = gameAtBats(plays, new Map([1, 2, 3].map(n => [n, [pitch(1)]])))
    expect(atBatPitchers(abs)).toEqual(['Kelsie Whitmore', 'Liz Gilder'])
    expect(callCounts(abs)).toEqual([{ code: 'B', n: 8 }, { code: 'K', n: 3 }, { code: 'P', n: 1 }])
  })
})
