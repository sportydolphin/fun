#!/usr/bin/env node
/**
 * post-wpbl-bluesky-shop.ts: posts WPBL shop drops and restocks to Bluesky, one thread
 * per drop: a root post naming the items with up to four photos and the shop's link, then one
 * reply per item with its own link card.
 *
 * THE WATCHER DECIDES WHAT; THIS DECIDES WHEN. scripts/watch-wpbl-restock.mjs queues each new
 * product and each restock in wpbl_bluesky_shop_items. New products wait until nothing has joined
 * them for QUIET_MIN: drops land over several runs (the Nov 23, 2026 jerseys came in two batches
 * four hours apart, the Sep 14 caps in three runs half an hour apart), and Bluesky has no edit, so
 * posting per run would make one drop several posts. Restocks go out at once.
 *
 * A batch too big for one root to name in full goes out as several numbered threads
 * (splitShopItems), so no item is left out of a first post.
 *
 * IT RE-CHECKS STOCK BEFORE IT POSTS. An item can sell out again inside the quiet window, and a
 * permanent "back in the shop" over a sold-out cap is worse than no post. Availability comes from
 * wpbl_shop_variants, which the watcher rewrites every run; an item with nothing left is closed
 * unposted, so is a restock whose returned sizes are gone again, and so is one queued more than STALE_HOURS ago (a poster that was down for a day).
 *
 * A CRASH MID-THREAD RESUMES, IT DOES NOT REPOST. The root's uri is stored the moment it is
 * published and each reply's as it goes, so the next run finishes the replies a thread still owes
 * rather than starting the drop over.
 *
 * REPLIES ARE TO OUR OWN THREAD ONLY. The recap and game-start posters' rule stands: nothing here
 * replies to, quotes or mentions anybody else.
 *
 * Usage:
 *   npm run bluesky-shop -- --dry-run   # print the thread(s) that are due, publish nothing
 *   npm run bluesky-shop                # publish whatever is due
 *   npm run bluesky-shop -- --now       # ignore the quiet window
 *
 * Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BLUESKY_IDENTIFIER, BLUESKY_APP_PASSWORD.
 * Both tables are RLS'd with no policies, so any other key reads the queue as empty.
 */
import { createClient } from '@supabase/supabase-js'
import { runWithHeartbeat } from '../shared/heartbeat.js'
import { blueskySession, createPost, uploadBlob } from './lib/bluesky.mjs'
// @ts-expect-error: no types installed for `ws`; it is only handed to supabase-js below.
import ws from 'ws'
import {
  buildShopThread, splitShopItems,
  type ShopImage, type ShopItem, type ShopKind, type ShopPart, type ShopVariant,
} from '../src/wpbl/derive/blueskyShop'

// ─── Config ─────────────────────────────────────────────────────────────────

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? ''
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
const BSKY_ID = (process.env.BLUESKY_IDENTIFIER ?? '').trim()
const BSKY_PASSWORD = (process.env.BLUESKY_APP_PASSWORD ?? '').trim()

const args = new Set(process.argv.slice(2))
const DRY_RUN = args.has('--dry-run')
const NOW = args.has('--now')

// For a drop, two of the watcher's ten-minute runs with nothing new. The jerseys of Sep 7, 2026 went
// up over eight minutes; the caps of Sep 14 over forty, which this splits into two posts, and that is
// the trade: a longer window holds every drop back by as long.
// A restock does not wait: no two batches in the 45 days to Dec 24, 2026 were within 20 minutes of
// each other, and a single size back can be gone within the day.
const QUIET_MIN: Record<ShopKind, number> = { new: 20, restock: 0 }
// Older than this is not news. A queue that sat through a day of Bluesky refusing the session
// would otherwise come out as a "new in the shop" for things that have been there since.
const STALE_HOURS = 12
// Bluesky refuses a blob over 1,000,000 bytes. Shopify's CDN resizes on `width`, so ask for one
// that fits and step down if it does not.
const MAX_IMAGE_BYTES = 950_000
const IMAGE_WIDTHS = [1200, 800, 500]
const FETCH_TIMEOUT_MS = 20_000

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('❌  Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. The queue is server-only (RLS with no policies), so no other key can read it.')
  process.exit(1)
}
if (!DRY_RUN && (!BSKY_ID || !BSKY_PASSWORD)) {
  console.error('❌  Set BLUESKY_IDENTIFIER and BLUESKY_APP_PASSWORD to publish, or pass --dry-run.')
  process.exit(1)
}

const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
  realtime: { transport: ws },
})

type Session = { jwt: string; did: string }
type Ref = { uri: string; cid: string }

interface QueueRow {
  id: number
  kind: ShopKind
  product_id: number
  title: string
  url: string
  image_url: string | null
  image_width: number | null
  image_height: number | null
  variants: { id: number; title: string | null; back?: boolean }[]
  detected_at: string
  thread_id: number | null
  reply_uri: string | null
}

interface ThreadRow {
  id: number
  kind: ShopKind
  root_uri: string
  root_cid: string
  last_uri: string
  last_cid: string
}

const ITEM_COLUMNS = 'id,kind,product_id,title,url,image_url,image_width,image_height,variants,detected_at,thread_id,reply_uri'

// ─── Data ───────────────────────────────────────────────────────────────────

const must = <T>(r: { data: T | null; error: { message: string } | null }, what: string): T => {
  if (r.error) throw new Error(`${what}: ${r.error.message} (has the migration run?)`)
  return r.data as T
}

/** The queued rows as the builder's items, with stock and prices read fresh from the snapshot. */
async function withStock(rows: QueueRow[]): Promise<ShopItem[]> {
  const ids = [...new Set(rows.map(r => r.product_id))]
  const live = must(await supabase.from('wpbl_shop_variants')
    .select('variant_id,available,price_cents').in('product_id', ids), 'Reading wpbl_shop_variants') as
    { variant_id: number; available: boolean; price_cents: number | null }[]
  const byId = new Map(live.map(v => [Number(v.variant_id), v]))
  return rows.map(r => ({
    id: r.id,
    title: r.title,
    url: r.url,
    image: r.image_url ? { url: r.image_url, width: r.image_width, height: r.image_height } : null,
    variants: (r.variants ?? []).map((v): ShopVariant => {
      const now = byId.get(Number(v.id))
      return {
        id: Number(v.id), title: v.title, available: now?.available === true,
        priceCents: now?.price_cents ?? null, back: v.back === true,
      }
    }),
  }))
}

// ─── Bluesky ────────────────────────────────────────────────────────────────

let session: Session | null = null
const login = async (): Promise<Session> =>
  (session ??= await blueskySession({ identifier: BSKY_ID, password: BSKY_PASSWORD }))

/** A Shopify CDN photo resized to fit Bluesky's limit, uploaded. Null when it cannot be had: a
 *  post without one photo is still the post, so a bad image never stops the thread. */
const blobs = new Map<string, unknown>()
async function imageBlob(image: ShopImage | null): Promise<unknown> {
  if (!image) return null
  if (blobs.has(image.url)) return blobs.get(image.url)
  let blob: unknown = null
  for (const width of IMAGE_WIDTHS) {
    try {
      const u = new URL(image.url.startsWith('//') ? `https:${image.url}` : image.url)
      u.searchParams.set('width', String(width))
      // JPEG or PNG, not the WebP the CDN prefers to send: every Bluesky client shows those.
      const res = await fetch(u, { headers: { Accept: 'image/jpeg,image/png' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
      if (!res.ok) { console.warn(`⚠️   Photo ${res.status}: ${u}`); break }
      const bytes = Buffer.from(await res.arrayBuffer())
      if (bytes.length > MAX_IMAGE_BYTES) continue
      blob = await uploadBlob(await login(), bytes, res.headers.get('content-type') ?? 'image/jpeg')
      break
    } catch (err) {
      console.warn(`⚠️   Photo skipped (${image.url}): ${(err as Error).message}`)
      break
    }
  }
  blobs.set(image.url, blob)
  return blob
}

const aspect = (i: ShopImage) =>
  i.width && i.height ? { aspectRatio: { width: i.width, height: i.height } } : {}

const base = (text: string, facets: unknown[]) =>
  ({ text, facets, langs: ['en'], createdAt: new Date().toISOString() })

// ─── Posting ────────────────────────────────────────────────────────────────

/** The replies a thread still owes, chained from its last post. */
async function postReplies(thread: ThreadRow, items: ShopItem[], posted: Set<number>) {
  const { replies } = buildShopThread(thread.kind, items)
  let parent: Ref = { uri: thread.last_uri, cid: thread.last_cid }
  const root: Ref = { uri: thread.root_uri, cid: thread.root_cid }
  for (const reply of replies) {
    if (posted.has(reply.itemId)) continue
    const thumb = await imageBlob(reply.card.image)
    const record: Record<string, unknown> = {
      ...base(reply.text, reply.facets),
      reply: { root, parent },
      embed: {
        $type: 'app.bsky.embed.external',
        external: {
          uri: reply.card.uri,
          title: reply.card.title,
          description: reply.card.description,
          ...(thumb ? { thumb } : {}),
        },
      },
    }
    const ref = await createPost(await login(), record)
    parent = ref
    // Recorded one reply at a time, so a crash costs at most the reply in flight.
    must(await supabase.from('wpbl_bluesky_shop_threads')
      .update({ last_uri: ref.uri, last_cid: ref.cid }).eq('id', thread.id), 'Saving the thread')
    must(await supabase.from('wpbl_bluesky_shop_items')
      .update({ reply_uri: ref.uri }).eq('id', reply.itemId), 'Saving a reply')
  }
  must(await supabase.from('wpbl_bluesky_shop_threads')
    .update({ finished_at: new Date().toISOString() }).eq('id', thread.id), 'Closing the thread')
}

async function postThread(kind: ShopKind, items: ShopItem[], part: ShopPart) {
  const thread = buildShopThread(kind, items, part)
  const images = []
  for (const img of thread.root.images) {
    const blob = await imageBlob(img.image)
    if (blob) images.push({ image: blob, alt: img.alt, ...aspect(img.image) })
  }
  const record: Record<string, unknown> = base(thread.root.text, thread.root.facets)
  if (images.length) record.embed = { $type: 'app.bsky.embed.images', images }
  const root = await createPost(await login(), record)
  console.log(`📣  Posted ${kind} thread: ${root.uri}`)

  // Stored straight away: from here on the drop exists in public, and a crash must resume it.
  const row = must(await supabase.from('wpbl_bluesky_shop_threads').insert({
    kind, root_uri: root.uri, root_cid: root.cid, last_uri: root.uri, last_cid: root.cid,
  }).select('id,kind,root_uri,root_cid,last_uri,last_cid').single(), 'Saving the thread') as ThreadRow
  must(await supabase.from('wpbl_bluesky_shop_items')
    .update({ thread_id: row.id, posted_at: new Date().toISOString() })
    .in('id', items.map(i => i.id)), 'Saving the thread\'s items')

  await postReplies(row, items, new Set())
}

function printThread(kind: ShopKind, items: ShopItem[], part: ShopPart) {
  const t = buildShopThread(kind, items, part)
  console.log(`\n─── ${kind} thread ───────────────────────────────────────`)
  console.log(t.root.text)
  console.log(`[photos: ${t.root.images.map(i => i.alt).join(' | ') || 'none'}]`)
  for (const r of t.replies) {
    console.log(`  ↳ ${r.text.replace(/\n/g, '\n    ')}\n    [card: ${r.card.uri}]`)
  }
}

async function close(ids: number[], reason: string) {
  if (!ids.length || DRY_RUN) return
  must(await supabase.from('wpbl_bluesky_shop_items')
    .update({ skipped_reason: reason }).in('id', ids), 'Closing items')
}

async function main() {
  // Threads whose replies were cut short by a crash come first: they are already public.
  const open = must(await supabase.from('wpbl_bluesky_shop_threads')
    .select('id,kind,root_uri,root_cid,last_uri,last_cid').is('finished_at', null).order('id'),
  'Reading wpbl_bluesky_shop_threads') as ThreadRow[]
  for (const thread of open) {
    const rows = must(await supabase.from('wpbl_bluesky_shop_items')
      .select(ITEM_COLUMNS).eq('thread_id', thread.id).order('id'), 'Reading a thread\'s items') as QueueRow[]
    console.log(`Resuming thread ${thread.id} (${rows.filter(r => !r.reply_uri).length} replies owed).`)
    if (!DRY_RUN) {
      await postReplies(thread, await withStock(rows), new Set(rows.filter(r => r.reply_uri).map(r => r.id)))
    }
  }

  const pending = must(await supabase.from('wpbl_bluesky_shop_items')
    .select(ITEM_COLUMNS).is('thread_id', null).is('skipped_reason', null).order('id'),
  'Reading wpbl_bluesky_shop_items') as QueueRow[]
  if (!pending.length) { console.log('Nothing queued.'); return }

  const now = Date.now()
  for (const kind of ['new', 'restock'] as const) {
    const rows = pending.filter(r => r.kind === kind)
    if (!rows.length) continue

    const newest = Math.max(...rows.map(r => Date.parse(r.detected_at)))
    const quietFor = (now - newest) / 60_000
    if (!NOW && quietFor < QUIET_MIN[kind]) {
      console.log(`${kind}: ${rows.length} queued, waiting ${Math.ceil(QUIET_MIN[kind] - quietFor)}m more for the drop to finish.`)
      continue
    }

    const stale = rows.filter(r => now - Date.parse(r.detected_at) > STALE_HOURS * 3_600_000)
    await close(stale.map(r => r.id), 'stale')
    const fresh = rows.filter(r => !stale.includes(r))
    const items = await withStock(fresh)
    // A restock is news only while a size that came back is still there. Rows queued before the
    // watcher marked those sizes (Dec 24, 2026) fall back to any size.
    const soldOut = items.filter(i => {
      const back = i.variants.filter(v => v.back)
      return !(back.length ? back : i.variants).some(v => v.available)
    })
    await close(soldOut.map(i => i.id), 'sold out')
    const due = items.filter(i => !soldOut.includes(i))
    if (stale.length || soldOut.length) {
      console.log(`${kind}: closed ${stale.length} stale and ${soldOut.length} sold out again.`)
    }
    if (!due.length) continue

    const batches = splitShopItems(kind, due)
    for (const [i, batch] of batches.entries()) {
      const part = { n: i + 1, of: batches.length }
      if (DRY_RUN) printThread(kind, batch, part)
      else await postThread(kind, batch, part)
    }
  }
}

runWithHeartbeat(supabase, 'wpbl-bluesky-shop', main, { skip: DRY_RUN }).catch(err => {
  console.error(err)
  process.exit(1)
})
