import { supabase } from '../../lib/supabase'
import { safe, once, isFreshSlow, ownerWrite } from './core'

// The league's award winners (wpbl_league_award_winners), picked from /admin → Awards the morning
// each is revealed. The awards themselves, their titles and reveal days, are the constant in
// ../leagueAwards.ts; this is only who won. A handful of rows a season, read whole.

export interface WpblLeagueAwardWinner {
  season: number
  award_id: string
  player_id: string
  /** The team the winner played the season for, which the roster's team_id may no longer be. */
  team_id: string | null
  source_url: string | null
}

let cache: { data: WpblLeagueAwardWinner[]; at: number } | null = null

export function getCachedWpblLeagueAwardWinners(): WpblLeagueAwardWinner[] | null { return cache?.data ?? null }

// THIS BROWSER'S LAST READ, as the shape the first paint reserves: a player page that drew no
// award chip and then grew one would push the band down under the reader. Never drawn as data on
// its own; the read replaces it. Blocked or empty storage is a first visit's shape.
const STORE_KEY = 'sd:wpbl-league-award-winners'

export function getStoredWpblLeagueAwardWinners(): WpblLeagueAwardWinner[] | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null')
    return Array.isArray(v) ? (v as WpblLeagueAwardWinner[]) : null
  } catch { return null }
}

/** Fired after an owner write, so an open Home card or player page redraws without a reload. */
export const LEAGUE_AWARDS_CHANGED_EVENT = 'wpbl:league-awards-changed'

const COLUMNS = 'season,award_id,player_id,team_id,source_url'

export function fetchWpblLeagueAwardWinners(): Promise<WpblLeagueAwardWinner[]> {
  if (isFreshSlow(cache)) return Promise.resolve(cache!.data)
  return once('leagueAwardWinners', async () => {
    const data = await safe('fetchWpblLeagueAwardWinners', () =>
      supabase.from('wpbl_league_award_winners').select(COLUMNS)
        .order('season', { ascending: true })
        .order('award_id', { ascending: true }),
      [] as WpblLeagueAwardWinner[])
    cache = { data, at: Date.now() }
    // Stored even when empty: an award the owner cleared must not come back as a hint.
    try { localStorage.setItem(STORE_KEY, JSON.stringify(data)) } catch { /* storage off or full */ }
    return data
  })
}

function changed() {
  cache = null
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(LEAGUE_AWARDS_CHANGED_EVENT))
}

/** Names (or renames) an award's winner. An upsert on (season, award_id): a winner picked by
 *  mistake is corrected by picking again. */
export async function saveWpblLeagueAwardWinner(row: WpblLeagueAwardWinner): Promise<boolean> {
  const ok = await ownerWrite('saveWpblLeagueAwardWinner', () =>
    supabase.from('wpbl_league_award_winners')
      .upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: 'season,award_id' }))
  if (ok) changed()
  return ok
}

export async function clearWpblLeagueAwardWinner(season: number, awardId: string): Promise<boolean> {
  const ok = await ownerWrite('clearWpblLeagueAwardWinner', () =>
    supabase.from('wpbl_league_award_winners').delete().eq('season', season).eq('award_id', awardId))
  if (ok) changed()
  return ok
}
