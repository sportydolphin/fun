// The stored shape of `wpbl_tracked_seasons`, apart from the code that computes it
// (trackedSeason.ts), so the player page can read the rows without loading the models.
import type { SeasonScope } from '../season'
import type { PitchGroup } from './stuff'

/** Bump when a stored row's meaning changes (a stat added, a gate moved): a reader shows only rows
 *  of this version, so the strip waits for the job rather than mixing two definitions. */
export const TRACKED_SEASONS_VERSION = 2

export type TrackedRole = 'hitting' | 'pitching'

export interface TrackedStatDef {
  key: string
  role: TrackedRole
  label: string
  better: 'high' | 'low'
  /** Decimal places the figure prints at; ties are ranked at that precision, as percentiles.ts
   *  ranks them at their printed form. A share is stored from 0 to 1 and printed as a percent. */
  places: number
  percent?: boolean
  /** What `n` counts. */
  unit: string
}

/** The strip's stats, in render order. Only what the Tracked board ranks, by its own gates. */
export const TRACKED_STATS: readonly TrackedStatDef[] = [
  { key: 'exit', role: 'hitting', label: 'Exit velocity', better: 'high', places: 1, unit: 'balls in play' },
  { key: 'hardHit', role: 'hitting', label: 'Hard-hit%', better: 'high', places: 1, percent: true, unit: 'balls in play' },
  { key: 'xwoba', role: 'hitting', label: 'xwOBA', better: 'high', places: 3, unit: 'balls in play' },
  { key: 'chase', role: 'hitting', label: 'Chase%', better: 'low', places: 1, percent: true, unit: 'pitches out of the zone' },
  { key: 'zoneContact', role: 'hitting', label: 'Z-Contact%', better: 'high', places: 1, percent: true, unit: 'swings in the zone' },
  { key: 'fbVelo', role: 'pitching', label: 'Fastball velocity', better: 'high', places: 1, unit: 'fastballs' },
  { key: 'spin', role: 'pitching', label: 'Spin', better: 'high', places: 0, unit: 'pitches' },
  { key: 'xwoba', role: 'pitching', label: 'xwOBA against', better: 'low', places: 3, unit: 'balls in play' },
  { key: 'zone', role: 'pitching', label: 'Zone%', better: 'high', places: 1, percent: true, unit: 'located pitches' },
  { key: 'chase', role: 'pitching', label: 'Chase%', better: 'high', places: 1, percent: true, unit: 'pitches out of the zone' },
  { key: 'xWhiff', role: 'pitching', label: 'xWhiff%', better: 'high', places: 1, percent: true, unit: 'graded pitches' },
]

/** One stat for one player. `rank`, `of` and `pct` are null below the gate: a figure with its
 *  sample and no percentile, since there is no honest one (percentiles.ts says why). */
export interface TrackedStat {
  key: string
  value: number
  n: number
  gate: number
  rank: number | null
  of: number
  /** 0 = worst of the qualified, 1 = best; direction-aware, as percentiles.ts's. */
  pct: number | null
}

/** One player's role in one slice of one season. */
export interface TrackedSeasonRow {
  season: number
  scope: SeasonScope
  player_id: string
  role: TrackedRole
  stats: TrackedStat[]
  /** A hitter's season against each group of pitches. Unranked: a split is a description. */
  splits?: TrackedSplit[]
}

/** What a hitter did against one group of pitches. Counts only; a reader takes the rates. */
export interface TrackedSplit {
  group: PitchGroup
  pitches: number
  /** Pitches with the scorer's call: the denominator of Swing%. */
  called: number
  swings: number
  whiffs: number
  /** Plate appearances that ended on a pitch of this group. */
  ab: number
  h: number
  hr: number
  bb: number
  so: number
  tb: number
}

/** The rows are what the job last wrote for the inputs as they stand: of this version, and read
 *  from inputs no older than the marker the database moves on any change (the migration says why
 *  a marker and not a fingerprint). No rows, or no marker, is not current. */
export function trackedSeasonsCurrent(rows: readonly { version: number; inputs_at: string }[], marker: string | null): boolean {
  if (rows.length === 0 || marker == null) return false
  const at = Date.parse(marker)
  return rows.every(r => r.version === TRACKED_SEASONS_VERSION && Date.parse(r.inputs_at) >= at)
}
