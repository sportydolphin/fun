import { useEffect, useMemo, useState } from 'react'
import { fetchWpblAllPitchPlays, getCachedWpblAllPitchPlays } from './api'
import { aggregatePitchCodes, pitchQualifiers } from './derive/pitches'
import type { PitchProfile } from '../league/pitches'
import { wpblQualifiers } from './stats'
import { inSeason, gamesInSeason, type SeasonScope } from './season'
import type { WpblGame, WpblPitchPlay, WpblPlayer, WpblTeam } from './types'

// A player's pitch record from the league's pitch-by-pitch log, read for the season's Plate
// discipline table (player/statTables.ts). The numbers are the Pitches board's (derive/pitches.ts),
// read for one player.
//
// NO BLOCK OF ITS OWN since Dec 13, 2026. It drew a "Pitch mix" under the percentile panel: each
// pitch outcome (ball, called strike, whiff, foul, in play) as a bar from the league's share. The
// name promised pitch types, which the Pitch locations block already lists; its swinging strikes
// repeated Whiff% a few rows up; and its red and blue meant "better or worse than the league" a
// few inches under a scale where they mean a percentile. Its ground-out line did not move into the
// panel as GB%: no 2026 pitcher allowed the 92 tracked balls a 0.5-reliable GB% against needs
// (`npm run tracking-reliability`), so a percentile on it would rank luck.

type Side = 'pitching' | 'batting'

/** One side of a player's pitch record and the league's, or null below the bar (see usePitchProfiles). */
export interface PitchProfilePair { me: PitchProfile<WpblPlayer>; league: PitchProfile<WpblPlayer> }

/**
 * The player's pitch record from both sides, and the league's, for the slice on the card.
 *
 * Undefined while the play log is read, null for a side below the bar.
 *
 * THE BAR IS THE PITCHES BOARD'S, a third of it. A profile over a handful of pitches is noise wearing
 * a percentage sign, so a side under it draws no rates. The bar is a SEASON's, so the playoff
 * slice, a handful of games that the reader chose on purpose, only has to clear the 20-pitch floor.
 */
export function usePitchProfiles({ player, players, teams, games, season, scope }: {
  player: WpblPlayer
  players: WpblPlayer[]
  teams: WpblTeam[]
  /** The whole schedule, every year: `inSeason` needs it to place a play in its year. */
  games: WpblGame[]
  /** The year on the card, or null for every season (a career). */
  season: number | null
  scope: SeasonScope
}): Record<Side, PitchProfilePair | null> | undefined {
  // The card's season alone, or every season for a career. Cached app-wide and shared with the
  // Stats tab's Pitches board, so a reader who has opened either pays once.
  const [read, setRead] = useState<{ season: number | null; plays: WpblPitchPlay[] } | null>(() => {
    const cached = getCachedWpblAllPitchPlays(season)
    return cached ? { season, plays: cached } : null
  })
  useEffect(() => {
    let cancelled = false
    fetchWpblAllPitchPlays(season)
      .then(p => { if (!cancelled) setRead({ season, plays: p }) })
      // A failed read draws no rates, as a thin record does.
      .catch(() => { if (!cancelled) setRead({ season, plays: [] }) })
    return () => { cancelled = true }
  }, [season])
  const plays = read && read.season === season ? read.plays : null

  const seasonGames = useMemo(() => (season == null ? games : gamesInSeason(games, season)), [games, season])
  const board = useMemo(
    () => (plays ? aggregatePitchCodes(season == null ? plays : inSeason(plays, games, season), players, seasonGames, scope) : null),
    [plays, players, games, season, seasonGames, scope])
  const mins = useMemo(() => {
    const q = wpblQualifiers(teams, seasonGames)
    return pitchQualifiers(q.active ? q.teamGames : 0)
  }, [teams, seasonGames])

  return useMemo(() => {
    if (!board) return undefined
    const pair = (side: Side): PitchProfilePair | null => {
      const me = (side === 'pitching' ? board.pitchers : board.batters).find(p => p.player?.id === player.id)
      const min = side === 'pitching' ? mins.minPitcher : mins.minBatter
      const floor = scope === 'postseason' ? 20 : Math.max(20, min / 3)
      return me && me.pitches >= floor ? { me, league: board.league } : null
    }
    return { batting: pair('batting'), pitching: pair('pitching') }
  }, [board, mins, player.id, scope])
}
