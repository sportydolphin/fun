// A WPBL NOW video is a YouTube link a writer pasted (`news_posts.cover_url`, on a `video` post or a story), not a
// row of `wpbl_videos`: the third partner's videos live on their own channel, which the Watch sync
// does not read. Only the id is kept from the link, so whatever the writer pasted (a share link, a
// Short, a link with a timestamp) the page embeds the same player and nothing else from the address.

export interface YouTubeRef { id: string; short: boolean }

const ID = /^[A-Za-z0-9_-]{11}$/

export function parseYouTube(raw: string | null | undefined): YouTubeRef | null {
  if (!raw) return null
  let u: URL
  try { u = new URL(raw.trim()) } catch { return null }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  const host = u.hostname.replace(/^(www|m|music)\./, '')
  const parts = u.pathname.split('/').filter(Boolean)
  let id: string | null = null
  let short = false
  if (host === 'youtu.be') id = parts[0] ?? null
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (parts[0] === 'watch') id = u.searchParams.get('v')
    else if (parts[0] === 'shorts') { id = parts[1] ?? null; short = true }
    else if (parts[0] === 'embed' || parts[0] === 'live' || parts[0] === 'v') id = parts[1] ?? null
  }
  return id && ID.test(id) ? { id, short } : null
}

/** The link as YouTube itself writes it, for "Watch on YouTube" and for the stored value. */
export const youTubeLink = (v: YouTubeRef): string =>
  v.short ? `https://www.youtube.com/shorts/${v.id}` : `https://www.youtube.com/watch?v=${v.id}`
