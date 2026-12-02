/**
 * Web Push for the cron jobs: the VAPID setup, the wire payload and the send loop.
 *
 * WHY ONE COPY. Eight jobs push, and each carried its own copy of this loop, so a fix to one (the
 * 404/410 prune, the payload shape sw.js reads) reached the others only if someone remembered to
 * repeat it. Drift here is silent: a sender that stops pruning keeps pushing to dead endpoints, and
 * one that sends `icon` instead of `emoji` loses its emoji on every device.
 *
 * Both database clients use it: the jobs on supabase-js prune through `pruneVia(supabase)`, the
 * ones on `pg` pass their own delete.
 */

import webpush from 'web-push'

const VAPID_PUBLIC  = process.env.VAPID_PUBLIC_KEY ?? process.env.VITE_VAPID_PUBLIC_KEY ?? ''
const VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY ?? ''
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:support@sportydolphin.fun'

/** Whether both VAPID keys are set. A job that can run without pushing checks this. */
export const canPush = Boolean(VAPID_PUBLIC && VAPID_PRIVATE)

let configured = false
// Set on first use rather than on import: setVapidDetails throws on a malformed key, and a job that
// only sometimes pushes (the Instagram watcher) catches that around its push instead of dying at load.
function configure() {
  if (configured) return
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE)
  configured = true
}

/** For a job whose whole purpose is the push: no keys, or bad ones, stop it before any work. */
export function requireVapid(hint = '') {
  if (!canPush) {
    console.error(`❌  Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY${hint}`)
    process.exit(1)
  }
  configure()
}

/**
 * A shared-catalog notification (shared/notifications.js) as the Web Push wire payload. `id`
 * doubles as the push `tag`, so a resend replaces the earlier banner and the in-site bell knows it
 * for the same notification. The catalog's emoji travels as `emoji`: sw.js keeps `icon` for the
 * OS notification image.
 */
function toPushPayload(n) {
  return { id: n.id, type: n.type, title: n.title, body: n.body, url: n.url, emoji: n.icon, tag: n.tag ?? n.id }
}

/** The prune for a job on supabase-js. */
export const pruneVia = supabase => endpoint =>
  supabase.from('push_subscriptions').delete().eq('endpoint', endpoint)

/**
 * Send one catalog notification to these subscriptions ({ endpoint, p256dh, auth } rows); returns
 * how many took it. A 404 or 410 means the browser dropped the subscription, so `prune(endpoint)`
 * deletes the row; without that every later run pushes to it again.
 */
export async function sendToSubs(subs, notification, prune) {
  configure()
  const body = JSON.stringify(toPushPayload(notification))
  let sent = 0
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body)
      sent++
    } catch (err) {
      const code = err?.statusCode
      if (code === 404 || code === 410) {
        await prune(s.endpoint)
        console.log(`  🧹 Pruned expired subscription (${code})`)
      } else {
        console.warn(`  ⚠️  Push failed (${code ?? 'no status'}): ${err?.body ?? err?.message ?? err}`)
      }
    }
  }
  return sent
}

/** Push subscription rows grouped by user_id. */
export function subsByUser(rows) {
  const byUser = new Map()
  for (const row of rows ?? []) {
    if (!byUser.has(row.user_id)) byUser.set(row.user_id, [])
    byUser.get(row.user_id).push(row)
  }
  return byUser
}

/** A `--test` target: a user id as given, or the id of the account with that email. */
export async function resolveUserId(supabase, idOrEmail) {
  if (!idOrEmail.includes('@')) return idOrEmail
  const { data, error } = await supabase.auth.admin.listUsers({ perPage: 1000 })
  if (error) throw new Error(`listUsers failed: ${error.message}`)
  const match = data?.users?.find(u => (u.email ?? '').toLowerCase() === idOrEmail.toLowerCase())
  if (!match) throw new Error(`No user found with email ${idOrEmail}`)
  return match.id
}

/** A user's push subscriptions, for a `--test` send. */
export async function userSubs(supabase, userId) {
  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth')
    .eq('user_id', userId)
  if (error) throw new Error(error.message)
  return data ?? []
}
