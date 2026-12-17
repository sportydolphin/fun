// WPBL's rainbow: the league switch's fill until Dec 16, 2026, and since then the lit tab's stripe
// and the phone bar's ring, when the switch left WPBL pages and took the site's one bit of color
// with it. Text on it is dark (#111), and each stop clears 4.5:1 against that: Apple's indigo
// #5856d6 was the one that did not (3.3:1), so it is lifted to #8a88ff. index.html's static copy
// of the bar repeats this gradient; change both.
//
// STILL, NOT PANNING. It panned on a 4s loop while it was the switch's fill; under a tab it was
// motion on every page that meant nothing. The gradient is pinned to the whole row of tabs instead
// and each indicator is a window onto it, so it moves only when the indicator does, and a tab's
// color says where along the row it sits. TWICE ACROSS THE ROW (RAINBOW_REPEATS), so a move of one
// tab passes through more colors than one copy stretched wide gave it. Each copy ends on the red it
// starts with, so the two meet without a seam: violet ran straight into red there. Looped rather than
// mirrored, so no two tabs share a color.
export const RAINBOW = 'linear-gradient(90deg, #ff3b30, #ff9500, #ffcc00, #34c759, #007aff, #8a88ff, #af52de, #ff3b30)'
export const RAINBOW_REPEATS = 2

/** The rainbow on a light bar. The bright one is a fill behind dark text, which is where it was
 *  measured; as a 3px line on white its yellow was 1.5:1 and its orange and green 2.2:1, so the
 *  stripe faded out on Standings and Stats. These are the same hues deepened (Apple's
 *  increased-contrast set, the yellow taken to ochre), each 4:1 or better on white and on the
 *  light page. Dark keeps RAINBOW: every stop there is 4.5:1 or better. */
export const RAINBOW_LIGHT = 'linear-gradient(90deg, #d70015, #c93400, #a05a00, #248a3d, #0040dd, #5e5ce6, #8944ab, #d70015)'

/** The rainbow for a line or ring on the current theme's surface (an sx value). */
export const rainbowLine = (t: { palette: { mode: 'light' | 'dark' } }) => (t.palette.mode === 'light' ? RAINBOW_LIGHT : RAINBOW)
