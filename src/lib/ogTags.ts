// Rewriting a page's preview tags at the edge, for both sections' Pages Functions
// (functions/wpbl/index.ts and functions/mlb/index.ts). One copy, because the rules below are
// what make an unfurl work at all, and two copies would drift the way the slug rules once did.
//
// Imports nothing: it runs in the Workers runtime, and HTMLRewriter is that runtime's global.

export interface OgTags {
  title: string
  ogTitle: string
  description: string
  url: string
  /** Absolute, 1200x630, or null to keep index.html's default cover. */
  image: string | null
  /** Its real size, for an image that cannot be 1200x630: someone else's poster, close to the shape. */
  imageSize?: { width: number; height: number }
  imageAlt: string | null
  ogType: string
}

/**
 * The page with its tags replaced. Every tag is edited in place, never appended, because
 * unfurlers take the FIRST occurrence of a property: a second og:title further down the head is
 * ignored. index.html carries a full set of defaults, including the image tags, so there is always
 * something to edit. Where the runtime has no HTMLRewriter (the test runner), the page goes out
 * untouched, which is also what every caller does when it cannot build a card.
 */
export function rewriteOgTags(page: Response, tags: OgTags): Response {
  if (typeof HTMLRewriter === 'undefined') return page
  const replacements: Record<string, string> = {
    'og:type': tags.ogType,
    'og:title': tags.ogTitle,
    'og:description': tags.description,
    'og:url': tags.url,
    'twitter:title': tags.ogTitle,
    'twitter:description': tags.description,
    description: tags.description,
  }

  // The image must already be 1200x630, the shape of the default cover, so the size tags carry
  // over untouched. That shape is the only instruction an unfurler that asks us nothing can
  // follow: Bluesky reads og: alone, never sees twitter:card, and center-crops whatever it gets to
  // one 1.91:1 band, which is how a square headshot once arrived as a strip across a face.
  if (tags.image) {
    replacements['og:image'] = tags.image
    if (tags.imageAlt) replacements['og:image:alt'] = tags.imageAlt
    replacements['twitter:image'] = tags.image
    replacements['twitter:card'] = 'summary_large_image'
    if (tags.imageSize) {
      replacements['og:image:width'] = String(tags.imageSize.width)
      replacements['og:image:height'] = String(tags.imageSize.height)
    }
  }

  return new HTMLRewriter()
    .on('title', { element(el) { el.setInnerContent(tags.title) } })
    .on('meta', {
      element(el) {
        const key = el.getAttribute('property') || el.getAttribute('name')
        if (!key) return
        const value = replacements[key]
        if (value) el.setAttribute('content', value)
      },
    })
    .transform(page)
}

/** What an edge-filled page carries besides its preview tags. See src/wpbl/edgePage.ts for why. */
export interface EdgeBody {
  /** Absolute URL for a <link rel="canonical">. index.html must never carry one, since it is served
   *  for every route; here the function knows which page it is serving, so the tag can be right. */
  canonical?: string
  /** A complete <script type="application/ld+json"> element, appended to <head>. */
  jsonLdScript?: string
  /** True for a page the app marks noindex, so the first pass a crawler reads already says so.
   *  index.html carries no robots tag (it is served for every route), and seo.ts updates this
   *  one in place once the app runs. */
  noindex?: boolean
  /** Text for the fallback's <h1>, which index.html sets to the site's name on every page. */
  h1?: string
  /** Markup inserted right after that <h1>. The rest of the fallback (the boot status line the
   *  inline script writes to, the policy links) stays as it is. */
  afterH1?: string
}

/** The page with its first-pass content filled in. Same contract as rewriteOgTags: no HTMLRewriter,
 *  no change. */
export function rewriteEdgeBody(page: Response, body: EdgeBody): Response {
  if (typeof HTMLRewriter === 'undefined') return page
  let rw = new HTMLRewriter()
  if (body.canonical || body.jsonLdScript || body.noindex) {
    const head = (body.canonical ? `<link rel="canonical" href="${body.canonical.replace(/"/g, '&quot;')}" />` : '')
      + (body.noindex ? '<meta name="robots" content="noindex, nofollow" />' : '')
      + (body.jsonLdScript ?? '')
    rw = rw.on('head', { element(el) { el.append(head, { html: true }) } })
  }
  if (body.h1 || body.afterH1) {
    rw = rw.on('#app > main > h1', {
      element(el) {
        if (body.h1) el.setInnerContent(body.h1)
        if (body.afterH1) el.after(body.afterH1, { html: true })
      },
    })
  }
  return rw.transform(page)
}

// Minimal shapes for the one Workers global this touches, so the repo does not take on
// @cloudflare/workers-types for it.
declare class HTMLRewriter {
  on(selector: string, handlers: { element(el: HtmlElement): void }): HTMLRewriter
  transform(response: Response): Response
}
interface HtmlElement {
  getAttribute(name: string): string | null
  setAttribute(name: string, value: string): void
  setInnerContent(content: string, options?: { html: boolean }): void
  append(content: string, options?: { html: boolean }): void
  after(content: string, options?: { html: boolean }): void
}
