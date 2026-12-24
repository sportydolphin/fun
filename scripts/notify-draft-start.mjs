#!/usr/bin/env node
/**
 * notify-draft-start.mjs: the push that says the WPBL draft has started.
 *
 * One a season, to the readers with user_preferences.notify_wpbl_draft (the draft page's button and
 * Settings, "Draft start"). The owner sends it from /admin → Draft: wpbl_draft_alert_send records the
 * request and wakes this job (20261224080000_wpbl_draft_start_alert.sql). It does only what is asked
 * for in wpbl_draft_alert, so a stray run sends nothing.
 *
 * A RETRY REACHES ONLY WHO WAS MISSED. Each reader told is a row in wpbl_draft_alert_sent, written as
 * they are told; the alert is done (`announced_at`) once nobody is left.
 *
 * Usage:
 *   npm run draft-notify               # send what is owed
 *   npm run draft-notify -- --dry-run  # print it; send and mark nothing
 *
 * Credentials: SUPABASE_DB_URL; VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY.
 */
import { pathToFileURL } from 'node:url'
import pg from 'pg'
import { buildWpblDraftStart } from '../shared/notifications.js'
import { CLUB_CITIES, DRAFT_ORDER_2027, ROSTER_SEASON, tradedPicks } from '../src/wpbl/offseason2027.ts'

const OWNER_EMAIL = 'snichols246@gmail.com' // mirrors public.is_site_owner(), as check-admin-health does

/** The push itself: the team holding the first pick, after trades. */
export function draftStartPush(moves) {
  const first = DRAFT_ORDER_2027[0]
  const holder = tradedPicks(moves).find(p => p.round === 1 && p.original === first)?.holder ?? first
  return buildWpblDraftStart({ season: ROSTER_SEASON, firstTeam: CLUB_CITIES[holder] ?? holder })
}

/**
 * Everything owed, as a line per send. `push(subs, notification)` answers how many devices took it.
 * Throws when anyone was missed, after recording it, so the run goes red as well.
 */
export async function sendDraftAlerts(db, push, dryRun = false) {
  const { rows: [asked] } = await db.query('select * from public.wpbl_draft_alert where season = $1', [ROSTER_SEASON])
  const owed = (at, done) => !!at && (!done || done < at)
  const test = owed(asked?.test_requested_at, asked?.test_finished_at)
  const all = owed(asked?.requested_at, asked?.finished_at) && !asked.announced_at
  if (!test && !all) return ['nothing asked for']

  const { rows: moves } = await db.query('select * from public.wpbl_roster_moves where season = $1', [ROSTER_SEASON])
  // `pg` reads a date as a Date and a bigint as a string; the pick logic wants them the other way.
  const payload = draftStartPush(moves.map(m => ({ ...m, id: Number(m.id), announced_on: String(m.announced_on?.toISOString?.() ?? m.announced_on) })))
  const lines = []
  let missed = 0

  if (test) {
    const { rows: subs } = await db.query(
      `select s.endpoint, s.p256dh, s.auth from public.push_subscriptions s
         join auth.users u on u.id = s.user_id where lower(u.email) = lower($1)`, [OWNER_EMAIL])
    let note = `would push to ${subs.length} of your devices`
    if (!dryRun) {
      try { note = `Sent to ${await push(subs, payload)} of ${subs.length} devices` }
      catch (err) { note = `Not sent: ${err?.message ?? err}`; missed++ }
      await db.query('update public.wpbl_draft_alert set test_finished_at = clock_timestamp(), test_note = $2 where season = $1', [ROSTER_SEASON, note])
    }
    lines.push(`test: ${note}`)
  }

  if (all) {
    const { rows } = await db.query(
      `select s.user_id, s.endpoint, s.p256dh, s.auth from public.push_subscriptions s
         join public.user_preferences p on p.user_id = s.user_id
        where p.notify_wpbl_draft
          and not exists (select 1 from public.wpbl_draft_alert_sent t where t.season = $1 and t.user_id = s.user_id)`, [ROSTER_SEASON])
    const byUser = Map.groupBy(rows, r => r.user_id)
    if (dryRun) lines.push(`all: would tell ${byUser.size}`)
    else {
      let told = 0, failed = 0, why = ''
      for (const [userId, subs] of byUser) {
        try {
          if ((await push(subs, payload)) === 0) {
            // None took it: either every device was dropped (the push deletes those) or it failed.
            const { rows: left } = await db.query('select 1 from public.push_subscriptions where user_id = $1 limit 1', [userId])
            if (left.length) { failed++; continue }
          } else told++
          await db.query('insert into public.wpbl_draft_alert_sent (season, user_id) values ($1, $2) on conflict do nothing', [ROSTER_SEASON, userId])
        } catch (err) { failed++; why = ` (${err?.message ?? err})` }
      }
      const note = `Sent to ${told} ${told === 1 ? 'reader' : 'readers'}${failed ? `, ${failed} not reached${why}` : ''}`
      await db.query(
        `update public.wpbl_draft_alert set finished_at = clock_timestamp(), note = $2,
                announced_at = case when $3 then clock_timestamp() end where season = $1`, [ROSTER_SEASON, note, failed === 0])
      missed += failed
      lines.push(`all: ${note}`)
    }
  }
  if (missed) throw new Error(lines.join('; '))
  return lines
}

async function main() {
  // Here and not at the top: web-push is not needed to read the message above in a test.
  const { canPush, sendToSubs } = await import('./lib/push.mjs')
  if (!process.env.SUPABASE_DB_URL) throw new Error('Set SUPABASE_DB_URL (the connection string npm run migrate uses).')
  const db = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } })
  await db.connect()
  try {
    const push = async (subs, n) => {
      if (!canPush) throw new Error('no VAPID keys')
      return sendToSubs(subs, n, endpoint => db.query('delete from public.push_subscriptions where endpoint = $1', [endpoint]))
    }
    console.log((await sendDraftAlerts(db, push, process.argv.includes('--dry-run'))).join('; '))
  } finally {
    await db.end()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(err => {
    console.error(`❌  ${err?.message ?? err}`)
    process.exit(1)
  })
}
