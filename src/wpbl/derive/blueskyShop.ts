// What a WPBL shop drop or restock looks like on Bluesky: one root post naming the items with up
// to four photos, then one reply per item carrying its link as a card.
//
// Pure, so what reaches a public timeline is tested; scripts/post-wpbl-bluesky-shop.ts does the
// network half. The Discord feed (scripts/watch-wpbl-restock.mjs) is the complete log; this is the
// public highlight, so it says less and says it once.
//
// WHY THE LINKS ARE IN THE REPLIES. A post holds 300 graphemes, and a product URL on this store
// runs 70 to 110 characters, so two links would leave no room for the names. The root keeps one
// short link, the shop's own domain, because a repost or a quote carries the root alone and a root
// with no link sends nobody anywhere.
//
// THE ROOT NAMES EVERY ITEM (Dec 24, 2026). A repost carries the root alone, and "+4 more" hides
// four things somebody wanted. So the root tries layouts from the fullest to the tightest and takes
// the first that names everything: whole titles, a shared tail said once, then one line per type of
// item with short names. A batch too big for the tightest is split into numbered threads
// (splitShopItems), never cut.
import { POST_LIMIT, clip, graphemes, tagFacets } from './blueskyRecap'
import { isNamedSize, sizeRuns } from '../../../shared/sizeRuns.js'

export type ShopKind = 'new' | 'restock'

export interface ShopVariant {
  id: number
  /** Shopify's option label, "M" or "7 1/8". "Default Title" on a product with no options. */
  title: string | null
  available: boolean
  priceCents: number | null
  /** This size is the news: it was sold out and came back. Unset on a new product. */
  back?: boolean
}

export interface ShopImage {
  url: string
  width: number | null
  height: number | null
}

export interface ShopItem {
  id: number
  title: string
  url: string
  image: ShopImage | null
  /** In the store's own order, which is what makes a size range right. */
  variants: ShopVariant[]
}

export interface ShopPostText {
  text: string
  /** Rich-text facets with UTF-8 byte offsets, ready for the record. */
  facets: unknown[]
}

export interface ShopReply extends ShopPostText {
  itemId: number
  /** The link card: the product page, titled and with its photo. */
  card: { uri: string; title: string; description: string; image: ShopImage | null }
}

export interface ShopThread {
  kind: ShopKind
  root: ShopPostText & { images: { itemId: number; image: ShopImage; alt: string }[] }
  replies: ShopReply[]
}

export const SHOP_DOMAIN = 'shop.womensprobaseballleague.com'
export const SHOP_URL = `https://${SHOP_DOMAIN}`

/** Bluesky's limit on images in one post. */
export const MAX_IMAGES = 4
/** A batch bigger than this becomes two threads. A thread of thirty cards is a wall. */
export const MAX_THREAD_ITEMS = 10
/** The shortest shared tail worth folding. Two words ("Full-Button Jersey") fold six jerseys into a
 *  heading that says almost nothing and a list that still says most of each title. */
const MIN_FOLD_WORDS = 3

const HEADINGS: Record<ShopKind, string> = {
  new: 'New in the WPBL shop ⚾',
  restock: 'Back in the WPBL shop ⚾',
}

const TAG = 'wpbl'
const FOOTER = `${SHOP_DOMAIN} #${TAG}`

const money = (cents: number): string => `$${(cents / 100).toFixed(2)}`

/**
 * What the item costs among what can be bought now. "from $X" only when the sizes on sale differ
 * in price, which on this store is an XXL upcharge.
 */
export function itemPrice(item: ShopItem): string | null {
  const live = item.variants.filter(v => v.available && v.priceCents != null)
  const pool = live.length ? live : item.variants.filter(v => v.priceCents != null)
  if (!pool.length) return null
  const prices = pool.map(v => v.priceCents as number)
  const low = Math.min(...prices)
  return prices.some(p => p !== low) ? `from ${money(low)}` : money(low)
}

/**
 * The sizes on sale, as runs in the store's order: "6 5/8–7 1/8, 7 5/8–8 1/4". Null when there is
 * nothing to say: a product with no sizes, or one with every size in stock.
 *
 * Runs rather than a list because Discord's list of thirteen cap sizes is a paragraph, and the
 * runs also show the gaps, which is the thing a buyer is looking for.
 */
export function sizeSummary(variants: ShopVariant[]): string | null {
  const sized = variants.filter(v => isNamedSize(v.title))
  if (sized.length < 2) return null
  if (sized.every(v => v.available)) return null
  return sizeRuns(sized.map(v => ({ title: v.title, on: v.available })))
}

/** The sizes that came back and can still be bought: "M, L", or "all sizes". Null when there is
 *  nothing to name: a new product, or one with no sizes. */
export function backSummary(variants: ShopVariant[]): string | null {
  const sized = variants.filter(v => isNamedSize(v.title))
  if (sized.length > 1 && sized.every(v => v.back && v.available)) return 'all sizes'
  return sizeRuns(sized.map(v => ({ title: v.title, on: v.back === true && v.available })))
}

/** "Title – Qualifier" split at its last dash, so "– Unsigned" and "- Green" do not stop the
 *  shared tail from being found. */
function splitQualifier(title: string): { base: string; qualifier: string | null } {
  const m = /^(.*\S)\s+[–-]\s+(\S.*)$/.exec(title)
  return m ? { base: m[1], qualifier: m[2] } : { base: title, qualifier: null }
}

/** "Bobblehead" to "Bobbleheads". Only the last word, and only a plain one. */
const plural = (s: string): string => (/s$/i.test(s) ? s : `${s}s`)

interface Fold {
  heading: string
  labels: string[]
}

/**
 * The shared tail said once: "WPBL Inaugural Season Bobbleheads, $49.99:" over "Alli Schroder,
 * Amanda Gianelloni, …". Null when the items share fewer than MIN_FOLD_WORDS trailing words, or
 * when the tail would leave an item with nothing of its own to say.
 */
export function foldTitles(items: ShopItem[]): Fold | null {
  if (items.length < 2) return null
  const parts = items.map(i => ({ item: i, ...splitQualifier(i.title) }))
  const words = parts.map(p => p.base.split(/\s+/))
  let shared = 0
  for (;;) {
    const w = words[0][words[0].length - 1 - shared]
    if (w == null || !words.every(ws => ws[ws.length - 1 - shared] === w)) break
    shared++
  }
  if (shared < MIN_FOLD_WORDS) return null
  if (words.some(ws => ws.length <= shared)) return null

  // The heading carries the price most of them share; an item that differs says its own.
  const prices = items.map(itemPrice)
  const counts = new Map<string, number>()
  for (const p of prices) if (p) counts.set(p, (counts.get(p) ?? 0) + 1)
  const common = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null

  const tail = words[0].slice(-shared)
  tail[tail.length - 1] = plural(tail[tail.length - 1])
  const heading = `${tail.join(' ')}${common ? `, ${common}` : ''}:`
  const labels = parts.map((p, i) => {
    const own = words[i].slice(0, words[i].length - shared).join(' ')
    const extra = [p.qualifier, prices[i] && prices[i] !== common ? prices[i] : null, backSummary(items[i].variants)]
      .filter(Boolean)
    return extra.length ? `${own} (${extra.join(', ')})` : own
  })
  return { heading, labels }
}

// ─── The tight layout: one line per type, short names ───────────────────────

const TYPES: [heading: string, matches: RegExp][] = [
  ['Jerseys', /\bjersey\b/i],
  ['Caps', /\bcap\b/i],
  ['Hoodies', /\b(hoodie|hooded sweatshirt)\b/i],
  ['Shirts', /\b(t-shirt|tee|shirt)\b/i],
  ['Bobbleheads', /\bbobblehead\b/i],
]
const typeOf = (title: string): string => TYPES.find(([, re]) => re.test(title))?.[0] ?? 'Also'

/** Words every title of a type repeats, which the line's own heading already says. */
const BOILERPLATE = /\b(WPBL|Inaugural Season|Official|On-Field|Full-Button|Jersey|New Era|Fitted Cap|Cap|Premium Pullover|Hoodie|Hooded Sweatshirt|Baseball T-Shirt|T-Shirt|Tee|Bobblehead)\b/g
const CITIES: [RegExp, string][] = [[/\bLos Angeles\b/, 'LA'], [/\bSan Francisco\b/, 'SF'], [/\bNew York\b/, 'NY']]

function shortTitle(title: string, abbreviate: boolean): string {
  let s = title.replace(BOILERPLATE, ' ').replace(/\s+[–-]\s+/g, ' ').replace(/\s+/g, ' ').trim()
  if (abbreviate) for (const [re, short] of CITIES) s = s.replace(re, short)
  return s || title
}

/** "Jerseys: LA Alternate (M), SF Away (M, L)", a line per type in the items' order. */
function groupedLines(items: ShopItem[], opts: { abbreviate: boolean; sizes: boolean }): string[] {
  const shorts = items.map(i => shortTitle(i.title, opts.abbreviate))
  const lines = new Map<string, string[]>()
  items.forEach((item, i) => {
    const type = typeOf(item.title)
    // Two items that shorten to one name would read as a repeat, so those keep their whole titles.
    const twin = items.some((o, j) => j !== i && shorts[j] === shorts[i] && typeOf(o.title) === type)
    const back = opts.sizes ? backSummary(item.variants) : null
    const label = `${twin ? item.title : shorts[i]}${back ? ` (${back})` : ''}`
    lines.set(type, [...(lines.get(type) ?? []), label])
  })
  return [...lines].map(([type, labels]) => `${type}: ${labels.join(', ')}`)
}

// ─── Order ──────────────────────────────────────────────────────────────────

/** Jerseys lead, alternates first, because they are what people wait for (Dec 24, 2026); then
 *  items that had been sold out completely; then the rest. */
function rank(item: ShopItem): number {
  if (/\bjersey\b/i.test(item.title)) return /\balternate\b/i.test(item.title) ? 0 : 1
  const live = item.variants.filter(v => v.available)
  return live.length > 0 && live.every(v => v.back) ? 2 : 3
}

/** The order of the names, the photos and the replies. By title within a rank, so a drop of four
 *  teams' caps reads Boston, Los Angeles, New York, San Francisco. */
export const shopOrder = (items: ShopItem[]): ShopItem[] =>
  [...items].sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title))

/**
 * A link facet whose shown text differs from its target: the root says the shop's domain and,
 * when the thread is one item, opens that item. Byte offsets, the same trap `linkFacets` documents.
 */
export function linkFacet(text: string, shown: string, uri: string): unknown[] {
  const at = text.lastIndexOf(shown)
  if (at < 0) return []
  const enc = new TextEncoder()
  const byteStart = enc.encode(text.slice(0, at)).length
  return [{
    index: { byteStart, byteEnd: byteStart + enc.encode(shown).length },
    features: [{ $type: 'app.bsky.richtext.facet#link', uri }],
  }]
}

/** Which of several threads this is, when one batch needed more than one. */
export interface ShopPart { n: number; of: number }

const rootHeading = (kind: ShopKind, part?: ShopPart): string =>
  part && part.of > 1 ? `${HEADINGS[kind]} (${part.n} of ${part.of})` : HEADINGS[kind]

const layout = (heading: string, body: string[]): string => [heading, ...body, FOOTER].join('\n')

/** The fullest layout that names every item inside the limit, or null when none does. */
function rootNamingAll(heading: string, items: ShopItem[]): string | null {
  const bullets = (withPrice: boolean) => items.map(i => {
    const price = withPrice ? itemPrice(i) : null
    const back = backSummary(i.variants)
    return `• ${i.title}${price ? `, ${price}` : ''}${back ? ` (${back})` : ''}`
  })
  const fold = foldTitles(items)
  const bodies = [
    bullets(true),
    ...(fold ? [[fold.heading, fold.labels.join(', ')]] : []),
    bullets(false),
    groupedLines(items, { abbreviate: false, sizes: true }),
    groupedLines(items, { abbreviate: true, sizes: true }),
    groupedLines(items, { abbreviate: true, sizes: false }),
  ]
  return bodies.map(b => layout(heading, b)).find(t => graphemes(t) <= POST_LIMIT) ?? null
}

/** The root post: heading, every item's name, the shop link. Hand it a batch from splitShopItems;
 *  one that cannot be named whole throws rather than posting a list with something missing. */
export function shopRootText(kind: ShopKind, items: ShopItem[], part?: ShopPart): ShopPostText {
  const heading = rootHeading(kind, part)
  const text = rootNamingAll(heading, items) ?? (items.length === 1
    ? layout(heading, [clip(items[0].title, POST_LIMIT - graphemes(layout(heading, [''])))])
    : null)
  if (text == null) throw new Error(`${items.length} shop items do not fit one post; split them first`)
  const target = items.length === 1 ? items[0].url : SHOP_URL
  return { text, facets: [...linkFacet(text, SHOP_DOMAIN, target), ...tagFacets(text, TAG)] }
}

/**
 * A kind's queued items as the threads they need: one, unless they are more than a thread holds or
 * more than a root can name. Split evenly, so eleven items are six and five rather than ten and one.
 */
export function splitShopItems(kind: ShopKind, unsorted: ShopItem[]): ShopItem[][] {
  const items = shopOrder(unsorted)
  for (let of = 1; of < items.length; of++) {
    const size = Math.ceil(items.length / of)
    if (size > MAX_THREAD_ITEMS) continue
    const batches: ShopItem[][] = []
    for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size))
    const fits = batches.every((b, i) =>
      b.length === 1 || rootNamingAll(rootHeading(kind, { n: i + 1, of: batches.length }), b) != null)
    if (fits) return batches
  }
  return items.map(i => [i])
}

/** One item's reply: its name and price, the sizes that came back and what else is in stock (or,
 *  on a new product, the sizes on sale when not all are), and its card. */
export function shopItemReply(item: ShopItem): ShopReply {
  const price = itemPrice(item)
  const back = backSummary(item.variants)
  const also = back
    ? sizeRuns(item.variants.map(v => ({ title: v.title, on: v.available && !v.back })))
    : null
  const sizes = back ? null : sizeSummary(item.variants)
  const facts = [
    back ? `Back: ${back}` : null,
    also ? `Also in stock: ${also}` : null,
    sizes ? `Sizes: ${sizes}` : null,
  ].filter((f): f is string => f != null)
  const text = clip([`${item.title}${price ? `, ${price}` : ''}`, ...facts].join('\n'), POST_LIMIT)
  return {
    itemId: item.id,
    text,
    facets: [],
    card: {
      uri: item.url,
      title: item.title,
      description: [price, ...facts].filter(Boolean).join(' · '),
      image: item.image,
    },
  }
}

/** The whole thread for one batch from splitShopItems. */
export function buildShopThread(kind: ShopKind, unsorted: ShopItem[], part?: ShopPart): ShopThread {
  const items = shopOrder(unsorted)
  const images = items
    .filter((i): i is ShopItem & { image: ShopImage } => i.image != null)
    .slice(0, MAX_IMAGES)
    .map(i => ({ itemId: i.id, image: i.image, alt: i.title }))
  return { kind, root: { ...shopRootText(kind, items, part), images }, replies: items.map(shopItemReply) }
}
