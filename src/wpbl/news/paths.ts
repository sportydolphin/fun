// WPBL NOW's addresses. Kept apart from routes.ts's helpers so the news modules import nothing
// heavier than a string; routes.ts re-exports them beside every other page.
//
// A published story is `/wpbl/news/<slug>`. A draft or a story in review is `/wpbl/news?story=<slug>`:
// the Pages Function in front of the path reads as a signed-out visitor and answers a real 404 for
// anything the public cannot read (functions/wpbl/index.ts), which would lock writers out of their
// own drafts. The page moves the address between the two as the story's status changes.
export const NEWS_PAGE = '/wpbl/news'
export const NEWS_DESK_PAGE = '/wpbl/news/desk'
export const NEWS_RSS_PATH = '/wpbl/news/feed.xml'
export const NEWS_SITEMAP_PATH = '/wpbl/news/sitemap.xml'

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export const isNewsSlug = (s: string) => s.length <= 80 && SLUG.test(s)

/** A published story's address. */
export const newsStoryPath = (slug: string) => `${NEWS_PAGE}/${slug}`

/** A story's address for whoever may open it: its own path once published, the query until then. */
export const newsAddress = (s: { slug: string; status: string }, edit = false) =>
  s.status === 'published' ? `${newsStoryPath(s.slug)}${edit ? '?edit' : ''}`
    : `${NEWS_PAGE}?story=${encodeURIComponent(s.slug)}${edit ? '&edit' : ''}`

/** The slug of a story's path, or null for any other path, the desk included. */
export function newsStorySlugFromPath(pathname: string): string | null {
  const path = pathname.replace(/\/+$/, '')
  if (!path.startsWith(`${NEWS_PAGE}/`) || path === NEWS_DESK_PAGE) return null
  const slug = path.slice(NEWS_PAGE.length + 1)
  return isNewsSlug(slug) ? slug : null
}
