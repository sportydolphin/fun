// WPBL NOW's @-mentions and tags (docs/NEWS_DESK.md, "Tags").
//
// A mention is stored in a story's Markdown as `@[Shown name](player:<uuid>)` or
// `@[Boston](team:BOS)`. The id is the site's own (`wpbl_players.id`, never a feed id), so a link
// survives a name correction, and the shown name is only the fallback: the story draws the
// player's current name. Saving a draft derives tags from the tokens, so every name a writer links
// is a tag without a second step; the tag bar adds what the text does not name (a topic, a game).

export type NewsTagKind = 'player' | 'team' | 'game' | 'move' | 'trade' | 'video' | 'topic'

export interface NewsTagRef { kind: NewsTagKind; id: string }

export type MentionKind = 'player' | 'team'

export interface Mention { kind: MentionKind; id: string; text: string }

// The shown text cannot hold brackets or a newline; the id is a uuid or a team id.
const TOKEN = /@\[([^\]\n]{1,80})\]\((player|team):([A-Za-z0-9-]{1,40})\)/g

/** The token for one mention. Brackets in a name would end the token early, so they go. */
export function mentionToken(kind: MentionKind, id: string, text: string): string {
  const clean = text.replace(/[[\]\n]/g, '').trim().slice(0, 80) || kind
  return `@[${clean}](${kind}:${id})`
}

/** A body cut into plain runs and mentions, in order. */
export type MentionSegment = { type: 'text'; text: string } | ({ type: 'mention' } & Mention)

export function splitMentions(text: string): MentionSegment[] {
  const out: MentionSegment[] = []
  let last = 0
  for (const m of text.matchAll(TOKEN)) {
    const at = m.index ?? 0
    if (at > last) out.push({ type: 'text', text: text.slice(last, at) })
    out.push({ type: 'mention', kind: m[2] as MentionKind, id: m[3], text: m[1] })
    last = at + m[0].length
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) })
  return out
}

/** Every mention in a body, first appearance order, each once. */
export function mentionsIn(body: string): Mention[] {
  const seen = new Set<string>()
  const out: Mention[] = []
  for (const s of splitMentions(body)) {
    if (s.type !== 'mention') continue
    const key = `${s.kind}:${s.id}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ kind: s.kind, id: s.id, text: s.text })
  }
  return out
}

export const tagKey = (t: NewsTagRef): string => `${t.kind}:${t.id}`

/** The tags a save sends: the body's mentions, then the tag bar's own, each once. */
export function tagsForSave(body: string, manual: readonly NewsTagRef[]): NewsTagRef[] {
  const seen = new Set<string>()
  const out: NewsTagRef[] = []
  for (const t of [...mentionsIn(body).map(m => ({ kind: m.kind, id: m.id }) as NewsTagRef), ...manual]) {
    const k = tagKey(t)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(t)
  }
  return out
}

/**
 * The `@` the writer is typing after, if any: where it starts and what follows it up to the caret.
 * Only an `@` at the start or after a space or an opening bracket counts, so an email address
 * never opens the picker. Up to 30 characters with spaces allowed, since names have them.
 */
export function activeMention(value: string, caret: number): { start: number; query: string } | null {
  const before = value.slice(0, caret)
  const at = before.lastIndexOf('@')
  if (at < 0) return null
  if (at > 0 && !/[\s([]/.test(before[at - 1])) return null
  const query = before.slice(at + 1)
  if (query.length > 30 || /[\n@[\]()]/.test(query)) return null
  return { start: at, query }
}

/** `value` with `[start, end)` replaced, and where the caret goes after. */
export function replaceRange(value: string, start: number, end: number, insert: string): { value: string; caret: number } {
  return { value: value.slice(0, start) + insert + value.slice(end), caret: start + insert.length }
}

/** A headline as the slug the database will give it (news_slug_for), for the desk's preview link. */
export function slugPreview(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'story'
}
