import { pickLabel, type Transaction } from '../offseason2027'
import type { NewsDraft, NewsStory } from '../api/news'
import type { WpblPlayer, WpblTeam } from '../types'
import { mentionsIn, tagKey, type NewsTagRef } from './mentions'
import { newsDay } from './ui'

// How a story or a video hangs on a roster move: by a tag, the same one the editor's transaction
// picker sets, so a writeup attached from the feed and one attached in the editor are one thing.

/** The tag a transaction is attached by: its trade, or its one move. */
export const transactionTag = (t: Transaction): NewsTagRef => t.trade && t.legs[0].move.trade_id
  ? { kind: 'trade', id: t.legs[0].move.trade_id }
  : { kind: 'move', id: String(t.legs[0].move.id) }

/** The transaction's tag and the players and teams it names. Attaching tags them too, so a
 *  team or player filter finds the writeup; the writer can take them off again. */
export function transactionTags(t: Transaction): NewsTagRef[] {
  const out: NewsTagRef[] = [transactionTag(t)]
  for (const l of t.legs) {
    if (l.move.player_id) out.push({ kind: 'player', id: l.move.player_id })
    out.push({ kind: 'team', id: l.kind === 'pick' ? l.to : l.move.team_id })
  }
  return out
}

/** Tags with a transaction's added, each once. */
export function withTransaction(tags: readonly NewsTagRef[], t: Transaction): NewsTagRef[] {
  const seen = new Set(tags.map(tagKey))
  return [...tags, ...transactionTags(t).filter(x => !seen.has(tagKey(x)) && seen.add(tagKey(x)))]
}

/** Whether a post is attached to a transaction, by the trade's tag or any of its legs' moves. */
export function attachedTo(post: Pick<NewsStory, 'tags'>, t: Transaction): boolean {
  const keys = new Set([tagKey(transactionTag(t)), ...t.legs.map(l => `move:${l.move.id}`)])
  return post.tags.some(x => keys.has(tagKey(x)))
}

/** Tags with the transaction's own tags (the trade and its legs' moves) taken off. */
export function withoutTransaction(tags: readonly NewsTagRef[], t: Transaction): NewsTagRef[] {
  const keys = new Set([tagKey(transactionTag(t)), ...t.legs.map(l => `move:${l.move.id}`)])
  return tags.filter(x => !keys.has(tagKey(x)))
}

/** "Nov 21 · Zettlemoyer, 6th-round pick": a transaction in one line. */
export function transactionLabel(t: Transaction, byId: Map<string, WpblPlayer>): string {
  return `${newsDay(t.announced_on)} · ${transactionNames(t, byId)}`
}

export function transactionNames(t: Transaction, byId: Map<string, WpblPlayer>): string {
  return t.legs.map(l => l.kind === 'pick' ? pickLabel(l.round)
    : (l.move.player_id ? byId.get(l.move.player_id)?.name : null) ?? l.move.player_name ?? '').filter(Boolean).join(', ')
}

/** Whether a transaction matches what was typed into the picker: a name, a team, a city. */
export function transactionMatches(t: Transaction, query: string, byId: Map<string, WpblPlayer>, teams: readonly WpblTeam[]): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const teamIds = new Set(t.legs.flatMap(l => [l.kind === 'pick' ? l.to : l.move.team_id, l.kind === 'pick' ? l.from : l.move.from_team_id]))
  const hay = [
    transactionNames(t, byId),
    ...teams.filter(x => teamIds.has(x.id)).flatMap(x => [x.name, x.city, x.id]),
    ...t.legs.map(l => l.move.kind),
  ].join(' ').toLowerCase()
  return q.split(/\s+/).every(w => hay.includes(w))
}

/** Whether the database will take a save, a status change or a delete on this post from this reader:
 *  the owner any post, a writer only their own and only while it is unpublished (news_save_post,
 *  news_delete_post). The UI draws only what will work, rather than letting a tap find out. */
export function canChangePost(p: Pick<NewsStory, 'author_id' | 'status'>, userId: string | null | undefined, owner: boolean): boolean {
  return owner || (!!userId && p.author_id === userId && p.status !== 'published')
}

/** Whether the database will let this reader attach this post or take it off (news_attach): their own
 *  in any status, since a live story's words stay as approved. */
export const canAttachPost = (p: Pick<NewsStory, 'author_id'>, userId: string | null | undefined, owner: boolean): boolean =>
  owner || (!!userId && p.author_id === userId)

/** A saved post as the editor holds it: the tag bar keeps only what the body does not already say. */
export function draftOf(s: NewsStory): NewsDraft {
  const mentioned = new Set(mentionsIn(s.body).map(m => `${m.kind}:${m.id}`))
  return {
    id: s.id, kind: s.kind, title: s.title, dek: s.dek ?? '', body: s.body, cover_url: s.cover_url ?? '',
    sources: s.sources, tags: s.tags.filter(t => !mentioned.has(tagKey(t))),
  }
}

export const STATUS_LABEL: Record<NewsStory['status'], string> = { draft: 'Draft', review: 'In review', published: 'Published' }
