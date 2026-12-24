// ─── WPBL NOW's review queue in the bell ─────────────────────────────────────────────────────────
//
// The in-site twin of the owner's "N stories to review" push (scripts/notify-photo-submissions.mjs
// sends both queues). Derived from news_posts on every refresh, so the line retracts once the queue
// is empty and the count is always the real one.
//
// RLS DECIDES WHO SEES IT. Only the owner and the people on the approver list (news_approvers) read
// other writers' stories in review; a writer's own is left out by `.neq('author_id', …)`, so a send
// for review never rings its author's bell. No email check stands in for the owner check.

import { buildNewsReview } from '../../../shared/notifications'
import type { NotificationPayload } from '../../../shared/notifications'
import type { NotificationContext, NotificationSource } from '../../lib/notifications'

export const newsReviewSource: NotificationSource = {
  id: 'wpbl-news-review',

  async evaluate(ctx: NotificationContext): Promise<NotificationPayload[]> {
    if (!ctx.userId) return []
    // Dynamic for the same reason as photoSubmissions.ts: the bell is in the entry chunk.
    const { supabase } = await import('../../lib/supabase')
    const { data, count, error } = await supabase.from('news_posts')
      .select('id,title', { count: 'exact' })
      .eq('status', 'review')
      .neq('author_id', ctx.userId)
      .order('updated_at', { ascending: false })
      .limit(1)
    if (error) throw error
    const newest = data?.[0] as { id: string; title: string } | undefined
    return count && newest ? [buildNewsReview({ count, newestId: newest.id, title: newest.title })] : []
  },
}
