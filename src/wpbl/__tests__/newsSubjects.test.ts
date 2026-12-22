import { describe, expect, it } from 'vitest'
import { expectedSubjects, hasSubjects, moreStories, otherPlayers, storySubjects } from '../news/subjects'
import { transactions } from '../offseason2027'
import type { NewsStory } from '../api/news'
import type { WpblPlayer, WpblRosterMove } from '../types'

const story = (id: string, tags: NewsStory['tags'], day = '2026-12-01'): NewsStory => ({
  id, slug: id, kind: 'story', title: id, dek: null, body: '', cover_url: null, author_id: null, status: 'published',
  published_at: `${day}T12:00:00Z`, updated_at: `${day}T12:00:00Z`, sources: [], tags, author: null,
} as unknown as NewsStory)
const player = (id: string, name: string, team_id: string) => ({ id, name, team_id }) as WpblPlayer
const move = (over: Partial<WpblRosterMove>) => ({
  id: 1, season: 2027, kind: 're-signed', player_id: null, player_name: null, team_id: 'NY', from_team_id: null,
  trade_id: null, draft_round: null, draft_pick: null, announced_on: '2026-11-21', source_url: null, ...over,
}) as WpblRosterMove

const players = [player('p1', 'Denae Benites', 'NY'), player('p2', 'Kelsie Whitmore', 'SF')]

describe('storySubjects', () => {
  it('is only the players in the move when there is one, and the mentioned are left for the tags', () => {
    const s = story('a', [{ kind: 'move', id: '1' }, { kind: 'player', id: 'p1' }, { kind: 'player', id: 'p2' }])
    const got = storySubjects(s, transactions([move({ player_id: 'p1' })]), players)
    expect(got.map(x => [x.name, x.move?.label ?? null])).toEqual([['Denae Benites', 'Re-signed']])
    expect(otherPlayers(s, got, players).map(p => p.name)).toEqual(['Kelsie Whitmore'])
    expect(expectedSubjects(s)).toBe(1)
  })

  it('is the tagged players on a story about no move', () => {
    const s = story('a', [{ kind: 'player', id: 'p2' }, { kind: 'player', id: 'p1' }])
    const got = storySubjects(s, [], players)
    expect(got.map(x => x.name)).toEqual(['Kelsie Whitmore', 'Denae Benites'])
    expect(otherPlayers(s, got, players)).toEqual([])
  })

  it('gives each side of a trade its own entry, a pick included', () => {
    const trade = transactions([
      move({ id: 1, kind: 'traded', trade_id: 't', player_id: 'p2', team_id: 'BOS', from_team_id: 'NY' }),
      move({ id: 2, kind: 'traded', trade_id: 't', team_id: 'NY', from_team_id: 'BOS', draft_round: 6 }),
    ])
    const got = storySubjects(story('a', [{ kind: 'trade', id: 't' }]), trade, players)
    expect(got.map(x => [x.name, x.teamId, x.pick])).toEqual([['Kelsie Whitmore', 'BOS', false], ['2027 6th-round pick', 'NY', true]])
  })

  it('keeps the announced name of a player with no page yet, and drops a tag that names nobody', () => {
    const s = story('a', [{ kind: 'move', id: '1' }, { kind: 'player', id: 'gone' }])
    const got = storySubjects(s, transactions([move({ player_name: 'New Signing' })]), players)
    expect(got.map(x => [x.name, x.player])).toEqual([['New Signing', null]])
  })

  it('is known from the tags alone', () => {
    expect(hasSubjects(story('a', [{ kind: 'team', id: 'NY' }]))).toBe(false)
    expect(hasSubjects(story('a', [{ kind: 'trade', id: 't' }]))).toBe(true)
  })
})

describe('moreStories', () => {
  it('puts shared players first, then shared teams, then the newest, and never the story itself', () => {
    const current = story('now', [{ kind: 'player', id: 'p1' }, { kind: 'team', id: 'NY' }])
    const all = [
      current, story('newest', [], '2026-12-20'), story('older', [], '2026-12-02'),
      story('team', [{ kind: 'team', id: 'NY' }]), story('player', [{ kind: 'player', id: 'p1' }]),
    ]
    expect(moreStories(all, current, 3).map(s => s.id)).toEqual(['player', 'team', 'newest'])
  })
})
