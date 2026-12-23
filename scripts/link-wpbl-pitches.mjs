#!/usr/bin/env node
/**
 * link-wpbl-pitches.mjs: tie every TrackMan pitch to its pitch in the play log, so a pitch's speed,
 * type and location can sit on the play-by-play and a play's result can reach the pitch.
 *
 * WHY NOT A JOIN. TrackMan's `play_id` is one per pitch and names nothing in our play log, and the
 * two lists do not agree pitch for pitch: across 2026, 11% of (half-inning, batter) groups hold a
 * different number of tracked pitches than the scorer logged (pickoff throws and warmups the
 * radar caught, pitches it missed), and 22% differ in at least one call. Counting pitches from
 * the start of an at-bat would shift every pitch after the first gap onto the wrong one.
 *
 * HOW. The same whole-game alignment fill-wpbl-tracking-gaps.mjs uses to name unnamed pitches
 * (`alignCodes`: time gaps, contact, warmups), with what a named pitch adds on top:
 *   - its call, as a play-log letter (TRACKMAN_LETTER), against the scorer's letter;
 *   - its batter, when the league named it (never a name the fill job supplied, which came from
 *     this same alignment and would only agree with itself);
 *   - its inning and half.
 * Each costs something when it disagrees, so a pitch the radar caught and the scorer did not is
 * left out rather than pushing the rest of the at-bat along. One row per logged pitch at most.
 *
 * In a game the league named, a row with no batter, call or contact is never linked (`warmups`).
 *
 * WHAT A LINK SAYS (`match`):
 *   exact     TrackMan's call is the scorer's letter.
 *   nocall    TrackMan sent no call (the three unnamed postseason games, the reconciliation rows):
 *             the pitch is placed by timing and contact, and takes the scorer's call.
 *   conflict  paired, but the calls or the batters disagree. The scorer is the official record, so
 *             a reader takes the play log's letter and the radar's measurements.
 * A pitch with no link is one the alignment could not place; it stays out of anything per play.
 *
 * IT WRITES `wpbl_pitch_links`, NEVER THE MIRROR, and replaces a game's links only when they
 * changed. It reads the play log with wpbl_play_corrections laid over, the way the app does, so a
 * corrected pitch sequence is matched as corrected. Runs nightly after the drift check, which is
 * what brings in late tracking and re-reads edited finals.
 *
 * Usage:
 *   node --env-file=.env scripts/link-wpbl-pitches.mjs --dry-run
 *   node --env-file=.env scripts/link-wpbl-pitches.mjs
 *   node --env-file=.env scripts/link-wpbl-pitches.mjs --game 2026-08-27
 *
 * Needs SUPABASE_DB_URL. npm script: npm run link-pitches
 */

import pg from 'pg'
import { pathToFileURL } from 'node:url'
import { alignCodes, atBats, correctedPlays } from './fill-wpbl-tracking-gaps.mjs'

const DRY_RUN = process.argv.includes('--dry-run')
const gameIx = process.argv.indexOf('--game')
const ONE_DATE = gameIx > -1 ? process.argv[gameIx + 1] : null

/** Bumped when the costs or the rows that may be linked change, so every game's links are rewritten on the next run. */
export const LINKER_VERSION = 2

/** TrackMan's `strike_zone_decision` as the play log's pitch letter. */
export const TRACKMAN_LETTER = Object.freeze({
  BallCalled: 'B', BallinDirt: 'B', BallIntentional: 'B',
  StrikeCalled: 'K', StrikeSwinging: 'S',
  FoulBallNotFieldable: 'F', FoulBallFieldable: 'F', FoulBall: 'F',
  InPlay: 'P', HitByPitch: 'H',
})

/** Added to a pairing's cost when what the named row says disagrees with the logged pitch. */
export const LINK_WEIGHTS = Object.freeze({
  // Calls one scorer or one radar operator could read either way: a swing or a take, a foul
  // or a ball in play, a foul tip caught for strike three.
  nearCall: 1.5,
  // Anything else. Under the 5 that skipping both costs, so one wrong call still pairs when
  // the timing and the pitches around it agree.
  wrongCall: 3,
  wrongBatter: 3,
  wrongHalf: 4,
})
const NEAR = new Set(['KS', 'SK', 'FP', 'PF', 'FS', 'SF', 'KT', 'FT'])

/** The letter TrackMan's call reads as, or null for none or one we do not know. */
export const trackmanLetter = (decision) => (decision ? TRACKMAN_LETTER[decision] ?? null : null)

/**
 * Whether TrackMan's letter is the scorer's. A foul tip (`T`, which the RetroWPBL corrections
 * write) is a swinging strike to the radar, so `S` against `T` is the same call: 32 of the first
 * run's 155 conflicts were that and nothing else.
 */
export const sameCall = (tm, code) => tm === code || (tm === 'S' && code === 'T')

/** A row the league sent no batter and no call for, and that measured no contact. */
const isBare = (r) => !r.own_batter && !trackmanLetter(r.decision) && !(Number(r.exit_speed) > 0) && !(Number(r.distance) > 0)

/**
 * Which rows cannot be a logged pitch. In a game the league named, a bare row is a warmup toss
 * (Aug 1 and Aug 2 carry about 95 each). It has nothing to disagree with, so it was the cheapest
 * pairing there is: a new pitcher's nine tosses took three at-bats off the named pitches thrown
 * two minutes later. They stay in the alignment unpaired, since the pauses are read off them. In a
 * game the league did not name every row is bare, and any may be a pitch.
 */
function warmups(rows) {
  const bare = rows.map(isBare)
  return bare.filter(Boolean).length * 2 < rows.length ? bare : rows.map(() => false)
}

/**
 * The links for one game. `rows` are its TrackMan pitch rows (`decision`, `own_batter`, `inning`,
 * `half` as read below), `plays` its play log with corrections laid over, `playerOf` maps a feed
 * id to our player id.
 */
export function planLinks({ rows, plays, playerOf }, w = LINK_WEIGHTS) {
  const sorted = [...rows].sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at) || a.sequence - b.sequence)
  const bats = atBats(plays)
  const warmup = warmups(sorted)
  const named = sorted.map(r => ({
    letter: trackmanLetter(r.decision),
    batter: r.own_batter ? playerOf(r.own_batter) : null,
    half: r.inning != null && r.half ? `${r.inning}|${String(r.half).toLowerCase()}` : null,
  }))
  const flat = bats.flatMap(b => [...b.codes].map(c => ({ c, play: b.play })))
  const disagree = (i, j) => {
    const r = named[i], { c, play } = flat[j]
    const out = { call: false, batter: false, half: false, cost: 0 }
    if (r.letter && !sameCall(r.letter, c)) { out.call = true; out.cost += NEAR.has(r.letter + c) ? w.nearCall : w.wrongCall }
    if (r.batter && play.batter_id && r.batter !== play.batter_id) { out.batter = true; out.cost += w.wrongBatter }
    if (r.half && r.half !== `${play.inning}|${play.half}`) { out.half = true; out.cost += w.wrongHalf }
    return out
  }
  const { codes, at } = alignCodes(sorted, bats, undefined, (i, j) => (warmup[i] ? Infinity : disagree(i, j).cost))

  const links = []
  sorted.forEach((r, i) => {
    const j = at[i]
    if (j == null) return
    const d = disagree(i, j)
    links.push({
      activity_id: r.activity_id,
      play_sequence: bats[codes[j].bi].play.sequence,
      pitch_index: codes[j].k + 1,
      code: codes[j].c,
      match: !named[i].letter && !d.batter && !d.half ? 'nocall' : d.call || d.batter || d.half ? 'conflict' : 'exact',
    })
  })
  return { links, rows: sorted.length, logged: codes.length }
}

/** How one game's links read, for the log line. */
export function summarize({ links, rows, logged }) {
  const by = (m) => links.filter(l => l.match === m).length
  return { rows, logged, linked: links.length, exact: by('exact'), nocall: by('nocall'), conflict: by('conflict') }
}

const sameLinks = (a, b) => a.length === b.length && a.every((l, i) => {
  const o = b[i]
  return o && o.activity_id === l.activity_id && o.play_sequence === l.play_sequence &&
    o.pitch_index === l.pitch_index && o.code === l.code && o.match === l.match
})

const GAMES_SQL = `
  select g.id, g.game_date::text as game_date, g.api_game_id
  from public.wpbl_games g
  where g.status = 'final' and exists (select 1 from public.wpbl_pitch_tracking t where t.game_id = g.id and t.kind = 'pitch')
  order by g.game_date, g.id`
// The batter only when the league sent it: `raw.filled_keys` lists what the fill job laid in.
const ROWS_SQL = `
  select activity_id, sequence, occurred_at, raw->>'exit_speed' as exit_speed, raw->>'distance' as distance,
         raw->>'strike_zone_decision' as decision,
         case when coalesce(raw->'filled_keys', '[]'::jsonb) ? 'batter_id' then null else raw->>'batter_id' end as own_batter,
         case when coalesce(raw->'filled_keys', '[]'::jsonb) ? 'inning' then null else (raw->>'inning')::int end as inning,
         case when coalesce(raw->'filled_keys', '[]'::jsonb) ? 'half' then null else raw->>'half' end as half
  from public.wpbl_pitch_tracking where game_id = $1 and kind = 'pitch'`
const PLAYS_SQL = `
  select game_id, sequence, inning, half, batter_id, pitcher_id, event_type, pitch_sequence
  from public.wpbl_game_plays where game_id = $1`
const CORRECTIONS_SQL = `
  select game_id, sequence, field, new_value from public.wpbl_play_corrections
  where game_id = $1 order by created_at, id`
const STORED_SQL = `
  select activity_id, play_sequence, pitch_index, code, match, linker_version
  from public.wpbl_pitch_links where game_id = $1`
const PLAYERS_SQL = `select id, api_id, api_ids from public.wpbl_players`

async function main() {
  const url = process.env.SUPABASE_DB_URL
  if (!url) {
    console.error('SUPABASE_DB_URL is not set. Run with: node --env-file=.env scripts/link-wpbl-pitches.mjs')
    process.exit(2)
  }
  const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
  await client.connect()
  const players = new Map()
  for (const p of (await client.query(PLAYERS_SQL)).rows) for (const id of [p.api_id, ...(p.api_ids ?? [])]) if (id) players.set(id, p.id)
  const playerOf = (feedId) => players.get(feedId) ?? null

  const games = (await client.query(GAMES_SQL)).rows.filter(g => !ONE_DATE || g.game_date === ONE_DATE)
  const total = { rows: 0, logged: 0, linked: 0, exact: 0, nocall: 0, conflict: 0 }
  let rewritten = 0
  for (const g of games) {
    const rows = await client.query(ROWS_SQL, [g.id])
    const plays = await client.query(PLAYS_SQL, [g.id])
    const corrections = await client.query(CORRECTIONS_SQL, [g.id])
    // A dry run before the migration is applied reads as no links yet.
    const stored = await client.query(STORED_SQL, [g.id])
      .catch(e => { if (DRY_RUN && e.code === '42P01') return { rows: [] }; throw e })
    const plan = planLinks({ rows: rows.rows, plays: correctedPlays(plays.rows, corrections.rows), playerOf })
    const s = summarize(plan)
    for (const k of Object.keys(total)) total[k] += s[k]
    const byId = (a, b) => (a.activity_id < b.activity_id ? -1 : a.activity_id > b.activity_id ? 1 : 0)
    const want = [...plan.links].sort(byId)
    const have = [...stored.rows].sort(byId)
    const current = have.every(l => l.linker_version === LINKER_VERSION) && sameLinks(want, have)
    console.log(`${g.game_date} ${g.api_game_id}: ${s.rows} tracked, ${s.logged} logged, ${s.linked} linked ` +
      `(${s.exact} exact, ${s.nocall} no call, ${s.conflict} conflict)${current ? '' : ' *'}`)
    if (DRY_RUN || current) continue

    rewritten++
    await client.query('begin')
    try {
      await client.query('delete from public.wpbl_pitch_links where game_id = $1', [g.id])
      if (want.length) {
        await client.query(
          `insert into public.wpbl_pitch_links (activity_id, game_id, play_sequence, pitch_index, code, match, linker_version)
           select a, $2, s, i, c, m, $3
           from unnest($1::text[], $4::int[], $5::int[], $6::text[], $7::text[]) as u(a, s, i, c, m)`,
          [want.map(l => l.activity_id), g.id, LINKER_VERSION, want.map(l => l.play_sequence),
            want.map(l => l.pitch_index), want.map(l => l.code), want.map(l => l.match)],
        )
      }
      await client.query('commit')
    } catch (e) {
      await client.query('rollback')
      throw e
    }
  }
  const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(1)}%` : '—')
  console.log(`\n${games.length} games: ${total.linked} of ${total.rows} tracked pitches linked (${pct(total.linked, total.rows)}), ` +
    `${pct(total.linked, total.logged)} of ${total.logged} logged. ${total.exact} exact, ${total.nocall} no call, ${total.conflict} conflict.`)
  console.log(DRY_RUN ? 'Dry run: nothing written. * marks a game whose links would change.' : `${rewritten} games rewritten.`)
  await client.end()
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(err => { console.error(err.message); process.exit(1) })
}
