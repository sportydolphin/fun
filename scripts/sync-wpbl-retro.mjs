#!/usr/bin/env node
/**
 * sync-wpbl-retro.mjs: pull the per-game facts the league's own feed does not carry.
 *
 * WHAT IT IS. RetroWPBL (github.com/exu6jh/RetroWPBL) is an independent, hand-made
 * transcription of this season into Retrosheet format, used with the transcriber's explicit
 * permission (granted Aug 21, 2026). Its event files open with `info` records, and four of
 * them exist nowhere in stats.womensprobaseballleague.com:
 *
 *   starttime   first pitch, local
 *   timeofgame  length of the game in minutes
 *   umphome …   the crew
 *   temp/sky/…  the weather
 *
 * `timeofgame` is the reason this job exists. Game duration was investigated against the
 * league feed and found underivable: no duration field, no first-pitch field, `completed_at`
 * is a processing timestamp, and plays carry no timestamps at all. This is the only source
 * for it that we have permission to use.
 *
 * WHAT IT WRITES. wpbl_game_details, keyed on our game id, one row per transcribed game.
 * NOT wpbl_games, which is the feed's mirror: wpbl-ingest rewrites that row every two
 * minutes and would erase anything else written into it, slowly and with no trace.
 *
 * And since Dec 1, 2026, every record of every matched game into wpbl_retro_records, and their
 * player ids matched to ours into wpbl_retro_players. The owner made RetroWPBL the final layer
 * over the league feed that day, and a final layer is resolved from its source, so the source
 * is kept. Stored, never rendered: see the migration that added both tables.
 *
 * PLAYOFFS INCLUDED. The postseason lives in its own folder upstream and was never read until
 * the same day, so the ten 2026 playoff games had no details row.
 *
 * THE SOURCE LAGS, AND THAT IS NORMAL. One person transcribing by hand covers fewer games
 * than the league plays: 11 against our 16 finals on the day this shipped. A game with no
 * row is "not written up yet". The job therefore never deletes, never warns about a missing
 * game, and reports coverage rather than treating a gap as a failure.
 *
 * MATCHING. Their game id is home team + date + game number, in their own team codes
 * (BSH/LAQ/NYH/SFF against our BOS/LA/NY/SF). Games are matched on (date, home team), which
 * is unique in a league that plays at one park: two games on Aug 8 are distinguishable by
 * home side, and the `number` field is 0 on every row because there are no doubleheaders.
 * A game that does not match is COUNTED AND SKIPPED, never guessed at.
 *
 * Usage:
 *   npm run retro-sync                  # fetch, match, upsert
 *   npm run retro-sync -- --dry-run     # fetch, match, report, write nothing
 *
 * Credentials: SUPABASE_DB_URL, the same connection string `npm run migrate` uses, for the
 * same reason watch-wpbl-tracking.mjs uses it: this is owner-only bookkeeping over a handful
 * of rows, and a laptop that can run migrations can run this without a service-role key
 * sitting in .env.
 */

import pg from 'pg'
import { pathToFileURL } from 'node:url'
import { fetchSeasonFiles } from './check-wpbl-retro-stats.mjs'
import { fetchChadwickInputs, runCwevent, CHADWICK_VERSION } from './chadwick.mjs'

const args = new Set(process.argv.slice(2))
const DRY_RUN = args.has('--dry-run')

const REPO = 'exu6jh/RetroWPBL'
// alldata/ since Oct 9, 2026: see the RAW in check-wpbl-retro-stats.mjs.
const RAW = `https://raw.githubusercontent.com/${REPO}/main/alldata`
const API = `https://api.github.com/repos/${REPO}`

/** Their team codes to ours. Hard-coded rather than fuzzy-matched: four teams, and a wrong
 *  guess here silently attaches one game's weather to a different game. */
export const TEAM_CODES = Object.freeze({ BSH: 'BOS', LAQ: 'LA', NYH: 'NY', SFF: 'SF' })

/** The park ids they use, to the names their ballparks.csv gives. One entry today. */
const PARKS = Object.freeze({ SPR03: 'Lanphier Park' })

// Retrosheet writes "(none)" where a field is empty, which is not the same as absent: it
// means the transcriber looked and there was nobody there (a two-umpire crew has no third
// base umpire). Both become null; the distinction is not one any reader here can use.
const NONE = /^\(none\)$/i
const clean = (v) => {
  const s = (v ?? '').trim()
  return !s || NONE.test(s) ? null : s
}

const int = (v) => {
  const s = clean(v)
  if (s == null) return null
  const n = Number.parseInt(s, 10)
  return Number.isFinite(n) ? n : null
}

/**
 * Split one event file into its games' `info` blocks.
 *
 * Reads only the `id`, `info` and umpire-change lines, because that is all the details row
 * needs. Every record, plays included, is stored separately by `parseRecords`.
 *
 * Exported, and this file is imported by its test rather than reimplemented in it: the parser
 * IS the job, and a copy living in the test would keep passing while this drifted.
 */
export function parseEventFile(text) {
  const games = []
  let current = null
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('id,')) {
      if (current) games.push(current)
      current = { id: line.slice(3).trim(), info: {}, umpChanges: [] }
      continue
    }
    if (!current) continue
    // Crews move mid-game, and the `info` records are the assignment at first pitch only.
    // A change is a free-text comment: com,"umpchange,6,umphome,monaa701". Read out of the
    // hundreds of other `com` lines (which are the transcriber's prose about a play) by that
    // one leading token; everything else is ignored.
    if (line.startsWith('com,')) {
      const m = /^com,"umpchange,\s*(\d+)\s*,\s*([a-z0-9]+)\s*,\s*([a-z0-9-]+)"/i.exec(line)
      if (m) current.umpChanges.push({ inning: Number(m[1]), position: m[2], id: m[3] })
      continue
    }
    if (!line.startsWith('info,')) continue
    // info,key,value, and a value may itself contain commas, so split on the first two only.
    const rest = line.slice(5)
    const comma = rest.indexOf(',')
    if (comma < 0) continue
    current.info[rest.slice(0, comma).trim()] = rest.slice(comma + 1).trim()
  }
  if (current) games.push(current)
  return games
}

/**
 * One parsed game into the row shape wpbl_game_details holds, minus the game_id, which only
 * a lookup against our schedule can supply.
 *
 * `date` comes back as their `info,date` (2026/08/01) normalized to ISO, and `homeCode` as
 * OUR team id, because those two are the match key and the caller should not have to know
 * their vocabulary to use it.
 */
export function toDetails(game) {
  const i = game.info
  const date = (clean(i.date) ?? '').replace(/\//g, '-')
  const homeCode = TEAM_CODES[clean(i.hometeam) ?? '']
  const parkId = clean(i.site)
  // Everyone who worked, starting crew first then anyone who came in, de-duplicated in order.
  // A crew member who merely MOVES (plate to first, say) is already in the list and must not
  // appear twice; a new arrival is appended.
  const crew = []
  for (const id of [clean(i.umphome), clean(i.ump1b), clean(i.ump2b), clean(i.ump3b),
    ...(game.umpChanges ?? []).map(c => c.id)]) {
    if (id && !crew.includes(id)) crew.push(id)
  }
  return {
    crew,
    retro_game_id: game.id,
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    homeTeamId: homeCode ?? null,
    first_pitch_local: clean(i.starttime),
    duration_minutes: int(i.timeofgame),
    ump_home: clean(i.umphome),
    ump_first: clean(i.ump1b),
    ump_second: clean(i.ump2b),
    ump_third: clean(i.ump3b),
    temp_f: int(i.temp),
    wind_dir: clean(i.winddir),
    sky: clean(i.sky),
    precip: clean(i.precip),
    field_cond: clean(i.fieldcond),
    park_id: parkId,
    park_name: parkId ? PARKS[parkId] ?? null : null,
  }
}

/**
 * Their ids ("dinek701") are meaningless to a reader, so umpires are stored by name.
 *
 * TWO SOURCES, AND THE SECOND IS NOT OPTIONAL. UMPIRES2026.txt is the obvious id-to-name
 * table and it is STALE: it lists five officials, and Emilie Herpick (herpe701) debuted on
 * Aug 12 without being added to it, so the first sync shipped the literal string "herpe701"
 * onto a game page. biofile.csv carries every person in the project, umpires included, and it
 * is the one that gets maintained. Read both, biofile first, so a name that exists anywhere
 * upstream is found.
 *
 * Also picks up Emma Charlesworth-Seiler, whose id is in the coach range (chare601) because
 * she is one, and who has umpired a game anyway.
 *
 * NAMES COME OUT SHORT, and the id is what makes that safe. Both files put "Thomas McKeen"
 * and "Elliott Dine" in the LAST column, which reads as a two-word surname and rendered as
 * "Janet Thomas McKeen" on a game page. They are middle or maiden names: a Retrosheet id is
 * the first four letters of the SURNAME plus the first initial, so `mckej701` says the
 * surname is McKeen and `dinek701` says it is Dine. Reporting on this crew calls her Kelly
 * Dine. `surnameFromId` below uses that, rather than a guess like "take the last word",
 * because the guess is wrong for a genuine two-word surname and this is somebody's name.
 */
/**
 * Which word of a LAST field is the surname, decided by the person's own id.
 *
 * A Retrosheet id is `llllf` + digits: four letters of the surname, then the first initial.
 * So the word of LAST whose opening letters match those four IS the surname, and anything
 * before it is a middle or maiden name. Short surnames are padded with '-' upstream ("ott-"),
 * so the padding is stripped and only the real letters are compared.
 *
 * FALLS BACK TO THE WHOLE FIELD. If nothing matches (an unfamiliar id shape, an accent the
 * id dropped), the full name is kept. Rendering someone's name in full is a much smaller
 * error than rendering the wrong part of it, so the uncertain case keeps everything.
 */
export function surnameFromId(id, last) {
  const prefix = (id ?? '').slice(0, 4).replace(/-+$/, '').toLowerCase()
  const words = (last ?? '').trim().split(/\s+/).filter(Boolean)
  if (prefix.length < 2 || words.length < 2) return last
  const norm = (w) => w.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
  const hit = words.find((w) => norm(w).startsWith(prefix))
  // Everything from the matched word on: a surname the id truncated at four letters may still
  // be several words ("De La Cruz" as "dela"), and only the leading names are being dropped.
  return hit ? words.slice(words.indexOf(hit)).join(' ') : last
}

export function parseNames(umpiresCsvs, biofileCsv) {
  const out = new Map()
  // biofile: PLAYERID,LAST,FIRST,NICKNAME,…
  for (const line of biofileCsv.split(/\r?\n/).slice(1)) {
    const cells = line.split(',').map((c) => c.replace(/^"|"$/g, '').trim())
    const [id, last, first] = cells
    if (id && last) out.set(id, `${first} ${surnameFromId(id, last)}`.trim())
  }
  // UMPIRES<year>.txt, one a season: ID,last,first. Anything they know that the biofile does not.
  for (const csv of [umpiresCsvs].flat()) {
    for (const line of csv.split(/\r?\n/).slice(1)) {
      const [id, last, first] = line.split(',').map((c) => (c ?? '').trim())
      if (id && last && !out.has(id)) out.set(id, `${first} ${surnameFromId(id, last)}`.trim())
    }
  }
  return out
}

// ─── Every record, for wpbl_retro_records ────────────────────────────────────

/**
 * One line of an event file into its cells, honoring double quotes.
 *
 * Quotes matter in two places: a `start` or `sub` record names the player
 * (`start,yonen201,"Natsuki Yonetani",0,1,9`), and a `com` record is the transcriber's prose,
 * which has commas in it (`com,"$Off the very top of the wall, past the dive"`). Splitting on
 * every comma would put half a sentence into the team column.
 */
export function splitCsv(line) {
  const cells = []
  let cur = '', quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') {
      // A doubled quote inside a quoted cell is a literal quote.
      if (quoted && line[i + 1] === '"') { cur += '"'; i++ } else quoted = !quoted
    } else if (c === ',' && !quoted) { cells.push(cur); cur = '' } else cur += c
  }
  cells.push(cur)
  return cells
}

/**
 * Every record of every game in one event file, in file order, for wpbl_retro_records.
 *
 * `idx` counts from 0 at the `id` line, so a game's records come back in the order they were
 * written, which is the only order Retrosheet has: two `play` records for one batter in a row
 * are one plate appearance with a stolen base in the middle of it.
 */
export function parseRecords(text) {
  const games = []
  let g = null
  for (const rawLine of text.split(/\r?\n/)) {
    const raw = rawLine.trim()
    if (!raw) continue
    const cells = splitCsv(raw)
    const kind = cells[0].trim()
    if (kind === 'id') {
      if (g) games.push(g)
      g = { id: (cells[1] ?? '').trim(), info: {}, records: [] }
    }
    if (!g) continue
    const rec = { idx: g.records.length, kind, inning: null, side: null, retroPlayerId: null,
      count: null, pitches: null, event: null, raw }
    if (kind === 'play') {
      rec.inning = toInt(cells[1])
      rec.side = toInt(cells[2])
      rec.retroPlayerId = (cells[3] ?? '').trim() || null
      rec.count = (cells[4] ?? '').trim() || null
      rec.pitches = (cells[5] ?? '').trim()
      // An event never holds a quote, but a play may put commas inside its parentheses, so the
      // event is everything from the seventh cell on, as parseGames reads it.
      rec.event = cells.slice(6).join(',').trim()
    } else if (kind === 'start' || kind === 'sub') {
      rec.retroPlayerId = (cells[1] ?? '').trim() || null
      // start,id,"name",team,order,position: 0 is the visitors.
      rec.name = (cells[2] ?? '').trim()
      rec.team = toInt(cells[3])
    } else if (kind === 'info') {
      g.info[(cells[1] ?? '').trim()] = cells.slice(2).join(',').trim()
    }
    g.records.push(rec)
  }
  if (g) games.push(g)
  return games
}

function toInt(v) {
  const n = Number.parseInt(String(v ?? '').trim(), 10)
  return Number.isFinite(n) ? n : null
}

/**
 * The games where cwevent returned a different number of events than the game has plays
 * (`play` records other than NP), as "GAMEID 80/646". Empty when every game is whole.
 */
export function cweventShortfall(recordGames, events) {
  const got = new Map()
  for (const e of events) got.set(e.GAME_ID, (got.get(e.GAME_ID) ?? 0) + 1)
  return recordGames.map(g => {
    const want = g.records.filter(r => r.kind === 'play' && !/^NP(?![A-Z0-9])/.test(r.event ?? '')).length
    const have = got.get(g.id) ?? 0
    return have === want ? null : `${g.id} ${have}/${want}`
  }).filter(Boolean)
}

/** Accents off, case folded, anything but letters and single spaces gone. */
export const normPerson = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim()

/**
 * Their player ids to ours, from who appears on each game's box score.
 *
 * `games` are parseRecords games with `gameId` and `home`/`away` (our team ids) set by the
 * caller; `ourLines` is every box-score line as { game_id, team_id, player_id, name }.
 *
 * ONE APPEARANCE, ONE CANDIDATE LIST. A `start` or `sub` record names a person on one team in
 * one game, and the box score for that team in that game is a list of about fifteen people.
 * Matching against fifteen is safe where matching against the league's hundred is not: two
 * players named Kim on different teams cannot be confused for each other. Within the list, the
 * same name after accents and case, or failing that the only person with that surname
 * (Addie Frank is the league's Adelaide Frank). Nothing looser: the league's play text also
 * misspells people, but this reads its box score, which does not.
 *
 * EVERY GAME MUST AGREE. An id that matches one player in one game and another player in
 * another has no match at all, and is returned with `conflict` set for the run log. An
 * appearance with nobody to match (a defensive substitute who never batted, pitched or fielded
 * a ball) is skipped, not counted against the id.
 */
export function matchPlayers(games, ourLines) {
  const byGameTeam = new Map()
  for (const l of ourLines) {
    const k = `${l.game_id}|${l.team_id}`
    const m = byGameTeam.get(k) ?? byGameTeam.set(k, new Map()).get(k)
    m.set(l.player_id, l.name)
  }
  const out = new Map()
  for (const g of games) {
    for (const r of g.records) {
      if ((r.kind !== 'start' && r.kind !== 'sub') || !r.retroPlayerId) continue
      const e = out.get(r.retroPlayerId)
        ?? out.set(r.retroPlayerId, { retroName: r.name, players: new Map(), via: new Set(), games: 0 }).get(r.retroPlayerId)
      const team = r.team === 1 ? g.home : r.team === 0 ? g.away : null
      const cands = [...(byGameTeam.get(`${g.gameId}|${team}`) ?? new Map())]
      const want = normPerson(r.name)
      let hit = cands.filter(([, n]) => normPerson(n) === want), via = 'exact'
      if (hit.length !== 1) {
        const last = want.split(' ').at(-1)
        hit = cands.filter(([, n]) => normPerson(n).split(' ').at(-1) === last)
        via = 'surname'
      }
      if (hit.length !== 1) continue
      e.players.set(hit[0][0], (e.players.get(hit[0][0]) ?? 0) + 1)
      e.via.add(via)
      e.games++
    }
  }
  return new Map([...out].map(([id, e]) => {
    const one = e.players.size === 1 ? [...e.players.keys()][0] : null
    return [id, {
      retroName: e.retroName,
      playerId: one,
      matchedBy: one ? (e.via.has('surname') ? 'surname' : 'exact') : null,
      games: one ? e.games : 0,
      conflict: e.players.size > 1 ? [...e.players.keys()] : null,
    }]
  }))
}

// Everyone on a box score, game by game: batting, pitching and fielding lines, so a pitcher who
// never batted and a defensive replacement who only fielded are both there to be matched.
const BOX_PEOPLE_SQL = `
  select l.game_id, l.team_id, l.player_id, p.name
  from (
    select game_id, team_id, player_id from public.wpbl_batting_lines
    union select game_id, team_id, player_id from public.wpbl_pitching_lines
    union select game_id, team_id, player_id from public.wpbl_fielding_lines
  ) l
  join public.wpbl_players p on p.id = l.player_id`

const fetchText = async (url) => {
  const res = await fetch(url, { headers: { 'user-agent': 'sportydolphin.fun retro sync' } })
  if (!res.ok) throw new Error(`${url} → ${res.status}`)
  return res.text()
}

async function headCommit() {
  try {
    const res = await fetch(`${API}/commits/main`, { headers: { accept: 'application/vnd.github+json' } })
    if (!res.ok) return null
    return (await res.json())?.sha?.slice(0, 12) ?? null
  } catch {
    // Provenance is nice to have, not a reason to abandon a sync.
    return null
  }
}

async function main() {
  const DB_URL = process.env.SUPABASE_DB_URL ?? ''
  if (!DB_URL) {
    console.error('❌  Set SUPABASE_DB_URL (Supabase → Connect → Session pooler).')
    process.exit(1)
  }

  // Every season's files (fetchSeasonFiles), and the playoffs with them: naming 2026's regular
  // season alone would never sync a later game, and left the 2026 postseason out for months.
  const [umpires, bioCsv, commit, inputs] = await Promise.all([
    fetchSeasonFiles('umpires', (y) => `UMPIRES${y}.txt`),
    fetchText(`${RAW}/biodata/biofile.csv`),
    headCommit(),
    fetchChadwickInputs(),
  ])
  const files = Object.values(inputs).flatMap(f => Object.entries(f)
    .filter(([n]) => /\.EV[A-Z]$/i.test(n)).map(([, t]) => t))

  // Their plays as Chadwick reads them (see chadwick.mjs). Run before anything is written, so a
  // missing or failing Chadwick stops the run with yesterday's rows intact.
  const cwEvents = []
  for (const [year, f] of Object.entries(inputs)) cwEvents.push(...await runCwevent(f, Number(year)))
  // EVERY PLAY, OR THE RUN FAILS. cwevent writes one event per `play` record except a substitution
  // (NP), and a build that reads a file wrong stops early without an error: the Windows build read
  // one game of each file on Dec 1, 2026 and exited 0. Checked game by game against the records.
  const short = cweventShortfall(files.flatMap(parseRecords), cwEvents)
  if (short.length) throw new Error(`Chadwick read fewer plays than the files hold: ${short.join(', ')}`)
  const names = parseNames(umpires.texts, bioCsv)
  // NEVER FALLS BACK TO THE ID. An id is not a name, and the first version of this shipped
  // "herpe701" onto a game page because it treated one as an acceptable substitute. An
  // unresolved official is dropped and counted, which is visible in the run log and invisible
  // to a reader.
  let unnamed = 0
  const named = (id) => {
    if (!id) return null
    const n = names.get(id)
    if (n) return n
    unnamed++
    return null
  }

  const parsed = files.flatMap(parseEventFile).map(toDetails)
  console.log(`RetroWPBL: ${parsed.length} transcribed games${commit ? ` @ ${commit}` : ''}`)

  const db = new pg.Client({ connectionString: DB_URL, ssl: { rejectUnauthorized: false } })
  await db.connect()
  try {
    const { rows: schedule } = await db.query(
      `select id, game_date::text as game_date, home_team_id, away_team_id from public.wpbl_games`)
    const byKey = new Map(schedule.map((g) => [`${g.game_date}|${g.home_team_id}`, g.id]))

    let written = 0
    const unmatched = []
    for (const d of parsed) {
      const gameId = d.date && d.homeTeamId ? byKey.get(`${d.date}|${d.homeTeamId}`) : undefined
      if (!gameId) { unmatched.push(d.retro_game_id); continue }
      written++
      if (DRY_RUN) continue
      await db.query(
        `insert into public.wpbl_game_details (
           game_id, retro_game_id, first_pitch_local, duration_minutes,
           ump_home, ump_first, ump_second, ump_third, umpire_crew,
           temp_f, wind_dir, sky, precip, field_cond, park_id, park_name,
           source_commit, synced_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, now())
         on conflict (game_id) do update set
           retro_game_id = excluded.retro_game_id,
           first_pitch_local = excluded.first_pitch_local,
           duration_minutes = excluded.duration_minutes,
           ump_home = excluded.ump_home, ump_first = excluded.ump_first,
           ump_second = excluded.ump_second, ump_third = excluded.ump_third,
           umpire_crew = excluded.umpire_crew,
           temp_f = excluded.temp_f, wind_dir = excluded.wind_dir, sky = excluded.sky,
           precip = excluded.precip, field_cond = excluded.field_cond,
           park_id = excluded.park_id, park_name = excluded.park_name,
           source_commit = excluded.source_commit, synced_at = now()`,
        [gameId, d.retro_game_id, d.first_pitch_local, d.duration_minutes,
          named(d.ump_home), named(d.ump_first), named(d.ump_second), named(d.ump_third),
          d.crew.map(named).filter(Boolean),
          d.temp_f, d.wind_dir, d.sky, d.precip, d.field_cond, d.park_id, d.park_name,
          commit])
    }

    // ─── Every record, and who each of their player ids is ──────────────────
    const recordGames = files.flatMap(parseRecords)
    const homeAway = new Map(schedule.map((g) => [g.id, g]))
    const matched = []
    for (const g of recordGames) {
      const date = (g.info.date ?? '').replace(/\//g, '-')
      const gameId = byKey.get(`${date}|${TEAM_CODES[g.info.hometeam] ?? ''}`)
      if (!gameId) continue
      const s = homeAway.get(gameId)
      matched.push({ ...g, gameId, home: s.home_team_id, away: s.away_team_id })
    }
    const { rows: ourLines } = await db.query(BOX_PEOPLE_SQL)
    const players = matchPlayers(matched, ourLines)
    const unmapped = [...players].filter(([, p]) => !p.playerId)
    const recordCount = matched.reduce((n, g) => n + g.records.length, 0)
    console.log(`${DRY_RUN ? 'would store' : 'stored'} ${recordCount} record(s) and ${cwEvents.length} Chadwick event(s)`
      + ` from ${matched.length} game(s);`
      + ` ${players.size - unmapped.length} of ${players.size} player id(s) matched`)
    for (const [id, p] of unmapped) {
      console.log(`  ⚠ ${id} (${p.retroName}) ${p.conflict ? `matches ${p.conflict.length} different players` : 'matches nobody on a box score'}`)
    }

    if (!DRY_RUN) {
      // One transaction, so a failure halfway leaves yesterday's records rather than half of today's.
      await db.query('begin')
      try {
        for (const g of matched) {
          await db.query('delete from public.wpbl_retro_records where retro_game_id = $1', [g.id])
          const r = g.records
          await db.query(
            `insert into public.wpbl_retro_records (retro_game_id, idx, game_id, kind, inning, side,
               retro_player_id, count, pitches, event, raw, source_commit)
             select $1, x.idx, $2, x.kind, x.inning, x.side, x.pid, x.count, x.pitches, x.event, x.raw, $3
             from unnest($4::int[], $5::text[], $6::int[], $7::smallint[], $8::text[], $9::text[],
                         $10::text[], $11::text[], $12::text[])
               as x(idx, kind, inning, side, pid, count, pitches, event, raw)`,
            [g.id, g.gameId, commit, r.map(x => x.idx), r.map(x => x.kind), r.map(x => x.inning),
              r.map(x => x.side), r.map(x => x.retroPlayerId), r.map(x => x.count),
              r.map(x => x.pitches), r.map(x => x.event), r.map(x => x.raw)])
        }
        const cwByGame = new Map()
        for (const e of cwEvents) (cwByGame.get(e.GAME_ID) ?? cwByGame.set(e.GAME_ID, []).get(e.GAME_ID)).push(e)
        for (const g of matched) {
          const ev = cwByGame.get(g.id) ?? []
          await db.query('delete from public.wpbl_retro_events where retro_game_id = $1', [g.id])
          if (!ev.length) continue
          await db.query(
            `insert into public.wpbl_retro_events (retro_game_id, event_id, game_id, inning, side, bat_id,
               pit_id, event_cd, bat_event, fields, chadwick, source_commit)
             select $1, x.event_id, $2, x.inning, x.side, x.bat_id, x.pit_id, x.event_cd, x.bat_event,
                    x.fields, $3, $4
             from unnest($5::int[], $6::int[], $7::smallint[], $8::text[], $9::text[], $10::int[],
                         $11::boolean[], $12::jsonb[])
               as x(event_id, inning, side, bat_id, pit_id, event_cd, bat_event, fields)`,
            [g.id, g.gameId, CHADWICK_VERSION, commit,
              ev.map(e => Number(e.EVENT_ID)), ev.map(e => Number(e.INN_CT)), ev.map(e => Number(e.BAT_HOME_ID)),
              ev.map(e => e.BAT_ID), ev.map(e => e.PIT_ID || null), ev.map(e => Number(e.EVENT_CD)),
              ev.map(e => e.BAT_EVENT_FL === 'T'), ev.map(e => JSON.stringify(e))])
        }
        for (const [id, p] of players) {
          // A row set by hand is the owner's ruling, and no sync overwrites it.
          await db.query(
            `insert into public.wpbl_retro_players (retro_id, player_id, retro_name, matched_by, games, updated_at)
             values ($1, $2, $3, $4, $5, now())
             on conflict (retro_id) do update set
               player_id = excluded.player_id, retro_name = excluded.retro_name,
               matched_by = excluded.matched_by, games = excluded.games, updated_at = now()
             where public.wpbl_retro_players.matched_by is distinct from 'manual'`,
            [id, p.playerId, p.retroName, p.matchedBy, p.games])
        }
        await db.query('commit')
      } catch (err) {
        await db.query('rollback')
        throw err
      }
    }

    const { rows: [{ finals }] } = await db.query(
      `select count(*)::int as finals from public.wpbl_games where status = 'final'`)
    console.log(`${DRY_RUN ? 'would write' : 'wrote'} ${written} row(s); ${finals} games are final`)
    // Coverage, not a warning. The source is expected to trail the schedule, and a job that
    // shouts about that every night is a job that gets muted.
    if (finals > written) console.log(`  ${finals - written} final game(s) not transcribed yet`)
    if (unmatched.length) console.log(`  ⚠ ${unmatched.length} unmatched: ${unmatched.join(', ')}`)
    // Loud, because it means somebody upstream is missing from both name files and a crew
    // list is quietly short until they are added.
    if (unnamed) console.log(`  ⚠ ${unnamed} umpire reference(s) had no name and were dropped`)
  } finally {
    await db.end()
  }
}

// Importable for the tests without running the sync.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => { console.error('❌ ', err); process.exit(1) })
}
