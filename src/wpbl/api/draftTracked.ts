// The draft pool's tracked figures (wpbl_tracked_seasons.stats): a narrow read of the pool's ids, for
// the draft page alone. A module of its own, off the `api` barrel, which rides in every reader's first
// load; and never the whole season's board, which is three times the rows.
import { safe, keyedCache, readCurrent, type TableReader } from './core'
import { trackedSeasonsCurrent } from '../derive/trackedSeasonsVersion'
import type { TrackedStat } from '../derive/trackedSeasonRow'

export interface PoolTracked { playerId: string; role: 'hitting' | 'pitching'; stats: TrackedStat[] }
type Stored = { player_id: string; role: string; stats: TrackedStat[]; version: number; inputs_at: string }

// None unless every row is current (trackedSeasonsCurrent): a stale figure is hidden until the job's
// next run, never printed beside the player page's newer one.
async function readPool(from: TableReader, season: number, ids: string[]): Promise<{ rows: Stored[]; current: boolean }> {
  const [rows, marker] = await Promise.all([
    safe<Stored[]>('fetchDraftPoolTracked', () =>
      from('wpbl_tracked_seasons').select('player_id,role,stats,version,inputs_at')
        .eq('season', season).eq('scope', 'regular').in('role', ['hitting', 'pitching']).in('player_id', ids)
        .order('player_id', { ascending: true }).order('role', { ascending: true }) as unknown as
          PromiseLike<{ data: Stored[] | null; error: unknown }>,
      []),
    safe<{ changed_at: string }[]>('fetchWpblTrackedInputs', () =>
      from('wpbl_tracked_inputs').select('changed_at').limit(1) as unknown as
        PromiseLike<{ data: { changed_at: string }[] | null; error: unknown }>,
      []),
  ])
  return { rows, current: trackedSeasonsCurrent(rows, marker[0]?.changed_at ?? null) }
}

const cache = keyedCache('draftPoolTracked', async (key: string): Promise<PoolTracked[]> => {
  const [season, ids] = key.split(':')
  const { rows, current } = await readCurrent(from => readPool(from, Number(season), ids.split(',')), r => r.current || r.rows.length === 0)
  if (!current) return []
  return rows.map(r => ({ playerId: r.player_id, role: r.role as PoolTracked['role'], stats: r.stats }))
}, v => v.length === 0)

export const fetchDraftPoolTracked = (season: number, ids: readonly string[]) => cache.fetch(`${season}:${ids.join(',')}`)
