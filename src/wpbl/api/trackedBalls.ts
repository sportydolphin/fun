// Every tracked ball in play, stored with its xBA (wpbl_tracked_balls), and the job's read behind it.
// A module of its own, off the `api` barrel: the barrel rides in every reader's first load, and these
// are read only by the game sheet and the search box, which load on demand.
import { supabase } from '../../lib/supabase'
import { safe, keyedCache, emptyList, fetchAllPaged, numOrNull, readCurrent, type TableReader } from './core'
import { trackedSeasonsCurrent } from '../derive/trackedSeasonsVersion'
import type { BallReading, TrackedBallRow } from '../derive/trackedBalls'

/** Every fair ball in play the radar read, tied to its play, with the events view's distance: the
 *  tracked-seasons job's input for `wpbl_tracked_balls` (derive/trackedBalls.ts). No page reads it. */
export async function fetchWpblBallReadings(): Promise<BallReading[]> {
  const rows = await fetchAllPaged<Record<string, unknown>>('fetchWpblBallReadings', (from, to) =>
    supabase.from('wpbl_pitch_links')
      .select('game_id,play_sequence,e:wpbl_tracking_events!inner(exit:exit_speed,launch:launch_angle,distance)')
      .eq('code', 'P').eq('e.fair', true)
      .order('activity_id', { ascending: true })
      .range(from, to) as unknown as
      PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>)
  const out: BallReading[] = []
  for (const r of rows) {
    const e = (Array.isArray(r.e) ? r.e[0] : r.e) as Record<string, unknown> | null | undefined
    const seq = numOrNull(r.play_sequence)
    if (seq == null) continue
    const exit = numOrNull(e?.exit), launch = numOrNull(e?.launch), distance = numOrNull(e?.distance)
    if (exit == null && launch == null && distance == null) continue
    out.push({ game_id: String(r.game_id), play_sequence: seq, exit: exit != null && exit > 0 ? exit : null, launch, distance })
  }
  return out
}

const BALL_SELECT = 'game_id,play_sequence,season,postseason,batter_id,team_id,pitcher_id,pitcher_team_id,result,batter_out,exit,launch,distance,xba,version,inputs_at'
type StoredBall = TrackedBallRow & { version: number; inputs_at: string }

async function readTrackedInputs(from: TableReader): Promise<string | null> {
  const marker = await safe<{ changed_at: string }[]>('fetchWpblTrackedInputs', () =>
    from('wpbl_tracked_inputs').select('changed_at').limit(1) as unknown as
      PromiseLike<{ data: { changed_at: string }[] | null; error: unknown }>,
    [])
  return marker[0]?.changed_at ?? null
}

/** Stored balls, or none unless every one is current (trackedSeasonsCurrent): a stale xBA is hidden
 *  until the next run, never printed. Asked again uncached before hiding (core.ts's readCurrent says why).
 *  The version and marker columns are dropped on the way out. */
async function currentBalls(read: (from: TableReader) => Promise<StoredBall[]>): Promise<TrackedBallRow[]> {
  const { rows, current } = await readCurrent(async from => {
    const [rows, marker] = await Promise.all([read(from), readTrackedInputs(from)])
    return { rows, current: trackedSeasonsCurrent(rows, marker) }
  }, r => r.current || r.rows.length === 0)
  return current ? rows.map(({ version: _v, inputs_at: _i, ...b }) => b) : []
}

// One final's balls, for the play-by-play's xBA and the recap's two outs: a few dozen rows by the key.
const gameBallsCache = keyedCache('gameBalls', (gameId: string) => currentBalls(from =>
  safe<StoredBall[]>('fetchWpblGameBalls', () =>
    from('wpbl_tracked_balls').select(BALL_SELECT).eq('game_id', gameId)
      .order('play_sequence', { ascending: true }) as unknown as PromiseLike<{ data: StoredBall[] | null; error: unknown }>,
    [])), emptyList)
export const fetchWpblGameBalls = (gameId: string) => gameBallsCache.fetch(gameId)

/** Who a season's top balls are for: the batter's side (`teamId`, `batterIds`) or the pitcher's
 *  (`pitchingTeamId`, `pitcherIds`), each team the one on that game's schedule. */
export interface BallOwners { teamId?: string; batterIds?: string[]; pitchingTeamId?: string; pitcherIds?: string[] }

/** Which balls a record counts: home runs, any hit, or a batter put out (an error or a fielder's
 *  choice is neither a hit nor an out, so it is in no list but the whole season's). */
export type BallKind = 'hr' | 'hit' | 'out'

/** A season's top balls in one kind of game (`postseason`, or null for both), by a stored reading, the
 *  high end unless `ascending`: the longest, the hardest-hit, the lowest-xBA hit. A few rows, whatever
 *  the season holds: the season and kind of game come by an index, and a season is under 2,000 balls
 *  to sort. */
export async function fetchWpblTopBalls(
  season: number, postseason: boolean | null, by: 'distance' | 'exit' | 'xba' | 'launch',
  opts: BallOwners & { kind?: BallKind; ascending?: boolean } = {}, limit = 3,
): Promise<TrackedBallRow[]> {
  return currentBalls(from =>
    safe<StoredBall[]>('fetchWpblTopBalls', () => {
      // The filters keep this order: the request's address is the layout sweep's fixture key.
      let q = from('wpbl_tracked_balls').select(BALL_SELECT).eq('season', season)
      if (postseason != null) q = q.eq('postseason', postseason)
      q = q.not(by, 'is', null)
      if (opts.kind === 'hr') q = q.eq('result', 'hr')
      if (opts.kind === 'hit') q = q.neq('result', 'out')
      if (opts.kind === 'out') q = q.eq('batter_out', true)
      if (opts.teamId) q = q.eq('team_id', opts.teamId)
      if (opts.batterIds) q = q.in('batter_id', opts.batterIds)
      if (opts.pitchingTeamId) q = q.eq('pitcher_team_id', opts.pitchingTeamId)
      if (opts.pitcherIds) q = q.in('pitcher_id', opts.pitcherIds)
      return q.order(by, { ascending: opts.ascending ?? false }).order('game_id', { ascending: true }).order('play_sequence', { ascending: true })
        .limit(limit) as unknown as PromiseLike<{ data: StoredBall[] | null; error: unknown }>
    }, []))
}
