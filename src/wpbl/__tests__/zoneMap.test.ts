import { describe, expect, it } from 'vitest'
import { hitterZoneMaps, gridPoint, zoneNumber, ZONE_FRAME, ZONE_SPOTS, type ZonePitchInput } from '../derive/zoneMap'
import { zoneOf } from '../derive/pitchExplorer'

// A seeded spread of pitches over the plate, so a test's numbers do not move run to run.
function rng(seed: number) {
  let s = seed >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32 }
}

function pitches(batter: string, side: 'L' | 'R', n: number, seed: number, opts: {
  swing?: (x: number, y: number) => boolean
  exit?: (x: number, y: number) => number
} = {}): ZonePitchInput[] {
  const r = rng(seed)
  return Array.from({ length: n }, (_, i) => {
    const x = -1.4 + r() * 2.8, y = 1.0 + r() * 2.8
    const swung = opts.swing ? opts.swing(x, y) : r() < 0.5
    const inPlay = swung && i % 2 === 0
    return {
      id: `${batter}-${i}`, batterId: batter, batterSide: side, side: x, height: y,
      call: inPlay ? 'inplay' : swung ? 'foul' : 'ball',
      exitSpeed: inPlay ? (opts.exit ? opts.exit(x, y) : 70) : null,
    }
  })
}

describe('zoneNumber', () => {
  it('numbers every spot as zoneOf does', () => {
    for (let j = 0; j < ZONE_FRAME.ny; j++) for (let i = 0; i < ZONE_FRAME.nx; i++) {
      const [x, y] = gridPoint(i, j)
      expect(zoneNumber(x, y)).toBe(zoneOf(x, y))
    }
    for (const s of ZONE_SPOTS) expect(zoneNumber(s.x, s.y)).toBe(s.zone)
  })
})

describe('hitterZoneMaps', () => {
  const league = [
    ...Array.from({ length: 12 }, (_, b) => pitches(`r${b}`, 'R', 200, b + 1)).flat(),
    ...Array.from({ length: 4 }, (_, b) => pitches(`l${b}`, 'L', 200, b + 100)).flat(),
  ]

  it('draws a stat only at its floor', () => {
    const maps = hitterZoneMaps([...league, ...pitches('thin', 'R', 60, 7)])
    expect(maps.get('thin')).toBeUndefined()
    const r0 = maps.get('r0')!
    expect(r0.stats.swing?.n).toBe(200)
    // 200 pitches, half swung, half of those in play: about 50 balls, past the 26-ball floor.
    expect(r0.stats.hardHit).toBeDefined()
    expect(r0.stats.swing!.est).toHaveLength(ZONE_FRAME.nx * ZONE_FRAME.ny)
    expect(r0.stats.swing!.spots).toHaveLength(13)
    // Every zone's count and sum add back up to the hitter's whole line.
    const total = r0.stats.swing!.spots.reduce((a, s) => ({ n: a.n + s.n, sum: a.sum + s.sum! }), { n: 0, sum: 0 })
    expect(total.n).toBe(200)
    expect(total.sum / total.n).toBeCloseTo(r0.stats.swing!.mean, 2)
  })

  it('draws a switch hitter on the side they stood in most, against that side', () => {
    const maps = hitterZoneMaps([...league, ...pitches('sw', 'L', 180, 11), ...pitches('sw', 'R', 40, 12)])
    const sw = maps.get('sw')!
    expect(sw.side).toBe('L')
    expect(sw.stats.swing!.n).toBe(180)
  })

  it('finds a hitter who swings at everything up and nothing down, and stays near the league where they saw nothing', () => {
    const high = pitches('high', 'R', 300, 42, { swing: (_x, y) => y > 2.4 })
    const s = hitterZoneMaps([...league, ...high]).get('high')!.stats.swing!
    const at = (x: number, y: number) => {
      let best = 0, d = Infinity
      for (let n = 0; n < s.est.length; n++) {
        const [gx, gy] = gridPoint(n % ZONE_FRAME.nx, Math.floor(n / ZONE_FRAME.nx))
        const dd = (gx - x) ** 2 + (gy - y) ** 2
        if (dd < d) { d = dd; best = n }
      }
      return best
    }
    const up = at(0, 3.4), down = at(0, 1.4)
    expect(s.est[up] - s.lg[up]).toBeGreaterThan(0.2)
    expect(s.est[down] - s.lg[down]).toBeLessThan(-0.2)
    // The far corner, beyond where any pitch came: the hitter's weight there is small and the map
    // is the league's, give or take.
    const corner = 0
    expect(s.near[corner]).toBeLessThan(s.near[up])
    expect(Math.abs(s.est[corner] - s.lg[corner])).toBeLessThan(Math.abs(s.est[up] - s.lg[up]))
    // The color scale reaches past a typical gap and is the same for every hitter.
    expect(s.cap.league).toBeGreaterThan(0)
  })

  it('keeps every share between 0 and 1', () => {
    const maps = hitterZoneMaps([...league, ...pitches('hard', 'R', 300, 9, { exit: () => 95 })])
    const h = maps.get('hard')!.stats.hardHit!
    expect(h.mean).toBe(1)
    for (const v of h.est) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1) }
  })
})
