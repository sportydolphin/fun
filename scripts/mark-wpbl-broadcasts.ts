/**
 * Writes where every plate appearance is on the league's broadcast (wpbl_video_marks), for the games whose
 * video has been timed against the radar's clock (BROADCASTS in src/wpbl/derive/broadcastSync.ts).
 *
 *   npm run video-marks -- --dry-run # work out and print, write nothing
 *   npm run video-marks
 *
 * RUN IT AGAIN after a game is added to BROADCASTS or the league edits one of these finals: the site drops a
 * mark that no longer matches its play, so an edited play loses its button until then.
 *
 * Reads what a reader's browser reads; the write needs SUPABASE_DB_URL.
 */
import pg from 'pg'
import {
  fetchWpblAllPlayers, fetchWpblCatcherThrows, fetchWpblGameBalls, fetchWpblGameBetween, fetchWpblGameFielding,
  fetchWpblGameLines, fetchWpblGamePlays, fetchWpblGameTracking, fetchWpblSchedule,
} from '../src/wpbl/api'
import { BROADCASTS, frameClocks } from '../src/wpbl/derive/broadcastSync'
import { buildGameReplay } from '../src/wpbl/derive/gameReplay'
import { videoMarks, type VideoMarks } from '../src/wpbl/derive/playClips'
import { buildWpblTimeline } from '../src/wpbl/liveField'
import type { WpblRunValuePlay } from '../src/wpbl/types'

const DRY_RUN = process.argv.includes('--dry-run')
const DB_URL = process.env.SUPABASE_DB_URL ?? ''
if (!DRY_RUN && !DB_URL) {
  console.error('Set SUPABASE_DB_URL, or pass --dry-run.')
  process.exit(1)
}

const [games, players, catcherThrows] = await Promise.all([fetchWpblSchedule(), fetchWpblAllPlayers(), fetchWpblCatcherThrows()])
const rows: VideoMarks[] = []
for (const [gameId, broadcast] of Object.entries(BROADCASTS)) {
  // Watch plays YouTube alone, and the table is public.
  if (!('videoId' in broadcast.source)) continue
  const { videoId } = broadcast.source
  const game = games.find(g => g.id === gameId)
  if (!game) throw new Error(`${gameId} is not on the schedule: the read failed, or the id is wrong.`)
  const [plays, lines, tracking, balls, records, between] = await Promise.all([
    fetchWpblGamePlays(gameId), fetchWpblGameLines(gameId), fetchWpblGameTracking(gameId), fetchWpblGameBalls(gameId),
    fetchWpblGameFielding(gameId), fetchWpblGameBetween(gameId),
  ])
  const { frames } = buildGameReplay({
    game, plays: plays as unknown as WpblRunValuePlay[], tracking, balls, records, catcherThrows, notes: [], winProb: null,
    heightOf: () => null,
    timeline: buildWpblTimeline({ game, plays, players, battingLines: lines.batting, pitchingLines: lines.pitching, between }),
  })
  const marks = videoMarks(frames, frameClocks(frames, broadcast), plays, broadcast.skip)
  const batted = plays.filter(p => p.pitch_sequence).length
  console.log(`${game.game_date} ${videoId}: ${marks.length} of ${batted} plate appearances, ${marks.reduce((n, m) => n + m.at.filter(s => s != null).length, 0)} pitches`)
  // The reads answer a failure with nothing, and an empty row would take every button off the game.
  if (!marks.length || marks.length < batted * 0.9) throw new Error('Too few plays timed: a read failed, or the pitch links are missing. Nothing written.')
  rows.push({ video_id: videoId, game_id: gameId, marks })
}

if (DRY_RUN) {
  console.log('--dry-run: nothing written.')
} else {
  const client = new pg.Client({ connectionString: DB_URL, ssl: { rejectUnauthorized: false } })
  await client.connect()
  try {
    for (const r of rows) {
      await client.query(
        `insert into public.wpbl_video_marks (video_id, game_id, marks) values ($1, $2, $3)
         on conflict (video_id) do update set game_id = excluded.game_id, marks = excluded.marks, updated_at = now()`,
        [r.video_id, r.game_id, JSON.stringify(r.marks)])
    }
  } finally {
    await client.end()
  }
  console.log(`Wrote ${rows.length} videos.`)
}
process.exit(0)
