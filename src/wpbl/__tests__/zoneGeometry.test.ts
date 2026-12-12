import { describe, it, expect } from 'vitest'
import { strikeZone, toZoneHeight, ZONE_BOT, ZONE_TOP, ZONE_HALF, BALL_RADIUS, PLATE_HALF } from '../zoneGeometry'
import { batterZone } from '../derive/umpireCalls'

describe("each batter's own zone", () => {
  it('is the umpire board\'s zone, a ball wider on every edge', () => {
    for (const h of [60, 66, 70]) {
      const z = strikeZone(h), b = batterZone(h)
      expect(z.bottom).toBeCloseTo(b.bottom - BALL_RADIUS)
      expect(z.top).toBeCloseTo(b.top + BALL_RADIUS)
      expect(z.half).toBeCloseTo(PLATE_HALF + BALL_RADIUS)
    }
  })

  it("draws the 5'6\" batter's box, and an unknown height is 5'6\"", () => {
    expect(strikeZone(null)).toEqual(strikeZone(66))
    expect(ZONE_BOT).toBeCloseTo(strikeZone(66).bottom)
    expect(ZONE_TOP).toBeCloseTo(strikeZone(66).top)
    expect(ZONE_HALF).toBeCloseTo(0.83, 2)
  })

  it("moves a pitch onto the box from its batter's zone, edges to edges", () => {
    const short = strikeZone(60)
    expect(toZoneHeight(short.top, 60)).toBeCloseTo(ZONE_TOP)
    expect(toZoneHeight(short.bottom, 60)).toBeCloseTo(ZONE_BOT)
    // A pitch at 3.0 feet is above a 5'0" batter's zone but inside a 5'6" batter's.
    expect(toZoneHeight(3.0, 60)).toBeGreaterThan(ZONE_TOP)
    expect(toZoneHeight(3.0, 66)).toBeCloseTo(3.0)
  })
})
