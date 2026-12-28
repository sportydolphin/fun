import type { ReactNode } from 'react'
import { Box, Typography, Skeleton } from '@mui/material'
import { TYPE_SCALE, CARD_SX, chromePx } from '../ui'
import { usePhoneLayout } from '../../ui/ModalShell'
import { filterChipSx } from '../../ui/filterChipBase'
import { HOME_WIDE_W, breakoutSx } from '../layoutWidths'
import { offseasonByCalendar } from '../offseasonCalendar'
import { ScoreCardFooterSkeleton } from '../ScoreCardNotes'
import { TabTitle } from '../PageHeading'

// The Scores tab's loading state and the pieces it shares with the loaded one. Its own module because
// Placeholders draws it on the first load: while it lived in ScoresTab.tsx, every visitor to any page
// downloaded the whole tab for its skeleton.

// Scores breaks out of the 720px column to Home's width on a wide screen, by the same device as
// Home (see homeWideSx there): the grid spends the width on more games per row, where a list had
// nothing to spend it on.
export const SCORES_WIDE_SX = {
  width: { xs: 'auto', md: HOME_WIDE_W },
  marginLeft: { xs: 0, md: breakoutSx(HOME_WIDE_W).marginLeft },
  marginRight: { xs: 0, md: breakoutSx(HOME_WIDE_W).marginRight },
} as const

/** The grid itself: as many columns as fit a card's minimum width, which is three on a desktop. */
export const SCORES_GRID_SX = {
  display: 'grid', gap: 1.25,
  gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${chromePx(300)}), 1fr))`,
} as const

/** The series strip inside a grid card: label over line, never side by side. Side by side it
 *  wraps or not depending on the card's width and the line's length, and a card whose height
 *  depends on that cannot be reserved by a skeleton. Stacked it is one height everywhere. */
export const GRID_STRIP_SX = {
  display: 'flex', flexDirection: 'column', gap: 0.25,
  pt: 0.6, borderTop: '1px solid', borderColor: 'divider',
} as const

// THE DATE IS THE PAGE'S INDEX, so it is drawn in ink rather than as a gray caption: a reader
// scrolling for "the game on the 14th" scans dates, not matchups, and a tracked-out disabled label
// at caption size was the faintest thing on the card. The Postseason and Earlier dividers keep
// the caption style, so the two kinds of label read apart.
const DATE_SX = { fontSize: TYPE_SCALE.title, fontWeight: 800, color: 'text.primary', lineHeight: 1.3 } as const

/** The page's title with the Calendar button on its line. The row has the button's height with or
 *  without the button, so the loading state holds the same space. */
export function ScoresTitle({ children }: { children?: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, minHeight: chromePx(32), mb: 0.25 }}>
      <TabTitle>WPBL Scores</TabTitle>
      {children}
    </Box>
  )
}

/** A game day's heading in the list, above that day's cards. */
export function DateLabel({ children }: { children: ReactNode }) {
  return <Typography sx={{ ...DATE_SX, mb: 0.75 }}>{children}</Typography>
}

/** A grid card's first line: its date, and the game's status on the right. */
export function CardKicker({ date, children }: { date: ReactNode; children?: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 1, mb: 0.25 }}>
      <Typography sx={{ ...DATE_SX, fontSize: TYPE_SCALE.body }}>
        {date}
      </Typography>
      {children}
    </Box>
  )
}

/**
 * The Scores tab drawn empty, from the card's own pieces: the kicker, the badge rows, the series
 * strip and the footer (ScoreCardFooterSkeleton, the footer's own rows). The grid above a phone,
 * the dated list on one, exactly as ScheduleView decides.
 */
export function ScoresSkeleton() {
  const grid = !usePhoneLayout()
  const offseason = offseasonByCalendar()
  const card = (key: number, strip: 'none' | 'short' | 'long', footer: boolean) => (
    <Box key={key} sx={{
      display: 'flex', flexDirection: 'column', gap: 0.5, p: 1.25, ...CARD_SX,
    }}>
      {grid && (
        <CardKicker date={<Skeleton width="5rem" />}>
          <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700 }}><Skeleton width="2rem" /></Typography>
        </CardKicker>
      )}
      {[0, 1].map(row => (
        <Box key={row} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Skeleton variant="circular" sx={{ width: chromePx(26), height: chromePx(26), flexShrink: 0 }} />
          <Typography sx={{ fontSize: TYPE_SCALE.title, flex: 1 }}><Skeleton width="9rem" /></Typography>
        </Box>
      ))}
      {strip !== 'none' && (grid ? (
        // The grid's strip stacks its label over its line, as the card does there.
        <Box sx={GRID_STRIP_SX}>
          <Typography sx={{ fontSize: TYPE_SCALE.micro }}><Skeleton width="8rem" /></Typography>
          <Typography sx={{ fontSize: TYPE_SCALE.meta }}><Skeleton width="10rem" /></Typography>
        </Box>
      ) : (
        // The list's strip: the label and the series line in two type sizes on one
        // baseline-aligned row, which stands a fraction of a pixel taller than either size alone.
        // On a phone a long series line ("Queens win the championship 3–2") wraps under its label
        // where a short one ("Series tied 2–2") does not, so it comes in both heights.
        <Box sx={{
          display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 0.75,
          pt: 0.6, borderTop: '1px solid', borderColor: 'divider',
        }}>
          <Typography sx={{ fontSize: TYPE_SCALE.micro }}><Skeleton width="8rem" /></Typography>
          <Typography sx={{ fontSize: TYPE_SCALE.meta, flexBasis: strip === 'long' ? { xs: '100%', sm: 'auto' } : 'auto' }}>
            <Skeleton width={strip === 'long' ? '10rem' : '6rem'} />
          </Typography>
        </Box>
      ))}
      {footer && <ScoreCardFooterSkeleton />}
    </Box>
  )
  const day = (key: number, body: ReactNode) => (
    <Box key={key}>
      <DateLabel><Skeleton width="7rem" /></DateLabel>
      {body}
    </Box>
  )
  // THE OFFSEASON OPENS ON THE POSTSEASON, newest first, and the calendar alone knows it (see
  // offseasonByCalendar): every card above the fold is a bracket game with a series strip and a
  // final's footer, and on a phone the first is the final, whose line names the champion and is
  // the long one. In season the page opens on the last game day's finals and then games to come.
  return (
    <Box sx={[{ display: 'flex', flexDirection: 'column', gap: 1.25 }, grid ? SCORES_WIDE_SX : {}]}>
      <ScoresTitle />
      <Box aria-hidden sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
        {['All teams', 'All months', 'All games'].map(label => (
          <Box key={label} sx={{ ...filterChipSx(false), p: 0 }}>
            <Box component="span" sx={{ py: 0.4, pl: 1, pr: 2.25 }}>{label}</Box>
          </Box>
        ))}
      </Box>
      {grid ? (
        <Box sx={SCORES_GRID_SX}>
          {[0, 1, 2, 3, 4, 5].map(i => offseason ? card(i, 'short', true) : card(i, 'none', i < 2))}
        </Box>
      ) : offseason
        ? [0, 1, 2, 3, 4].map(i => day(i, card(i, i === 0 ? 'long' : 'short', true)))
        : [0, 1, 2, 3, 4].map(i => day(i, card(i, 'none', i === 0)))}
    </Box>
  )
}
