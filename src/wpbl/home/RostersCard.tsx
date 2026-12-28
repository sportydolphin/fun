// Home's way into the 2027 rosters: each team's count toward the 20 it will carry, what that count is
// made of, and the next date the league has published. Until this card the rosters page was
// reachable only from the More menu and the footer.
//
// The count is out of 20, not out of the 10 a team could keep: with the re-signing window closed
// (Nov 20, 2026) a "7/10" read as a target Boston had missed, and the draft and free agency both add
// to the same 20. There is no cap on the figure: New York's 10 kept and 11 picks come to 21.
//
// ONE ROW PER TEAM, ALWAYS TWO LINES, AND ONE MILESTONE LINE, so the card is the same height loaded or
// not and whatever the moves say: the skeleton is this card with no moves (`RostersCardView` with
// `moves` null). The milestone needs no data, so the skeleton draws the real words.
//
// It changes with the offseason (ROADMAP-PRIORITIES has the phases): the draft, free agency and
// Opening Day each change a line here once the league publishes them, never before.
import { lazy, Suspense } from 'react'
import { Box, Skeleton, Typography } from '@mui/material'
import type { WpblRosterMove, WpblTeam } from '../types'
import { SectionCard, TeamBadge, TYPE_SCALE, ICON_SIZE, TAPPABLE, FOCUS_RING, hoverOnly, chromePx } from '../ui'
import { wpblFullName } from '../constants'
import { WPBL_ROSTERS_PAGE, WPBL_DRAFT_PAGE } from '../routes'
import { UNSTYLED_LINK, linkTo } from '../../nav'
import { track, EVENTS } from '../../lib/analytics'
import { filterChipSx } from '../../ui/filterChipBase'
import { useWpblRosterMoves } from '../useRosterMoves'
import {
  rosterBoards, openPicks, rosterCount, rosterMakeup, nextMilestone, draftStarted, ROSTER_SIZE, ROSTER_SEASON, CLUB_NAMES_2026,
} from '../offseason2027'

const BADGE = 28
const DRAFT_ALERT_LABEL = 'Notify me when the draft starts'

/** Fetched after the card: the button brings push and preferences with it, a kilobyte every cold load
 *  of Home would wait on. Its place is held by the same chip, not yet pressable. */
const DraftStartAlert = lazy(() => import('../DraftStartAlert').then(m => ({ default: m.DraftStartAlert })))
// A button like the one it holds for: a button does not inherit the line height, so a span here was 4px
// taller and everything under it moved when the real one landed.
const draftAlertHeld = (
  <Box aria-hidden component="button" type="button" tabIndex={-1} disabled sx={{ ...filterChipSx(false), display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
    <Box component="span" sx={{ width: ICON_SIZE.sm, height: ICON_SIZE.sm }} />
    {DRAFT_ALERT_LABEL}
  </Box>
)

const FOOT_LINK = {
  ...UNSTYLED_LINK, display: 'block', fontSize: TYPE_SCALE.meta, fontWeight: 700, lineHeight: 1.3,
  color: 'var(--wpbl-accent-fg)', ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING,
} as const

const trackLink = (target: string) => track(EVENTS.WPBL_HOME_CARD_LINK, { card: 'rosters', target })

export function RostersCard({ teams, half = false }: { teams: Map<string, WpblTeam>; half?: boolean }) {
  const moves = useWpblRosterMoves()
  return <RostersCardView teams={teams} moves={moves} now={Date.now()} half={half} />
}

export function RostersCardView({ teams, moves, now, half = false }: {
  teams: Map<string, WpblTeam>; moves: readonly WpblRosterMove[] | null; now: number
  /** Half of Home's width, beside the league awards or Player Spotlight: one column of teams, stretched to the row. */
  half?: boolean
}) {
  const boards = rosterBoards(moves ?? [])
  const milestone = nextMilestone(now)
  const meta = { fontSize: TYPE_SCALE.meta, color: 'text.secondary', lineHeight: 1.3 } as const
  return (
    <SectionCard title={`${ROSTER_SEASON} Rosters`} fill={half} action={
      <Box {...linkTo(WPBL_ROSTERS_PAGE, () => trackLink('all'))} sx={{
        ...UNSTYLED_LINK, fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'var(--wpbl-accent-fg)',
        ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING,
      }}>
        All rosters ›
      </Box>
    }>
      {/* The wide gap between columns keeps a team's count with its own row: at 1.5 the count sat
          nearer the next team's badge than its own name, and read as that team's. In a `half` card the
          teams share any height the card beside it adds, rather than leaving it in one hole at the foot. */}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: half ? '1fr' : '1fr 1fr' }, columnGap: { xs: 1.5, md: 6 }, mb: 1, ...(half ? { flex: { md: 1 }, alignContent: 'space-between' } : null) }}>
        {boards.map(board => {
          const team = teams.get(board.teamId)
          const name = team ? wpblFullName(team) : CLUB_NAMES_2026[board.teamId] ?? board.teamId
          const count = moves == null ? 0 : rosterCount(board)
          return (
            <Box key={board.teamId} {...linkTo(WPBL_ROSTERS_PAGE, () => trackLink(board.teamId))} sx={{
              ...UNSTYLED_LINK, display: 'flex', alignItems: 'center', gap: 1, minWidth: 0,
              borderRadius: 1.5, px: 0.75, mx: -0.75, py: { xs: 0.75, md: 0.5 }, ...TAPPABLE, ...FOCUS_RING,
            }}>
              {team
                ? <TeamBadge team={team} size={BADGE} />
                : <Box sx={{ flexShrink: 0, width: chromePx(BADGE), height: chromePx(BADGE) }} />}
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography noWrap sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, lineHeight: 1.3 }}>{name}</Typography>
                {moves == null
                  ? <Skeleton variant="text" width="50%" sx={{ fontSize: TYPE_SCALE.meta, lineHeight: 1.3 }} />
                  : <Typography noWrap sx={meta}>{rosterMakeup(board, openPicks(moves, board.teamId).length)}</Typography>}
              </Box>
              <Typography aria-label={`${count} of ${ROSTER_SIZE} players`} sx={{
                flexShrink: 0, fontSize: TYPE_SCALE.body, fontWeight: 800, fontVariantNumeric: 'tabular-nums', lineHeight: 1.3,
              }}>
                {count}/{ROSTER_SIZE}
              </Typography>
            </Box>
          )
        })}
      </Box>
      {/* Here as well as on the draft page, which 6 readers a month opened while 142 opened the rosters:
          nobody had turned it on (Dec 26, 2026). Drawn by the skeleton too, so the height holds. */}
      {!draftStarted(now) && (
        <Box sx={{ mb: 1.5 }}>
          <Suspense fallback={draftAlertHeld}><DraftStartAlert source="home" label={DRAFT_ALERT_LABEL} /></Suspense>
        </Box>
      )}
      {/* The milestone and the draft board share the closing line, so the card keeps its height: the
          board is the one page these dates lead to, and until this link Home had no way to it.
          Pinned to the foot (mt auto, which only acts in a `half` card's column) so it ends level
          with the card beside it whichever is taller. */}
      <Box sx={{ mt: 'auto', pt: 1, borderTop: 1, borderColor: 'divider', display: 'flex', alignItems: 'baseline', columnGap: 2, rowGap: 0.5, flexWrap: 'wrap', justifyContent: 'space-between' }}>
        <Box component="a" href={milestone.href} target="_blank" rel="noopener noreferrer"
          onClick={() => trackLink('milestone')} sx={{ ...FOOT_LINK, minWidth: 0 }}>
          {milestone.label} ›
        </Box>
        <Box {...linkTo(WPBL_DRAFT_PAGE, () => trackLink('draft'))} sx={{ ...FOOT_LINK, flexShrink: 0 }}>
          Draft board ›
        </Box>
      </Box>
    </SectionCard>
  )
}
