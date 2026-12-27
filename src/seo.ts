// Per-route <title>, meta description, canonical, and Open Graph/Twitter tags.
//
// The app is client-rendered, so without this every route would inherit the single
// static <title>/description baked into index.html, meaning Google could never rank a
// distinct "WPBL stats" page because, as far as the markup was concerned, one didn't
// exist. Googlebot renders JS and reads what this hook sets on route change; index.html
// still carries sensible defaults for non-JS crawlers and social unfurlers.
import { useEffect, useState } from 'react'
import type { GlossaryRule } from './league/glossary'
import { newsStorySlugFromPath } from './wpbl/news/paths'
import { wpblWatchVideoIdFromPath, wpblPhotoIdFromPath, wpblAskSlugFromPath, wpblReplayFromPath, wpblReplayTags } from './wpbl/routes'
import { EDGE_JSONLD_ID } from './wpbl/edgePage'
import { DEFAULT, ROUTES, type Seo } from './routeSeo'
import { MLB_GLOSSARY_PAGE, mlbGamePkFromPath, mlbSeriesFromPath, mlbPostseasonSeasonFromPath } from './mlb/routes'

const SITE = 'https://sportydolphin.fun'

/** A rules page's FAQ markup, from the rules the page itself shows. */
const faq = (rules: readonly GlossaryRule[]): Record<string, unknown> => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: rules.map(r => ({
    '@type': 'Question',
    name: r.question,
    acceptedAnswer: { '@type': 'Answer', text: r.note ? `${r.answer} ${r.note}` : r.answer },
  })),
})

/** The two rules pages' markup, from a module fetched when the route opens. Imported here those (and
 *  league/glossary under them) rode in the JavaScript every page loads before it can draw. */
const RULES_JSONLD: Record<string, () => Promise<Record<string, unknown>>> = {
  '/wpbl/glossary': () => import('./wpbl/glossary').then(m => faq(m.WPBL_RULES)),
  [MLB_GLOSSARY_PAGE]: () => import('./mlb/statGlossary').then(m => faq(m.MLB_RULES)),
}

export { WPBL_ROUTES_SEASON, wpblSeasonSeo } from './routeSeo'

// ─── Routes whose tags are not knowable from the path alone ───────────────────
//
// A player page is titled with the player's name, and the name arrives with the roster
// fetch, several hundred milliseconds after the route does. ROUTES is a static map keyed on
// the path, so the section registers the tags here once it can and clears them when the
// player closes.
//
// Why a subscription rather than a prop: `useSeo` is called by src/App.tsx, which is the
// PARENT of the lazy WPBL chunk and knows nothing about players. React runs child effects
// before parent ones, so a child writing the tags directly would simply be overwritten by
// the parent's `useSeo` on the same commit. Registering the value and waking `useSeo` puts
// the last write back in one place.
const subscribers = new Set<() => void>()
let dynamicSeo: { path: string; seo: Seo } | null = null

/** Register (or clear, with null) the tags for a route ROUTES cannot describe. `path` is
 *  matched against the current pathname, so a stale registration cannot leak onto another
 *  page even if a caller forgets to clear it. */
export function setDynamicSeo(next: { path: string; seo: Seo } | null) {
  dynamicSeo = next
  subscribers.forEach(fn => fn())
}

/** What is registered now, so a sheet titling itself over a page can put the page's tags back. */
export const getDynamicSeo = (): { path: string; seo: Seo } | null => dynamicSeo

// A video before its row has landed (WatchVideoPage registers the real title), and for a crawler
// that reads the tags before the fetch.
const WPBL_VIDEO_SEO: Seo = {
  title: 'WPBL video | sportydolphin.fun',
  description: "A video from the Women's Pro Baseball League.",
}

// A photo before the gallery has its row (PhotosGalleryPage registers the caption).
const WPBL_PHOTO_SEO: Seo = {
  title: 'WPBL photo | sportydolphin.fun',
  description: "A photo from the Women's Pro Baseball League.",
}

// An answer page before its question is read (AskPage registers the ranking's own title). Noindex
// until then: only the curated set is indexed (`askIndexed` in wpbl/ask.ts), and AskPage lifts it
// for those once it knows the page is one of them.
const WPBL_ASK_SEO: Seo = {
  title: 'WPBL leaders | sportydolphin.fun',
  description: "A ranking from the Women's Pro Baseball League's stats.",
  noindex: true,
}

// An MLB game before its sheet has the teams to title it with (mlb/state/gameSeo.ts), and for a
// crawler that reads the tags before the fetch lands. Better than the site default, which is about
// both leagues and names neither game nor team.
const MLB_GAME_SEO: Seo = {
  title: 'MLB Game Center: box score, play-by-play and win probability | sportydolphin.fun',
  description: 'An MLB game: the box score, every play, the line score and the win probability, live or final.',
}

// Until the bracket arrives and the sheet names the teams (useSeriesSeo in SeriesSheet.tsx).
const MLB_SERIES_SEO: Seo = {
  title: 'MLB postseason series: every game, starters and leaders | sportydolphin.fun',
  description: 'An MLB postseason series: every game, the next starters, the series leaders and how the two teams compare.',
}

// One page a season, so the season is the title: "2025 MLB postseason" is what a reader searches.
function mlbPostseasonSeo(season: number): Seo {
  return {
    title: `${season} MLB postseason: bracket, every series and leaders | sportydolphin.fun`,
    description: `The ${season} MLB postseason: the champion, the World Series MVP, the bracket, every series and the postseason leaders.`,
  }
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

function upsertLink(rel: string, href: string) {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)
  if (!el) {
    el = document.createElement('link')
    el.setAttribute('rel', rel)
    document.head.appendChild(el)
  }
  el.setAttribute('href', href)
}

// A game's replay: sent to people, not searched for yet, so noindex and out of the sitemap.
function wpblReplaySeo(path: string): Seo | null {
  const replay = wpblReplayFromPath(path)
  if (!replay) return null
  const { title, description } = wpblReplayTags(replay)
  return { title, description, noindex: true }
}

/** Set document title + meta/canonical/OG tags for the current route path. */
export function useSeo(path: string) {
  // Bumped when a section registers dynamic tags, so the effect below re-runs on a route
  // whose path did not change (the roster landing under an already-open player page).
  const [dynamicVersion, setDynamicVersion] = useState(0)
  useEffect(() => {
    const wake = () => setDynamicVersion(v => v + 1)
    subscribers.add(wake)
    return () => { subscribers.delete(wake) }
  }, [])

  useEffect(() => {
    const base = path.split('?')[0].replace(/\/+$/, '') || '/'
    const recapSeason = mlbPostseasonSeasonFromPath(base)
    const seo = (dynamicSeo?.path === base ? dynamicSeo.seo : null) ?? ROUTES[base]
      ?? wpblReplaySeo(base)
      ?? (wpblWatchVideoIdFromPath(base) ? WPBL_VIDEO_SEO : null)
      ?? (wpblPhotoIdFromPath(base) ? WPBL_PHOTO_SEO : null)
      ?? (wpblAskSlugFromPath(base) ? WPBL_ASK_SEO : null)
      // A story before it has loaded (StoryView registers its headline).
      ?? (newsStorySlugFromPath(base) ? ROUTES['/wpbl/news'] : null)
      ?? (mlbGamePkFromPath(base) ? MLB_GAME_SEO : null) ?? (mlbSeriesFromPath(base) ? MLB_SERIES_SEO : null)
      ?? (recapSeason ? mlbPostseasonSeo(recapSeason) : null) ?? DEFAULT
    const url = `${SITE}${base === '/' ? '/wpbl' : base}`
    // The canonical is the route's own URL unless it names another to consolidate onto (the
    // comparison's alphabetical spelling). og:url follows the canonical, which is the whole point
    // of declaring one: an unfurl and a search result should agree on which URL the page IS.
    const canonicalUrl = seo.canonical ? `${SITE}${seo.canonical}` : url

    document.title = seo.title
    upsertMeta('name', 'description', seo.description)
    upsertLink('canonical', canonicalUrl)

    // Written on EVERY route change, never only when noindex is set. The app is a SPA, so
    // a tag left behind by a previous route persists in <head>: set this conditionally and
    // one visit to /admin would deindex whatever public page the user navigated to next.
    upsertMeta('name', 'robots', seo.noindex ? 'noindex, nofollow' : 'index, follow')

    upsertMeta('property', 'og:title', seo.title)
    upsertMeta('property', 'og:description', seo.description)
    upsertMeta('property', 'og:url', canonicalUrl)
    upsertMeta('name', 'twitter:title', seo.title)
    upsertMeta('name', 'twitter:description', seo.description)

    // REMOVED WHEN THE ROUTE HAS NONE, for exactly the reason the `robots` note above gives:
    // this is a SPA, so a block left in <head> by a previous route outlives it. Without the
    // else branch, one visit to the rules page would have every page navigated to afterwards
    // claiming to be an FAQ about the WPBL's rules. Its own id keeps it clear of the site-wide
    // graph baked into index.html, which must survive every navigation untouched.
    const LD_ID = 'sd-route-jsonld'
    const write = (ld: Record<string, unknown>) => {
      const existing = document.getElementById(LD_ID)
      const el = existing ?? Object.assign(document.createElement('script'), { id: LD_ID, type: 'application/ld+json' })
      el.textContent = JSON.stringify(ld)
      if (!existing) document.head.appendChild(el)
    }
    document.getElementById(LD_ID)?.remove()
    // The player page's Person markup comes from the edge (src/wpbl/edgePage.ts), in its own block
    // so the line above leaves it alone while the reader stays on that page. Once they move
    // anywhere else it describes the wrong page.
    const edgeLd = document.getElementById(EDGE_JSONLD_ID)
    if (edgeLd && edgeLd.dataset.path !== base) edgeLd.remove()
    if (seo.jsonLd) write(seo.jsonLd)
    // A route left before its markup arrives must not have it written over the next one.
    let current = true
    RULES_JSONLD[base]?.().then(ld => { if (current) write(ld) }, () => { /* the page stands without it */ })
    return () => { current = false }
  }, [path, dynamicVersion])
}
