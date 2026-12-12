import { PLATE_HALF, DEFAULT_HEIGHT_IN, ZONE_BOTTOM_SHARE, ZONE_TOP_SHARE, BALL_RADIUS } from '../zoneGeometry'

// ─── Umpire calls graded against each batter's zone ──────────────────────────────
//
// Version two of the umpire board. Version one (umpires.ts) has no locations and can only say how
// big a zone played. TrackMan locates every 2026 pitch, so this grades each ball and called strike
// against the zone the rulebook gives THAT batter.
//
// THE ZONE IS ABS'S PROPORTIONS. The rule (OBR and WBSC 6.78) runs from the hollow under the
// kneecap to the midpoint between the shoulders and the belt, in the batter's stance. Nothing here
// sees a stance, so the edges are a share of standing height: 27% and 53.5%, the figures reported
// for MLB's challenge system. The umpires adjusted for height in 2026 (a pitch 3.3 feet up was a
// strike on 32% of takes to batters 5'4" or shorter and 70% to those 5'5" to 5'6"), so one zone for
// everybody would charge the short hitters' umpires with calls they got right.
//
// HEIGHTS ARE OURS (wpbl_players.height_in, scripts/wpbl-heights.json), found for 55 players from
// rosters, the Bullpen wiki and RetroWPBL's biofile. The dozen batters still without one get 5'6",
// about the league's middle.
//
// ANY PART OF THE BALL IS A STRIKE, so each edge moves out by the ball's radius. And a call within
// two inches of the edge is never counted against the umpire either way: the radar's error, the
// plate's depth (TrackMan measures at its front edge, ABS at its middle) and the stance all live
// there. Umpire Scorecards uses the same allowance for MLB.
//
// THE CALL IS THE SCORER'S LETTER at that place in the play (wpbl_pitch_links), as everywhere else.

// The zone's proportions, the default height and the ball live in zoneGeometry.ts, which every
// chart draws from, so the board and the charts cannot drift apart.
export { BALL_RADIUS, DEFAULT_HEIGHT_IN, ZONE_BOTTOM_SHARE, ZONE_TOP_SHARE } from '../zoneGeometry'
/** The allowance either side of the edge, in feet. */
export const CALL_ALLOWANCE = 2 / 12

export interface CalledPitch {
  game_id: string
  code: 'K' | 'B'
  batter_id: string | null
  side: number
  height: number
}

/** One batter's zone in feet: the plate's half width, the bottom and the top, before the ball. */
export function batterZone(heightIn: number | null | undefined): { half: number; bottom: number; top: number } {
  const ft = (heightIn ?? DEFAULT_HEIGHT_IN) / 12
  return { half: PLATE_HALF, bottom: ZONE_BOTTOM_SHARE * ft, top: ZONE_TOP_SHARE * ft }
}

export type Miss = 'wide' | 'high' | 'low'

/**
 * How far a pitch is outside the zone, in feet (negative inside: how far in from the nearest edge),
 * with the ball's radius counted and the edge it is past. Square corners: past two edges, the larger.
 */
export function zoneDistance(side: number, height: number, heightIn: number | null | undefined): { d: number; edge: Miss } {
  const z = batterZone(heightIn)
  const wide = Math.abs(side) - (z.half + BALL_RADIUS)
  const low = (z.bottom - BALL_RADIUS) - height
  const high = height - (z.top + BALL_RADIUS)
  if (wide >= low && wide >= high) return { d: wide, edge: 'wide' }
  return high >= low ? { d: high, edge: 'high' } : { d: low, edge: 'low' }
}

/** The grade of one call: right, a strike outside the zone (and which edge), or a ball inside it. */
export type CallGrade = { ok: true } | { ok: false; kind: 'strike'; edge: Miss } | { ok: false; kind: 'ball' }

export function gradeCall(p: Pick<CalledPitch, 'code' | 'side' | 'height'>, heightIn: number | null | undefined): CallGrade {
  const { d, edge } = zoneDistance(p.side, p.height, heightIn)
  if (p.code === 'K' && d > CALL_ALLOWANCE) return { ok: false, kind: 'strike', edge }
  if (p.code === 'B' && d < -CALL_ALLOWANCE) return { ok: false, kind: 'ball' }
  return { ok: true }
}

/** Calls over any set of pitches: an umpire's season, one game, the league. */
export interface CallTotals {
  calls: number
  correct: number
  /** Called strikes outside the zone, by the edge they were past. */
  strikesOutside: number
  wide: number
  high: number
  low: number
  /** Balls called on pitches inside the zone. */
  ballsInside: number
  /** Calls to a batter whose height was found, rather than the 5'6" stand-in. */
  measured: number
}

const emptyTotals = (): CallTotals => ({ calls: 0, correct: 0, strikesOutside: 0, wide: 0, high: 0, low: 0, ballsInside: 0, measured: 0 })

export function callTotals(pitches: readonly CalledPitch[], heightOf: (batterId: string | null) => number | null): CallTotals {
  const t = emptyTotals()
  for (const p of pitches) {
    const h = heightOf(p.batter_id)
    const g = gradeCall(p, h)
    t.calls++
    if (h != null) t.measured++
    if (g.ok === true) t.correct++
    else if (g.kind === 'ball') t.ballsInside++
    else { t.strikesOutside++; t[g.edge]++ }
  }
  return t
}

export interface UmpireCallLine extends CallTotals {
  umpire: string
  /** Games behind the plate with located calls. */
  games: number
}

/**
 * One line per plate umpire, most correct first. `plateUmpires` is the slice's crews
 * (`plateUmpiresIn`), so a game outside the slice, or with no plate umpire on record, counts nowhere.
 */
export function umpireCallLines(
  pitches: readonly CalledPitch[],
  plateUmpires: ReadonlyMap<string, string>,
  heightOf: (batterId: string | null) => number | null,
): UmpireCallLine[] {
  const byUmp = new Map<string, CalledPitch[]>()
  for (const p of pitches) {
    const u = plateUmpires.get(p.game_id)
    if (!u) continue
    const list = byUmp.get(u) ?? []
    list.push(p)
    byUmp.set(u, list)
  }
  return [...byUmp]
    .map(([umpire, list]) => ({ umpire, games: new Set(list.map(p => p.game_id)).size, ...callTotals(list, heightOf) }))
    .sort((a, b) => b.correct / b.calls - a.correct / a.calls || a.umpire.localeCompare(b.umpire))
}

/** One game's calls, or null when it has no located call. */
export function gameCalls(pitches: readonly CalledPitch[], gameId: string, heightOf: (batterId: string | null) => number | null): CallTotals | null {
  const mine = pitches.filter(p => p.game_id === gameId)
  return mine.length ? callTotals(mine, heightOf) : null
}

/** A batter's height by feed id, from every id each player has held (a traded player has two). */
export function heightsByFeedId(players: readonly { api_id?: string | null; api_ids?: readonly string[] | null; height_in?: number | null }[]): (batterId: string | null) => number | null {
  const m = new Map<string, number>()
  for (const p of players) {
    if (p.height_in == null) continue
    for (const id of [p.api_id, ...(p.api_ids ?? [])]) if (id) m.set(id, p.height_in)
  }
  return id => (id ? m.get(id) ?? null : null)
}

/** The share of calls right, as a percentage with one decimal, or the no-value dash. */
export const fmtCorrect = (t: Pick<CallTotals, 'calls' | 'correct'>) => (t.calls ? (100 * t.correct / t.calls).toFixed(1) : '—')
