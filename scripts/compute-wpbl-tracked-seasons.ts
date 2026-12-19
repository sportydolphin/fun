/**
 * compute-wpbl-tracked-seasons.ts: every player's Tracked-board figures and percentiles, once, for
 * every reader. Stored in `wpbl_tracked_seasons`; the migration
 * (scripts/migrations/20261212221206_wpbl_tracked_seasons.sql) says why, and how a reader decides
 * the rows are current. With them, every tracked ball in play and its xBA in `wpbl_tracked_balls`
 * (migration 20261213210837), from the same fit, under the same stamp, marker and version, in the
 * same transaction: a game page's xBA and the board's lists come from one model run.
 *
 * THE BOARD'S OWN CODE OVER THE BOARD'S OWN READS. The figures are src/wpbl/derive/trackedSeason.ts,
 * which the Tracked board draws from, and the inputs are the app's own reads (src/wpbl/api), run
 * here with the anon key exactly as a browser runs them. A copy of either would drift, and a player
 * page that disagreed with the board it links to would be wrong where nothing reports it.
 *
 * THE MARKER IS READ FIRST, before the fingerprint and before any input. Anything that changes after
 * it then leaves the stored `inputs_at` behind the live marker, and readers hide the rows until the
 * next run. Read last, a change that landed mid-read would be marked as included when it was not.
 *
 * Usage:
 *   npm run tracked-seasons              # compute and write, unless the stored fingerprint matches
 *   npm run tracked-seasons -- --force   # write even so
 *   npm run tracked-seasons -- --dry-run # compute and print, write nothing
 *   npm run tracked-seasons -- --dry-run --out rows.json
 *                                        # and save the rows, to check a reader against them before
 *                                        # the job writes them for every reader
 *
 * Reads with VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY (the app's reads). The fingerprint and the
 * write need SUPABASE_SERVICE_ROLE_KEY (CI) or SUPABASE_DB_URL (by hand).
 */
import { createClient } from '@supabase/supabase-js'
import pg from 'pg'
import {
  fetchWpblAllLines, fetchWpblAllPlayers, fetchWpblCatcherThrows, fetchWpblFieldedBalls, fetchWpblGamesPitches,
  fetchWpblPlayLog, fetchWpblPricedBalls, fetchWpblRunEnvironment, fetchWpblSchedule, fetchWpblTrackingBoard,
  fetchWpblTrackingPitchTypes,
} from '../src/wpbl/api'
import { fetchWpblBallReadings } from '../src/wpbl/api/trackedBalls'
import { trackedBallRows, type TrackedBallRow } from '../src/wpbl/derive/trackedBalls'
import { fitCatchModel } from '../src/wpbl/derive/trackedFielding'
import { inSeason, seasonOf, type SeasonScope } from '../src/wpbl/season'
import { fitExpected, seasonGames, trackedPitches, trackedSeasonRows, trackedTeamRows } from '../src/wpbl/derive/trackedSeason'
import { playerValueSeasons } from '../src/wpbl/derive/playerValue'
import { TRACKED_SEASONS_VERSION, type TrackedSeasonRow } from '../src/wpbl/derive/trackedSeasonRow'

const DRY_RUN = process.argv.includes('--dry-run') || process.env.DRY_RUN === 'true'
const FORCE = process.argv.includes('--force') || process.env.FORCE === 'true'
const OUT = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] ?? null : null
const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? ''
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
const DB_URL = process.env.SUPABASE_DB_URL ?? ''
const SCOPES: SeasonScope[] = ['regular', 'postseason', 'all']

if (!process.env.VITE_SUPABASE_URL || !process.env.VITE_SUPABASE_ANON_KEY) {
  console.error('Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY: the inputs are the app\'s own reads.')
  process.exit(1)
}
if (!SERVICE_KEY && !DB_URL) {
  console.error('Set SUPABASE_SERVICE_ROLE_KEY or SUPABASE_DB_URL: the fingerprint is the job\'s alone.')
  process.exit(1)
}

/** One query against the database, by whichever key this run holds. */
async function sql<T>(text: string, params: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: DB_URL, ssl: { rejectUnauthorized: false } })
  await client.connect()
  try { return (await client.query(text, params)).rows as T[] } finally { await client.end() }
}
const db = SERVICE_KEY ? createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } }) : null

async function readMarker(): Promise<string> {
  if (db) {
    const { data, error } = await db.from('wpbl_tracked_inputs').select('changed_at').limit(1)
    if (error || !data?.[0]) throw new Error(`marker read failed: ${error?.message ?? 'no row'}`)
    return data[0].changed_at as string
  }
  // As text: pg hands a timestamptz back as a JS Date, which keeps milliseconds, and the marker is
  // kept to the microsecond. Rounded down, every row would sit just behind the mark it was read at.
  const [r] = await sql<{ changed_at: string }>('select changed_at::text as changed_at from wpbl_tracked_inputs')
  if (!r) throw new Error('marker read failed: no row')
  return r.changed_at
}

async function readStamp(): Promise<string> {
  if (db) {
    const { data, error } = await db.from('wpbl_tracked_season_stamp').select('stamp').limit(1)
    if (error || !data?.[0]?.stamp) throw new Error(`stamp read failed: ${error?.message ?? 'no row'}`)
    return data[0].stamp as string
  }
  const [r] = await sql<{ stamp: string }>('select stamp from wpbl_tracked_season_stamp')
  if (!r) throw new Error('stamp read failed: no row')
  return r.stamp
}

/** Both tables' stamps and versions. Either one empty is not current: the balls table began empty
 *  (Dec 13, 2026) under seasons rows whose stamp already matched, and would have stayed so. */
async function storedState(): Promise<{ stamp: string; version: number }[][]> {
  return Promise.all(['wpbl_tracked_seasons', 'wpbl_tracked_balls'].map(async table => {
    if (db) {
      const { data, error } = await db.from(table).select('stamp,version').limit(10000)
      if (error) throw new Error(`${table} stored read failed: ${error.message}`)
      return (data ?? []) as { stamp: string; version: number }[]
    }
    return sql<{ stamp: string; version: number }>(`select distinct stamp, version from ${table}`)
  }))
}

/** The fingerprint still matches: the marker moved for churn (the ingest's identical rewrites).
 *  Only `inputs_at` moves, so readers see the rows again. */
async function recertify(inputsAt: string): Promise<void> {
  if (db) {
    for (const table of ['wpbl_tracked_seasons', 'wpbl_tracked_balls']) {
      const { error } = await db.from(table).update({ inputs_at: inputsAt }).lt('inputs_at', inputsAt)
      if (error) throw new Error(`${table} recertify failed: ${error.message}`)
    }
    return
  }
  await sql('update wpbl_tracked_seasons set inputs_at = $1 where inputs_at < $1', [inputsAt])
  await sql('update wpbl_tracked_balls set inputs_at = $1 where inputs_at < $1', [inputsAt])
}

type Stored<T> = T & { stamp: string; inputs_at: string; version: number }

async function write(rows: Stored<TrackedSeasonRow>[], balls: Stored<TrackedBallRow>[]): Promise<void> {
  const computed_at = new Date().toISOString()
  if (db) {
    // Upsert, then drop what this run did not write. Each row is ranked against this run's set and
    // carries its own stamp, so a reader catching the moment between the two sees either a whole
    // row of this run or a row the marker already hides.
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await db.from('wpbl_tracked_seasons')
        .upsert(rows.slice(i, i + 500).map(r => ({ ...r, computed_at })), { onConflict: 'season,scope,player_id,role' })
      if (error) throw new Error(`wpbl_tracked_seasons upsert failed: ${error.message}`)
    }
    const stamp = rows[0]?.stamp ?? ''
    const { error } = await db.from('wpbl_tracked_seasons').delete().neq('stamp', stamp)
    if (error) throw new Error(`wpbl_tracked_seasons cleanup failed: ${error.message}`)
    // The balls the same way. Not one transaction over the API, but a reader of either table holds
    // rows only where its own `inputs_at` is current, so a moment between the two shows nothing old.
    for (let i = 0; i < balls.length; i += 1000) {
      const { error: e } = await db.from('wpbl_tracked_balls')
        .upsert(balls.slice(i, i + 1000).map(b => ({ ...b, computed_at })), { onConflict: 'game_id,play_sequence' })
      if (e) throw new Error(`wpbl_tracked_balls upsert failed: ${e.message}`)
    }
    const { error: e } = await db.from('wpbl_tracked_balls').delete().neq('stamp', stamp)
    if (e) throw new Error(`wpbl_tracked_balls cleanup failed: ${e.message}`)
    return
  }
  const client = new pg.Client({ connectionString: DB_URL, ssl: { rejectUnauthorized: false } })
  await client.connect()
  try {
    await client.query('begin')
    await client.query('delete from wpbl_tracked_seasons')
    await client.query(
      `insert into wpbl_tracked_seasons (season, scope, player_id, role, stats, splits, arsenal, zones, stamp, inputs_at, version, computed_at)
       select season, scope, player_id, role, stats, splits, arsenal, zones, stamp, inputs_at, version, $2::timestamptz
       from jsonb_to_recordset($1::jsonb) as r(season int, scope text, player_id text, role text, stats jsonb, splits jsonb, arsenal jsonb, zones jsonb,
         stamp text, inputs_at timestamptz, version int)`,
      [JSON.stringify(rows), computed_at])
    await client.query('delete from wpbl_tracked_balls')
    await client.query(
      `insert into wpbl_tracked_balls (game_id, play_sequence, season, postseason, batter_id, team_id, pitcher_id, pitcher_team_id, result, batter_out,
         exit, launch, distance, xba, xslg, stamp, inputs_at, version, computed_at)
       select game_id, play_sequence, season, postseason, batter_id, team_id, pitcher_id, pitcher_team_id, result, batter_out,
         exit, launch, distance, xba, xslg, stamp, inputs_at, version, $2::timestamptz
       from jsonb_to_recordset($1::jsonb) as r(game_id text, play_sequence int, season int, postseason boolean,
         batter_id text, team_id text, pitcher_id text, pitcher_team_id text, result text, batter_out boolean, exit real, launch real, distance real, xba real, xslg real,
         stamp text, inputs_at timestamptz, version int)`,
      [JSON.stringify(balls), computed_at])
    await client.query('commit')
  } catch (err) {
    await client.query('rollback')
    throw err
  } finally {
    await client.end()
  }
}

async function main() {
  const inputsAt = await readMarker()
  const stamp = await readStamp()

  if (!FORCE && !DRY_RUN) {
    const stored = await storedState()
    if (stored.every(t => t.length > 0 && t.every(r => r.stamp === stamp && r.version === TRACKED_SEASONS_VERSION))) {
      await recertify(inputsAt)
      console.log(`Stored rows already match stamp ${stamp}; marked current as of ${inputsAt}.`)
      return
    }
  }

  const [games, players, lines, plays, priced, env, fielded, throws, readings] = await Promise.all([
    fetchWpblSchedule(), fetchWpblAllPlayers(), fetchWpblAllLines(), fetchWpblPlayLog(null),
    fetchWpblPricedBalls(), fetchWpblRunEnvironment(), fetchWpblFieldedBalls(), fetchWpblCatcherThrows(),
    fetchWpblBallReadings(),
  ])
  // The app's reads answer an empty list rather than throw, so an empty one is a failed read here,
  // and writing from it would rank every player against nobody.
  if (games.length === 0 || players.length === 0 || lines.batting.length === 0 || plays.length === 0 || priced.length === 0
    || fielded.length === 0 || readings.length < priced.length) {
    throw new Error(`empty read (${games.length} games, ${players.length} players, ${lines.batting.length} batting lines, `
      + `${plays.length} plays, ${priced.length} priced balls, ${fielded.length} fielded balls, ${readings.length} readings); nothing written`)
  }
  const live = games.filter(g => g.status === 'live')
  if (live.length > 0 && !DRY_RUN) {
    console.log(`${live.length} game(s) live; nothing written. The next run after the final will compute it.`)
    return
  }

  const fit = fitExpected(plays, priced)
  const catchModel = fitCatchModel(fielded, plays)
  if (catchModel) console.log(`catch model: ${catchModel.n} outfield chances`)
  const years = [...new Set(games.filter(g => g.status === 'final').map(seasonOf).filter((y): y is number => y != null))].sort()
  const rows: (TrackedSeasonRow & { stamp: string; inputs_at: string; version: number })[] = []
  for (const season of years) {
    const finals = games.filter(g => g.status === 'final' && seasonOf(g) === season).map(g => g.id)
    const [track, pitchTypes, pitchRows] = await Promise.all([
      fetchWpblTrackingBoard(season), fetchWpblTrackingPitchTypes(season), fetchWpblGamesPitches(finals),
    ])
    if (track.games.length === 0) { console.log(`${season}: no tracking.`); continue }
    if (pitchRows.length === 0) throw new Error(`${season}: tracking but no pitches read; nothing written`)
    const cut = <T extends { game_id: string }>(r: T[]) => inSeason(r, games, season)
    const seasonPlays = cut(plays)
    const seasonPitches = cut(trackedPitches(pitchRows, plays, players))
    const base = {
      season, games, players, pitchTypes: cut(pitchTypes),
      track: { games: cut(track.games), pitchers: cut(track.pitchers), batters: cut(track.batters), highlights: cut(track.highlights) },
      batting: cut(lines.batting), pitching: cut(lines.pitching), seasonPlays, seasonPitches, fit, env,
      fielded: cut(fielded), throws: cut(throws), catchModel,
    }
    const sGames = seasonGames(games, season)
    for (const scope of SCOPES) {
      // WAR's parts for the Value rows, by the Stats tab's own engine over the same plays and lines.
      const value = new Map(playerValueSeasons(seasonPlays, sGames, players, { batting: base.batting, pitching: base.pitching }, scope)
        .seasons.map(s => [s.player.id, s.totals]))
      // The teams' rows from the same inputs, for the Teams table's Tracked view.
      const built = [...trackedSeasonRows({ ...base, scope, value }), ...trackedTeamRows({ ...base, scope })]
      for (const r of built) {
        for (const s of r.stats) {
          // JSON cannot carry NaN or Infinity: either would arrive as null and print as a dash.
          if (!Number.isFinite(s.value)) throw new Error(`${season} ${scope} ${r.player_id} ${s.key} is ${s.value}; nothing written`)
        }
      }
      rows.push(...built.map(r => ({ ...r, stamp, inputs_at: inputsAt, version: TRACKED_SEASONS_VERSION })))
      const ranked = (role: string) => built.filter(r => r.role === role && r.stats.some(s => s.rank != null)).length
      const fielders = built.filter(r => r.role === 'fielding').length
      console.log(`${season} ${scope}: ${built.length} rows; ${ranked('hitting')} hitters and ${ranked('pitching')} pitchers ranked on something; `
        + `${fielders} fielders, ${ranked('fielding')} ranked on pop time; ${built.filter(r => r.role === 'team_hitting').length} teams`)
    }
  }
  if (rows.length === 0) throw new Error('no rows computed; nothing written')
  const balls = trackedBallRows(fit, plays, readings, games, lines.batting)
    .map(b => ({ ...b, stamp, inputs_at: inputsAt, version: TRACKED_SEASONS_VERSION }))
  for (const b of balls) {
    if (b.xba != null && !(b.xba >= 0 && b.xba <= 1)) throw new Error(`${b.game_id}:${b.play_sequence} xBA is ${b.xba}; nothing written`)
    if ((b.xslg == null) !== (b.xba == null) || (b.xslg != null && !(b.xslg >= 0 && b.xslg <= 4))) throw new Error(`${b.game_id}:${b.play_sequence} xSLG is ${b.xslg}; nothing written`)
  }
  // Every priced ball is a row with its xBA: the readings are a superset of the priced read.
  const xbaRows = balls.filter(b => b.xba != null).length
  if (xbaRows !== (fit?.joined.size ?? 0)) throw new Error(`${xbaRows} balls priced against ${fit?.joined.size ?? 0} in the fit; nothing written`)
  console.log(`balls: ${balls.length} rows, ${xbaRows} with xBA, ${balls.filter(b => b.result === 'hr' && b.distance != null).length} home runs with a distance`)

  if (DRY_RUN) {
    const sample = rows.find(r => r.scope === 'regular' && r.role === 'pitching' && r.stats.length >= 5)
    if (sample) console.log('\nsample:', JSON.stringify(sample.stats))
    const hitter = rows.find(r => r.scope === 'regular' && r.role === 'hitting' && (r.splits?.length ?? 0) === 3)
    if (hitter) console.log('splits:', JSON.stringify(hitter.splits))
    const fielder = rows.find(r => r.scope === 'regular' && r.role === 'fielding' && r.stats.length >= 3)
    if (fielder) console.log('fielding:', JSON.stringify(fielder.stats))
    for (const r of rows.filter(r => r.scope === 'regular' && r.role.startsWith('team_'))) {
      console.log(`${r.role} ${r.player_id}:`, r.stats.map(s => `${s.key}=${Number(s.value.toFixed(3))}/${s.n}`).join(' '))
    }
    if (OUT) {
      const { writeFileSync } = await import('node:fs')
      writeFileSync(OUT, JSON.stringify(rows))
      console.log(`rows saved to ${OUT}`)
    }
    const longest = balls.filter(b => b.result === 'hr' && b.distance != null).sort((a, b) => b.distance! - a.distance!)[0]
    if (longest) console.log('longest home run:', JSON.stringify(longest))
    console.log(`\n--dry-run: ${rows.length} rows and ${balls.length} balls, nothing written. Stamp ${stamp}.`)
    return
  }
  await write(rows, balls)
  console.log(`\nwrote ${rows.length} rows and ${balls.length} balls; stamp ${stamp}, current as of ${inputsAt}`)
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})
