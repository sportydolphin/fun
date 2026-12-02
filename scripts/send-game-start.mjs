#!/usr/bin/env node
/**
 * send-game-start.mjs: "your team's game is about to start" Web Push.
 *
 * The push twin of the in-site game-start source (src/mlb/notifications/
 * gameStart.ts): same catalog builder, same id, so a user who gets the push and
 * then opens the site sees one notification, not two.
 *
 * For every user who has opted into game-start reminders (user_preferences
 * .notify_game_start) and set a followed team, it finds that team's next game
 * today and, once first pitch is within the user's lead window, sends one push.
 * A row in game_start_sent keeps each reminder to exactly one delivery, so this
 * is safe to run every few minutes from cron.
 *
 * Usage (local):
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *   VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com \
 *   node scripts/send-game-start.mjs
 *
 *   # Send a one-off TEST game-start push to a single user (ignores timing):
 *   node scripts/send-game-start.mjs --test <user-id-or-email>
 *
 * Required env vars: same as scripts/send-reminders.mjs.
 *
 * Prerequisites (run once): scripts/add_game_start_prefs.sql,
 * scripts/create_game_start_sent.sql.
 */

import { createClient } from '@supabase/supabase-js'
import ws from 'ws'
import { buildGameStart, DEFAULT_GAME_START_LEAD_MIN } from '../shared/notifications.js'
import { requireVapid, sendToSubs, pruneVia, subsByUser, resolveUserId, userSubs } from './lib/push.mjs'

// ─── Setup ────────────────────────────────────────────────────────────────────

const SUPABASE_URL  = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? ''
const SERVICE_KEY   = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''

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

// A little grace so a game that just started (or a cron pass that lands a couple
// minutes late) still fires rather than being silently skipped.
const START_GRACE_MIN = 3

// ─── Helpers ──────────────────────────────────────────────────────────────────

function todayStr() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Regular season plus every postseason round. `gameType=R` alone would have silenced this job for all of
// October; see SCHEDULE_GAME_TYPES in src/mlb/gameStatus.ts, which this copies (Node cannot
// import the TypeScript).
const SCHEDULE_GAME_TYPES = 'R,F,D,L,W'

/** teamId → that team's games today, each with { gamePk, startMs, state, matchup, teamName }. */
async function fetchTeamGames(date) {
  const res = await fetch(
    `https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=${date}&gameType=${SCHEDULE_GAME_TYPES}`
  )
  const d = await res.json()
  const byTeam = new Map()
  const add = (teamId, game) => {
    if (!byTeam.has(teamId)) byTeam.set(teamId, [])
    byTeam.get(teamId).push(game)
  }
  for (const dateObj of d.dates ?? []) {
    for (const g of dateObj.games ?? []) {
      // A postseason game whose time is not set yet carries a placeholder gameDate
      // (07:33Z); startTimeTBD is the only thing that says so. Never push against it.
      if (!g.gameDate || g.status?.startTimeTBD) continue
      const home = g.teams?.home?.team
      const away = g.teams?.away?.team
      const base = {
        gamePk:  Number(g.gamePk),
        startMs: new Date(g.gameDate).getTime(),
        state:   g.status?.abstractGameState ?? 'Preview',
        matchup: `${away?.name ?? '???'} @ ${home?.name ?? '???'}`,
      }
      if (home?.id) add(Number(home.id), { ...base, teamName: home.name })
      if (away?.id) add(Number(away.id), { ...base, teamName: away.name })
    }
  }
  // Earliest first, so "next game" is just the first non-final one.
  for (const list of byTeam.values()) list.sort((a, b) => a.startMs - b.startMs)
  return byTeam
}

// ─── Test mode ────────────────────────────────────────────────────────────────

async function runTest(idOrEmail) {
  const userId = await resolveUserId(supabase, idOrEmail)
  const subs = await userSubs(supabase, userId)
  if (subs.length === 0) {
    console.log(`No subscriptions found for user ${userId}. Enable notifications in the app first.`)
    return
  }
  const sent = await sendToSubs(subs, buildGameStart({
    gamePk: 0, teamName: 'Reds', matchup: 'Cubs @ Reds', minutesToStart: 5,
  }), prune)
  console.log(`✅ Test game-start push sent to ${sent}/${subs.length} device(s).`)
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const testFlagIdx = process.argv.indexOf('--test')
  if (testFlagIdx !== -1) {
    const who = process.argv[testFlagIdx + 1]
    if (!who) { console.error('Usage: node scripts/send-game-start.mjs --test <user-id-or-email>'); process.exit(1) }
    await runTest(who)
    return
  }

  const date = todayStr()
  console.log(`\n⏰ Game-start reminders: ${date}\n`)

  // 1. All opted-in subscriptions, grouped by user.
  const { data: subsRows, error: subsErr } = await supabase
    .from('push_subscriptions')
    .select('user_id, endpoint, p256dh, auth')
  if (subsErr) throw new Error(`Loading subscriptions failed: ${subsErr.message}`)
  if (!subsRows || subsRows.length === 0) { console.log('  No push subscriptions yet, exiting.'); return }

  const subsOf = subsByUser(subsRows)

  // 2. Preferences for those users: who opted in, their team, their lead time.
  const userIds = [...subsOf.keys()]
  const { data: prefRows, error: prefErr } = await supabase
    .from('user_preferences')
    .select('user_id, followed_team_id, notify_game_start, game_start_lead_min')
    .in('user_id', userIds)
  if (prefErr) throw new Error(`Loading preferences failed: ${prefErr.message}`)

  const candidates = (prefRows ?? []).filter(p => p.notify_game_start && p.followed_team_id != null)
  if (candidates.length === 0) { console.log('  No users opted into game-start reminders, exiting.'); return }

  // 3. Which reminders already went out today, so we send each exactly once.
  const { data: sentRows, error: sentErr } = await supabase
    .from('game_start_sent')
    .select('user_id, game_pk')
    .eq('game_date', date)
  if (sentErr) {
    console.error('  ❌  Could not read game_start_sent. Run scripts/create_game_start_sent.sql first.')
    throw new Error(sentErr.message)
  }
  const alreadySent = new Set((sentRows ?? []).map(r => `${r.user_id}:${r.game_pk}`))

  // 4. Today's games, keyed by team.
  const teamGames = await fetchTeamGames(date)
  const now = Date.now()

  // 5. Fire for each candidate whose team's next game is inside their window.
  let notified = 0
  for (const pref of candidates) {
    const games = teamGames.get(Number(pref.followed_team_id)) ?? []
    const game  = games.find(g => g.state !== 'Final')
    if (!game) continue

    const minutesToStart = (game.startMs - now) / 60_000
    const leadMin = Number.isFinite(pref.game_start_lead_min) && pref.game_start_lead_min > 0
      ? pref.game_start_lead_min : DEFAULT_GAME_START_LEAD_MIN
    if (minutesToStart > leadMin || minutesToStart < -START_GRACE_MIN) continue
    if (alreadySent.has(`${pref.user_id}:${game.gamePk}`)) continue

    const sent = await sendToSubs(subsOf.get(pref.user_id), buildGameStart({
      gamePk:         game.gamePk,
      teamName:       game.teamName,
      matchup:        game.matchup,
      minutesToStart,
    }), prune)
    if (sent > 0) {
      // Record before moving on so a mid-run crash can't double-send on retry.
      await supabase.from('game_start_sent').insert({
        user_id: pref.user_id, game_pk: game.gamePk, game_date: date,
      })
      notified++
    }
  }

  console.log(`\n✅ Reminded ${notified} user(s).\n`)
}

main().catch(err => { console.error('Fatal:', err); process.exit(1) })
