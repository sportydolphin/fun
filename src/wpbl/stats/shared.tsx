import { TYPE_SCALE } from '../../ui/card'
import { Box, Typography } from '@mui/material'
import { PageTabs } from '../../ui/PageTabs'
import type { WpblTeam } from '../types'
import type { WpblPlayerLinkProps } from '../LinkContext'
import type { Totals, View } from './axes'
import { viewOptions, type Mode, type Side } from './axes'
import { ExportLinks, type ExportKind } from '../../ui/ExportLinks'

export type { ExportKind }

/** The 2027 roster filter as the bar and the sheet draw it. `value` is the address's `roster=`
 *  value, '' for none. Each choice carries its words in the open list ("Boston", under a Team
 *  heading), on the closed chip, which has no heading to lean on ("2027: Boston"), in the sheet,
 *  under its "2027" heading ("Boston Hunters"), and the team for the sheet's badge. */
export interface RosterControl {
  value: string
  choices: { value: string; label: string; shown: string; sheetLabel: string; group?: string; team?: WpblTeam }[]
  onChange: (value: string) => void
}

/** The sorted column's mark: a caret pointing down while the column is in its leader order (the
 *  sort sheet's "Best first": lowest ERA, most HR), up while it is reversed. Not the raw direction:
 *  ERA's leader order is ascending and OPS's descending, so an ↑/↓ arrow pointed opposite ways for
 *  the same order and disagreed with the sheet (Dec 19, 2026). aria-sort and the header's title keep
 *  the raw direction. Sized in rem, since it sits in a line of type. */
export const SORT_MARK_W = '0.4rem'
export function SortMark({ bestFirst, hidden = false }: { bestFirst: boolean; hidden?: boolean }) {
  return (
    <Box component="svg" viewBox="0 0 8 8" aria-hidden sx={{
      width: SORT_MARK_W, height: SORT_MARK_W, flexShrink: 0, display: 'block', fill: 'currentColor',
      transform: bestFirst ? undefined : 'rotate(180deg)',
      visibility: hidden ? 'hidden' : undefined,
    }}>
      <path d="M0 1.5h8L4 6.5z" />
    </Box>
  )
}

/** A row's place on the board: its number, and whether it shares it. */
export interface RankMark { n: number; tied: boolean }

/** "T-3" for a shared place, the leaderboard convention; "T3" run together read as a code rather
 *  than a tie. The prefix is set a touch smaller so a tied two-digit rank still fits: in the table
 *  it runs left into the name cell's padding rather than widening the rank column, which would take
 *  the room from the names on a phone. */
export function RankText({ rank }: { rank: RankMark }) {
  // Centered on the number rather than sitting on its baseline: the smaller "T-" set on the same
  // line hangs at the top of it in a flex parent and reads as a superscript.
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center' }}>
      {rank.tied && <Box component="span" sx={{ fontSize: '0.8em', lineHeight: 1 }}>T-</Box>}
      <Box component="span" sx={{ lineHeight: 1 }}>{rank.n}</Box>
    </Box>
  )
}

/** Fades what it wraps, for a row under the qualifying bar. On the CONTENT, never on a cell:
 *  the name cell and the phone's sort cell are sticky and paint an opaque background so the
 *  columns scrolling underneath stay hidden, and opacity on the cell would fade that too. */
export const FADED = 0.5

// One table row, normalized so the same table renders a player or a whole team.
export interface Row {
  key: string
  team: WpblTeam | undefined       // for the badge (a player's club, or the team itself)
  label: string                    // player short name, or full team name
  /** The player's name as the league spells it. `label` is already abbreviated to fit the
   *  table's 84px name column, and the portrait lookup is keyed on the real one. */
  fullName?: string
  shortLabel?: string              // teams mode on a phone: the nickname alone ('Firebells')
  sublabel?: string                // player position (players only)
  totals: Totals
  qualified: boolean
  onClick?: () => void
  /** Players only: the props that make this row's name a real <a href> to the player's page.
   *  A team row has no URL to point at, so it stays a plain onClick. */
  link?: WpblPlayerLinkProps
}

/** The board's foot: the population in words and the export links. Shared by the ranked list and the
 *  table so the count cannot drift between them. The phone's view switch and its list/table button
 *  lived here until Dec 13, 2026; both are the View select in the bar now (ControlBar). */
export function BoardFooter({ footText, phoneTable, isNarrow, onExport }: {
  footText: string
  phoneTable: boolean
  isNarrow: boolean
  /** The board as a file or as pasteable cells; only the Players and Teams table offers it. */
  onExport?: (kind: ExportKind) => Promise<boolean>
}) {
  if (!footText && !onExport) return null
  return (
    <Box data-board-foot="" sx={{
      px: 1.5, py: 1, borderTop: '1px solid', borderColor: 'divider',
      display: 'flex', alignItems: 'center', gap: 1, flexWrap: phoneTable ? 'wrap' : undefined,
    }}>
      {footText && (
        <Typography sx={{ fontSize: TYPE_SCALE.micro, color: 'text.disabled', fontWeight: 600, minWidth: 0 }}>{footText}</Typography>
      )}
      {onExport && <ExportLinks onExport={onExport} isNarrow={isNarrow} />}
    </Box>
  )
}

/** The desktop table's column sets, as tabs on the table's own top edge: the choice changes this
 *  table's columns, so it sits on the table, where FanGraphs and Savant put it. It was a pill row (and,
 *  short of room, a select) in the control bar until Dec 13, 2026, the widest control in a row that
 *  folded its filters away to make room for it. */
export function ViewTabs({ side, mode, view, trackedOff = null, switchView }: {
  side: Side
  mode: Mode
  view: View
  trackedOff?: string | null
  switchView: (v: View) => void
}) {
  return (
    <Box sx={{ px: 1.5, pt: 0.75 }}>
      <PageTabs sub mb={0} options={viewOptions(side, mode, trackedOff)} value={view} onChange={v => switchView(v as View)} />
    </Box>
  )
}
