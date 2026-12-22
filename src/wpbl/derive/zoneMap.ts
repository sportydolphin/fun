// A hitter's zone map: one figure across the whole plate, smoothed, for the player page's Strike zone
// chart (player/ZoneMap.tsx). Computed by the tracked-seasons job and stored on the hitter's row
// (`wpbl_tracked_seasons.zones`), so the page reads a few hundred numbers instead of every pitch.
//
// THE LEAGUE FIRST, THEN ONLY WHAT THE HITTER'S PITCHES SUPPORT. A regular sees about 15 pitches in
// each of the 13 zones and has 2 or 3 balls in play there, so a raw grid is mostly chance: a 0% and a
// 75% a foot apart. Each spot here starts at the league's figure for batters on the same side and
// moves only as far as the hitter's own pitches near it justify: a kernel-weighted mean of their
// differences from the league, shrunk by `k` pseudo-events. Where they saw few pitches the map stays
// near the league, and the chart fades it (`near`). This is the method Tango and Stats Perform
// found beats fixed cells on small samples.
//
// THE SETTINGS ARE MEASURED, NOT CHOSEN. Each stat's bandwidth and shrink are the ones that best
// predicted the other half of each hitter's 2026 events from the first half (split-half over 20
// seeds, hitters at the 25th-largest sample or more). Only stats where location added something
// beyond the hitter's overall level are here: exit velocity (+2.2% of the league map's error),
// Hard-hit% (+2.0%) and Swing% (+1.9%). Whiff% (+0.3%), AVG and xBA (nothing) were left out; a map
// of those is the hitter's level painted flat. Measured on one season: refit on 2027's (Dec 19, 2026).
import { inZone, readPitch } from './discipline'
import type { PitchKind } from '../../league/types'
import { WPBL_HARD_HIT_MPH } from '../tracking'
import { ZONE_BOT, ZONE_HALF, ZONE_TOP } from '../zoneGeometry'

export type ZoneStatKey = 'hardHit' | 'exit' | 'swing'

export interface ZoneStatDef {
  key: ZoneStatKey
  label: string
  /** What an event is, for the counts ("balls in play"). */
  unit: string
  kind: 'pct' | 'mph'
  /** 1: higher is better for the hitter. 0: a tendency, neither (Swing%), drawn in its own colors. */
  dir: 1 | 0
  /** Kernel bandwidth in feet, the pull toward the league in pseudo-events (`k`), and toward the
   *  hitter's own level for the "own average" view (`kG`). */
  h: number
  k: number
  kG: number
  /** The fewest events on the hitter's main side for a map: the 25th-largest 2026 sample, the floor
   *  the settings were validated at. Below it the split-half says nothing about the map. */
  floor: number
}

export const ZONE_STATS: readonly ZoneStatDef[] = [
  { key: 'hardHit', label: 'Hard-hit%', unit: 'balls in play', kind: 'pct', dir: 1, h: 0.45, k: 3, kG: 10, floor: 26 },
  { key: 'exit', label: 'Exit velocity', unit: 'balls in play', kind: 'mph', dir: 1, h: 0.45, k: 3, kG: 30, floor: 26 },
  { key: 'swing', label: 'Swing%', unit: 'pitches', kind: 'pct', dir: 0, h: 0.6, k: 10, kG: 100, floor: 150 },
]

/** The league's own map: a plain kernel mean, narrow enough to keep the zone's edges. */
const H_LEAGUE = 0.3

/** The plot, in feet: plate side (catcher's view, + toward first base) and height on the drawn box
 *  (`toZoneHeight`). A 0.2 ft grid: every bandwidth is at least two cells, so nothing finer shows. */
export const ZONE_FRAME = { x0: -1.6, x1: 1.6, y0: 0.6, y1: 4.0, nx: 16, ny: 17 } as const
export const gridPoint = (i: number, j: number): [number, number] => {
  const f = ZONE_FRAME
  return [f.x0 + (i + 0.5) * (f.x1 - f.x0) / f.nx, f.y1 - (j + 0.5) * (f.y1 - f.y0) / f.ny]
}

/** The 13 zones' figure spots, in `zoneOf`'s numbering: the nine cell centers, then the four outer
 *  zones just off the box's corners, where their pitches mostly are. */
export const ZONE_SPOTS: readonly { zone: number; x: number; y: number }[] = (() => {
  const w = 2 * ZONE_HALF / 3, hh = (ZONE_TOP - ZONE_BOT) / 3, o = 0.22
  const cells = Array.from({ length: 9 }, (_, n) => ({
    zone: n + 1, x: -ZONE_HALF + (n % 3 + 0.5) * w, y: ZONE_TOP - (Math.floor(n / 3) + 0.5) * hh,
  }))
  return [...cells,
    { zone: 11, x: -ZONE_HALF - o, y: ZONE_TOP + o }, { zone: 12, x: ZONE_HALF + o, y: ZONE_TOP + o },
    { zone: 13, x: -ZONE_HALF - o, y: ZONE_BOT - o }, { zone: 14, x: ZONE_HALF + o, y: ZONE_BOT - o }]
})()

/** One stat of one hitter's map, as stored. Grids run row by row from the top left, `nx` across. */
export interface ZoneMapStat {
  /** The hitter's events on their main side, and their figure over them; the league's on that side. */
  n: number
  mean: number
  lgMean: number
  /** The hitter's overall difference from the league, shrunk by `kG`: the "own average" view's zero. */
  g: number
  /** The hitter's estimate at each grid point, the league's there, and the kernel weight of the
   *  hitter's events near it (an effective count, for the fade). */
  est: number[]
  lg: number[]
  near: number[]
  /** At each of `ZONE_SPOTS`: the estimate, the weight near it, the hitter's count in that zone, and
   *  the sum of the stat over them (hard-hit balls, swings, or mph), so the chart can print 3/4 and
   *  the 75% that goes with it. The estimate cannot stand beside a count: 3 of 4 may be 52% there.
   *  Rows stored before Dec 22, 2026 have no `sum`. */
  spots: { est: number; near: number; n: number; sum?: number }[]
  /** The color scale's full strength, against the league and against the hitter's own level: the
   *  90th percentile of the league's regulars' maps, so about one spot in ten reaches the darkest. */
  cap: { league: number; own: number }
}

export interface TrackedZones {
  side: 'L' | 'R'
  stats: Partial<Record<ZoneStatKey, ZoneMapStat>>
}

/** What the map needs of a pitch: `ExplorerPitch` has all of it. */
export interface ZonePitchInput {
  id: string
  batterId: string | null
  batterSide: 'L' | 'R' | null
  side: number | null
  height: number | null
  intentional?: boolean
  call: PitchKind | null
  exitSpeed: number | null
}

interface Ev { b: string; s: 'L' | 'R'; x: number; y: number; v: number }

/** The events each stat counts: located, intentional balls out, with the hitter's side known. */
function eventsOf(def: ZoneStatDef, pitches: readonly ZonePitchInput[]): Ev[] {
  const out: Ev[] = []
  for (const p of pitches) {
    if (!p.batterId || !p.batterSide || p.side == null || p.height == null || p.intentional) continue
    let v: number | null = null
    if (def.key === 'swing') {
      const r = readPitch(p)
      v = r.swing == null ? null : r.swing ? 1 : 0
    } else if (p.call === 'inplay' && p.exitSpeed != null) {
      v = def.key === 'exit' ? p.exitSpeed : p.exitSpeed >= WPBL_HARD_HIT_MPH ? 1 : 0
    }
    if (v != null) out.push({ b: p.batterId, s: p.batterSide, x: p.side, y: p.height, v })
  }
  return out
}

const kern = (dx: number, dy: number, h: number) => Math.exp(-(dx * dx + dy * dy) / (2 * h * h))

function leagueAt(pool: readonly Ev[], x: number, y: number): number {
  let sw = 0, s = 0
  for (const p of pool) { const w = kern(p.x - x, p.y - y, H_LEAGUE); sw += w; s += w * p.v }
  return sw > 0 ? s / sw : 0
}

/** The hitter's local difference from the league at a point: Σw·r / (Σw + k), and Σw. */
function localAt(mine: readonly { x: number; y: number; r: number }[], x: number, y: number, h: number, k: number) {
  let sw = 0, s = 0
  for (const p of mine) { const w = kern(p.x - x, p.y - y, h); sw += w; s += w * p.r }
  return { d: s / (sw + k), w: sw }
}

const q90 = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length * 0.9)] ?? 0 }

/**
 * Every hitter's maps from one slice's pitches (a season's regular season, say). A hitter is drawn on
 * the side they stood in most; a switch hitter's other side is left out, since lefties and righties
 * are pitched differently. A stat appears only at its `floor`; a hitter with none gets no entry.
 */
export function hitterZoneMaps(pitches: readonly ZonePitchInput[]): Map<string, TrackedZones> {
  // The main side by every located pitch with a call, the widest count, so one hitter's side does
  // not change from stat to stat.
  const sides = new Map<string, { L: number; R: number }>()
  for (const e of eventsOf(ZONE_STATS.find(d => d.key === 'swing')!, pitches)) {
    const c = sides.get(e.b) ?? { L: 0, R: 0 }
    c[e.s]++
    sides.set(e.b, c)
  }
  const mainSide = (b: string): 'L' | 'R' => { const c = sides.get(b); return c && c.L > c.R ? 'L' : 'R' }

  const out = new Map<string, TrackedZones>()
  const f = ZONE_FRAME
  const points: [number, number][] = []
  for (let j = 0; j < f.ny; j++) for (let i = 0; i < f.nx; i++) points.push(gridPoint(i, j))

  for (const def of ZONE_STATS) {
    const evs = eventsOf(def, pitches)
    const bySide = { L: evs.filter(e => e.s === 'L'), R: evs.filter(e => e.s === 'R') }
    const lgGrid = { L: points.map(([x, y]) => leagueAt(bySide.L, x, y)), R: points.map(([x, y]) => leagueAt(bySide.R, x, y)) }
    const lgMean = { L: mean(bySide.L), R: mean(bySide.R) }
    // Each event's difference from the league's map at its own spot, on its side.
    const mineBy = new Map<string, { x: number; y: number; r: number; v: number }[]>()
    for (const side of ['L', 'R'] as const) {
      for (const e of bySide[side]) {
        if (mainSide(e.b) !== side) continue
        const list = mineBy.get(e.b) ?? []
        list.push({ x: e.x, y: e.y, r: e.v - leagueAt(bySide[side], e.x, e.y), v: e.v })
        mineBy.set(e.b, list)
      }
    }
    // The color scale from the regulars' maps: the 25 largest samples, as the settings were measured.
    const regulars = [...mineBy.values()].sort((a, b) => b.length - a.length).slice(0, 25)
    // Each side of zero apart, then the larger: hitters spread farther above the league than below
    // (no one hard-hits under 0%), so one pooled figure left the reds saturated and the blues pale;
    // the larger of the two keeps equal color an equal gap either way.
    const spread = { league: { lo: [] as number[], hi: [] as number[] }, own: { lo: [] as number[], hi: [] as number[] } }
    for (const mine of regulars) {
      const g = mine.reduce((a, p) => a + p.r, 0) / (mine.length + def.kG)
      for (const [x, y] of points) {
        const { d, w } = localAt(mine, x, y, def.h, def.k)
        const o = d - g * w / (w + def.k)
        ;(d < 0 ? spread.league.lo : spread.league.hi).push(Math.abs(d))
        ;(o < 0 ? spread.own.lo : spread.own.hi).push(Math.abs(o))
      }
    }
    const cap = {
      league: Math.max(q90(spread.league.lo), q90(spread.league.hi)),
      own: Math.max(q90(spread.own.lo), q90(spread.own.hi)),
    }

    for (const [b, mine] of mineBy) {
      if (mine.length < def.floor) continue
      const side = mainSide(b)
      const lg = lgGrid[side]
      const est: number[] = [], near: number[] = []
      points.forEach(([x, y], n) => {
        const { d, w } = localAt(mine, x, y, def.h, def.k)
        est.push(clampTo(def, lg[n] + d)); near.push(w)
      })
      const spots = ZONE_SPOTS.map(s => {
        const { d, w } = localAt(mine, s.x, s.y, def.h, def.k)
        const inSpot = mine.filter(p => zoneNumber(p.x, p.y) === s.zone)
        return {
          est: round(def, clampTo(def, leagueAt(bySide[side], s.x, s.y) + d)), near: round1(w),
          n: inSpot.length, sum: round1(inSpot.reduce((a, p) => a + p.v, 0)),
        }
      })
      const entry = out.get(b) ?? { side, stats: {} }
      entry.stats[def.key] = {
        n: mine.length, mean: round(def, mean(mine)), lgMean: round(def, lgMean[side]),
        g: round(def, mine.reduce((a, p) => a + p.r, 0) / (mine.length + def.kG)),
        est: est.map(v => round(def, v)), lg: lg.map(v => round(def, v)), near: near.map(round1),
        spots, cap: { league: round(def, cap.league), own: round(def, cap.own) },
      }
      out.set(b, entry)
    }
  }
  return out
}

const mean = (l: readonly { v: number }[]) => (l.length ? l.reduce((a, p) => a + p.v, 0) / l.length : 0)
const clampTo = (def: ZoneStatDef, v: number) => (def.kind === 'pct' ? Math.min(1, Math.max(0, v)) : Math.max(0, v))
/** Stored to the precision the chart prints and a little past it: a share to 0.1 point, a speed to 0.1 mph. */
const round = (def: ZoneStatDef, v: number) => (def.kind === 'pct' ? Math.round(v * 1000) / 1000 : Math.round(v * 10) / 10)
const round1 = (v: number) => Math.round(v * 10) / 10

/** `zoneOf` in pitchExplorer.ts, repeated here so the map's module does not pull the explorer into
 *  the player page's chunk. A test pins the two together. */
export function zoneNumber(side: number, height: number): number {
  if (inZone(side, height)) {
    const w = (ZONE_HALF * 2) / 3, h = (ZONE_TOP - ZONE_BOT) / 3
    const col = Math.min(2, Math.floor((side + ZONE_HALF) / w))
    const row = Math.min(2, Math.floor((ZONE_TOP - height) / h))
    return row * 3 + col + 1
  }
  const up = height >= (ZONE_BOT + ZONE_TOP) / 2
  return up ? (side < 0 ? 11 : 12) : (side < 0 ? 13 : 14)
}
