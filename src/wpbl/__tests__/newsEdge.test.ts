import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onRequestGet } from '../../../functions/wpbl/index'
import { newsCard, newsCardPlayer, newsFallbackHtml, newsJsonLd, newsPoster, newsRss, newsSitemap, newsSummary, type EdgeNewsRow } from '../newsEdge'
import { newsAddress, newsStorySlugFromPath } from '../news/paths'

const SITE = 'https://sportydolphin.fun'
const row = (over: Partial<EdgeNewsRow> = {}): EdgeNewsRow => ({
  slug: 'a-story', kind: 'story', title: 'Hunters sign <two> & more', dek: null, body: '## Signed\n\n**@[Ana Lee](player:p1)** is back.',
  cover_url: null, published_at: '2026-12-20T15:00:00Z', edited_at: null, news_authors: { display_name: 'Sam' },
  news_post_tags: [{ kind: 'player', player_id: 'p1' }, { kind: 'team', player_id: null }], ...over,
})
const SHORT = 'https://www.youtube.com/shorts/abcdefghijk'

describe('addresses', () => {
  it('gives a published story its own path and anything else the query', () => {
    expect(newsAddress({ slug: 'a', status: 'published' })).toBe('/wpbl/news/a')
    expect(newsAddress({ slug: 'a', status: 'published' }, true)).toBe('/wpbl/news/a?edit')
    expect(newsAddress({ slug: 'a', status: 'review' }, true)).toBe('/wpbl/news?story=a&edit')
  })
  it('reads a slug from a path, and never the desk or a file', () => {
    expect(newsStorySlugFromPath('/wpbl/news/a-story/')).toBe('a-story')
    for (const p of ['/wpbl/news', '/wpbl/news/', '/wpbl/news/desk', '/wpbl/news/feed.xml', '/wpbl/news/a/b', '/wpbl/news/A']) {
      expect(newsStorySlugFromPath(p)).toBeNull()
    }
  })
})

describe('what a story says at the edge', () => {
  it('summarizes by the dek, then the text, then the headline', () => {
    expect(newsSummary(row({ dek: 'Dek' }))).toBe('Dek')
    expect(newsSummary(row())).toBe('Signed Ana Lee is back.')
    expect(newsSummary(row({ body: '' }))).toBe('Hunters sign <two> & more')
    expect(newsSummary(row({ body: 'word '.repeat(80) })).length).toBeLessThanOrEqual(201)
  })
  it('uses a player card only for a story about one player', () => {
    expect(newsCardPlayer(row())).toBe('p1')
    expect(newsCardPlayer(row({ news_post_tags: [{ kind: 'player', player_id: 'a' }, { kind: 'player', player_id: 'b' }] }))).toBeNull()
    expect(newsCardPlayer(row({ news_post_tags: null }))).toBeNull()
  })
  it('escapes the text in HTML and XML', () => {
    expect(newsFallbackHtml(row({ dek: '<script>' }))).toContain('&lt;script&gt;')
    const rss = newsRss([row({ title: 'A\u0007 <b> & c' })], SITE)
    expect(rss).toContain('<title>A &lt;b&gt; &amp; c</title>')
    expect(rss).toContain(`<link>${SITE}/wpbl/news/a-story</link>`)
    expect(rss).toContain('Sun, 20 Dec 2026 15:00:00 GMT')
  })
  it('is a NewsArticle, or a VideoObject for a video post', () => {
    expect(newsJsonLd(row({ edited_at: '2026-12-21T00:00:00Z' }), SITE, null)).toMatchObject({
      '@type': 'NewsArticle', dateModified: '2026-12-21T00:00:00Z', author: { name: 'Sam' } })
    expect(newsJsonLd(row({ cover_url: SHORT }), SITE, null)).toMatchObject({ '@type': 'NewsArticle', video: { '@type': 'VideoObject' } })
    expect(newsJsonLd(row({ kind: 'video', cover_url: SHORT }), SITE, null)).toMatchObject({ '@type': 'VideoObject', url: `${SITE}/wpbl/news/a-story` })
    expect(newsPoster(row({ cover_url: SHORT }))).toContain('abcdefghijk')
    expect(newsCard(row()).title).toBe('Hunters sign <two> & more | WPBL NOW')
  })
  it('dates the sitemap by the last edit', () => {
    expect(newsSitemap([row({ edited_at: '2026-12-21T00:00:00Z' })], SITE)).toContain('<lastmod>2026-12-21T00:00:00.000Z</lastmod>')
  })
})

describe('the Pages Function', () => {
  let open = true
  let down = false
  beforeEach(() => {
    open = true; down = false
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      if (down) return new Response('', { status: 500 })
      const u = new URL(input)
      if (u.pathname.endsWith('/news_settings')) return Response.json([{ is_public: open }])
      // The anon key reads no story while the desk is hidden, which is the database's rule.
      if (u.pathname.endsWith('/news_posts')) {
        const slug = u.searchParams.get('slug')
        return Response.json(open && (!slug || slug === 'eq.a-story') ? [row()] : [])
      }
      return Response.json([])
    }))
  })
  afterEach(() => { vi.unstubAllGlobals() })
  const get = (path: string) => onRequestGet({
    request: new Request(`${SITE}${path}`),
    env: { VITE_SUPABASE_URL: 'https://db.test', VITE_SUPABASE_ANON_KEY: 'k', ASSETS: { fetch: async () => new Response('nope', { status: 404 }) } },
    next: async () => new Response('app', { headers: { 'content-type': 'text/html' } }),
  })

  it('serves a public story and 404s one that is not there', async () => {
    expect((await get('/wpbl/news/a-story')).status).toBe(200)
    expect((await get('/wpbl/news/gone')).status).toBe(404)
    expect((await get('/wpbl/news/a/b')).status).toBe(404)
  })
  it('never 404s a slug while the desk is hidden, since a tester may be able to read it', async () => {
    open = false
    expect((await get('/wpbl/news/a-story')).status).toBe(200)
    expect((await get('/wpbl/news/gone')).status).toBe(200)
  })
  it('moves an old link only for a story the public can read', async () => {
    const r = await get('/wpbl/news?story=a-story&edit=1')
    expect(r.status).toBe(302)
    expect(r.headers.get('location')).toBe(`${SITE}/wpbl/news/a-story?edit=1`)
    expect((await get('/wpbl/news?story=a-draft')).status).toBe(200)
    open = false
    expect((await get('/wpbl/news?story=a-story')).status).toBe(200)
  })
  it('publishes the feed and the sitemap only once public', async () => {
    const rss = await get('/wpbl/news/feed.xml')
    expect(rss.headers.get('content-type')).toContain('application/rss+xml')
    expect(await rss.text()).toContain('<item>')
    expect(await (await get('/wpbl/news/sitemap.xml')).text()).toContain('/wpbl/news/a-story')
    open = false
    expect((await get('/wpbl/news/feed.xml')).status).toBe(404)
    expect((await get('/wpbl/news/sitemap.xml')).status).toBe(404)
  })
  it('serves the page when the database is down, and no empty feed', async () => {
    down = true
    expect((await get('/wpbl/news/gone')).status).toBe(200)
    expect((await get('/wpbl/news?story=a-story')).status).toBe(200)
    expect((await get('/wpbl/news/feed.xml')).status).toBe(503)
  })
  it('leaves the feed page and the desk alone', async () => {
    expect((await get('/wpbl/news')).status).toBe(200)
    expect((await get('/wpbl/news/desk')).status).toBe(200)
  })
})
