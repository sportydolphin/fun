// WPBL NOW at the edge: a story's share card, first HTML and JSON-LD, and the RSS feed and sitemap.
// functions/wpbl/index.ts does the reads. Everything here is pure, so it is tested with the app.
//
// Until launch the anon key reads no story (news_can_read()), so none of this is reached: the
// function serves the page noindexed, and the feed and sitemap answer 404.
import { escapeHtml } from './edgePage'
import { parseBlocks, plainText } from './news/blocks'
import { NEWS_PAGE, NEWS_RSS_PATH, newsStoryPath } from './news/paths'
import { parseYouTube } from './news/youtube'

export interface EdgeNewsRow {
  slug: string
  kind: 'story' | 'note' | 'video'
  title: string
  dek: string | null
  body: string | null
  cover_url: string | null
  published_at: string
  edited_at: string | null
  news_authors: { display_name: string } | null
  news_post_tags: { kind: string; player_id: string | null }[] | null
}

export const EDGE_NEWS_SELECT =
  'slug,kind,title,dek,body,cover_url,published_at,edited_at,news_authors(display_name),news_post_tags(kind,player_id)'

const NAME = 'WPBL NOW'
const SUMMARY_MAX = 200
export const RSS_ITEMS = 30

/** The dek, or the start of the text cut at a word, or the headline for a video with neither. */
export function newsSummary(row: Pick<EdgeNewsRow, 'title' | 'dek' | 'body'>): string {
  if (row.dek?.trim()) return row.dek.trim()
  const text = plainText(row.body ?? '').trim()
  if (!text) return row.title
  if (text.length <= SUMMARY_MAX) return text
  return `${text.slice(0, SUMMARY_MAX).replace(/\s+\S*$/, '')}…`
}

/** The one player a story is about, whose share card stands in for a picture; null for none or several. */
export function newsCardPlayer(row: EdgeNewsRow): string | null {
  const ids = new Set((row.news_post_tags ?? []).flatMap(t => (t.player_id ? [t.player_id] : [])))
  return ids.size === 1 ? [...ids][0] : null
}

/** YouTube's 1280x720 poster, which not every video has: the caller checks before using it. */
export function newsPoster(row: EdgeNewsRow): string | null {
  const v = parseYouTube(row.cover_url)
  return v ? `https://i.ytimg.com/vi/${v.id}/maxresdefault.jpg` : null
}

export function newsCard(row: EdgeNewsRow) {
  return { title: `${row.title} | ${NAME}`, ogTitle: row.title, description: newsSummary(row), imageAlt: row.title, ogType: 'article' }
}

const P = 'style="font-size:1.05rem;line-height:1.6;margin:0 0 16px;"'

/** The text for a crawler that has not run the app, under the headline. */
export function newsFallbackHtml(row: EdgeNewsRow): string {
  const byline = [row.news_authors?.display_name, row.published_at.slice(0, 10)].filter(Boolean).join(', ')
  const body = parseBlocks(row.body ?? '').flatMap(b => (b.type === 'ul' ? b.items : [b.text])).map(plainText)
  return [row.dek, byline, ...body].filter((x): x is string => !!x).map(x => `<p ${P}>${escapeHtml(x)}</p>`).join('')
    + `<p ${P}><a href="${NEWS_PAGE}">${NAME}</a></p>`
}

/** A story is a NewsArticle, carrying its video if it has one; a video post is a VideoObject. */
export function newsJsonLd(row: EdgeNewsRow, site: string, image: string | null): Record<string, unknown> {
  const url = `${site}${newsStoryPath(row.slug)}`
  const v = parseYouTube(row.cover_url)
  const video = v && {
    '@type': 'VideoObject', name: row.title, description: newsSummary(row), uploadDate: row.published_at,
    thumbnailUrl: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`, embedUrl: `https://www.youtube.com/embed/${v.id}`,
  }
  const publisher = { '@id': `${site}/#org` }
  if (video && row.kind === 'video') return { '@context': 'https://schema.org', ...video, '@id': url, url, publisher }
  return {
    '@context': 'https://schema.org', '@type': 'NewsArticle', '@id': url, url, mainEntityOfPage: url,
    headline: row.title, description: newsSummary(row), datePublished: row.published_at,
    dateModified: row.edited_at ?? row.published_at, publisher, isPartOf: { '@id': `${site}/#website` },
    ...(row.news_authors && { author: { '@type': 'Person', name: row.news_authors.display_name } }),
    ...(image && { image }), ...(video && { video }),
  }
}

// XML 1.0 has no spelling for these, and one in a headline makes the whole feed unreadable.
// eslint-disable-next-line no-control-regex
const xml = (s: string) => escapeHtml(s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''))

/** Headlines and summaries, not full text: the story is read on the site. */
export function newsRss(rows: readonly EdgeNewsRow[], site: string): string {
  const items = rows.slice(0, RSS_ITEMS).map(r => {
    const url = `${site}${newsStoryPath(r.slug)}`
    return `<item><title>${xml(r.title)}</title><link>${url}</link><guid isPermaLink="true">${url}</guid>`
      + `<pubDate>${new Date(r.published_at).toUTCString()}</pubDate>`
      + (r.news_authors ? `<dc:creator>${xml(r.news_authors.display_name)}</dc:creator>` : '')
      + `<description>${xml(newsSummary(r))}</description></item>`
  }).join('')
  return '<?xml version="1.0" encoding="UTF-8"?>'
    + '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel>'
    + `<title>${NAME}</title><link>${site}${NEWS_PAGE}</link><description>News from the Women's Pro Baseball League</description>`
    + `<language>en-us</language><atom:link href="${site}${NEWS_RSS_PATH}" rel="self" type="application/rss+xml"/>${items}</channel></rss>`
}

/** Its own sitemap, not lines in public/sitemap.xml: that file is rebuilt once a day, and news is not. */
export function newsSitemap(rows: readonly Pick<EdgeNewsRow, 'slug' | 'published_at' | 'edited_at'>[], site: string): string {
  const urls = rows.map(r =>
    `<url><loc>${site}${newsStoryPath(r.slug)}</loc><lastmod>${new Date(r.edited_at ?? r.published_at).toISOString()}</lastmod></url>`).join('')
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`
}
