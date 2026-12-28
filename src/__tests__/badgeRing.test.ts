import { describe, it, expect } from 'vitest'
import { badgeRing, lowResRing, LOW_RES } from '../ui/badgeRing'

describe('badgeRing', () => {
  it('keeps the ring under a seventh of a list-size badge, both sides together', () => {
    for (const size of [22, 24, 26, 28, 30, 32]) expect((2 * badgeRing(size)) / size).toBeLessThanOrEqual(0.14)
  })
  it('never drops under a pixel, and stops at 2.5', () => {
    expect([12, 14, 16, 18].map(badgeRing)).toEqual([1, 1, 1, 1.25])
    expect([40, 48, 84].map(badgeRing)).toEqual([2.5, 2.5, 2.5])
  })
  it('keeps 2px from 24 up on a screen that would round 1.5px down to one pixel', () => {
    for (const size of [24, 26, 28]) expect(lowResRing(size, badgeRing(size))).toEqual({ [LOW_RES]: { borderWidth: '2px' } })
    for (const size of [14, 18, 22, 32, 40]) expect(lowResRing(size, badgeRing(size))).toEqual({})
  })
})
