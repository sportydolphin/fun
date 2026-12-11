#!/usr/bin/env node
/**
 * set-wpbl-heights.mjs: write scripts/wpbl-heights.json into wpbl_players.height_in.
 *
 * The heights exist to size each batter's strike zone (the migration that added the columns says
 * why), and the player page prints them. The league's own height fields are empty, so the list is
 * gathered by hand, with a source per player; this is the one way it reaches the database.
 *
 * THE FILE IS THE WHOLE TRUTH: a player it does not name is set back to no height. Otherwise a
 * name taken out of the file for a bad source would keep its old number forever, still drawing a
 * zone and still printed on the page.
 *
 * A name the file has and the table does not FAILS the run before anything is written. A typo or
 * a renamed player would otherwise quietly leave that player on the league-wide zone.
 *
 * Usage:
 *   npm run heights -- --dry-run     # match and print what would change, write nothing
 *   npm run heights                  # apply
 *
 * Required env: SUPABASE_DB_URL.
 */

import pg from 'pg'
import { readFileSync } from 'node:fs'

const DRY_RUN = process.argv.includes('--dry-run')
const DB_URL = process.env.SUPABASE_DB_URL
if (!DB_URL) { console.error('SUPABASE_DB_URL is not set'); process.exit(1) }

const file = JSON.parse(readFileSync(new URL('./wpbl-heights.json', import.meta.url), 'utf8'))
const wanted = new Map(Object.entries(file.players))

const db = new pg.Client({ connectionString: DB_URL, ssl: { rejectUnauthorized: false } })
await db.connect()
try {
  const { rows } = await db.query('select id, name, height_in, height_source, height_grade from public.wpbl_players')
  const byName = new Map()
  for (const r of rows) {
    // Two players sharing a name would make the file ambiguous; none do today.
    if (byName.has(r.name)) throw new Error(`two players named ${r.name}: key the file by id first`)
    byName.set(r.name, r)
  }
  const missing = [...wanted.keys()].filter(n => !byName.has(n))
  if (missing.length) throw new Error(`not in wpbl_players: ${missing.join(', ')}`)

  const changes = []
  for (const r of rows) {
    const w = wanted.get(r.name)
    const next = w ? { in: w.in, source: w.source, grade: w.grade } : { in: null, source: null, grade: null }
    if (r.height_in === next.in && r.height_source === next.source && r.height_grade === next.grade) continue
    changes.push({ r, next })
  }
  for (const { r, next } of changes) {
    console.log(`${r.name}: ${r.height_in ?? 'none'} -> ${next.in ?? 'none'}${next.grade ? ` (${next.grade})` : ''}`)
  }
  console.log(`${changes.length} change(s), ${wanted.size} players with a height`)
  if (DRY_RUN || changes.length === 0) process.exit(0)

  await db.query('begin')
  for (const { r, next } of changes) {
    await db.query(
      'update public.wpbl_players set height_in = $2, height_source = $3, height_grade = $4 where id = $1',
      [r.id, next.in, next.source, next.grade])
  }
  await db.query('commit')
  console.log('written')
} finally {
  await db.end()
}
