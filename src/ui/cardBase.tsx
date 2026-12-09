// ─── The card's base: its type scale, section heading, show-more and season picker ───
//
// A file of their own, apart from playerCard.tsx, because the /wpbl first load draws them: Home's
// Watch, Reading and fan photo blocks head their sections with SectionHead, and every season tab's
// SeasonMenu is a SeasonPicker. Importing them from the card put all of its tables, the game log
// and the team band in the first load, about 7 kB brotli (Dec 2, 2026). playerCard re-exports
// them, so the card's own importers are unchanged. Keep this file free of the card's tables.

// ─── Section heading and show-more ───────────────────────────────────────────────
//
// ONE DEFINITION EACH, because the card grew them one block at a time. By Sep 28, 2026 it had
// five heading styles (three sizes, two weights, two grays), two show-more buttons (a centered
// uppercase one in the team's color under the tables, a left-aligned gray sentence under the
// reading list), and a good rank drawn in the team's color a few pixels above bars where blue
// meant "better than the league". Each was reasonable on its own; together they made a card of
// correct numbers read as confused.

import React, { createContext, useContext } from 'react'
import { Box, Typography } from '@mui/material'
import { ExpandMore } from '@mui/icons-material'
import { TAPPABLE, hoverOnly } from './interaction'
import { chromePx, typePx } from './scale'
import { ICON_SIZE, TYPE_SCALE } from './card'
import { playerPartAnchor, type PlayerPart } from '../lib/playerParts'

/** A section's label: small, uppercase, secondary. The one heading style on the card. */
export const SECTION_LABEL_SX = {
  fontSize: TYPE_SCALE.micro, fontWeight: 800, textTransform: 'uppercase', letterSpacing: typePx(0.5),
  color: 'text.secondary',
} as const

/** What sits on a section's right: its sample, its scope, or how to use it. */
export const SECTION_CAPTION_SX = {
  fontSize: TYPE_SCALE.caption, fontWeight: 700, color: 'text.disabled', fontVariantNumeric: 'tabular-nums',
} as const

/** Where a part the search scrolls to stops: clear of the pinned toolbar on a page, and a little
 *  air above the heading in a sheet, where the variable is 0. */
export const PART_SCROLL_SX = { scrollMarginTop: 'calc(var(--app-header-h, 0px) + 0.75rem)' }

/** Where a part with no heading of its own starts: a role's pane on a phone, which the pager names
 *  instead. No height, so it moves nothing. */
export function PartAnchor({ part }: { part: PlayerPart }) {
  return <Box id={playerPartAnchor(part)} aria-hidden sx={PART_SCROLL_SX} />
}

/**
 * THE HEADING LEVEL A SECTION LABEL TAKES, set by the page that draws it.
 *
 * A player page's blocks were all `<p>` until Dec 2026: the name was the h1 and the role the h2,
 * and Game log, Splits, Pitch mix and the rest were invisible to a screen reader's heading list
 * and to the jump bar (SectionJumpBar). The label is shared with Home, Reading, the rosters and a
 * dozen other pages whose outlines it would rewrite, so it is a heading only where a page says
 * which level: `3` inside a role's section, `2` for the player's own sections under them (the
 * photos, the reading). Unset, it stays a paragraph, as before.
 */
export const SectionLevelContext = createContext<2 | 3 | null>(null)

/** The tag and the jump-bar marks for a section label under the current level. `kind` is what the
 *  jump bar reads: a block inside a role, or a section of the page's own. */
export function useSectionHeading(label: React.ReactNode, jumpLabel?: string) {
  const level = useContext(SectionLevelContext)
  if (level == null) return { component: 'p' as const, mark: {} }
  const text = jumpLabel ?? (typeof label === 'string' ? label : undefined)
  return {
    component: (level === 2 ? 'h2' : 'h3') as 'h2' | 'h3',
    mark: text ? { 'data-jump': text, 'data-jump-kind': level === 2 ? 'page' : 'block' } : {},
  }
}

/** A section's plain label with no caption row, on the same terms as SectionHead's. */
export function SectionLabel({ children, sx, jumpLabel }: { children: React.ReactNode; sx?: object; jumpLabel?: string }) {
  const heading = useSectionHeading(children, jumpLabel)
  return <Typography component={heading.component} {...heading.mark} sx={sx}>{children}</Typography>
}

/**
 * A section heading: the label on the left and, optionally, a caption on the right.
 *
 * The caption wraps under the label rather than squeezing it when a phone has no room for both,
 * which is what `flexWrap` buys; a label is never ellipsized, since it is the only thing saying
 * what the numbers under it are.
 */
export function SectionHead({ title, caption, sx, part, jumpLabel }: {
  title: React.ReactNode
  caption?: React.ReactNode
  sx?: object
  /** The part of the card this heads, so the search can open the card scrolled to it. */
  part?: PlayerPart
  /** The jump bar's name for a title that is not a plain string, or too long for a chip. */
  jumpLabel?: string
}) {
  const heading = useSectionHeading(title, jumpLabel)
  return (
    <Box id={part ? playerPartAnchor(part) : undefined} {...heading.mark} sx={{
      display: 'flex', alignItems: 'baseline', justifyContent: 'space-between',
      flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.25, mb: 1, ...(part ? PART_SCROLL_SX : null), ...sx,
    }}>
      <Typography component={heading.component} sx={SECTION_LABEL_SX}>{title}</Typography>
      {caption != null && <Typography sx={{ ...SECTION_CAPTION_SX, textAlign: 'right' }}>{caption}</Typography>}
    </Box>
  )
}

/**
 * Show more / show fewer (or any disclosure) under a block. Centered, uppercase, full width, in
 * the color the caller's controls use. The ONE such control on the card, so a reader learns it
 * once: the reading list used to have its own, left-aligned and gray, which read as a different
 * kind of thing.
 */
export function ShowMoreButton({ expanded, onClick, accent, children }: {
  /** Reported to assistive tech. Omit for a one-way control. */
  expanded?: boolean
  onClick: () => void
  accent: string
  children: React.ReactNode
}) {
  return (
    <Box
      component="button"
      type="button"
      onClick={onClick}
      aria-expanded={expanded}
      sx={{
        width: '100%', mt: 0.5, py: 0.75, px: 1, border: 'none', borderRadius: 1,
        bgcolor: 'transparent', color: accent, cursor: 'pointer', font: 'inherit',
        fontSize: TYPE_SCALE.micro, fontWeight: 800, textTransform: 'uppercase', letterSpacing: typePx(0.5),
        ...TAPPABLE,
        ...hoverOnly({ bgcolor: 'action.hover' }),
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
      }}
    >
      {children}
    </Box>
  )
}

/**
 * THE CARD'S TYPE SCALE. Three steps for what sits in the sections, and every piece of type there is
 * one of them; the role headings and the band above are the only larger type on the card.
 *
 * Sizes within a hair of each other (0.56 / 0.58 / 0.60) cannot be read as different levels but
 * are far enough apart to look unconsidered, which is how a card where no single element is
 * wrong ends up feeling careless.
 *
 * THE STEPS ARE ROLES, NOT SIZES, which is what keeps a new block from inventing a fourth:
 *
 *   BODY     every figure in every table (the season, the log, the matchups), and any real sentence
 *   LABEL    uppercase furniture: section headings, buttons, the fielding label
 *   MICRO    what annotates a figure: column headers, ranks, captions
 *
 * THERE WERE FIVE until Oct 2026: a HERO size for the four rates at the top of a role and a FIGURE
 * size for the counts in the line under them. The top of a role then held three sizes of number
 * and a layout a reader had to learn, where a stat site prints one table. The season is a table
 * now, in the same cells as the game log, and a lit rank is what picks out a figure, not its size.
 *
 * WEIGHT IS PART OF THE STEP and not a free parameter. Anything uppercase is 800, because at
 * these sizes uppercase needs the weight to hold its counters; the player's season row is 700;
 * a game's cells and running text are 600. There is no 400 on this card, and nothing is 800 for
 * emphasis except a lit rank: emphasis here is the rank color, and the best-game mark in the log.
 */
export const CARD_TYPE = {
  body: { fontSize: { xs: TYPE_SCALE.meta, sm: TYPE_SCALE.body }, fontWeight: 600 },
  label: { fontSize: TYPE_SCALE.micro, fontWeight: 800, textTransform: 'uppercase', letterSpacing: typePx(0.5) },
  micro: { fontSize: TYPE_SCALE.caption, fontWeight: 700 },
  /** A label over a figure: a table's column heads, and every label drawn like one (the band's
   *  Hometown and Drafted, Pitch mix's Taken, Pull and Oppo). A player page had six all-caps label
   *  styles until Dec 2026, from 0.5 to 0.68rem at three letter spacings; now it has this and
   *  `label`, the block's own heading. */
  column: { fontSize: TYPE_SCALE.caption, fontWeight: 700, textTransform: 'uppercase', letterSpacing: typePx(0.4) },
} as const
/** A block's plain heading where it has no caption: the season label, a role's name. */
export const CARD_SECTION_SX = { ...CARD_TYPE.label, color: 'text.secondary', mb: 1 } as const

/**
 * The season's name, as the heading of the season line AND the control that changes it: a native
 * select laid invisibly over a pill, so it is the platform's own picker on a phone and keyboard
 * reachable everywhere.
 *
 * DRAWN AS A CONTROL, NOT AS A HEADING WITH A HINT. It began as the plain uppercase label with a
 * small triangle after it, and on a phone nobody read that as something to tap: a label is what
 * every other heading on the card looks like. So it is a filled pill with a real chevron, drawn as
 * the same chip as the Regular / Playoffs track beside it: same fill, no border, and the track's
 * exact height (its 28px pills plus 3px of padding each side), so the two sit on one line as a pair
 * of controls rather than as two shapes that happen to be near each other.
 *
 * A player with one season gets the plain label, with no pill promising a choice that is not
 * there. That is every WPBL player until the league plays a second year, so on that side this is
 * a heading today and a picker the day a 2027 line lands, with nothing to switch on.
 */
export function SeasonPicker<C extends boolean = false>({ label, season, seasons, career, careerLabel = 'Career', onChange }: {
  label: string
  season: C extends true ? number | 'career' : number
  seasons: number[]
  /** Offer the whole career as a first option. Not for one season, where it is that season again. */
  career?: C
  /** The first option's name: "Career" on a player, "All seasons" on a league board. */
  careerLabel?: string
  onChange: (s: C extends true ? number | 'career' : number) => void
}) {
  if (seasons.length < 2) return <Typography sx={{ ...CARD_SECTION_SX, mb: 0 }}>{label}</Typography>
  return (
    <Box sx={{
      position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 0.25, flexShrink: 0,
      minHeight: PILL_TRACK_H, pl: 1.25, pr: 0.75, borderRadius: 999,
      bgcolor: 'action.hover',
      transition: 'background-color 0.15s',
      ...hoverOnly({ bgcolor: 'action.selected' }),
      '&:focus-within': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
    }}>
      <Typography sx={{ ...CARD_SECTION_SX, mb: 0, color: 'text.primary', whiteSpace: 'nowrap' }}>{label}</Typography>
      <ExpandMore aria-hidden sx={{ fontSize: ICON_SIZE.md, color: 'text.secondary' }} />
      <Box component="select" value={season} aria-label="Change season"
        onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
          const v = e.target.value
          onChange((v === 'career' ? v : Number(v)) as Parameters<typeof onChange>[0])
        }}
        sx={{ position: 'absolute', inset: 0, width: '100%', opacity: 0, cursor: 'pointer', font: 'inherit' }}>
        {career && <option value="career">{careerLabel}</option>}
        {seasons.map(s => <option key={s} value={s}>{s}</option>)}
      </Box>
    </Box>
  )
}

/** PillGroup's track: its 28px pills, which take the chrome scale, and 3px of padding above and
 *  below, which does not. Summed the same way, or the two drift apart by a couple of px on a desktop. */
const PILL_TRACK_H = `calc(${chromePx(28)} + 6px)`
