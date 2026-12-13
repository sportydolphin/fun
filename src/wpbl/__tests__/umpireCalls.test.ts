import { describe, it, expect } from 'vitest'
import {
  batterZone, gradeCall, callTotals, umpireLines, scoreCalls, heightsByFeedId, BALL_RADIUS, CALL_ALLOWANCE, DEFAULT_HEIGHT_IN,
} from '../derive/umpireCalls'

// Calls graded against each batter's zone (Dec 11, 2026): ABS's 27% and 53.5% of height, the ball's
// radius on every edge, and two inches either side that never count against the umpire.

describe('a batter zone', () => {
  it('scales with height and falls back to 5\' 6"', () => {
    expect(batterZone(72).bottom).toBeCloseTo(1.62)
    expect(batterZone(72).top).toBeCloseTo(3.21)
    expect(batterZone(null)).toEqual(batterZone(DEFAULT_HEIGHT_IN))
  })
})

describe('a call', () => {
  const edge = 17 / 24 + BALL_RADIUS
  it('gives the umpire the two inches either side of the edge', () => {
    expect(gradeCall({ code: 'K', side: edge + CALL_ALLOWANCE - 0.01, height: 2.5 }, 66).ok).toBe(true)
    expect(gradeCall({ code: 'K', side: edge + CALL_ALLOWANCE + 0.01, height: 2.5 }, 66)).toEqual({ ok: false, kind: 'strike', edge: 'wide' })
    expect(gradeCall({ code: 'B', side: edge - CALL_ALLOWANCE + 0.01, height: 2.5 }, 66).ok).toBe(true)
    expect(gradeCall({ code: 'B', side: 0, height: 2.5 }, 66)).toEqual({ ok: false, kind: 'ball' })
  })
  it('judges height against the batter, so a pitch can be high on one and fine on another', () => {
    const pitch = { code: 'K' as const, side: 0, height: 3.3 }
    expect(gradeCall(pitch, 62)).toEqual({ ok: false, kind: 'strike', edge: 'high' })
    expect(gradeCall(pitch, 72).ok).toBe(true)
    expect(gradeCall({ code: 'K', side: 0, height: 0.9 }, 66)).toEqual({ ok: false, kind: 'strike', edge: 'low' })
  })
})

describe('the totals', () => {
  const heightOf = heightsByFeedId([{ api_id: 'new', api_ids: ['old', 'new'], height_in: 62 }])
  it('finds a height under any feed id the player has held', () => {
    expect(heightOf('old')).toBe(62)
    expect(heightOf('x')).toBeNull()
  })
  it('sums one umpire\'s games, most correct first, and skips a game with no plate umpire', () => {
    const p = (game_id: string, code: 'K' | 'B', side: number) => ({ game_id, code, batter_id: 'old', side, height: 2.2 })
    const pitches = [p('g1', 'K', 0), p('g1', 'K', 2), p('g2', 'B', 2), p('g3', 'K', 2)]
    const lines = umpireLines(scoreCalls(pitches, new Map([['g1', 'Wide'], ['g2', 'Even']]), heightOf), heightOf)
    expect(lines.map(l => [l.umpire, l.calls, l.correct, l.wide])).toEqual([['Even', 1, 1, 0], ['Wide', 2, 1, 1]])
    expect(callTotals(pitches, heightOf).measured).toBe(4)
  })
})
