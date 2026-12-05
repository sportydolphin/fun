import { useMemo } from 'react'
import { Box, Typography } from '@mui/material'
import { SectionCard } from './ui'
import GameGrid, { formatGameColumn, useGridGames, GRID_FLAG, GHOST_CELL, type GridGameInfo } from './GameGrid'
import { useWpblGameLink } from './LinkContext'
import { buildLineupGrid } from './derive/lineupGrid'
import type { WpblGame, WpblLineupHistoryRow, WpblPlayer } from './types'
import { TYPE_SCALE } from '../ui/card'

/**
 * "Last N lineups": the grid Fangraphs' Roster Resource keeps on the right of a depth
 * chart, built from our own data instead of by hand.
 *
 * One row per player, one column per game (most recent first), each cell reading
 * POSITION (lineup spot). Read down a column and you get that night's card; read across a
 * row and you get how a manager actually feels about a player, which is the thing a
 * season-totals table can never show.
 *
 * Column headers match the pitching-usage grid line for line (date, then opponent) with a
 * third line here for the opposing starter and their throwing hand, because that's usually
 * the reason a lineup changed shape. Without it the grid looks like random shuffling.
 */

export default function LineupHistory({
  rows, roster, onOpenPlayer, collapsed, onToggleCollapse, gameInfo, onOpenGame, ghost,
}: {
  rows: WpblLineupHistoryRow[]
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
  const { games, players, cells } = useMemo(() => buildLineupGrid(rows, gridGames), [rows, gridGames])

  if (!games.length) {
    return (
      <SectionCard collapsed={collapsed} onToggleCollapse={onToggleCollapse} title="Lineup history" subtitle="Every game">
        <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.disabled', py: 1 }}>
          No lineups
        </Typography>
      </SectionCard>
    )
  }

  return (
    <SectionCard collapsed={collapsed} onToggleCollapse={onToggleCollapse} title="Lineup history" subtitle={`${games.length} game${games.length === 1 ? '' : 's'} · position (spot)`}>
      <GameGrid
        // REM, NOT PIXELS: 3.625rem is the 58px this was measured at, and passing the pixel
        // number made the grid twenty times too wide. Measured at 375px, the widest cell
        // "DH/LF (8)" is 51px and the widest header line (a pitcher surname) 43px, so 58
        // clears both; in rem it now grows with the type instead of clipping at Large text.
        colWidthRem={3.625}
        // Desktop gets 11.25rem (the old 180px): enough for "Gabrielle Haas" or "Suzuka
        // Yamamoto" in full, which is most of the roster, so the fitter only has to abbreviate
        // the genuine outliers.
        nameWidthRem={{ xs: 5.75, sm: 11.25 }}
        columns={games.map(g => ({
          id: g.id,
          title: formatGameColumn(g.date),
          // Line 2 is the opponent in both grids, so the same slot always answers the same
          // question. It used to hold the pitcher here, which meant this card was the one
          // place on the team page that never told you who they played.
          sub: g.opp ? `${gameInfo?.get(g.id)?.home === false ? '@' : 'vs'} ${g.opp}` : undefined,
          tag: gameInfo?.get(g.id)?.tag,
          link: gameInfo?.get(g.id) && onOpenGame && !ghost ? gameLink(gameInfo.get(g.id)!.game, onOpenGame) : undefined,
          // The starter, by name and hand together on one line: a bare "vs L" reads as if
          // it might describe the whole staff, and a name can only be one person, which is
          // the whole point of the column.
          sub2: g.starter
            ? `${lastName(g.starter)}${g.hand ? ` ${g.hand}` : ''}`
            : g.hand ? `${g.hand}HP` : undefined,
          // A lefty start is the usual reason a card looks different, so it's the one
          // header worth coloring.
          sub2Color: ghost ? 'transparent' : g.hand === 'L' ? GRID_FLAG : undefined,
        }))}
        rows={players.map(pid => {
          const player = playerById.get(pid)
          return {
            id: pid,
            // Full name: GameGrid fits it to the column itself (see GridName).
            label: ghost ? '' : player ? player.name : '—',
            onClick: player && !ghost ? () => onOpenPlayer(player) : undefined,
          }
        })}
        renderCell={(pid, gid) => {
          const c = cells.get(pid)?.get(gid)
          if (!c) return null
          return (
            <Typography sx={{
              ...(ghost ? GHOST_CELL : {}),
              fontSize: TYPE_SCALE.micro, lineHeight: 1.2, textAlign: 'center',
              fontVariantNumeric: 'tabular-nums',
              // A start is stated plainly; a substitute appearance is lighter and italic, so
              // scanning a row shows regular usage at a glance. PLAIN TEXT COLORS, not the team
              // accent: a dense grid of red on a dark card read as a warning and was the lowest-
              // contrast thing on the page. Weight and italic already carry start against sub.
              fontWeight: c.started ? 800 : 500,
              fontStyle: c.started ? 'normal' : 'italic',
              color: c.started ? 'text.primary' : 'text.secondary',
            }}>
              {(c.position ?? '?').toUpperCase()}
              <Box component="span" sx={{ fontWeight: 500, color: 'text.secondary' }}>{` (${c.spot})`}</Box>
            </Typography>
          )
        }}
      />
      <Typography sx={{ fontSize: TYPE_SCALE.caption, color: 'text.disabled', pt: 1, lineHeight: 1.5 }}>
        <b>Bold</b>: started. <i>Italic</i>: substitute. Third line: opposing starter and hand.
      </Typography>
    </SectionCard>
  )
}

/** "Rosi del Castillo" → "Castillo". The column is 58px and the surname shares its line with
 *  the throwing hand, so the surname alone is all that fits; "Castillo L" measures 38px at the
 *  header's 8px type, and anything longer ellipsizes rather than pushing the column wider. */
function lastName(full: string): string {
  return full.trim().split(/\s+/).slice(-1)[0]
}
