/**
 * Watches the league's Instagram and the four teams' for 2027 re-signings, records every post,
 * and sends each re-signing to Discord once.
 *
 * WHY INSTAGRAM. The league announces re-signings there and nowhere else: the feed has no
 * transactions endpoint, and there is no press release. The first two (Ashton Lansdell, Nov 10,
 * and Alexia Jorge, Nov 11, 2026) were posted by the TEAM accounts, not wpbl_official, which is
 * why all five are read. A collab post shows on both grids but the API lists it only under the
 * account that made it.
 *
 * HOW. Meta's Business Discovery API: a professional Instagram account we own may read the
 * public posts of any other professional account. One call per account per run. It needs a
 * user token from our "wpbl watcher" Meta app with instagram_basic, instagram_manage_insights,
 * pages_read_engagement and pages_show_list; without instagram_manage_insights every call
 * answers "(#10) Application does not have permission", which reads like an app-review problem
 * and is not one. Stories are not in any API, so a re-signing posted only as a story is missed.
 *
 * THE TOKEN LAPSES. A long-lived user token says "expires never", but Meta withdraws its data
 * access 90 days after the owner last approved the app (data_access_expires_at). The run reads
 * that date every time and warns in Discord, once a day, from a week before. The fix is to
 * generate a new token in the Graph API Explorer, extend it, and replace META_ACCESS_TOKEN.
 *
 * WHAT COUNTS AS A RE-SIGNING. Re-signing wording AND a rostered player's full name. Wording
 * alone is not enough: the league's "Who do you hope to see re-signed??" has it and names
 * nobody. A name alone is not enough either: every birthday post has one. Banana Ball signings
 * ("signed with the Party Animals for 2027") are a different league and are refused outright.
 * Every post is stored either way (kind 'other'), so a matcher that missed one can be fixed and
 * re-run over the rows instead of a feed that only serves the latest posts.
 *
 * IT WRITES THE ROSTERS. A re-signing goes into wpbl_roster_moves, which Home's rosters card and
 * the rosters page read, so it is on the site within the edge cache's slow window. Until Nov 11,
 * 2026 those rows were entered by hand from /admin, and that path stays: anything the rules in
 * plannedMoves refuse is announced with the reason, for a person to record or ignore, and a wrong
 * row is deleted from /admin the same way.
 *
 * TRADES ARE FLAGGED, NEVER RECORDED. A trade post ('trade') names who moved but not reliably in
 * which direction or for what, and a wrong trade row moves a player between teams on the site. So
 * it goes to Discord once (one ping per trade, though the league and both teams post it) for a
 * person to record from /admin. Once recorded, the run pushes it to readers: the browser cannot
 * send a push, so every traded row with no `pushed_at` is sent here and stamped.
 *
 * IT RECORDS THE LEAGUE AWARDS. The league reveals its awards one a day on wpbl_official ("Meggie
 * Meidlinger is the WPBL Pitcher of the Year", Dec 8, 2026), and the feed carries none. A reveal
 * ('award') writes the winner into wpbl_league_award_winners, which Home's awards card and each
 * winner's player page read, so a reveal no longer waits for someone to pick it from /admin. It
 * never overwrites a winner already there; anything plannedAward refuses is announced with the
 * reason, for a person to pick by hand.
 *
 * EVERY POST GOES TO THE HIGHLIGHTS CHANNEL. Every new photo, carousel and reel from all five
 * accounts, merch aside, is posted once to DISCORD_HIGHLIGHTS_WEBHOOK_URL and stamped in
 * discord_posted_at, as the team's name, the whole caption, a link to the post on Instagram, and the
 * same post through kkinstagram (embedLink), which is what Discord previews. A slideshow is the
 * exception: its slides are uploaded to the message, since a link preview shows only one of them.
 *
 * Usage:
 *   npm run instagram-watch                 # read, record, announce what is due
 *   npm run instagram-watch -- --dry-run    # read and classify; writes nothing, posts nothing
 *   npm run instagram-watch -- --test-post  # post a sample to the webhook, then stop
 *
 * Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, META_ACCESS_TOKEN, META_IG_USER_ID
 * (our own professional account's Instagram id, the 17-digit one starting 1784, not the
 * Facebook Page's id).
 *   DISCORD_RESIGN_WEBHOOK_URL  where re-signings go. Falls back to DISCORD_ALERTS_WEBHOOK_URL
 *                               so the job is useful before its own channel exists.
 *   DISCORD_RESIGN_MENTION      optional user or role mention, e.g. "<@123…>".
 *   DISCORD_HIGHLIGHTS_WEBHOOK_URL  where every post goes. Unset: no reels, nothing else changes.
 *   VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT  for the readers' re-signing push.
 *                               Without them the move is still recorded and announced; only
 *                               the push is skipped, and the run says so.
 */

import { createClient } from '@supabase/supabase-js'
// supabase-js builds a realtime client even though nothing here subscribes, and needs `ws`
// handed to it outside a browser. Same line, same reason, as the sibling cron scripts.
import ws from 'ws'
import { pathToFileURL } from 'node:url'
import { runWithHeartbeat } from '../shared/heartbeat.js'
import { buildWpblResign, buildWpblTrade } from '../shared/notifications.js'
import { canPush, sendToSubs, pruneVia } from './lib/push.mjs'
import { discordFetch } from './lib/discord.mjs'
// The league's own 2026 rosters and the window, from the module the rosters page draws with.
// Imported, not copied: a re-signing the watcher records and the page then ignores (a player
// it thinks is on another team) would be a row on the site that shows nowhere. Node 24 strips
// the types itself; the module has no runtime imports, so nothing else comes with it.
import {
  ROSTERS_2026, ROSTER_SEASON, MAX_RESIGNED, CLUB_CITIES, club2026, inResignAnnouncements, rosterBoards, transactions, pickLabel,
} from '../src/wpbl/offseason2027.ts'
// The awards, their titles and reveal days, from the module Home and /wpbl/awards draw with, for
// the same reason: a winner recorded under an id that file does not list is a row nobody sees.
import { LEAGUE_AWARDS, LEAGUE_AWARDS_SEASON } from '../src/wpbl/leagueAwards.ts'

// Run only when invoked directly; the tests import the matcher and the message builder.
const IS_ENTRYPOINT = process.argv[1] != null
  && import.meta.url === pathToFileURL(process.argv[1]).href

// ─── Config ─────────────────────────────────────────────────────────────────

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? ''
const args = new Set(process.argv.slice(2))
const DRY_RUN = args.has('--dry-run')
const TEST_POST = args.has('--test-post')

// A dry run only reads wpbl_players, which every visitor can read, so it falls back to the
// anon key and works from a laptop whose .env has no service-role key.
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
  || (DRY_RUN ? process.env.VITE_SUPABASE_ANON_KEY : '') || ''
const TOKEN = (process.env.META_ACCESS_TOKEN ?? '').trim()
const IG_USER_ID = (process.env.META_IG_USER_ID ?? '').trim()
const WEBHOOK = (process.env.DISCORD_RESIGN_WEBHOOK_URL || process.env.DISCORD_ALERTS_WEBHOOK_URL || '').trim()
const MENTION = (process.env.DISCORD_RESIGN_MENTION ?? '').trim()
// The highlights channel, beside the YouTube game reels. Unset: no posts there, and the rest of
// the run is unaffected.
const HIGHLIGHTS_WEBHOOK = (process.env.DISCORD_HIGHLIGHTS_WEBHOOK_URL ?? '').trim()

// Pinned rather than "latest": Meta retires a version two years after release and changes
// field behavior between them, and a silent change in what business_discovery returns is the
// one failure this job could not notice by itself.
const GRAPH = 'https://graph.facebook.com/v27.0'

/**
 * Whose posts are read, and which team each one speaks for. The handles were found by asking
 * Business Discovery directly (Nov 11, 2026); `thelaqueens` is an unrelated account with
 * sixteen followers, which is why a guessed handle is never good enough here.
 */
export const ACCOUNTS = [
  { handle: 'wpbl_official', team_id: null },
  { handle: 'wpbl_hunters', team_id: 'BOS' },
  { handle: 'wpbl_queens', team_id: 'LA' },
  { handle: 'wpbl_heights', team_id: 'NY' },
  { handle: 'wpbl_firebells', team_id: 'SF' },
]

// Copied from src/wpbl/constants.ts rather than imported: that module pulls in logo images
// and is client code. Four names that have not changed since July.
export const TEAM_NAMES = {
  BOS: 'Boston Hunters', LA: 'Los Angeles Queens', NY: 'New York Heights', SF: 'San Francisco Firebells',
}

// Twenty-five per account per run. Runs are fifteen minutes apart and the busiest account
// posts a few times a day, so this is the whole gap with room for a day of missed runs.
const PER_ACCOUNT = 25

// A re-signing older than this is recorded but never announced. Seven days covers the whole
// first run (which reads back past both Nov 10 and 11) without replaying a stale backlog if
// the job is ever re-pointed at a new account.
const STALE_DAYS = 7

// Six hours blind before saying so, the same threshold as the mention and shop watchers.
const ERROR_QUIET_HOURS = 6

// Warn about the token this long before its data access lapses, and no oftener than this.
const TOKEN_WARN_DAYS = 7
const TOKEN_WARN_EVERY_HOURS = 20

const FETCH_TIMEOUT_MS = 20_000
// Ten photos up to Discord in one request.
const UPLOAD_TIMEOUT_MS = 60_000

const supabase = SUPABASE_URL && SERVICE_KEY
  ? createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false },
    realtime: { transport: ws },
  })
  : null

export const hoursSince = (iso, now = Date.now()) =>
  iso ? (now - new Date(iso).getTime()) / 3_600_000 : Infinity

// ─── Matching ───────────────────────────────────────────────────────────────

/**
 * Lowercase, accents off, and everything that is not a letter or digit removed. A caption
 * tags a player by handle ("Captain ashtonlansdell is running it back") as often as by name,
 * and the folded handle and folded name are the same string.
 */
export const fold = (s) => String(s ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]/g, '')

// Each tested on the caption with curly apostrophes straightened and case folded.
const RESIGN_WORDING = [
  /\bre-?sign(ed|ing|s)?\b/,
  /\brunning it back\b/,
  /\b(is|are|will be) (back|returning)\b/,
  /\breturns? (to|with|for)\b/,
  // "Kylee Lahners will remain with the New York Heights in 2027" (Nov 16, 2026) said nothing
  // else, and sat in the table as 'other' until this line.
  /\b(remains?|remaining|stays?|staying) with\b/,
  // "Ticara Geldenhuis is staying in the nest in 2027" (Nov 18, 2026) missed the line above.
  // "Staying in" alone would read "staying in Australia this winter" as a signing, so the
  // sentence must also name the season. A bare "back" is no help: "They're back" opens the
  // jersey posts, and one of those names a player.
  /\b(remains?|remaining|stays?|staying) in\b[^.!?]*\b2027\b/,
  // "Ayuri Shimano will bring her power, speed, and versatility back to LA in 2027" (Nov 18,
  // 2026). Same guard as above: "back to basics" and "back in stock" never name the season.
  /\bback (to|with|in)\b[^.!?]*\b2027\b/,
]

// A trade, in the words the league and the teams used for the first one (Nov 21, 2026): "We have
// traded ...", "agreed to trade ...", "In exchange for ...". Checked BEFORE the re-signing wording,
// since the league's post said "Prior to the close of the Exclusive Player Re-signing Window".
// "Trade" alone is not enough: "trading cards" and "trade show" are merch posts.
const TRADE_WORDING = [
  /\btraded\b/,
  /\bagreed? to trade\b/,
  /\btrade (with|for|to|of)\b/,
  /\bin exchange for\b/,
  /\bacquired?\b/,
]

// A different league's contracts, announced by the same accounts in the same words
// ("Denae is returning to Bananaland!"). Refused whatever else the caption says.
const NOT_OURS = /\bbanana ?(ball|land)|bananaland|world tour\b/

/** Lowercase, accents off, every run of other characters one space, padded so a name can be
 *  looked for as whole words: " jua park " is in " ... jua park will return ... ". */
const words = (s) => ` ${String(s ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `

/**
 * Builds the name index once per run: folded full name to the players who carry it. A name
 * shorter than eight folded letters could sit inside a longer word of the folded caption
 * ("moli" in "among lions"), so those go in `short` instead and match only as whole words, as
 * written or as the handle. Dropping them outright missed "Jua Park will return to the San
 * Francisco Firebells in 2027" (Nov 20, 2026).
 */
export function playerIndex(players) {
  const byName = new Map()
  const short = new Map()
  for (const p of players) {
    const key = fold(p.name)
    if (!key) continue
    const home = key.length < 8 ? short : byName
    const entry = home.get(key) ?? { name: p.name, ids: [], spaced: words(p.name).trim() }
    entry.ids.push(p.id)
    home.set(key, entry)
  }
  // One id per name. wpbl_players can hold two rows for one person until they are merged, and
  // the one on the league's 2026 list is the one the rosters page knows.
  for (const entry of [...byName.values(), ...short.values()]) {
    entry.id = entry.ids.find(id => ROSTER_IDS.has(id)) ?? entry.ids[0]
  }
  byName.short = short
  // Short first names. "Val Perez will be back at it with the Heights in 2027" (Nov 19, 2026)
  // named Valerie Perez and matched nothing. Every first-name prefix of three letters or more is
  // a key too, unless two people share it: a nickname that could be either is no name at all.
  const nick = new Map()
  for (const [full, entry] of byName) {
    const parts = String(entry.name).trim().split(/\s+/)
    if (parts.length < 2) continue
    const first = fold(parts[0])
    const rest = fold(parts.slice(1).join(''))
    for (let n = 3; n < first.length; n++) {
      const key = first.slice(0, n) + rest
      if (key.length < 8 || byName.has(key)) continue
      const seen = nick.get(key)
      nick.set(key, seen === undefined || seen === full ? full : null)
    }
  }
  for (const [key, full] of nick) if (full) byName.set(key, byName.get(full))
  return byName
}

/**
 * 'trade' or 'resign' with the players it names, or 'other'. Pure, and the reason the tests exist.
 */
export function classifyCaption(caption, index) {
  const text = String(caption ?? '').replace(/[‘’]/g, "'").toLowerCase()
  const none = { kind: 'other', player_ids: [], player_names: [] }
  if (!text || NOT_OURS.test(text)) return none
  const trade = TRADE_WORDING.some(re => re.test(text))
  if (!trade && !RESIGN_WORDING.some(re => re.test(text))) return none
  const named = namedIn(text, index)
  if (!named.length) return none
  return {
    kind: trade ? 'trade' : 'resign',
    player_ids: named.map(n => n.id),
    player_names: named.map(n => n.name),
  }
}

/** The index entries a caption names. A Set, since "Valerie Perez" and "Val Perez" are one entry. */
function namedIn(text, index) {
  const folded = fold(text)
  const spaced = words(text)
  const long = [...index.entries()].filter(([key]) => folded.includes(key)).map(([, v]) => v)
  const short = [...(index.short ?? new Map()).entries()]
    .filter(([key, v]) => spaced.includes(` ${v.spaced} `) || spaced.includes(` ${key} `))
    .map(([, v]) => v)
  return [...new Set([...long, ...short])]
}

// ─── Review: the loose net ──────────────────────────────────────────────────

// Anything that might be a team keeping a player. Far too loose to record from, which is the
// point: these only go to Discord for a person to look at.
const LOOSE_WORDING = /\b(back|return\w*|stay\w*|remain\w*|re-?sign\w*|sign\w*|re-?up\w*|contract|extend\w*|extension|commit\w*|retain\w*|keep\w*|kept|again|another (year|season)|next (year|season)|run(ning)? it back|lock(ed)? in|here to stay|welcome back|2027)\b/

// A caption this short leaves the announcement to the image, which no API reads.
const SHORT_CAPTION = 60

/**
 * Last names of 2026-rostered players, folded, to the full names that carry them. Captions
 * often name a player by surname alone after the first line ("Perez will bring her wealth of
 * talent"), and a review ping is cheap, so a shared surname lists everyone who has it.
 */
export function rosterSurnames(players) {
  const out = new Map()
  for (const p of players) {
    if (!ROSTER_IDS.has(p.id)) continue
    const last = fold(String(p.name).trim().split(/\s+/).pop())
    if (last.length < 4) continue
    const names = out.get(last) ?? new Set()
    names.add(p.name)
    out.set(last, names)
  }
  return out
}

/**
 * Whether a post the strict rules did not record should go to Discord for review, and the
 * players it might be about. Only inside the re-signing window (main checks that), and never a
 * Banana Ball post. Owner's call on Nov 19, 2026, after two re-signings sat unrecorded: during
 * the window a false ping costs a glance, a miss costs readers the news.
 */
export function needsReview(caption, index, surnames) {
  const raw = String(caption ?? '')
  const text = raw.replace(/[‘’]/g, "'").toLowerCase()
  if (NOT_OURS.test(text)) return null
  const names = new Set(namedIn(text, index).map(n => n.name))
  const words = new Set(text.normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/))
  for (const [last, full] of surnames) if (words.has(last)) for (const n of full) names.add(n)
  const why = names.size || LOOSE_WORDING.test(text) || raw.trim().length < SHORT_CAPTION
  return why ? { player_names: [...names] } : null
}

export function reviewMessage(row, names) {
  const team = row.team_id ? TEAM_NAMES[row.team_id] : row.account
  const caption = String(row.caption ?? '').replace(/\s+/g, ' ').trim()
  return [
    `🔎 **Possible re-signing, not recorded**, ${team}`,
    `Players: ${names.length ? names.join(', ') : 'none named'}`,
    caption ? `> ${caption.length > 300 ? `${caption.slice(0, 300)}…` : caption}` : '> (no caption)',
    'Record from /admin if it is one.',
    row.permalink,
  ].join('\n')
}

/** Every player on a 2026 roster, by id. A re-signing can only be of one of these. */
export const ROSTER_IDS = new Set(Object.values(ROSTERS_2026).flat())

/** The post's day in the league's time zone, which is the day the rosters page shows. */
export const etDate = (iso) =>
  new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })

/**
 * The wpbl_roster_moves rows a re-signing post earns, and why any named player got none.
 *
 * The rosters on Home and the rosters page read that table, so a row here is public the moment
 * it is written. Each rule below is a way a right-looking caption could still put a wrong name on
 * the site, and a player who fails one is announced in Discord for a person to record by hand:
 *   - the post falls outside the announcements: the window plus the days teams kept revealing
 *     their picks after it (a "running it back" in March is something else);
 *   - the player is not on a 2026 roster, or not on the posting team's (the league account may post
 *     for any team, a team only for its own);
 *   - the player is already recorded (by hand, or by an earlier run);
 *   - the team already has its ten.
 * Pure: `existing` is this season's roster moves (every kind), passed in so the tests need no database.
 */
export function plannedMoves(row, existing) {
  const moves = []
  const skipped = []
  const already = []
  const at = Date.parse(row.posted_at)
  const inWindow = inResignAnnouncements(at)
  // Each team's 2027 roster so far as the site counts it: its re-signings plus anyone traded in,
  // less anyone traded away. Counting re-signing rows alone would let a team that traded for a
  // player go past its ten.
  const counts = Object.fromEntries(rosterBoards(existing).map(b => [b.teamId, b.kept.length]))
  row.player_ids.forEach((id, i) => {
    const name = row.player_names[i] ?? id
    const team = club2026(id)
    if (existing.some(m => m.player_id === id)) return already.push(name)
    if (!inWindow) return skipped.push(`${name}: posted outside the re-signing announcements`)
    if (!team) return skipped.push(`${name}: not on a 2026 roster`)
    if (row.team_id && row.team_id !== team) return skipped.push(`${name}: on ${team}'s 2026 roster, posted by ${row.account}`)
    if ((counts[team] ?? 0) >= MAX_RESIGNED) return skipped.push(`${name}: ${team} already has ${MAX_RESIGNED}`)
    counts[team] = (counts[team] ?? 0) + 1
    moves.push({
      season: ROSTER_SEASON,
      kind: 're-signed',
      player_id: id,
      player_name: null,
      team_id: team,
      announced_on: etDate(row.posted_at),
      source_url: row.permalink,
    })
  })
  return { moves, skipped, already }
}

// ─── League awards ──────────────────────────────────────────────────────────

// How a caption may name each award, beyond its full title. The league wrote the title out in both
// reveals so far ("is the WPBL Pitcher of the Year", Dec 8, 2026); MVP is the one it may shorten.
const AWARD_ALIASES = { mvp: [/\bmvp\b/] }

// A post about the race, not the result. "Finalist for MVP" names a player and the award.
const NOT_A_WINNER = /\b(finalists?|nominees?|nominated|candidates?|who will|vote|voting|race)\b/

/**
 * The award a league post reveals and its winner, or null. One sentence must name the award and
 * exactly one player: the reveal reads "Meggie Meidlinger is the WPBL Pitcher of the Year.", and a
 * caption that later names a teammate ("helped Ashton Lansdell ...") must not make two winners.
 * Pure.
 */
export function classifyAward(caption, index) {
  const text = String(caption ?? '').replace(/[‘’]/g, "'").toLowerCase()
  if (!text || NOT_A_WINNER.test(text)) return null
  for (const sentence of text.split(/(?<=[.!?])\s+|\n+/)) {
    const award = LEAGUE_AWARDS.find(a => sentence.includes(a.title.toLowerCase())
      || (AWARD_ALIASES[a.id] ?? []).some(re => re.test(sentence)))
    if (!award) continue
    const named = namedIn(sentence, index)
    if (named.length !== 1) continue
    return { award_id: award.id, player_id: named[0].id, player_name: named[0].name }
  }
  return null
}

// ─── Draft pool additions ───────────────────────────────────────────────────
//
// From Dec 15, 2026 the league names the players it adds to the 2027 draft pool one post at a time
// ("Olivia Pichardo has joined the 2027 WPBL Player Draft pool", "Mia Valcke is eligible for
// selection in the 2027 WPBL Player Draft"). Each becomes a row in wpbl_draft_pool_additions, which
// gives them a player page, with their World Cups when the shelf (wbsc_person_world_cups) knows them.

// Tested on the caption with curly apostrophes straightened and case folded.
const POOL_WORDING = [
  /\bdraft pool\b/,
  /\beligible for (selection in )?the 20\d\d (wpbl )?(player )?draft\b/,
]

// The name a pool post is about: the words just before the verb. Read off the caption as written,
// so capitals mark where the name starts ("A member of Team Canada since 2016, Mia Valcke is
// eligible ..."). Two to four capitalized words; a particle (de, van) may sit inside.
const POOL_NAME = /((?:\p{Lu}[\p{L}'.-]+\s+(?:(?:de|del|da|van|von|la|le)\s+)?){1,3}\p{Lu}[\p{L}'.-]+)\s+(?:has (?:joined|entered|been added to)|is (?:now )?(?:eligible|joining|entering)|joins|enters)\b/u

/**
 * 'pool' and the name a league post adds to the draft pool, or null. A 2026 player is not an
 * addition: the returning 31 were their own post (Dec 14) and already have pages. Pure.
 */
export function classifyPool(caption, index) {
  const raw = String(caption ?? '').replace(/[‘’]/g, "'")
  const text = raw.toLowerCase()
  if (!text || !POOL_WORDING.some(re => re.test(text))) return null
  // "Team USA's Olivia Pichardo has joined ...": the name starts after the last possessive.
  const parts = (raw.match(POOL_NAME)?.[1] ?? '').trim().split(/\s+/)
  const cut = parts.findLastIndex(w => /'s$/.test(w))
  const name = parts.slice(cut + 1).join(' ')
  if (name.split(/\s+/).length < 2) return null
  if (index.has(fold(name)) || namedIn(name.toLowerCase(), index).length) return null
  return { kind: 'pool', player_ids: [], player_names: [name] }
}

/**
 * The wpbl_draft_pool_additions row a pool post earns, or why it earns none. `shelf` is every World
 * Cup person ({ person_id, name, names, country }); `existing` is the pool rows already held.
 * A name two people share links no World Cup (the page is the name alone) and says so, for a person
 * to pick from /admin. Pure.
 */
export function plannedPool(row, shelf, existing) {
  const name = row.player_names[0]
  if (!name) return { skipped: 'no name in the post' }
  if (existing.some(e => fold(e.name) === fold(name) || (e.source_url && e.source_url === row.permalink))) return { already: true }
  const matches = shelf.filter(p => [p.name, ...(p.names ?? [])].some(n => fold(n) === fold(name)))
  const person = matches.length === 1 ? matches[0] : null
  return {
    addition: {
      name,
      country: person?.country ?? null,
      wbsc_person_id: person?.person_id ?? null,
      source_url: row.permalink,
      announced_on: etDate(row.posted_at),
    },
    person,
    shared: matches.length > 1 ? matches.length : 0,
  }
}

export function poolMessage(row, { addition, person, shared, already, skipped } = {}) {
  const lines = [`🆕 **Draft pool: ${row.player_names.join(', ')}**${person?.country ? ` (${person.country})` : ''}`]
  if (addition) lines.push(person ? 'Page added, with their World Cups.' : 'Page added. No World Cup found.')
  if (shared) lines.push(`${shared} World Cup players share the name: pick one from /admin → Rosters.`)
  if (already) lines.push('Already in the draft pool.')
  if (skipped) lines.push(`Not added: ${skipped}. Add it from /admin → Rosters if it is right.`)
  lines.push(row.permalink)
  return lines.join('\n')
}

/** `iso` ('YYYY-MM-DD') moved by `days`. Noon UTC, so no zone moves it onto another day. */
const addDays = (iso, days) => new Date(Date.parse(`${iso}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

// A reveal post counts from the day before its scheduled day (a late-night post) to a month after.
// Past that, the same title in a caption is a later season's award or a look back at this one.
const AWARD_EARLY_DAYS = 1
const AWARD_LATE_DAYS = 30

/**
 * The wpbl_league_award_winners row an award post earns, or why it earns none.
 *
 * Home, /wpbl/awards and the winner's player page read that table, so a row is public the moment
 * it is written. Refused, and announced for a person to pick from /admin → Awards:
 *   - a post outside its award's reveal days (see AWARD_LATE_DAYS);
 *   - a winner not on a 2026 roster, since team_id is the team they played the season for;
 *   - an award that already has a winner. Never overwritten: a pick made from /admin is a person's
 *     decision, and a second post naming someone else is for a person to settle.
 * Pure: `existing` is the season's winner rows.
 */
export function plannedAward(row, existing) {
  const award = LEAGUE_AWARDS.find(a => a.id === row.award_id)
  const name = row.player_names[0] ?? row.player_ids[0]
  if (!award) return { skipped: `${name}: no award with id ${row.award_id}` }
  const day = etDate(row.posted_at)
  if (day < addDays(award.revealOn, -AWARD_EARLY_DAYS) || day > addDays(award.revealOn, AWARD_LATE_DAYS)) {
    return { award, skipped: `posted ${day}, outside the ${award.revealOn} reveal` }
  }
  const held = existing.find(w => w.season === LEAGUE_AWARDS_SEASON && w.award_id === award.id)
  if (held) return held.player_id === row.player_ids[0] ? { award, already: true } : { award, skipped: 'another winner is already recorded' }
  const team = club2026(row.player_ids[0])
  if (!team) return { award, skipped: `${name}: not on a 2026 roster` }
  return {
    award,
    winner: {
      season: LEAGUE_AWARDS_SEASON,
      award_id: award.id,
      player_id: row.player_ids[0],
      team_id: team,
      source_url: row.permalink,
    },
  }
}

export function awardMessage(row, { award, winner, already, skipped } = {}) {
  const team = winner ? TEAM_NAMES[winner.team_id] : null
  const lines = [`🏆 **${award?.title ?? row.award_id}: ${row.player_names.join(', ')}**${team ? `, ${team}` : ''}`]
  if (winner) lines.push('Added to the 2026 league awards.')
  if (already) lines.push('Already on the 2026 league awards.')
  if (skipped) lines.push(`Not added: ${skipped}. Pick it from /admin → Awards if it is right.`)
  lines.push(row.permalink)
  return lines.join('\n')
}

/** The account's posts as table rows, classified. Pure. */
export function toRows(account, media, index) {
  return media.map(m => {
    // Only the league's own account names award winners; a team's congratulations post is news,
    // not the reveal. Checked before the re-signing wording, which the reveals also use ("She will
    // remain with the Queens in 2027", Dec 7, 2026). The awards come weeks after the re-signing
    // window, so no re-signing is lost to this.
    const award = account.team_id == null ? classifyAward(m.caption, index) : null
    // The league's own account names pool additions; a team cannot add to the draft pool.
    const pool = account.team_id == null && !award ? classifyPool(m.caption, index) : null
    return {
      media_id: m.id,
      account: account.handle,
      team_id: account.team_id,
      permalink: m.permalink,
      caption: m.caption ?? null,
      media_type: m.media_type ?? null,
      posted_at: m.timestamp,
      ...(award
        ? { kind: 'award', player_ids: [award.player_id], player_names: [award.player_name], award_id: award.award_id }
        : pool ? { ...pool, award_id: null }
        : { ...classifyCaption(m.caption, index), award_id: null }),
    }
  })
}

// ─── Messages ───────────────────────────────────────────────────────────────

/**
 * One line per player and the link. Discord unfurls an Instagram permalink into the photo,
 * so the post itself does the rest. Labels, not narration (the house rule for copy).
 */
export function resignMessage(row, { recorded = [], skipped = [], already = [] } = {}) {
  const team = row.team_id ? TEAM_NAMES[row.team_id] : null
  const names = row.player_names.join(', ')
  const lines = [`✍️ **Re-signed: ${names}**${team ? `, ${team}` : ''}`]
  if (recorded.length) lines.push(`Added to the 2027 rosters: ${recorded.join(', ')}`)
  if (already.length) lines.push(`Already on the 2027 rosters: ${already.join(', ')}`)
  // Said plainly, because each of these is a re-signing the site does not show until a person
  // records it from /admin (or confirms it was already there).
  if (skipped.length) lines.push(`Not added: ${skipped.join('; ')}`)
  lines.push(row.permalink)
  return lines.join('\n')
}

/** A trade post, for a person to record. One line, the players and the link. */
export function tradeMessage(row) {
  const team = row.team_id ? TEAM_NAMES[row.team_id] : row.account
  return [
    `🔁 **Trade: ${row.player_names.join(', ')}**, posted by ${team}`,
    'Not recorded. Record from /admin → Rosters (add each player and pick, then save the trade).',
    row.permalink,
  ].join('\n')
}

/**
 * Whether a trade post repeats one already announced: the league and both teams post the same
 * trade within minutes, and one ping is enough. Same player, within three days. Pure.
 */
export function repeatsTrade(row, announced) {
  const at = Date.parse(row.posted_at)
  return announced.some(a => Math.abs(Date.parse(a.posted_at) - at) <= 3 * 86_400_000
    && a.player_ids.some(id => row.player_ids.includes(id)))
}

/**
 * The unpushed traded rows whose trade readers have not heard of. A row added to a trade that was
 * already pushed is a correction from /admin's "Part of", and pushing it would send one side of a
 * trade on its own ("New York gets a 6th-round pick") as if it were news. Pure: `pushedTradeIds`
 * are the trade ids with any row already pushed.
 */
export function newTrades(unpushed, pushedTradeIds) {
  const told = new Set(pushedTradeIds)
  return unpushed.filter(r => !told.has(r.trade_id))
}

/**
 * Each recorded trade as the readers' push: one per trade_id, "Boston gets Alyssa Zettlemoyer. New
 * York gets a 2027 6th-round pick." Pure: `rows` are traded rows, `nameOf` maps a player id.
 */
export function tradePushes(rows, nameOf) {
  const city = (id) => CLUB_CITIES[id] ?? id
  return transactions(rows).filter(t => t.trade).map(t => {
    const gets = t.legs.map(l => `${city(l.kind === 'pick' ? l.to : l.move.team_id)} gets ${l.kind === 'pick'
      ? `a ${ROSTER_SEASON} ${pickLabel(l.round)}`
      : (l.move.player_id ? nameOf(l.move.player_id) : l.move.player_name) ?? 'a player'}`)
    const clubs = [...new Set(t.legs.map(l => city(l.kind === 'pick' ? l.to : l.move.team_id)))]
    return buildWpblTrade({
      tradeId: t.legs[0].move.trade_id ?? String(t.legs[0].move.id),
      title: `Trade: ${clubs.join(' and ')}`,
      body: `${gets.join('. ')}.`,
    })
  })
}

// ─── The highlights channel ─────────────────────────────────────────────────

// A post older than this is marked handled without posting: after a token lapse or a stopped
// workflow, a week-old post arriving in the channel reads as news. The highlights poster's window.
const POST_WINDOW_DAYS = 4

// Jersey drops and restocks. The shop channel already announces those from the store itself.
const MERCH = /\b(back in stock|in stock|available now|restock\w*|shop|merch|jerseys?|order (now|yours|today))\b/

/**
 * Whether a post goes to the highlights channel: anything from the five accounts but merch. The
 * league's YouTube Shorts are no longer posted (post-wpbl-discord-highlights.mjs) because the
 * league puts each one here within a minute. Pure.
 */
export function isPostable(row) {
  return !MERCH.test(String(row.caption ?? '').replace(/[‘’]/g, "'").toLowerCase())
}

// A proxy that answers Discord's link preview with the post's own video or image. Discord's
// Instagram preview does not play, and the server's embed bot ignores webhook messages (Dec 6,
// 2026), which is every message here. ddinstagram was down and instagramez redirected to an ad
// site the day this was chosen; if kkinstagram goes too, swap the host here.
const EMBED_HOST = 'www.kkinstagram.com'

/** The post's link with Instagram's host swapped for EMBED_HOST; anything else as it is. Pure. */
export function embedLink(permalink) {
  try {
    const url = new URL(permalink)
    if (!/^(www.)?instagram.com$/.test(url.hostname)) return permalink
    url.hostname = EMBED_HOST
    return url.toString()
  } catch {
    return permalink
  }
}

// Discord refuses a message over 2000 characters, and a long caption would take the post with it.
const DISCORD_LIMIT = 2000

/**
 * A caption as plain text in Discord. Captions are full of handles like "wpbl_queens and
 * wpbl_heights", whose underscores Discord reads as italics, and a line starting "# " or "> " turns
 * into a heading or a quote. Every one of these is ASCII punctuation, which Discord shows without
 * its backslash. Pure.
 */
export function escapeCaption(text) {
  return String(text ?? '')
    .replace(/[\\*_~`|[\]]/g, '\\$&')
    .replace(/^(\s*)(#{1,3} |-# |> |>>> |- |\d+\. )/gm, '$1\\$2')
}

/**
 * The team's name, the whole caption, and two links: the post on Instagram, which readers click,
 * and the same post through EMBED_HOST, which Discord previews as the video or the photo. The
 * Instagram link is in angle brackets so it draws no preview of its own: Discord's Instagram
 * preview does not play, and two previews of one post read as two posts. With `gallery` the slides
 * are uploaded with the message, so the previewed link is left out for the same reason. Pure.
 */
export function postMessage(row, { gallery = false } = {}) {
  const team = row.team_id ? TEAM_NAMES[row.team_id] ?? row.account : 'WPBL'
  const head = `📸 **${team}**`
  const instagram = `[Instagram](<${row.permalink}>)`
  const links = gallery ? instagram : `${instagram} · [Media](${embedLink(row.permalink)})`
  let caption = escapeCaption(String(row.caption ?? '').trim())
  const room = DISCORD_LIMIT - head.length - links.length - 4
  if (caption.length > room) caption = `${caption.slice(0, room - 1).replace(/\s+\S*$/, '')}…`
  return {
    content: [head, caption, links].filter(Boolean).join('\n'),
    allowed_mentions: { parse: [] },
  }
}

// Discord's limits on one message: ten files, and 10 MB a file in a server without boosts. The
// total is ours, kept under the size at which Discord refuses the whole request.
const MAX_FILES = 10
const MAX_FILE_BYTES = 10 * 1024 * 1024
const MAX_MESSAGE_BYTES = 24 * 1024 * 1024

/** Slides split into messages, in order, within Discord's file count and size. Pure. */
export function slideBatches(files) {
  const batches = []
  let bytes = 0
  for (const file of files) {
    const last = batches.at(-1)
    if (!last || last.length >= MAX_FILES || bytes + file.size > MAX_MESSAGE_BYTES) {
      batches.push([file])
      bytes = file.size
    } else {
      last.push(file)
      bytes += file.size
    }
  }
  return batches
}

export function tokenWarning(daysLeft) {
  const when = daysLeft <= 0 ? 'has lapsed' : `lapses in ${Math.ceil(daysLeft)} day${Math.ceil(daysLeft) === 1 ? '' : 's'}`
  return `⚠️ Instagram watcher: the Meta token's data access ${when}. Generate a new token in the Graph API Explorer (wpbl watcher app), extend it in the Access Token Debugger, and replace META_ACCESS_TOKEN in GitHub secrets.`
}

// ─── I/O ────────────────────────────────────────────────────────────────────

async function graph(path) {
  const sep = path.includes('?') ? '&' : '?'
  const res = await fetch(`${GRAPH}/${path}${sep}access_token=${encodeURIComponent(TOKEN)}`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  const body = await res.json().catch(() => ({}))
  // Meta's error text never contains the token, so it is safe to log and store.
  if (body.error) throw new Error(`${body.error.code ?? res.status}: ${body.error.message}`)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return body
}

async function readAccount(handle) {
  const fields = `business_discovery.username(${handle}){media.limit(${PER_ACCOUNT}){id,caption,timestamp,permalink,media_type}}`
  const body = await graph(`${IG_USER_ID}?fields=${encodeURIComponent(fields)}`)
  return body.business_discovery?.media?.data ?? []
}

/**
 * Each slideshow's slides on one account, by post id. A request of its own rather than a field on
 * readAccount: if Meta ever refuses `children`, slideshows go back to the link preview and the
 * re-signings are still read. Asked only when a slideshow is due, since the file links expire.
 */
async function readSlides(handle) {
  const fields = `business_discovery.username(${handle}){media.limit(${PER_ACCOUNT}){id,children{media_type,media_url}}}`
  const body = await graph(`${IG_USER_ID}?fields=${encodeURIComponent(fields)}`)
  return new Map((body.business_discovery?.media?.data ?? []).map(m => [m.id, m.children?.data ?? []]))
}

const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4' }

/**
 * A slideshow's files, in order. A photo that is missing or unreadable throws, so the post falls
 * back to the link preview rather than showing part of the set as if it were all of it. A video
 * slide Discord would refuse for its size, or that Meta withholds, is left to the Instagram link.
 */
async function downloadSlides(slides) {
  const files = []
  for (const [i, slide] of slides.entries()) {
    const video = slide.media_type === 'VIDEO'
    try {
      if (!slide.media_url) throw new Error('no file link')
      const res = await fetch(slide.media_url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const ext = EXTENSIONS[(res.headers.get('content-type') ?? '').split(';')[0].trim()]
      if (!ext) throw new Error(`unexpected type ${res.headers.get('content-type')}`)
      if (Number(res.headers.get('content-length')) > MAX_FILE_BYTES) {
        await res.body?.cancel()
        throw new Error('over the upload limit')
      }
      const blob = await res.blob()
      if (blob.size > MAX_FILE_BYTES) throw new Error('over the upload limit')
      files.push({ name: `slide-${i + 1}.${ext}`, blob, size: blob.size })
    } catch (e) {
      if (!video) throw new Error(`Slide ${i + 1}: ${e.message}`)
      console.warn(`   Slide ${i + 1} (video) left out: ${e.message}`)
    }
  }
  if (!files.length) throw new Error('No slides to upload')
  return files
}

/** Days until the token's data access lapses, or null if Meta will not say. */
async function tokenDaysLeft() {
  const body = await graph(`debug_token?input_token=${encodeURIComponent(TOKEN)}`)
  const at = body.data?.data_access_expires_at
  return at ? (at * 1000 - Date.now()) / 86_400_000 : null
}

async function post(content, mention = '') {
  if (DRY_RUN) {
    console.log(`\n─── would post ───\n${content}\n──────────────────\n`)
    return
  }
  if (!WEBHOOK) { console.warn('⚠️   No webhook configured; skipping.'); return }
  const res = await fetch(WEBHOOK, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      content: mention ? `${mention}\n${content}` : content,
      // Only the configured mention may ping. A caption can carry "@everyone" as text, and a
      // webhook would otherwise honor it.
      allowed_mentions: mention ? { parse: ['users', 'roles'] } : { parse: [] },
    }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Discord ${res.status}: ${await res.text().catch(() => '')}`)
}

async function postToHighlights(payload) {
  const res = await fetch(HIGHLIGHTS_WEBHOOK, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Discord highlights ${res.status}: ${await res.text().catch(() => '')}`)
}

/** One message with its slides uploaded. */
async function postFiles(payload, files) {
  const form = new FormData()
  form.append('payload_json', JSON.stringify(payload))
  files.forEach((f, i) => form.append(`files[${i}]`, f.blob, f.name))
  const res = await discordFetch(HIGHLIGHTS_WEBHOOK, {
    method: 'POST', body: form, signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Discord highlights ${res.status}: ${await res.text().catch(() => '')}`)
}

/**
 * One post to the highlights channel: a slideshow with its slides, anything else, or a slideshow
 * whose slides cannot be had, with the link preview. `slidesFor` reads an account's slides.
 */
async function shareToHighlights(row, slidesFor) {
  let batches = null
  if (row.media_type === 'CAROUSEL_ALBUM') {
    try {
      const slides = (await slidesFor(row.account)).get(row.media_id) ?? []
      batches = slideBatches(await downloadSlides(slides))
      if (!DRY_RUN) await postFiles(postMessage(row, { gallery: true }), batches[0])
    } catch (e) {
      console.warn(`   ${row.permalink}: link preview instead of slides. ${e.message}`)
      batches = null
    }
  }
  if (DRY_RUN) {
    const files = batches?.map(b => b.map(f => `${f.name} ${Math.round(f.size / 1024)} KB`).join(', ')).join('\n+ next message: ')
    console.log(`\n─── would post to highlights ───\n${postMessage(row, { gallery: !!batches }).content}${files ? `\n[${files}]` : ''}\n────────────────────────────────\n`)
    return
  }
  if (!batches) return postToHighlights(postMessage(row))
  // The post is up. A failure from here must not throw: the row would stay unstamped, and the
  // next run would post the whole thing again.
  for (const batch of batches.slice(1)) {
    try {
      await postFiles({ allowed_mentions: { parse: [] } }, batch)
    } catch (e) {
      console.error(`   ${row.permalink}: later slides not posted. ${e.message}`)
    }
  }
}

/**
 * The readers' push for each newly recorded re-signing, to everyone with
 * user_preferences.notify_wpbl_resigns. Sent only for a move this run wrote: a player already on
 * the rosters was news when that row went in, and a second post about the same signing must not
 * buzz a phone twice. Returns how many devices it reached. Never throws: a push outage must not
 * stop the roster write or the Discord alert behind it.
 */
async function pushResigns(moves, nameOf) {
  return sendPush(moves.map(move => buildWpblResign({
    playerId: move.player_id,
    playerName: nameOf(move.player_id),
    teamName: TEAM_NAMES[move.team_id] ?? move.team_id,
    season: move.season,
  })), 're-signing')
}

/** The push for each notification to every reader with notify_wpbl_resigns (Settings, "Roster
 *  moves"). Returns how many devices it reached, or null when it could not try (no keys, dry run),
 *  so a caller that stamps rows as pushed leaves them for a run that can. Never throws. */
async function sendPush(notifications, what) {
  if (!notifications.length) return 0
  if (DRY_RUN) return null
  if (!canPush) {
    console.warn(`⚠️   No VAPID keys, so no ${what} push.`)
    return null
  }
  try {
    const { data: prefs, error: prefErr } = await supabase.from('user_preferences')
      .select('user_id').eq('notify_wpbl_resigns', true)
    if (prefErr) throw new Error(prefErr.message)
    const users = (prefs ?? []).map(p => p.user_id)
    if (!users.length) return 0
    const { data: subs, error: subErr } = await supabase.from('push_subscriptions')
      .select('endpoint, p256dh, auth').in('user_id', users)
    if (subErr) throw new Error(subErr.message)
    const prune = pruneVia(supabase)
    let sent = 0
    for (const n of notifications) sent += await sendToSubs(subs ?? [], n, prune)
    console.log(`Pushed ${notifications.length} ${what}(s) to ${sent} device(s) for ${users.length} reader(s).`)
    return sent
  } catch (err) {
    console.error(`   ${what} push failed: ${err?.message ?? err}`)
    return 0
  }
}

/** Every World Cup person, for naming a pool addition's World Cups. Paged: 871 people in Dec 2026. */
async function loadShelf() {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('wbsc_person_world_cups')
      .select('person_id, name, names, country').order('person_id').range(from, from + 999)
    if (error) throw new Error(`Loading World Cup people: ${error.message}`)
    rows.push(...data)
    if (data.length < 1000) return rows
  }
}

async function loadPool() {
  const { data, error } = await supabase.from('wpbl_draft_pool_additions').select('name, source_url').order('id')
  if (error) throw new Error(`Loading the draft pool: ${error.message}`)
  return data
}

// "Every row" needs paging and an order: PostgREST stops at 1000 without saying so.
async function loadPlayers() {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('wpbl_players')
      .select('id, name').order('id').range(from, from + 999)
    if (error) throw new Error(`Loading players: ${error.message}`)
    rows.push(...data)
    if (data.length < 1000) return rows
  }
}

async function knownIds(ids) {
  if (!ids.length) return new Set()
  const { data, error } = await supabase.from('wpbl_instagram_posts').select('media_id').in('media_id', ids)
  if (error) throw new Error(`Reading known posts: ${error.message}`)
  return new Set(data.map(r => r.media_id))
}

async function recordRun(row) {
  if (DRY_RUN) return
  const { error } = await supabase.from('wpbl_instagram_watch_runs').insert(row)
  if (error) console.error(`   Could not record the run: ${error.message}`)
}

async function lastGoodRun() {
  const { data } = await supabase.from('wpbl_instagram_watch_runs')
    .select('ran_at').eq('ok', true).order('ran_at', { ascending: false }).limit(1)
  return data?.[0] ?? null
}

async function warnedRecently() {
  const since = new Date(Date.now() - TOKEN_WARN_EVERY_HOURS * 3_600_000).toISOString()
  const { data } = await supabase.from('wpbl_instagram_watch_runs')
    .select('id').eq('token_warned', true).gte('ran_at', since).limit(1)
  return Boolean(data?.length)
}

// ─── Run ────────────────────────────────────────────────────────────────────

async function main() {
  if (TEST_POST) {
    await post(resignMessage({
      team_id: 'LA', player_names: ['Test Player'], permalink: 'https://www.instagram.com/wpbl_queens/',
    }) + '\n_Test post from the Instagram watcher._', MENTION)
    console.log('Test post sent.')
    return
  }
  if (!supabase) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.')
  if (!TOKEN || !IG_USER_ID) throw new Error('META_ACCESS_TOKEN and META_IG_USER_ID are required.')

  const players = await loadPlayers()
  const index = playerIndex(players)
  const surnames = rosterSurnames(players)
  const rows = []
  const errors = []
  for (const account of ACCOUNTS) {
    try {
      rows.push(...toRows(account, await readAccount(account.handle), index))
    } catch (e) {
      errors.push(`${account.handle}: ${e.message}`)
    }
  }
  console.log(`Read ${rows.length} posts from ${ACCOUNTS.length - errors.length} of ${ACCOUNTS.length} accounts.`)
  for (const e of errors) console.error(`   ${e}`)

  if (errors.length === ACCOUNTS.length) {
    // Every account failing is a token or app problem, not five outages at once. Said out loud
    // once it has lasted six hours; exit 0 either way, since a red X every fifteen minutes
    // teaches everyone to ignore the job.
    const blindFor = DRY_RUN ? 0 : hoursSince((await lastGoodRun())?.ran_at)
    if (blindFor >= ERROR_QUIET_HOURS) {
      await post(`⚠️ Instagram watcher has read nothing for six hours.\n\`${errors[0].slice(0, 300)}\``)
        .catch(e => console.error(`   Could not post the outage notice either: ${e.message}`))
    }
    await recordRun({ ok: false, error: errors.join(' | ').slice(0, 500) })
    // Red on /admin (and a page) only past the same six hours: a short Meta outage heals itself.
    return { ok: blindFor < ERROR_QUIET_HOURS, detail: `No account readable: ${errors[0]}` }
  }

  // A dry run reports the slides of every slideshow in view, since the four-day window below may
  // hold none.
  if (DRY_RUN) {
    for (const { handle } of ACCOUNTS) {
      const slides = await readSlides(handle).catch(e => { console.error(`   ${handle} slides: ${e.message}`); return new Map() })
      for (const r of rows.filter(r => r.account === handle && r.media_type === 'CAROUSEL_ALBUM')) {
        const list = slides.get(r.media_id) ?? []
        console.log(`   ${r.permalink}: ${list.length} slides, ${list.filter(s => s.media_url).length} with a file (${list.map(s => s.media_type).join(', ')})`)
      }
    }
  }

  const known = DRY_RUN ? new Set() : await knownIds(rows.map(r => r.media_id))
  const fresh = rows.filter(r => !known.has(r.media_id))
  const resigns = rows.filter(r => r.kind === 'resign')
  console.log(`New: ${fresh.length}. Re-signings in view: ${resigns.length}.`)
  for (const r of resigns) console.log(`   ${r.posted_at.slice(0, 10)} ${r.account}: ${r.player_names.join(', ')}`)

  // Recorded before anything is announced. A crash between the two delays an alert; the other
  // order could send one twice.
  if (!DRY_RUN && rows.length) {
    // Upsert so an edited caption is re-read and re-classified. seen_at and announced_at are not
    // in the payload, so the conflict path leaves them alone.
    const { error } = await supabase.from('wpbl_instagram_posts').upsert(rows, { onConflict: 'media_id' })
    if (error) throw new Error(`Saving posts: ${error.message}`)
  }

  const cutoff = new Date(Date.now() - STALE_DAYS * 86_400_000).toISOString()
  let due = resigns.filter(r => r.posted_at >= cutoff)
  if (!DRY_RUN) {
    const { data, error } = await supabase.from('wpbl_instagram_posts')
      .select('media_id, account, team_id, permalink, player_ids, player_names, posted_at')
      .eq('kind', 'resign').is('announced_at', null).gte('posted_at', cutoff)
      .order('posted_at', { ascending: true })
    if (error) throw new Error(`Reading the queue: ${error.message}`)
    due = data
  }

  // This season's roster moves, every kind (the cap counts trades), read once and grown as the
  // loop records more, so two posts about one player in a run record one row.
  const existing = []
  {
    const { data, error } = await supabase.from('wpbl_roster_moves')
      .select('id, season, kind, player_id, player_name, team_id, from_team_id, trade_id, draft_round, announced_on')
      .eq('season', ROSTER_SEASON)
    if (error) throw new Error(`Reading roster moves: ${error.message}`)
    existing.push(...data)
  }

  let announced = 0
  for (const row of due) {
    const { moves, skipped, already } = plannedMoves(row, existing)
    if (moves.length && !DRY_RUN) {
      // A plain insert, not an upsert: the unique index on (season, kind, player_id) is partial,
      // which PostgREST's on_conflict cannot name. `existing` already rules out the duplicate.
      const { error } = await supabase.from('wpbl_roster_moves').insert(moves)
      if (error) throw new Error(`Recording ${row.player_names.join(', ')}: ${error.message}`)
    }
    existing.push(...moves)
    const byId = new Map(row.player_ids.map((id, i) => [id, row.player_names[i]]))
    await pushResigns(moves, id => byId.get(id) ?? 'A player')
    await post(resignMessage(row, { recorded: moves.map(m => byId.get(m.player_id)), skipped, already }), MENTION)
    if (!DRY_RUN) {
      // One at a time, so a webhook failure halfway leaves the rest queued, not lost.
      const { error } = await supabase.from('wpbl_instagram_posts')
        .update({ announced_at: new Date().toISOString() }).eq('media_id', row.media_id)
      if (error) throw new Error(`Marking ${row.media_id} announced: ${error.message}`)
    }
    announced++
  }
  if (announced) console.log(`Announced ${announced}.`)

  // Trade posts: one Discord ping per trade, for a person to record.
  let trades = 0
  {
    let queue = rows.filter(r => r.kind === 'trade' && r.posted_at >= cutoff)
    const done = []
    if (!DRY_RUN) {
      const { data, error } = await supabase.from('wpbl_instagram_posts')
        .select('media_id, account, team_id, permalink, player_ids, player_names, posted_at, announced_at')
        .eq('kind', 'trade').gte('posted_at', cutoff).order('posted_at', { ascending: true })
      if (error) throw new Error(`Reading trade posts: ${error.message}`)
      queue = data.filter(r => !r.announced_at)
      done.push(...data.filter(r => r.announced_at))
    }
    for (const row of queue) {
      if (!repeatsTrade(row, done)) { await post(tradeMessage(row), MENTION); trades++ }
      done.push(row)
      if (!DRY_RUN) {
        const { error } = await supabase.from('wpbl_instagram_posts')
          .update({ announced_at: new Date().toISOString() }).eq('media_id', row.media_id)
        if (error) throw new Error(`Marking ${row.media_id} announced: ${error.message}`)
      }
    }
    if (trades) console.log(`Flagged ${trades} trade(s).`)
  }

  // League award reveals: each winner recorded once, then announced. Same order as the re-signings,
  // and the same announced_at, so a webhook failure retries the announcement without a second row.
  let awards = 0
  {
    let queue = rows.filter(r => r.kind === 'award' && r.posted_at >= cutoff)
    const existing = []
    if (!DRY_RUN) {
      const { data, error } = await supabase.from('wpbl_instagram_posts')
        .select('media_id, account, team_id, permalink, player_ids, player_names, posted_at, award_id')
        .eq('kind', 'award').is('announced_at', null).gte('posted_at', cutoff)
        .order('posted_at', { ascending: true })
      if (error) throw new Error(`Reading award posts: ${error.message}`)
      queue = data
    }
    if (queue.length) {
      const { data, error } = await supabase.from('wpbl_league_award_winners')
        .select('season, award_id, player_id').eq('season', LEAGUE_AWARDS_SEASON)
      if (error) throw new Error(`Reading award winners: ${error.message}`)
      existing.push(...data)
    }
    for (const row of queue) {
      const plan = plannedAward(row, existing)
      if (plan.winner && !DRY_RUN) {
        // Ignore on conflict rather than update: a winner picked from /admin between the read above
        // and this write is a person's decision and stays.
        const { error } = await supabase.from('wpbl_league_award_winners')
          .upsert({ ...plan.winner, updated_at: new Date().toISOString() }, { onConflict: 'season,award_id', ignoreDuplicates: true })
        if (error) throw new Error(`Recording ${plan.award.title}: ${error.message}`)
      }
      if (plan.winner) existing.push(plan.winner)
      await post(awardMessage(row, plan), MENTION)
      if (!DRY_RUN) {
        const { error } = await supabase.from('wpbl_instagram_posts')
          .update({ announced_at: new Date().toISOString() }).eq('media_id', row.media_id)
        if (error) throw new Error(`Marking ${row.media_id} announced: ${error.message}`)
      }
      awards++
    }
    if (awards) console.log(`Announced ${awards} award post(s).`)
  }

  // Draft pool additions: each added once, then announced, the same order and the same announced_at
  // as the awards. The page is public within the edge cache's slow window.
  let pools = 0
  {
    let queue = rows.filter(r => r.kind === 'pool' && r.posted_at >= cutoff)
    if (!DRY_RUN) {
      const { data, error } = await supabase.from('wpbl_instagram_posts')
        .select('media_id, account, team_id, permalink, player_ids, player_names, posted_at')
        .eq('kind', 'pool').is('announced_at', null).gte('posted_at', cutoff)
        .order('posted_at', { ascending: true })
      if (error) throw new Error(`Reading pool posts: ${error.message}`)
      queue = data
    }
    if (queue.length) {
      const [shelf, existing] = await Promise.all([loadShelf(), loadPool()])
      for (const row of queue) {
        const plan = plannedPool(row, shelf, existing)
        if (plan.addition && !DRY_RUN) {
          const { error } = await supabase.from('wpbl_draft_pool_additions').insert(plan.addition)
          // 23505: added from /admin between the read and this write, which is a person's row and stays.
          if (error && error.code !== '23505') throw new Error(`Adding ${plan.addition.name} to the pool: ${error.message}`)
        }
        if (plan.addition) existing.push(plan.addition)
        await post(poolMessage(row, plan), MENTION)
        if (!DRY_RUN) {
          const { error } = await supabase.from('wpbl_instagram_posts')
            .update({ announced_at: new Date().toISOString() }).eq('media_id', row.media_id)
          if (error) throw new Error(`Marking ${row.media_id} announced: ${error.message}`)
        }
        pools++
      }
    }
    if (pools) console.log(`Announced ${pools} draft pool post(s).`)
  }

  // Recorded trades the readers have not been pushed yet (recorded from /admin since the last run).
  if (!DRY_RUN) {
    const { data, error } = await supabase.from('wpbl_roster_moves')
      .select('id, season, kind, player_id, player_name, team_id, from_team_id, trade_id, draft_round, announced_on')
      .eq('kind', 'traded').is('pushed_at', null)
    if (error) throw new Error(`Reading unpushed trades: ${error.message}`)
    if (data.length) {
      const { data: earlier, error: earlierErr } = await supabase.from('wpbl_roster_moves')
        .select('trade_id').eq('kind', 'traded').not('pushed_at', 'is', null)
        .in('trade_id', [...new Set(data.map(r => r.trade_id))])
      if (earlierErr) throw new Error(`Reading pushed trades: ${earlierErr.message}`)
      const fresh = newTrades(data, earlier.map(r => r.trade_id))
      const nameOf = new Map(players.map(p => [p.id, p.name]))
      const sent = fresh.length ? await sendPush(tradePushes(fresh, id => nameOf.get(id)), 'trade') : 0
      if (sent !== null) {
        const { error: stampErr } = await supabase.from('wpbl_roster_moves')
          .update({ pushed_at: new Date().toISOString() }).in('id', data.map(r => r.id))
        if (stampErr) throw new Error(`Marking trades pushed: ${stampErr.message}`)
      }
    }
  }

  // The loose net, inside the announcements only. Read from the rows in view rather than the table, so a
  // post is judged on its current caption; flagged_at makes it one ping per post.
  const inWindow = (iso) => inResignAnnouncements(Date.parse(iso))
  const review = rows
    .filter(r => r.kind === 'other' && r.posted_at >= cutoff && inWindow(r.posted_at))
    .map(r => ({ row: r, hit: needsReview(r.caption, index, surnames) }))
    .filter(x => x.hit)
  let flagged = 0
  if (review.length) {
    let open = new Set(review.map(x => x.row.media_id))
    if (!DRY_RUN) {
      const { data, error } = await supabase.from('wpbl_instagram_posts')
        .select('media_id').in('media_id', [...open]).is('flagged_at', null)
      if (error) throw new Error(`Reading flagged posts: ${error.message}`)
      open = new Set(data.map(r => r.media_id))
    }
    for (const { row, hit } of review) {
      if (!open.has(row.media_id)) continue
      await post(reviewMessage(row, hit.player_names), MENTION)
      if (!DRY_RUN) {
        const { error } = await supabase.from('wpbl_instagram_posts')
          .update({ flagged_at: new Date().toISOString() }).eq('media_id', row.media_id)
        if (error) throw new Error(`Marking ${row.media_id} flagged: ${error.message}`)
      }
      flagged++
    }
  }
  if (flagged) console.log(`Flagged ${flagged} for review.`)

  // Every post to the highlights channel, once each (discord_posted_at). From the table, not the
  // rows in view, so a webhook outage retries next run. Oldest first, so the channel reads in order.
  let shared = 0
  if (HIGHLIGHTS_WEBHOOK || DRY_RUN) {
    let queue = rows
    if (!DRY_RUN) {
      const { data, error } = await supabase.from('wpbl_instagram_posts')
        .select('media_id, account, team_id, permalink, caption, media_type, posted_at')
        .is('discord_posted_at', null)
        .order('posted_at', { ascending: true })
      if (error) throw new Error(`Reading unposted posts: ${error.message}`)
      queue = data
    }
    const slideReads = new Map()
    const slidesFor = (handle) => {
      if (!slideReads.has(handle)) slideReads.set(handle, readSlides(handle))
      return slideReads.get(handle)
    }
    const postCutoff = new Date(Date.now() - POST_WINDOW_DAYS * 86_400_000).toISOString()
    for (const row of queue) {
      if (isPostable(row) && row.posted_at >= postCutoff) {
        await shareToHighlights(row, slidesFor)
        shared++
      }
      if (!DRY_RUN) {
        // Merch and stale posts are stamped too, so they are judged once rather than every run.
        const { error } = await supabase.from('wpbl_instagram_posts')
          .update({ discord_posted_at: new Date().toISOString() }).eq('media_id', row.media_id)
        if (error) throw new Error(`Marking ${row.media_id} posted: ${error.message}`)
      }
    }
    if (shared) console.log(`Posted ${shared} to the highlights channel.`)
  } else {
    console.log('No DISCORD_HIGHLIGHTS_WEBHOOK_URL, so nothing to the highlights channel.')
  }

  let token_warned = false
  try {
    const days = await tokenDaysLeft()
    if (days != null) console.log(`Token data access: ${days.toFixed(1)} days left.`)
    if (days != null && days <= TOKEN_WARN_DAYS && (DRY_RUN || !(await warnedRecently()))) {
      await post(tokenWarning(days), MENTION)
      token_warned = true
    }
  } catch (e) {
    console.error(`   Could not read the token's expiry: ${e.message}`)
  }

  await recordRun({
    ok: true,
    seen: rows.length,
    new_posts: fresh.length,
    announced,
    token_warned,
    error: errors.length ? errors.join(' | ').slice(0, 500) : null,
  })
  if (DRY_RUN) console.log('\nDry run: nothing written, nothing sent.')
  return { detail: `${rows.length} posts, ${announced} re-signing${announced === 1 ? '' : 's'} announced, ${trades} trade${trades === 1 ? '' : 's'}, ${awards} award${awards === 1 ? '' : 's'}, ${pools} pool, ${flagged} flagged, ${shared} to highlights` }
}

if (IS_ENTRYPOINT) {
  runWithHeartbeat(supabase, 'wpbl-instagram-watch', main, { skip: DRY_RUN || TEST_POST || !process.env.SUPABASE_SERVICE_ROLE_KEY }).catch(err => {
    console.error(`❌  ${err?.stack ?? err}`)
    process.exit(1)
  })
}
