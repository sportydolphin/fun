/**
 * Works out the notes and the odds of each game with a timed broadcast (BROADCASTS in
 * src/wpbl/derive/broadcastSync.ts) and stores them for its replay (wpbl_game_replays).
 *
 *   npm run replays -- --dry-run # work out and print, write nothing
 *   npm run replays
 *   npm run replays -- --odds-files # only the public games' odds, src/wpbl/replay/odds/; no database write
 *
 * RUN IT AGAIN after a game is added to BROADCASTS, after the league or RetroWPBL changes a play of any
 * final, or after the notes engine changes. A game's own changed plays make the site ignore its row; an
 * earlier game's do not, and would leave a "first" that is no longer one.
 *
 * It never publishes: a new row is the owner's alone, and an old one keeps the published_at it had.
 * A public game (WPBL_REPLAYS) reads its odds from that file, so write the files again too, and commit them.
 * Reads what a reader's browser reads; the write needs SUPABASE_DB_URL.
 */
import { writeFileSync } from 'node:fs'
import pg from 'pg'
import { fetchWpblAllLines, fetchWpblAllPlayers, fetchWpblGamePlays, fetchWpblPlayLog, fetchWpblSchedule, fetchWpblTeams } from '../src/wpbl/api'
import { BROADCASTS } from '../src/wpbl/derive/broadcastSync'
import { wpblLiveNotes } from '../src/wpbl/derive/liveNotes'
import { placeKey, storeReplay, type StoredReplay } from '../src/wpbl/derive/storedReplay'
import { gameWinProb, winProbModel } from '../src/wpbl/derive/winProbability'
import { WPBL_REPLAYS } from '../src/wpbl/routes'
import type { WpblRunValuePlay } from '../src/wpbl/types'

const DRY_RUN = process.argv.includes('--dry-run')
const ODDS_FILES = process.argv.includes('--odds-files')
const DB_URL = process.env.SUPABASE_DB_URL ?? ''
if (!DRY_RUN && !ODDS_FILES && !DB_URL) {
  console.error('Set SUPABASE_DB_URL, or pass --dry-run.')
  process.exit(1)
}

const [games, plays, lines, players, teams] = await Promise.all([
  fetchWpblSchedule(), fetchWpblPlayLog(null), fetchWpblAllLines(), fetchWpblAllPlayers(), fetchWpblTeams(),
])
// The reads answer a failure with nothing, and a history with a hole in it makes false firsts.
const logged = new Set(plays.map(p => p.game_id))
const missing = games.filter(g => g.status === 'final' && !logged.has(g.id))
if (!games.length || !players.length || !teams.length || !lines.batting.length || !lines.pitching.length || missing.length) {
  throw new Error(`A read failed or a final has no plays (${missing.map(g => g.id).join(', ') || 'empty read'}). Nothing written.`)
}

const notes = wpblLiveNotes({ games, plays, lines: [...lines.batting, ...lines.pitching], players, teams })
const model = winProbModel(plays, games)
const playOf = new Map(plays.map(p => [placeKey(p), p]))
const rows: StoredReplay[] = []
for (const gameId of Object.keys(BROADCASTS)) {
  const game = games.find(g => g.id === gameId)
  if (!game) throw new Error(`${gameId} is not on the schedule.`)
  const own = await fetchWpblGamePlays(gameId) as unknown as WpblRunValuePlay[]
  const list = notes.get(gameId) ?? []
  const row = storeReplay({ gameId, plays: own, notes: list, winProb: gameWinProb(model, own, game), playOf: p => playOf.get(placeKey(p)) })
  if (!list.length || !row.odds.length) throw new Error(`${game.game_date} has no notes or no odds: a read failed. Nothing written.`)
  console.log(`${game.game_date} ${game.away_team_id} at ${game.home_team_id}: ${list.length} notes, ${list.filter(n => n.feed).length} in the feed, ${row.odds.length} plays, ${Math.round(JSON.stringify(row).length / 1024)} KB`)
  rows.push(row)
}

if (ODDS_FILES) {
  for (const { gameId } of Object.values(WPBL_REPLAYS)) {
    const row = rows.find(r => r.game_id === gameId)
    if (!row) throw new Error(`${gameId} is public and has no broadcast.`)
    writeFileSync(`src/wpbl/replay/odds/${gameId}.json`, `${JSON.stringify({ plays_key: row.plays_key, odds: row.odds.map(([n, p]) => [n, Number(p.toFixed(4))]) })}\n`)
  }
  console.log(`Wrote ${Object.keys(WPBL_REPLAYS).length} odds files.`)
} else if (DRY_RUN) {
  console.log('--dry-run: nothing written.')
} else {
  const client = new pg.Client({ connectionString: DB_URL, ssl: { rejectUnauthorized: false } })
  await client.connect()
  try {
    for (const r of rows) {
      await client.query(
        `insert into public.wpbl_game_replays (game_id, notes, odds, said, plays_key) values ($1, $2, $3, $4, $5)
         on conflict (game_id) do update set notes = excluded.notes, odds = excluded.odds, said = excluded.said,
           plays_key = excluded.plays_key, updated_at = now()`,
        [r.game_id, JSON.stringify(r.notes), JSON.stringify(r.odds), JSON.stringify(r.said), r.plays_key])
    }
  } finally {
    await client.end()
  }
  console.log(`Wrote ${rows.length} games.`)
}
process.exit(0)
