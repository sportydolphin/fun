import { supabase } from '../../lib/supabase'
import { safe, fetchAllPaged } from './core'
import type { NewsTagKind, NewsTagRef } from '../news/mentions'
import { devNewsOn } from '../dev/devNews'

// The dev menu's sample feed (dev/devNews.ts). The dynamic import sits inside each
// `import.meta.env.DEV` branch, not in a helper, so a production build can prove it dead and drop the
// samples' chunk (the reason AdminUsers.tsx gives for its fake roster).

// WPBL NOW (docs/NEWS_DESK.md). While the desk is a tester preview, every read here returns
// nothing for anyone but the owner, testers and writers: the RLS policies in
// 20261206074041_add_wpbl_now_news_desk.sql are the gate, not the UI. None of these tables may go
// on the edge-cache list (functions/CLAUDE.md): who can read them depends on who is asking.
//
// Writes go through definer functions, never the tables: a post and its tags save together.

export interface NewsAuthor { user_id: string; display_name: string; bio: string | null; photo_url: string | null }

export interface NewsTopic { slug: string; label: string; sort: number }

export type NewsStatus = 'draft' | 'review' | 'published'

/** A link a story rests on. The label is optional; sources.ts names the site when it is missing. */
export interface NewsSource { url: string; label: string | null }

export interface NewsStory {
  id: string
  slug: string
  kind: 'story' | 'note' | 'video'
  title: string
  dek: string | null
  /** Empty in the feed, which does not read bodies; the story and the desk read it. */
  body: string
  cover_url: string | null
  /** Null once the writer has deleted their account; the story stays. */
  author_id: string | null
  status: NewsStatus
  published_at: string | null
  updated_at: string
  /** When the words last changed after it was published; null when they have not. */
  edited_at?: string | null
  /** Why an approver sent it back, and who; null once it is sent again or published. */
  review_note?: string | null
  review_note_by?: string | null
  sources: NewsSource[]
  tags: NewsTagRef[]
  author: NewsAuthor | null
}

interface TagRow {
  kind: NewsTagKind
  player_id: string | null; team_id: string | null; game_id: string | null; move_id: number | null
  trade_id: string | null; video_id: string | null; topic: string | null
}

type PostRow = Omit<NewsStory, 'tags' | 'author' | 'body' | 'sources'> & {
  body?: string
  sources: NewsSource[] | null
  news_post_tags: TagRow[] | null
  news_authors: NewsAuthor | null
}

const BASE = 'id,slug,kind,title,dek,cover_url,author_id,status,published_at,updated_at,edited_at,sources'
// What the desk and one story read on top: the text, and why an approver sent it back. The feed takes
// neither, and it is the read other pages (the draft page) share.
const FULL = `${BASE},body,review_note,review_note_by`
const EMBED = 'news_post_tags(kind,player_id,team_id,game_id,move_id,trade_id,video_id,topic),news_authors(user_id,display_name,bio,photo_url)'

function tagOf(t: TagRow): NewsTagRef {
  const id = t.player_id ?? t.team_id ?? t.game_id ?? (t.move_id != null ? String(t.move_id) : null)
    ?? t.trade_id ?? t.video_id ?? t.topic ?? ''
  return { kind: t.kind, id }
}

const toStory = (r: PostRow): NewsStory => ({
  id: r.id, slug: r.slug, kind: r.kind, title: r.title, dek: r.dek, body: r.body ?? '',
  cover_url: r.cover_url, author_id: r.author_id, status: r.status, published_at: r.published_at,
  updated_at: r.updated_at, edited_at: r.edited_at, review_note: r.review_note, review_note_by: r.review_note_by,
  sources: (r.sources ?? []).filter(x => x && typeof x.url === 'string'),
  tags: (r.news_post_tags ?? []).map(tagOf).filter(t => t.id !== ''),
  author: r.news_authors,
})

/** `safe`, but a failed read throws. A page has to tell "no such story" from "could not ask". */
async function strict<T>(label: string, run: () => PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const data = await safe<unknown>(label, run, null)
  if (data === null) throw new Error(`${label} failed`)
  return data as T
}

const PAGE = 1000

/** Every published story, newest first, without bodies. Empty for a reader outside the preview;
 *  throws when the read failed. */
export async function fetchNewsFeed(): Promise<NewsStory[]> {
  if (import.meta.env.DEV && devNewsOn()) return (await import('../dev/devNewsSamples')).devNewsStories()
  const out: PostRow[] = []
  for (let from = 0; ; from += PAGE) {
    const rows = await strict<PostRow[]>('fetchNewsFeed', () =>
      supabase.from('news_posts').select(`${BASE},${EMBED}`).eq('status', 'published')
        .order('published_at', { ascending: false }).order('id').range(from, from + PAGE - 1))
    out.push(...rows)
    if (rows.length < PAGE) return out.map(toStory)
  }
}

/** The newest published posts tagged with one player or team. */
export async function fetchNewsAbout(kind: 'player' | 'team', id: string, limit: number): Promise<NewsStory[]> {
  if (import.meta.env.DEV && devNewsOn()) {
    const all = await (await import('../dev/devNewsSamples')).devNewsStories()
    return all.filter(s => s.status === 'published' && s.tags.some(t => t.kind === kind && t.id === id)).slice(0, limit)
  }
  // Two embeds of one table: `about` picks the posts, and the plain one still brings every tag.
  const rows = await safe<PostRow[]>('fetchNewsAbout', () =>
    supabase.from('news_posts').select(`${BASE},${EMBED},about:news_post_tags!inner(kind)`).eq('status', 'published')
      .eq(kind === 'player' ? 'about.player_id' : 'about.team_id', id)
      .order('published_at', { ascending: false }).order('id').limit(limit) as unknown as PromiseLike<{ data: PostRow[] | null; error: unknown }>, [])
  return rows.map(toStory)
}

/** One story with its body, by slug: published for a tester, any status for its writer or the owner.
 *  Null when there is none; throws when the read failed. */
export async function fetchNewsStory(slug: string): Promise<NewsStory | null> {
  if (import.meta.env.DEV && devNewsOn()) return (await (await import('../dev/devNewsSamples')).devNewsStories()).find(s => s.slug === slug) ?? null
  const rows = await strict<PostRow[]>('fetchNewsStory', () =>
    supabase.from('news_posts').select(`${FULL},${EMBED}`).eq('slug', slug).limit(1))
  return rows[0] ? toStory(rows[0]) : null
}

/** One story by id, for the story page after an edit: a draft's slug follows its headline. */
export async function fetchNewsStoryById(id: string): Promise<NewsStory | null> {
  if (import.meta.env.DEV && devNewsOn()) return (await (await import('../dev/devNewsSamples')).devNewsStories()).find(s => s.id === id) ?? null
  const rows = await strict<PostRow[]>('fetchNewsStoryById', () =>
    supabase.from('news_posts').select(`${FULL},${EMBED}`).eq('id', id).limit(1))
  return rows[0] ? toStory(rows[0]) : null
}

/** The desk's list (RLS): the reader's own posts in every status and everyone's in review or live. The
 *  owner reads drafts too. */
export async function fetchNewsDeskPosts(): Promise<NewsStory[]> {
  if (import.meta.env.DEV && devNewsOn()) return (await import('../dev/devNewsSamples')).devNewsStories()
  const rows = await fetchAllPaged<PostRow>('fetchNewsDeskPosts', (from, to) =>
    supabase.from('news_posts').select(`${FULL},${EMBED}`)
      .order('updated_at', { ascending: false }).order('id').range(from, to) as unknown as PromiseLike<{ data: PostRow[] | null; error: unknown }>)
  return rows.map(toStory)
}

export function fetchNewsTopics(): Promise<NewsTopic[]> {
  return safe('fetchNewsTopics', () =>
    supabase.from('news_topics').select('slug,label,sort').order('sort').order('slug'), [] as NewsTopic[])
}

/** The writer's own byline. Null when there is none; throws when the read failed. */
export async function fetchMyNewsAuthor(userId: string): Promise<NewsAuthor | null> {
  const rows = await strict<NewsAuthor[]>('fetchMyNewsAuthor', () =>
    supabase.from('news_authors').select('user_id,display_name,bio,photo_url').eq('user_id', userId).limit(1))
  return rows[0] ?? null
}

/** What a save or a status change said back: ok, or the database's reason, shown to the writer. */
export interface NewsWriteResult { ok: boolean; id?: string; error?: string }

const failed = (error: unknown): NewsWriteResult =>
  ({ ok: false, error: (error as { message?: string } | null)?.message ?? 'Save failed' })

export async function saveMyNewsAuthor(displayName: string, bio: string): Promise<NewsWriteResult> {
  const { error } = await supabase.rpc('news_save_my_author', { p_display_name: displayName, p_bio: bio })
  return error ? failed(error) : { ok: true }
}

export interface NewsDraft {
  id: string | null
  kind: NewsStory['kind']
  title: string
  dek: string
  body: string
  cover_url: string
  sources: NewsSource[]
  tags: NewsTagRef[]
}

/** `seen` is the post's updated_at as this editor last read it. The database refuses a save made from
 *  an older version, so two people on one post cannot overwrite each other. */
export async function saveNewsPost(d: NewsDraft, seen: string | null = null): Promise<NewsWriteResult> {
  const { data, error } = await supabase.rpc('news_save_post', {
    p_id: d.id, p_kind: d.kind, p_title: d.title.trim(), p_dek: d.dek.trim(), p_body: d.body,
    p_cover_url: d.cover_url.trim(), p_tags: d.tags, p_seen: seen,
    // Blank rows are the editor's empty inputs, not sources.
    p_sources: d.sources.map(x => ({ url: x.url.trim(), label: x.label?.trim() || null })).filter(x => x.url !== ''),
  })
  return error ? failed(error) : { ok: true, id: data as string }
}

/** Hangs a post on a transaction or takes it off. Unlike a save, a writer may do this to their own
 *  published post: the words stay as approved (news_attach). */
export async function attachNewsPost(id: string, t: { move: number | null; trade: string | null }, on: boolean): Promise<NewsWriteResult> {
  const { error } = await supabase.rpc('news_attach', { p_id: id, p_move: t.move, p_trade: t.trade, p_on: on })
  return error ? failed(error) : { ok: true }
}

/** Headlines of the posts hanging on a move or a trade, any status; null when the read failed. */
export async function fetchPostsOnTransaction(t: { move: number; trade: string | null }): Promise<string[] | null> {
  const { data, error } = await supabase.from('news_post_tags').select('post_id,news_posts(title)')
    .or(t.trade ? `move_id.eq.${t.move},trade_id.eq.${t.trade}` : `move_id.eq.${t.move}`)
  if (error) return null
  const rows = data as unknown as { post_id: string; news_posts: { title: string } | null }[]
  return [...new Map(rows.map(r => [r.post_id, r.news_posts?.title ?? 'Untitled'])).values()]
}

/** The post's version now, for the next save after one of ours. Null when it could not be read, which
 *  the database takes as "do not check". */
export async function fetchNewsVersion(id: string): Promise<string | null> {
  const { data } = await supabase.from('news_posts').select('updated_at').eq('id', id).limit(1)
  return (data?.[0] as { updated_at: string } | undefined)?.updated_at ?? null
}

export async function setNewsStatus(id: string, status: NewsStatus, note: string | null = null, seen: string | null = null): Promise<NewsWriteResult> {
  const { error } = await supabase.rpc('news_set_status', { p_id: id, p_status: status, p_note: note, p_seen: seen })
  return error ? failed(error) : { ok: true }
}

export async function deleteNewsPost(id: string): Promise<NewsWriteResult> {
  const { error } = await supabase.rpc('news_delete_post', { p_id: id })
  return error ? failed(error) : { ok: true }
}

/** One kind's count on a post, and whether the reader gave it. */
export interface NewsReactionCount { post_id: string; kind: string; n: number; mine: boolean }

/** Reaction counts for these posts. Never who reacted: the table has no read policy, and the
 *  definer function answers only for published posts the caller may read. */
export function fetchNewsReactions(postIds: string[]): Promise<NewsReactionCount[]> {
  if (postIds.length === 0) return Promise.resolve([])
  return safe('fetchNewsReactions', () =>
    supabase.rpc('news_reaction_counts', { p_post_ids: postIds }), [] as NewsReactionCount[])
}

/** Adds the reader's reaction of this kind or takes it back; the post's counts afterward, or null
 *  when the database refused (signed out, or a post the reader cannot see). */
export async function toggleNewsReaction(postId: string, kind: string): Promise<NewsReactionCount[] | null> {
  const { data, error } = await supabase.rpc('news_toggle_reaction', { p_post_id: postId, p_kind: kind })
  return error ? null : (data as NewsReactionCount[] | null) ?? []
}
