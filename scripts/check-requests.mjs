#!/usr/bin/env node
/**
 * check-requests.mjs: how many requests each kind of page makes, against what Google puts up with.
 *
 *   npm run requests                                              the live site
 *   npm run requests -- --base https://<x>.fun-ege.pages.dev      a branch's preview
 *
 * WHY. Google's live test and Request Indexing answer "Something went wrong" for a page that makes
 * about 250 requests: 246 was read, 253 was not (Dec 26, 2026, docs/LOADING.md, "Requests per
 * page"). Nothing on the site looks wrong when a page goes over, and for three months nobody knew
 * why 8 of 400 pages were indexed. So this runs daily on the live site (requests-check.yml).
 *
 * It opens a very tall phone screen, as Google's renderer does, so a card that loads when scrolled
 * to loads here too. Uses your installed Chrome; SWEEP_CHROME=<path> overrides.
 */
import { chromium } from 'playwright-core'

const at = process.argv.indexOf('--base')
const BASE = (at < 0 ? 'https://sportydolphin.fun' : process.argv[at + 1]).replace(/\/+$/, '')

/** Well under the 246 that passed. The heaviest page, a game, made 167 when this was set. */
const BUDGET = 200

/** One of each kind of page a search can land on, the heaviest of its kind. */
const PAGES = [
  '/wpbl', '/wpbl/standings', '/wpbl/schedule', '/wpbl/stats', '/wpbl/teams', '/wpbl/watch', '/wpbl/awards',
  '/wpbl/teams/hunters', '/wpbl/players/kelsie-whitmore', '/wpbl/games/2026-08-01-queens-at-heights',
  '/wpbl/series/firebells-vs-heights', '/wpbl/season/2026', '/wpbl/draft/2026',
  '/mlb', '/mlb/standings', '/mlb/teams/angels',
]
const AT_ONCE = 4
const SETTLE_MS = 9000

async function count(browser, path) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 9000 }, isMobile: true, serviceWorkers: 'block' })
  try {
    const page = await ctx.newPage()
    const kinds = { script: 0, data: 0, image: 0, other: 0 }
    page.on('request', r => {
      const t = r.resourceType()
      kinds[t === 'fetch' || t === 'xhr' ? 'data' : t in kinds ? t : 'other']++
    })
    const res = await page.goto(BASE + path, { waitUntil: 'load', timeout: 30_000 })
    await page.waitForTimeout(SETTLE_MS)
    return { path, status: res?.status() ?? 0, kinds }
  } catch (e) {
    return { path, status: 0, kinds: {}, error: e.message.split('\n')[0] }
  } finally { await ctx.close() }
}

const browser = await chromium.launch(process.env.SWEEP_CHROME ? { executablePath: process.env.SWEEP_CHROME } : { channel: 'chrome' })
const queue = [...PAGES]
const results = new Map()
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  for (let p = queue.shift(); p; p = queue.shift()) {
    let r = await count(browser, p)
    if (r.status !== 200) r = await count(browser, p)
    results.set(p, r)
  }
}))
await browser.close()

let bad = 0
console.log('total  script  data  image  other')
for (const p of PAGES) {
  const { status, kinds, error } = results.get(p)
  const total = Object.values(kinds).reduce((a, n) => a + n, 0)
  // A page that did not load would pass a budget it was never held to.
  const why = error ?? (status !== 200 ? `answered ${status}` : !kinds.data ? 'made no data calls: nothing loaded' : total > BUDGET ? 'OVER' : '')
  if (why) bad++
  console.log(`${String(total).padStart(5)}  ${['script', 'data', 'image', 'other'].map(k => String(kinds[k] ?? 0).padStart(k.length)).join('  ')}  ${p}${why ? `   ${why}` : ''}`)
}
console.log(bad ? `\n${bad} page(s) failed. Budget: ${BUDGET} requests a page.` : `\nClean: every page within ${BUDGET} requests.`)
process.exit(bad ? 1 : 0)
