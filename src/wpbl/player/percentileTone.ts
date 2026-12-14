import { edgeTone, heatCell, mixHex } from '../../lib/contrast'

// The percentile panel's scale: blue at the bottom of the league, gray at the middle, red at the
// top, with red always the good end (a percentile is already turned so 1 is the best). The number
// in the circle is white in both themes. On the dark card the stops are mid-tones, saturated at the
// ends and muted in the middle, which is the one band where a color holds 3:1 against the card and
// white 4.5:1 on it. Light pastels with dark numbers passed too, but drew the best players in the
// palest red, which read as weaker than the middle (owner, Dec 13, 2026). The light stops are darker
// only because the light card is white.

const STOPS = {
  light: ['#1f5fae', '#6b6b6b', '#b8312f'],
  dark: ['#2f6fd0', '#707070', '#c93c3c'],
} as const

/** The circle's fill and the ink of the number inside it, for a percentile from 0 to 100. The fill
 *  holds 3:1 against both of the theme's surfaces (`edgeTone`) and the ink 4.6:1 on the fill
 *  (`heatCell`), each moving the stop only as far as it must; the test pins white ink throughout. */
export function percentileTone(pct: number, isDark: boolean): { fill: string; ink: string } {
  const [lo, mid, hi] = STOPS[isDark ? 'dark' : 'light']
  const p = Math.min(100, Math.max(0, pct))
  const mixed = p < 50 ? mixHex(mid, lo, p / 50) : mixHex(hi, mid, (p - 50) / 50)
  return heatCell(edgeTone(mixed, isDark))
}
