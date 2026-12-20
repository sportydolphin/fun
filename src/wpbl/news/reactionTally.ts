import type { NewsReactionCount } from '../api/news'

// WPBL NOW reactions (docs/NEWS_DESK.md, "Comments"). The kinds match the check on
// news_reactions.kind in 20261220150000_news_reactions.sql: one added here and not there is refused
// on every tap.

export const REACTIONS = [
  { kind: 'like', emoji: '👍', label: 'Like' },
  { kind: 'love', emoji: '❤️', label: 'Love' },
  { kind: 'fire', emoji: '🔥', label: 'Fire' },
  { kind: 'clap', emoji: '👏', label: 'Clap' },
] as const

export type ReactionKind = typeof REACTIONS[number]['kind']

export interface ReactionTally { n: number; mine: boolean }

/** One post's tally for every kind, zero for a kind nobody gave: the database only returns rows
 *  for kinds with at least one reaction, so a taken-back last reaction is simply missing. */
export function tallyFor(rows: NewsReactionCount[], postId: string): Record<ReactionKind, ReactionTally> {
  const out = Object.fromEntries(REACTIONS.map(r => [r.kind, { n: 0, mine: false }])) as Record<ReactionKind, ReactionTally>
  for (const row of rows) {
    if (row.post_id !== postId || !(row.kind in out)) continue
    out[row.kind as ReactionKind] = { n: row.n, mine: row.mine }
  }
  return out
}

/** The tally right after a tap, drawn before the database answers so the button reacts at once. */
export function toggled(t: Record<ReactionKind, ReactionTally>, kind: ReactionKind): Record<ReactionKind, ReactionTally> {
  const cur = t[kind]
  return { ...t, [kind]: { n: Math.max(0, cur.n + (cur.mine ? -1 : 1)), mine: !cur.mine } }
}
