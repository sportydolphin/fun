#!/usr/bin/env node
/**
 * fix-wpbl-pitch-types.mjs: bring `wpbl_pitch_type_fixes` up to the movement rule, so TrackMan's
 * "Fastball" and "Undefined" labels are checked against how each pitch moved. The rule, and why it
 * lives in the database, are in scripts/migrations/20261215150628_wpbl_pitch_type_fixes.sql.
 *
 * Runs nightly after the drift check: a new or re-read game moves a pitcher's medians, so a pitch
 * the rule left alone yesterday can be one it fixes today. A quiet night changes nothing and writes
 * nothing, so the tracked-inputs marker stays put.
 *
 * Usage:
 *   node --env-file=.env scripts/fix-wpbl-pitch-types.mjs --dry-run   # what would change, by pitcher
 *   node --env-file=.env scripts/fix-wpbl-pitch-types.mjs
 *
 * Needs SUPABASE_DB_URL. npm script: npm run fix-pitch-types
 */
import pg from 'pg'

const DRY_RUN = process.argv.includes('--dry-run')
const DB_URL = process.env.SUPABASE_DB_URL
if (!DB_URL) {
  console.error('Set SUPABASE_DB_URL.')
  process.exit(1)
}

// The fixes the rule wants that the table does not hold, and the ones it holds that the rule no
// longer wants, named by pitcher.
const DIFF_SQL = `
  with want as (select * from public.wpbl_pitch_type_rule),
  have as (select * from public.wpbl_pitch_type_fixes),
  diff as (
    select w.activity_id, w.feed_type, w.pitch_type, 'add' as change from want w
    where not exists (select 1 from have h where h.activity_id = w.activity_id
                      and h.feed_type = w.feed_type and h.pitch_type = w.pitch_type)
    union all
    select h.activity_id, h.feed_type, h.pitch_type, 'drop' from have h
    where not exists (select 1 from want w where w.activity_id = h.activity_id
                      and w.feed_type = h.feed_type and w.pitch_type = h.pitch_type))
  select t.raw ->> 'pitcher_name' as pitcher, d.change, d.feed_type, d.pitch_type, count(*)::int as n
  from diff d join public.wpbl_pitch_tracking t using (activity_id)
  group by 1, 2, 3, 4 order by 1, 2, 3`

const client = new pg.Client({ connectionString: DB_URL, ssl: { rejectUnauthorized: false } })
await client.connect()
try {
  if (DRY_RUN) {
    const { rows } = await client.query(DIFF_SQL)
    if (!rows.length) console.log('Nothing to change.')
    for (const r of rows) console.log(`${r.change.padEnd(4)}  ${r.pitcher ?? '(unnamed)'}: ${r.feed_type} -> ${r.pitch_type} x${r.n}`)
  } else {
    const { rows: [{ changed }] } = await client.query('select public.wpbl_refresh_pitch_type_fixes() as changed')
    console.log(`${changed} pitch${changed === 1 ? '' : 'es'} changed type.`)
  }
} finally {
  await client.end()
}
