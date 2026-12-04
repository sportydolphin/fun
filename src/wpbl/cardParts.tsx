import { useDark } from '../ui/useDark'
import { wpblAccentFg } from './constants'
// The heading and show-more are shared with MLB's player page since Oct 2026 and live in
// src/ui/cardBase.tsx, apart from the card, because Home uses them too (Dec 2, 2026).
export { SectionHead, ShowMoreButton, SECTION_CAPTION_SX } from '../ui/cardBase'

// The three pieces every block on the player card shares: its heading, its show-more control,
// and the color a good number is drawn in.
//
// ONE DEFINITION EACH, because the card grew them one block at a time. By Sep 28, 2026 it had
// five heading styles (three sizes, two weights, two grays), two show-more buttons (a centered
// uppercase one in the team's color under the tables, a left-aligned gray sentence under the
// reading list), and a good rank drawn in the team's color a few pixels above bars where blue
// meant "better than the league". Each was reasonable on its own; together they made a card of
// correct numbers read as confused. Separate files draw parts of the card (the pitch profile,
// the reading list, the gallery), which is how they drifted, so the parts live here.

/**
 * The color of a good number on the card: a top-five rank, a best game, a rate better than the
 * league. The section's own blue, NEVER the team's color.
 *
 * The team's color is the band, the portrait and the controls. Spent on data it meant three
 * different things depending on which team a player was on: San Francisco's is red, so a
 * pitcher's 4th-of-21 strike rate was red directly above a legend saying warm colors are worse
 * than the league. A verdict cannot depend on the jersey. Weight carries the emphasis alongside
 * the color, so it survives a reader who cannot see the hue.
 */
export function useRankInk(): string {
  return wpblAccentFg(useDark())
}
