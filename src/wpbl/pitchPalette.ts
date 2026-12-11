// The pitch types as every location chart names, orders and colors them: the player card's Pitch
// locations and /wpbl/pitches. One table, so a slider is the same orange on both and a type the
// card calls "Other" is "Other" in the explorer too.

import { pitchTypeKey, pitchTypeLabel } from './trackingReadings'

// The categorical slots of the dataviz reference palette, in its fixed order, one step per theme
// (validated Dec 11, 2026: CVD separation and the normal-vision floor pass in both; on white the
// light steps sit under 3:1, so every color is also named in the legend and on each panel). Until
// then this was red, blue and green, the pair a red-green colorblind reader cannot separate.
export const PITCH_COLORS: Record<string, { light: string; dark: string }> = {
  Fastball: { light: '#257de0', dark: '#338ced' },
  Slider: { light: '#f47230', dark: '#e76624' },
  Curveball: { light: '#00b894', dark: '#00a888' },
  ChangeUp: { light: '#f2a600', dark: '#d28e05' },
  Splitter: { light: '#ee7fac', dark: '#e24d8b' },
  Other: { light: '#8a8a8a', dark: '#9c9c9c' },
}

// Fixed legend/plot order regardless of how the feed happens to list them. A pitch outside it (a
// cutter, a sinker, a knuckleball: 16 of 2026's 10,849) or with no type at all is "Other".
export const TYPE_ORDER: readonly string[] = ['Fastball', 'Slider', 'Curveball', 'ChangeUp', 'Splitter', 'Other']

export function normType(t: string | null): string {
  const k = pitchTypeKey(t)
  return k && PITCH_COLORS[k] ? k : 'Other'
}

export const labelOf = (t: string) => (t === 'Other' ? 'Other' : pitchTypeLabel(t))

export const pitchColor = (t: string, mode: 'light' | 'dark'): string =>
  (PITCH_COLORS[t] ?? PITCH_COLORS.Other)[mode]

/** The same palette's slots in order, for series that are not pitch types (players, results). */
export const SERIES_COLORS: readonly { light: string; dark: string }[] = [
  PITCH_COLORS.Fastball, PITCH_COLORS.Slider, PITCH_COLORS.Curveball, PITCH_COLORS.ChangeUp, PITCH_COLORS.Splitter,
]
