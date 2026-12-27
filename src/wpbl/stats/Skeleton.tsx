import { Box, CircularProgress, Skeleton } from '@mui/material'
import { chromePx } from '../ui'
import { TabTitle } from '../PageHeading'
import { PageTabs } from '../../ui/PageTabs'
import { TABLE_CAP } from '../../ui/ExpandRow'
import { LeadersBoardSkeleton, LeadersViewTabs } from '../LeadersBoard'
import { defaultSide } from './axes'
import { ANALYSIS_TABS, ANALYSIS_SOURCES, boardTabOptions } from './boardTabs'
import { axesFromQuery } from './address'
import { fullBleedSx, fullBleedStickySx, PHONE_BOARD_W, useShortStatsPage } from './layout'
import { breakoutSx } from '../layoutWidths'
import { readFullTable } from '../../ui/fullTable'
import { ActiveFilterChip } from '../../ui/filterChipBase'
import { getCachedWpblTeams } from '../api'

// The loaded desktop board: two header rows, TABLE_CAP body rows (each with a 1px rule), the
// "Show all" row, the footer and the card's two borders. A sideways scrollbar, where the platform
// draws one, is the 15px this leaves out.
const DESKTOP_BOARD_SKELETON = `calc(${TABLE_CAP} * (1.56rem + ${chromePx(8.06)} + 1px)`
  + ` + 0.64rem + ${chromePx(28.36)} + 48px + 0.99rem + ${chromePx(16.8)} + 2px)`
// The header's league row, which a board with no rate on it (Overall) does not draw (SeasonTable).
// Measured at 15.05px on the 16px root and 18.69px on the desktop's 20px.
const LEAGUE_ROW = `(0.66rem + ${chromePx(4.5)})`
// The desktop table's View tabs (ViewTabs) over the Players and Teams tables, on every side but
// Fielding, which has one view: the strip's top padding, a line of body type, the tab's foot and its
// 2px underline. Measured at 41px on the desktop's 20px root.
const VIEW_TABS = `(1.2rem + ${chromePx(12)} + 2px)`
// The Teams board: one row per team, no "Show all" row, the same head and foot. Four teams until the
// cache says otherwise.
const teamsBoardSkeleton = (clubs: number) => `calc(${clubs} * (1.56rem + ${chromePx(8.06)} + 1px)`
  + ` + 0.64rem + ${chromePx(28.36)} + 0.99rem + ${chromePx(16.8)} + 2px)`

// Placeholder while a sub-tab's chunk arrives. These views render in place under the group
// bar, so a centered spinner in the content area is what the reader already sees while their
// data loads, and the switch reads as slow rather than broken.
//
// A SCREEN TALL, not a spinner tall. A phone's pane is one screen including the footer
// (PaneWithFooter), so under a short spinner the footer jumped up into view and then back down past
// the board that landed: 0.76 of layout shift on Bests and 0.60 on Tracked, on a real phone's timing
// (Dec 26, 2026). The sweep cannot see it, since the footer ends where it began. `short` is the
// Teams board, four rows on a page with no floor, where a tall wait would cause the same jump.
export function SubViewFallback({ short = false }: { short?: boolean }) {
  return (
    <Box data-testid="board-wait" sx={{ display: 'flex', justifyContent: 'center', alignItems: 'flex-start', py: 8, ...(!short && { minHeight: '100dvh' }) }}>
      <CircularProgress size={26} sx={{ color: 'var(--wpbl-accent-fg)' }} />
    </Box>
  )
}

/** This tab while the section's first read is in flight: its title, its control bar and its table,
 *  at the same full-bleed measure the loaded tab draws them at, so nothing moves when it lands.
 *  Desktop measurements over the 1.25 scale, in chromePx. See TabSkeleton in app/Placeholders.tsx. */
export function StatsSkeleton({ newBoards }: { newBoards?: ReadonlySet<string> }) {
  // The board the address will open on: Leaders, unless it names another (axesFromQuery). Only
  // the leaders and the table have skeletons of their own; any other board draws the table's.
  const q = axesFromQuery()
  const source = q.source ?? 'leaders'
  const analysis = ANALYSIS_SOURCES.has(source)
  const board = source === 'season' ? (q.mode ?? 'players') : analysis ? 'analysis' : source
  // The Teams board lifts the section's screen-tall floor (useShortStatsPage); so does its skeleton,
  // or the footer would sit a screen down and then jump up when the four rows landed.
  useShortStatsPage(board === 'teams')
  // Find draws its side in its question card and Umpires has no side, so each has one row on a phone.
  const side = q.side ?? defaultSide(source, q.mode)
  const phoneRows = source === 'find' || source === 'umpires' ? 1 : 2
  // A phone draws the Players or Teams grid edge to edge (phoneBoardSx) when the reader chose it over
  // the ranked list, which keeps the gutter.
  const phoneGrid = source === 'season' && readFullTable()
  const phoneBleed = breakoutSx(PHONE_BOARD_W)
  // A phone draws a chip for each filter that is on, under the bar (StatsView's `activeFilters`), so
  // an address that names one reserves that row. Only the filters the address carries: a past
  // season is the season menu's to say, and arrives before the board does.
  const phoneChips = source !== 'find' && (!!q.games || q.recent != null
    || (board === 'players' && (!!q.team || !!q.pos || !!q.roster || !!q.everyone)))
  return (
    <Box sx={{ flexGrow: 1 }}>
      <TabTitle sx={{ ...fullBleedSx, mb: 1 }}>WPBL Stats</TabTitle>
      {/* THE BOARD ROWS THEMSELVES, not a block the size of them: the words need no data, and a row
          that is the real component cannot come out a different height from the loaded one, which
          the Analysis row under it made a second number to keep in step. Inert until the tab lands. */}
      <Box aria-hidden sx={{ ...fullBleedStickySx, pt: 1, pointerEvents: 'none' }}>
        <PageTabs options={boardTabOptions(newBoards)} value={board} onChange={() => {}} />
        {analysis && <PageTabs sub options={ANALYSIS_TABS.map(b => ({ value: b.key, label: b.label }))} value={source} onChange={() => {}} />}
      </Box>
      {/* The controls: on a phone the bar's 4px top, two 34px rows 8px apart (the side switch, then
          the view, sort and filters) and the 8px foot, or one row on the boards with no side switch;
          above one, the switch's chrome-scaled height and the row's foot. The table's top border
          tucks under its last pixel. */}
      <Skeleton variant="rounded" sx={{ ...fullBleedSx, height: { xs: phoneRows === 2 ? '88px' : '46px', sm: `calc(${chromePx(28)} + 6px + ${chromePx(12)})` }, borderRadius: 2 }} />
      {phoneChips && (
        <Box aria-hidden inert sx={{ display: { xs: 'flex', sm: 'none' }, mb: 1, visibility: 'hidden' }}>
          <ActiveFilterChip label="Filter" onClear={() => {}} />
        </Box>
      )}
      {source === 'leaders' ? (
        <Box sx={fullBleedSx}>
          <Box aria-hidden inert sx={{ pointerEvents: 'none' }}>
            <LeadersViewTabs side={q.side ?? defaultSide('leaders')} view={q.view === 'tracked' ? 'tracked' : 'standard'} onChange={() => {}} />
          </Box>
          <Box>
            <LeadersBoardSkeleton side={q.side ?? defaultSide('leaders')} view={q.view === 'tracked' ? 'tracked' : 'standard'} />
          </Box>
        </Box>
      ) : (
        // Above a phone the table is as tall as its rows, TABLE_CAP of them on the default board
        // (every qualified hitter), plus the 48px "Show all" row and the board's footer. Each part is
        // type plus chrome, so the box tracks the reader's text size: measured at two text scales.
        <Skeleton variant="rounded" sx={{
          ...fullBleedSx, borderRadius: 2, mt: '-1px',
          ...(phoneGrid && {
            width: { xs: phoneBleed.width, sm: fullBleedSx.width },
            marginLeft: { xs: phoneBleed.marginLeft, sm: fullBleedSx.marginLeft },
            marginRight: { xs: phoneBleed.marginRight, sm: fullBleedSx.marginRight },
            borderRadius: { xs: 0, sm: 2 },
          }),
          height: {
            xs: '593px',
            sm: `calc(${board === 'teams' ? teamsBoardSkeleton(getCachedWpblTeams()?.length || 4)
              : side === 'overall' ? `${DESKTOP_BOARD_SKELETON} - ${LEAGUE_ROW}` : DESKTOP_BOARD_SKELETON}`
              + `${(board === 'players' || board === 'teams') && side !== 'fielding' ? ` + ${VIEW_TABS}` : ''})`,
          },
        }} />
      )}
    </Box>
  )
}
