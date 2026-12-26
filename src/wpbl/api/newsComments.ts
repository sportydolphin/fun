import { supabase } from '../../lib/supabase'
import { devNewsOn } from '../dev/devNews'

// WPBL NOW comments (docs/NEWS_DESK.md, "Comments"). The tables have no read policy: every read and
// write is a definer function (20261226120000_news_comments.sql), which checks the caller, runs the
// language filter and says in its error what was wrong. That error is what the reader is shown.

export type CommentStatus = 'visible' | 'held' | 'removed' | 'deleted'
/** `keep` puts back one that is hidden or removed, and clears the reports on one that is not. */
export type CommentAction = 'remove' | 'keep' | 'block' | 'unblock'

export interface NewsComment {
  id: string
  parent_id: string | null
  created_at: string
  status: CommentStatus
  /** Null, like the name, when the comment is not up; whoever holds the role still gets both. */
  body: string | null
  username: string | null
  mine: boolean
  reported: boolean
  author_blocked: boolean
}

export interface NewsThread {
  /** Whether new comments are taken: the post's switch and the site's together. */
  open: boolean
  site_on: boolean
  /** The reader holds the WPBL NOW role. */
  staff: boolean
  username: string | null
  blocked: boolean
  comments: NewsComment[]
}

export interface CommentResult { ok: boolean; error?: string }

/** `undefined` when the read failed, which the page says; null for a post without comments to show. */
export async function fetchNewsComments(postId: string): Promise<NewsThread | null | undefined> {
  if (import.meta.env.DEV && devNewsOn()) return (await import('../dev/devNewsSamples')).devNewsThread(postId)
  const { data, error } = await supabase.rpc('news_comments_for', { p_post: postId })
  return error ? undefined : (data as NewsThread | null)
}

async function call(fn: string, args: Record<string, unknown>): Promise<CommentResult> {
  const { error } = await supabase.rpc(fn, args)
  return error ? { ok: false, error: error.message || 'Save failed' } : { ok: true }
}

export const addNewsComment = (postId: string, parentId: string | null, body: string) =>
  call('news_comment_add', { p_post: postId, p_parent: parentId, p_body: body })
export const deleteNewsComment = (id: string) => call('news_comment_delete', { p_id: id })
export const reportNewsComment = (id: string) => call('news_comment_report', { p_id: id })
export const moderateNewsComment = (id: string, action: CommentAction) => call('news_comment_moderate', { p_id: id, p_action: action })
/** Comments on or off, for one post or, with none named, for all of them. */
export const switchNewsComments = (on: boolean, postId: string | null = null) => call('news_comments_switch', { p_on: on, p_post: postId })

/** The switch for every post. Null when it could not be read. */
export async function fetchCommentsOn(): Promise<boolean | null> {
  if (import.meta.env.DEV && devNewsOn()) return true
  const { data } = await supabase.from('news_settings').select('comments_on').limit(1)
  return (data?.[0] as { comments_on: boolean } | undefined)?.comments_on ?? null
}
