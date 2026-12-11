// Which TrackMan readings to believe, and one name for each pitch type. Pure, so the board, the
// game page and the player's location map all read a pitch the same way.
//
// The SQL twin of the two reading tests is `wpbl_tracking_events`
// (scripts/migrations/20261211014120_wpbl_tracking_misreads.sql), which the board's views read
// through; the game page reads the table itself and comes here. Change both or neither, or a pitch
// reads 3,557 rpm in its game and 1,750 on the board.

/** Spin at or above this is the radar reading the ball twice. In the 2026 season every one of the
 *  51 readings this high sat 1.8 to 2.25 times the same pitcher's median for the same pitch, past
 *  a gap between 2,750 and 3,000 that no honest reading falls into. */
export const TRACKING_SPIN_MAX = 3000

/** A spin rate, or null when there is none or it is a doubled reading. */
export function trustedSpin(rpm: number | null): number | null {
  return rpm != null && rpm > 0 && rpm < TRACKING_SPIN_MAX ? rpm : null
}

/** An exit speed, or null when it is a ball driven into the ground read as the hardest of the
 *  season: 113.7 mph at -27 degrees that went 8 feet, 110.9 at -46 that went 2, against an honest
 *  best of 104.9. Without a launch angle there is nothing to test, so the reading stands. */
export function trustedExit(exit: number | null, launch: number | null): number | null {
  if (exit == null) return null
  return exit > 105 && launch != null && launch < -20 ? null : exit
}

/** The feed's pitch type folded to one name per pitch: its alternate fastball spellings become
 *  "Fastball" and its "Undefined" and "Other" become null (unknown). The feed's own CamelCase key
 *  otherwise, which callers space out or color by. */
export function pitchTypeKey(t: string | null): string | null {
  if (!t || t === 'Undefined' || t === 'Other') return null
  if (/^(FourSeam|TwoSeam)(FastBall)?$/i.test(t)) return 'Fastball'
  return t
}

/** A pitch type key as a reader writes it: "ChangeUp" is "Changeup", the rest are spaced out of the
 *  feed's CamelCase ("FourSeamFastBall" never gets here; pitchTypeKey folds it first). */
export function pitchTypeLabel(key: string): string {
  if (key === 'ChangeUp') return 'Changeup'
  return key.replace(/([a-z])([A-Z])/g, '$1 $2')
}

// THE BREAK'S SIDE, from the pitcher's hand. TrackMan signs horizontal break toward third base,
// checked on 2026's pitchers: right-handers' fastballs average +5.3 inches and their breaking balls
// -14.0, left-handers' -8.9 and +4.6. A raw sign would read backwards for every lefty, so the table
// names the side instead. Unknown hand: inches alone.
export function breakText(hb: number | null, throws: string | null | undefined): string {
  if (hb == null) return '—'
  const n = Math.round(Math.abs(hb))
  if (throws !== 'R' && throws !== 'L') return `${n}`
  if (n === 0) return '0'
  const arm = throws === 'R' ? hb > 0 : hb < 0
  return `${n} ${arm ? 'arm' : 'glove'}`
}
