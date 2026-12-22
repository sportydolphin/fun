import { describe, expect, it } from 'vitest'
import { ballAt, ballPath } from '../derive/ballPath'

const ball = (spray: number | null, distance: number | null, launch: number | null = 5) => ({ spray, distance, launch })
const feet = (p: { x: number; y: number }) => Math.round(Math.hypot(p.x, p.y))
const bearing = (p: { x: number; y: number }) => Math.round(Math.atan2(p.x, p.y) * 180 / Math.PI)

describe('ballPath', () => {
  it('takes a single up the middle past the mound to the center fielder', () => {
    const p = ballPath(ball(3, 55), 'CF', 'Jua Park singled up the middle (0-0).')!
    expect(feet(p.bounce!)).toBe(55)
    expect(feet(p.end)).toBeGreaterThan(200)
    expect(bearing(p.end)).toBe(3)
    expect(p).toMatchObject({ tracked: false, radar: true })
  })

  it('takes a ground ball from its first bounce to the infielder', () => {
    const p = ballPath(ball(-20, 12, -10), 'SS', 'Elodie Ciamarro grounded out to ss (0-1 K).')!
    expect([feet(p.bounce!), feet(p.end), bearing(p.end)]).toEqual([12, 165, -20])
  })

  it('ends a fly ball where the radar saw it land, over the words when the two disagree', () => {
    expect(ballPath(ball(2, 256, 41), 'RF', 'Amanda Gianelloni flied out to rf, sacrifice fly, RBI (0-1 F).'))
      .toMatchObject({ bounce: null, tracked: true, radar: true })
    expect(bearing(ballPath(ball(2, 256, 41), 'RF', 'Amanda Gianelloni flied out to rf (0-1 F).')!.end)).toBe(2)
  })

  it('stops a liner at the infielder who caught it, and leaves a popup where it came down', () => {
    const liner = ballPath(ball(10, 210, 12), '2B', 'Emi Saiki lined out to 2b (0-0).')!
    expect([feet(liner.end), liner.tracked]).toEqual([165, false])
    const popup = ballPath(ball(10, 176, 60), '2B', 'Emi Saiki popped up to 2b (0-0).')!
    expect([feet(popup.end), popup.bounce, popup.tracked]).toEqual([176, null, true])
  })

  it('drops a direction the fielder rules out, and says so', () => {
    const p = ballPath(ball(-165, 2, -22), '3B', 'Suzu Narasaki reached on a fielder\'s choice (2-2 BFFB); Madison Willan out at second 3b to 2b.')!
    expect(p).toMatchObject({ bounce: null, radar: false, tracked: false })
    expect(bearing(p.end)).toBe(-34)
  })

  it('draws a ball with no reading to the scorer\'s fielder', () => {
    expect(ballPath(null, 'P', 'Emi Saiki lined out to p (0-0).')).toMatchObject({ radar: false, tracked: false })
    expect(ballPath(null, null, 'Emi Saiki out on batter\'s interference.')).toBeNull()
    expect(ballPath(ball(4, 6), 'C', 'Emi Saiki fouled out to c (0-0).')).toBeNull()
  })

  it('never ends a hit short of where it landed', () => {
    expect(feet(ballPath(ball(18, 326, 20), 'RCF', 'Maggie Foxx doubled to right center (1-1 SB).')!.end)).toBe(341)
  })
})

describe('ballPath with RetroWPBL\'s account', () => {
  it('uses where it was hit over a fielder\'s usual depth, and never over a landing the radar followed', () => {
    const deep = { type: 'F' as const, location: '7D' }
    expect(ballPath(null, 'LF', 'Emi Saiki flied out to lf (0-0).', deep)).toMatchObject({ tracked: false, radar: false })
    expect(feet(ballPath(null, 'LF', 'Emi Saiki flied out to lf (0-0).', deep)!.end)).toBe(305)
    expect(feet(ballPath(ball(-30, 280, 40), 'LF', 'Emi Saiki flied out to lf (0-0).', deep)!.end)).toBe(280)
  })

  it('takes the direction from it when the radar has none', () => {
    expect(bearing(ballPath(null, 'SS', 'Emi Saiki grounded out to ss (0-0).', { type: 'G', location: '6M' })!.end)).toBe(-4)
    // Through the hole, on its way to the left fielder.
    expect(feet(ballPath(null, 'LF', 'Emi Saiki singled to left field (0-0).', { type: 'G', location: '56' })!.end)).toBe(217)
  })

  it('leaves a dropped popup where it came down', () => {
    expect(ballPath(ball(12, 140, 60), '2B', 'Emi Saiki reached first on a dropped fly by 2b (0-0).', { type: 'P', location: null }))
      .toMatchObject({ bounce: null, tracked: true })
  })
})

describe('ballAt', () => {
  it('starts at the plate, passes the bounce and ends at the end', () => {
    const p = ballPath(ball(0, 100), 'CF', 'Jua Park singled up the middle (0-0).')!
    expect(feet(ballAt(p, 1, 0))).toBe(0)
    expect(ballAt(p, 1, 0.1).air).toBeLessThan(1)
    expect(ballAt(p, 1, 0.99).air).toBe(1)
    expect(feet(ballAt(p, 1, 1))).toBe(feet(p.end))
  })
})
