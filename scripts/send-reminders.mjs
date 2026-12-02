#!/usr/bin/env node
/**
 * send-reminders.mjs: Daily "make your picks" Web Push reminder.
 *
 * Finds users who have EXPLICITLY opted into pick reminders
 * (user_preferences.notify_pick_reminders) and haven't finished predicting today's games,
 * and sends each of their devices a nudge.
 *
 * The opt-in is a preference, never the mere existence of a push_subscriptions row: a
 * subscription is a device registration that anything needing to send a push will create,
 * including the WPBL game-start bell, so treating it as consent signed WPBL fans up for
 * daily MLB predictions prompts they never asked for.
 * Meant to run once a day from a GitHub Action, comfortably before first pitch.
 *
 * Usage (local):
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *   VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com \
 *   node scripts/send-reminders.mjs
 *
 *   # Send a one-off test push to a single user (ignores pick state):
 *   node scripts/send-reminders.mjs --test <user-id>
 *
 * Required env vars:
 *   SUPABASE_URL:                project URL (or VITE_SUPABASE_URL as fallback)
 *   SUPABASE_SERVICE_ROLE_KEY:   service role key (NEVER the anon key)
 *   VAPID_PUBLIC_KEY:            VAPID public key (same one shipped as VITE_VAPID_PUBLIC_KEY)
 *   VAPID_PRIVATE_KEY:           VAPID private key (keep secret)
 *   VAPID_SUBJECT:               a mailto: or https: contact URL (optional; defaults to a mailto)
 */

import { createClient } from '@supabase/supabase-js'
import ws from 'ws'
import { buildPicksReady } from '../shared/notifications.js'
import { requireVapid, sendToSubs, pruneVia, subsByUser, resolveUserId, userSubs } from './lib/push.mjs'

// ─── Setup ────────────────────────────────────────────────────────────────────

const SUPABASE_URL   = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? ''
const SERVICE_KEY    = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('❌  Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before running')
  process.exit(1)
}
requireVapid(' before running')

const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
  realtime: { transport: ws },
})
const prune = pruneVia(supabase)

// ─── Helpers ──────────────────────────────────────────────────────────────────

// Regular season plus every postseason round. `gameType=R` alone would have silenced this job for all of
// October; see SCHEDULE_GAME_TYPES in src/mlb/gameStatus.ts, which this copies (Node cannot
// import the TypeScript).
const SCHEDULE_GAME_TYPES = 'R,F,D,L,W'

function todayStr() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** gamePks of today's not-yet-started games (the ones still pickable). */
async function fetchPreviewGamePks(date) {
  const res = await fetch(
    `https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=${date}&gameType=${SCHEDULE_GAME_TYPES}` +
    `&fields=dates,games,gamePk,status,abstractGameState`
  )
  const d = await res.json()
  const pks = []
  for (const dateObj of d.dates ?? []) {
    for (const g of dateObj.games ?? []) {
      if ((g.status?.abstractGameState ?? 'Preview') === 'Preview') pks.push(Number(g.gamePk))
    }
  }
  return pks
}

// ─── Test mode ──────────────────────────────────────────────────────────────

async function runTest(idOrEmail) {
  const userId = await resolveUserId(supabase, idOrEmail)
  const subs = await userSubs(supabase, userId)
  if (subs.length === 0) {
    console.log(`No subscriptions found for user ${userId}. Enable notifications in the app first.`)
    return
  }
  const sent = await sendToSubs(subs, {
    id:    'mlb-test',
    type:  'test',
    icon:  '⚾',
    title: 'Test notification',
    body:  'Push notifications are working. You’re all set!',
    url:   '/mlb?view=home',
  }, prune)
  console.log(`✅ Test sent to ${sent}/${subs.length} device(s).`)
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const testFlagIdx = process.argv.indexOf('--test')
  if (testFlagIdx !== -1) {
    const userId = process.argv[testFlagIdx + 1]
    if (!userId) { console.error('Usage: node scripts/send-reminders.mjs --test <user-id>'); process.exit(1) }
    await runTest(userId)
    return
  }

  const date = todayStr()
  console.log(`\n🔔 Pick reminders: ${date}\n`)

  // 1. Which of today's games are still pickable?
  const previewPks = await fetchPreviewGamePks(date)
  console.log(`  ${previewPks.length} game(s) still open for picks`)
  if (previewPks.length === 0) {
    console.log('  Nothing to remind about today, exiting.')
    return
  }
  const previewSet = new Set(previewPks)

  // 2. All opted-in subscriptions, grouped by user.
  const { data: subsRows, error: subsErr } = await supabase
    .from('push_subscriptions')
    .select('user_id, endpoint, p256dh, auth')
  if (subsErr) throw new Error(`Loading subscriptions failed: ${subsErr.message}`)
  if (!subsRows || subsRows.length === 0) {
    console.log('  No push subscriptions yet, exiting.')
    return
  }
  const subsOf = subsByUser(subsRows)
  console.log(`  ${subsOf.size} subscribed user(s), ${subsRows.length} device(s)`)

  // 2b. Consent. A push subscription is a device registration, not a request to hear about
  // predictions: anything that needs to deliver a push creates one, including the WPBL
  // game-start bell, which is how fans who have never made a pick ended up being nudged
  // daily to make them. Only users who explicitly turned pick reminders on are eligible.
  const { data: prefRows, error: prefErr } = await supabase
    .from('user_preferences')
    .select('user_id, notify_pick_reminders')
    .in('user_id', [...subsOf.keys()])
  if (prefErr) throw new Error(`Loading notification preferences failed: ${prefErr.message}`)
  const optedIn = new Set((prefRows ?? []).filter(p => p.notify_pick_reminders).map(p => p.user_id))
  // Absent row = never opted in. Default off, deliberately: silence is not consent.
  for (const userId of [...subsOf.keys()]) {
    if (!optedIn.has(userId)) subsOf.delete(userId)
  }
  console.log(`  ${subsOf.size} opted into pick reminders`)
  if (subsOf.size === 0) {
    console.log('  Nobody opted in, exiting.')
    return
  }

  // 3. Today's picks for exactly those users, so we can compute who's behind.
  const userIds = [...subsOf.keys()]
  const { data: predRows, error: predErr } = await supabase
    .from('game_predictions')
    .select('user_id, game_pk')
    .eq('game_date', date)
    .in('user_id', userIds)
  if (predErr) throw new Error(`Loading predictions failed: ${predErr.message}`)

  const pickedByUser = new Map()
  for (const row of predRows ?? []) {
    if (!pickedByUser.has(row.user_id)) pickedByUser.set(row.user_id, new Set())
    pickedByUser.get(row.user_id).add(Number(row.game_pk))
  }

  // 4. Nudge each user with at least one unpicked open game.
  let notified = 0
  for (const [userId, subs] of subsOf) {
    const picked = pickedByUser.get(userId) ?? new Set()
    let remaining = 0
    for (const pk of previewSet) if (!picked.has(pk)) remaining++
    if (remaining === 0) continue

    // Same builder the in-site bell uses, so the push and the bell entry are
    // the same notification rather than two near-duplicates.
    const sent = await sendToSubs(subs, buildPicksReady({ date, remaining, total: previewSet.size }), prune)
    if (sent > 0) notified++
  }

  console.log(`\n✅ Reminded ${notified} user(s).\n`)
}

main().catch(err => { console.error('Fatal:', err); process.exit(1) })
