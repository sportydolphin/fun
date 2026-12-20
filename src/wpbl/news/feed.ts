import type { WpblPlayer, WpblRosterMove } from '../types'
import { transactions, type Transaction } from '../offseason2027'
import type { NewsStory } from '../api/news'
import { parseYouTube } from './youtube'

// WPBL NOW's feed: stories and roster moves merged by date (docs/NEWS_DESK.md). THE MOVE IS THE
// ATOM: every recorded move is an item whether or not anyone wrote about it, so the page is never
// empty during a burst and never waits on a writer. A story tagged with a move or a trade is that
// move's writeup. Each piece of news is listed once: the story carries its move, and the move's own
// row leaves the list while its story is shown, except under Transactions, which lists every move
// on its own day with its stories as links. Before Dec 20, 2026 both were listed, and one re-signing
// with a story and a video read as four items.

export type FeedItem =
  /** `moves`: the transactions the story is a writeup of, drawn inside its row. */
  | { type: 'story'; key: string; at: string; story: NewsStory; moves: Transaction[] }
  | { type: 'move'; key: string; at: string; transaction: Transaction; writeups: NewsStory[] }
  /** The players the league added to the draft pool on one day: each addition is one of its posts,
   *  so a day is one announcement, and listing it as one item keeps a 20-name post from burying the feed. */
  | { type: 'pool'; key: string; at: string; players: WpblPlayer[]; source: string | null }

export interface FeedFilter {
  kind: 'all' | 'stories' | 'videos' | 'moves'
  team: string | null
  player: string | null
  topic: string | null
}

export const NO_FILTER: FeedFilter = { kind: 'all', team: null, player: null, topic: null }

/** A transaction's key as `transactions()` makes it, from a story's move or trade tag. */
const tagTransactionKey = (kind: string, id: string): string | null =>
  kind === 'trade' ? `t:${id}` : kind === 'move' ? `m:${id}` : null

/** The stories that are writeups of each transaction, keyed as `transactions()` keys them. */
export function writeupsByTransaction(stories: readonly NewsStory[], moves: readonly WpblRosterMove[]): Map<string, NewsStory[]> {
  // A story may tag one leg's move id where the transaction is a trade: fold it to the trade's key.
  const tradeOf = new Map(moves.filter(m => m.trade_id).map(m => [String(m.id), m.trade_id!]))
  const out = new Map<string, NewsStory[]>()
  for (const s of stories) {
    const keys = new Set<string>()
    for (const t of s.tags) {
      const trade = t.kind === 'move' ? tradeOf.get(t.id) : undefined
      const key = trade ? `t:${trade}` : tagTransactionKey(t.kind, t.id)
      if (key) keys.add(key)
    }
    for (const k of keys) out.set(k, [...(out.get(k) ?? []), s])
  }
  return out
}

/** The draft pool's additions (players carrying `pool`), one item per announcement day, A to Z. */
export function poolDays(players: readonly WpblPlayer[]): FeedItem[] {
  const byDay = new Map<string, WpblPlayer[]>()
  for (const p of players) {
    if (!p.pool) continue
    byDay.set(p.pool.announced_on, [...(byDay.get(p.pool.announced_on) ?? []), p])
  }
  return [...byDay].map(([day, ps]) => ({
    type: 'pool' as const, key: `p:${day}`, at: day,
    players: [...ps].sort((a, b) => a.name.localeCompare(b.name)),
    source: ps.find(p => p.pool?.source_url)?.pool?.source_url ?? null,
  }))
}

/** Stories, moves and draft pool additions, newest first. A story sorts by when it was published,
 *  a move or an addition by its day. */
export function buildFeed(stories: readonly NewsStory[], moves: readonly WpblRosterMove[], players: readonly WpblPlayer[] = []): FeedItem[] {
  const writeups = writeupsByTransaction(stories, moves)
  const all = transactions(moves)
  const movesOf = new Map<string, Transaction[]>()
  for (const t of all) for (const s of writeups.get(t.key) ?? []) movesOf.set(s.id, [...(movesOf.get(s.id) ?? []), t])
  const items: FeedItem[] = [
    ...stories.filter(s => s.published_at).map(s => ({
      type: 'story' as const, key: `s:${s.id}`, at: s.published_at!, story: s, moves: movesOf.get(s.id) ?? [],
    })),
    ...all.map(t => ({
      type: 'move' as const, key: t.key, at: t.announced_on, transaction: t, writeups: writeups.get(t.key) ?? [],
    })),
    ...poolDays(players),
  ]
  // ISO strings compare as dates. A move has a day and no time, so a story from the same day sorts
  // above it, which is the order a reader wants: the writeup, then the move it is about.
  return items.sort((a, b) => b.at.localeCompare(a.at))
}

/** The topics a move belongs to, so a topic filter keeps the moves it means. */
export function moveTopics(t: Transaction): string[] {
  const kinds = new Set(t.legs.map(l => l.move.kind))
  const out = ['transactions']
  if (kinds.has('traded')) out.push('trades')
  if (kinds.has('drafted')) out.push('draft')
  if (kinds.has('signed')) out.push('free-agency')
  return out
}

function storyMatches(s: NewsStory, f: FeedFilter): boolean {
  if (f.kind === 'moves') return false
  if (f.kind === 'stories' && s.kind === 'video') return false
  // A story carrying a video counts as one too; Stories still lists it, being a story.
  if (f.kind === 'videos' && !parseYouTube(s.cover_url)) return false
  const has = (kind: string, id: string) => s.tags.some(t => t.kind === kind && t.id === id)
  if (f.team && !has('team', f.team)) return false
  if (f.player && !has('player', f.player)) return false
  if (f.topic && !has('topic', f.topic)) return false
  return true
}

function moveMatches(t: Transaction, f: FeedFilter): boolean {
  if (f.kind === 'stories' || f.kind === 'videos') return false
  if (f.team && !t.legs.some(l => l.move.team_id === f.team || l.move.from_team_id === f.team)) return false
  if (f.player && !t.legs.some(l => l.move.player_id === f.player)) return false
  if (f.topic && !moveTopics(t).includes(f.topic)) return false
  return true
}

/** A pool day has no team (nobody has drafted them yet), so a team filter leaves it out. */
function poolMatches(players: readonly WpblPlayer[], f: FeedFilter): boolean {
  if (f.kind === 'stories' || f.kind === 'videos') return false
  if (f.team) return false
  if (f.player && !players.some(p => p.id === f.player)) return false
  if (f.topic && f.topic !== 'draft' && f.topic !== 'transactions') return false
  return true
}

export function filterFeed(items: readonly FeedItem[], f: FeedFilter): FeedItem[] {
  const kept = items.filter(i => i.type === 'story' ? storyMatches(i.story, f)
    : i.type === 'move' ? moveMatches(i.transaction, f) : poolMatches(i.players, f))
  if (f.kind === 'moves') return kept
  // A move whose story is in the list is drawn inside that story's row. Only a story that is
  // itself shown takes the move: a team filter can keep a move and drop its story, and then the
  // move stays on its own day rather than vanishing.
  const shown = new Set(kept.flatMap(i => (i.type === 'story' ? [i.story.id] : [])))
  return kept.filter(i => i.type !== 'move' || !i.writeups.some(s => shown.has(s.id)))
}

/** The filter a feed URL carries: `?team=BOS&player=<uuid>&topic=draft&kind=stories`. */
export function filterFromSearch(search: string): FeedFilter {
  const q = new URLSearchParams(search)
  const kind = q.get('kind')
  return {
    kind: kind === 'stories' || kind === 'videos' || kind === 'moves' ? kind : 'all',
    team: q.get('team') || null,
    player: q.get('player') || null,
    topic: q.get('topic') || null,
  }
}

export function searchFromFilter(f: FeedFilter, story?: string | null): string {
  const q = new URLSearchParams()
  if (story) q.set('story', story)
  if (f.kind !== 'all') q.set('kind', f.kind)
  if (f.team) q.set('team', f.team)
  if (f.player) q.set('player', f.player)
  if (f.topic) q.set('topic', f.topic)
  const s = q.toString()
  return s ? `?${s}` : ''
}
