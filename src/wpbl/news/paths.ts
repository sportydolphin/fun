// WPBL NOW's addresses. Kept apart from routes.ts's helpers so the news modules import nothing
// heavier than a string; routes.ts re-exports them beside every other page.
//
// A story is `/wpbl/news?story=<slug>` during the tester preview, not `/wpbl/news/<slug>`: a path
// wildcard needs a Pages Function in front of it answering a real 404 (functions/CLAUDE.md), and
// that function reads as a signed-out visitor, who cannot see a preview story. The launch moves
// stories to their own paths, with that function, when they become public.
export const NEWS_PAGE = '/wpbl/news'
export const NEWS_DESK_PAGE = '/wpbl/news/desk'
