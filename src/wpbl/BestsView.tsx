import { useDark } from '../ui/useDark'
import { lazy, Suspense, useMemo, type ReactNode } from 'react'
import { wpblBestGames } from './derive/bests'
import { wpblAccentFg } from './constants'
import { BestsBoards, BestsBoardSkeleton } from '../ui/bestsBoards'
import { BEST_ROWS } from '../league/bests'
import { TRACKED_BESTS, TRACKED_GRAIN_LABEL, type BestsGrain, type TrackedBestRow } from './derive/bestsTracked'
import { PageTabs } from '../ui/PageTabs'
import GameLineRow from './GameLineRow'
import { scopedGames, type SeasonScope } from './season'
import type { WpblBattingLine, WpblGame, WpblPitchingLine, WpblPlayer } from './types'

const WpblBestsTracked = lazy(() => import('./BestsTracked'))

// The Bests board: the best single game anyone had, by each of a handful of measures.
//
// It sits beside Players and Teams on the Stats tab because it answers a question those two
// cannot. The season table ranks people by what they accumulated; this ranks INDIVIDUAL
// NIGHTS, which is what a record book is and what a fan actually asks out loud ("what is the
// most strikeouts anyone has thrown in a game").
//
// THE ARITHMETIC IS ALL IN derive/bests.ts, which is also where the reasoning about what is
// ranked and what is deliberately missing lives. The layout is src/ui/bestsBoards.tsx and the row
// src/ui/gameLine.tsx, both shared with MLB's board. What is left here is WPBL's own inputs.
//
// THE GAME GRAIN COSTS NO FETCH. StatsView already holds every box-score line in the league and
// every player, both cached app-wide, and a line carries its own `game_id`. So it is a sort over
// arrays that were on the page the moment the tab opened.
//
// TWO GRAINS (Dec 2026, docs/STATS_LAYOUT_PLAN.md): a single game, or a single TrackMan event, the
// pitch on Pitching and the batted ball on Hitting (BestsTracked.tsx, which does fetch). One switch
// of two, not three tabs, because each side has exactly one tracked grain: Pitch and Batted ball
// hold the same place, so a side switch keeps the reader's grain and the row does not reflow.

/** Game and the side's tracked grain. One component for the board and the cold-load skeleton. */
export function BestsGrainTabs({ side, grain, onChange }: {
  side: 'hitting' | 'pitching'
  grain: BestsGrain
  onChange: (g: BestsGrain) => void
}) {
  return (
    <PageTabs sub mb={0} value={grain} onChange={v => onChange(v as BestsGrain)}
      options={[{ value: 'game', label: 'Game' }, { value: 'tracked', label: side === 'pitching' ? 'Pitch' : 'Batted ball' }]} />
  )
}

/** The tracked grain before its chunk and its reads land: the real titles over empty rows, under the
 *  tabs, the shape BestsTracked draws while it reads. */
export function BestsTrackedSkeleton({ side, tabs }: { side: 'hitting' | 'pitching'; tabs: ReactNode }) {
  return (
    <BestsBoards boards={TRACKED_BESTS[side].map(b => ({ ...b, unit: '', rows: [] as TrackedBestRow[], more: 0 }))}
      finals={0} gamesWord="tracked games" grain={TRACKED_GRAIN_LABEL[side]} above={tabs} loading
      skeleton={b => <BestsBoardSkeleton key={b.key} label={b.label} rows={BEST_ROWS} />} renderRow={() => null} />
  )
}

export default function WpblBestsView({
  side, players, batting, pitching, games, scope, grain = 'game', onGrain, onOpenPlayer, onOpenGame,
}: {
  side: 'hitting' | 'pitching'
  players: WpblPlayer[]
  batting: WpblBattingLine[]
  pitching: WpblPitchingLine[]
  games: WpblGame[]
  scope: SeasonScope
  grain?: BestsGrain
  onGrain?: (g: BestsGrain) => void
  onOpenPlayer?: (p: WpblPlayer) => void
  /** The board's second destination, and the reason StatsView had to start taking one: every
   *  other board on the tab opens a person, and this one opens the NIGHT as well. */
  onOpenGame?: (g: WpblGame) => void
}) {
  const isDark = useDark()
  const accent = wpblAccentFg(isDark)
  const boards = useMemo(
    () => wpblBestGames(side, batting, pitching, players, games, scope),
    [side, batting, pitching, players, games, scope])
  // THE COUNT HAS TO BE THE SCOPED ONE. The sentence under the tabs says how many games these
  // records are drawn from, and on Playoffs that is four, not the season's thirty-four: a
  // playoff record book under a line claiming the whole season is the page contradicting
  // itself, and the two slices are exactly the case where nobody would think to check.
  const finals = useMemo(
    () => scopedGames(games.filter(g => g.status === 'final'), scope).length, [games, scope])
  // "LEAGUE GAMES", not "regular-season games": the Teams board beside this shows G = 15 for each
  // team, and 30 regular-season games read as each team's count. The total is the league's.
  const gamesWord = scope === 'postseason' ? 'league playoff games' : 'league games'
  const tabs = onGrain ? <BestsGrainTabs side={side} grain={grain} onChange={onGrain} /> : null

  if (grain === 'tracked') {
    return (
      <Suspense fallback={<BestsTrackedSkeleton side={side} tabs={tabs} />}>
        <WpblBestsTracked side={side} players={players} batting={batting} pitching={pitching} games={games} scope={scope}
          tabs={tabs} onOpenPlayer={onOpenPlayer} onOpenGame={onOpenGame} />
      </Suspense>
    )
  }

  return (
    <BestsBoards boards={boards} finals={finals} gamesWord={gamesWord} above={tabs}
      renderRow={(r, i, b) => (
        <GameLineRow key={r.key} rank={r.rank} tied={r.tied} name={r.name} player={r.player} teamId={r.teamId}
          game={r.game} detail={r.detail} value={r.display} unit={b.unit} accent={accent}
          divider={i > 0} side={side} onOpenPlayer={onOpenPlayer} onOpenGame={onOpenGame} />
      )} />
  )
}
