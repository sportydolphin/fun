import { BEST_ROWS } from '../../league/bests'
import type { WpblGame, WpblPlayer } from '../types'

// Bests' Pitch and Batted ball grains (docs/STATS_LAYOUT_PLAN.md, step 3): single TrackMan events
// ranked the way the Game grain ranks single games, so the record book reads alike across all three.
//
// RANKED ON THE FIGURE AS DRAWN. Two pitches at 71.24 and 71.21 mph both print 71.2, and a board
// numbering them 1 and 2 asserts an order the reader cannot see. So equal printed figures share a
// competition rank (1, 1, 3), and the cut runs through a tie, as `rankRows` in league/bests.ts does.

/** Game, or the side's tracked event (BestsView.tsx). On the address as `cols=pitch` / `cols=ball`. */
export type BestsGrain = 'game' | 'tracked'

/** The address's spelling of a grain on a side. */
export const bestsGrainParam = (side: 'hitting' | 'pitching', grain: BestsGrain): string | null =>
  grain === 'game' ? null : side === 'pitching' ? 'pitch' : 'ball'

/** Each side's boards, by key and title: the loaded board's and its loading shape's, so the two match. */
export const TRACKED_BESTS = {
  pitching: [{ key: 'fastestPitch', label: 'Fastest pitches' }, { key: 'quickestPitch', label: 'Quickest pitches' }],
  // The two xBA lists were the Tracked board's expected-stats cards: single balls, so Bests' too.
  hitting: [{ key: 'hardestHit', label: 'Hardest-hit balls' }, { key: 'longestBall', label: 'Longest balls' },
    { key: 'xbaOut', label: 'Highest-xBA outs' }, { key: 'xbaHit', label: 'Lowest-xBA hits' }],
} as const

/** What one row is, on each side. */
export const TRACKED_GRAIN_LABEL = { pitching: 'Single pitch', hitting: 'Single batted ball' } as const

/** One event on a board, in the Game grain's row shape (GameLineRow draws both). */
export interface TrackedBestRow {
  key: string
  rank: number
  tied: boolean
  value: number
  display: string
  detail: string
  player: WpblPlayer | null
  name: string
  teamId: string | null
  game: WpblGame | null
}

export interface TrackedEvent {
  key: string
  value: number
  detail: string
  player: WpblPlayer | null
  name: string
  teamId: string | null
  gameId: string
}

/**
 * Sort, rank and cut one list. `ascending` for a figure where less is the record (the quickest pitch).
 * Among equal figures the earlier game comes first, then the key, so a re-render cannot reshuffle.
 * Events whose game is not in `games` (unfinished, or out of the slice) are dropped here.
 */
export function rankEvents(
  events: readonly TrackedEvent[], games: ReadonlyMap<string, WpblGame>, display: (v: number) => string,
  ascending = false, limit = BEST_ROWS,
): TrackedBestRow[] {
  const dated = events.flatMap(e => {
    const game = games.get(e.gameId)
    return game ? [{ e, game, shown: display(e.value) }] : []
  })
  dated.sort((a, b) => {
    if (a.e.value !== b.e.value) return ascending ? a.e.value - b.e.value : b.e.value - a.e.value
    const ad = a.game.game_date ?? '', bd = b.game.game_date ?? ''
    if (ad !== bd) return ad < bd ? -1 : 1
    return a.e.key < b.e.key ? -1 : 1
  })
  const out: TrackedBestRow[] = []
  let rank = 0
  let prev: string | null = null
  for (let i = 0; i < dated.length; i++) {
    const { e, game, shown } = dated[i]
    if (shown !== prev) { rank = i + 1; prev = shown }
    if (out.length >= limit && shown !== out[out.length - 1].display) break
    out.push({ key: e.key, rank, tied: false, value: e.value, display: shown, detail: e.detail, player: e.player, name: e.name, teamId: e.teamId, game })
  }
  out.forEach((r, i) => {
    r.tied = (i > 0 && out[i - 1].rank === r.rank) || (i + 1 < out.length && out[i + 1].rank === r.rank)
  })
  return out
}
