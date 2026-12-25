import type { WpblRosterMove } from '../types'
import { fetchPostsOnTransaction } from '../api/news'

/**
 * Asks before a roster move with stories on it is deleted in /admin; true to go ahead. Entered again,
 * the move has a new id, so its stories stay live but hang on nothing until they are attached to the
 * new one (the move's Edit on /wpbl/news). A trade keeps its stories until its last row goes.
 */
export async function confirmMoveDelete(id: number, moves: readonly WpblRosterMove[]): Promise<boolean> {
  const trade = moves.find(m => m.id === id)?.trade_id ?? null
  const last = !!trade && !moves.some(m => m.id !== id && m.trade_id === trade)
  const titles = await fetchPostsOnTransaction({ move: id, trade: last ? trade : null })
  if (titles == null) return window.confirm('Could not check for attached stories. Delete this transaction anyway?')
  if (titles.length === 0) return true
  return window.confirm(`Attached: ${titles.map(t => `"${t}"`).join(', ')}. They will no longer be attached to a transaction. Delete it?`)
}
