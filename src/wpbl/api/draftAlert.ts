import { supabase } from '../../lib/supabase'
import { ROSTER_SEASON } from '../offseason2027'
import { safe } from './core'

// The draft start push, as /admin → Draft sees it (wpbl_draft_alert). Sent by
// scripts/notify-draft-start.mjs, which a send wakes and which answers in the same row.

export interface DraftAlert {
  requested_at: string | null; finished_at: string | null; announced_at: string | null; note: string | null
  test_requested_at: string | null; test_finished_at: string | null; test_note: string | null
  /** Readers who asked for the push, can take one, and have not been told. */
  waiting: number
}

export function fetchDraftAlert(): Promise<DraftAlert | null> {
  return safe<DraftAlert | null>('fetchDraftAlert', () =>
    supabase.rpc('wpbl_draft_alert_status', { p_season: ROSTER_SEASON }) as unknown as PromiseLike<{ data: DraftAlert | null; error: unknown }>, null)
}

/** False when it was refused: already sent, asked for within the minute, or an error. */
export function sendDraftAlert(test: boolean): Promise<boolean> {
  return safe<boolean>('sendDraftAlert', () =>
    supabase.rpc('wpbl_draft_alert_send', { p_season: ROSTER_SEASON, p_test: test }) as unknown as PromiseLike<{ data: boolean | null; error: unknown }>, false)
}
