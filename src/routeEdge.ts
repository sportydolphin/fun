// A fixed page (a tab, a team, the glossary) with its own title, description, canonical and first-pass
// text written into the HTML at the edge, from the table the app reads (routeSeo.ts). No database
// read: these are the pages most visits land on, and a query here would hold up every one of them.
import { ROUTES, wpblSeasonSeo } from './routeSeo'
import { rewriteEdgeBody, rewriteOgTags } from './lib/ogTags'
import { routeFallbackHtml, type EdgeLink } from './wpbl/edgePage'

const BRAND = ' | sportydolphin.fun'

const WPBL_PAGES: EdgeLink[] = [
  { name: 'Scores and schedule', path: '/wpbl/schedule' },
  { name: 'Standings', path: '/wpbl/standings' },
  { name: 'Stats', path: '/wpbl/stats' },
  { name: 'Players', path: '/wpbl/players' },
  ...Object.keys(ROUTES).filter(p => p.startsWith('/wpbl/teams/'))
    .map(path => ({ name: ROUTES[path].title.split(':')[0], path })),
  { name: '2027 rosters', path: '/wpbl/rosters' },
  { name: '2027 draft', path: '/wpbl/draft' },
  { name: 'Watch', path: '/wpbl/watch' },
  { name: 'About the league', path: '/wpbl/league' },
  { name: 'Glossary', path: '/wpbl/glossary' },
]

export interface RouteTags {
  title: string
  description: string
  heading: string
  url: string
  /** Null when the address names a season: only the app knows whether that year is the current one,
   *  whose page is the bare tab, and a canonical written wrong here is one Google keeps. */
  canonical: string | null
  noindex: boolean
}

/** The tags for a fixed page's address, or null for a page that is not one. */
export function routeTags(url: URL, site: string): RouteTags | null {
  const path = url.pathname.replace(/\/+$/, '') || '/'
  if (!Object.prototype.hasOwnProperty.call(ROUTES, path)) return null
  const year = url.searchParams.get('season')
  const season = year && /^20\d\d$/.test(year) ? Number(year) : null
  const seo = (season && path.startsWith('/wpbl') ? wpblSeasonSeo(path, season, true) : null) ?? ROUTES[path]
  return {
    title: seo.title,
    description: seo.description,
    heading: seo.title.replace(BRAND, ''),
    url: `${site}${seo.canonical ?? path}`,
    canonical: url.searchParams.has('season') ? null : `${site}${seo.canonical ?? path}`,
    noindex: !!seo.noindex,
  }
}

/** The page with its own tags. One that is not a fixed page, or not HTML, goes out as it came. */
export function rewriteRoute(page: Response, url: URL, site: string): Response {
  const tags = routeTags(url, site)
  if (!tags || !(page.headers.get('content-type') || '').includes('text/html')) return page
  const wpbl = url.pathname.startsWith('/wpbl')
  const here = new URL(tags.url).pathname
  return rewriteEdgeBody(rewriteOgTags(page, {
    title: tags.title, ogTitle: tags.heading, description: tags.description, url: tags.url,
    image: null, imageAlt: null, ogType: 'website',
  }), {
    canonical: tags.canonical ?? undefined,
    noindex: tags.noindex,
    h1: tags.heading,
    afterH1: routeFallbackHtml(tags.description, wpbl ? WPBL_PAGES.filter(l => l.path !== here) : []),
  })
}
