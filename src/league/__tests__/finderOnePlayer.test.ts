import { describe, it, expect } from 'vitest'
import { finderOnePlayer, finderSumsText } from '../finder'

// One player asked about: the board names them, leads each row with its result, and says their
// line for the question where the "most" card was (roadmap 13g E, Dec 8, 2026).
describe('finderOnePlayer', () => {
  it('is the batter of a matchup on Hitting and the pitcher on Pitching', () => {
    const q = { per: 'pa' as const, batterId: 'b', pitcherId: 'p' }
    expect(finderOnePlayer('hitting', q)).toBe('b')
    expect(finderOnePlayer('pitching', q)).toBe('p')
  })

  it('is no one when only the other side of the matchup is set', () => {
    // Every batter one pitcher faced is many rows of many names.
    expect(finderOnePlayer('hitting', { per: 'pa', pitcherId: 'p' })).toBeNull()
  })

  it('is the picked player at a game, and no one over a season', () => {
    expect(finderOnePlayer('hitting', { per: 'game', playerId: 'x' })).toBe('x')
    expect(finderOnePlayer('hitting', { per: 'season', playerId: 'x' })).toBeNull()
  })
})

describe('finderSumsText', () => {
  it("reads a matchup's plate appearances as a box score line", () => {
    expect(finderSumsText('hitting', 'pa', 6, { h: 0, ab: 4, bb: 2, hr: 0, so: 0 })).toBe('6 PA · 0-for-4 · 2 BB')
  })

  it("leads a batter's games with the count of games", () => {
    expect(finderSumsText('hitting', 'game', 3, { pa: 13, ab: 11, h: 5, hr: 1, bb: 2, so: 3 })).toBe('3 G · 13 PA · 5-for-11 · 1 HR · 2 BB · 3 K')
  })

  it("reads a pitcher's games in innings, runs and strikeouts", () => {
    expect(finderSumsText('pitching', 'game', 2, { ip: 37, er: 2, so: 9, bb: 0, h: 6, hr: 0 })).toBe('2 G · 12.1 IP · 2 ER · 9 K')
  })

  it('says nothing without a line to read', () => {
    expect(finderSumsText('hitting', 'pa', 4, undefined)).toBeNull()
    expect(finderSumsText('hitting', 'season', 4, { h: 1, ab: 2 })).toBeNull()
  })
})
