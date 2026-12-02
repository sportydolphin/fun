// When a WPBL game starts, as a real instant. One copy for the client and every cron script.
//
// Plain JS in shared/ because the .mjs scripts cannot import src/wpbl/constants.ts: it pulls the
// team logos in as Vite assets. Before this file each script carried its own copy of the math, seven
// in all, and a fix to one (a time zone, a date format the feed starts sending) would have reached
// only that job, leaving the Discord board, the push sender and Bluesky disagreeing about first pitch.
//
// IMPORTS NOTHING, so the client bundle, the Node scripts and the esbuild-bundled .ts scripts all
// take it as it is.

/** The single hub venue's zone. The feed's start times are flat wall clocks there. */
export const WPBL_TZ = 'America/Chicago'

/**
 * The true UTC instant of first pitch, from the feed's date ("2026-08-07") and its flat Central
 * wall clock ("6:30 PM"). Null when either is missing or the time is not "H:MM AM/PM".
 *
 * The wall clock is read as UTC, then corrected by Central's offset at that instant, so it is
 * DST-safe with no hard-coded offset.
 */
export function gameStartMs(gameDate, startTime) {
  if (!gameDate || !startTime) return null
  const m = String(startTime).trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  if (!m) return null
  let h = parseInt(m[1], 10) % 12
  if (/pm/i.test(m[3])) h += 12
  const [y, mo, d] = String(gameDate).split('-').map(Number)
  const naive = Date.UTC(y, mo - 1, d, h, parseInt(m[2], 10))
  const ref = new Date(naive)
  const offset = new Date(ref.toLocaleString('en-US', { timeZone: 'UTC' })).getTime()
    - new Date(ref.toLocaleString('en-US', { timeZone: WPBL_TZ })).getTime()
  return naive + offset
}
