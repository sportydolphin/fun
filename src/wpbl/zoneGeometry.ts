// The strike-zone plot's geometry, in feet from the plate, catcher's view. Its own module so the
// game page's per-at-bat zone (gameDetail/PitchZone.tsx) shares it without loading the player
// page's location card.

// THE FRAME, in feet, measured on 2026's 10,785 located pitches rather than guessed: it holds 98%
// of them. The rest are dropped and counted under the plot. They used to be clamped to the edge,
// which stacked a wild pitch on the frame as if it had been thrown there.
export const SIDE_MIN = -2.75, SIDE_MAX = 2.75, H_MIN = -0.5, H_MAX = 5.25

// EACH BATTER'S OWN ZONE (owner's call, Dec 11, 2026), the one the umpire board grades calls
// against (derive/umpireCalls.ts): the plate's width, and from 27% to 53.5% of the batter's standing
// height, ABS's proportions for the rulebook's hollow of the knee and midpoint of the torso. Heights
// are ours (wpbl_players.height_in); a batter without one gets 5'6", about the league's middle.
// ANY PART OF THE BALL IS A STRIKE, so every edge here sits a ball's radius outside the zone itself.
//
// Until then every chart drew one box, 1.4 to 3.4 feet, where half of 2026's taken pitches at
// mid-plate were called strikes. The umpires call the top higher than the rule's 53.5%: 81% of the
// takes between a batter's own top and 3.4 feet were called strikes. The box says what the rule
// gives each batter; how the umpires called it belongs on the umpire board.
//
// A CHART OF MANY BATTERS draws one box, the 5'6" batter's (ZONE_BOT, ZONE_TOP), and moves each
// pitch's height onto it (`toZoneHeight`): a pitch at the top of a 5'2" batter's zone is drawn at
// the top of the box, as it was to that batter. Side to side nothing moves, the plate is the plate.
//
// The width: a 17-inch plate plus a ball, 0.83 feet a side. For a few hours on Dec 11, 2026 it was
// drawn 1.4 feet a side, where the umpires called half of taken pitches strikes, and read as a wide,
// flat box. The umpires called it wide, which belongs on the umpire board, not in the zone.

/** A ball's radius in feet: 2.9 inches across. */
export const BALL_RADIUS = 2.9 / 24
/** The height used where none was found, in inches. */
export const DEFAULT_HEIGHT_IN = 66
/** The zone's bottom and top as shares of standing height. */
export const ZONE_BOTTOM_SHARE = 0.27
export const ZONE_TOP_SHARE = 0.535
export const PLATE_HALF = 17 / 24

/** One batter's strike zone for any part of the ball, in feet: half-width, bottom, top. */
export function strikeZone(heightIn: number | null | undefined): { half: number; bottom: number; top: number } {
  const ft = (heightIn ?? DEFAULT_HEIGHT_IN) / 12
  return { half: PLATE_HALF + BALL_RADIUS, bottom: ZONE_BOTTOM_SHARE * ft - BALL_RADIUS, top: ZONE_TOP_SHARE * ft + BALL_RADIUS }
}

const REF = strikeZone(DEFAULT_HEIGHT_IN)
/** The box a chart of many batters draws: the 5'6" batter's, ball included. */
export const ZONE_HALF = REF.half, ZONE_BOT = REF.bottom, ZONE_TOP = REF.top

/** A pitch's height moved onto the drawn box from its batter's own zone, so the same place in the
 *  zone draws at the same place on the chart whoever was batting. Linear through both edges. */
export function toZoneHeight(height: number, heightIn: number | null | undefined): number {
  const z = strikeZone(heightIn)
  return ZONE_BOT + (height - z.bottom) * (ZONE_TOP - ZONE_BOT) / (z.top - z.bottom)
}
