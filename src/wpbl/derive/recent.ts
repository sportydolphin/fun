// The Players and Leaders boards over each player's last N games: who is hot, which a season total
// cannot say once a season is a month old.
//
// EACH PLAYER'S OWN LAST N, NOT THE LEAGUE'S LAST N DATES. A reliever's last five games are their last
// five appearances, and a player who sat out a week is measured on the games they played rather than
// on two box scores and an absence. Baseball-Reference's "Last 7 games" split, and the cut Find's "last
// N games" makes for one player (src/league/finder.ts).
//
// REGULAR SEASON ONLY, like every season total: a player's last five games in October would be two
// playoff games and three from September, which is neither slice.
//
// THE LINES PATH ALWAYS. The stored seasons are whole seasons, so a cut reads the box-score lines and
// the play log, as the boards do whenever the stored rows are stale.
import { scopedLines } from '../season'
import {
  QUALIFY_FLOOR_OUTS, QUALIFY_FLOOR_PA, QUALIFY_OUTS_PER_GAME, QUALIFY_PA_PER_GAME, type WpblQualifiers,
} from '../stats'
import type { WpblGame } from '../types'

export const RECENT_GAMES = [5, 10] as const
export type RecentGames = typeof RECENT_GAMES[number]

/** The `games` param's value for a cut, and back. */
export const recentParam = (n: RecentGames) => `last${n}`
export function parseRecent(v: string | null): RecentGames | null {
  const n = v ? Number(/^last(\d+)$/.exec(v)?.[1]) : NaN
  return (RECENT_GAMES as readonly number[]).includes(n) ? n as RecentGames : null
}

/** A game's place in the season: its date, then its first pitch (Find's `gameOrder`). */
const gameOrder = (g: Pick<WpblGame, 'game_date' | 'start_time' | 'id'>) => `${g.game_date} ${g.start_time ?? ''} ${g.id}`

/** Each player's last `n` regular-season games among `lines`, by player id. */
export function recentGameIds(
  lines: readonly { game_id: string; player_id: string | null }[], games: WpblGame[], n: number,
): Map<string, Set<string>> {
  const order = new Map(games.map(g => [g.id, gameOrder(g)]))
  const byPlayer = new Map<string, string[]>()
  for (const l of scopedLines([...lines], games, 'regular')) {
    if (!l.player_id || !order.has(l.game_id)) continue
    let ids = byPlayer.get(l.player_id)
    if (!ids) byPlayer.set(l.player_id, ids = [])
    if (!ids.includes(l.game_id)) ids.push(l.game_id)
  }
  const out = new Map<string, Set<string>>()
  for (const [id, ids] of byPlayer) {
    ids.sort((a, b) => (order.get(b)! < order.get(a)! ? -1 : order.get(b)! > order.get(a)! ? 1 : 0))
    out.set(id, new Set(ids.slice(0, n)))
  }
  return out
}

/** The lines in their player's last N games. */
export function recentLines<T extends { game_id: string; player_id: string | null }>(
  lines: T[], keep: Map<string, Set<string>>,
): T[] {
  return lines.filter(l => l.player_id != null && keep.get(l.player_id)?.has(l.game_id))
}

/** The rate-title bar over N games: the season bar's rate per team game, times N, with its floors.
 *  Always on, since every player on a cut has played the games it counts. */
export function recentQualifiers(n: number): WpblQualifiers {
  return {
    active: true,
    teamGames: n,
    minPa: Math.max(QUALIFY_FLOOR_PA, Math.round(QUALIFY_PA_PER_GAME * n)),
    minOuts: Math.max(QUALIFY_FLOOR_OUTS, Math.round(QUALIFY_OUTS_PER_GAME * n)),
    minG: 0,
  }
}
