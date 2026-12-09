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
// WHY TITLES FOLD. The store's titles are long and repeat themselves: on Dec 8, 2026 ten
// bobbleheads each ended in "WPBL Inaugural Season Bobblehead", and listed whole, four of the ten
// fit. When every item shares a tail of three words or more, the tail is said once as a heading
// and the list carries only what differs, if that names more items than the plain list does.
import { POST_LIMIT, clip, graphemes, tagFacets } from './blueskyRecap'
import { isNamedSize, sizeRuns } from '../../../shared/sizeRuns.js'

export type ShopKind = 'new' | 'restock'

export interface ShopVariant {
  id: number
  /** Shopify's option label, "M" or "7 1/8". "Default Title" on a product with no options. */
  title: string | null
  available: boolean
  priceCents: number | null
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
  /** The item this reply is for; null on the closing "+N more" reply. */
  itemId: number | null
  /** The link card: the product page, titled and with its photo. Null on the closing reply. */
  card: { uri: string; title: string; description: string; image: ShopImage | null } | null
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
/** Replies past this collapse into one "+N more" reply. A thread of thirty cards is a wall. */
export const MAX_REPLIES = 10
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
    const extra = [p.qualifier, prices[i] && prices[i] !== common ? prices[i] : null].filter(Boolean)
    return extra.length ? `${own} (${extra.join(', ')})` : own
  })
  return { heading, labels }
}

/** The text between the heading and the footer, cut to fit, with "+N more" for the rest.
 *  Returns how many items it names so the two layouts can be compared. */
function fitBody(
  heading: string,
  lead: string[],
  labels: string[],
  join: (shown: string[]) => string[],
): { body: string[]; shown: number } {
  for (let n = labels.length; n >= 1; n--) {
    const rest = labels.length - n
    const body = [...lead, ...join(labels.slice(0, n)), ...(rest ? [`+${rest} more`] : [])]
    if (graphemes([heading, ...body, FOOTER].join('\n')) <= POST_LIMIT) return { body, shown: n }
  }
  return { body: [...lead, `${labels.length} items`], shown: 0 }
}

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

/** The root post: heading, the names (folded if that names more), "+N more", the shop link. */
export function shopRootText(kind: ShopKind, items: ShopItem[]): ShopPostText {
  const heading = HEADINGS[kind]
  const plain = fitBody(heading, [], items.map(i => {
    const price = itemPrice(i)
    return `• ${i.title}${price ? `, ${price}` : ''}`
  }), shown => shown)

  let best = plain
  const fold = foldTitles(items)
  if (fold) {
    const folded = fitBody(heading, [fold.heading], fold.labels, shown => [shown.join(', ')])
    if (folded.shown > plain.shown) best = folded
  }

  // One item reads better whole than clipped by a list's layout.
  const body = best.shown === 0 && items.length === 1
    ? [clip(items[0].title, POST_LIMIT - graphemes(`${heading}\n\n${FOOTER}`) - 1)]
    : best.body
  const text = [heading, ...body, FOOTER].join('\n')
  const target = items.length === 1 ? items[0].url : SHOP_URL
  return { text, facets: [...linkFacet(text, SHOP_DOMAIN, target), ...tagFacets(text, TAG)] }
}

/** One item's reply: its name and price, the sizes on sale when not all are, and its card. */
export function shopItemReply(item: ShopItem): ShopReply {
  const price = itemPrice(item)
  const sizes = sizeSummary(item.variants)
  const lines = [`${item.title}${price ? `, ${price}` : ''}`]
  if (sizes) lines.push(`Sizes: ${sizes}`)
  const text = clip(lines.join('\n'), POST_LIMIT)
  return {
    itemId: item.id,
    text,
    facets: [],
    card: {
      uri: item.url,
      title: item.title,
      description: [price, sizes ? `Sizes: ${sizes}` : null].filter(Boolean).join(' · '),
      image: item.image,
    },
  }
}

/**
 * The whole thread for one kind's queued items. Items are named in title order, so a drop of
 * four teams' caps reads Boston, Los Angeles, New York, San Francisco and the photos follow.
 */
export function buildShopThread(kind: ShopKind, unsorted: ShopItem[]): ShopThread {
  const items = [...unsorted].sort((a, b) => a.title.localeCompare(b.title))
  const root = shopRootText(kind, items)
  const images = items
    .filter((i): i is ShopItem & { image: ShopImage } => i.image != null)
    .slice(0, MAX_IMAGES)
    .map(i => ({ itemId: i.id, image: i.image, alt: i.title }))

  const overflow = items.length > MAX_REPLIES
  const replied = overflow ? items.slice(0, MAX_REPLIES - 1) : items
  const replies = replied.map(shopItemReply)
  if (overflow) {
    const text = `+${items.length - replied.length} more in the shop\n${SHOP_DOMAIN}`
    replies.push({ itemId: null, text, facets: linkFacet(text, SHOP_DOMAIN, SHOP_URL), card: null })
  }
  return { kind, root: { ...root, images }, replies }
}
