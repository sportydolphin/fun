import { useMemo } from 'react'
import { Box, Typography } from '@mui/material'
import { SectionCard } from './ui'
import GameGrid, { formatGameColumn, useGridGames, GRID_FLAG, GHOST_CELL, type GridGameInfo } from './GameGrid'
import { useWpblGameLink } from './LinkContext'
import { buildUsageGrid, outsToIpShort } from './derive/pitchingUsage'
import type { WpblGame, WpblPitchingUsageRow, WpblPlayer } from './types'
import { TYPE_SCALE, TextGhost } from '../ui/card'

/**
 * Bullpen usage: who has been worked, and who should be available tonight.
 *
 * The companion to the lineup grid. One row per pitcher, one column per game, each cell
 * showing the pitch count over the innings thrown. Pitches rather than innings is the
 * headline number on purpose: a one-inning outing can be twelve pitches or thirty-five,
 * and it's the pitch count that decides whether they can go again tomorrow.
 *
 * Rows read rotation-first, then bullpen by workload. See rankPitcher.
 *
 * Back-to-back outings are flagged, because that's the one thing in here a manager
 * genuinely can't do twice more without consequence.
 */

export default function PitchingUsage({
  rows, roster, onOpenPlayer, collapsed, onToggleCollapse, gameInfo, onOpenGame, ghost,
}: {
  rows: WpblPitchingUsageRow[]
  roster: WpblPlayer[]
  onOpenPlayer: (p: WpblPlayer) => void
  /** Collapsed by the team page on a phone, where this grid is a sideways scroller inside a
   *  vertical one and costs several hundred pixels of a page already five screens long. Owned
   *  by the caller so the reader's choice survives a re-render; see SectionCard. */
  collapsed?: boolean
  onToggleCollapse?: () => void
  /** Each game's side of the field and round, from the schedule: the rows know only the opponent. */
  gameInfo?: Map<string, GridGameInfo>
  onOpenGame?: (g: WpblGame) => void
  /** Drawn from stand-in rows while the real ones load: the same grid, every name and cell a
   *  blank bar, so the card takes its loaded size before there is anything in it. */
  ghost?: boolean
}) {
  const gridGames = useGridGames()
  const gameLink = useWpblGameLink()
  const playerById = useMemo(() => new Map(roster.map(p => [p.id, p])), [roster])
  const { games, pitchers, cells, windowPitches } = useMemo(
    () => buildUsageGrid(rows, gridGames), [rows, gridGames])

  if (!games.length) {
    return (
      <SectionCard collapsed={collapsed} onToggleCollapse={onToggleCollapse} title="Pitching usage" subtitle="Every game">
        <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.disabled', py: 1 }}>
          No pitching
        </Typography>
      </SectionCard>
    )
  }

  const totalPitches = [...windowPitches.values()].reduce((a, b) => a + b, 0)

  return (
    <SectionCard
      collapsed={collapsed}
      onToggleCollapse={onToggleCollapse}
      title="Pitching usage"
      subtitle={`${games.length} game${games.length === 1 ? '' : 's'} · pitches (IP)`}
    >
      <GameGrid
        // The widest thing in a column here is 3 digits and an asterisk ("102*", 28px), so
        // most of the original 66px was air. What sets the width is the header: a two-letter
        // weekday and date is 32–38px across the week ("Mo"/"We" being the wide ones), and 44
        // leaves a 6px gutter so adjacent headers don't run together. That shows ~4.4 games on
        // a 375px screen. The column was 38 while this grid dropped the weekday to save the
        // room; carrying the same date label as the lineup grid is worth the half-column.
        // REM, NOT PIXELS: 2.75rem is the 44px these notes measured. See the prop's own note
        // in GameGrid for what passing the pixel number did to this card.
        colWidthRem={2.75}
        // 7.25rem (116px) = widest abbreviated name (84) + the workload total (19) + gaps. At
        // 112 the longest names clipped to "Jamie Mack…"; the extra 4px costs no column.
        // Desktop gets 12.5rem (200px): 180 for a full name, matching the lineup grid, plus
        // the workload total's slot.
        nameWidthRem={{ xs: 7.25, sm: 12.5 }}
        columns={games.map(g => ({
          id: g.id,
          title: formatGameColumn(g.date),
          sub: g.opp ? `${gameInfo?.get(g.id)?.home === false ? '@' : 'vs'} ${g.opp}` : undefined,
          tag: gameInfo?.get(g.id)?.tag,
          link: gameInfo?.get(g.id) && onOpenGame && !ghost ? gameLink(gameInfo.get(g.id)!.game, onOpenGame) : undefined,
        }))}
        rows={pitchers.map(pid => {
          const player = playerById.get(pid)
          const total = windowPitches.get(pid) ?? 0
          return {
            id: pid,
            // Full name: GameGrid fits it to the column itself (see GridName).
            label: ghost ? '' : player ? player.name : '—',
            // Her total across the window, pinned beside the name so it stays visible while
            // the game columns scroll.
            meta: ghost ? '' : String(total),
            onClick: player && !ghost ? () => onOpenPlayer(player) : undefined,
          }
        })}
        renderCell={(pid, gid) => {
          const c = cells.get(pid)?.get(gid)
          if (!c) return null
          // One day between outings (or two the same day) is the fatigue signal worth
          // surfacing; anything longer is ordinary rest and shouldn't shout.
          const backToBack = c.daysRest != null && c.daysRest <= 1
          return (
            <Box sx={{ textAlign: 'center', lineHeight: 1.15, ...(ghost ? GHOST_CELL : {}) }}>
              <Typography sx={{
                fontSize: TYPE_SCALE.meta, fontWeight: c.started ? 800 : 600,
                fontVariantNumeric: 'tabular-nums',
                // Plain text, as in the lineup grid: a start is told by its weight, not the team accent.
                color: 'text.primary',
              }}>
                {c.pitches ?? '?'}
                {backToBack && (
                  <Box component="span" sx={{ color: GRID_FLAG, fontWeight: 900 }}>*</Box>
                )}
              </Typography>
              <Typography sx={{
                fontSize: TYPE_SCALE.caption, fontWeight: 600, color: 'text.disabled',
                fontVariantNumeric: 'tabular-nums',
              }}>
                {outsToIpShort(c.outs)}
              </Typography>
            </Box>
          )
        }}
      />
      <Typography sx={{ fontSize: TYPE_SCALE.caption, color: 'text.disabled', pt: 1, lineHeight: 1.5 }}>
        <b>Bold</b>: started.{' '}
        <Box component="span" sx={{ color: GRID_FLAG, fontWeight: 900 }}>*</Box>: one day of rest or less.
        Beside each name: total pitches ({ghost ? <TextGhost>0,000</TextGhost> : totalPitches.toLocaleString('en-US')} for the staff).
      </Typography>
    </SectionCard>
  )
}
