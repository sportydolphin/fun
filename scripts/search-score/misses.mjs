/**
 * READERS' MISSES, READ LIVE: what readers typed into the WPBL box and left with nothing, for the
 * scorecard to type again on every run (gold.mjs says where the reviewed questions go).
 *
 * NEVER WRITTEN DOWN. This repository is public and the misses are text readers typed, so they are
 * read from the database at run time, held in memory and never committed, logged by CI or written
 * to the report (the owner's choice, Dec 2, 2026). The scorecard prints only how many of them the
 * box answers now; `--misses` prints the unanswered ones to the owner's own terminal.
 *
 * THE SAME MISSES AS /admin's "Misses by week": `admin_search_misses` itself, asked as the owner,
 * so its rules hold here too (the owner's own browsers left out, the two events that keep the text).
 * It is owner-only, so the owner is found the way it decides who that is (`is_site_owner`), one
 * confirmed account at a time, with no address in this file. Needs `SUPABASE_DB_URL` in `.env`, as
 * `npm run migrate` does; without it the run has no misses and says so.
 */

import pg from 'pg'

/** Weeks of misses to read, the digest's own window. */
const WEEKS = 12

/**
 * Each distinct miss on the WPBL box in the window, most browsers first, or null when the database
 * cannot be read. A text that is the start of another miss is left out: typing the longer one
 * passes through it, so its prefix is scored there.
 */
export async function readerMisses() {
  const conn = process.env.SUPABASE_DB_URL || process.env.DATABASE_URL
  if (!conn) return null
  const db = new pg.Client({ connectionString: conn, ssl: { rejectUnauthorized: false } })
  await db.connect()
  try {
    await db.query('begin')
    const { rows: users } = await db.query('select id from auth.users where email_confirmed_at is not null')
    let owner = null
    for (const { id } of users) {
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: id, role: 'authenticated' })])
      const { rows: [r] } = await db.query('select public.is_site_owner() as yes')
      if (r.yes) { owner = id; break }
    }
    if (!owner) throw new Error('no account passes is_site_owner(), so the misses cannot be read as the owner')
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: owner, role: 'authenticated' })])
    const { rows: [{ d }] } = await db.query(`select public.admin_search_misses($1, 'UTC', true, '{}', 'wpbl') as d`, [WEEKS])
    await db.query('rollback')
    const browsers = new Map()
    for (const m of d.misses ?? []) {
      const q = String(m.q ?? '').trim().toLowerCase()
      if (q.length >= 2) browsers.set(q, (browsers.get(q) ?? 0) + Number(m.browsers ?? 0))
    }
    const texts = [...browsers.keys()]
    return texts
      .filter(q => !texts.some(o => o !== q && o.startsWith(q)))
      .map(q => ({ q, browsers: browsers.get(q) }))
      .sort((a, b) => b.browsers - a.browsers || a.q.localeCompare(b.q))
  } finally {
    await db.end()
  }
}
