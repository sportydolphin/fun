import { chromePx } from './scale'

// The Home page's column, shared by both sections so a section switch on the toolbar lands on a
// page with the same edges. Until Oct 2026 MLB's Home was 1372px (980 drawn under the old
// `zoom: 1.4`) and WPBL's 1260, so the cards jumped 56px each side on every switch, and on a tablet
// the two phone columns were 640 and 720.
//
// Raw px with a viewport cap, like the rest of WPBL's breakout widths (src/wpbl/layoutWidths.ts):
// a cap on a wide layout rather than structure inside it. A Home this wide breaks out of the shell's
// padding, so the column is centered on its parent (a transform on WPBL, a margin on MLB) rather than
// capped.
//
// THE GUTTER IS THE TOOLBAR'S. Under the cap the column is the viewport less the scrollbar
// (`--sd-scrollbar-w`, lib/scrollbarWidth.ts: `100vw` counts a classic one) and less
// `--sd-page-gutter` on each side (styles.css): from `sm` the toolbar's own side padding, so the
// page's left edge and the logo's are one line; on a phone the 12px it always was. It was a flat
// 12px everywhere, which put the Stats heading about 20px left of the logo, and 4.5px from the
// window's edge on Windows (Nov 7, 2026 audit).
export const VIEWPORT_COLUMN = 'calc(100vw - var(--sd-scrollbar-w, 0px) - 2 * var(--sd-page-gutter, 12px))'

/** Home's column above a phone: the scoreboard, the cards and everything between. */
export const HOME_W = `min(1260px, ${VIEWPORT_COLUMN})`

/** The column below `md`, for both sections: WPBL's whole section is built on 720. */
export const PHONE_COLUMN_W = 720

/** Both Stats tabs above a phone: wider than the page column. MLB's three boards since Oct 9, 2026,
 *  when the two tabs were 1416 and 1385 wide at 1440 and the title, tabs and cards moved 15px on a
 *  switch. Home's width since Nov 2026 (1540 before): the tables size to their columns now
 *  (SeasonTable), so the extra width was a stretched name column, and the page width jumped between
 *  Home and Stats. */
export const STATS_W = HOME_W

/**
 * A box `width` wide, centered on the column it sits in however much wider it is: the breakout.
 *
 * NEGATIVE MARGINS, NEVER `left: 50%` WITH `translateX(-50%)`. Firefox sizes the page's scrollable
 * area from where a relatively positioned box sits BEFORE its transform, so a 1260px board offset
 * half the 900px column to the right gave every Stats board, Home and Scores a 90px sideways scroll
 * at 1440 in Firefox alone (Nov 23, 2026); Chrome sizes it from where the box ends up. A margin
 * moves the box itself, so both agree, and no transformed ancestor captures what is positioned
 * inside.
 */
export const breakoutSx = (width: string) => {
  const side = `calc((100% - ${width}) / 2)`
  return { width, marginLeft: side, marginRight: side }
}

/**
 * THE PAGE'S FRAME: every page above a phone has these two edges, so the title stays put from one page
 * to the next. Until Dec 22, 2026 each page centered a column of its own width, and at 1440 the title
 * started at 50, 90, 188, 200, 270, 390 or 400px depending on the page.
 *
 * A page with less to show keeps the frame and caps its CONTENT, from the left (`measure` on
 * StandalonePage, TEXT_COLUMN here). It never narrows the frame.
 */
export const PAGE_W = HOME_W
export const pageFrameSx = {
  width: { xs: 'auto', sm: PAGE_W },
  marginLeft: { xs: 0, sm: breakoutSx(PAGE_W).marginLeft },
  marginRight: { xs: 0, sm: breakoutSx(PAGE_W).marginRight },
} as const

/**
 * The page column the Stats boards that are prose and lists sit in, and the wider measure the
 * ones that can use a second column take on a large desktop.
 *
 * NARROW IS NOT A DEFAULT TO BE ESCAPED, it is the right answer for one column of anything: a
 * list stretched across 1,400px puts a name at one edge and its number at the other and stops
 * being a row. What a wide screen buys is a SECOND column, not a longer one, so the wide value
 * is two list measures and the gap between them rather than one long one.
 *
 * An over-generous cap is harmless: `max-width` cannot make an element wider than the box it
 * is in, so on a viewport smaller than the cap this simply means "all of it".
 */
export const BOARD_COLUMN = chromePx(720)
export const BOARD_COLUMN_WIDE = chromePx(1150)
/** Two columns across the frame, from the width where each still holds a stats table. What a page with
 *  two tables, or a table and its chart, spends the frame on (Standings, Teams). The width is in REM
 *  (1200px at the default): a reader with a larger browser font needs more room for the same table, and
 *  at 24px the px breakpoint still split the frame and the figures spilled out of their cells. */
export const FRAME_PAIR_MQ = '@media (min-width:75rem)'
export const FRAME_PAIR_SX = {
  display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2, alignItems: 'start',
  [FRAME_PAIR_MQ]: { gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' },
} as const
/** The measure of a page that is prose or one list: About the League, Data Sources, the glossary. */
export const TEXT_COLUMN = BOARD_COLUMN
