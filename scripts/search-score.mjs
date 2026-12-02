#!/usr/bin/env node
/**
 * search-score.mjs: how good is the search box, as one set of numbers that can only go up.
 *
 * The unit corpus (searchCorpus.test.ts) pins the parsers, on a stand-in roster and without the
 * groups that need data (players, teams, games, pages), so it cannot say what a reader actually sees
 * lead. The speed sweep times the box but never reads what it says. This types every question in
 * `search-score/gold.mjs` into the real box on a real build with the real data, one key at a time,
 * and after each key waits for the list to be final (the listbox's `aria-busy`, CommandPalette.tsx)
 * before reading it. It reports:
 *
 *   answered   the box offered an answer, not "No match" or only its closest reading
 *   top 1      the row that must lead, leads (what Enter opens)
 *   top 3      it is in the first three
 *   letters    of the questions whose row leads, the share of the letters typed before it first led
 *              and stayed leading: smoothness, as a number
 *   dead keys  prefixes of three letters or more that showed "No match": a reader stopping there
 *              sees a blank box
 *   carried    prefixes that kept the answer to the words before them (`data-state="carried"`):
 *              better than blank, still no answer to what is typed
 *   settle     time from the last key to the final list, median and 90th percentile
 *
 * `--check` compares with `search-score/baseline.json` and exits 1 when a summary figure falls or a
 * question that led in the baseline no longer does. `--record` writes the baseline. Recorded on a
 * build of the branch, never loosened to pass: a fall is a regression or a better row, and the
 * second is recorded on purpose with the pull request that makes it.
 *
 *   npm run build && npx vite preview --port 4173 &       (a real .env, so the data is real)
 *   npm run search-score                                  # every question, every key
 *   npm run search-score -- --fast                        # the full text only: no letters, no dead keys
 *   npm run search-score -- --only "inherited,lob"
 *   npm run search-score -- --tag miss --workers 6
 *   npm run search-score -- --check | --record
 *   npm run search-score -- --base https://sportydolphin.fun   (main's box, without the busy signal:
 *                                                               slower and less exact)
 *   npm run search-score -- --misses                      # list the readers' misses still unanswered
 *   npm run search-score -- --chips                       # change a chip, check the box (chips.mjs)
 *
 * READERS' MISSES join every run on their own (search-score/misses.mjs): the last twelve weeks of
 * what readers typed and left with nothing, read live from the database and never written down.
 * They have no row to lead until one is reviewed into gold.mjs, so they are scored only as answered
 * or not, apart from the figures above and from the baseline, and the report file never holds their
 * text: it prints how many the box answers now, and `--misses` lists the rest in this terminal.
 *
 * Analytics skips automated browsers (src/lib/analytics.ts), so nothing here reaches the misses log.
 */

import { chromium } from 'playwright-core'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { goldQuestions } from './search-score/gold.mjs'
import { readerMisses } from './search-score/misses.mjs'
import { CHIP_CASES } from './search-score/chips.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const argv = process.argv.slice(2)
const flag = n => argv.includes(`--${n}`)
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d }

const BASE = opt('base', 'http://localhost:4173').replace(/\/$/, '')
const FAST = flag('fast')
const WORKERS = Number(opt('workers', '4'))
const ONLY = opt('only', '') ? new Set(opt('only', '').split(',').map(s => s.trim().toLowerCase())) : null
const TAG = opt('tag', '')
const BASELINE = join(here, 'search-score/baseline.json')
const OUT = opt('out', join(here, '../test-results/search-score'))
// The list is final once it has not changed for this long with nothing busy. Above the box's own
// lookup delays (SETTLE_MS, 80 and 250ms), below a reader's pause.
const QUIET_MS = 350
const MAX_WAIT_MS = 12_000

let gold = goldQuestions()
// Each reader's miss not already a reviewed question, with no row to expect (`expect: undefined`).
const READER = 'reader miss'
const misses = await readerMisses().catch(e => { console.log(`Readers' misses not read: ${String(e.message ?? e).slice(0, 160)}`); return null })
if (misses) {
  const asked = new Set(gold.map(g => g.q.toLowerCase()))
  for (const m of misses) if (!asked.has(m.q)) gold.push({ q: m.q, expect: undefined, tag: READER })
} else console.log("Readers' misses not read: SUPABASE_DB_URL is not in .env.")
if (ONLY) gold = gold.filter(g => ONLY.has(g.q.toLowerCase()))
if (TAG) gold = gold.filter(g => g.tag.startsWith(TAG))
const reviewed = r => r.tag !== READER
/** The name a question goes by in the report and the baseline. */
const idOf = g => (g.section === 'mlb' ? `mlb: ${g.q}` : g.q)

/** Waits in the page for a final list, and returns it with how long it took. */
async function readFinal(page) {
  return page.evaluate(async ({ quiet, max }) => {
    // From the key, stamped in the page just before it was pressed (`pressKey`), not from this call,
    // which starts only after the key's round trip and missed most of the wait.
    const t0 = window.__scoreKeyAt ?? performance.now()
    let last = null
    let since = t0
    for (;;) {
      const ul = document.getElementById('cmdk-list')
      const busy = !ul || ul.getAttribute('aria-busy') === 'true'
      const sig = ul ? `${busy}${ul.dataset.state}${ul.innerText}` : ''
      const now = performance.now()
      if (sig !== last) { last = sig; since = now }
      else if (!busy && now - since >= quiet) break
      if (now - t0 > max) return { timedOut: true, state: ul?.dataset.state ?? 'none', rows: [], ms: max }
      await new Promise(r => setTimeout(r, 20))
    }
    const ul = document.getElementById('cmdk-list')
    const rows = [...ul.querySelectorAll('[role="option"]')].slice(0, 6).map(r => ({
      kind: r.dataset.kind ?? '',
      closest: r.hasAttribute('data-closest'),
      // The full title where the row shows a short one ("Pitching games" for "Ayami Sato vs Hunters").
      title: (r.dataset.title ?? r.querySelector('.cmdk-title')?.textContent ?? '').trim(),
      answer: (r.querySelector('.cmdk-answer')?.textContent ?? '').trim(),
      href: (r.getAttribute('href') ?? '').replace(location.origin, ''),
    }))
    // `ul.dataset.state` is absent on a build before the busy signal: read the rows instead.
    const state = ul.dataset.state ?? (rows.some(r => r.kind !== 'example') ? 'answered' : 'miss')
    return { timedOut: false, state, rows, ms: Math.round(since - t0) }
  }, { quiet: QUIET_MS, max: MAX_WAIT_MS })
}

const sig = r => `${r.kind} | ${r.title} | ${r.href}`
const leads = (g, res) => g.expect === undefined ? false : g.expect === null
  ? res.state !== 'answered'
  : res.state === 'answered' && !!res.rows[0] && g.expect.test(sig(res.rows[0]))
const inTop3 = (g, res) => g.expect === undefined ? false : g.expect === null
  ? res.state !== 'answered'
  : res.state === 'answered' && res.rows.slice(0, 3).some(r => g.expect.test(sig(r)))

/** The box opened on a section's home. MLB's questions are asked in MLB's box (Dec 2, 2026). */
async function openBox(page, section = 'wpbl') {
  await page.goto(`${BASE}/${section}`, { waitUntil: 'domcontentloaded' })
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
  await page.keyboard.press('/')
  const box = page.locator('[role="dialog"] input').first()
  await box.waitFor({ timeout: 20_000 })
  // One question first, so the lazy readers and the roster are in before anything is timed.
  await box.pressSequentially(section === 'mlb' ? 'ohtani' : 'whitmore')
  await readFinal(page)
  return box
}

/** Presses one key, stamping the moment so `readFinal` times the list from it. */
async function pressKey(page, box, key) {
  await page.evaluate(() => { window.__scoreKeyAt = performance.now() })
  // A letter no key on the keyboard types ("é" in a name a reader typed with its accent) goes in as
  // text: `press` knows only key names, and threw on it.
  if (key.length === 1 && /[^\x20-\x7e]/.test(key)) await page.keyboard.insertText(key)
  else await box.press(key)
}

async function score(page, box, g) {
  await box.fill('')
  const steps = []
  if (FAST) {
    await box.pressSequentially(g.q.slice(0, -1))
    await pressKey(page, box, g.q.slice(-1) === ' ' ? 'Space' : g.q.slice(-1))
  } else {
    for (let i = 0; i < g.q.length; i++) {
      await pressKey(page, box, g.q[i] === ' ' ? 'Space' : g.q[i])
      // Every prefix from two letters on, and the last; a one-letter box is the empty box's cousin.
      if (i + 1 < 2 || i + 1 === g.q.length) continue
      const res = await readFinal(page)
      steps.push({ n: i + 1, state: res.state, lead: leads(g, res), top: res.rows[0] ? sig(res.rows[0]) : null })
    }
  }
  const res = await readFinal(page)
  const top1 = leads(g, res)
  // The letters it took: the first prefix from which the row led and kept leading to the end.
  let letters = null
  if (top1 && !FAST) {
    letters = g.q.length
    for (let j = steps.length - 1; j >= 0 && steps[j].lead; j--) letters = steps[j].n
  }
  const dead = steps.filter(s => s.n >= 3 && s.state === 'miss').map(s => g.q.slice(0, s.n))
  const carried = steps.filter(s => s.n >= 3 && s.state === 'carried').length
  return {
    q: idOf(g), tag: g.tag, expect: g.expect ? String(g.expect) : null,
    state: res.state, timedOut: res.timedOut, ms: res.ms,
    top1, top3: inTop3(g, res), letters, prefixes: steps.filter(s => s.n >= 3).length, dead, carried,
    // Every prefix's state and top row, for reading why a question got slower.
    steps: steps.map(s => `${g.q.slice(0, s.n)} → ${s.state}${s.lead ? ' ✓' : ''} ${s.top ?? ''}`),
    got: res.rows.slice(0, 3).map(sig),
  }
}

const pct = (n, d) => (d ? Math.round((1000 * n) / d) / 10 : 0)
const quant = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0 }

function summarize(results) {
  const n = results.length
  const ranked = results.filter(r => r.expect !== null)
  const lettersOf = results.filter(r => r.letters != null)
  const prefixes = results.reduce((a, r) => a + r.prefixes, 0)
  const dead = results.reduce((a, r) => a + r.dead.length, 0)
  return {
    questions: n,
    answered: pct(ranked.filter(r => r.state === 'answered').length, ranked.length),
    top1: pct(results.filter(r => r.top1).length, n),
    top3: pct(results.filter(r => r.top3).length, n),
    letters: FAST ? null : pct(lettersOf.reduce((a, r) => a + r.letters, 0), lettersOf.reduce((a, r) => a + r.q.length, 0)),
    deadKeys: FAST ? null : pct(dead, prefixes),
    carried: FAST ? null : pct(results.reduce((a, r) => a + (r.carried ?? 0), 0), prefixes),
    settleMedian: quant(results.map(r => r.ms), 0.5),
    settleP90: quant(results.map(r => r.ms), 0.9),
    timedOut: results.filter(r => r.timedOut).length,
  }
}

function byTag(results) {
  const tags = new Map()
  for (const r of results) {
    const t = tags.get(r.tag) ?? { n: 0, top1: 0 }
    t.n += 1; t.top1 += r.top1 ? 1 : 0
    tags.set(r.tag, t)
  }
  return [...tags].sort((a, b) => a[0].localeCompare(b[0]))
}

/**
 * --chips: each CHIP_CASES question typed, one chip changed from its menu, and the box after it
 * checked against the same words typed fresh (chips.mjs says why). Exits 1 on any failure.
 */
async function chipsPass(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  let section = null
  let box = null
  const fails = []
  const times = []
  const opens = []
  for (const c of CHIP_CASES) {
    const want = c.section ?? 'wpbl'
    if (section !== want) { box = await openBox(page, section = want) }
    await box.fill('')
    await box.pressSequentially(c.q)
    await readFinal(page)
    const why = await (async () => {
      const chip = page.locator(`[data-testid="cmdk-chips"] [data-chip="${c.chip}"]`)
      // The chips come once the list is final, a render after it.
      await chip.waitFor({ timeout: 3000 }).catch(() => {})
      if (!(await chip.count())) return `no ${c.chip} chip (chips: ${(await page.locator('[data-testid="cmdk-chips"]').innerText().catch(() => 'none')).replace(/\n/g, ' · ')})`
      // The menu checks each choice's words before it opens, which is the wait a reader has here.
      const t0 = Date.now()
      await chip.click()
      const menu = page.locator('.MuiPopover-paper, .MuiDrawer-paper').first()
      if (!(await menu.waitFor({ timeout: 5000 }).then(() => true, () => false))) return 'the chip opened no menu'
      opens.push(Date.now() - t0)
      // Past the menu's grow-in, which moves its choices under the pointer.
      await page.waitForTimeout(400)
      const choice = c.pick === 'Remove' ? menu.getByText('Remove', { exact: true }) : menu.getByRole('button', { name: c.pick, exact: true })
      if (!(await choice.count())) return `no "${c.pick}" in the menu: ${(await menu.innerText()).replace(/\n+/g, ' · ').slice(0, 200)}`
      await page.evaluate(() => { window.__scoreKeyAt = performance.now() })
      await choice.first().click()
      const after = await readFinal(page)
      times.push(after.ms)
      const text = await box.inputValue()
      if (after.state !== 'answered' || !after.rows[0]) return `"${text}" was not answered (${after.state})`
      const got = sig(after.rows[0])
      if (c.want && !c.want.test(got)) return `"${text}" led with ${got}`
      await box.fill('')
      await box.pressSequentially(text)
      const typed = await readFinal(page)
      const fresh = typed.rows[0] ? sig(typed.rows[0]) : '(nothing)'
      if (fresh !== got) return `"${text}" led with ${got} after the pick, ${fresh} typed`
      return null
    })().catch(e => String(e).slice(0, 200))
    console.log(`  ${why ? 'FAIL' : 'ok  '}  ${c.section === 'mlb' ? 'mlb: ' : ''}${c.q} · ${c.chip} → ${c.pick}${why ? `\n        ${why}` : ''}`)
    if (why) fails.push(c)
    // A menu a failed case left open closes; the box stays for the next question.
    if (await page.locator('.MuiPopover-paper, .MuiDrawer-paper').count()) await page.keyboard.press('Escape').catch(() => {})
    if (!(await box.isVisible().catch(() => false))) section = null
  }
  await ctx.close()
  console.log(`\nChips: ${CHIP_CASES.length - fails.length} of ${CHIP_CASES.length} · a menu open in ${quant(opens, 0.5)}ms median, ${Math.max(0, ...opens)}ms slowest · after a pick, settled in ${quant(times, 0.5)}ms median, ${quant(times, 0.9)}ms p90`)
  return fails.length
}

async function main() {
  const browser = await chromium.launch(process.env.SCORE_CHROME ? { executablePath: process.env.SCORE_CHROME } : { channel: 'chrome' })
  if (flag('chips')) {
    const failed = await chipsPass(browser)
    await browser.close()
    process.exit(failed ? 1 : 0)
  }
  // Each section's questions together, so a worker reopens the box only when the section changes.
  const queue = [...gold].sort((a, b) => (a.section === 'mlb') - (b.section === 'mlb'))
  const results = []
  const started = Date.now()
  let done = 0
  await Promise.all(Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    let section = 'wpbl'
    let box = await openBox(page, section)
    while (queue.length) {
      const g = queue.shift()
      try {
        if ((g.section ?? 'wpbl') !== section) box = await openBox(page, section = g.section ?? 'wpbl')
        results.push(await score(page, box, g))
      } catch (e) {
        results.push({ q: idOf(g), tag: g.tag, expect: String(g.expect), state: 'error', error: String(e).slice(0, 200), top1: false, top3: false, letters: null, prefixes: 0, dead: [], ms: MAX_WAIT_MS, got: [] })
        box = await openBox(page, section).catch(() => box)
      }
      done += 1
      if (done % 25 === 0) process.stderr.write(`  ${done}/${gold.length} in ${Math.round((Date.now() - started) / 1000)}s\n`)
    }
    await ctx.close()
  }))
  await browser.close()

  const order = new Map(gold.map((g, i) => [idOf(g), i]))
  results.sort((a, b) => order.get(a.q) - order.get(b.q))
  // The readers' misses, apart: never in the figures, the baseline or the report file.
  const readers = results.filter(r => !reviewed(r))
  results.splice(0, results.length, ...results.filter(reviewed))
  const summary = summarize(results)

  console.log(`\nSearch scorecard · ${BASE} · ${summary.questions} questions${FAST ? ' · full text only' : ''} · ${Math.round((Date.now() - started) / 1000)}s\n`)
  console.log(`  answered   ${summary.answered}%`)
  console.log(`  top 1      ${summary.top1}%`)
  console.log(`  top 3      ${summary.top3}%`)
  if (!FAST) {
    console.log(`  letters    ${summary.letters}% of each question typed before its row leads`)
    console.log(`  dead keys  ${summary.deadKeys}% of prefixes show No match`)
    console.log(`  carried    ${summary.carried}% of prefixes keep the answer to the words before them`)
  }
  console.log(`  settle     ${summary.settleMedian}ms median, ${summary.settleP90}ms p90${summary.timedOut ? ` · ${summary.timedOut} timed out` : ''}\n`)
  for (const [tag, t] of byTag(results)) console.log(`  ${String(t.top1).padStart(4)}/${String(t.n).padEnd(4)} ${tag}`)
  if (readers.length) {
    const answered = readers.filter(r => r.state === 'answered')
    console.log(`\n  readers' misses  ${answered.length} of ${readers.length} answered now (the last twelve weeks, not yet reviewed into gold.mjs)`)
    if (flag('misses')) for (const r of readers.filter(r => r.state !== 'answered')) console.log(`    "${r.q}" ${r.state}`)
  }

  const wrong = results.filter(r => !r.top1)
  if (wrong.length) {
    console.log(`\nNot leading (${wrong.length}):`)
    for (const r of wrong) console.log(`  "${r.q}" [${r.tag}] ${r.state}${r.error ? ` ${r.error}` : ''}\n      want ${r.expect}\n      got  ${r.got[0] ?? '(nothing)'}`)
  }
  if (!FAST) {
    const deadQs = results.filter(r => r.dead.length).sort((a, b) => b.dead.length - a.dead.length).slice(0, 25)
    if (deadQs.length) {
      console.log(`\nMost dead keys:`)
      for (const r of deadQs) console.log(`  ${String(r.dead.length).padStart(2)} "${r.q}": ${r.dead.join(' · ')}`)
    }
  }

  mkdirSync(OUT, { recursive: true })
  writeFileSync(join(OUT, 'report.json'), JSON.stringify({ base: BASE, fast: FAST, at: new Date().toISOString(), summary, results }, null, 2))
  console.log(`\nFull report: ${join(OUT, 'report.json')}`)

  if (flag('check')) {
    if (!existsSync(BASELINE)) throw new Error('no baseline yet: run with --record')
    const base = JSON.parse(readFileSync(BASELINE, 'utf8'))
    const now = new Set(results.filter(r => r.top1).map(r => r.q))
    const asked = new Set(results.map(r => r.q))
    const lost = base.leading.filter(q => asked.has(q) && !now.has(q))
    const falls = []
    // Higher is better for these; the letters and dead keys are lower-is-better. Settle times move
    // with the machine, so they are reported and never judged.
    // Only over the same questions: a harder question added to the set lowers the shares without the
    // box getting worse, and a question that led and no longer does is caught by `lost` either way.
    const same = summary.questions === base.summary.questions
    if (same) for (const k of ['answered', 'top1', 'top3']) if (summary[k] < base.summary[k]) falls.push(`${k} ${base.summary[k]}% → ${summary[k]}%`)
    if (same && !FAST && !base.fast && summary.deadKeys > base.summary.deadKeys + 0.5) falls.push(`deadKeys ${base.summary.deadKeys}% → ${summary.deadKeys}%`)
    // LETTERS ON THE QUESTIONS THAT LED BOTH TIMES. The share over every leading question rises when
    // a long question starts to lead, which is a gain: compared like for like, it moves only when
    // the box gets slower to the same answers.
    if (!FAST && !base.fast && base.letters) {
      const both = results.filter(r => r.letters != null && base.letters[r.q] != null)
      const len = both.reduce((a, r) => a + r.q.length, 0)
      const was = pct(both.reduce((a, r) => a + base.letters[r.q], 0), len)
      const now = pct(both.reduce((a, r) => a + r.letters, 0), len)
      if (now > was + 0.5) falls.push(`letters ${was}% → ${now}% on the ${both.length} questions that led both times`)
    }
    if (ONLY || TAG) falls.length = 0
    if (lost.length || falls.length) {
      console.log(`\nWorse than the baseline:`)
      for (const f of falls) console.log(`  ${f}`)
      for (const q of lost) console.log(`  "${q}" no longer leads with its row`)
      process.exit(1)
    }
    console.log('\nNo worse than the baseline.')
  }
  // After the check, so `--check --record` records only a run that is no worse.
  if (flag('record')) {
    if (ONLY || TAG) throw new Error('--record takes every question: drop --only and --tag')
    const letters = Object.fromEntries(results.filter(r => r.letters != null).sort((a, b) => a.q.localeCompare(b.q)).map(r => [r.q, r.letters]))
    writeFileSync(BASELINE, JSON.stringify({ fast: FAST, summary, leading: results.filter(r => r.top1).map(r => r.q).sort(), letters }, null, 2) + '\n')
    console.log(`Baseline written: ${BASELINE}`)
  }
}

main().catch(e => { console.error(e); process.exit(1) })
