// Each pitcher's stored pitch types (wpbl_tracked_seasons.arsenal), for the search box's "Sato slider
// spin" and "fastest curveball". A module of its own, off the `api` barrel: the barrel rides in every
// reader's first load, and only the search box reads these.
import { safe, keyedCache, emptyList, readCurrent, type TableReader } from './core'
import { trackedSeasonsCurrent } from '../derive/trackedSeasonsVersion'
import type { TrackedArsenalType } from '../derive/trackedSeasonRow'
import type { SeasonScope } from '../season'

export interface PitcherArsenal { pitcherId: string; types: TrackedArsenalType[] }
type Stored = { player_id: string; arsenal: TrackedArsenalType[] | null; version: number; inputs_at: string }

// One season's slice: about thirty pitchers' rows, a few types each. None unless every row is current
// (trackedSeasonsCurrent): a stale figure is hidden until the job's next run, never printed.
async function readArsenals(from: TableReader, key: string): Promise<{ rows: Stored[]; current: boolean }> {
  const [season, scope] = key.split(':')
  const [rows, marker] = await Promise.all([
    safe<Stored[]>('fetchWpblArsenals', () =>
      from('wpbl_tracked_seasons').select('player_id,arsenal,version,inputs_at')
        .eq('season', Number(season)).eq('scope', scope).eq('role', 'pitching').not('arsenal', 'is', null)
        .order('player_id', { ascending: true }) as unknown as PromiseLike<{ data: Stored[] | null; error: unknown }>,
      []),
    safe<{ changed_at: string }[]>('fetchWpblTrackedInputs', () =>
      from('wpbl_tracked_inputs').select('changed_at').limit(1) as unknown as
        PromiseLike<{ data: { changed_at: string }[] | null; error: unknown }>,
      []),
  ])
  return { rows, current: trackedSeasonsCurrent(rows, marker[0]?.changed_at ?? null) }
}

const cache = keyedCache('trackedArsenals', async (key: string) => {
  const { rows, current } = await readCurrent(from => readArsenals(from, key), r => r.current || r.rows.length === 0)
  if (!current) return []
  return rows.map((r): PitcherArsenal => ({ pitcherId: r.player_id, types: r.arsenal ?? [] }))
}, emptyList)

export const fetchWpblArsenals = (season: number, scope: SeasonScope) => cache.fetch(`${season}:${scope}`)
