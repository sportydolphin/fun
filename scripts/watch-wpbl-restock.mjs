#!/usr/bin/env node
/**
 * watch-wpbl-restock.mjs: watch the league's shop and say when something is new or back.
 *
 * WHY THIS EXISTS. It started as one question: the giveaway winner chose a cap that was out of
 * stock and the shop has no back-in-stock notification of its own. Asking that about the whole
 * catalog is the same question 271 times, so it now mirrors the store and reports what
 * changed.
 *
 * TWO AUDIENCES, TWO VOLUMES. 241 of 271 variants are sold out at the time of writing, so a
 * single restock day could move a lot at once, and a channel that pings on all of it gets
 * muted before it is ever useful.
 *   - The SHOP channel gets everything, quietly, batched into one message per run.
 *   - The PRIVATE channel gets a loud @everyone alert, for two things only: a product on the
 *     wpbl_restock_watch shortlist coming back (the giveaway cap), and NEW MERCH.
 * A watched product restocking produces both. They are different channels for different
 * audiences, so that is a complete shop feed and a targeted alert, not a duplicate.
 *
 * NEW MERCH IS LOUD BECAUSE IT CANNOT BE SHORTLISTED. The shortlist names a product handle, and
 * a handle can only be written down for something that already exists, so a drop could never
 * reach the loud channel by that route: the eight team jerseys that landed on Sep 7, 2026 went
 * to the quiet feed and nobody's phone. A drop is exactly the case where an hour late is too
 * late, so it gets the interruption, batched into one message however many arrive at once.
 *
 * HOW IT KNOWS. Shopify serves /products.json on every storefront: the published catalog,
 * 78 products in one page here, with an explicit `available` per variant. robots.txt permits
 * it (only /cart.js and the checkout paths are disallowed) and sets no Crawl-delay. The
 * snapshot in wpbl_shop_products / wpbl_shop_variants is what last run saw, and the diff
 * against it is the entire job.
 *
 * IT ANNOUNCES A CHANGE, NOT A STATE. At ten-minute intervals "this is in stock" stays true
 * for as long as the item sits there, so the snapshot is what stops 144 messages a day. A
 * variant going false to true is a restock; a product id never seen before is new merch.
 *
 * THE FIRST RUN ANNOUNCES NOTHING. An empty snapshot would otherwise read as 78 brand-new
 * products and one enormous message. Seeding records the catalog and stays quiet, the same
 * way post-wpbl-discord-highlights.mjs seeds. The one exception is the shortlist: a watched
 * item that is available during seeding is still shouted about, because missing that is the
 * failure this whole thing exists to prevent.
 *
 * IT NEVER BUYS. It notifies humans and stops: no cart, no checkout. The store's own
 * robots.txt asks that checkout stay human, and buying on someone's behalf the instant a page
 * changes is not a thing to automate.
 *
 * IT WATCHES TWO PLACES, AND THEY ARE NOT THE SAME KIND OF PLACE. Besides the Shopify store
 * there is The Realest (therealest.com/wpbl), where the league auctions memorabilia: game-used
 * bases, game-worn jerseys, locker nameplates, lineup cards, infield dirt. Every lot there is
 * one of one, so there is no such thing as a restock and the only event is a NEW LOT. 187 of
 * the 190 lots are already sold or ended; the three still open are buy-now.
 *
 * THE AUCTION SOURCE IS CHECKED HOURLY, NOT EVERY TEN MINUTES. Lots arrive in batch drops (70
 * on Jul 28, 104 over Aug 4-5, 14 across the fortnight after, none since Aug 17), so ten-minute
 * polling would be 144 requests a day to learn nothing twice a month. It is also not our host:
 * api.therealest.com/robots.txt is `Disallow: /`, which on an API subdomain usually means "stay
 * out of the search index" rather than "no clients", but it is still their stated wish, so the
 * watcher identifies itself honestly and asks as rarely as it can. If they would rather it
 * stopped, set WPBL_AUCTION_WATCH=off and it stops. The rate gate lives in the database rather
 * than in the cron, because GitHub's schedule slips: an interval measured from the last attempt
 * survives that, a second cron line does not.
 *
 * Usage:
 *   npm run restock-watch                 # check, announce what changed
 *   npm run restock-watch -- --dry-run    # check and render; writes nothing, posts nothing
 *   npm run restock-watch -- --status     # what the snapshot holds, check nothing
 *   npm run restock-watch -- --test-post  # post a sample to both webhooks, to prove they work
 *   npm run restock-watch -- --reseed     # re-record both catalogs silently, announce nothing
 *   npm run restock-watch -- --auction-now  # check the auction house regardless of the gate
 *
 * Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
 *   DISCORD_RESTOCK_WEBHOOK_URL  the private channel; loud alerts for the shortlist.
 *   DISCORD_SHOP_WEBHOOK_URL     the shop channel; everything, quietly. Falls back to the
 *                                restock webhook if unset, so it degrades to one channel.
 *   DISCORD_RESTOCK_MENTION      optional. The shortlist alert pings @everyone by default;
 *                                set a user ("<@123>") or role ("<@&456>") to narrow it.
 *   WPBL_BLUESKY_SHOP            optional. "off" stops queueing items for Bluesky.
 *
 * BLUESKY GETS A QUEUE, NOT A POST. New products and restocks go into
 * wpbl_bluesky_shop_items, and scripts/post-wpbl-bluesky-shop.ts posts each drop as one thread
 * once the queue has been quiet for a while. Bluesky has no edit, and drops land over several
 * runs, so posting here would split one drop into several permanent posts.
 */

import { createClient } from '@supabase/supabase-js'
// supabase-js constructs a realtime client even though nothing here subscribes, and Node < 22
// has no global WebSocket, so it needs `ws` handed to it or it throws at construction. Same
// line, same reason, as the sibling Discord scripts.
import ws from 'ws'
import { pathToFileURL } from 'node:url'
import { appendFileSync } from 'node:fs'
import { isNamedSize, sizeRuns } from '../shared/sizeRuns.js'
import { runWithHeartbeat } from '../shared/heartbeat.js'

// Run only when invoked directly. Imported (by the tests, which exercise the diff and the
// message building without a database or a webhook) this file must define and not do.
const IS_ENTRYPOINT = process.argv[1] != null
  && import.meta.url === pathToFileURL(process.argv[1]).href

// ─── Config ─────────────────────────────────────────────────────────────────

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? ''
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
const RESTOCK_WEBHOOK = (process.env.DISCORD_RESTOCK_WEBHOOK_URL ?? '').trim()
// One channel is a fine degenerate case: without its own webhook the shop feed joins the
// private channel rather than vanishing.
const SHOP_WEBHOOK = (process.env.DISCORD_SHOP_WEBHOOK_URL ?? '').trim() || RESTOCK_WEBHOOK

// Who the loud alert notifies. @everyone by default: in a private channel that is exactly the
// people who can see it, which is the point of putting it in one.
const MENTION = (process.env.DISCORD_RESTOCK_MENTION ?? '@everyone').trim()
// The shop feed never pings. With 241 variants sold out, a channel that notifies on every
// restock is a channel that gets muted, and a muted channel reports nothing at all.
const SHOP_MENTION = ''

const SHOP_DOMAIN = process.env.WPBL_SHOP_DOMAIN ?? 'shop.womensprobaseballleague.com'

// ─── The auction house: where, and how often ────────────────────────────────
//
// The Realest lists the league's memorabilia. `partner` is its own taxonomy rather than a text
// search: q=WPBL matches 187 lots on the words in a title, partner=WPBL matches 190 on who
// consigned them, which is the question actually being asked. Do not "simplify" it back to a
// free-text query; a lot titled only "Opening Day Game-Used Rosin Bag" is the league's lot and
// says WPBL nowhere.
const REALEST_API = process.env.WPBL_AUCTION_API ?? 'https://api.therealest.com/v1'
const REALEST_SITE = process.env.WPBL_AUCTION_SITE ?? 'https://therealest.com'
const REALEST_PARTNER = process.env.WPBL_AUCTION_PARTNER ?? 'WPBL'
// The API rejects anything above 100 with a 400, so 190 lots is two pages. The paging loop is
// not optional politeness: see fetchLots, where a short read has to ERROR.
const REALEST_PAGE_SIZE = 100
// An off switch that does not need a deploy or a secret rotation, because the reason to reach
// for it is "they asked us to stop" and that should take one variable.
const AUCTION_ENABLED = (process.env.WPBL_AUCTION_WATCH ?? 'on').trim().toLowerCase() !== 'off'
// Hourly, measured from the last ATTEMPT rather than the last success, so a source that is
// failing is retried at the same slow rate rather than every ten minutes. 55 rather than 60
// because GitHub's cron drifts, and a gate of exactly an hour against a tick that arrives at
// 59m50s silently becomes a two-hour gate.
const AUCTION_MIN_INTERVAL_MIN = Number(process.env.WPBL_AUCTION_INTERVAL_MIN ?? 55)

// Whether drops and restocks are queued for Bluesky (scripts/post-wpbl-bluesky-shop.ts).
// A repository variable, so switching the public half off takes one setting. Off queues nothing,
// rather than queueing and not posting, so switching it back on later does not post a backlog.
const BLUESKY_ENABLED = (process.env.WPBL_BLUESKY_SHOP ?? 'on').trim().toLowerCase() !== 'off'

const args = new Set(process.argv.slice(2))
const DRY_RUN = args.has('--dry-run')
const STATUS = args.has('--status')
const TEST_POST = args.has('--test-post')
const RESEED = args.has('--reseed')
const AUCTION_NOW = args.has('--auction-now')

// Be a courteous client: identify honestly rather than impersonating a browser, so either host
// can see what we are and block us if they would rather we stopped. That matters more for The
// Realest than for the Shopify store, since its API subdomain's robots.txt is `Disallow: /`:
// a watcher reaching it under a spoofed Chrome UA would be hiding, and this one is not.
const USER_AGENT =
  'sportydolphin.fun shop watcher (+https://sportydolphin.fun; contact via the WPBL fan Discord)'
const FETCH_TIMEOUT_MS = 20_000

// How long the store has to be unreachable before we say so. Six hours is ~36 consecutive
// failed runs: comfortably past a deploy, a blip or a rate limit, and far short of the day
// that would make a missed restock likely.
const ERROR_QUIET_HOURS = 6

// A wall of 60 bullet points is not read by anyone. Past this the list is truncated and counted.
//
// THIS IS NOT WHAT KEEPS A MESSAGE UNDER DISCORD'S CAP, and reading it as though it were cost a
// dropped announcement on Sep 9, 2026. Twelve lines is a count, and a line here is a name, a
// price and a URL on a second row, so one section of twelve can run past 2000 characters on its
// own and a message carries two of them. Discord answered 400 `Must be 2000 or fewer in length`,
// the post threw, and because the snapshot is only saved AFTER a successful post the job then
// retried the same too-long message on every run. The cap is enforced in `post` now, by
// splitting on line boundaries, so nothing is silently dropped and nothing loops.
const MAX_LINES_PER_SECTION = 12

/** Discord's hard limit on one message's content. */
const DISCORD_MAX = 2000

if (IS_ENTRYPOINT) {
  if (!SUPABASE_URL || !SERVICE_KEY) {
    console.error('❌  Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. The shop tables are server-only (RLS with no policies), so no other key can read or write them.')
    process.exit(1)
  }
  // Not an error, and deliberately not a failure: the workflow ships before the webhook does,
  // and a scheduled job that red-Xes every ten minutes until someone pastes a secret is a job
  // everybody learns to ignore before it ever does anything useful.
  // SHOP_WEBHOOK, not RESTOCK_WEBHOOK: the quiet feed is the half that carries the whole
  // story, and it falls back to the loud channel when it has none of its own. Gating the
  // whole job on the LOUD one meant retiring that channel switched the merch bot off too.
  if (!SHOP_WEBHOOK && !DRY_RUN && !STATUS) {
    console.log('Neither DISCORD_SHOP_WEBHOOK_URL nor DISCORD_RESTOCK_WEBHOOK_URL is set, so there is nowhere to announce anything. Doing nothing. See docs/DISCORD.md, "The restock watcher, if you want one".')
    process.exit(0)
  }
}

const supabase = SUPABASE_URL && SERVICE_KEY
  ? createClient(SUPABASE_URL, SERVICE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
      realtime: { transport: ws },
    })
  : null

const sleep = (ms) => new Promise(r => setTimeout(r, ms))
export const hoursSince = (iso, now = Date.now()) =>
  (iso ? (now - new Date(iso).getTime()) / 3_600_000 : Infinity)
const money = (cents) => (cents == null ? null : `$${(Number(cents) / 100).toFixed(2)}`)

// ─── The store ──────────────────────────────────────────────────────────────

/**
 * The published catalog, flattened to what the diff needs.
 *
 * Keyed on Shopify's numeric ids rather than handles: a handle is the URL segment and changes
 * when a product is renamed, which would read as the old one vanishing and a new one arriving.
 */
export function normaliseCatalog(payload, shopDomain = SHOP_DOMAIN) {
  const products = Array.isArray(payload?.products) ? payload.products : []
  if (products.length === 0) throw new Error('Catalog came back with no products at all, which is never right for this store')
  return products.map(p => ({
    product_id: Number(p.id),
    handle: p.handle,
    title: p.title,
    product_type: p.product_type ?? null,
    published_at: p.published_at ?? null,
    url: `https://${shopDomain}/products/${p.handle}`,
    // The first photo, for the Bluesky post's images and link cards. Discord unfurls the URL by
    // itself; Bluesky does not, so the poster has to be handed the picture.
    image: p.images?.[0]?.src
      ? { url: p.images[0].src, width: p.images[0].width ?? null, height: p.images[0].height ?? null }
      : null,
    variants: (p.variants ?? []).map(v => ({
      variant_id: Number(v.id),
      title: v.title ?? null,
      // NOTE: /products.json prices are decimal STRINGS ("39.99"), unlike the per-product
      // /products/<handle>.js endpoint, which gives integer cents. Do not "simplify" this to
      // match that one; a whole-pound price like "40" would land as 40 cents.
      price_cents: v.price == null || v.price === '' ? null : Math.round(Number(v.price) * 100),
      available: v.available === true,
    })),
  }))
}

export async function fetchCatalog(shopDomain = SHOP_DOMAIN, fetchImpl = fetch) {
  // limit=250 is Shopify's maximum and covers this store in one page; the loop is here so a
  // growing catalog does not silently truncate to its first page.
  const all = []
  for (let page = 1; page <= 10; page++) {
    const url = `https://${shopDomain}/products.json?limit=250&page=${page}`
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`Store returned ${res.status} for ${url}`)
    const payload = await res.json()
    const batch = Array.isArray(payload?.products) ? payload.products : []
    all.push(...batch)
    if (batch.length < 250) break
  }
  return normaliseCatalog({ products: all }, shopDomain)
}

// ─── The diff, which is the whole job ───────────────────────────────────────

/**
 * What changed between the stored snapshot and the live catalog.
 *
 * Pure, and tested, because every failure mode here is expensive and invisible: miss a
 * transition and the restock passes unnoticed; invent one and the channel gets noise it will
 * mute. `seeding` is passed rather than inferred so the caller decides, and so the tests can
 * exercise both.
 */
export function diffCatalog(live, snapshot, { seeding = false } = {}) {
  const knownProducts = new Map((snapshot.products ?? []).map(p => [Number(p.product_id), p]))
  const knownVariants = new Map((snapshot.variants ?? []).map(v => [Number(v.variant_id), v]))

  const newProducts = []
  const restocked = []

  for (const p of live) {
    const known = knownProducts.get(p.product_id)
    // Announced once, ever. A product that was delisted and came back is not new again:
    // announced_new_at is what remembers that, and it survives the delisting.
    const isNew = !known || known.announced_new_at == null

    const back = []
    for (const v of p.variants) {
      const prev = knownVariants.get(v.variant_id)
      // A variant we have never seen counts as a restock only if it is actually buyable.
      // A new sold-out size is not news.
      const wasAvailable = prev ? prev.available === true : false
      const isFirstSighting = !prev
      if (v.available && !wasAvailable) {
        // On a brand-new product, the variants are not a "restock": the product itself is the
        // news, and listing its sizes twice reads as two separate events.
        if (!(isNew && isFirstSighting)) back.push(v)
      }
    }

    // Covers both "never seen" and "seen but never announced", which is every row the
    // seeding run wrote.
    if (isNew) newProducts.push(p)
    if (back.length) restocked.push({ product: p, variants: back })
  }

  // Seeding records reality and says nothing about it.
  if (seeding) return { newProducts: [], restocked: [], delisted: [] }

  const liveIds = new Set(live.map(p => p.product_id))
  const delisted = [...knownProducts.values()]
    .filter(p => !liveIds.has(Number(p.product_id)) && p.delisted_at == null)

  return { newProducts, restocked, delisted }
}

// ─── The Bluesky queue ──────────────────────────────────────────────────────

/** How long one size of one item stays posted before its return is news again. */
const REPEAT_HOURS = 24

/**
 * What this run hands to the Bluesky poster: new products that can be bought, and every restock,
 * with the sizes that came back marked `back`.
 *
 * EVERY RESTOCK, ONE SIZE INCLUDED. Until Dec 24, 2026 only big ones were queued, because the posts
 * shared an account with the game recaps. On Dec 23 that kept seven of nine restocks off Bluesky,
 * six of them jerseys back in one or two of ten sizes, and two of those were gone a day later. The
 * shop has its own account now, and restocks come about once every two days.
 *
 * A new product with nothing in stock is still not queued: it is not news to anyone who cannot buy
 * it. Pure and tested beside diffCatalog; withoutRepeats drops what was posted already.
 */
export function blueskyQueue({ newProducts, restocked }) {
  const row = (kind, p, back = new Set()) => ({
    kind,
    product_id: p.product_id,
    handle: p.handle,
    title: p.title,
    url: p.url,
    image_url: p.image?.url ?? null,
    image_width: p.image?.width ?? null,
    image_height: p.image?.height ?? null,
    variants: p.variants.map(v => ({
      id: v.variant_id, title: v.title, ...(back.has(v.variant_id) ? { back: true } : {}),
    })),
  })
  const newIds = new Set(newProducts.map(p => p.product_id))
  return [
    ...newProducts.filter(p => p.variants.some(v => v.available)).map(p => row('new', p)),
    ...restocked
      .filter(r => !newIds.has(r.product.product_id))
      .map(r => row('restock', r.product, new Set(r.variants.map(v => v.variant_id)))),
  ]
}

/**
 * This run's rows, less what the queue already covers. `recent` is every row still waiting, plus
 * those posted in the last REPEAT_HOURS.
 *
 * - A size posted in that time is not posted again: one returned jersey selling and reappearing
 *   would otherwise be a post each time. Another size of the same item still is.
 * - A product whose "new" row is waiting is not also "back": its thread reads stock when it posts,
 *   so sizes added while a drop is still landing are in it.
 *
 * Pure and tested.
 */
export function withoutRepeats(rows, recent) {
  const newWaiting = new Set(recent.filter(r => r.kind === 'new' && r.thread_id == null).map(r => Number(r.product_id)))
  const sizes = new Set(recent.filter(r => r.kind === 'restock')
    .flatMap(r => (r.variants ?? []).filter(v => v.back).map(v => Number(v.id))))
  return rows.flatMap(r => {
    if (newWaiting.has(Number(r.product_id))) return []
    if (r.kind === 'new') return [r]
    const variants = r.variants.map(({ back, ...v }) => (back && !sizes.has(Number(v.id)) ? { ...v, back } : v))
    return variants.some(v => v.back) ? [{ ...r, variants }] : []
  })
}

/**
 * Hand this run's items to the Bluesky queue, and tell the workflow whether the poster has work.
 *
 * NEVER THROWS. The Discord feed and the snapshot are this job's whole purpose; a Bluesky table
 * that is missing or refusing writes must not fail the run that delivered them. It logs, and
 * returns a detail for the heartbeat so /admin shows it.
 */
async function queueForBluesky(rows) {
  if (!BLUESKY_ENABLED || !supabase) return null
  try {
    if (rows.length) {
      // A row closed as sold out was never posted, so it does not count against the next return.
      const since = new Date(Date.now() - REPEAT_HOURS * 3_600_000).toISOString()
      const { data: recent, error: readErr } = await supabase.from('wpbl_bluesky_shop_items')
        .select('kind,product_id,variants,thread_id').is('skipped_reason', null)
        .or(`thread_id.is.null,posted_at.gte.${since}`)
      if (readErr) throw new Error(readErr.message)
      const fresh = withoutRepeats(rows, recent ?? [])
      if (fresh.length) {
        const { error } = await supabase.from('wpbl_bluesky_shop_items').insert(fresh)
        if (error) throw new Error(error.message)
        console.log(`Queued ${fresh.length} item(s) for Bluesky.`)
      }
    }
    // The poster needs the whole frontend tree installed to run, so the workflow starts it only
    // when there is something for it: anything waiting, or a thread whose replies are owed.
    const [{ count: pending }, { count: open }] = await Promise.all([
      supabase.from('wpbl_bluesky_shop_items').select('id', { count: 'exact', head: true })
        .is('thread_id', null).is('skipped_reason', null),
      supabase.from('wpbl_bluesky_shop_threads').select('id', { count: 'exact', head: true })
        .is('finished_at', null),
    ])
    if ((pending ?? 0) + (open ?? 0) > 0 && process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, 'bluesky=pending\n')
    }
    return null
  } catch (err) {
    const message = `Bluesky queue: ${String(err?.message ?? err)}`
    console.error(`⚠️   ${message}`)
    return message
  }
}

// ─── Messages ───────────────────────────────────────────────────────────────

const bullet = (text) => `• ${text}`

function truncateList(lines) {
  if (lines.length <= MAX_LINES_PER_SECTION) return lines
  return [...lines.slice(0, MAX_LINES_PER_SECTION), `_…and ${lines.length - MAX_LINES_PER_SECTION} more_`]
}

/**
 * The name as the link, one line per item: "• [Boston Home Jersey](<url>) · $109.99".
 *
 * WHY A MASKED LINK. Until Dec 2026 each item was a bold name and then its URL on a second line,
 * and Discord's phone app wraps a 100-character store URL over three lines, so a ten-item drop was
 * a screen of blue. The angle brackets stop Discord unfurling a preview card per link, which on a
 * list would bury it. Brackets in a store title would close the link text early, so they are
 * escaped.
 */
export function itemLine(title, url, facts = []) {
  const name = String(title).replace(/([[\]])/g, '\\$1')
  return bullet([`[${name}](<${url}>)`, ...facts.filter(Boolean)].join(' · '))
}

/**
 * The sizes that came back, as runs in the store's order ("6 5/8–8"), or "all sizes" when every
 * one did. The product's own variant list gives the order and the gaps; without it, the ones that
 * came back are all there is to go on.
 */
export function restockedSizes(product, back) {
  const backIds = new Set(back.map(v => v.variant_id))
  const order = product.variants?.length ? product.variants : back
  const named = order.filter(v => isNamedSize(v.title))
  if (!named.length) return null
  if (product.variants?.length && named.every(v => backIds.has(v.variant_id))) return 'all sizes'
  return sizeRuns(named.map(v => ({ title: v.title, on: backIds.has(v.variant_id) })))
}

/**
 * The shop feed: one message per run covering everything that changed, or null when nothing
 * did. One message rather than one per item, because a big restock day would otherwise be
 * thirty notifications in a row.
 */
export function shopFeedMessage({ newProducts, restocked }) {
  if (!newProducts.length && !restocked.length) return null
  const parts = []

  if (newProducts.length) {
    const lines = newProducts.map(p => itemLine(p.title, p.url, [money(p.variants[0]?.price_cents)]))
    parts.push(`🆕 **New in the shop** (${newProducts.length})\n${truncateList(lines).join('\n')}`)
  }

  if (restocked.length) {
    const lines = restocked.map(({ product, variants }) =>
      itemLine(product.title, product.url, [money(variants[0]?.price_cents), restockedSizes(product, variants)]))
    parts.push(`🔄 **Back in stock** (${restocked.length})\n${truncateList(lines).join('\n')}`)
  }

  return parts.join('\n\n')
}

/**
 * The other loud one: merch that was not there before.
 *
 * WHY THIS IS NOT THE SHORTLIST'S JOB. `wpbl_restock_watch` names a product handle, and a
 * handle can only be written down for something that already exists, so a NEW product can never
 * be on it. That is not a gap in the list, it is the shape of the list, and it meant the eight
 * team jerseys that landed on Sep 7, 2026 reached the quiet feed and nobody's phone. A drop is
 * exactly the case where being told an hour late is being told too late.
 *
 * BATCHED, ALWAYS. Ten products arrived in one minute that day, and ten pings is how a channel
 * gets muted. One message, one mention, the list truncated the same way the feed's is.
 *
 * Short on purpose, like the restock alert beside it: it interrupts people, so it says what
 * landed, what it costs, where it is, and stops.
 */
export function newProductAlertMessage(products) {
  if (!products.length) return null
  const lines = []
  if (MENTION) lines.push(MENTION)
  lines.push(products.length === 1
    ? '🆕 **New in the shop**'
    : `🆕 **New in the shop** (${products.length})`)
  // Sizes are not listed. A new product usually arrives with all of them and the line would be
  // half punctuation; the restock alert names them because there it is the news.
  lines.push(...truncateList(products.map(p => itemLine(p.title, p.url, [money(p.variants[0]?.price_cents)]))))
  return lines.join('\n')
}

/** The loud one. Kept deliberately short: it interrupts people, so it says the thing and the
 *  link and stops. */
export function watchAlertMessage(watch, product, variants) {
  const lines = []
  if (MENTION) lines.push(MENTION)
  lines.push(`🧢 **Back in stock:** ${watch.label ?? product.title}`)
  const sizes = restockedSizes(product, variants)
  const facts = [money(variants[0]?.price_cents), sizes ? `sizes: ${sizes}` : null]
    .filter(Boolean).join(' · ')
  if (facts) lines.push(facts)
  if (watch.note) lines.push(`_${watch.note}_`)
  lines.push(product.url)
  return lines.join('\n')
}

function outageMessage(hours, error, { label = 'Shop watcher', missed = 'a restock' } = {}) {
  return [
    `⚠️  **${label} is blind.** No successful check for ${Math.floor(hours)}h.`,
    `Last error: \`${String(error).slice(0, 300)}\``,
    `It will keep trying and will say nothing more until it recovers. Worth a look, since ${missed} could pass unnoticed while this is broken.`,
  ].join('\n')
}

/**
 * Which mention categories Discord may act on, worked out from the mention WE prepended and
 * nothing else.
 *
 * Discord ignores an @everyone in a message body unless allowed_mentions says otherwise, so
 * this is the switch that decides whether an alert actually notifies anyone. Deriving it from
 * our own configured string rather than scanning the content keeps the store's text out of the
 * decision: a product renamed to "<@&123>" cannot reach a role we were not already pinging.
 */
export function mentionParse(mention) {
  const m = (mention ?? '').trim()
  if (!m) return []
  if (/@everyone|@here/.test(m)) return ['everyone']
  if (/<@&\d+>/.test(m)) return ['roles']
  if (/<@!?\d+>/.test(m)) return ['users']
  return []
}

// ─── The auction house ──────────────────────────────────────────────────────
//
// A different kind of source, so a separate path rather than a second flavor of the Shopify
// one. There are no variants and no `available`: every lot is one of one, so the only thing
// that can happen to a lot after it is listed is that somebody buys it, and the only event
// worth a message is a lot id nobody has seen before.

const toCents = (amount) =>
  amount == null || amount === '' ? null : Math.round(Number(amount) * 100)

/** How the lot is being sold right now, or null when nothing is live. */
const OFFER_LABEL = { buy_now: 'Buy now', auction: 'Bidding open', make_offer: 'Make offer' }

/**
 * The partner's lots, flattened to what the diff needs.
 *
 * Keyed on the API's uuid rather than the slug, for the same reason the shop is keyed on
 * Shopify's numeric id: the slug is the URL segment, rebuilt from the title, so a corrected
 * spelling would read as the old lot vanishing and a new one arriving.
 */
export function normaliseLots(payload, site = REALEST_SITE) {
  const results = Array.isArray(payload?.results) ? payload.results : []
  return results.map(r => {
    const sale = r.current_auction ?? null
    const live = sale?.status === 'open'
    // Whatever number is true of the lot right now: its buy-now price while it is for sale,
    // the standing bid on a live auction, otherwise what it went for. Every one of them is a
    // decimal STRING ("249.99"), the same trap as Shopify's /products.json, so a round "250"
    // becomes 250 cents the moment someone treats this as an integer.
    const amount = live
      ? (sale.buy_now_amount ?? sale.current_amount ?? sale.min_next_bid)
      : (r.last_sold_amount ?? sale?.buy_now_amount)
    return {
      lot_id: String(r.id),
      slug: r.slug,
      name: r.name ?? r.full_name ?? r.slug,
      offer_type: live ? (sale.type ?? null) : null,
      price_cents: toCents(amount),
      // The league's own posting time, not ours. Carried so a lot surfacing with a date_posted
      // from a month ago is legible as a broken snapshot rather than as news.
      date_posted: r.date_posted ?? r.created_at ?? null,
      url: `${site}/item/${r.slug}`,
    }
  })
}

/**
 * Every lot the partner has listed.
 *
 * A SHORT READ IS AN ERROR, not a smaller answer. The API caps `limit` at 100 and hands back
 * the real total in `pagination.total`, exactly like the league feed's /games list and the
 * PostgREST 1000-row cap: a truncated page is a perfectly valid page, so nothing fails, the
 * missing lots simply never get announced and the channel reads as a quiet month. Comparing
 * what we collected against the total is the only thing standing between that and silence.
 */
export async function fetchLots(fetchImpl = fetch, { partner = REALEST_PARTNER, site = REALEST_SITE } = {}) {
  const lots = []
  let total = null
  for (let offset = 0; offset < 5_000; offset += REALEST_PAGE_SIZE) {
    const url = `${REALEST_API}/search?offset=${offset}&limit=${REALEST_PAGE_SIZE}`
      + `&partner=${encodeURIComponent(partner)}&sort_by=date_desc&is_qa=false`
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`The Realest returned ${res.status} for ${url}`)
    const payload = await res.json()
    const batch = normaliseLots(payload, site)
    const reported = Number(payload?.pagination?.total)
    if (Number.isFinite(reported)) total = reported
    lots.push(...batch)
    // Stop on a short page, and stop the moment we hold as many as the total claims. Without
    // the second condition the only exit is the 5,000 offset cap, so an API that answered a
    // full page forever would get fifty requests a run out of a watcher whose whole posture is
    // asking as little as possible.
    if (batch.length < REALEST_PAGE_SIZE) break
    if (Number.isFinite(total) && lots.length >= total) break
  }
  if (!Number.isFinite(total)) {
    throw new Error('The Realest answered without a pagination.total, so there is nothing to check the row count against and a truncated read would look exactly like a complete one.')
  }
  if (total === 0 || lots.length === 0) {
    throw new Error(`The Realest reports ${total} lots for partner "${partner}", which is never right for this partner and is far likelier to be a renamed filter than an emptied shelf.`)
  }
  if (lots.length !== total) {
    throw new Error(`Read ${lots.length} of the ${total} lots The Realest says exist. A prefix would silently never announce the rest, so this errors rather than degrades.`)
  }
  return lots
}

/**
 * Which lots are new.
 *
 * Pure and tested, same as diffCatalog and for the same reason. Note there is no restock half:
 * a sold lot is gone for good, so the only false positive available here is announcing the
 * whole catalog twice, which is what announced_new_at exists to prevent.
 */
export function diffLots(live, known, { seeding = false } = {}) {
  const seen = new Map((known ?? []).map(l => [String(l.lot_id), l]))
  // Covers both "never seen" and "recorded but never announced", which is every row the seeding
  // run writes.
  const newLots = live.filter(l => {
    const prev = seen.get(String(l.lot_id))
    return !prev || prev.announced_new_at == null
  })
  return seeding ? { newLots: [] } : { newLots }
}

/** One quiet message per run, into the same shop channel. Null when nothing is new. */
export function auctionFeedMessage(newLots) {
  if (!newLots.length) return null
  const lines = newLots.map(l => itemLine(l.name, l.url, [OFFER_LABEL[l.offer_type], money(l.price_cents)]))
  return `🏟️ **New on The Realest** (${newLots.length})\n${truncateList(lines).join('\n')}`
}

// ─── Discord ────────────────────────────────────────────────────────────────

/**
 * One message as however many Discord will accept, split on line boundaries.
 *
 * Line boundaries because every message here is a list: breaking mid-bullet would put half a
 * product name at the end of one message and a bare URL at the top of the next. A single line
 * longer than the cap cannot be split that way and is truncated with an ellipsis, which no real
 * line reaches (the longest is a name plus a store URL, about 180 characters).
 */
export function splitForDiscord(content, limit = DISCORD_MAX) {
  const text = String(content ?? '')
  if (text.length <= limit) return [text]
  const out = []
  let buf = ''
  for (const raw of text.split('\n')) {
    const line = raw.length > limit ? `${raw.slice(0, limit - 1)}…` : raw
    if (buf && buf.length + 1 + line.length > limit) { out.push(buf); buf = line }
    else buf = buf ? `${buf}\n${line}` : line
  }
  if (buf) out.push(buf)
  return out
}

async function post(webhook, content, mention = '') {
  if (!webhook) { console.warn('⚠️   No webhook configured for this message; skipping.'); return }
  const parts = splitForDiscord(content)
  for (const [i, part] of parts.entries()) {
    // The mention rides the FIRST part only. An @everyone on each half of a split message is
    // two pings for one restock, which is exactly the noise the two-channel split exists to
    // avoid, and it is how a loud channel gets muted.
    await postOne(webhook, part, i === 0 ? mention : '')
  }
}

/**
 * The loud channel, which is allowed not to exist.
 *
 * TWO CHANNELS, TWO FATES. The quiet shop feed is the complete log and the reason this job
 * runs; the loud one is an interruption for a shortlist. Retiring the loud channel is a
 * legitimate thing to do, and until Sep 10, 2026 it silently switched the whole watcher off:
 * both loud posts happen BEFORE the quiet feed and before `saveSnapshot`, so a deleted
 * webhook threw with the feed unsent and the snapshot unmoved, and every run for the next
 * eight hours re-detected the same change and threw again.
 *
 * Unset is a CONFIGURATION, and silent: the loud half is simply off. A webhook that is set
 * and gone is a MISTAKE, and says so and fails the run, because a secret pointing at a
 * deleted channel is worth knowing about. Either way the quiet feed still goes out and the
 * snapshot still advances, so nothing is actually lost: `shopFeedMessage` carries the new
 * products as well as the restocks, which is what makes degrading here safe rather than a
 * quiet way to drop a drop.
 *
 * Returns whether the alert was delivered. Any other Discord failure still throws.
 */
async function postLoud(content, mention = '') {
  if (!RESTOCK_WEBHOOK) return false
  try {
    await post(RESTOCK_WEBHOOK, content, mention)
    return true
  } catch (err) {
    if (!err?.webhookGone) throw err
    loudWebhookGone = String(err.message)
    console.error(`⚠️   The loud channel's webhook is gone, so this alert went only to the quiet feed.
   ${loudWebhookGone}`)
    return false
  }
}

/** Set when a configured loud webhook turned out to be deleted. Reported once per pass. */
let loudWebhookGone = ''

async function postOne(webhook, content, mention = '') {
  if (DRY_RUN) {
    console.log('\n─── would post ───────────────────────────────────────────')
    console.log(content)
    console.log(`(allowed_mentions: ${JSON.stringify(mentionParse(mention))})`)
    console.log('──────────────────────────────────────────────────────────\n')
    return
  }
  const res = await fetch(webhook, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content, allowed_mentions: { parse: mentionParse(mention) } }),
  })
  if (res.status === 429) {
    const retryMs = Math.min(10_000, Number((await res.clone().json().catch(() => ({}))).retry_after ?? 1) * 1000)
    console.warn(`⚠️   Rate limited, waiting ${retryMs}ms`)
    await sleep(retryMs)
    // The single part, not the whole message: `post` already split it, and retrying through
    // there would re-send the parts that went out before the rate limit.
    return postOne(webhook, content, mention)
  }
  // A DELETED WEBHOOK IS NOT AN OUTAGE, AND TREATING IT AS ONE COST 144 FAILURE EMAILS A DAY.
  // Discord answers 404 `10015 Unknown Webhook` forever once someone deletes or regenerates
  // the webhook, so unlike a store 503 there is no run that fixes it: the fix is a human
  // replacing a secret. Worse, the throw lands before saveSnapshot, so the snapshot never
  // advances, the same change is re-detected on the next run and it throws again, every ten
  // minutes, indefinitely. Tagged so the entrypoint can report it once instead of hourly.
  // 401/403 are the same shape (a webhook that will never accept us again) for token rot.
  if (WEBHOOK_GONE_STATUSES.has(res.status)) {
    const err = new Error(`Discord webhook is gone (${res.status}): ${await res.text()}. `
      + 'Replace the DISCORD_SHOP_WEBHOOK_URL / DISCORD_RESTOCK_WEBHOOK_URL repo secret; no run can fix this on its own.')
    err.webhookGone = true
    throw err
  }
  if (!res.ok) throw new Error(`Discord post failed (${res.status}): ${await res.text()}`)
}

/** Statuses that mean this webhook will never work again, as opposed to not working now. */
const WEBHOOK_GONE_STATUSES = new Set([401, 403, 404])

/**
 * Has a dead webhook already been reported recently.
 *
 * DELIBERATELY NOT SILENCING IT, only rate-limiting the alarm. The job still records ok:false
 * on every run, so /admin's health strip stays red and `blindHours` keeps counting; what this
 * throttles is the process exit code, which is the thing that emails. Once every
 * ERROR_QUIET_HOURS is enough to keep a dead bot from being forgotten without burying the
 * inbox that would notice it.
 */
async function webhookGoneReportedRecently() {
  if (!supabase) return false
  const since = new Date(Date.now() - ERROR_QUIET_HOURS * 3_600_000).toISOString()
  // Not filtered on `ok`: a dead LOUD webhook records a successful run carrying this error,
  // and a dead SHOP webhook records a failed one. Both are the same unfixable condition and
  // both should count toward having already said so.
  const r = await supabase.from('wpbl_shop_watch_runs')
    .select('ran_at')
    .ilike('error', '%webhook is gone%')
    .gte('ran_at', since)
    .limit(1)
  if (r.error) return false
  return (r.data ?? []).length > 0
}

// ─── Persistence ────────────────────────────────────────────────────────────

// PostgREST silently caps a bare select at 1000 rows: no error, just a short array. That is
// the standing trap documented in context.md, and it is unusually nasty here, because a
// truncated snapshot does not fail, it reads as "we have never seen these variants" and
// announces hundreds of false restocks in one message. The store is 78 products / 271
// variants today, so this ceiling is far off, but it is checked rather than assumed.
const SNAPSHOT_LIMIT = 5000

async function loadSnapshot() {
  const [products, variants, watches] = await Promise.all([
    supabase.from('wpbl_shop_products').select('product_id,handle,title,announced_new_at,delisted_at').limit(SNAPSHOT_LIMIT),
    supabase.from('wpbl_shop_variants').select('variant_id,product_id,available').limit(SNAPSHOT_LIMIT),
    supabase.from('wpbl_restock_watch').select('*').eq('active', true),
  ])
  for (const [name, r] of [['products', products], ['variants', variants], ['watch', watches]]) {
    if (r.error) throw new Error(`Could not read the ${name} snapshot: ${r.error.message}`)
  }
  for (const [name, r] of [['products', products], ['variants', variants]]) {
    if ((r.data ?? []).length >= SNAPSHOT_LIMIT) {
      throw new Error(`The ${name} snapshot hit the ${SNAPSHOT_LIMIT}-row read cap, so it is a prefix rather than the whole thing. Diffing against a prefix would announce most of the catalog as new. Page this read before letting the job run again.`)
    }
  }
  return { products: products.data ?? [], variants: variants.data ?? [], watches: watches.data ?? [] }
}

async function saveSnapshot(live, { announcedNewIds }) {
  const now = new Date().toISOString()
  const productRows = live.map(p => ({
    product_id: p.product_id, handle: p.handle, title: p.title,
    product_type: p.product_type, published_at: p.published_at,
    last_seen_at: now, delisted_at: null,
    ...(announcedNewIds.has(p.product_id) ? { announced_new_at: now } : {}),
  }))
  const variantRows = live.flatMap(p => p.variants.map(v => ({
    variant_id: v.variant_id, product_id: p.product_id, title: v.title,
    price_cents: v.price_cents, available: v.available, last_seen_at: now,
  })))

  // Products first: the variants reference them.
  const p = await supabase.from('wpbl_shop_products').upsert(productRows, { onConflict: 'product_id' })
  if (p.error) throw new Error(`Could not save products: ${p.error.message}`)
  // Chunked so one oversized request cannot fail the whole write.
  for (let i = 0; i < variantRows.length; i += 200) {
    const v = await supabase.from('wpbl_shop_variants').upsert(variantRows.slice(i, i + 200), { onConflict: 'variant_id' })
    if (v.error) throw new Error(`Could not save variants: ${v.error.message}`)
  }
}

// ─── The auction snapshot ───────────────────────────────────────────────────

// 190 lots today. Same read cap and same reasoning as SNAPSHOT_LIMIT: a truncated snapshot here
// cannot invent a restock, but it would re-announce every lot it forgot, which is one message
// containing the entire catalog.
const LOTS_LIMIT = 5000

async function loadLots() {
  const r = await supabase.from('wpbl_auction_lots').select('lot_id,announced_new_at').limit(LOTS_LIMIT)
  if (r.error) throw new Error(`Could not read the auction snapshot: ${r.error.message}`)
  const rows = r.data ?? []
  if (rows.length >= LOTS_LIMIT) {
    throw new Error(`The auction snapshot hit the ${LOTS_LIMIT}-row read cap, so it is a prefix rather than the whole thing. Diffing against a prefix would announce most of the catalog as new. Page this read before letting the job run again.`)
  }
  return rows
}

async function saveLots(live, known) {
  const now = new Date().toISOString()
  const alreadyAnnounced = new Map((known ?? []).map(l => [String(l.lot_id), l.announced_new_at]))
  // Everything present is marked announced once it has been through a real run, seeding
  // included: that is what stops the seeded catalog reading as 190 new lots next time. A lot
  // that already carries a stamp keeps its original one, so the column goes on meaning "when we
  // announced this" rather than "when we last looked". The field is on EVERY row rather than
  // conditionally spread, because PostgREST rejects a bulk upsert whose objects do not all
  // share a key set.
  const rows = live.map(l => ({
    lot_id: l.lot_id, slug: l.slug, name: l.name, offer_type: l.offer_type,
    price_cents: l.price_cents, date_posted: l.date_posted,
    last_seen_at: now, announced_new_at: alreadyAnnounced.get(l.lot_id) ?? now,
  }))
  for (let i = 0; i < rows.length; i += 200) {
    const r = await supabase.from('wpbl_auction_lots').upsert(rows.slice(i, i + 200), { onConflict: 'lot_id' })
    if (r.error) throw new Error(`Could not save lots: ${r.error.message}`)
  }
}

// ─── Run health ─────────────────────────────────────────────────────────────

async function recordRun(fields) {
  const r = await supabase.from('wpbl_shop_watch_runs').insert(fields)
  if (r.error) console.error(`Could not record the run: ${r.error.message}`)
}

// Always filtered by source. The two watchers share this table, and a Shopify check succeeding
// every ten minutes would otherwise keep an auction watcher that died in July looking healthy
// forever, which is the exact failure the table exists to make visible.
async function lastRun(source, { okOnly = false, oldest = false } = {}) {
  let q = supabase.from('wpbl_shop_watch_runs').select('ran_at,ok').eq('source', source)
  if (okOnly) q = q.eq('ok', true)
  const { data } = await q.order('ran_at', { ascending: oldest }).limit(1)
  return data?.[0] ?? null
}

// No default source. The whole point of the column is that one watcher cannot answer for the
// other, and a default is how that quietly stops being true.
const lastGoodRun = (source) => lastRun(source, { okOnly: true })

/**
 * How long this source has been failing, for the outage notice.
 *
 * Measured from the last SUCCESS, falling back to the first run ever recorded for the source,
 * falling back to now. Both fallbacks matter: hoursSince(null) is Infinity, so without them a
 * source that has never once succeeded reports "no successful check for Infinityh" and shouts
 * about it on its very first failing attempt, which is precisely the deploy-day blip nobody
 * wants a channel woken for.
 */
async function blindHours(source) {
  const good = await lastGoodRun(source)
  if (good) return hoursSince(good.ran_at)
  const first = await lastRun(source, { oldest: true })
  return hoursSince(first?.ran_at ?? new Date().toISOString())
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  if (TEST_POST) {
    // Plain text, no markdown, no mention. It exists to prove a webhook URL reaches a channel,
    // and anything beyond that is decoration on a message nobody wants to read twice. Note it
    // therefore does NOT exercise the ping: a real shortlist alert prepends @everyone, this
    // does not, so a channel that blocks webhook mentions still looks fine here.
    await post(RESTOCK_WEBHOOK, 'merch bot restock test')
    if (SHOP_WEBHOOK && SHOP_WEBHOOK !== RESTOCK_WEBHOOK) {
      await post(SHOP_WEBHOOK, 'merch bot shop feed test')
    }
    console.log(DRY_RUN ? 'Dry run: nothing sent.' : '✅  Test message(s) sent.')
    return
  }

  const snapshot = await loadSnapshot()

  if (STATUS) {
    const inStock = snapshot.variants.filter(v => v.available).length
    console.log(`Shop:    ${snapshot.products.length} products, ${snapshot.variants.length} variants, ${inStock} in stock.`)
    console.log(`         last successful run: ${(await lastGoodRun('shop'))?.ran_at ?? 'never'}`)
    console.log(`Shortlist (loud alerts): ${snapshot.watches.map(w => w.label ?? w.product_handle).join(', ') || 'none'}`)
    const lots = await loadLots()
    console.log(`Auction: ${lots.length} lots recorded${AUCTION_ENABLED ? '' : ' (watch is OFF)'}.`)
    console.log(`         last successful run: ${(await lastGoodRun('auction'))?.ran_at ?? 'never'}`)
    return
  }

  // Two independent sources, deliberately sequential and deliberately not sharing a failure.
  // The shop pass returns early on a store outage, so folding the auction check into it would
  // mean a Shopify 503 silently stopping the other watcher too.
  // Each pass says whether it could read its source, and the heartbeat carries both: either one
  // blind is a watcher not doing its job, even though the run exits 0.
  const shop = await runShopWatch(snapshot)
  const auction = await runAuctionWatch()
  const blind = [shop, auction].filter(r => r?.detail)
  return blind.length
    ? { ok: blind.every(r => r.ok !== false), detail: blind.map(r => r.detail).join(' | ') }
    : undefined
}

/** The Shopify store: new merch, restocks, and the loud shortlist alerts. */
async function runShopWatch(snapshot) {
  const seeding = RESEED || snapshot.products.length === 0

  let live
  try {
    live = await fetchCatalog()
  } catch (err) {
    const message = String(err?.message ?? err)
    console.error(`⚠️   ${message}`)
    let blindFor = 0
    if (!DRY_RUN) {
      // A failed check is not a failed job: the store 503s, a deploy blips, and the next run
      // ten minutes later is the retry. But silence is the dangerous state for a watcher, so
      // once the outage is old enough we say so, once.
      blindFor = await blindHours('shop')
      if (blindFor >= ERROR_QUIET_HOURS) {
        await post(SHOP_WEBHOOK, outageMessage(blindFor, message), SHOP_MENTION).catch(e =>
          console.error(`   Could not post the outage notice either: ${e.message}`))
      }
      await recordRun({ source: 'shop', ok: false, error: message.slice(0, 500) })
    }
    // Exit 0: this is an expected, self-healing condition, and a red X every ten minutes
    // teaches everyone to ignore the job.
    // Red on /admin past the same six hours, never for a single blip.
    return { ok: blindFor < ERROR_QUIET_HOURS, detail: `Shop: ${message}` }
  }

  const { newProducts, restocked, delisted } = diffCatalog(live, snapshot, { seeding })

  console.log(`Catalog: ${live.length} products, ${live.reduce((n, p) => n + p.variants.length, 0)} variants.`)
  if (seeding) {
    console.log(RESEED
      ? 'Reseeding: recording the catalog, announcing nothing.'
      : `First run: recording ${live.length} products and announcing nothing. Real changes are announced from the next run.`)
  } else {
    console.log(`New: ${newProducts.length}  Restocked: ${restocked.length}  Delisted: ${delisted.length}`)
    // By name, so "why did this not reach Bluesky" is answered here and not only in Discord.
    for (const p of newProducts) console.log(`  new: ${p.title}`)
    for (const { product, variants } of restocked) {
      console.log(`  restocked: ${product.title} (${variants.length} of ${product.variants.length} sizes)`)
    }
  }

  // ─── The loud alerts, checked even while seeding ───────────────────────────
  //
  // A watched item being available is the thing this whole job exists to catch, so it is not
  // suppressed by the first run. During seeding there is no "was", so "is available now"
  // is the trigger; afterwards it is the restock transition, same as everything else.
  const byHandle = new Map(live.map(p => [p.handle, p]))
  const announcedWatchIds = []
  for (const watch of snapshot.watches) {
    const product = byHandle.get(watch.product_handle)
    if (!product) {
      console.warn(`⚠️   Shortlisted product "${watch.product_handle}" is not in the catalog. Update wpbl_restock_watch.`)
      continue
    }
    const wanted = watch.variant_id != null
      ? product.variants.filter(v => String(v.variant_id) === String(watch.variant_id))
      : product.variants
    if (watch.variant_id != null && wanted.length === 0) {
      console.warn(`⚠️   Shortlisted variant ${watch.variant_id} is no longer listed on ${watch.product_handle}. Update wpbl_restock_watch.`)
      continue
    }
    const hit = seeding
      ? wanted.filter(v => v.available)
      : (restocked.find(r => r.product.product_id === product.product_id)?.variants ?? [])
          .filter(v => watch.variant_id == null || String(v.variant_id) === String(watch.variant_id))
    if (!hit.length) continue

    // Marked announced even when the loud channel is gone: the shortlist is a "tell me once"
    // list, and leaving it unmarked would re-fire on every run for as long as the item is in
    // stock. The quiet feed below carries the same restock.
    const sent = await postLoud(watchAlertMessage(watch, product, hit), MENTION)
    announcedWatchIds.push(watch.id)
    if (sent) console.log(`🔔 Loud alert sent for ${watch.label ?? watch.product_handle}`)
  }

  // ─── New merch, loudly ────────────────────────────────────────────────────
  //
  // NOT SUPPRESSED BY SEEDING, SUPPRESSED BY IT ENTIRELY: on a first run every product in the
  // store is new, and 83 of them is not a drop, it is a snapshot. `seeding` is exactly that
  // distinction, and the shortlist above is the one thing allowed through it.
  if (!seeding && newProducts.length) {
    const alert = newProductAlertMessage(newProducts)
    if (alert && await postLoud(alert, MENTION)) {
      console.log(`🔔 Loud alert sent for ${newProducts.length} new product(s)`)
    }
  }

  // ─── The quiet shop feed ──────────────────────────────────────────────────
  //
  // Still carries the new products as well. It is the complete log of what changed, read by
  // people who want the whole story rather than an interruption, and a reader in both channels
  // seeing a drop twice is the point of having two.
  const feed = shopFeedMessage({ newProducts, restocked })
  if (feed) {
    await post(SHOP_WEBHOOK, feed, SHOP_MENTION)
    if (!DRY_RUN) console.log('Posted the shop feed.')
  }

  const bluesky = BLUESKY_ENABLED ? blueskyQueue({ newProducts, restocked }) : []

  // A dry run writes NOTHING. Recording what it saw would move the snapshot past the change,
  // and the real run ten minutes later would see nothing new and stay silent. The alert would
  // be lost to having looked at it.
  if (DRY_RUN) {
    if (bluesky.length) console.log(`Would queue for Bluesky: ${bluesky.map(r => `${r.kind} ${r.title}`).join('; ')}`)
    console.log('\nDry run: nothing written, nothing sent.')
    return
  }

  await saveSnapshot(live, {
    // Everything present is marked announced once it has been through a real run, seeding
    // included: that is what stops the seeded catalog reading as 78 new products next time.
    announcedNewIds: new Set(live.map(p => p.product_id)),
  })
  if (delisted.length) {
    await supabase.from('wpbl_shop_products')
      .update({ delisted_at: new Date().toISOString() })
      .in('product_id', delisted.map(p => p.product_id))
  }
  if (announcedWatchIds.length) {
    await supabase.from('wpbl_restock_watch')
      .update({ last_announced_at: new Date().toISOString() })
      .in('id', announcedWatchIds)
  }
  // After the snapshot, so a Bluesky problem can never hold back the change that Discord already
  // has. Called on every run, not only on a change: it also tells the workflow a thread is waiting
  // out its quiet window.
  const blueskyProblem = await queueForBluesky(bluesky)
  // A DEAD LOUD CHANNEL IS A CONFIGURATION WARNING, NOT A FAILED RUN, and the row says ok.
  // The shop watch did its whole job: it read the store, delivered the complete feed and
  // advanced the snapshot. Marking it failed would be wrong twice over, because `blindHours`
  // measures from the last GOOD run, so a stale secret would leave the watcher believing it
  // had been blind for however long the secret sat there, and the next real store blip would
  // open with "blind for 20 hours". The error text is still recorded on the row, so what
  // happened is inspectable; it just does not pretend the store went away.
  //
  // Asked BEFORE the row is written, or the query finds the row it is about to insert and
  // concludes it has already told you.
  const tellThem = loudWebhookGone && !await webhookGoneReportedRecently().catch(() => false)
  await recordRun({
    source: 'shop', ok: true, error: loudWebhookGone.slice(0, 500) || null,
    products_seen: live.length,
    new_products: newProducts.length, restocks: restocked.length,
  })
  if (loudWebhookGone) {
    console.error('⚠️   Delete DISCORD_RESTOCK_WEBHOOK_URL to turn the loud channel off on purpose, or point it at a live webhook.')
    // Only the exit code is rationed, because that is the thing that emails, and a stale
    // secret is unfixable by any number of retries.
    if (tellThem) process.exitCode = 1
  }
  // Red on /admin, green in Actions: the shop half did its whole job, and the exit code is what
  // emails, so a Bluesky table problem is reported where it is looked at rather than every run.
  if (blueskyProblem) return { ok: false, detail: blueskyProblem }
}

/**
 * The Realest: new lots, quietly, into the same shop channel.
 *
 * No shortlist and no loud half. A lot is one of one, so "tell me when this one comes back" is
 * not a thing that can be true here, and the giveaway-cap problem the shortlist exists for
 * cannot arise.
 */
async function runAuctionWatch() {
  if (!AUCTION_ENABLED) {
    console.log('Auction watch: off (WPBL_AUCTION_WATCH=off).')
    return
  }

  // The rate gate, measured from the last ATTEMPT rather than the last success, so a source
  // that is failing gets retried hourly rather than every ten minutes. --auction-now and
  // --dry-run bypass it: both are a person asking on purpose, and neither is the cron.
  if (!AUCTION_NOW && !DRY_RUN) {
    const last = await lastRun('auction')
    const mins = hoursSince(last?.ran_at) * 60
    if (mins < AUCTION_MIN_INTERVAL_MIN) {
      console.log(`Auction watch: checked ${Math.round(mins)}m ago, next in ${Math.ceil(AUCTION_MIN_INTERVAL_MIN - mins)}m.`)
      return
    }
  }

  const known = await loadLots()
  const seeding = RESEED || known.length === 0

  let live
  try {
    live = await fetchLots()
  } catch (err) {
    const message = String(err?.message ?? err)
    console.error(`⚠️   ${message}`)
    let blindFor = 0
    if (!DRY_RUN) {
      blindFor = await blindHours('auction')
      if (blindFor >= ERROR_QUIET_HOURS) {
        await post(SHOP_WEBHOOK, outageMessage(blindFor, message, {
          label: 'Auction watcher', missed: 'a new lot',
        }), SHOP_MENTION).catch(e => console.error(`   Could not post the outage notice either: ${e.message}`))
      }
      await recordRun({ source: 'auction', ok: false, error: message.slice(0, 500) })
    }
    // Exit 0 for the same reason the shop pass does: this is expected and self-healing, and a
    // red X teaches everyone to ignore the job.
    return { ok: blindFor < ERROR_QUIET_HOURS, detail: `Auction: ${message}` }
  }

  const { newLots } = diffLots(live, known, { seeding })
  console.log(`Auction house: ${live.length} lots.` + (seeding
    ? ` ${RESEED ? 'Reseeding' : 'First run'}: recording them and announcing nothing.`
    : ` New: ${newLots.length}`))

  const feed = auctionFeedMessage(newLots)
  if (feed) {
    await post(SHOP_WEBHOOK, feed, SHOP_MENTION)
    if (!DRY_RUN) console.log('Posted the new-lot feed.')
  }

  // Same rule as the shop pass: a dry run writes NOTHING, because recording what it saw would
  // move the snapshot past the change and the real run would then have nothing to announce.
  if (DRY_RUN) { console.log('Dry run: nothing written for the auction house.'); return }

  await saveLots(live, known)
  await recordRun({ source: 'auction', ok: true, products_seen: live.length, new_products: newLots.length })
}

if (IS_ENTRYPOINT) {
  runWithHeartbeat(supabase, 'wpbl-shop-watch', main, { skip: DRY_RUN || STATUS || TEST_POST }).catch(async err => {
    console.error(err)
    // Checked BEFORE this run is recorded, or it would always find its own row.
    const gone = err?.webhookGone === true
    const alreadyReported = gone ? await webhookGoneReportedRecently().catch(() => false) : false
    if (!DRY_RUN && supabase) {
      // ok:false matters: lastGoodRun() is what the outage warning measures from, so recording
      // a crash as a good run would leave the watcher permanently unable to notice it is dead.
      //
      // Recorded against BOTH sources, because a crash out here (a snapshot read hitting its
      // row cap, a write failing) cannot say which pass it killed, and attributing it to one
      // would leave the other reporting a clean run it never actually completed.
      const error = String(err?.message ?? err).slice(0, 500)
      for (const source of ['shop', 'auction']) {
        await recordRun({ source, ok: false, error }).catch(() => {})
      }
    }
    if (gone && alreadyReported) {
      // Red once per ERROR_QUIET_HOURS, not every ten minutes. The run is still recorded as a
      // failure either way, so nothing here hides a dead bot; it stops the notification for one
      // unfixable condition from arriving 144 times a day and training everyone to filter it.
      console.error(`⚠️   Already reported inside the last ${ERROR_QUIET_HOURS}h. Exiting 0 to spare the inbox; the run is still recorded as failed.`)
      process.exit(0)
    }
    process.exit(1)
  })
}
