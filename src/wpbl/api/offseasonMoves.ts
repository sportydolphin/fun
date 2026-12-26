import { supabase } from '../../lib/supabase'
import type { WpblRosterMove } from '../types'
import { safe, once, isFreshSlow, ownerWrite } from './core'

// Roster moves (wpbl_roster_moves): the re-signings and trades, and later the draft and free agency, recorded
// by hand from /admin. One small table, read whole: a season is at most a few dozen rows per team.

let movesCache: { data: WpblRosterMove[]; at: number } | null = null

export function getCachedWpblRosterMoves(): WpblRosterMove[] | null { return movesCache?.data ?? null }

// THIS BROWSER'S LAST READ, kept only as a shape hint for the rosters page's loading state: which
// players a move has placed decides where every row below it lands, and nothing else can
// know that before the read. Never drawn as data. Missing, unreadable or blocked storage just
// means a first visit's shape (nobody re-signed).
const STORE_KEY = 'sd:wpbl-roster-moves'

export function getStoredWpblRosterMoves(): WpblRosterMove[] | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null')
    return Array.isArray(v) ? (v as WpblRosterMove[]) : null
  } catch { return null }
}

function storeMoves(data: WpblRosterMove[]) {
  // The table is never empty again once a season has started, so an empty answer is not worth keeping.
  if (!data.length) return
  try { localStorage.setItem(STORE_KEY, JSON.stringify(data)) } catch { /* storage off or full */ }
}

/** Fired after an owner write, so an open rosters page or player card redraws without a reload. */
export const ROSTER_MOVES_CHANGED_EVENT = 'wpbl:roster-moves-changed'

const COLUMNS = 'id,season,kind,player_id,player_name,team_id,from_team_id,trade_id,pick_team_id,draft_round,draft_pick,announced_on,source_url'

export function fetchWpblRosterMoves(): Promise<WpblRosterMove[]> {
  return readWpblRosterMoves().then(m => m ?? [])
}

/**
 * The same read, null when it failed with nothing held. A blip then never reads as a draft with no
 * picks: the console offered pick 1 again until it was reloaded (the Dec 25, 2026 rehearsal).
 * `again` asks whatever this browser already holds.
 */
export function readWpblRosterMoves(again = false): Promise<WpblRosterMove[] | null> {
  if (!again && isFreshSlow(movesCache)) return Promise.resolve(movesCache!.data)
  return once('rosterMoves', async () => {
    const data = await safe<WpblRosterMove[] | null>('fetchWpblRosterMoves', () =>
      supabase.from('wpbl_roster_moves').select(COLUMNS)
        .order('announced_on', { ascending: false })
        .order('id', { ascending: false }),
      null)
    // A FAILED READ KEEPS WHAT IS HELD and is not cached, so the next one asks again.
    if (!data) return movesCache?.data ?? null
    movesCache = { data, at: Date.now() }
    storeMoves(data)
    return data
  })
}

function changed() {
  // Out of date rather than gone, for the same reason.
  if (movesCache) movesCache = { ...movesCache, at: 0 }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(ROSTER_MOVES_CHANGED_EVENT))
}

export type NewRosterMove = Omit<WpblRosterMove, 'id'>

export async function saveWpblRosterMove(move: NewRosterMove): Promise<boolean> {
  const ok = await ownerWrite('saveWpblRosterMove', () => supabase.from('wpbl_roster_moves').insert(move))
  if (ok) changed()
  return ok
}

/**
 * Every row of one trade in a single insert. A trade saved a row at a time reached readers in
 * pieces: the Instagram watch pushes whatever traded rows it finds unpushed, hourly, so a run
 * between two saves sent half the trade ("Boston gets Zettlemoyer") on its own.
 */
export async function saveWpblTrade(rows: NewRosterMove[]): Promise<boolean> {
  if (!rows.length) return false
  const ok = await ownerWrite('saveWpblTrade', () => supabase.from('wpbl_roster_moves').insert(rows))
  if (ok) changed()
  return ok
}

export async function deleteWpblRosterMove(id: number): Promise<boolean> {
  const ok = await ownerWrite('deleteWpblRosterMove', () => supabase.from('wpbl_roster_moves').delete().eq('id', id))
  if (ok) changed()
  return ok
}
