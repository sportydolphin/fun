#!/usr/bin/env node
/**
 * check-search-answers.mjs: does each answer the search box gives match the page it opens?
 *
 * A search row carries an answer ("Denae Benites and 1 more lead with 11", "20 times · last Sep 6",
 * ".451 AVG · 2026"), read by the search's own code, and opens the board, card or box score that
 * holds the same figure. The two share engines by design (ROADMAP-WPBL, "Search: what's next"), so a
 * test of the code against itself proves little. What can drift is everything around the engine:
 * the season the row asks for, a qualifier, a scope, a column the link opens on. A reader who sees
 * 11 in the box and 10 on the board stops trusting both. So this reads the site as a reader does:
 * types each question, reads the row, opens its link, and reads the figure there.
 *
 * Against production by default, nightly (wpbl-search-answers.yml), so it checks the data and the
 * deploy together. Exits 1 on a figure that disagrees, which pages the owner through
 * workflow-failure-alert.yml. A row it cannot find, or an answer whose wording it does not know, is
 * printed and does not fail: the box's wording changes on purpose, and a check that failed on every
 * such change would be switched off inside a month.
 *
 *   node scripts/check-search-answers.mjs                       # production
 *   node scripts/check-search-answers.mjs --base http://localhost:4173
 *   node scripts/check-search-answers.mjs --only "most hr,hr with risp"
 *
 * Analytics skips automated browsers (src/lib/analytics.ts), so the questions never reach
 * `wpbl_searched` or the "Most searched" list.
 */

import { chromium } from 'playwright-core'

const argv = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback
}
const BASE = opt('base', 'https://sportydolphin.fun').replace(/\/$/, '')
const ONLY = opt('only', '') ? new Set(opt('only', '').split(',').map(s => s.trim())) : null

// What a reader asks, and which kind of row answers it. Each kind opens its own page:
//   rank:   a Stats board sorted on the stat, whose first rows are the leaders;
//   find:   the Find board, whose summary line counts the matches and gives the latest date;
//   player: the player's card, whose season row holds the figure;
//   record: the box score of the game, at the record holder's line, or for a record several share,
//           the Find board sorted on the stat, read as a ranking is;
//   list:   a Stats board for a team or the league sorted on the stat, every row shown, whose rows
//           past the figure are counted (`op` and `value` say which, as the question does).
const QUESTIONS = [
  { q: 'most hr', kind: 'rank' },
  { q: 'most rbi', kind: 'rank' },
  { q: 'highest avg', kind: 'rank' },
  { q: 'highest ops', kind: 'rank' },
  { q: 'most stolen bases', kind: 'rank' },
  { q: 'most walks', kind: 'rank' },
  { q: 'best era', kind: 'rank' },
  { q: 'most strikeouts by a pitcher', kind: 'rank' },
  { q: 'hr with risp', kind: 'find' },
  { q: 'hr ahead in the count', kind: 'find' },
  { q: 'walks after a home run', kind: 'find' },
  { q: '2 hit games', kind: 'find' },
  { q: '3 rbi games', kind: 'find' },
  { q: '5 run innings', kind: 'find' },
  { q: 'whitmore avg', kind: 'player' },
  { q: 'whitmore hr', kind: 'player' },
  { q: 'benites ops', kind: 'player' },
  { q: 'sato era', kind: 'player' },
  { q: 'most hr in a game', kind: 'record' },
  { q: 'most hits in a game', kind: 'record' },
  { q: 'most rbi in a game', kind: 'record' },
  { q: 'most strikeouts in a game', kind: 'record' },
  { q: 'most walks in a game', kind: 'record' },
  { q: 'hunters players over .300', kind: 'list', op: 'gt', value: 0.3 },
  { q: 'pitchers under 3.00 era', kind: 'list', op: 'lt', value: 3 },
  { q: 'queens hitters with 10+ hr', kind: 'list', op: 'gte', value: 10 },
].filter(x => !ONLY || ONLY.has(x.q))

// Which row is which kind, by where it goes.
const ROW_HREF = {
  rank: /\/wpbl\/stats\?(?=.*board=(players|teams))(?=.*sort=)/,
  find: /\/wpbl\/stats\?.*board=find/,
  player: /\/wpbl\/players\/[^/?#]+/,
  record: /\/wpbl\/games\/.*#line-|\/wpbl\/stats\?.*board=find/,
  list: /\/wpbl\/stats\?(?=.*board=players)(?=.*sort=)(?=.*dir=)/,
}

const MONTH = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)'
const COUNT_WORDS = { once: 1, twice: 2 }
const num = s => (s == null ? null : Number(String(s).replace(/,/g, '').replace(/^\./, '0.')))
const fold = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

/** The box's answer, read into figures, or null for wording this does not know. */
function readAnswer(kind, text) {
  const t = text.trim()
  if (kind === 'rank') {
    let m = t.match(/^(.+?) leads with ([\d.,]+)$/)
    if (m) return { leader: m[1], value: num(m[2]), tied: 1 }
    m = t.match(/^(.+?) and (\d+) more lead with ([\d.,]+)$/)
    if (m) return { leader: m[1], value: num(m[3]), tied: Number(m[2]) + 1 }
    m = t.match(/^(\d+) tied at ([\d.,]+)$/)
    if (m) return { leader: null, value: num(m[2]), tied: Number(m[1]) }
    return null
  }
  if (kind === 'find') {
    if (/^never$/i.test(t)) return { count: 0, last: null }
    const m = t.match(new RegExp(`^(\\d+|once|twice)(?: times?)? · (?:last )?(${MONTH} \\d+)`, 'i'))
    return m ? { count: COUNT_WORDS[m[1].toLowerCase()] ?? Number(m[1]), last: m[2] } : null
  }
  if (kind === 'player') {
    const m = t.match(/^([\d.,]+) ([A-Za-z+%/]+) · (\d{4})/)
    // "· T-1st of 31": the player's place on the board the stat ranks, and how many it ranks.
    const p = t.match(/ · (T-)?(\d+)(?:st|nd|rd|th) of (\d+)$/)
    return m ? { value: num(m[1]), stat: m[2], year: m[3], ...(p ? { place: `${p[1] ?? ''}${p[2]}`, of: Number(p[3]) } : {}) } : null
  }
  if (kind === 'list') {
    const m = t.match(/^(None|\d+) of (\d+) [a-z]+(?: · (.+?) (?:and \d+ more lead|leads) with ([\d.,]+))?$/)
    return m ? { count: m[1] === 'None' ? 0 : Number(m[1]), of: Number(m[2]), leader: m[3] ?? null, value: num(m[4]) } : null
  }
  if (kind === 'record') {
    const tied = t.match(/^Record ([\d.,]+) · (\d+) tied$/)
    if (tied) return { value: num(tied[1]), tied: Number(tied[2]) }
    const m = t.match(new RegExp(`^Record ([\\d.,]+) · (.+?), (${MONTH} \\d+)`))
    return m ? { value: num(m[1]), who: m[2], date: m[3] } : null
  }
  return null
}

// A record row's stat, as the box score heads its column.
const RECORD_COLUMN = [
  [/home runs?/i, 'HR'], [/\bhits\b/i, 'H'], [/\brbi\b/i, 'RBI'], [/\bwalks\b/i, 'BB'],
  [/strikeouts/i, 'SO'], [/\bruns\b/i, 'R'], [/stolen bases/i, 'SB'], [/doubles/i, '2B'],
]

/** Waits until nothing in `scope` is still loading, as the layout sweep does. */
async function settled(page) {
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
  for (let i = 0; i < 60; i++) {
    const busy = await page.evaluate(() => document.querySelectorAll('.MuiSkeleton-root, .MuiCircularProgress-root, [aria-busy="true"]').length)
    if (!busy) return
    await page.waitForTimeout(250)
  }
}

/** The search row for `kind`, once its answer has landed: { title, answer, href } or a reason. */
async function askBox(page, q, kind) {
  await page.goto(`${BASE}/wpbl?search=${encodeURIComponent(q)}`, { waitUntil: 'domcontentloaded' })
  await page.locator('[role="dialog"] input').first().waitFor({ timeout: 20_000 })
  for (let i = 0; i < 60; i++) {
    const rows = await page.evaluate(() => [...document.querySelectorAll('[role="option"]')].map(r => ({
      href: r.getAttribute('href') ?? '',
      title: r.querySelector('.cmdk-title')?.textContent ?? '',
      answer: r.querySelector('.cmdk-answer')?.textContent?.trim() ?? '',
    })))
    const row = rows.find(r => ROW_HREF[kind].test(r.href))
    if (row && row.answer && row.answer !== ' ') return row
    await page.waitForTimeout(250)
  }
  return { reason: 'no row of this kind with an answer' }
}

/** The figure on the page the row opened, for the same reading as `readAnswer`. */
async function readPage(page, kind, row, ans) {
  if (kind === 'rank' || (kind === 'record' && ans.tied)) {
    return page.evaluate(() => {
      const table = [...document.querySelectorAll('table')].find(t => t.querySelector('thead th[aria-sort]'))
      if (!table) return { reason: 'no sorted table' }
      const heads = [...table.querySelectorAll('thead tr')].find(tr => tr.querySelector('th[aria-sort]'))
      const col = [...heads.cells].findIndex(c => c.hasAttribute('aria-sort'))
      const rows = [...table.querySelectorAll('tbody tr')].filter(tr => tr.cells.length > col)
      const value = tr => tr.cells[col].innerText.trim().split(/\s+/)[0]
      const first = rows[0] ? value(rows[0]) : null
      return {
        firstRow: rows[0]?.cells[0].innerText.replace(/\s+/g, ' ').trim() ?? '',
        value: first,
        tied: rows.filter(tr => value(tr) === first).length,
      }
    }).then(r => (r.reason ? r : { ...r, value: num(r.value) }))
  }
  if (kind === 'list') {
    const all = page.getByRole('button', { name: /^Show all \d+ players/ })
    if (await all.count()) { await all.first().click(); await settled(page) }
    return page.evaluate(() => {
      const table = [...document.querySelectorAll('table')].find(t => t.querySelector('thead th[aria-sort]'))
      if (!table) return { reason: 'no sorted table' }
      const heads = [...table.querySelectorAll('thead tr')].find(tr => tr.querySelector('th[aria-sort]'))
      const col = [...heads.cells].findIndex(c => c.hasAttribute('aria-sort'))
      const rows = [...table.querySelectorAll('tbody tr')].filter(tr => tr.cells.length > col)
      return { values: rows.map(tr => tr.cells[col].innerText.trim().split(/\s+/)[0]), firstRow: rows[0]?.cells[0].innerText.replace(/\s+/g, ' ').trim() ?? '' }
    }).then(r => {
      if (r.reason) return r
      const vs = r.values.map(num)
      const pass = vs.filter(v => (row.op === 'gt' ? v > row.value : row.op === 'gte' ? v >= row.value : row.op === 'lt' ? v < row.value : v <= row.value))
      return { count: pass.length, of: vs.length, firstRow: r.firstRow, first: vs[0] }
    })
  }
  if (kind === 'find') {
    const text = await page.evaluate(() => (document.querySelector('main') ?? document.body).innerText.replace(/\s+/g, ' '))
    if (/no matching|nothing matches|never/i.test(text) && !new RegExp(`\\d+ [a-z ]+ · ${MONTH}`).test(text)) return { count: 0, last: null }
    const m = text.match(new RegExp(`(\\d+) [a-z][a-z ]*? · (?:(${MONTH} \\d+) to )?(${MONTH} \\d+)`))
    return m ? { count: Number(m[1]), last: m[3] } : { reason: 'no summary line' }
  }
  if (kind === 'player') {
    return page.evaluate(({ stat, year }) => {
      for (const table of document.querySelectorAll('table')) {
        const heads = [...table.querySelectorAll('thead th')].map(th => th.innerText.trim().split('\n')[0].toUpperCase())
        if (heads[0] !== 'SEASON') continue
        const col = heads.indexOf(stat.toUpperCase())
        if (col < 0) continue
        const tr = [...table.querySelectorAll('tbody tr')].find(r => r.cells[0]?.innerText.trim().startsWith(year))
        if (tr) return { value: tr.cells[col].innerText.trim().split(/\s+/)[0] }
      }
      return { reason: `no ${stat} for ${year} on the card` }
    }, ans).then(r => (r.reason ? r : { value: num(r.value) }))
  }
  if (kind === 'record') {
    const column = RECORD_COLUMN.find(([re]) => re.test(row.title))?.[1]
    if (!column) return { reason: `no box-score column for "${row.title}"` }
    // The box score outlines the line only for a moment (src/wpbl/entryUrl.ts, LINE_HASH_RE), so the
    // line is found by the holder's surname, in the batting or pitching table the fragment names.
    const table = /#line-pitching-/.test(row.href) ? 'PITCHING' : 'BATTING'
    const surname = fold(ans.who).split(' ').pop()
    return page.evaluate(({ table, column, surname }) => {
      const fold = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      for (const t of document.querySelectorAll('table')) {
        const heads = [...t.querySelectorAll('thead th')].map(th => th.innerText.trim().toUpperCase())
        if (heads[0] !== table) continue
        const col = heads.indexOf(column)
        const tr = [...t.querySelectorAll('tbody tr')].find(r => fold(r.cells[0]?.innerText ?? '').includes(surname))
        if (tr && col >= 0) return { who: tr.cells[0].innerText.replace(/\s+/g, ' ').trim(), value: tr.cells[col].innerText.trim() }
      }
      return { reason: `no ${table.toLowerCase()} line for ${surname} with a ${column} column` }
    }, { table, column, surname }).then(r => (r.reason ? r : { ...r, value: num(r.value) }))
  }
  return { reason: 'unknown kind' }
}

// The board a player's stat ranks on, by the label the answer prints: the side, then the other side
// for a stat both record (a two-way player's home runs may be the ones allowed).
const PLACE_BOARD = {
  AVG: ['hitting'], OBP: ['hitting'], SLG: ['hitting'], OPS: ['hitting'], RBI: ['hitting'], R: ['hitting'], SB: ['hitting'],
  HR: ['hitting', 'pitching'], H: ['hitting', 'pitching'], BB: ['hitting', 'pitching'], SO: ['pitching', 'hitting'],
  ERA: ['pitching'], WHIP: ['pitching'], W: ['pitching'], SV: ['pitching'], IP: ['pitching'],
}

/**
 * The player's place on the stats board the answer's place is on: the players board sorted on the
 * stat for that year, every row shown ("Show all"), the player's rank cell ("T- 1") and how many rows
 * the board ranks. The box reads the same qualified pool, so the two must agree.
 */
async function readPlace(page, ans, name) {
  const surname = fold(name).split(' ').pop()
  for (const side of PLACE_BOARD[ans.stat.toUpperCase()] ?? []) {
    await page.goto(`${BASE}/wpbl/stats?board=players&side=${side}&sort=${ans.stat.toLowerCase()}&season=${ans.year}`, { waitUntil: 'domcontentloaded' })
    await settled(page)
    const all = page.getByRole('button', { name: /^Show all \d+ players/ })
    if (await all.count()) { await all.first().click(); await settled(page) }
    const got = await page.evaluate(surname => {
      const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      const table = [...document.querySelectorAll('table')].find(t => t.querySelector('thead th[aria-sort]'))
      if (!table) return null
      const rows = [...table.querySelectorAll('tbody tr')]
      const mine = rows.find(r => fold(r.cells[0]?.innerText ?? '').includes(surname))
      const rank = mine?.cells[0].innerText.replace(/\s+/g, ' ').match(/^(T-)? ?(\d+)/)
      return mine && rank ? { place: `${rank[1] ?? ''}${rank[2]}`, of: rows.length } : null
    }, surname)
    if (got) return got
  }
  return { reason: `no ${ans.stat} board for ${ans.year} lists ${name}` }
}

/** What disagrees between the answer and the page, as sentences; empty when they agree. */
function compare(kind, ans, got) {
  const out = []
  if (kind === 'rank') {
    if (ans.value !== got.value) out.push(`the box says ${ans.value}, the board's leader has ${got.value}`)
    if (ans.tied !== got.tied) out.push(`the box counts ${ans.tied} at the top, the board ${got.tied}`)
    if (ans.leader && ans.tied === 1 && !fold(got.firstRow).includes(fold(ans.leader))) out.push(`the box names ${ans.leader}, the board's first row is "${got.firstRow}"`)
  }
  if (kind === 'find') {
    if (ans.count !== got.count) out.push(`the box counts ${ans.count}, the board ${got.count}`)
    if (ans.last && got.last && ans.last !== got.last) out.push(`the box says last ${ans.last}, the board ${got.last}`)
  }
  if (kind === 'list') {
    if (ans.count !== got.count) out.push(`the box counts ${ans.count}, the board ${got.count}`)
    if (ans.of !== got.of) out.push(`the box counts ${ans.of} in the pool, the board ${got.of}`)
    if (ans.leader && !fold(got.firstRow).includes(fold(ans.leader))) out.push(`the box names ${ans.leader}, the board's first row is "${got.firstRow}"`)
  }
  if (kind === 'player' && ans.value !== got.value) out.push(`the box says ${ans.value} ${ans.stat}, the card ${got.value}`)
  if (kind === 'record' && ans.tied) {
    if (ans.value !== got.value) out.push(`the box says ${ans.value}, the board's first row has ${got.value}`)
    if (ans.tied !== got.tied) out.push(`the box counts ${ans.tied} tied, the board ${got.tied}`)
  } else if (kind === 'record') {
    if (ans.value !== got.value) out.push(`the box says ${ans.value}, the line has ${got.value}`)
    if (!fold(got.who).includes(fold(ans.who).split(' ').pop())) out.push(`the box names ${ans.who}, the line is "${got.who}"`)
  }
  return out
}

async function main() {
  const browser = await chromium.launch(process.env.CHECK_CHROME ? { executablePath: process.env.CHECK_CHROME } : { channel: 'chrome' })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' })
  const page = await ctx.newPage()
  let wrong = 0, unread = 0
  for (const { q, kind, op, value } of QUESTIONS) {
    let line
    try {
      const row = await askBox(page, q, kind)
      if (row.reason) { unread++; console.log(`  ?     ${q}: ${row.reason}`); continue }
      const ans = readAnswer(kind, row.answer)
      if (!ans) { unread++; console.log(`  ?     ${q}: answer "${row.answer}" is wording this does not read`); continue }
      await page.goto(`${BASE}${row.href}`, { waitUntil: 'domcontentloaded' })
      await settled(page)
      if (kind === 'player' || kind === 'record') await page.waitForTimeout(1500)
      const got = await readPage(page, kind, kind === 'list' ? { ...row, op, value } : row, ans)
      if (got.reason) { unread++; console.log(`  ?     ${q}: "${row.answer}", but ${got.reason} at ${row.href}`); continue }
      const diffs = compare(kind, ans, got)
      if (kind === 'player' && ans.place) {
        const at = await readPlace(page, ans, row.title)
        if (at.reason) diffs.push(`the box places ${row.title} ${ans.place} of ${ans.of}, but ${at.reason}`)
        else if (at.place !== ans.place || at.of !== ans.of) diffs.push(`the box places ${row.title} ${ans.place} of ${ans.of}, the board ${at.place} of ${at.of}`)
      }
      if (diffs.length) wrong++
      line = `  ${diffs.length ? 'WRONG' : 'ok   '} ${q}: "${row.answer}"${diffs.length ? `\n          ${diffs.join('; ')}\n          ${BASE}${row.href}` : ''}`
    } catch (err) {
      unread++
      line = `  ?     ${q}: ${String(err?.message ?? err).split('\n')[0]}`
    }
    console.log(line)
  }
  await browser.close()
  console.log(`\n${QUESTIONS.length} questions: ${QUESTIONS.length - wrong - unread} agree, ${wrong} disagree, ${unread} not read.`)
  process.exit(wrong ? 1 : 0)
}

main().catch(err => { console.error(err); process.exit(2) })
