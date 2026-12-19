import { lazy, Suspense, type ReactNode } from 'react'
import { Box } from '@mui/material'
import type { PlayerValueSeason } from '../derive/playerValue'
import {
  aggregateBatting, aggregatePitching, aggregateFielding,
  wpblQualifiers,
  type WpblBattingTotals, type WpblPitchingTotals, type WpblBatSeason, type WpblPitSeason, type FipWeights,
} from '../stats'
import type { WpblTeam, WpblPlayer, WpblGame, WpblBattingLine, WpblPitchingLine, WpblFieldingLine } from '../types'
import type { SeasonScope } from '../season'
import type { FinderScope } from '../../ui/finderBoard'
import {
  type FinderBoardSide, type FinderQuery,
} from '../derive/finder'
import { OVR_COLS, type Col } from '../statColumns'
import { LeadersBoard, LeadersBoardSkeleton, type LeaderView } from '../LeadersBoard'
import type { Side, BallSide, Source } from './axes'
import type { BestsGrain } from '../derive/bestsTracked'
import { FLD_COLS, FLD_RANGE_COL } from './columns'
import { fullBleedSx } from './layout'
import { SubViewFallback } from './Skeleton'

// The boards that render outside the shared season table, behind their own chunks. Hitting and
// Pitching are what the tab opens on; Tracking (the TrackMan boards) is a separate sub-tab with
// its own layout, not reachable without a deliberate tap. The draft-value model lives on
// /wpbl/league: it is one analysis of the draft class, not a season stat.
const WpblPitchView = lazy(() => import('../PitchView'))
const WpblRunValueView = lazy(() => import('../RunValueView'))
const WpblBestsView = lazy(() => import('../BestsView'))
const WpblFindView = lazy(() => import('../FindView'))
// The draft-class model. On Stats since it left the league page: it is a question about how players
// performed, asked of the draft, and this is where a reader looks for how players performed.
const WpblDraftValue = lazy(() => import('../DraftValue'))
const WpblChartsView = lazy(() => import('../ChartsView'))
const WpblUmpiresView = lazy(() => import('../UmpiresView'))

/** What the Charts board plots: the regular season's totals for the year on screen, whichever slice
 *  the tables are showing. Null while neither the stored seasons nor the box-score lines have answered. */
export interface ChartInputs {
  batting: WpblBatSeason[]
  pitching: WpblPitSeason[]
  league: { batting: WpblBattingTotals; pitching: WpblPitchingTotals }
  fWeights: FipWeights | null
}

/** The Charts board's own two filters, held by StatsView so they ride the address: a reload, a
 *  shared link or Back used to reset both, which lived in ChartsView's state. */
export interface ChartFilters {
  everyone: boolean
  setEveryone: (on: boolean) => void
  club: string | null
  setClub: (id: string | null) => void
}

/** The Fielding side's leader columns: the table's, and the Range Runs card's. */
const LEADER_FLD_COLS = [...FLD_COLS, FLD_RANGE_COL]

/** The Leaders board on whichever side is showing, or that side's skeleton until its read lands. */
export function LeadersPane({ side, view = 'standard', viewSwitch, valueSeasons, fielding, linesIn, leaderSeasons, hitCols, pitCols, fldCols, qual,
  onOpenPlayer, seeAll, seeAllHref, waiting = false }: {
  side: Side
  /** Standard or Tracked; a Tracked board waits (`waiting`) on its stored rows too. */
  view?: LeaderView
  /** The Standard / Tracked tabs, over the cards where the side has both. */
  viewSwitch?: ReactNode
  /** The hitting and pitching cards wait on the lines (a last-N cut, which the stored seasons cannot answer). */
  waiting?: boolean
  valueSeasons: PlayerValueSeason<WpblPlayer>[] | null
  fielding: WpblFieldingLine[] | null
  linesIn: boolean
  leaderSeasons: {
    batting: ReturnType<typeof aggregateBatting>
    pitching: ReturnType<typeof aggregatePitching>
    fielding: ReturnType<typeof aggregateFielding>
  }
  hitCols: Col<WpblBattingTotals>[]
  pitCols: Col<WpblPitchingTotals>[]
  /** The fielding table's columns with the Tracked view's on, for the Tracked cards. */
  fldCols: typeof LEADER_FLD_COLS
  qual: ReturnType<typeof wpblQualifiers>
  onOpenPlayer: (p: WpblPlayer) => void
  seeAll: (key: string) => void
  seeAllHref: (key: string) => string
}) {
  return (
    // Full bleed and not capped, as the season table is.
    <Box sx={fullBleedSx}>
      {viewSwitch}
      <Box>
        {side === 'overall' ? (
          valueSeasons == null ? <LeadersBoardSkeleton side="overall" /> : (
            <LeadersBoard side="overall" cols={OVR_COLS} seasons={valueSeasons} qual={qual}
              onOpenPlayer={onOpenPlayer} onSeeAll={seeAll} seeAllHref={seeAllHref} />
          )
        ) : side === 'fielding' ? (
          fielding == null || !linesIn || waiting ? <LeadersBoardSkeleton side="fielding" view={view} /> : (
            <LeadersBoard side="fielding" view={view} cols={view === 'tracked' ? fldCols : LEADER_FLD_COLS} seasons={leaderSeasons.fielding} qual={qual}
              onOpenPlayer={onOpenPlayer} onSeeAll={seeAll} seeAllHref={seeAllHref} />
          )
        ) : waiting ? (
          <LeadersBoardSkeleton side={side} view={view} />
        ) : side === 'hitting' ? (
          <LeadersBoard side="hitting" view={view} cols={hitCols} seasons={leaderSeasons.batting} qual={qual}
            onOpenPlayer={onOpenPlayer} onSeeAll={seeAll} seeAllHref={seeAllHref} />
        ) : (
          <LeadersBoard side="pitching" view={view} cols={pitCols} seasons={leaderSeasons.pitching} qual={qual}
            onOpenPlayer={onOpenPlayer} onSeeAll={seeAll} seeAllHref={seeAllHref} />
        )}
      </Box>
    </Box>
  )
}

/** Every board past the season tables and Leaders: Bests, Find and the Analysis boards, each behind its
 *  own chunk. */
export function BoardPane({ source, side, boardSide, findSide, teams, players, lines, fielding, linesIn, games,
  scope, findQuery, setFindQuery, onFindSide, findScopes, trackedOffered, bestsGrain, onBestsGrain, charts, chartFilters, onOpenPlayer, onOpenGame, onOpenTeam }: {
  source: Source
  side: Side
  boardSide: BallSide
  findSide: FinderBoardSide
  teams: WpblTeam[]
  players: WpblPlayer[]
  lines: { batting: WpblBattingLine[]; pitching: WpblPitchingLine[] }
  fielding: WpblFieldingLine[] | null
  linesIn: boolean
  games: WpblGame[]
  scope: SeasonScope
  findQuery: Omit<FinderQuery, 'scope'>
  setFindQuery: (q: Omit<FinderQuery, 'scope'>) => void
  onFindSide: (s: FinderBoardSide) => void
  /** The phone's year and games slice, which Find offers under "+ Add" rather than in a sheet. */
  findScopes?: FinderScope[]
  trackedOffered: boolean
  /** Bests' grain, held by StatsView so the address can carry it. */
  bestsGrain: BestsGrain
  onBestsGrain: (g: BestsGrain) => void
  charts: ChartInputs | null
  chartFilters: ChartFilters
  onOpenPlayer: (p: WpblPlayer) => void
  onOpenGame?: (g: WpblGame) => void
  onOpenTeam?: (t: WpblTeam) => void
}) {
  return (!linesIn && (source === 'bests' || source === 'find' || source === 'draft' || source === 'runs'))
    || (source === 'find' && side === 'fielding' && fielding == null) ? (
    // Bests, Find, Draft and Run value read the box-score lines, which a tab opened on a board
    // the stored seasons answer has not read yet; Find on Fielding the fielding lines too.
    <SubViewFallback />
  ) : source === 'bests' ? (
    // FULL BLEED for the same reason Run value is, and the board caps and centers inside
    // it: below `sm` the bleed is `calc(100vw - 24px)`, which is WIDER than the page
    // column, and those 8px are the difference between a name fitting and being clipped at
    // the reader's Large text setting. The cap simply never binds on a phone.
    <Box sx={fullBleedSx}>
      <Suspense fallback={<SubViewFallback />}>
        <WpblBestsView side={boardSide} players={players} batting={lines.batting}
          pitching={lines.pitching} games={games} scope={scope} grain={bestsGrain} onGrain={onBestsGrain}
          onOpenPlayer={onOpenPlayer} onOpenGame={onOpenGame} />
      </Suspense>
    </Box>
  ) : source === 'find' ? (
    <Box sx={fullBleedSx}>
      <Suspense fallback={<SubViewFallback />}>
        <WpblFindView side={findSide} teams={teams} players={players} batting={lines.batting}
          pitching={lines.pitching} fielding={fielding ?? []} games={games}
          query={{ ...findQuery, scope }} onQuery={q => setFindQuery(q)} onSide={onFindSide} extraScopes={findScopes}
          onOpenPlayer={onOpenPlayer} onOpenGame={onOpenGame} />
      </Suspense>
    </Box>
  ) : source === 'pitches' ? (
    <Suspense fallback={<SubViewFallback />}>
      <WpblPitchView side={boardSide} teams={teams} games={games} scope={scope} trackedVisible={trackedOffered} onOpenPlayer={onOpenPlayer} />
    </Suspense>
  ) : source === 'charts' ? (
    charts == null ? <SubViewFallback /> : (
      // Full-bleed like the table: in the 720px page column two charts side by side were 340px each
      // beside a band of empty page on either side.
      <Box sx={fullBleedSx}>
      <Suspense fallback={<SubViewFallback />}>
        <WpblChartsView side={boardSide} teams={teams} players={players} games={games} scope={scope}
          batting={charts.batting} pitching={charts.pitching} league={charts.league}
          fWeights={charts.fWeights} {...chartFilters} onOpenPlayer={onOpenPlayer} onOpenTeam={onOpenTeam} />
      </Suspense>
      </Box>
    )
  ) : source === 'umpires' ? (
    // Full-bleed for the same 8px reason as Run value below; the board caps its own column.
    <Box sx={fullBleedSx}>
      <Suspense fallback={<SubViewFallback />}>
        <WpblUmpiresView games={games} teams={teams} scope={scope} />
      </Suspense>
    </Box>
  ) : source === 'draft' ? (
    <Suspense fallback={<SubViewFallback />}>
      <WpblDraftValue side={boardSide} players={players} batting={lines.batting}
        pitching={lines.pitching} games={games} onOpenPlayer={onOpenPlayer} />
    </Suspense>
  ) : source === 'runs' ? (
    // STILL FULL-BLEED, with the content inside capped and centered, even though the board is one
    // sentence, one list and one collapsed explainer with nothing to spend width on.
    //
    // Dropping the bleed looks identical on a desktop and is wrong on a PHONE: `FULL_BLEED_W` is
    // `calc(100vw - 24px)` there, which is 351px on a 375px screen against the page column's 343,
    // so below `sm` the bleed is the WIDER of the two. Those 8px are real: at the Large text
    // setting, losing them clips names off the leaderboard.
    //
    // So the box keeps the width at every size and `RunValueView` decides what to do with it:
    // nothing on a phone, where the cap never binds, and a centered column on a desktop.
    <Box sx={fullBleedSx}>
      <Suspense fallback={<SubViewFallback />}>
        <WpblRunValueView side={side === 'overall' ? 'overall' : boardSide} teams={teams} games={games} battingLines={lines.batting} pitchingLines={lines.pitching}
          onOpenPlayer={onOpenPlayer} />
      </Suspense>
    </Box>
  ) : null
}
