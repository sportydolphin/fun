import type { FinderBoardSide, FinderOptions, FinderStoredFigure } from '../league/finder'
import { fetchWpblTrackedBoard, getCachedWpblTrackedBoard, type WpblTrackedBoardRead } from './api/tracking'
import type { SeasonScope } from './season'

// FIND'S TRACKED STATS, from the stored rows the Players board's Tracked view reads
// (`wpbl_tracked_seasons`), never computed here: a season's exit speeds and tempo are thousands of
// pitches, and the stored row is the same figure the view prints, with the same gate.

type Lookup = NonNullable<FinderOptions['stored']>
export interface FinderStoredRead { year: number; read: WpblTrackedBoardRead }

/** The engine's lookup over one read per season. A read from an older version of the rows is left
 *  out, as the Tracked view leaves it out: its figures are not the ones the definitions describe. A
 *  row of a question over one season carries no year, so it takes the one season read. */
export function finderStoredLookup(side: FinderBoardSide, reads: readonly FinderStoredRead[]): Lookup {
  const by = new Map<string, ReadonlyMap<string, FinderStoredFigure>>()
  for (const { year, read } of reads) {
    if (!read.current) continue
    for (const r of read.rows) if (r.role === side) by.set(`${year}:${r.player_id}`, new Map(r.stats.map(s => [s.key, s])))
  }
  const only = reads.length === 1 ? reads[0].year : null
  return (playerId, year) => by.get(`${year ?? only}:${playerId}`) ?? null
}

/** The reads already in hand for these seasons, or null until every one is. */
export function cachedFinderStored(years: readonly number[], scope: SeasonScope): FinderStoredRead[] | null {
  const reads = years.map(year => ({ year, read: getCachedWpblTrackedBoard(year, scope) }))
  return reads.every(r => r.read) ? reads as FinderStoredRead[] : null
}

/** One read per season, each cached app-wide with the Tracked view's. */
export function readFinderStored(years: readonly number[], scope: SeasonScope): Promise<FinderStoredRead[]> {
  return Promise.all(years.map(year => fetchWpblTrackedBoard(year, scope).then(read => ({ year, read }))))
}
