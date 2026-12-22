import type { SprayZone } from './spray'
import type { PlayRecord } from './playFielding'
import type { FieldPoint } from './replayPlayer'

/**
 * A ball in play from the bat to where it ended up, as near as two sources get.
 *
 * THE RADAR STOPS AT THE FIRST BOUNCE. Its distance is where the ball came down, so a single up the
 * middle "ended" at the mound and half of all ground balls within 20 feet of the plate. Its direction
 * is good, and the scorer names who fielded the ball. So the ball goes along the radar's direction to
 * its first bounce, and on to that fielder's depth.
 *
 * RETROWPBL ADDS HOW IT WAS HIT AND, FOR 173 BALLS, WHERE ("7D", deep left). The type decides whether
 * an infielder waited under it; the place stands in for the fielder's usual depth, and for the
 * direction where the radar has none. A landing the radar followed still outranks both.
 *
 * WHAT IS MEASURED AND WHAT IS NOT is on the result, and the field draws them differently: `tracked`
 * is an end the radar saw, any other end is a fielder's usual depth, and `radar: false` is a direction
 * taken from the scorer's zone too.
 */
export interface BallPath {
  /** Where it first came down, for one that went on from there. */
  bounce: FieldPoint | null
  end: FieldPoint
  /** The end is the radar's landing spot. */
  tracked: boolean
  /** The direction is the radar's, not the middle of the scorer's zone. */
  radar: boolean
}

/** A fielder's usual direction, in degrees from center, and depth in feet (ReplayField's SPOTS). */
const FIELDER: Partial<Record<SprayZone, readonly [number, number]>> = {
  P: [0, 56], '1B': [34, 125], '2B': [11, 165], SS: [-11, 165], '3B': [-34, 125],
  LF: [-36, 255], LCF: [-18, 262], CF: [0, 270], RCF: [18, 262], RF: [36, 255],
}
const OUTFIELD: ReadonlySet<SprayZone> = new Set(['LF', 'LCF', 'CF', 'RCF', 'RF'])

/**
 * How far the radar's direction may be from the fielder's before it is the radar that is wrong. Over
 * the 2,067 balls of 2026 nine in ten were within 20 degrees; past 25 they were nearly all choppers
 * hit straight down, read as far off as behind the plate.
 */
const APART = 25
/** A pitcher fields anything near the mound, so any fair direction agrees. */
const APART_PITCHER = 45
/** Past this the ball was followed through the air, and its direction outranks the scorer's words
 *  ("flied out to rf" is often a ball to right center). */
const FOLLOWED_FT = 110
/** Over this launch angle an infielder waits under the ball; below it a liner is caught on the way. */
const POPUP_DEG = 25
/** An outfielder comes in on a single. */
const CHARGE = 0.85
/** An extra-base hit got past the outfielders. No fence is known, so it stops short of the nearest. */
const EXTRA_FT = 295
const HOMER_FT = 330

/** Retrosheet's hit locations: degrees from center by the fielders' numbers. */
const PLACE_DEG: Record<string, number> = {
  1: 0, 3: 36, 34: 24, 4: 13, '4M': 4, '6M': -4, 6: -13, 56: -24, 5: -36, 7: -31, 78: -16, 8: 0, 89: 16, 9: 31,
}

/** "78D" as a direction and a depth. Null for one that is not on the fair field ("2F"). */
function placeOf(code: string | null | undefined): { deg: number; depth: number; outfield: boolean } | null {
  const m = /^(\d{1,2}M?)(L?)(S|D|XD)?W?$/.exec(code ?? '')
  const deg = m ? PLACE_DEG[m[1]] : undefined
  if (!m || deg == null) return null
  const outfield = /^[789]/.test(m[1])
  const usual = m[1] === '1' ? 56 : /^(?:3|34|5|56)$/.test(m[1]) ? 125 : 165
  const depth = outfield ? ({ S: 205, D: 305, XD: 340 }[m[3]] ?? 260) : usual + ({ S: -35, D: 30 }[m[3]] ?? 0)
  return { deg: m[2] ? Math.sign(deg) * 42 : deg, depth, outfield }
}

const CAUGHT = /\b(?:flied|lined|popped|fouled) (?:out|up|into)\b|\binfield fly\b/
const point = (deg: number, r: number): FieldPoint => ({ x: r * Math.sin(deg * Math.PI / 180), y: r * Math.cos(deg * Math.PI / 180) })

/** Null when nothing says where it went, or only that the catcher had it: the plate is the answer. */
export function ballPath(
  ball: { spray: number | null; distance: number | null; launch: number | null } | null | undefined,
  zone: SprayZone | null, narrative: string | null | undefined, record?: Pick<PlayRecord, 'type' | 'location'> | null,
): BallPath | null {
  const spray = ball?.spray ?? null, distance = ball?.distance ?? null
  const spot = zone ? FIELDER[zone] : undefined
  if (!zone || !spot) {
    return !zone && spray != null && distance != null ? { bounce: null, end: point(spray, distance), tracked: true, radar: true } : null
  }
  const outfield = OUTFIELD.has(zone)
  const place = placeOf(record?.location)
  const toward = place?.deg ?? spot[0]
  // A single through the hole is placed where it went through, which is not how far it went.
  const depth = place?.outfield === outfield ? place.depth : spot[1]
  const type = record?.type ?? null
  const followed = distance != null && distance >= FOLLOWED_FT
  const radar = spray != null && (followed || Math.abs(spray - spot[0]) <= (zone === 'P' ? APART_PITCHER : APART))
  const words = (narrative ?? '').split(';')[0].toLowerCase()
  // One that was dropped came down where it would have been caught.
  const dropped = (type === 'F' || type === 'P') && /\b(?:dropped fly|error by)\b/.test(words) && !/\bthrowing\b/.test(words) && /\breached\b/.test(words)
  const caught = (CAUGHT.test(words) && type !== 'G') || dropped, homer = /\bhomered\b/.test(words)
  // One that was fielded on the ground was fair, whatever its first bounce read.
  const deg = !radar ? toward : caught ? spray : Math.min(45, Math.max(-45, spray))
  const landed = radar ? distance : null

  if (caught || homer) {
    const seen = landed != null && (outfield ? followed : (type ? type !== 'L' : (ball?.launch ?? 0) > POPUP_DEG) || landed <= depth)
    return { bounce: null, end: point(deg, seen ? landed : homer ? HOMER_FT : depth), tracked: seen, radar }
  }
  const reach = !outfield || place?.outfield ? depth : /\b(?:doubled|tripled)\b/.test(words) ? EXTRA_FT : depth * CHARGE
  // Never short of where it was seen to land.
  const end = outfield && landed != null ? Math.max(reach, landed + 15) : reach
  return { bounce: landed != null && landed < end ? point(deg, landed) : null, end: point(deg, end), tracked: false, radar }
}

/** A ground ball's pace, feet a second. */
const ROLL = 75

/**
 * Where the ball is part of the way through its path: in the air for its hang time, then along the
 * ground. `air` is how far through its flight it is, 1 once it is down.
 */
export function ballAt(p: BallPath, hang: number | null, t: number): FieldPoint & { air: number } {
  const between = (a: FieldPoint, b: FieldPoint, u: number) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u })
  const HOME = { x: 0, y: 0 }
  if (!p.bounce) return { ...between(HOME, p.end, t), air: t }
  const roll = Math.hypot(p.end.x - p.bounce.x, p.end.y - p.bounce.y) / ROLL
  const flight = hang ?? Math.hypot(p.bounce.x, p.bounce.y) / ROLL
  const down = flight / (flight + roll)
  return t < down ? { ...between(HOME, p.bounce, t / down), air: t / down } : { ...between(p.bounce, p.end, (t - down) / (1 - down)), air: 1 }
}
