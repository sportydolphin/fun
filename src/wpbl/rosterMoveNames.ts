// A roster move made for someone with no wpbl_players row carries a name and no id, and this is where
// the name becomes a player. Apart from offseason2027.ts, which the Instagram watch runs in plain Node
// and which therefore has no runtime imports.
//
// WHY THE MOVE KEEPS THE NAME. wpbl_roster_moves.player_id references wpbl_players, and a draft pool
// addition's id is its own table's: saving it was refused by the foreign key, so no pick of a new
// player could be recorded. Matching on read also means nothing has to be repointed in the spring:
// once the feed gives a pick a roster row, that row answers to the name (`poolOffRoster` drops the
// addition), and the pick follows.

import { foldName } from '../lib/fuzzyName'
import type { WpblPlayer, WpblRosterMove } from './types'

type Named = Pick<WpblRosterMove, 'player_id' | 'player_name'>

/**
 * The moves with each typed name given its player's id, accents and case ignored. A name two players
 * share is left alone: a wrong page is worse than none. For reading only; a pool addition's id must
 * never be written back (`moveSubject`).
 */
export function joinMoves<T extends Named>(moves: readonly T[], players: readonly Pick<WpblPlayer, 'id' | 'name'>[]): T[] {
  if (!moves.some(m => !m.player_id && m.player_name)) return moves as T[]
  const byName = new Map<string, string | null>()
  for (const p of players) {
    const key = foldName(p.name)
    byName.set(key, byName.has(key) ? null : p.id)
  }
  return moves.map(m => {
    const id = !m.player_id && m.player_name ? byName.get(foldName(m.player_name)) : null
    return id ? { ...m, player_id: id } : m
  })
}

/** How a move about this player is stored: by id with a roster row, by name without one. */
export function moveSubject(
  playerId: string | null, name: string | null, players: readonly Pick<WpblPlayer, 'id' | 'name' | 'pool'>[],
): { player_id: string | null; player_name: string | null } {
  const p = playerId ? players.find(x => x.id === playerId) : undefined
  if (p?.pool) return { player_id: null, player_name: p.name }
  return playerId ? { player_id: playerId, player_name: null } : { player_id: null, player_name: name?.trim() || null }
}
