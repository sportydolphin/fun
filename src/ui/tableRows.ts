/**
 * ROW STRIPES, AND HOW FAR THEY RUN. One definition for every striped table in both sections.
 *
 * A stripe is a fill, and a fill that stops short of the frame around it reads as a bar floating
 * in the card rather than as the row. The Umpires tables drew theirs inside SectionCard's 16px of
 * padding, so every second row ended a gutter short of the card's border on both sides (Dec 8,
 * 2026). So a striped table bleeds out to whatever frames it: a card's inner edge, or the screen's
 * edge on a phone where the page has no frame. Its first and last cells take that distance back as
 * padding, so the text in them stays on the line of the heading above: the fills and the row rules
 * reach the edge, the words do not move.
 *
 * Eight tables striped by hand before this, each with its own `i % 2` and two flavors of bleed;
 * `src/__tests__/tableStripes.test.ts` fails a new hand-rolled one.
 */

type Space = number | { xs?: number; sm?: number; md?: number; lg?: number; xl?: number }

/** The fill on every second row: `action.hover`, which the theme draws as a low alpha so it works
 *  on any surface (ThemeContext). The first row stays on the plain ground. */
export const STRIPE_SX = { bgcolor: 'action.hover' } as const

/** The stripe for the row at index `i`, to spread into the row's `sx`. Spread anything that must
 *  win over it (a selected row, a hover) after it. */
export const rowStripe = (i: number) => (i % 2 === 1 ? STRIPE_SX : NO_STRIPE)
const NO_STRIPE = {} as const

/** The fill for a sticky cell in the row at index `i`. Rows scroll under a sticky cell, so it has
 *  to be opaque; `action.hover` alone is see-through, so the stripe is laid over the paper instead,
 *  or the sticky column reads as a separate table beside its rows. */
export const stickyCellStripe = (i: number) => ({
  bgcolor: 'background.paper',
  backgroundImage: i % 2 === 1
    ? (t: { palette: { action: { hover: string } } }) => `linear-gradient(${t.palette.action.hover}, ${t.palette.action.hover})`
    : 'none',
})

const negate = (s: Space): Space =>
  typeof s === 'number' ? -s : Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v ? -v : 0]))

/**
 * For the box around a striped table (its scroller, when it scrolls sideways, so a wide table
 * scrolls to the frame rather than clipping a gutter in): pull out by `bleed`, the padding
 * between the table and its frame, and give it back as the edge cells' padding. `inset` is that
 * padding where it differs, as on the player card, which bleeds only on a phone and keeps its cells'
 * own inset from `md` up. In MUI spacing units, responsive like any `sx` value.
 *
 * The edge cells are `:first-child` and `:last-child` of the row, never `td:first-of-type`: a row
 * that opens with a `th scope="row"` has a first `td` in its SECOND column, and the Splits table
 * padded its first figure 16px off its header on a phone that way.
 */
export function edgeRowsSx(bleed: Space, inset: Space = bleed) {
  return {
    mx: negate(bleed),
    '& tr > :first-child': { pl: inset },
    '& tr > :last-child': { pr: inset },
  } as const
}
