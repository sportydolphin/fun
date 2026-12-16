import type { Transaction } from '../offseason2027'
import type { NewsSource } from '../api/news'

// What a WPBL NOW item rests on (docs/NEWS_DESK.md, "facts only"). A story carries the links its
// writer gave; a roster move carries the post that announced it, usually the league's or a team's
// Instagram, though not every move is announced there, so a move may have none. A story about a
// move shows the move's source beside its own, so a writer never retypes it.

/** The name a source goes by when its writer gave none: the site, not the address. */
export function sourceSite(url: string): string {
  let host: string
  try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, '') } catch { return url }
  const known: [RegExp, string][] = [
    [/(^|\.)instagram\.com$/, 'Instagram'], [/(^|\.)(x|twitter)\.com$/, 'X'], [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'],
    [/(^|\.)facebook\.com$/, 'Facebook'], [/(^|\.)tiktok\.com$/, 'TikTok'], [/(^|\.)bsky\.app$/, 'Bluesky'],
  ]
  return known.find(([re]) => re.test(host))?.[1] ?? host
}

/** A source's label as drawn: the writer's, else the site. */
export const sourceLabel = (s: NewsSource): string => s.label?.trim() || sourceSite(s.url)

/** The post that announced a move or trade, if it was recorded with one. A trade's legs share it. */
export function transactionSource(t: Transaction): string | null {
  return t.legs.map(l => l.move.source_url?.trim()).find(u => u && /^https:\/\//.test(u)) ?? null
}

/** A story's sources and its moves' announcements, each address once, the writer's first. */
export function storySources(own: readonly NewsSource[], related: readonly Transaction[]): NewsSource[] {
  const seen = new Set<string>()
  const out: NewsSource[] = []
  for (const s of [...own, ...related.flatMap(t => {
    const url = transactionSource(t)
    return url ? [{ url, label: null }] : []
  })]) {
    if (seen.has(s.url)) continue
    seen.add(s.url)
    out.push(s)
  }
  return out
}
