/**
 * How thick a badge's ring is, in px, from the badge's size: 1px up to 16, 1.5px at 24, 2.5px from
 * 38 up, in quarter steps. One rule for team badges and player photos, which sit in the same rows.
 *
 * It was `size / 12`, which reached the full 2.5px at 30. The ring was then heaviest for its size
 * at 24 to 30px, the sizes most lists use, and took 17% of a badge's width (Dec 27, 2026).
 */
export function badgeRing(size: number): number {
  return Math.min(2.5, Math.max(1, Math.round((size / 16) * 4) / 4))
}

/**
 * The same ring on a screen with about one device pixel to the CSS pixel, where a 1.5px border is
 * rounded DOWN to 1px while the desktop's `--app-chrome` draws the badge 25% larger: too faint to be
 * the badge's edge. From 24px up it stays 2px there. Spread after `border`, which would reset it.
 */
export function lowResRing(size: number, width: number) {
  return size >= 24 && width < 2 ? { [LOW_RES]: { borderWidth: '2px' } } : {}
}

/** 1.4 and not 1: Windows at 125% rounds 1.5px down to a single device pixel as well. */
export const LOW_RES = '@media (max-resolution: 1.4dppx)'
