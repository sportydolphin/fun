import { describe, expect, it } from 'vitest'
import { wpblSearchedProps } from '../searchAnalytics'

describe('wpblSearchedProps', () => {
  it('keeps the typed text only when the box had no answer', () => {
    expect(wpblSearchedProps('zzyzx', 0, 0, false)).toEqual({ length: 5, players: 0, teams: 0, finder: 0, leaders: 0, compare: 0, q: 'zzyzx' })
    expect(wpblSearchedProps('whit', 2, 0, true)).toEqual({ length: 4, players: 2, teams: 0, finder: 0, leaders: 0, compare: 0 })
  })

  // Dec 21, 2026: "exit velocity" was answered by the TrackMan rows and logged as a miss, since none of
  // the counts here know of them.
  it('takes the box at its word when none of its own counts saw the answer', () => {
    expect(wpblSearchedProps('exit velocity', 0, 0, true)).not.toHaveProperty('q')
  })

  it('counts the Find readings, rankings and pairs', () => {
    expect(wpblSearchedProps('5 strikeouts no walks', 0, 0, true).finder).toBe(2)
    expect(wpblSearchedProps('most strikeouts', 0, 0, true).leaders).toBeGreaterThan(0)
    expect(wpblSearchedProps('whitmore vs ibarra', 0, 0, true).compare).toBe(1)
  })

  it('caps the stored text at 40 characters', () => {
    expect(String(wpblSearchedProps('x'.repeat(60), 0, 0, false).q)).toHaveLength(40)
  })
})
