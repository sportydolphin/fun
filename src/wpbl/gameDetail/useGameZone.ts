import { useEffect, useState } from 'react'
import { fetchWpblAllGameDetails, fetchWpblAllRunValuePlays, fetchWpblCalledPitches, fetchWpblAllPlayers } from '../api'
import type { UmpireLine, ZoneTotals } from '../derive/umpireCalls'
import { inSeason, seasonOf, gamesInSeason, isPostseasonGame, type SeasonScope } from '../season'
import type { WpblGame, WpblGameDetails } from '../types'

export type GameZone =
  | { state: 'none' }
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'ready'; game: ZoneTotals; season: UmpireLine; scope: SeasonScope }

/**
 * A final's plate umpire: their calls in this game, and their season.
 *
 * Whether there is anything to show is known from this game's own details (a final, with a plate
 * umpire on record), so the rows are drawn from the first paint and only their figures wait.
 *
 * THE SEASON LINE IS THE BOARD'S UNDER THE SLICE THE GAME IS IN: the regular season for a regular
 * season game, which is where the board opens, and regular season and playoffs for a playoff game,
 * which the link opens on (`scope`), so the game's figure is always part of the line beside it.
 *
 * THE WHOLE SEASON, NOT THE GAME. Expected comes from every other umpire's calls on pitches in the
 * same place and count that season (derive/umpireCalls.ts), and the season line is the same
 * arithmetic summed over the umpire's games, so a game's +3.1 adds up to the board's figure. It
 * reads the season's located calls and play log, the same cached reads the board makes (the play
 * log for each call's count, which the win-probability swing on this sheet has already asked for),
 * and every crew, about 40 small rows; the engine loads with them, so a game opened during a live
 * inning pays for none of it.
 */
export function useGameZone(game: WpblGame, games: readonly WpblGame[], details: WpblGameDetails | null): GameZone {
  const umpire = details?.ump_home?.trim() || null
  const season = seasonOf(game)
  const shown = game.status === 'final' && umpire != null && season != null && games.length > 0
  const [read, setRead] = useState<{ id: string; zone: GameZone } | null>(null)

  useEffect(() => {
    if (!shown || season == null) return
    let cancelled = false
    void (async () => {
      try {
        const schedule = [...games]
        const finals = gamesInSeason(schedule, season).filter(g => g.status === 'final').map(g => g.id)
        const [crews, engine, called, players, plays] = await Promise.all([
          fetchWpblAllGameDetails(), import('../derive/umpireCalls'), fetchWpblCalledPitches(finals), fetchWpblAllPlayers(),
          fetchWpblAllRunValuePlays(season),
        ])
        if (cancelled) return
        const ids = new Set(gamesInSeason(schedule, season).map(g => g.id))
        const umps = engine.plateUmpireMap(crews.filter(d => ids.has(d.game_id)))
        const scope: SeasonScope = isPostseasonGame(game) ? 'all' : 'regular'
        const heightOf = engine.heightsByFeedId(players)
        const zone = engine.umpireSeason(called, inSeason(plays, schedule, season), schedule, umps, scope, heightOf)
        const one = engine.umpireGame(zone.calls, game.id, heightOf)
        const line = one && zone.lines.find(l => l.umpire === one.umpire)
        setRead({ id: game.id, zone: one && line ? { state: 'ready', game: one, season: line, scope } : { state: 'failed' } })
      } catch {
        if (!cancelled) setRead({ id: game.id, zone: { state: 'failed' } })
      }
    })()
    return () => { cancelled = true }
  // `game` itself is read only for its id and whether it is a playoff game, neither of which changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, season, games, game.id])

  if (!shown) return { state: 'none' }
  return read?.id === game.id ? read.zone : { state: 'loading' }
}
