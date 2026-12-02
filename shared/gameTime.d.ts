// Types for shared/gameTime.js. Hand-written like the other shared sidecars.
export const WPBL_TZ: 'America/Chicago'

/** The true UTC instant of first pitch, or null when the date or "H:MM AM/PM" time is unusable. */
export function gameStartMs(gameDate: string | null | undefined, startTime: string | null | undefined): number | null
