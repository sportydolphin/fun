#!/usr/bin/env node
/**
 * fill-wpbl-tracking-gaps.mjs: name the batter and pitcher on TrackMan pitches the league sent
 * without them, by lining the pitches up against the play log.
 *
 * WHY. Three 2026 postseason games (Sep 14, 16 and 17) came back from `/activity` with 825
 * pitches carrying velocity, spin and exit speed but no batter, no pitcher, no inning and no
 * pitch result. The boards count a pitch only once it has a batter (`board_pitch` in
 * `wpbl_tracking_events`), so the three games showed 0 pitches. Their `play_id` matches nothing
 * in our play log either, even in the games the league did name, so there is no key to join on.
 *
 * HOW. Both lists are in order: the pitches by `occurred_at`, the play log's pitch codes by
 * play. A dynamic-programming alignment pairs them, allowing a pitch either side to go unmatched,
 * and scores each pairing on what the bare rows still carry:
 *   - contact: a row with an exit speed or a distance should be a foul or a ball in play;
 *   - timing: the first pitch of an at-bat follows a longer pause than the pitches inside one,
 *     and the first of a half-inning follows the change of sides.
 * Every row takes the at-bat of the code it was paired with, so it gets that play's batter,
 * pitcher, inning and half. A row paired with nothing stays unnamed unless the rows either side
 * of it belong to the same at-bat.
 *
 * WARMUPS. TrackMan also records a pitcher's warmup tosses before each half-inning: runs of
 * rows with no contact, ten or so seconds apart, after the change of sides. Aug 1 and Aug 2 carry
 * about 95 each, unnamed, beside their named pitches, and Sep 16's 295 rows against 236 logged
 * pitches is the same thing. A row with no contact left unpaired just before a half-inning's
 * first pitch costs little, and that first pitch looks for the change-of-sides pause before the
 * warmups rather than straight before itself.
 *
 * HOW WELL. Run on the 37 games the league did name, with the names hidden, it names 99.5% of
 * pitches, with the right batter on 99.1% of those and the right pitcher on 99.8%. With 15% of
 * the pitches deleted, the shape of Sep 17 (236 rows against 281 logged pitches), the batter is
 * right on 95.7%. Two things were tried and left out: pitcher velocity as a third signal (a
 * fraction of a point better on damaged games, worse on whole ones), and reading a lone in-play
 * code as an at-bat that lost its earlier pitches (Sep 16 looked like that until its extra rows
 * turned out to be warmups).
 *
 * IT WRITES `wpbl_tracking_fills`, NEVER THE MIRROR. `wpbl_pitch_tracking` is upserted from the
 * feed on every re-ingest, `raw` included, so an edit there lasts until the drift check next
 * touches the game. A trigger on that table lays each fill into `raw` on the way in, for the keys
 * the feed left empty only, and marks the row `filled_from`. So the feed's own names always win
 * the day the league sends them, and every reader (the views, the generated `pitcher_id` and
 * `batter_id`, the archive) sees the filled row without knowing this job exists.
 *
 * The fills for a game are replaced whole on each run, and only games where most pitches lack a
 * batter are considered, so a game the league fixes drops out by itself.
 *
 * Usage:
 *   node --env-file=.env scripts/fill-wpbl-tracking-gaps.mjs --dry-run
 *   node --env-file=.env scripts/fill-wpbl-tracking-gaps.mjs
 *   node --env-file=.env scripts/fill-wpbl-tracking-gaps.mjs --game 2026-09-16
 *
 * Needs SUPABASE_DB_URL. npm script: npm run fill-tracking
 */

import pg from 'pg'
import { pathToFileURL } from 'node:url'

const DRY_RUN = process.argv.includes('--dry-run')
const gameIx = process.argv.indexOf('--game')
const ONE_DATE = gameIx > -1 ? process.argv[gameIx + 1] : null

/** The method stamped on every fill, and into `raw.filled_from` by the trigger. */
export const METHOD = 'play-log'

/** The scores, fitted on the 37 named 2026 games. Costs, so lower is better. */
export const WEIGHTS = Object.freeze({
  skipRow: 2.5,        // a TrackMan row paired with no logged pitch
  skipCode: 2.5,       // a logged pitch TrackMan has no row for
  contactOnTake: 3,    // a row with contact paired with a ball or a called or swinging strike
  noContactInPlay: 1.2, // a ball in play TrackMan did not measure: common, so cheap
  noContactFoul: 0.6,  // a foul TrackMan did not measure: commoner still
  atBatGap: 20,        // seconds: a first pitch sooner than this after the last is suspect
  atBatGapCost: 2,
  pitchGap: 40,        // seconds: a pitch inside an at-bat later than this is suspect
  pitchGapCost: 1,
  halfGap: 75,         // seconds: the change of sides takes at least this
  halfGapCost: 3,
  breakGap: 45,        // seconds: a pause this long may be the change of sides, before warmups
  warmupWindow: 300,   // seconds: warmup tosses after the change of sides end within this
  warmup: 0.5,         // a row with no contact left unpaired before a half-inning's first pitch
  midHalfGap: 110,     // seconds: a pause this long inside a half-inning is suspect
  midHalfGapCost: 2.5,
})

/** Pitch codes that mean the bat touched the ball. */
const CONTACT_CODES = /[FPTXHLRYO]/

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

/**
 * The play log as at-bats with their pitch codes, in order. A play with no pitch sequence (a
 * steal, a wild pitch, a substitution, or an at-bat the feed kept no pitches for) is left out:
 * on the named games that tested better than guessing how many pitches it had.
 */
export function atBats(plays) {
  const out = []
  let lastHalf = null
  for (const p of [...plays].sort((a, b) => a.sequence - b.sequence)) {
    if (!p.pitch_sequence) continue
    const half = `${p.inning}|${p.half}`
    out.push({ play: p, codes: p.pitch_sequence, halfStart: half !== lastHalf })
    lastHalf = half
  }
  return out
}

/**
 * Pair each TrackMan row with an at-bat. `rows` carry `occurred_at`, `exit_speed` and
 * `distance`, sorted by time; returns, per row, the index into `bats` or null.
 */
export function alignPitches(rows, bats, w = WEIGHTS) {
  const { codes, at } = alignCodes(rows, bats, w)
  const out = at.map(j => (j == null ? null : codes[j].bi))
  // A row left over between two pitches of one at-bat is that at-bat's.
  for (let k = 0; k < out.length; k++) {
    if (out[k] != null) continue
    let a = k - 1; while (a >= 0 && out[a] == null) a--
    let b = k + 1; while (b < out.length && out[b] == null) b++
    if (a >= 0 && b < out.length && out[a] === out[b]) out[k] = out[a]
  }
  return out
}

/**
 * The alignment under alignPitches, one logged pitch per row: `codes` is every logged pitch in
 * order (`bi` its at-bat, `k` its place in the at-bat) and `at[i]` the code row i was paired
 * with, or null. `extra(i, j)` adds to the cost of pairing row i with code j: what a caller
 * knows that this job does not, such as link-wpbl-pitches.mjs's call letters and batters on
 * rows the league did name. Without it the costs are exactly this job's.
 */
export function alignCodes(rows, bats, w = WEIGHTS, extra = null) {
  const codes = []
  bats.forEach((b, bi) => [...b.codes].forEach((c, k) => codes.push({
    c, bi, k, first: k === 0, half: k === 0 && b.halfStart,
  })))
  const pitches = rows.map((r, i) => {
    const prev = i ? Date.parse(rows[i - 1].occurred_at) : -Infinity
    const hit = num(r.exit_speed) ?? num(r.distance)
    return { at: Date.parse(r.occurred_at), gap: (Date.parse(r.occurred_at) - prev) / 1000, contact: hit != null && hit > 0 }
  })
  // When the last change-of-sides pause ended, for each row: the warmup tosses in between make a
  // half-inning's first pitch follow a short gap, so its pause is looked for this far back.
  let breakAt = -Infinity
  for (const p of pitches) { if (p.gap >= w.breakGap) breakAt = p.at; p.sinceBreak = (p.at - breakAt) / 1000 }

  const timing = (p, c) => {
    if (c.half) return p.gap < w.halfGap && p.sinceBreak > w.warmupWindow ? w.halfGapCost : 0
    let cost = p.gap > w.midHalfGap ? w.midHalfGapCost : 0
    if (c.first) { if (p.gap < w.atBatGap) cost += w.atBatGapCost }
    else if (p.gap > w.pitchGap) cost += w.pitchGapCost
    return cost
  }
  const pair = (p, c) => {
    let cost = timing(p, c)
    if (p.contact && !CONTACT_CODES.test(c.c)) cost += w.contactOnTake
    if (!p.contact && c.c === 'P') cost += w.noContactInPlay
    if (!p.contact && c.c === 'F') cost += w.noContactFoul
    return cost
  }

  const n = pitches.length, m = codes.length, width = m + 1
  const cost = new Float64Array((n + 1) * width).fill(Infinity)
  const step = new Uint8Array((n + 1) * width) // 1 pair, 2 skip row, 3 skip code
  cost[0] = 0
  const relax = (at, v, s) => { if (v < cost[at]) { cost[at] = v; step[at] = s } }
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const here = cost[i * width + j]
      if (here === Infinity) continue
      if (i < n && j < m) relax((i + 1) * width + j + 1, here + pair(pitches[i], codes[j]) + (extra ? extra(i, j) : 0), 1)
      // A pitcher's warmup tosses: no contact, before the first pitch of a half-inning.
      const warm = i < n && !pitches[i].contact && (j === m || codes[j].half) && pitches[i].sinceBreak <= w.warmupWindow
      if (i < n) relax((i + 1) * width + j, here + (warm ? w.warmup : w.skipRow), 2)
      if (j < m) relax(i * width + j + 1, here + w.skipCode, 3)
    }
  }

  const at = new Array(n).fill(null)
  for (let i = n, j = m; i > 0 || j > 0;) {
    const s = step[i * width + j]
    if (s === 1) { at[i - 1] = j - 1; i--; j-- }
    else if (s === 2) i--
    else j--
  }
  return { codes, at }
}

/** "Alexia Jorge" as the feed writes names, "Jorge, Alexia", so a filled row reads like the
 *  others. The last word is the surname; the reader turns it back (fmtFeedName). */
export function feedName(name) {
  const parts = String(name ?? '').trim().split(/\s+/)
  if (parts.length < 2) return parts[0] || null
  return `${parts.at(-1)}, ${parts.slice(0, -1).join(' ')}`
}

/**
 * The fills for one game. `rows` are its TrackMan pitch rows, `plays` its play log with the
 * corrections already laid over, `feedIdOf` maps our player id to a feed id they hold.
 */
export function planFills({ rows, plays, feedIdOf }) {
  const sorted = [...rows].sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at) || a.sequence - b.sequence)
  const logged = plays.reduce((s, p) => s + (p.pitch_sequence?.length ?? 0), 0)
  const bats = atBats(plays)
  const at = alignPitches(sorted, bats)
  const fills = []
  sorted.forEach((r, k) => {
    if (at[k] == null) return
    const p = bats[at[k]].play
    fills.push({
      activity_id: r.activity_id,
      play_sequence: p.sequence,
      inning: p.inning,
      half: p.half,
      batter_id: feedIdOf(p.batter_id),
      batter_name: feedName(p.batter_name),
      pitcher_id: feedIdOf(p.pitcher_id),
      pitcher_name: feedName(p.pitcher_name),
    })
  })
  return { fills, rows: sorted.length, logged }
}

/** Lay corrections over plays, the same overlay the app applies (applyPlayCorrections). */
export function correctedPlays(plays, corrections) {
  const byPlay = new Map()
  for (const c of corrections) {
    const k = `${c.game_id}:${c.sequence}`
    ;(byPlay.get(k) ?? byPlay.set(k, []).get(k)).push(c)
  }
  return plays.map(p => {
    const fixes = byPlay.get(`${p.game_id}:${p.sequence}`)
    if (!fixes) return p
    const next = { ...p }
    for (const f of fixes) next[f.field] = f.field === 'inning' ? Number(f.new_value) : f.new_value
    return next
  })
}

// Games where most pitches have no batter: the shape this job exists for. A whole game's stray
// unnamed row (a warmup) never gets it considered.
const GAMES_SQL = `
  select g.id, g.game_date::text as game_date, g.api_game_id
  from public.wpbl_games g
  join public.wpbl_pitch_tracking t on t.game_id = g.id and t.kind = 'pitch'
  where g.status = 'final'
  group by g.id
  having count(*) filter (where t.raw->>'batter_name' is null and t.raw->>'filled_from' is null)
       > count(*) / 2
      or bool_or(t.raw->>'filled_from' = '${METHOD}')
  order by g.game_date`
const ROWS_SQL = `
  select activity_id, sequence, occurred_at, raw->>'exit_speed' as exit_speed, raw->>'distance' as distance
  from public.wpbl_pitch_tracking where game_id = $1 and kind = 'pitch'`
const PLAYS_SQL = `
  select game_id, sequence, inning, half, batter_id, batter_name, pitcher_id, pitcher_name,
         event_type, pitch_sequence
  from public.wpbl_game_plays where game_id = $1`
const CORRECTIONS_SQL = `
  select game_id, sequence, field, new_value from public.wpbl_play_corrections
  where game_id = $1 order by created_at, id`
const PLAYERS_SQL = `select id, api_id from public.wpbl_players`

async function main() {
  const url = process.env.SUPABASE_DB_URL
  if (!url) {
    console.error('SUPABASE_DB_URL is not set. Run with: node --env-file=.env scripts/fill-wpbl-tracking-gaps.mjs')
    process.exit(2)
  }
  const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
  await client.connect()
  const feedIds = new Map((await client.query(PLAYERS_SQL)).rows.map(r => [r.id, r.api_id]))
  const feedIdOf = (id) => (id ? feedIds.get(id) ?? null : null)

  const games = (await client.query(GAMES_SQL)).rows.filter(g => !ONE_DATE || g.game_date === ONE_DATE)
  if (!games.length) { console.log('No game has unnamed TrackMan pitches.'); await client.end(); return }

  for (const g of games) {
    const rows = await client.query(ROWS_SQL, [g.id])
    const plays = await client.query(PLAYS_SQL, [g.id])
    const corrections = await client.query(CORRECTIONS_SQL, [g.id])
    const plan = planFills({ rows: rows.rows, plays: correctedPlays(plays.rows, corrections.rows), feedIdOf })
    console.log(`${g.game_date} ${g.api_game_id}: ${plan.rows} pitches, ${plan.logged} logged, ${plan.fills.length} named`)
    if (DRY_RUN) continue

    await client.query('begin')
    try {
      await client.query('delete from public.wpbl_tracking_fills where game_id = $1 and method = $2', [g.id, METHOD])
      for (const f of plan.fills) {
        await client.query(
          `insert into public.wpbl_tracking_fills
             (activity_id, game_id, play_sequence, inning, half, batter_id, batter_name, pitcher_id, pitcher_name, method)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [f.activity_id, g.id, f.play_sequence, f.inning, f.half, f.batter_id, f.batter_name, f.pitcher_id, f.pitcher_name, METHOD],
        )
      }
      // The trigger lays fills in on write, so rewrite each row onto itself. It also clears the
      // keys an earlier run filled on a row this run left unnamed (see the trigger).
      await client.query('update public.wpbl_pitch_tracking set raw = raw where game_id = $1', [g.id])
      await client.query('commit')
    } catch (e) {
      await client.query('rollback')
      throw e
    }
  }
  if (DRY_RUN) console.log('\nDry run: nothing written.')
  await client.end()
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(err => { console.error(err.message); process.exit(1) })
}
