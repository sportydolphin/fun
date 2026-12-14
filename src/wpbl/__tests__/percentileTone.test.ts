import { describe, it, expect } from 'vitest'
import { contrastRatio } from '../../lib/contrast'
import { percentileTone } from '../player/percentileTone'

const rgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
// The page and the lifted sheet in each theme (contrast.ts's EDGE_SURFACES).
const SURFACES = { light: ['#f6f7f9', '#ffffff'], dark: ['#0f1115', '#191b1f'] } as const

describe('percentileTone', () => {
  it('keeps every circle 3:1 against the card and its number 4.5:1 on it, in both themes', () => {
    for (const isDark of [false, true]) {
      for (let p = 0; p <= 100; p++) {
        const { fill, ink } = percentileTone(p, isDark)
        for (const bg of SURFACES[isDark ? 'dark' : 'light']) {
          expect(contrastRatio(rgb(fill), rgb(bg)), `${p} on ${bg}`).toBeGreaterThanOrEqual(3)
        }
        expect(contrastRatio(rgb(fill), rgb(ink)), `${p} ink`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('numbers every circle in white, so the strong colors sit at the ends in both themes', () => {
    for (const isDark of [false, true]) {
      for (let p = 0; p <= 100; p += 5) expect(percentileTone(p, isDark).ink, `${p} ${isDark}`).toBe('#ffffff')
    }
  })

  it('runs blue at the bottom to red at the top', () => {
    for (const isDark of [false, true]) {
      const [lo, hi] = [rgb(percentileTone(0, isDark).fill), rgb(percentileTone(100, isDark).fill)]
      expect(lo[2]).toBeGreaterThan(lo[0])
      expect(hi[0]).toBeGreaterThan(hi[2])
    }
  })
})
