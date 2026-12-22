// The widths of the WPBL surfaces, in one place. All but the player page are the site's one frame
// (PAGE_W in src/ui/layoutWidths.ts).
//
// Each was its own constant in its own file until the desktop side panel had to know them too:
// WpblApp moves the page aside for the panel only as far as the widest thing on screen leaves room
// for, and a copy of these numbers that drifted from the real ones would slide Home or the stats
// table off the left edge of the window. Raw px with a viewport cap, on purpose: these are caps on
// a wide layout rather than structure inside it (see chromePx).

import { chromePx } from '../ui/scale'
import { HOME_W, STATS_W } from '../ui/layoutWidths'

/** Home's breakout row (the scoreboard, the grid of cards and the league strip above them). The
 *  number is shared with MLB's Home, so it lives in src/ui. */
export const HOME_WIDE_W = HOME_W
/** The stats table, which takes the width so every column is visible. Shared with MLB's Stats. */
export const STATS_FULL_BLEED_W = STATS_W

export { breakoutSx } from '../ui/layoutWidths'

/** The full-page Game Center. Home's width, so the two pages a game link lands between line up. */
export const GAME_PAGE_W = HOME_W
/**
 * A player's full page: the width the desktop player dialog was measured at (the batting season
 * line is the widest block, about 666px of it), so the layout built for that dialog lands at the
 * size it was drawn for. Through `chromePx`, unlike the caps above, because this is that layout's
 * own structure rather than a cap on a wide one.
 */
export const PLAYER_PAGE_W = `min(${chromePx(880)}, calc(100vw - 24px))`
