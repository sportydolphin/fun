#!/usr/bin/env node
/**
 * sync-wpbl-youtube.mjs: mirror WPBL YouTube uploads into Supabase.
 *
 * TWO CHANNELS (see CHANNELS): the league's own, and "WPBL from Day 1", a fan channel of
 * condensed games and season compilations embedded with permission. Each row records its
 * `channel_id`. Each channel has its own title classifier, and only the league's rows ever
 * reach the Discord poster. Everything below describing the league's title contract is about
 * the league channel; the fan channel's contract is at `classifyFan`.
 *
 * Reads the channel's PUBLIC RSS feed (no API key, no OAuth, no quota: YouTube exposes
 * the latest ~15 uploads at feeds/videos.xml), classifies each upload, parses the game
 * highlights' titles into the WPBL game they recap, and upserts everything into the
 * `wpbl_videos` table. The browser reads that table directly (public RLS), so no viewer
 * ever hits YouTube until they actually click Play on a thumbnail facade.
 *
 * Why RSS and not the YouTube Data API: the feed is free and unauthenticated and gives us
 * exactly what a highlights rail needs (id, title, published, thumbnail) for the recent
 * window that matters. The Data API would add a key, a quota, and daily-limit failure
 * modes for zero extra value here.
 *
 * Title contract (as the league publishes them), e.g.:
 *   "WPBL Highlights: San Francisco @ Los Angeles | August 7, 2026"
 *   "WPBL Highlights: Los Angeles Queens @ New York Heights | August 1st, 2026"
 * i.e. `<away> @ <home> | <Month Day[, ordinal], Year>`. The away/home segments may or may
 * not include the team nickname, and the date may carry an ordinal suffix: the parser
 * tolerates both. Anything that isn't a recognizable "<team> @ <team>" highlight is stored
 * with game_id null (podcasts, league features) so the rail can still show it if we want.
 *
 * Usage (local):
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/sync-wpbl-youtube.mjs
 *   node --env-file=.env scripts/sync-wpbl-youtube.mjs --dry-run   # anon key, writes nothing
 *   ... --all   # every upload, not the latest 25 (needs YOUTUBE_API_KEY; for adding a channel)
 *   ... --reclassify   # re-run the classifiers over every stored row; no YouTube call
 *   ... --relink       # re-tag every upload with its game, play, players and team; no YouTube call
 *
 * Source: prefers the YouTube Data API v3 when YOUTUBE_API_KEY is set (reliable from CI
 * datacenter IPs), otherwise falls back to the public RSS feed (keyless, but YouTube
 * 404s it intermittently from GitHub runners, hence the API-key path and RSS retries).
 *
 * Required env: SUPABASE_URL (or VITE_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY.
 * Optional env: YOUTUBE_API_KEY (preferred source), WPBL_YT_CHANNEL_ID (defaults to
 *               the official channel).
 */

import { createClient } from '@supabase/supabase-js'
import { XMLParser } from 'fast-xml-parser'
import { pathToFileURL } from 'node:url'
import { buildClipContext, clipGameStartMs, tagClip, tagFeature } from './wpbl-clip-tags.mjs'

// Run only when invoked directly. Imported (by the tests, which exercise the Short probe's
// reading of a response without touching YouTube) this file must define and not do.
const IS_ENTRYPOINT = process.argv[1] != null
  && import.meta.url === pathToFileURL(process.argv[1]).href

// ─── Config ─────────────────────────────────────────────────────────────────

const args = new Set(process.argv.slice(2))
// Print what would be stored and write nothing. Runs on the anon key, since every table it
// reads is public.
const DRY_RUN = args.has('--dry-run')
// Page through every upload instead of the latest 25. Data API only (the RSS feed has no
// paging), and meant for a one-off backfill when a channel is added, not for the schedule.
const ALL = args.has('--all')
// Re-run classification and game matching over every STORED row, from its stored title, and
// touch nothing else. No YouTube call. The schedule only ever re-reads the latest ~15 uploads, so
// a change to a classifier otherwise reaches only what the channel posts next: the full-game
// broadcasts were all posted in-season and would have sat as 'other' forever.
const RECLASSIFY = args.has('--reclassify')
// Re-tag EVERY Short (wpbl_video_tags) instead of the last few days' worth. For the first run,
// and after a change to the matcher in wpbl-clip-tags.mjs.
const RELINK = args.has('--relink')

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? ''
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
const SUPABASE_KEY = SERVICE_KEY || (DRY_RUN ? process.env.VITE_SUPABASE_ANON_KEY ?? '' : '')
// Official WPBL channel (youtube.com/@wpbl_official). Overridable via the WPBL_YT_CHANNEL_ID
// repo variable. NOTE: GitHub passes an *unset* `vars.X` as an empty string (""), and `??`
// only falls back on null/undefined, so use `|| default` (and trim) to treat "" as unset.
export const LEAGUE_CHANNEL_ID = (process.env.WPBL_YT_CHANNEL_ID || '').trim() || 'UCtd3k09dk2H6UjU7skfmemQ'
// "WPBL from Day 1" (youtube.com/@wpblfanrecaps): a fan's condensed games and season
// compilations, embedded with the owner's explicit permission (Sep 28, 2026). Mirrored beside
// the league's uploads with their own classifier, because their titles follow a different
// contract and the league's classifier reads every one of their condensed games as a league
// highlight reel ("LA Queens vs. NY Heights Highlights | WPBL | Aug. 1, 2026"), which is the
// value the Discord poster keys on.
export const FAN_RECAPS_CHANNEL_ID = 'UC9oWksw_L8tfpxdF6uUiTXw'
// Optional YouTube Data API key. When set, it's the primary source: the Data API is
// authenticated and serves datacenter IPs reliably, whereas the public RSS feed is
// gated by IP/UA reputation and 404s intermittently from CI runners (which is what
// bit the first GitHub Actions run). A channel's uploads playlist id is always its
// channel id with the "UC" prefix swapped for "UU", so no extra channels.list call.
// Trim + strip stray wrapping quotes: pasting a secret into GitHub commonly leaves a
// trailing newline/space (or quotes), which YouTube rejects as "API key not valid" (400).
const YT_API_KEY = (process.env.YOUTUBE_API_KEY ?? '').trim().replace(/^["']|["']$/g, '')
// A realistic browser UA + Accept header materially improves the odds the RSS feed
// returns 200 rather than YouTube's bot-gate 404 for a bare programmatic request.
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'

if (IS_ENTRYPOINT && (!SUPABASE_URL || !SUPABASE_KEY)) {
  console.error('❌  Set SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY before running' +
    ' (--dry-run also accepts VITE_SUPABASE_ANON_KEY)')
  process.exit(1)
}
if (IS_ENTRYPOINT && ALL && !YT_API_KEY) {
  console.error('❌  --all pages through the Data API, so it needs YOUTUBE_API_KEY. The RSS feed only ever holds the latest ~15.')
  process.exit(1)
}

const supabase = SUPABASE_URL && SUPABASE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
  : null

// ─── XML feed parsing ─────────────────────────────────────────────────────────
// fast-xml-parser, not regexes. The regex reader this replaced decoded `&amp;` before `&lt;`, so
// a title with an escaped "&lt;" in it was stored with a real "<"; it also missed hex entities
// and broke on any attribute added to <entry>. We only read four fields per <entry>.

export function parseEntries(xml) {
  // parseTagValue off keeps a numeric-looking title or id a string.
  const parser = new XMLParser({
    ignoreAttributes: false, attributeNamePrefix: '', htmlEntities: true, parseTagValue: false,
    isArray: name => name === 'entry',
  })
  const str = v => (typeof v === 'string' ? v.trim() : '')
  const entries = []
  for (const e of parser.parse(xml)?.feed?.entry ?? []) {
    const videoId = str(e['yt:videoId'])
    const title = str(e.title)
    const published = str(e.published)
    const thumb = str(e['media:group']?.['media:thumbnail']?.url)
    if (!videoId || !title || !published) continue
    entries.push({
      videoId,
      title,
      published,
      // Prefer the feed's thumbnail; fall back to the deterministic poster URL.
      thumbnail: thumb || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    })
  }
  return entries
}

// ─── Title classification + matchup parsing ────────────────────────────────────

// The matchup separator the league actually uses varies: mostly "@", but some uploads say
// "vs." ("WPBL Highlights: Boston Hunters vs. New York Heights | August 9, 2026"). Accept
// both, matching what parseMatchup already splits on; otherwise a "vs." reel lands as
// 'other', drops out of the rail, and never reaches the Discord highlights channel.
const MATCHUP_SEP = /\s@\s|\svs\.?\s/

export function classify(title) {
  const t = title.toLowerCase()
  // "EXTENDED WPBL Highlights: San Francisco Firebells @ Boston Hunters | August 2, 2026", a quarter
  // of an hour posted weekly since Nov 5, 2026, months after the game. Read as 'highlight' until Dec 8,
  // each one took the top of the Watch page for three days as if it were last night's reel, was posted
  // to Discord as new, and sat on its game card as a second "Highlights".
  if (/\bextended\b/.test(t) && /\bhighlights?\b/.test(t) && MATCHUP_SEP.test(t)) return 'extended'
  if (/\bhighlights?\b/.test(t) && MATCHUP_SEP.test(t)) return 'highlight'
  if (/\bpress conference\b/.test(t)) return 'press'
  if (isFullGameTitle(title)) return 'full_game'
  if (/\bpodcast\b|\bepisode\b|\bep\.?\s*\d|dialogues?\b/.test(t)) return 'podcast'
  return 'other'
}

/**
 * A reel of a whole season: "Top 10 Plays of the WPBL Season!", "All 7 Grand Slams from the WPBL
 * Season!", "The Entire WPBL Season in 19 Minutes". Only "Top N" was read until Oct 30, 2026, so the
 * rest sat in Features under 32 podcast episodes: the best single watches on the page, and the
 * hardest to find.
 */
function isCompilationTitle(title) {
  return /\btop\s+\d+\b|^\s*(?:all \d+|the only \d+|the entire)\b/i.test(title)
}

/**
 * The league's podcast episodes, which the title classifier cannot see and so filed as 'other':
 *
 *   "Skylar Kaplan | Expert Hitter, Pro Ball Player, San Francisco Firebell"
 *   "Lexi Hastings on Falling into Baseball, Social Justice, and Pursuing Your Dreams"
 *   "WPBL Group Chat LIVE! | Fort Myers, FL"
 *
 * A guest's name, then a pipe and their taglines (or "on" and the topic): the weekly episode's own
 * title, poster reading "Episode 26". ONLY FOR AN UPLOAD KNOWN NOT TO BE A SHORT, which is why this is
 * a second step after the probe rather than part of `classify()`: the channel's Shorts use the same
 * pipe ("Eyes on the ball | Watch the WPBL Draft live on YouTube..."), and 'podcast' is one of the
 * kinds whose Short answer is taken as a free "no" (NEVER_SHORT), so reading one from the title alone
 * would stamp a Short as landscape and take it off the clips shelf and out of the Discord channel.
 */
export function refineKind(kind, title, isShort) {
  if (kind !== 'other' || isShort !== false) return kind
  if (/\bgroup chat\b/i.test(title)) return 'podcast'
  // Landscape only, for the reason above: the league's Shorts use the same words.
  if (isCompilationTitle(title)) return 'compilation'
  const guest = /^\s*[^|]{3,60}\s\|\s*\S/.test(title) && !MATCHUP_SEP.test(title) && !parseTitleDate(title)
  const onTopic = /^[A-Z][\p{L}'’.-]+(?: [A-Z][\p{L}'’.-]+){1,2} on [A-Z]/u.test(title)
  return guest || onTopic ? 'podcast' : kind
}

// An episode is half an hour or more; the league's 36 to 124 second trailers for the podcast ("That's
// right, we have a podcast.", "Our Favorite Moments") read as episodes from their titles and were a
// tenth of the Podcast shelf.
const SHORTEST_EPISODE_SECONDS = 10 * 60
// A broadcast is the whole game. The league once uploaded a four-minute reel under a broadcast's
// title (UCuUYhnB8MI, renamed since), which drew as "Full game 2" on its game.
const SHORTEST_BROADCAST_SECONDS = 30 * 60

/**
 * The kind once the length is known: a podcast or a broadcast too short to be one is a feature.
 * Applied wherever a kind is written (the sync, --reclassify, the details step), or each would undo
 * the others. An unknown length leaves the title's answer standing.
 */
export function settleKind(kind, durationSeconds) {
  if (durationSeconds == null) return kind
  if (kind === 'podcast' && durationSeconds < SHORTEST_EPISODE_SECONDS) return 'other'
  if (kind === 'full_game' && durationSeconds < SHORTEST_BROADCAST_SECONDS) return 'other'
  return kind
}

/** Every step that decides a kind, in order: the title, then the Short answer, then the length. */
export function finalKind(channel, titleKind, title, isShort, durationSeconds) {
  const refined = channel.id === LEAGUE_CHANNEL_ID ? refineKind(titleKind, title, isShort) : titleKind
  return settleKind(refined, durationSeconds)
}

/**
 * The league's full-game broadcasts, the whole game as streamed, which were landing in 'other':
 *
 *   "WPBL: Boston Hunters @ San Francisco Firebells | September 6, 2026"
 *   "WPBL Championship: Game 5 | Los Angeles Queens @ San Francisco Firebells | September 22, 2026"
 *   "WPBL: Los Angeles Queens at New York Heights | August 1, 2026"
 *
 * i.e. a "WPBL...:" label, a matchup segment between pipes, and a date, with no "Highlights"
 * (that is the reel, classified above). Deliberately narrower than the reel's rule. The channel
 * also posts hundreds of Shorts with free-form titles, and the only thing that stops one reading
 * as a three-hour broadcast is this shape: the label, the pipe and the date together. " at " is
 * accepted HERE ONLY, because the opening-day broadcast used it, and as a general separator it
 * would make "Pro Women's Baseball at Fenway Park!" a matchup.
 */
const FULL_GAME_SEP = /\s@\s|\svs\.?\s|\sat\s/i
export function isFullGameTitle(title) {
  if (!/^\s*WPBL\b[^|]*:/i.test(title) || !title.includes('|')) return false
  if (/\bhighlights?\b/i.test(title) || !parseTitleDate(title)) return false
  return title.split('|').some(seg => FULL_GAME_SEP.test(seg))
}

/**
 * WPBL from Day 1's titles, which follow their own contract:
 *
 *   "LA Queens vs. NY Heights Highlights | WPBL | Aug. 1, 2026"            regular season
 *   "[GAME 1] LA Queens vs. SF Firebells | WPBL Championship | Sep. 16, 2026"  postseason
 *   "Top 10 Home Runs of the WPBL Season!"                                   compilation
 *
 * Every matchup upload is a condensed game (their own description calls each one "extended
 * highlights and a condensed game recap"), whether or not the title says "Highlights", and the
 * postseason ones do not. A matchup counts only with a readable date beside it: without one
 * there is no game to match, and a guess would put their video on the wrong night.
 * Anything unrecognized is 'other', never a guess at a game.
 */
export function classifyFan(title) {
  if (isCompilationTitle(title)) return 'compilation'
  if (MATCHUP_SEP.test(title) && parseTitleDate(title)) return 'condensed'
  return 'other'
}

/**
 * Is this upload a YouTube Short?
 *
 * `classify()` above reads the title, which is all it can do and all it needs to do: the
 * league's titles announce a highlight reel. Nothing in a title says "vertical", though. Their
 * Shorts are called "FIRST WPBL WALK-OFF" and "Denae Benites GRAND SLAM", and the same `other`
 * bucket also holds three-hour full-game replays and sit-down features, so no keyword separates
 * them. The one exact signal is the URL: youtube.com/shorts/<id> answers 200 for a Short and
 * 303s to /watch for everything else.
 *
 * ONLY AN UNAMBIGUOUS ANSWER COUNTS. Returning null (rather than false) on a 404, a 429, a 5xx
 * or a network error is the whole safety design. YouTube already bot-gates this script from
 * GitHub's datacenter IPs, which is why the RSS path has a browser UA and a retry, and a probe
 * that read a gate as "not a Short" would silently and permanently exclude a clip from the
 * Discord channel. Null means "ask again next run", and the caller never overwrites a value it
 * already has with one.
 */
export async function probeIsShort(videoId, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(`https://www.youtube.com/shorts/${videoId}`, {
      method: 'HEAD',
      redirect: 'manual',
      headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html' },
      signal: AbortSignal.timeout(10_000),
    })
    if (res.status === 200) return true
    // 301/302/303/307/308 to /watch is YouTube saying "this is an ordinary video".
    if (res.status >= 300 && res.status < 400) {
      return (res.headers.get('location') ?? '').includes('/watch') ? false : null
    }
    return null
  } catch {
    return null
  }
}

const MONTHS = {
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5,
  july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
}

// "August 7, 2026" / "August 1st, 2026" / "Aug 7 2026" / "Aug. 1, 2026" / "09/22/26" →
// 'YYYY-MM-DD' (null if unreadable). The numeric form is the league's postseason reels
// ("WPBL Highlights: Championship - Game 5 | ... | 09/22/26"); without it not one of the eleven
// playoff reels matched its game, and nothing said so beyond "(no game match)" in the log.
function parseTitleDate(s) {
  const n = s.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/)
  if (n) {
    const [mo, day] = [Number(n[1]), Number(n[2])]
    const year = n[3].length === 2 ? 2000 + Number(n[3]) : Number(n[3])
    if (mo < 1 || mo > 12 || day < 1 || day > 31) return null
    return `${year}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  }
  // `\s*,?` rather than `,?`: the Aug 22 broadcast is titled "August 22 , 2026", and without the
  // space allowance it matched no game and sat in 'other' with the features.
  const m = s.match(/\b([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s+(\d{4})\b/)
  if (!m) return null
  const monthKey = Object.keys(MONTHS).find(k => k.startsWith(m[1].toLowerCase()))
  if (!monthKey) return null
  const mo = MONTHS[monthKey]
  const day = Number(m[2])
  const year = Number(m[3])
  if (day < 1 || day > 31) return null
  return `${year}-${String(mo + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

// Build a matcher from the team rows so a segment like "Los Angeles" or "Los Angeles Queens"
// or "LA" resolves to the team id. City and nickname both point at the same id.
export function buildTeamResolver(teams) {
  const byPhrase = new Map()
  for (const t of teams) {
    const add = (s) => { if (s) byPhrase.set(s.toLowerCase().trim(), t.id) }
    add(t.city)
    add(t.name)
    add(`${t.city} ${t.name}`)
    add(t.abbr)
    add(t.id)
  }
  // Longest phrases first so "Los Angeles Queens" wins over "Los Angeles" when both match.
  const phrases = [...byPhrase.keys()].sort((a, b) => b.length - a.length)
  return (segment) => {
    const seg = segment.toLowerCase().trim()
    for (const p of phrases) {
      if (seg === p || seg.startsWith(p + ' ') || seg.endsWith(' ' + p) || seg.includes(' ' + p + ' ')) {
        return byPhrase.get(p)
      }
    }
    return null
  }
}

// From a highlight title, pull away/home team ids and the game date. Returns nulls for
// anything it can't read rather than guessing.
export function parseMatchup(title, resolveTeam) {
  // Strip the leading "WPBL Highlights:" (or similar) label and the trailing "| date".
  // The matchup is whichever segment holds the separator, not always the first: the postseason
  // reels put a round in front ("WPBL Highlights: Championship - Game 5 | LA @ SF | 09/22/26").
  const afterColon = title.includes(':') ? title.slice(title.indexOf(':') + 1) : title
  const segments = afterColon.split('|')
  // " at " only for a full-game broadcast, for the reason at isFullGameTitle.
  const matchupPart = segments.find(s => MATCHUP_SEP.test(s))
    ?? (isFullGameTitle(title) ? segments.find(s => FULL_GAME_SEP.test(s))?.replace(/\s+at\s+/i, ' @ ') : undefined)
    ?? segments[0]
  return splitMatchup(matchupPart, title, resolveTeam)
}

// The fan channel's version: no colon label, but a "[GAME 1]" tag in front of a postseason
// matchup and a trailing "Highlights" on a regular-season one. Both are stripped rather than
// left to the resolver's loose matching, which would otherwise be deciding on "heights
// highlights".
export function parseFanMatchup(title, resolveTeam) {
  const matchupPart = title.split('|')[0]
    .replace(/^\s*\[[^\]]*\]\s*/, '')
    .replace(/\s+(extended\s+)?(highlights?|condensed game)\s*$/i, '')
  return splitMatchup(matchupPart, title, resolveTeam)
}

function splitMatchup(matchupPart, title, resolveTeam) {
  const at = matchupPart.split(/\s+@\s+|\s+vs\.?\s+/i)
  if (at.length !== 2) return { away: null, home: null, date: parseTitleDate(title) }
  return {
    away: resolveTeam(at[0]),
    home: resolveTeam(at[1]),
    date: parseTitleDate(title),
  }
}

// Each mirrored channel: how to read its titles, and whether its Shorts are worth probing for.
// The probe exists for the Discord poster, which posts league uploads only, so a channel that
// never reaches Discord never pays for it (and never has a gated request mistaken for an answer).
//
// `dateOverrides` corrects a title that names the wrong day, keyed on the video id because the
// title is the thing that is wrong. Without it the video matches no game (or, worse, the wrong
// one), and a hand fix in the table lasts only until the next --all run re-reads the title.
export const CHANNELS = [
  {
    id: LEAGUE_CHANNEL_ID, label: 'league', classify, parse: parseMatchup, gameKinds: ['highlight', 'extended', 'full_game'], probeShorts: true,
    dateOverrides: {
      // "WPBL Highlights: Boston Hunters @ San Francisco Firebells" with no date at all. Uploaded the
      // night of Aug 28, and that game has no other reel.
      HccwYeRm0GA: '2026-08-28',
      // "Semifinal B - Game 2 | New York Heights @ Los Angeles Queens | Sept. 10": the title kept
      // Game 1's date, so it matched Game 1 (a flip of the same teams) and Game 2 had no reel.
      'vVlCL0H-7no': '2026-09-12',
    },
  },
  {
    id: FAN_RECAPS_CHANNEL_ID, label: 'WPBL from Day 1', classify: classifyFan, parse: parseFanMatchup, gameKinds: ['condensed'], probeShorts: false,
    dateOverrides: {
      // "LA Queens vs. Boston Hunters | Aug. 24": no game was played on the 24th. Uploaded the
      // morning of the 24th, and the 26th's game has a video of its own, so it is LA at BOS, Aug 23.
      OEMYxsFlyDI: '2026-08-23',
    },
  },
]

// ─── Upload sources ─────────────────────────────────────────────────────────
// Both sources return the same normalized entry shape: { videoId, title, published,
// thumbnail }. The Data API is preferred when a key is present (reliable from CI); the
// RSS feed is the keyless fallback.

const sleep = (ms) => new Promise(r => setTimeout(r, ms))

// Latest uploads via the YouTube Data API (playlistItems on the channel's uploads list), or
// every upload under --all.
async function fetchViaApi(channelId) {
  // A real API key is ~39 chars and starts with "AIza". If it doesn't, the most likely
  // mistake is pasting an OAuth client ID / client secret (or a truncated value) instead
  // of an API key. Flag that up front rather than letting YouTube's terse 400 mislead.
  if (!/^AIza[\w-]{35}$/.test(YT_API_KEY)) {
    console.warn(`⚠️   YOUTUBE_API_KEY doesn't look like an API key (got ${YT_API_KEY.length} chars, ` +
      `starts "${YT_API_KEY.slice(0, 4)}"). It should be ~39 chars starting "AIza". ` +
      `Create one under APIs & Services → Credentials → Create credentials → API key.`)
  }
  // Redacted fingerprint of the key the runner actually received: enough to spot a
  // truncated/padded/whitespaced secret without exposing the key (and it's the user's
  // own private log). If len != 39 or the prefix isn't "AIzaSy", the secret value is wrong.
  const k = YT_API_KEY
  console.log(`🔑  key fingerprint: len=${k.length} prefix="${k.slice(0, 6)}" suffix="${k.slice(-4)}" ` +
    `looksValid=${/^AIza[\w-]{35}$/.test(k)}`)

  // A real channel id is "UC" + 22 chars; the uploads playlist is the same with "UU".
  // Guard so a misconfigured/empty channel id fails loudly instead of sending "UU".
  const playlist = 'UU' + channelId.slice(2)
  if (!/^UC[\w-]{22}$/.test(channelId)) {
    throw new Error(`Bad channel id "${channelId}" → playlist "${playlist}". ` +
      `Unset the WPBL_YT_CHANNEL_ID repo variable (or set it to a UC… id).`)
  }
  console.log(`📼  playlistId=${playlist} (channel ${channelId})${ALL ? ', every page' : ''}`)

  const items = []
  let pageToken = ''
  do {
    const url = 'https://www.googleapis.com/youtube/v3/playlistItems?part=snippet' +
      `&maxResults=${ALL ? 50 : 25}&playlistId=${playlist}&key=${encodeURIComponent(YT_API_KEY)}` +
      (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '')
    const res = await fetch(url)
    const json = await res.json().catch(() => null)
    if (!res.ok) {
      const err = json?.error?.errors?.[0] ?? {}
      // Full raw error so the precise reason/location is unambiguous. Common cases:
      //   400 badRequest "API key not valid" → wrong/typo'd key, or wrong GCP project
      //   403 accessNotConfigured            → enable "YouTube Data API v3" in that project
      //   403 quotaExceeded                  → daily quota used up
      console.error(`❌  Data API raw error: ${JSON.stringify(json?.error ?? { status: res.status })}`)
      throw new Error(`Data API HTTP ${res.status}: ${json?.error?.message ?? res.statusText}` +
        `${err.reason ? ` (${err.reason}${err.location ? ` @ ${err.location}` : ''})` : ''}`)
    }
    items.push(...(json?.items ?? []))
    pageToken = ALL ? json?.nextPageToken ?? '' : ''
  } while (pageToken)

  return items.map(it => {
    const s = it.snippet ?? {}
    const thumb = s.thumbnails?.maxres?.url ?? s.thumbnails?.high?.url ?? s.thumbnails?.medium?.url
    const vid = s.resourceId?.videoId
    return {
      videoId: vid,
      title: s.title ?? '',
      published: s.publishedAt ?? new Date().toISOString(),
      thumbnail: thumb ?? (vid ? `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` : null),
    }
  }).filter(e => e.videoId && e.title)
}


// Latest uploads via the public RSS feed. Retried a few times because CI runners hit
// intermittent bot-gate 404/5xx responses that a moment later succeed.
async function fetchViaRss(channelId) {
  const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`
  const headers = { 'user-agent': BROWSER_UA, accept: 'application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8' }
  let last = ''
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(feedUrl, { headers, redirect: 'follow' })
    if (res.ok) return parseEntries(await res.text())
    last = `${res.status} ${res.statusText}`
    console.warn(`   RSS attempt ${attempt}/4 → ${last}${attempt < 4 ? ', retrying…' : ''}`)
    if (attempt < 4) await sleep(1500 * attempt)
  }
  throw new Error(`RSS feed failed after retries: ${last}`)
}

// Pick a source. When a key is set the Data API is authoritative: we do NOT silently fall
// back to RSS on failure, because that masks the real (fixable) API error behind RSS's own
// unreliable 404. Only when there is no key do we use RSS (YouTube's abandoned, flaky feed).
async function fetchEntries(channelId) {
  if (YT_API_KEY) {
    const e = await fetchViaApi(channelId)
    console.log(`📺  ${e.length} videos via Data API`)
    return e
  }
  console.warn('⚠️   No YOUTUBE_API_KEY set, trying the public RSS feed, which YouTube 404s ' +
    'intermittently from CI. Set YOUTUBE_API_KEY for a reliable source.')
  const e = await fetchViaRss(channelId)
  console.log(`📺  ${e.length} videos via RSS`)
  return e
}

/**
 * What one upload is and which game it belongs to, from its title alone.
 *
 * `gameByKey` is keyed `date|away|home`. When the title names the teams the other way round
 * (the fan channel writes "LA Queens vs. NY Heights" whichever team was at home) the flip is
 * tried, and the hints are then taken from the GAME rather than the title, so the card's
 * "away @ home" badges say what happened rather than what the title's word order implied.
 */
export function resolveVideo(channel, title, resolveTeam, gameByKey, videoId = null) {
  const kind = channel.classify(title)
  let away = null, home = null, date = null, gameId = null
  if (channel.gameKinds.includes(kind)) {
    ({ away, home, date } = channel.parse(title, resolveTeam))
    date = channel.dateOverrides?.[videoId] ?? date
    if (away && home && date) {
      gameId = gameByKey.get(`${date}|${away}|${home}`) ?? null
      if (!gameId) {
        gameId = gameByKey.get(`${date}|${home}|${away}`) ?? null
        if (gameId) [away, home] = [home, away]
      }
    }
  }
  return { kind, away, home, date, gameId }
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  const { data: teams, error: teamErr } = await supabase.from('wpbl_teams').select('id, city, name, abbr')
  if (teamErr) throw new Error(`Loading teams failed: ${teamErr.message}`)
  const resolveTeam = buildTeamResolver(teams ?? [])

  // Pull the games we might match against once, then resolve in memory. The feed window is
  // small, so this is a single cheap read rather than one lookup per video.
  const { data: games, error: gameErr } = await supabase
    .from('wpbl_games')
    .select('id, game_date, home_team_id, away_team_id')
  if (gameErr) throw new Error(`Loading games failed: ${gameErr.message}`)
  // Key: `date|away|home`.
  const gameByKey = new Map()
  for (const g of games ?? []) gameByKey.set(`${g.game_date}|${g.away_team_id}|${g.home_team_id}`, g.id)

  if (RECLASSIFY) { await reclassifyStored(resolveTeam, gameByKey); return }
  if (RELINK) { await tagClips({ all: true }); return }

  // One channel failing does not stop the other: the RSS path 404s intermittently from CI, and
  // a bad read of the league's feed is no reason to leave the fan channel's new upload unsynced.
  // The run still exits non-zero, so the failure shows in Actions.
  const failures = []
  for (const channel of CHANNELS) {
    console.log(`\n── ${channel.label} (${channel.id})`)
    try {
      await syncChannel(channel, resolveTeam, gameByKey)
    } catch (err) {
      console.error(`❌  ${channel.label}: ${err.message}`)
      failures.push(channel.label)
    }
  }
  console.log('\n── video details')
  try {
    await refreshVideoDetails(resolveTeam, gameByKey)
  } catch (err) {
    console.error(`❌  video details: ${err.message}`)
    failures.push('video details')
  }
  console.log('\n── clip tags')
  try {
    await tagClips({ all: false })
  } catch (err) {
    console.error(`❌  clip tags: ${err.message}`)
    failures.push('clip tags')
  }
  if (failures.length) throw new Error(`Sync failed for: ${failures.join(', ')}`)
}

// Every row of a query, paged, with a deterministic order: PostgREST caps a bare select at 1000.
async function readAll(label, build) {
  const out = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999)
    if (error) throw new Error(`${label}: ${error.message}`)
    out.push(...(data ?? []))
    if ((data ?? []).length < 1000) return out
  }
}

// How far back a scheduled run re-tags. A clip is often posted before the ingest has the play it
// shows (the league posts mid-game; plays land every two minutes but the box score can lag), so
// a clip is re-tried on every run for three days, not just the run that first sees it.
const RETAG_WINDOW_MS = 72 * 3600 * 1000
// A clip's game started at most this long before it went up (EVENT_WINDOW in wpbl-clip-tags.mjs),
// so this is how far back before the oldest clip the games and plays are read.
const CLIP_GAME_LOOKBACK_MS = 49 * 3600 * 1000

// The kinds that are one game's own video, filed under the game by `game_id`, and so never tagged.
const GAME_KINDS = new Set(CHANNELS.flatMap(c => c.gameKinds))

/**
 * Tag uploads with the game, at-bat, players and team they show (wpbl_video_tags). Shorts by
 * matching each title (or description) against play-by-play; every other upload that is not a
 * game's own video (podcast episodes, compilations, features, press conferences) by the full names
 * and the team in its title, which is how a player's page finds their episode of the podcast. The
 * matching is scripts/wpbl-clip-tags.mjs; this loads its inputs and writes its answers.
 *
 * A scheduled run re-tags the last RETAG_WINDOW's uploads and reads the plays only of the games
 * that could hold its Shorts, which in the offseason is nothing at all. --relink does every upload.
 *
 * A 'manual' tag is never overwritten or deleted. An automatic tag whose upload no longer matches is
 * deleted, so a fix to the matcher can take a wrong tag away as well as add a right one.
 */
async function tagClips({ all }) {
  const since = all ? null : new Date(Date.now() - RETAG_WINDOW_MS).toISOString()
  const uploads = await readAll('Loading uploads', () => {
    let q = supabase.from('wpbl_videos').select('video_id, title, description, published_at, kind, is_short, game_id')
    if (since) q = q.gte('published_at', since)
    return q.order('video_id')
  })
  const shorts = uploads.filter(v => v.is_short === true)
  const features = uploads.filter(v => v.is_short !== true && !v.game_id && !GAME_KINDS.has(v.kind))
  if (shorts.length + features.length === 0) { console.log('Nothing to tag.'); return }

  // Every game and every line: a feature's player is placed on a team by the nearest game either
  // side of it, which can be months away. Plays only where a Short could be from.
  const oldest = shorts.length ? Math.min(...shorts.map(v => Date.parse(v.published_at))) : Infinity
  const games = await readAll('Loading games', () => supabase.from('wpbl_games')
    .select('id, game_date, start_time, home_team_id, away_team_id, status').order('id'))
  const playGameIds = games
    .filter(g => all || clipGameStartMs(g.game_date, g.start_time) >= oldest - CLIP_GAME_LOOKBACK_MS)
    .map(g => g.id)
  const [players, teams] = await Promise.all([
    readAll('Loading players', () => supabase.from('wpbl_players').select('id, name').order('id')),
    readAll('Loading teams', () => supabase.from('wpbl_teams').select('id, city, name, abbr').order('id')),
  ])
  const lines = (table) => readAll(`Loading ${table}`, () =>
    supabase.from(table).select('game_id, player_id, team_id').order('game_id').order('player_id'))
  // `.in()` on every game would be a URL of 40 uuids for a full relink, well within limits; an
  // empty window reads nothing.
  const plays = shorts.length === 0 || playGameIds.length === 0 ? Promise.resolve([]) : readAll('Loading wpbl_game_plays', () =>
    supabase.from('wpbl_game_plays').select('game_id, sequence, inning, half, team_id, batter_id, event_type, runs_scored, narrative')
      .in('game_id', playGameIds).order('game_id').order('sequence'))
  const [batting, pitching, playRows] = await Promise.all([lines('wpbl_batting_lines'), lines('wpbl_pitching_lines'), plays])
  const ctx = buildClipContext({ players, teams, games, lines: [...batting, ...pitching], plays: playRows })

  const ids = [...shorts, ...features].map(v => v.video_id)
  const existing = []
  for (let i = 0; i < ids.length; i += 200) {
    existing.push(...await readAll('Loading tags', () => supabase.from('wpbl_video_tags')
      .select('video_id, method').in('video_id', ids.slice(i, i + 200)).order('video_id')))
  }
  const manual = new Set(existing.filter(t => t.method === 'manual').map(t => t.video_id))
  const tagged = new Set(existing.map(t => t.video_id))

  const upserts = []
  const drops = []
  const counts = {}
  const tagOne = (v, tagger, label) => {
    if (manual.has(v.video_id)) { counts.manual = (counts.manual ?? 0) + 1; return }
    const tag = tagger(v, ctx)
    const key = `${label} ${tag?.method ?? 'none'}`
    counts[key] = (counts[key] ?? 0) + 1
    if (tag) upserts.push({ video_id: v.video_id, ...tag, matched_at: new Date().toISOString() })
    else if (tagged.has(v.video_id)) drops.push(v.video_id)
  }
  for (const v of shorts) tagOne(v, tagClip, 'Short')
  for (const v of features) tagOne(v, tagFeature, 'feature')
  const summary = Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ')
  if (DRY_RUN) { console.log(`🧪  Dry run: ${shorts.length} Shorts, ${features.length} features: ${summary}; would drop ${drops.length}`); return }
  for (let i = 0; i < upserts.length; i += 500) {
    const { error } = await supabase.from('wpbl_video_tags').upsert(upserts.slice(i, i + 500), { onConflict: 'video_id' })
    if (error) throw new Error(`Tag upsert failed: ${error.message}`)
  }
  if (drops.length) {
    const { error } = await supabase.from('wpbl_video_tags').delete().in('video_id', drops).neq('method', 'manual')
    if (error) throw new Error(`Tag delete failed: ${error.message}`)
  }
  console.log(`✅  ${shorts.length} Shorts, ${features.length} features: ${summary}; dropped ${drops.length}`)
}

// A row is rewritten at least this often even when nothing else about it changes, because the
// league's blocks are rights windows that end without the video being touched, and the view count
// moves every day. Without the floor every run would write every row for a view count nobody needs
// to the minute.
const DETAILS_RECHECK_MS = 24 * 3600 * 1000
// YouTube's longest Short. Anything longer is landscape, whatever the probe could not say.
const LONGEST_SHORT_SECONDS = 180

/** "PT1H2M3S" as seconds, or null for anything else (a live stream reads "P0D" until it ends). */
export function parseIsoDuration(iso) {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso ?? '')
  if (!m || (!m[1] && !m[2] && !m[3])) return null
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)
}

/**
 * Is this upload a Short, now its length is known? Only ever settles an unknown (null) answer: a
 * probe's answer stands. Longer than a Short can be is a free "no", which is what clears the 48
 * uploads no probe ever answered: the fan channel is never probed, and the rest were gated.
 */
export function settleIsShort(isShort, durationSeconds) {
  if (isShort != null) return isShort
  return durationSeconds != null && durationSeconds > LONGEST_SHORT_SECONDS ? false : null
}

// A stream scheduled this long ago that never started is not coming: 36MGGNcxYe8, a postgame press
// conference set up on Aug 5, 2026, still read "This live event will begin in a few moments" in December.
const NEVER_AIRED_MS = 24 * 3600 * 1000
// More missing than this in one run is YouTube answering badly, not the league deleting a tenth of its
// channel overnight: nothing is stamped, and the step fails so the run shows red.
const MOST_GONE_AT_ONCE = 0.1

/**
 * Whether YouTube no longer plays an upload: the API does not return it (deleted, or made private), or
 * it is a stream that never aired. `item` is the videos.list entry, or undefined.
 *
 * NEVER AIRED IS "NO LENGTH, NEVER STARTED, A DAY PAST DUE", not `liveBroadcastContent: 'upcoming'`.
 * The first version keyed on that flag and the scheduled start, and 36MGGNcxYe8 carries neither on
 * the Data API (Dec 8, 2026): it came back as an ordinary upload of length P0D with no views, and the
 * first run of the details step un-hid it. Every upload that has played has a length, and a stream
 * that is on has an actual start, so neither is caught. Due is the scheduled start when there is one,
 * so a stream set up weeks ahead stays listed until its day.
 */
export function goneFromYouTube(item, nowMs) {
  if (!item) return true
  const live = item.liveStreamingDetails
  if (live?.actualStartTime || parseIsoDuration(item.contentDetails?.duration) != null) return false
  const due = Date.parse(live?.scheduledStartTime ?? item.snippet?.publishedAt ?? '')
  return Number.isFinite(due) && nowMs - due > NEVER_AIRED_MS
}

/**
 * Title, description, length, view count, where each upload plays, and whether it still does, from
 * one Data API read.
 *
 * WHY THE REGIONS. The league's full-game broadcasts are blocked in the United States, and an embed
 * of a blocked video is a black box reading "Video unavailable". The site hides a video the viewer's
 * country cannot play (playableIn in src/wpbl/videoChannels.ts), and this is the only source for
 * that: nothing in a title says it.
 *
 * WHY THE TITLE. The channel read only ever sees the latest 25 uploads, and the league renames old
 * ones: UCuUYhnB8MI went up under a broadcast's title and was renamed to the reel it is, which the
 * site never saw. A new title is classified and matched to its game again here.
 *
 * GONE. A video YouTube no longer plays is stamped `gone_at`, which the public read hides (migration
 * 20261208071032), and unstamped if it comes back. Never on a run where too many go missing at once.
 *
 * Every upload, Shorts included: videos.list costs one quota unit per 50 ids however many parts it
 * asks for, so the whole catalog is about 10 units a run against a daily 10,000. Without a Data API
 * key there is no way to ask, and the columns are left as they are: a null region reads as "plays
 * everywhere", which shows the catalog rather than hiding it on a missing secret.
 */
async function refreshVideoDetails(resolveTeam, gameByKey) {
  if (!YT_API_KEY) { console.log('No YOUTUBE_API_KEY, skipping.'); return }
  const rows = await readAll('Loading stored videos', () => supabase.from('wpbl_videos')
    .select('video_id, channel_id, title, description, kind, game_id, away_hint, home_hint, game_date_hint, is_short, duration_seconds, region_allowed, region_blocked, region_checked_at, gone_at')
    .order('video_id'))
  const items = new Map()
  for (let i = 0; i < rows.length; i += 50) {
    const batch = rows.slice(i, i + 50)
    const url = 'https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,statistics,liveStreamingDetails' +
      `&id=${batch.map(r => r.video_id).join(',')}&key=${encodeURIComponent(YT_API_KEY)}`
    const res = await fetch(url)
    const json = await res.json().catch(() => null)
    if (!res.ok) throw new Error(`Data API HTTP ${res.status}: ${json?.error?.message ?? res.statusText}`)
    for (const it of json?.items ?? []) items.set(it.id, it)
  }
  const now = Date.now()
  const missingIds = rows.filter(r => !items.has(r.video_id)).map(r => r.video_id)
  const trustGone = missingIds.length <= Math.max(5, rows.length * MOST_GONE_AT_ONCE)
  if (!trustGone) console.error(`❌  ${missingIds.length} of ${rows.length} not returned; stamping none gone`)

  const sameList = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
  let changed = 0, blocked = 0, gone = 0, settled = 0, renamed = 0
  for (const r of rows) {
    const item = items.get(r.video_id)
    const isGone = goneFromYouTube(item, now)
    if (isGone) gone++
    if (!item) {
      if (!trustGone || r.gone_at) continue
      console.log(`  • ${r.video_id}  gone: ${r.title}`)
      if (DRY_RUN) continue
      const { error } = await supabase.from('wpbl_videos').update({ gone_at: new Date().toISOString() }).eq('video_id', r.video_id)
      if (error) throw new Error(`Update of ${r.video_id} failed: ${error.message}`)
      continue
    }
    const rr = item.contentDetails?.regionRestriction ?? null
    // Sorted, so the same restriction in a different order is not a change.
    const allowed = rr?.allowed?.length ? [...rr.allowed].sort() : null
    const blockedIn = rr?.blocked?.length ? [...rr.blocked].sort() : null
    if (allowed || blockedIn) blocked++
    const duration = parseIsoDuration(item.contentDetails?.duration) ?? r.duration_seconds ?? null
    const views = item.statistics?.viewCount != null ? Number(item.statistics.viewCount) : null
    const isShort = settleIsShort(r.is_short, duration)
    const title = item.snippet?.title?.trim() || r.title
    const description = item.snippet?.description ?? r.description ?? null
    const channel = CHANNELS.find(c => c.id === r.channel_id)
    // A renamed upload is read again from its new title, game and all; otherwise the stored kind
    // stands, settled by what this read now knows (see refineKind and settleKind).
    const fromTitle = title !== r.title && channel ? resolveVideo(channel, title, resolveTeam, gameByKey, r.video_id) : null
    const kind = channel ? finalKind(channel, fromTitle?.kind ?? r.kind, title, isShort, duration) : r.kind
    const goneAt = isGone ? r.gone_at ?? new Date().toISOString() : null
    const patch = {
      region_allowed: allowed, region_blocked: blockedIn, duration_seconds: duration, view_count: views,
      is_short: isShort, kind, title, description, gone_at: goneAt,
      ...(fromTitle ? { game_id: fromTitle.gameId, away_hint: fromTitle.away, home_hint: fromTitle.home, game_date_hint: fromTitle.date } : null),
    }
    const stale = !r.region_checked_at || now - Date.parse(r.region_checked_at) > DETAILS_RECHECK_MS
    const differs = Object.entries(patch).some(([k, v]) => k !== 'view_count' && (Array.isArray(v) || Array.isArray(r[k]) ? !sameList(r[k], v) : (r[k] ?? null) !== (v ?? null)))
    if (!differs && !stale) continue
    if (differs) changed++
    if ((r.is_short ?? null) !== isShort) settled++
    if (fromTitle) { renamed++; console.log(`  • ${r.video_id}  renamed: "${r.title}" → "${title}" [${kind}]`) }
    if ((r.gone_at == null) !== (goneAt == null)) console.log(`  • ${r.video_id}  ${goneAt ? 'gone' : 'back'}: ${title}`)
    if (!sameList(r.region_allowed, allowed) || !sameList(r.region_blocked, blockedIn)) {
      console.log(`  • ${r.video_id}  ${allowed ? `only ${allowed.join(' ')}` : blockedIn ? `blocked in ${blockedIn.length} (${blockedIn.includes('US') ? 'incl. US' : 'not US'})` : 'everywhere'}`)
    }
    if (DRY_RUN) continue
    const { error } = await supabase.from('wpbl_videos')
      .update({ ...patch, region_checked_at: new Date().toISOString() })
      .eq('video_id', r.video_id)
    if (error) throw new Error(`Update of ${r.video_id} failed: ${error.message}`)
  }
  console.log(`${DRY_RUN ? '🧪  Dry run: ' : '✅  '}${rows.length} checked, ${blocked} restricted somewhere, ${changed} changed, ${renamed} renamed, ${settled} settled as landscape, ${gone} gone`)
  if (!trustGone) throw new Error(`${missingIds.length} videos not returned at once`)
}

async function syncChannel(channel, resolveTeam, gameByKey) {
  const entries = await fetchEntries(channel.id)
  if (entries.length === 0) { console.log('Nothing to upsert.'); return }

  // What we already know about these ids, so the probe below runs on new uploads only. Two
  // reasons this matters. The sync runs 20 times a day over the same ~15 videos, so probing
  // blind would be 300 requests a day to a host that already bot-gates us. And the upsert
  // rewrites every column it names: re-probing and getting null from a gated request would
  // ERASE a Short we had correctly identified, which is worse than never having identified it.
  const { data: knownRows, error: knownErr } = await supabase
    .from('wpbl_videos').select('video_id, is_short, duration_seconds').in('video_id', entries.map(e => e.videoId))
  if (knownErr) throw new Error(`Loading known videos failed: ${knownErr.message}`)
  const knownShort = new Map((knownRows ?? []).map(r => [r.video_id, r.is_short]))
  const knownLength = new Map((knownRows ?? []).map(r => [r.video_id, r.duration_seconds]))

  const rows = []
  for (const e of entries) {
    const { kind: titleKind, away, home, date, gameId } = resolveVideo(channel, e.title, resolveTeam, gameByKey, e.videoId)
    // A highlight reel, a broadcast, a press conference and a podcast are never Shorts, so their
    // answer is free. Everything else is asked once, ever, and the answer is remembered. A channel
    // that does not probe leaves the column at whatever it holds, which for a new row is null:
    // undetermined.
    const isShort = NEVER_SHORT.has(titleKind)
      ? false
      : knownShort.get(e.videoId) ?? (channel.probeShorts && !DRY_RUN ? await probeIsShort(e.videoId) : null)
    // After the probe, never before it: see refineKind.
    const kind = finalKind(channel, titleKind, e.title, isShort, knownLength.get(e.videoId))
    rows.push({
      video_id: e.videoId,
      channel_id: channel.id,
      title: e.title,
      published_at: e.published,
      thumbnail_url: e.thumbnail,
      kind,
      game_id: gameId,
      away_hint: away,
      home_hint: home,
      game_date_hint: date,
      is_short: isShort,
      updated_at: new Date().toISOString(),
    })
    const tag = channel.gameKinds.includes(kind)
      ? `[${kind}] ${gameId ? `→ game ${gameId.slice(0, 8)}` : '→ (no game match)'}`
      : `[${kind}${isShort === true ? ', short' : isShort == null ? ', short?' : ''}]`
    console.log(`  • ${e.title}  ${tag}`)
  }

  const matched = rows.filter(r => r.game_id).length
  if (DRY_RUN) {
    console.log(`🧪  Dry run: would upsert ${rows.length} videos (${matched} matched to a game)`)
    return
  }
  const { error: upErr } = await supabase.from('wpbl_videos').upsert(rows, { onConflict: 'video_id' })
  if (upErr) throw new Error(`Upsert failed: ${upErr.message}`)
  console.log(`✅  Upserted ${rows.length} videos (${matched} matched to a game)`)
}

// Kinds whose answer to "is this a Short" is known from the title. The fan channel posts no Shorts
// at all, so its two kinds are on the list; 'other' from it stays unknown, as from any channel.
const NEVER_SHORT = new Set(['highlight', 'extended', 'full_game', 'press', 'podcast', 'condensed', 'compilation'])

// --reclassify: see RECLASSIFY. Writes only the columns the title decides, and only on rows whose
// answer changed, so a run with nothing to do writes nothing. `is_short` is written only where the
// new kind settles it: a probed answer is never replaced by a guess. A title that names the wrong
// day is corrected by the channel's `dateOverrides`, here exactly as in the sync.
async function reclassifyStored(resolveTeam, gameByKey) {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('wpbl_videos')
      .select('video_id, channel_id, title, kind, game_id, away_hint, home_hint, game_date_hint, is_short, duration_seconds')
      .order('video_id').range(from, from + 999)
    if (error) throw new Error(`Loading stored videos failed: ${error.message}`)
    rows.push(...(data ?? []))
    if ((data ?? []).length < 1000) break
  }
  let changed = 0
  for (const r of rows) {
    const channel = CHANNELS.find(c => c.id === r.channel_id)
    if (!channel) continue
    const { kind: titleKind, away, home, date, gameId } = resolveVideo(channel, r.title, resolveTeam, gameByKey, r.video_id)
    // The stored probe answer stands in for the probe: see refineKind.
    const kind = finalKind(channel, titleKind, r.title, r.is_short, r.duration_seconds)
    const patch = { kind, game_id: gameId, away_hint: away, home_hint: home, game_date_hint: date }
    if (NEVER_SHORT.has(titleKind) && r.is_short !== false) patch.is_short = false
    if (Object.entries(patch).every(([k, v]) => (r[k] ?? null) === (v ?? null))) continue
    changed++
    console.log(`  • ${r.title}  [${r.kind} → ${kind}${gameId ? ` → game ${gameId.slice(0, 8)}` : ''}]`)
    if (DRY_RUN) continue
    const { error } = await supabase.from('wpbl_videos')
      .update({ ...patch, updated_at: new Date().toISOString() }).eq('video_id', r.video_id)
    if (error) throw new Error(`Update of ${r.video_id} failed: ${error.message}`)
  }
  console.log(`${DRY_RUN ? '🧪  Dry run: would change' : '✅  Changed'} ${changed} of ${rows.length} stored videos`)
}

if (IS_ENTRYPOINT) {
  main().catch(err => { console.error('❌ ', err.message); process.exit(1) })
}
