// The strike-zone plot's geometry, in feet from the plate, catcher's view. Its own module so the
// game page's per-at-bat zone (gameDetail/PitchZone.tsx) shares it without loading the player
// page's location card.

// THE FRAME, in feet, measured on 2026's 10,785 located pitches rather than guessed: it holds 98%
// of them. The rest are dropped and counted under the plot. They used to be clamped to the edge,
// which stacked a wild pitch on the frame as if it had been thrown there.
export const SIDE_MIN = -2.75, SIDE_MAX = 2.75, H_MIN = -0.5, H_MAX = 5.25

// THE RULEBOOK ZONE'S WIDTH: a 17-inch plate plus a ball's width, 0.83 feet a side. Its height is
// this league's: half of 2026's taken pitches at mid-plate were called strikes from 1.4 to 3.4
// feet up, about knee to midriff on a shorter batter than MLB's usual 1.5 to 3.5.
//
// For a few hours on Dec 11, 2026 the box was drawn 1.4 feet a side, where the umpires called half
// of taken pitches strikes, and read as a wide, flat box. The radar's scale is not why: hit
// batters sit 1.9 feet out on average and balls put in play within 1.0 foot for 90%, both about
// MLB's. The umpires called it wide, which belongs on the umpire board, not in the zone.
export const ZONE_HALF = 0.83, ZONE_BOT = 1.4, ZONE_TOP = 3.4
export const PLATE_HALF = 17 / 24
