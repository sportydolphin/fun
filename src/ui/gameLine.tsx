import React, { createContext } from 'react'
import { Box, Typography } from '@mui/material'
import { TYPE_SCALE } from './card'
import { shortDate } from '../lib/format'
import { TAPPABLE } from './interaction'
import { nameAtStage } from './names'
import { useNameFit } from './NameText'

// One line of a box score, drawn as a row: who, in which game, and the number it is here for.
//
// SHARED BY THE BOARDS THAT RANK SINGLE GAMES, Bests and Find, in BOTH sections. They ask different
// questions and return the same kind of answer. Until Oct 2026 each section drew its own copy of
// this row, line for line, with its own portrait, team mark and links; two rows that look alike
// stay alike only until one of them gets a fix. The frame lives here and each section hands it
// its parts, the way the leader cards do (leaders.tsx).
//
// ONE LINK OR TWO, DECIDED BY `rowLink`.
//
// In PLAYER mode (Bests) a row about one GAME has two destinations that are both the point of it:
// the player, and the night. They cannot nest, since an `<a>` inside an `<a>` is silently unpicked
// by the browser, so the row is a plain container holding two real anchors side by side, both
// crawlable. In GAME mode (Find) there is only one destination, the night, so the WHOLE row is that
// one anchor and the name and date are plain text inside it: the tap target is the row rather than
// two words in it.
//
// THE GAME LINK COMES FIRST ON THE SECOND LINE, ahead of the rest of the box-score line, and holds
// together. The rest WRAPS: it used to end in an ellipsis on a phone, "3-for-4, 3 HR, 6 …", six or
// seven rows a board at 375 (Nov 7, 2026 audit), and the part a reader came for was the part cut.

/** "6 RBI" and "2 HR" as one word each, so the line wraps BETWEEN its items: a plain space let a
 *  phone break it as "6 / RBI" (Dec 8, 2026 audit). Done here rather than in the line's builders,
 *  which the share cards and the tests read as plain text. */
export function holdUnits(detail: string): string {
  // A unit may open on a digit: "1 2B", "2 3B".
  return detail.replace(/(\d) (?=\d?[A-Za-z])/g, '$1 ')
}

/** "Aug 12 vs LA". There was a compact "8/12" for Bests and Find until Oct 21, 2026: one date
 *  format across the site outranks the four characters it saved. `home` must come off the LINE's team, the team
 *  played for that day: the roster's means "now", and would put a traded player on the wrong side
 *  of "vs". */
export function formatGameLineLabel(gameDate: string, home: boolean, opp: string | null | undefined, withYear = false): string {
  const date = gameDateText(gameDate, withYear)
  return opp ? `${date} ${home ? 'vs' : 'at'} ${opp}` : date
}

/** "Aug 12", or "Aug 12, 2026" once a board's rows span more than one season. */
export function gameDateText(gameDate: string, withYear: boolean): string {
  const date = shortDate(gameDate)
  return withYear && date ? `${date}, ${gameDate.slice(0, 4)}` : date
}

/**
 * THE YEAR ON EVERY GAME DATE, for a board showing every season at once. Within one season "Aug 12"
 * is a date; across two it is two dates, and a record book that cannot say which August it means
 * is wrong in a way nothing flags. A context rather than a prop because the rows that print a date
 * sit several components below the board that knows the seasons (Bests, Find).
 */
export const GameYearContext = createContext(false)

/** The rank's box, shared with the skeletons that stand in for these rows so the two cannot drift.
 *  The leader cards' rank (leaders.tsx): the meta size, wide enough for "T-10" (1.85rem), in rem so
 *  it grows with Large text. At the body size "T-10" needed 2.25rem, and every rem the rank takes
 *  comes out of the game line beside it on a phone. */
export const GAME_LINE_RANK_SX = {
  width: '2rem', flexShrink: 0, textAlign: 'center', whiteSpace: 'nowrap',
  fontSize: TYPE_SCALE.meta, fontWeight: 800, fontVariantNumeric: 'tabular-nums',
} as const

/** Link props as each section's link helpers build them: a real `<a href>` that preventDefaults
 *  into the section's opener, or nothing where there is nowhere to go. */
type LinkProps = object

export function GameLineFrame({
  rank, tied = false, emphasizeRank = true, portrait, name, club, label, detail, value, unit, divider,
  accent = 'var(--wpbl-accent-fg)', rowLink, nameLink, gameLink,
}: {
  /** The row's place in the list. Omitted draws no number at all. */
  rank?: number
  /** Another row shares the rank: drawn "T-3", as the leader cards and the season table draw it. */
  tied?: boolean
  /** Color the top three ranks in the accent. Off where `rank` is just a list position (Find)
   *  rather than a real standing (Bests), where the accent would assert a ranking that is not one. */
  emphasizeRank?: boolean
  /** The section's face for the player, or a spacer of the same width. */
  portrait: React.ReactNode
  /** The full name. Fitted here, "F. Last" before an ellipsis (CLAUDE.md). */
  name: string
  /** The team's mark for the team played for THAT DAY. */
  club?: React.ReactNode
  label: string | null
  /** The rest of the line, so the number has a shape: "5.0 IP, 4 H, 0 R". */
  detail: string
  /** The number this row is here for, already drawn. */
  value: string
  unit: string
  /** A hairline above. Off on the first row of a card. */
  divider: boolean
  accent?: string
  /** Set in game mode: the whole row is this one anchor, and the name and date are plain text. */
  rowLink?: LinkProps
  /** Player mode only: the name's own anchor, absent when the line names nobody on file. */
  nameLink?: LinkProps
  /** Player mode only: the date's own anchor. */
  gameLink?: LinkProps
}) {
  const fit = useNameFit(name)
  const rowIsLink = !!rowLink
  // Hover only where there is a pointer: a touch browser fires hover on tap and then leaves it
  // there, so a scrolled list keeps whichever row the finger started on lit.
  const underline = { '@media (hover: hover)': { '&:hover': { textDecoration: 'underline' } } }
  return (
    <Box {...rowLink} sx={{
      textDecoration: 'none', color: 'inherit',
      display: 'flex', alignItems: 'center', gap: 1.25, px: 0.5, py: 0.85,
      borderTop: divider ? '1px solid' : 'none', borderColor: 'divider',
      ...(rowIsLink ? { cursor: 'pointer', borderRadius: 1, ...TAPPABLE } : {}),
    }}>
      {rank != null && (
        <Box sx={{ ...GAME_LINE_RANK_SX, color: emphasizeRank && rank <= 3 ? accent : 'text.disabled' }}>{tied ? `T-${rank}` : rank}</Box>
      )}
      {portrait}
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
          <Typography ref={fit.ref} {...(rowIsLink ? {} : nameLink)} sx={{
            textDecoration: 'none', color: 'inherit',
            minWidth: 0, fontSize: TYPE_SCALE.body, fontWeight: 600, whiteSpace: 'nowrap',
            overflow: 'hidden', textOverflow: 'ellipsis',
            ...(rowIsLink || !nameLink ? {} : underline),
          }}>{nameAtStage(name, fit.stage)}</Typography>
          {club}
        </Box>
        <Typography component="div" sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>
          {label && (
            <Box component="span" {...(rowIsLink ? {} : gameLink)} sx={{
              textDecoration: 'none', fontWeight: 700, color: accent, whiteSpace: 'nowrap',
              ...(rowIsLink ? {} : underline),
            }}>{label}</Box>
          )}
          {label && detail ? ' · ' : ''}
          {holdUnits(detail)}
        </Typography>
      </Box>
      <Box sx={{ textAlign: 'right', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
        <Box component="span" sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 800, color: accent }}>
          {value}
        </Box>
        <Box component="span" sx={{ fontSize: TYPE_SCALE.caption, fontWeight: 700, color: 'text.disabled', ml: 0.4 }}>
          {unit}
        </Box>
      </Box>
    </Box>
  )
}
