import type { FieldPosition, RunnerMove } from '../../league/liveField'
import type { BallPath } from './ballPath'
import { positionOf, type PlayFielding } from './playFielding'
import { bagAt, playClock, type FieldPoint } from './replayPlayer'

/**
 * A play's fielding on the field: who goes where, and the ball's way from glove to glove.
 *
 * WHO AND IN WHAT ORDER IS RECORDED (derive/playFielding.ts). WHERE IS WORKED OUT: a fielder starts at
 * the usual spot, runs straight to the ball or the base, and a cutoff man stays at the usual spot,
 * because nothing says where anybody really stood. Every throw takes the same time on screen, since
 * nobody measured one. So all of it is drawn as an estimate.
 */

export const SPOTS: Record<FieldPosition, FieldPoint> = {
  P: { x: 0, y: 60.5 }, C: { x: 0, y: -7 }, '1B': { x: 84, y: 96 }, '2B': { x: 62, y: 158 }, SS: { x: -62, y: 158 },
  '3B': { x: -84, y: 96 }, LF: { x: -130, y: 225 }, CF: { x: 0, y: 270 }, RF: { x: 130, y: 225 },
}

/** How far past the base a throwing error is drawn, in feet. Where it stopped is not recorded. */
const PAST_FT = 28

export interface FieldLeg {
  from: FieldPoint
  to: FieldPoint
  by: FieldPosition
  /** Who took it: the same fielder when they ran it to the base, null when the throw got away or nobody
   *  says who did. */
  taker: FieldPosition | null
}

export interface FieldPlay {
  /** Who goes to the ball; null when nobody is recorded, or the two accounts name different fielders. */
  fielder: FieldPosition | null
  /** Where that fielder meets it. */
  ball: FieldPoint | null
  legs: FieldLeg[]
  /** Each runner put out: the base, and the leg that beat them there. */
  outs: Record<string, { at: 0 | 1 | 2 | 3 | 4 | null; leg: number | null }>
}

export function fieldPlay(f: PlayFielding, path: BallPath | null, moves: readonly RunnerMove[]): FieldPlay | null {
  const where = new Map<FieldPosition, FieldPoint>()
  const at = (p: FieldPosition) => where.get(p) ?? SPOTS[p]
  const fielder = f.by && f.conflict !== 'fielder' ? positionOf(f.by) : null
  const ball = fielder && path ? path.end : null
  if (fielder && ball) where.set(fielder, ball)
  const legs = f.steps.map((s): FieldLeg => {
    const by = positionOf(s.from), taker = s.to ? positionOf(s.to) : null
    const from = at(by)
    let to = s.base ? bagAt(s.base) : taker ? at(taker) : from
    if (s.wild) {
      const far = Math.hypot(to.x - from.x, to.y - from.y) || 1
      to = { x: to.x + (to.x - from.x) / far * PAST_FT, y: to.y + (to.y - from.y) / far * PAST_FT }
    }
    if (taker) where.set(taker, to)
    return { from, to, by, taker }
  })
  const outs: FieldPlay['outs'] = {}
  for (const o of f.outs) {
    const m = moves.find(x => x.out && x.from === o.from)
    if (m) outs[m.runner] = { at: o.at, leg: o.step }
  }
  return fielder || legs.length || Object.keys(outs).length ? { fielder, ball, legs, outs } : null
}

/** A throw between pitches, or a catcher's on a steal, for a play whose words name no fielders. Who took it
 *  is not recorded, so nobody goes to the base. */
export const throwTo = (by: 'P' | 'C', base: 1 | 2 | 3, play: FieldPlay | null): FieldPlay => ({
  ...(play ?? { fielder: null, ball: null, outs: {} }), legs: [{ from: SPOTS[by], to: bagAt(base), by, taker: null }],
})

type Moving = Parameters<typeof playClock>[0]
const clamp = (t: number) => Math.min(1, Math.max(0, t))
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2)
const between = (a: FieldPoint, b: FieldPoint, u: number): FieldPoint => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u })

/** Where a fielder is, `ms` after the pitch arrived. */
export function fielderAt(pos: FieldPosition, f: Moving, ms: number): FieldPoint {
  const p = f.play
  let here = SPOTS[pos], since = 0
  if (!p) return here
  const clock = playClock(f)
  const go = (to: FieldPoint, start: number, end: number): FieldPoint | null => {
    if (ms < end) return between(here, to, ease(clamp((ms - start) / (end - start))))
    here = to
    since = end
    return null
  }
  if (p.fielder === pos && p.ball) {
    const on = go(p.ball, 0, clock.fielded)
    if (on) return on
  }
  for (const [i, l] of p.legs.entries()) {
    const start = clock.fielded + i * clock.leg
    // A fielder with the ball holds still until it is gone; one taking a throw is already on the way.
    if (l.by === pos) since = start
    if (l.taker !== pos) continue
    const on = go(l.to, since, start + clock.leg)
    if (on) return on
  }
  return here
}

/** The throws so far: each leg begun, with the ball's place on the last. */
export function throwsAt(f: Moving, ms: number): { leg: FieldLeg; ball: FieldPoint }[] {
  const clock = playClock(f)
  return (f.play?.legs ?? []).flatMap((leg, i) => {
    const t = (ms - clock.fielded - i * clock.leg) / clock.leg
    return t <= 0 ? [] : [{ leg, ball: between(leg.from, leg.to, leg.taker === leg.by ? ease(clamp(t)) : clamp(t)) }]
  })
}

/** When a runner is put out, in ms after the pitch arrived: as the ball gets there, never before. */
export function outAt(runner: string, f: Moving): number {
  const clock = playClock(f), o = f.play?.outs[runner]
  if (o?.leg != null) return clock.fielded + (o.leg + 1) * clock.leg
  return o?.at != null ? clock.total - clock.tail : clock.fielded
}
