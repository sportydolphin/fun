// Dev only: the sample WPBL NOW stories devNews.ts serves. Built from the real roster moves and
// Watch videos, so a story attached to a move folds into the feed exactly as a real one does.
// Loaded through a dynamic import behind `import.meta.env.DEV`, so it never ships.

import { fetchWpblRosterMoves } from '../api/offseasonMoves'
import { fetchWpblVideos } from '../api/media'
import type { NewsAuthor, NewsStory } from '../api/news'
import type { NewsThread } from '../api/newsComments'
import type { NewsTagRef } from '../news/mentions'
import type { WpblRosterMove } from '../types'

const AUTHOR: NewsAuthor = { user_id: 'dev-writer', display_name: 'Sample writer', bio: null, photo_url: null }

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

function moveTags(m: WpblRosterMove): NewsTagRef[] {
  return [
    m.trade_id ? { kind: 'trade', id: m.trade_id } : { kind: 'move', id: String(m.id) },
    { kind: 'team', id: m.team_id },
    ...(m.player_id ? [{ kind: 'player' as const, id: m.player_id }] : []),
  ]
}

function story(n: number, over: Partial<NewsStory>): NewsStory {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, slug: `sample-${n}`, kind: 'story',
    title: 'Sample story', dek: null, body: '', cover_url: null, author_id: AUTHOR.user_id, status: 'published',
    published_at: daysAgo(n), updated_at: daysAgo(n), sources: [], tags: [], author: AUTHOR, ...over,
  }
}

const BODY = [
  'This is sample text for the local preview. It stands in for a writer\'s story so the page can be laid out.',
  '## A heading',
  'A second paragraph with **bold**, *italic* and a [link](https://example.com).',
  '- A list item\n- Another one',
].join('\n\n')

let cache: Promise<NewsStory[]> | null = null

export function devNewsStories(): Promise<NewsStory[]> {
  cache ??= (async () => {
    const [moves, videos] = await Promise.all([fetchWpblRosterMoves().catch(() => []), fetchWpblVideos().catch(() => [])])
    const short = videos.find(v => v.is_short)
    const wide = videos.find(v => !v.is_short)
    const resign = moves.find(m => m.kind === 're-signed')
    const trade = moves.find(m => m.trade_id)
    const other = moves.find(m => m !== resign && !m.trade_id)
    const out: NewsStory[] = []
    if (resign) out.push(story(0, {
      title: 'Sample: a re-signing, with a Short', dek: 'A subtitle under the headline', body: BODY,
      // A player mentioned in passing, who should be a tag and not on the card.
      tags: [...moveTags(resign), ...(other?.player_id ? [{ kind: 'player' as const, id: other.player_id }] : [])],
      cover_url: short ? `https://www.youtube.com/shorts/${short.video_id}` : null,
    }))
    if (trade) out.push(story(1, {
      kind: 'video', title: 'Sample: a video post on a trade', tags: moveTags(trade),
      cover_url: wide ? `https://www.youtube.com/watch?v=${wide.video_id}` : null,
    }))
    out.push(story(2, { title: 'Sample: a story about no move', dek: 'No video, no transaction', body: BODY, edited_at: daysAgo(1), tags: resign ? [{ kind: 'team', id: resign.team_id }] : [] }))
    if (other) out.push(story(3, {
      title: 'Sample: a story with a video on a move', body: BODY, tags: moveTags(other),
      cover_url: wide ? `https://www.youtube.com/watch?v=${wide.video_id}` : null,
    }))
    // The page's edges: a headline that wraps, a story naming several players, one with nothing beside
    // the text, and a Short with nobody named.
    if (trade) out.push(story(4, {
      title: 'Sample: a trade written up without a video, under a headline long enough to wrap on any screen',
      dek: 'A subtitle that also runs to more than one line on a phone, to see both together', body: BODY, tags: moveTags(trade),
    }))
    out.push(story(5, {
      title: 'Sample: a story naming many players', body: BODY,
      tags: moves.filter(m => m.player_id).slice(0, 12).map(m => ({ kind: 'player' as const, id: m.player_id! })),
    }))
    out.push(story(6, { title: 'Sample: text only', dek: 'No player, no move, no video', body: BODY }))
    if (short) out.push(story(7, { title: 'Sample: a Short naming nobody', body: BODY, cover_url: `https://www.youtube.com/shorts/${short.video_id}` }))
    return out
  })()
  return cache
}

/** Every state a comment can be in, as someone with the role sees them. Text only on the odd stories, so
 *  an empty list can be looked at too. */
export function devNewsThread(postId: string): NewsThread {
  const at = (mins: number) => new Date(Date.now() - mins * 60_000).toISOString()
  const c = (id: string, over: Partial<NewsThread['comments'][number]>) => ({
    id, parent_id: null, created_at: at(90), status: 'visible' as const, body: 'A sample comment.', username: 'sample_reader',
    mine: false, reported: false, author_blocked: false, ...over,
  })
  return {
    open: true, site_on: true, staff: true, username: 'sample_owner', blocked: false,
    comments: Number(postId.slice(-1)) % 2 === 0 ? [] : [
      c('a', { body: 'A sample comment long enough to wrap onto a second line on a phone, and with a break in it.\n\nThis is the second paragraph.' }),
      c('b', { parent_id: 'a', username: 'sample_owner', mine: true, body: 'A sample reply.', created_at: at(60) }),
      c('c', { username: 'another-reader-name', status: 'held', created_at: at(50) }),
      c('d', { status: 'removed', author_blocked: true, created_at: at(40) }),
      c('e', { status: 'deleted', body: null, username: null, created_at: at(30) }),
      c('f', { parent_id: 'e', created_at: at(20) }),
    ],
  }
}
