// Plate discipline from the radar and the scorer together: where a pitch crossed the plate against
// the batter's own zone, and what the batter did with it. The one definition of a swing, a whiff,
// a pitch in the zone and a chase, read by the Tracked board's discipline cards, by
// /wpbl/pitches (`summarize` in pitchExplorer.ts) and by `npm run tracking-reliability`, which sets
// the board's gates. Three copies of "what is a chase" would drift apart the first time one of
// them learned about intentional balls; one copy cannot.
//
// TWO SOURCES, AND EACH RATE NEEDS ONLY ITS OWN. The location is TrackMan's and the call is the
// scorer's letter, reached through `wpbl_pitch_links` (pitchExplorer.ts, `explorerPitches`). So:
//  - Zone% needs only the location: a pitch the linker could not place still counts there.
//  - Swing%, Whiff% and CSW% need only the call: a pitch with no location still counts there.
//  - Chase% and Z-Contact% need both, and a pitch missing either is left out of them.
// Guessing the missing half would put a swing on the wrong pitch; leaving the pitch out costs a
// few percent of the sample (98.9% of 2026's pitches are linked, and every one is located).
//
// THE INTENTIONAL BALL is thrown wide by order, not by choice or command, so it says nothing about
// the zone or about chasing. It stays a taken pitch in Swing% and CSW% (it is a pitch the batter
// saw) and is left out of Zone% and Chase%. 32 of 2026's pitches.
//
// WHICH HEIGHT. `height` is the pitch's height already moved onto the drawn box from the batter's
// own zone (zoneGeometry's `toZoneHeight`), so one box answers for every batter. Hand it the raw
// plate height and a 5'2" batter's zone is judged as a 5'6" one's.

import { ZONE_HALF, ZONE_BOT, ZONE_TOP } from '../zoneGeometry'
import type { PitchKind } from '../../league/types'

/** What one pitch needs to be read: its place on the drawn box, the scorer's call, and whether it
 *  was an intentional ball. `ExplorerPitch` satisfies it. */
export interface DisciplineInput {
  side: number | null
  /** On the drawn box (`toZoneHeight`), not the radar's raw plate height. */
  height: number | null
  call: PitchKind | null
  intentional?: boolean
}

/** Inside the batter's own zone, any part of the ball. Takes a height already on the drawn box. */
export const inZone = (side: number, height: number) =>
  Math.abs(side) <= ZONE_HALF && height >= ZONE_BOT && height <= ZONE_TOP

/** A swing is a whiff, a foul or a ball put in play. A foul tip (T) arrives as `swinging`. */
export const isSwing = (call: PitchKind | null | undefined): boolean =>
  call === 'swinging' || call === 'foul' || call === 'inplay'

/** What one pitch was, for the counts below: null where that half of the pitch is unknown. */
export interface PitchReading {
  /** In the zone, out of it, or null with no location (or an intentional ball). */
  zone: boolean | null
  /** Null with no call. */
  swing: boolean | null
  whiff: boolean
  calledStrike: boolean
}

export function readPitch(p: DisciplineInput): PitchReading {
  const located = p.side != null && p.height != null && !p.intentional
  return {
    zone: located ? inZone(p.side!, p.height!) : null,
    swing: p.call ? isSwing(p.call) : null,
    whiff: p.call === 'swinging',
    calledStrike: p.call === 'called',
  }
}

/** Raw counts, so groups add up and every rate is a share of two of them. */
export interface DisciplineCounts {
  pitches: number
  /** Located, intentional balls left out: the denominator of Zone%. */
  located: number
  inZone: number
  /** With a call: the denominator of Swing% and CSW%. */
  called: number
  swings: number
  whiffs: number
  calledStrikes: number
  /** Located and called, in the zone: the denominators of Z-Swing% and (swings) Z-Contact%. */
  zoneCalled: number
  zoneSwings: number
  zoneWhiffs: number
  /** Located and called, out of the zone: the denominator of Chase%. */
  outCalled: number
  chases: number
  chaseWhiffs: number
}

export const emptyDiscipline = (): DisciplineCounts => ({
  pitches: 0, located: 0, inZone: 0, called: 0, swings: 0, whiffs: 0, calledStrikes: 0,
  zoneCalled: 0, zoneSwings: 0, zoneWhiffs: 0, outCalled: 0, chases: 0, chaseWhiffs: 0,
})

/** Adds one pitch to `c` in place, and returns it. */
export function addPitch(c: DisciplineCounts, p: DisciplineInput): DisciplineCounts {
  const r = readPitch(p)
  c.pitches++
  if (r.zone != null) { c.located++; if (r.zone) c.inZone++ }
  if (r.swing == null) return c
  c.called++
  if (r.swing) c.swings++
  if (r.whiff) c.whiffs++
  if (r.calledStrike) c.calledStrikes++
  if (r.zone === true) {
    c.zoneCalled++
    if (r.swing) { c.zoneSwings++; if (r.whiff) c.zoneWhiffs++ }
  } else if (r.zone === false) {
    c.outCalled++
    if (r.swing) { c.chases++; if (r.whiff) c.chaseWhiffs++ }
  }
  return c
}

export const tallyDiscipline = (pitches: Iterable<DisciplineInput>): DisciplineCounts => {
  const c = emptyDiscipline()
  for (const p of pitches) addPitch(c, p)
  return c
}

/** Counts per key (a pitcher, a batter, a team). A pitch whose key is null is left out. */
export function tallyDisciplineBy<T extends DisciplineInput>(
  pitches: Iterable<T>, keyOf: (p: T) => string | null,
): Map<string, DisciplineCounts> {
  const out = new Map<string, DisciplineCounts>()
  for (const p of pitches) {
    const k = keyOf(p)
    if (!k) continue
    let c = out.get(k)
    if (!c) { c = emptyDiscipline(); out.set(k, c) }
    addPitch(c, p)
  }
  return out
}

// ─── The rates ────────────────────────────────────────────────────────────────
//
// Each rate names its own numerator and denominator, and the denominator is also what its gate
// counts: Chase% ranks a batter on out-of-zone pitches seen, not on pitches seen, because that is
// the sample the rate is an average of. `npm run tracking-reliability` measures each in those
// units, and `DISCIPLINE_GATES` below takes its numbers from there.

export type DisciplineRate = 'zone' | 'swing' | 'chase' | 'zoneSwing' | 'zoneContact' | 'whiff' | 'csw'

export interface RateDef {
  key: DisciplineRate
  /** The stat-table label. */
  label: string
  num: (c: DisciplineCounts) => number
  den: (c: DisciplineCounts) => number
  /** What the denominator counts, for the gate's line ("Minimum 60 pitches out of the zone"). */
  unit: string
  /** The definition for the card's InfoDot. */
  info: string
}

export const DISCIPLINE_RATES: Readonly<Record<DisciplineRate, RateDef>> = {
  zone: {
    key: 'zone', label: 'Zone%', num: c => c.inZone, den: c => c.located, unit: 'located pitches',
    info: "Zone%: pitches inside the batter's own strike zone, any part of the ball, over located pitches.",
  },
  swing: {
    key: 'swing', label: 'Swing%', num: c => c.swings, den: c => c.called, unit: 'pitches',
    info: 'Swing%: swings over pitches.',
  },
  chase: {
    key: 'chase', label: 'Chase%', num: c => c.chases, den: c => c.outCalled, unit: 'pitches out of the zone',
    info: "Chase%: swings at pitches outside the batter's own strike zone, over pitches outside it.",
  },
  zoneSwing: {
    key: 'zoneSwing', label: 'Z-Swing%', num: c => c.zoneSwings, den: c => c.zoneCalled, unit: 'pitches in the zone',
    info: "Z-Swing%: swings at pitches inside the batter's own strike zone, over pitches inside it.",
  },
  zoneContact: {
    key: 'zoneContact', label: 'Z-Contact%', num: c => c.zoneSwings - c.zoneWhiffs, den: c => c.zoneSwings, unit: 'swings in the zone',
    info: "Z-Contact%: swings that made contact, fair or foul, over swings at pitches inside the batter's own strike zone.",
  },
  whiff: {
    key: 'whiff', label: 'Whiff%', num: c => c.whiffs, den: c => c.swings, unit: 'swings',
    info: 'Whiff%: swings and misses over swings.',
  },
  csw: {
    key: 'csw', label: 'CSW%', num: c => c.calledStrikes + c.whiffs, den: c => c.called, unit: 'pitches',
    info: 'CSW%: called strikes and whiffs over pitches.',
  },
}

/** A rate as a share from 0 to 1, or null with nothing under it. */
export function rateOf(c: DisciplineCounts, rate: DisciplineRate): number | null {
  const d = DISCIPLINE_RATES[rate].den(c)
  return d > 0 ? DISCIPLINE_RATES[rate].num(c) / d : null
}

// ─── Gates ────────────────────────────────────────────────────────────────────
//
// The fewest events, in each rate's own denominator, a player needs to rank on it. Scaled with the
// games tracked like the board's other gates (`trackedMinBalls` in tracking.ts), so April's board is
// not empty and September's is not every reliever.
//
// THE BAR IS 0.5, NOT THE BOARD'S USUAL 0.7, by the owner's decision (Dec 12, 2026). 2026 was 15
// games a team and is over: the busiest batter saw 265 pitches, so at 0.7 no batter qualified for
// either hitting card and one pitcher for Chase%. A season's sample is what the league played, and
// a board that waits for a longer one shows nothing. At 0.5 a rate is half skill and half the
// bounces, which the gate line under each card states in its count. Measured by
// `npm run tracking-reliability` (analysis of variance, "n 0.5"), 2026 regular season, 30 games,
// after RetroWPBL's heights gave 55 more batters their own zone (#528):
//
//   Hitting Chase%       0.50 at 87 pitches out of the zone  → 2.9 a game   (28 batters)
//   Hitting Z-Contact%   0.50 at 29 swings in the zone       → 1.0 a game   (32 batters)
//   Pitching Zone%       0.50 at 102 located pitches         → 3.4 a game   (28 pitchers)
//   Pitching Chase%      0.50 at 132 pitches out of the zone → 4.4 a game   (20 pitchers)
//
// Re-measure after each season with the script, and move these with it, not by eye: a longer season
// can afford the 0.7 bar ("0.7/g"). The playoff slice scales down with its 10 games, on purpose:
// small playoff samples are normal for a playoff board (Dec 12, 2026).

export interface DisciplineGate { perGame: number; floor: number }

export const DISCIPLINE_GATES: Readonly<Record<'hitting' | 'pitching', Partial<Record<DisciplineRate, DisciplineGate>>>> = {
  hitting: {
    chase: { perGame: 2.9, floor: 20 },
    zoneContact: { perGame: 1, floor: 10 },
    // Measured Dec 13, 2026 for the percentile panel: 0.50 at 27 swings.
    whiff: { perGame: 0.9, floor: 10 },
  },
  pitching: {
    zone: { perGame: 3.4, floor: 30 },
    chase: { perGame: 4.4, floor: 30 },
    // Measured Dec 13, 2026 for the percentile panel: 0.50 at 75 swings.
    whiff: { perGame: 2.5, floor: 25 },
  },
}

/** The fewest events in the rate's own denominator for a player to rank on it. */
export function disciplineMin(side: 'hitting' | 'pitching', rate: DisciplineRate, trackedGames: number): number {
  const g = DISCIPLINE_GATES[side][rate]
  if (!g) throw new Error(`No ${side} gate for ${rate}: measure one with npm run tracking-reliability first.`)
  return Math.max(g.floor, Math.round(g.perGame * trackedGames))
}

export interface DisciplineLeader<P> { player: P; counts: DisciplineCounts; value: number; n: number }

/**
 * One rate's board: every player at or past the gate, best first. `higherFirst` because a high
 * Chase% is the batter's weakness and the pitcher's strength, so the side decides the order.
 */
export function rankDiscipline<P>(
  counts: ReadonlyMap<string, DisciplineCounts>, playerOf: (id: string) => P | null | undefined,
  rate: DisciplineRate, min: number, higherFirst: boolean,
): DisciplineLeader<P>[] {
  const out: DisciplineLeader<P>[] = []
  for (const [id, c] of counts) {
    const n = DISCIPLINE_RATES[rate].den(c)
    if (n < min) continue
    const player = playerOf(id)
    const value = rateOf(c, rate)
    if (!player || value == null) continue
    out.push({ player, counts: c, value, n })
  }
  return out.sort((a, b) => (higherFirst ? b.value - a.value : a.value - b.value) || b.n - a.n)
}
