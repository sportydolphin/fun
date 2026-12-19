// The stored tracked seasons' version and currency check (wpbl_tracked_seasons), apart from the stat
// definitions in trackedSeasonRow.ts: the data layer reads these two in the first load, and bundled
// with the definitions every new stored stat grew that load (Dec 13, 2026).

/** Bump when a stored row's meaning changes (a stat added, a gate moved): a reader shows only rows
 *  of this version, so the panel waits for the job rather than mixing two definitions. */
export const TRACKED_SEASONS_VERSION = 10

/** The rows are what the job last wrote for the inputs as they stand: of this version, and read
 *  from inputs no older than the marker the database moves on any change (the migration says why
 *  a marker and not a fingerprint). No rows, or no marker, is not current. */
export function trackedSeasonsCurrent(rows: readonly { version: number; inputs_at: string }[], marker: string | null): boolean {
  if (rows.length === 0 || marker == null) return false
  const at = Date.parse(marker)
  return rows.every(r => r.version === TRACKED_SEASONS_VERSION && Date.parse(r.inputs_at) >= at)
}
