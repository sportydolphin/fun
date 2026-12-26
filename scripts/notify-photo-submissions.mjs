#!/usr/bin/env node
/**
 * notify-photo-submissions.mjs: tell the owner a fan sent photos, and tell a fan the owner decided.
 * Also tells the owner a WPBL NOW writer sent a story for review (docs/NEWS_DESK.md): the same
 * owner-facing queue shape, woken by the same database nudge
 * (20261216054125_news_sources_draft_pool_tags_and_review_alerts.sql), so it rides here rather than
 * in a workflow of its own.
 *
 * And it keeps the WPBL NOW approval cards in Discord (lib/newsReviewCards.mjs) and posts every
 * comment to a private channel there (lib/newsCommentCards.mjs), on the same wake.
 *
 * WHY. Fan uploads (docs/FAN_UPLOADS.md) wait for the owner in /admin, and a queue nobody is told
 * about is a queue nobody opens; a fan who never hears back does not send a second batch. The
 * database wakes this job (20261113200000_photo_submission_notifications.sql) on every submission
 * and decision, and every ten minutes while anyone is still owed a notice.
 *
 * WHO HEARS WHAT.
 *   The owner: one push for the whole queue ("3 photos to review"), on one id, so each new one
 *   replaces the last on the lock screen.
 *   A fan: one push per run covering every decision since they were last told, so ten approvals in
 *   a row are one notice, not ten. Sent to every device they subscribed for any push: it answers
 *   something they did, so it has no preference of its own (shared/notifications.js).
 *   The bell shows both without this job (src/wpbl/notifications/photoSubmissions.ts).
 *
 * TOLD MEANS TRIED. A row is marked once a push was attempted, or when its reader has no device to
 * push to (the bell covers them). A run that could not push at all (no VAPID keys) marks nothing,
 * so the sweep tries again and the run goes red.
 *
 * Usage:
 *   npm run photo-notify               # send and mark
 *   npm run photo-notify -- --dry-run  # print who would hear what; send and mark nothing
 *
 * Credentials: SUPABASE_DB_URL; VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY; DISCORD_BOT_TOKEN +
 * DISCORD_NEWS_REVIEW_CHANNEL_ID once news_approvers has a row; DISCORD_NEWS_COMMENTS_CHANNEL_ID, or
 * comments go to the review channel.
 */
import pg from 'pg'
import { buildPhotosWaiting, buildPhotoDecided, buildNewsReview } from '../shared/notifications.js'
import { canPush, sendToSubs } from './lib/push.mjs'
import { discordBot } from './lib/discord.mjs'
import { syncNewsReview } from './lib/newsReviewCards.mjs'
import { syncNewsComments } from './lib/newsCommentCards.mjs'

const OWNER_EMAIL = 'snichols246@gmail.com' // mirrors public.is_site_owner(), as check-admin-health does
const HEARTBEAT_JOB = 'wpbl-photo-submissions'
const DRY_RUN = process.argv.includes('--dry-run')

const DB_URL = process.env.SUPABASE_DB_URL ?? ''

if (!DB_URL) {
  console.error('❌  Set SUPABASE_DB_URL (the connection string npm run migrate uses).')
  process.exit(1)
}
const db = new pg.Client({ connectionString: DB_URL, ssl: { rejectUnauthorized: false } })

/** Push one notification to these subscriptions; returns how many took it. Prunes expired ones. */
const push = (subs, n) =>
  sendToSubs(subs, n, endpoint => db.query('delete from public.push_subscriptions where endpoint = $1', [endpoint]))

async function recordHeartbeat(ok, detail) {
  try {
    await db.query(
      `insert into public.cron_heartbeats (job, ran_at, ok, detail, updated_at) values ($1, now(), $2, $3, now())
       on conflict (job) do update set ran_at = now(), ok = $2, detail = $3, updated_at = now()`,
      [HEARTBEAT_JOB, ok, detail],
    )
  } catch (err) {
    // A heartbeat that fails to record must not turn a clean run red (shared/heartbeat.js).
    console.error(`  heartbeat write failed (non-fatal): ${err.message}`)
  }
}

async function notifyOwner() {
  const { rows: fresh } = await db.query(
    `select id from public.wpbl_photo_submissions where status = 'pending' and owner_notified_at is null`)
  if (fresh.length === 0) return 'owner: nothing new'
  // The owner's own uploads are left out, as the bell's twin leaves them out: the same count and
  // the same newest photo give the push and the bell row one id, so they collapse into one line.
  const { rows: [{ n, newest }] } = await db.query(
    `select count(*)::int as n, (array_agg(s.id::text order by s.created_at desc))[1] as newest
       from public.wpbl_photo_submissions s join auth.users u on u.id = s.user_id
      where s.status = 'pending' and lower(u.email) <> lower($1)`, [OWNER_EMAIL])
  if (n === 0) {
    await db.query(`update public.wpbl_photo_submissions set owner_notified_at = now() where id = any($1::uuid[])`,
      [fresh.map(r => r.id)])
    return "owner: only the owner's own uploads are new"
  }
  const payload = buildPhotosWaiting({ count: n, newestId: newest })
  console.log(`📷 Owner: ${payload.title} (${fresh.length} new)`)
  if (DRY_RUN) return `owner: would push "${payload.title}"`

  const { rows: subs } = await db.query(
    `select s.endpoint, s.p256dh, s.auth from public.push_subscriptions s
       join auth.users u on u.id = s.user_id where lower(u.email) = lower($1)`, [OWNER_EMAIL])
  if (subs.length > 0 && !canPush) throw new Error('no VAPID keys, so nothing was sent; marking nothing')
  const sent = subs.length > 0 ? await push(subs, payload) : 0
  await db.query(`update public.wpbl_photo_submissions set owner_notified_at = now() where id = any($1::uuid[])`,
    [fresh.map(r => r.id)])
  return `owner: ${fresh.length} new, pushed to ${sent} of ${subs.length} device(s)`
}

/** The owner's devices, for the two owner-facing queues. */
const ownerSubs = async () => (await db.query(
  `select s.endpoint, s.p256dh, s.auth from public.push_subscriptions s
     join auth.users u on u.id = s.user_id where lower(u.email) = lower($1)`, [OWNER_EMAIL])).rows

async function notifyNewsReview() {
  const { rows: fresh } = await db.query(
    `select id from public.news_posts where status = 'review' and owner_notified_at is null`)
  if (fresh.length === 0) return 'news: nothing new'
  // The owner's own stories are left out, as the bell's twin leaves them out, so the push and the
  // bell row share one id and collapse into one line.
  const { rows: queue } = await db.query(
    `select p.id::text, p.title from public.news_posts p join auth.users u on u.id = p.author_id
      where p.status = 'review' and lower(u.email) <> lower($1) order by p.updated_at desc`, [OWNER_EMAIL])
  const markTold = () => db.query(`update public.news_posts set owner_notified_at = now() where id = any($1::uuid[])`,
    [fresh.map(r => r.id)])
  if (queue.length === 0) {
    await markTold()
    return "news: only the owner's own stories are new"
  }
  const payload = buildNewsReview({ count: queue.length, newestId: queue[0].id, title: queue[0].title })
  console.log(`📰 Owner: ${payload.title} (${fresh.length} new)`)
  if (DRY_RUN) return `news: would push "${payload.title}"`
  const subs = await ownerSubs()
  if (subs.length > 0 && !canPush) throw new Error('no VAPID keys, so nothing was sent; marking nothing')
  const sent = subs.length > 0 ? await push(subs, payload) : 0
  await markTold()
  return `news: ${fresh.length} new, pushed to ${sent} of ${subs.length} device(s)`
}

async function notifyFans() {
  // A week back at most: a notice about a decision older than that is noise, not news.
  const { rows } = await db.query(
    `select id, user_id, status, reject_reason from public.wpbl_photo_submissions
      where status in ('approved', 'rejected') and fan_notified_at is null
        and decided_at > now() - interval '7 days'
      order by decided_at`)
  if (rows.length === 0) return 'fans: nothing new'

  const byUser = new Map()
  for (const r of rows) byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r])
  let pushed = 0
  for (const [userId, list] of byUser) {
    const published = list.filter(r => r.status === 'approved').length
    const declined = list.length - published
    const payload = buildPhotoDecided({
      key: `batch:${list[list.length - 1].id}`, published, declined,
      reason: list.length === 1 ? list[0].reject_reason : null,
    })
    console.log(`📷 Fan ${userId.slice(0, 8)}…: ${payload.title}`)
    if (DRY_RUN) continue
    const { rows: subs } = await db.query(
      'select endpoint, p256dh, auth from public.push_subscriptions where user_id = $1', [userId])
    if (subs.length > 0 && !canPush) throw new Error('no VAPID keys, so nothing was sent; marking nothing')
    if (subs.length > 0 && (await push(subs, payload)) > 0) pushed++
    await db.query(`update public.wpbl_photo_submissions set fan_notified_at = now() where id = any($1::uuid[])`,
      [list.map(r => r.id)])
  }
  return DRY_RUN ? `fans: would tell ${byUser.size}` : `fans: told ${byUser.size}, ${pushed} by push`
}

async function main() {
  await db.connect()
  try {
    // Each on its own: a push that fails must not hold a story's card back, nor Discord a fan's push.
    const token = process.env.DISCORD_BOT_TOKEN
    const done = []
    const failed = []
    const bot = token ? discordBot(token) : null
    const reviewChannel = process.env.DISCORD_NEWS_REVIEW_CHANNEL_ID
    for (const step of [notifyOwner, notifyFans, notifyNewsReview,
      () => syncNewsReview({ db, bot, channelId: reviewChannel, dryRun: DRY_RUN }),
      // Without a channel of their own, comments go where the same people already look.
      () => syncNewsComments({ db, bot, channelId: process.env.DISCORD_NEWS_COMMENTS_CHANNEL_ID || reviewChannel, dryRun: DRY_RUN }),
    ]) {
      try { done.push(await step()) } catch (err) { failed.push(String(err?.message ?? err)) }
    }
    console.log(done.join('; '))
    if (failed.length > 0) throw new Error(failed.join('; '))
    if (!DRY_RUN) await recordHeartbeat(true, done.join('; '))
  } catch (err) {
    if (!DRY_RUN) await recordHeartbeat(false, String(err?.message ?? err).slice(0, 500))
    throw err
  } finally {
    await db.end()
  }
}

main().catch(err => {
  console.error(`❌  ${err?.message ?? err}`)
  process.exit(1)
})
