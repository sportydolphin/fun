import { supabase } from '../../lib/supabase'
import { ROSTER_SEASON } from '../offseason2027'
import { safe, ownerWrite } from './core'

// wpbl_draft_night: whether the draft is being announced now. The owner's switch (/admin → Draft).

/** Null when the read failed, so a dropped poll never reads as the draft having ended. */
export async function fetchDraftLive(): Promise<boolean | null> {
  const rows = await safe<{ live: boolean }[] | null>('fetchDraftLive', () =>
    supabase.from('wpbl_draft_night').select('live').eq('season', ROSTER_SEASON), null)
  return rows && (rows[0]?.live ?? false)
}

export function saveDraftLive(live: boolean): Promise<boolean> {
  // An upsert, not an update: row security turns another account's update into zero rows and no error.
  return ownerWrite('saveDraftLive', () => supabase.from('wpbl_draft_night')
    .upsert({ season: ROSTER_SEASON, live, updated_at: new Date().toISOString() }))
}
