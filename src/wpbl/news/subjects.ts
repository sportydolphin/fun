import type { NewsStory } from '../api/news'
import type { WpblPlayer } from '../types'
import { ROSTER_SEASON, CLUB_CITIES, moveLabel, pickLabel, type Transaction } from '../offseason2027'

// Who and what a WPBL NOW story is about, for the card on its page: everyone (and every pick) in the
// moves it is a writeup of, or, on a story about no move, the players it tags. Not both: every @ in
// the text is a tag, so one passing mention would turn a re-signing's full card into two bare rows.
// The mentioned are tags at the foot instead (`otherPlayers`). Drawn from the data
// rather than typed, so a player who changes teams or a move that is corrected reads right here.

export interface StorySubject {
  key: string
  /** Null for a draft pick, and for a name the league announced that has no page yet. */
  player: WpblPlayer | null
  name: string
  teamId: string | null
  pick: boolean
  /** "Re-signed", and the day and post it was announced in. Null for a player only mentioned. */
  move: { label: string; day: string; source: string | null } | null
}

/** Whether a story will have a subject card, from its tags alone: the page chooses its columns with
 *  this before the players and moves have loaded, so nothing shifts when they land. */
export const hasSubjects = (s: NewsStory): boolean =>
  s.tags.some(t => t.kind === 'player' || t.kind === 'move' || t.kind === 'trade')

/** The rows a card shows before it asks: a draft recap can name twenty, and on a phone the list sits
 *  between the text and its sources. */
export const SUBJECTS_SHOWN = 5

/** How many entries the card will have, near enough to draw it empty at its size: a trade has at least
 *  two sides, and one of them may be a pick that no tag names. */
export function expectedSubjects(s: NewsStory): number {
  const count = (kind: string) => s.tags.filter(t => t.kind === kind).length
  const inMoves = count('trade') * 2 + count('move')
  return Math.min(SUBJECTS_SHOWN, inMoves || Math.max(1, count('player')))
}

export function storySubjects(story: NewsStory, related: readonly Transaction[], players: readonly WpblPlayer[]): StorySubject[] {
  const byId = new Map(players.map(p => [p.id, p]))
  const seen = new Set<string>()
  const out: StorySubject[] = []
  for (const t of related) {
    for (const leg of t.legs) {
      const m = leg.move
      const move = { day: t.announced_on, source: m.source_url ?? null }
      if (leg.kind === 'pick') {
        out.push({
          key: `m:${m.id}`, player: null, name: `${ROSTER_SEASON} ${pickLabel(leg.round)}`, teamId: leg.to, pick: true,
          move: { ...move, label: `Traded from ${CLUB_CITIES[leg.from] ?? leg.from}` },
        })
        continue
      }
      // One row per player: two moves on one story (a release, then a signing) keep the newer, which
      // `transactions()` lists first.
      if (m.player_id && seen.has(m.player_id)) continue
      if (m.player_id) seen.add(m.player_id)
      const player = m.player_id ? byId.get(m.player_id) ?? null : null
      out.push({
        key: `m:${m.id}`, player, name: player?.name ?? m.player_name ?? '', teamId: m.team_id, pick: false,
        move: { ...move, label: moveLabel(m) },
      })
    }
  }
  const inMoves = out.filter(s => s.name !== '')
  if (inMoves.length > 0) return inMoves
  for (const t of story.tags) {
    if (t.kind !== 'player' || seen.has(t.id)) continue
    seen.add(t.id)
    const player = byId.get(t.id)
    if (player) out.push({ key: `p:${t.id}`, player, name: player.name, teamId: player.team_id, pick: false, move: null })
  }
  return out.filter(s => s.name !== '')
}

/** The players a story tags who are not on its card. */
export function otherPlayers(story: NewsStory, subjects: readonly StorySubject[], players: readonly WpblPlayer[]): WpblPlayer[] {
  const shown = new Set(subjects.map(s => s.player?.id))
  const ids = new Set(story.tags.filter(t => t.kind === 'player' && !shown.has(t.id)).map(t => t.id))
  return players.filter(p => ids.has(p.id))
}

/** The stories to read next: the ones sharing the most with this one first (a move or a player
 *  counts for more than a team, a team more than a topic), then the newest. */
export function moreStories(stories: readonly NewsStory[], current: NewsStory, n: number): NewsStory[] {
  const own = new Set(current.tags.map(t => `${t.kind}:${t.id}`))
  const weight = (kind: string) => (kind === 'topic' ? 1 : kind === 'team' ? 2 : 4)
  const score = (s: NewsStory) => s.tags.reduce((sum, t) => sum + (own.has(`${t.kind}:${t.id}`) ? weight(t.kind) : 0), 0)
  return stories.filter(s => s.id !== current.id)
    .map(s => ({ s, score: score(s) }))
    .sort((a, b) => b.score - a.score || (b.s.published_at ?? '').localeCompare(a.s.published_at ?? ''))
    .slice(0, n).map(x => x.s)
}
