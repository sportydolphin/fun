import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { activeMention, mentionToken, mentionsIn, replaceRange, splitMentions, tagsForSave, slugPreview } from '../news/mentions'
import { NewsBody, parseBlocks, parseInline, plainText } from '../news/markdown'
import { buildFeed, filterFeed, filterFromSearch, searchFromFilter, NO_FILTER } from '../news/feed'
import { ROSTER_SEASON, transactions } from '../offseason2027'
import { sourceLabel, sourceSite, storySources, transactionSource } from '../news/sources'
import { buildNewsReview, NOTIFICATION_META, NOTIFICATION_TYPES } from '../../../shared/notifications.js'
import type { NewsStory } from '../api/news'
import type { WpblRosterMove } from '../types'

// WPBL NOW (docs/NEWS_DESK.md): the mention tokens that make every name a link and a tag, the
// Markdown that must never become HTML, and the feed that merges stories with roster moves.

const P1 = '11111111-1111-4111-8111-111111111111'
const P2 = '22222222-2222-4222-8222-222222222222'

describe('mention tokens', () => {
  it('round-trips a player and a team through the body', () => {
    const body = `${mentionToken('player', P1, 'Casey Rook')} re-signed with ${mentionToken('team', 'BOS', 'Boston')}.`
    expect(mentionsIn(body)).toEqual([
      { kind: 'player', id: P1, text: 'Casey Rook' },
      { kind: 'team', id: 'BOS', text: 'Boston' },
    ])
    expect(splitMentions(body).map(s => s.type)).toEqual(['mention', 'text', 'mention', 'text'])
  })

  it('strips brackets so a name cannot end its own token early', () => {
    expect(mentionToken('player', P1, 'Odd [Name]')).toBe(`@[Odd Name](player:${P1})`)
  })

  it('lists each mention once, and tags merge the body with the tag bar', () => {
    const body = `${mentionToken('player', P1, 'A')} and ${mentionToken('player', P1, 'A')}`
    expect(mentionsIn(body)).toHaveLength(1)
    expect(tagsForSave(body, [{ kind: 'player', id: P1 }, { kind: 'topic', id: 'draft' }, { kind: 'player', id: P2 }]))
      .toEqual([{ kind: 'player', id: P1 }, { kind: 'topic', id: 'draft' }, { kind: 'player', id: P2 }])
  })

  it('opens the picker only for an @ that starts a word', () => {
    expect(activeMention('Signed @cas', 11)).toEqual({ start: 7, query: 'cas' })
    expect(activeMention('@', 1)).toEqual({ start: 0, query: '' })
    expect(activeMention('Casey Rook (@Ro', 15)).toEqual({ start: 12, query: 'Ro' })
    expect(activeMention('mail me@site.com', 16)).toBeNull()
    expect(activeMention('@one\ntwo', 8)).toBeNull()
  })

  it('replaces the typed query with the token and puts the caret after it', () => {
    const r = replaceRange('Hi @cas!', 3, 7, 'TOKEN ')
    expect(r).toEqual({ value: 'Hi TOKEN !', caret: 9 })
  })

  it('previews a slug the way the database makes one', () => {
    expect(slugPreview("Boston's 1st-round pick: who's next?")).toBe('boston-s-1st-round-pick-who-s-next')
    expect(slugPreview('!!!')).toBe('story')
  })
})

describe('story Markdown', () => {
  it('reads paragraphs, headings, lists and quotes', () => {
    expect(parseBlocks('One\nline\n\n## Head\n- a\n- b\n\n> said')).toEqual([
      { type: 'p', text: 'One line' },
      { type: 'h2', text: 'Head' },
      { type: 'ul', items: ['a', 'b'] },
      { type: 'quote', text: 'said' },
    ])
  })

  it('keeps a mention whole inside bold text', () => {
    const xs = parseInline(`**${mentionToken('player', P1, 'Casey Rook')}** signs`)
    expect(xs[0]).toEqual({ type: 'strong', children: [{ type: 'mention', kind: 'player', id: P1, text: 'Casey Rook' }] })
    expect(xs[1]).toEqual({ type: 'text', text: ' signs' })
  })

  it('keeps a pair of parentheses in an address, and still ends at the link\'s own', () => {
    const href = 'https://en.wikipedia.org/wiki/Ayami_Sato_(baseball)'
    expect(parseInline(`[Ayami Sato](${href}) pitched`)).toEqual([
      { type: 'link', href, children: [{ type: 'text', text: 'Ayami Sato' }] }, { type: 'text', text: ' pitched' },
    ])
    expect(parseInline('([site](https://example.com))').map(x => x.type)).toEqual(['text', 'link', 'text'])
  })

  it('never makes an href from anything but http(s), and never renders HTML', () => {
    const { container } = render(
      <NewsBody body={'[bad](javascript:alert(1)) [good](https://example.com) <img src=x onerror=alert(1)>'}
        renderMention={(m, key) => <span key={key}>{m.text}</span>} />,
    )
    const links = [...container.querySelectorAll('a')]
    expect(links.map(a => a.getAttribute('href'))).toEqual(['https://example.com'])
    expect(links[0].getAttribute('rel')).toContain('noopener')
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>')
  })

  it('draws mentions through the caller', () => {
    const { container } = render(
      <NewsBody body={`Hello ${mentionToken('player', P1, 'Old Name')}`} renderMention={(m, key) => <b key={key} data-id={m.id}>Current Name</b>} />,
    )
    expect(container.querySelector(`b[data-id="${P1}"]`)?.textContent).toBe('Current Name')
  })

  it('flattens to plain text for a preview line', () => {
    expect(plainText(`## Big news\n**${mentionToken('player', P1, 'Casey Rook')}** is back.`)).toBe('Big news Casey Rook is back.')
  })
})

function move(over: Partial<WpblRosterMove>): WpblRosterMove {
  return {
    id: 1, season: ROSTER_SEASON, kind: 're-signed', player_id: P1, player_name: null, team_id: 'BOS',
    from_team_id: null, trade_id: null, pick_team_id: null, draft_round: null, draft_pick: null,
    announced_on: '2026-11-10', source_url: 'https://example.com', ...over,
  }
}

function story(over: Partial<NewsStory>): NewsStory {
  return {
    id: 's1', slug: 'a-story', kind: 'story', title: 'A story', dek: null, body: '', cover_url: null, author_id: 'u',
    status: 'published', published_at: '2026-11-21T15:00:00Z', updated_at: '2026-11-21T15:00:00Z',
    sources: [], tags: [], author: null, ...over,
  }
}

describe('the feed', () => {
  const TRADE = '33333333-3333-4333-8333-333333333333'
  const moves = [
    move({ id: 1, announced_on: '2026-11-10' }),
    move({ id: 2, kind: 'traded', player_id: P2, team_id: 'NY', from_team_id: 'BOS', trade_id: TRADE, announced_on: '2026-11-21' }),
    move({ id: 3, kind: 'traded', player_id: null, team_id: 'BOS', from_team_id: 'NY', trade_id: TRADE, draft_round: 6, pick_team_id: 'NY', announced_on: '2026-11-21' }),
  ]

  it('merges stories and moves newest first, a story above the moves of its own day', () => {
    const feed = buildFeed([story({})], moves)
    expect(feed.map(i => i.key)).toEqual(['s:s1', `t:${TRADE}`, 'm:1'])
  })

  it('folds a story tagged with one leg of a trade onto the whole trade', () => {
    const feed = buildFeed([story({ tags: [{ kind: 'move', id: '2' }] })], moves)
    const trade = feed.find(i => i.key === `t:${TRADE}`)
    expect(trade?.type === 'move' && trade.writeups.map(s => s.id)).toEqual(['s1'])
  })

  it('lists a move with a story once: inside the story, except under Transactions', () => {
    const feed = buildFeed([story({ tags: [{ kind: 'move', id: '1' }, { kind: 'team', id: 'LA' }] })], moves)
    const s1 = feed.find(i => i.key === 's:s1')
    expect(s1?.type === 'story' && s1.moves.map(t => t.key)).toEqual(['m:1'])
    expect(filterFeed(feed, NO_FILTER).map(i => i.key)).toEqual(['s:s1', `t:${TRADE}`])
    expect(filterFeed(feed, { ...NO_FILTER, kind: 'moves' }).map(i => i.key)).toEqual([`t:${TRADE}`, 'm:1'])
    // The story is tagged LA, the move is Boston's: filtered to Boston, the move keeps its own row.
    expect(filterFeed(feed, { ...NO_FILTER, team: 'BOS' }).map(i => i.key)).toEqual([`t:${TRADE}`, 'm:1'])
  })

  it('lists a story carrying a video under both Stories and Videos', () => {
    const withVideo = story({ id: 's2', slug: 'b', cover_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })
    const feed = buildFeed([story({}), withVideo], [])
    const keys = (kind: typeof NO_FILTER['kind']) => filterFeed(feed, { ...NO_FILTER, kind }).map(i => i.key)
    expect(keys('videos')).toEqual(['s:s2'])
    expect(keys('stories').sort()).toEqual(['s:s1', 's:s2'])
  })

  it('filters by team, player, topic and kind', () => {
    const feed = buildFeed([story({ tags: [{ kind: 'team', id: 'LA' }, { kind: 'topic', id: 'previews' }] })], moves)
    const keys = (f: Partial<typeof NO_FILTER>) => filterFeed(feed, { ...NO_FILTER, ...f }).map(i => i.key)
    expect(keys({ team: 'NY' })).toEqual([`t:${TRADE}`])
    expect(keys({ team: 'LA' })).toEqual(['s:s1'])
    expect(keys({ player: P1 })).toEqual(['m:1'])
    expect(keys({ topic: 'trades' })).toEqual([`t:${TRADE}`])
    expect(keys({ topic: 'previews' })).toEqual(['s:s1'])
    expect(keys({ kind: 'moves' })).toEqual([`t:${TRADE}`, 'm:1'])
    expect(keys({ kind: 'stories' })).toEqual(['s:s1'])
  })

  it('keeps the filter in the address', () => {
    const f = { kind: 'stories' as const, team: 'BOS', player: null, topic: 'draft' }
    expect(filterFromSearch(searchFromFilter(f))).toEqual(f)
    expect(filterFromSearch('?kind=nonsense')).toEqual(NO_FILTER)
  })
})

describe('sources', () => {
  it('names a source by its site when the writer gave no label', () => {
    expect(sourceSite('https://www.instagram.com/p/abc/')).toBe('Instagram')
    expect(sourceSite('https://youtu.be/xyz')).toBe('YouTube')
    expect(sourceSite('https://news.example.org/a')).toBe('news.example.org')
    expect(sourceLabel({ url: 'https://instagram.com/p/a', label: 'League post' })).toBe('League post')
    expect(sourceLabel({ url: 'https://instagram.com/p/a', label: '  ' })).toBe('Instagram')
  })

  it("takes a move's announcement as its source, and a move announced nowhere as having none", () => {
    const [announced] = transactions([move({ id: 1, source_url: 'https://www.instagram.com/p/one/' })])
    const [quiet] = transactions([move({ id: 2, source_url: '' })])
    expect(transactionSource(announced)).toBe('https://www.instagram.com/p/one/')
    expect(transactionSource(quiet)).toBeNull()
  })

  it("puts the writer's sources first and each address once", () => {
    const [t] = transactions([move({ id: 1, source_url: 'https://www.instagram.com/p/one/' })])
    const own = [{ url: 'https://www.instagram.com/p/one/', label: 'The post' }, { url: 'https://example.org/q', label: null }]
    expect(storySources(own, [t])).toEqual(own)
    expect(storySources([], [t])).toEqual([{ url: 'https://www.instagram.com/p/one/', label: null }])
  })
})

describe('the review queue notice', () => {
  it('lands on the desk, one line for the queue keyed on the newest story', () => {
    expect(NOTIFICATION_META[NOTIFICATION_TYPES.WPBL_NEWS_REVIEW].defaultUrl).toBe('/wpbl/news/desk')
    const one = buildNewsReview({ count: 1, newestId: 'n1', title: 'Pichardo joins the pool' })
    expect(one).toMatchObject({ id: 'wpbl-news-review:n1', tag: 'wpbl-news-review:queue', title: '1 story to review', body: 'Pichardo joins the pool' })
    expect(buildNewsReview({ count: 3, newestId: 'n2' }).title).toBe('3 stories to review')
  })
})

describe('draft pool days in the feed', () => {
  it('lists one day per announcement, A to Z, kept by Transactions and Draft, dropped by a team', async () => {
    const { buildFeed, filterFeed, NO_FILTER } = await import('../news/feed')
    const pool = (id: string, name: string, day: string) =>
      ({ id, name, pool: { announced_on: day, source_url: day === '2026-12-18' ? 'https://example.com/p' : null } }) as unknown as import('../types').WpblPlayer
    const feed = buildFeed([], [], [pool('a', 'Zoe Ames', '2026-12-18'), pool('b', 'Ann Bell', '2026-12-18'), pool('c', 'Cara Dunn', '2026-12-14'), { id: 'x', name: 'Roster' } as never])
    expect(feed.map(i => i.key)).toEqual(['p:2026-12-18', 'p:2026-12-14'])
    expect(feed[0].type === 'pool' && feed[0].players.map(p => p.name)).toEqual(['Ann Bell', 'Zoe Ames'])
    expect(feed[0].type === 'pool' && feed[0].source).toBe('https://example.com/p')
    const keys = (f: Partial<typeof NO_FILTER>) => filterFeed(feed, { ...NO_FILTER, ...f }).map(i => i.key)
    expect(keys({ kind: 'moves' })).toHaveLength(2)
    expect(keys({ topic: 'draft' })).toHaveLength(2)
    expect(keys({ team: 'BOS' })).toEqual([])
    expect(keys({ kind: 'stories' })).toEqual([])
    expect(keys({ player: 'c' })).toEqual(['p:2026-12-14'])
  })
})

describe('who may change a post', () => {
  it('matches the database: any post but someone else\'s draft, and deleting only your own', async () => {
    const { canChangePost, canDeletePost } = await import('../news/attach')
    expect(canChangePost({ author_id: 'u', status: 'draft' }, 'x', true)).toBe(true)
    expect(canChangePost({ author_id: 'u', status: 'draft' }, 'u', false)).toBe(true)
    expect(canChangePost({ author_id: 'u', status: 'published' }, 'v', false)).toBe(true)
    expect(canChangePost({ author_id: 'u', status: 'review' }, 'v', false)).toBe(true)
    expect(canChangePost({ author_id: 'u', status: 'draft' }, 'v', false)).toBe(false)
    expect(canChangePost({ author_id: 'u', status: 'published' }, null, false)).toBe(false)
    expect(canDeletePost({ author_id: 'u' }, 'v', false)).toBe(false)
    expect(canDeletePost({ author_id: 'u' }, 'u', false)).toBe(true)
  })
})

describe('YouTube links', () => {
  it('keeps only the id from a video, a Short, a share link or an embed', async () => {
    const { parseYouTube, youTubeLink } = await import('../news/youtube')
    expect(parseYouTube('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s')).toEqual({ id: 'dQw4w9WgXcQ', short: false })
    expect(parseYouTube('https://youtube.com/shorts/abcdefghijk?si=x')).toEqual({ id: 'abcdefghijk', short: true })
    expect(parseYouTube('https://youtu.be/dQw4w9WgXcQ')).toEqual({ id: 'dQw4w9WgXcQ', short: false })
    expect(parseYouTube('https://m.youtube.com/embed/dQw4w9WgXcQ')).toEqual({ id: 'dQw4w9WgXcQ', short: false })
    expect(parseYouTube('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull()
    expect(parseYouTube('javascript:alert(1)')).toBeNull()
    expect(youTubeLink({ id: 'abcdefghijk', short: true })).toBe('https://www.youtube.com/shorts/abcdefghijk')
  })
})
