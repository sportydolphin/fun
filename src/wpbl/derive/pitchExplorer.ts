// What /wpbl/pitches knows about each tracked pitch, and the questions it can ask of them. Pure, so
// the tests can pin every rule the page draws with.
//
// TWO SOURCES, JOINED BY THE LINK. TrackMan says where the pitch went and what it did in the air;
// the play log says what the umpire and the batter made of it. `wpbl_pitch_links` places a tracked
// pitch at a letter of its play's `pitch_sequence` (98.9% of 2026's), and everything here that is
// a call, a count or a result is read from that letter and the letters before it. A pitch with no
// link keeps its location and its readings and has no call, no count and no result: it is drawn
// under "All", and every filter that asks for a call or a count leaves it out, because guessing
// either would put a whiff or a hit on the wrong pitch (the same rule as pitchResults.ts).
//
// WHO THREW IT AND WHO FACED IT come from the play when there is one: the scorer's names, corrected
// by RetroWPBL, outrank TrackMan's on the 123 linked pitches where the two disagree. An unlinked
// pitch falls back to TrackMan's feed ids through `api_ids`.

import { PITCH_CODES } from '../league'
import { classifyPa, type PaOutcome } from './matchups'
import { estimatePitchTypes } from '../pitchEstimate'
import { normType, TYPE_ORDER } from '../pitchPalette'
import { ZONE_HALF, ZONE_BOT, ZONE_TOP, toZoneHeight } from '../zoneGeometry'
import { inZone, readPitch } from './discipline'
import { WPBL_HARD_HIT_MPH } from '../tracking'
import type { WpblGame, WpblGamePlay, WpblPlayer } from '../types'
import type { PitchKind } from '../../league/types'

/** One tracked pitch as the explorer's fetch returns it (api/tracking.ts, `WpblExplorerPitchRow`). */
export interface ExplorerRow {
  activity_id: string
  game_id: string
  pitcher_feed_id: string | null
  batter_feed_id: string | null
  pitch_type: string | null
  release_speed: number | null
  side: number | null
  height: number | null
  spin: number | null
  hbreak: number | null
  vbreak: number | null
  extension: number | null
  exit_speed: number | null
  launch_angle: number | null
  play_sequence: number | null
  pitch_index: number | null
  occurred_at?: string | null
  /** TrackMan's half-inning, for a pitch with no play. */
  half?: 'top' | 'bottom' | null
  /** TrackMan's `strike_zone_decision` read `BallIntentional`: out of Zone% and Chase% (discipline.ts). */
  intentional?: boolean
}

export type ExplorerPlay = Pick<WpblGamePlay,
  'game_id' | 'sequence' | 'inning' | 'half' | 'batter_id' | 'pitcher_id' | 'event_type' | 'narrative' | 'pitch_sequence'>

export type ExplorerPlayer = Pick<WpblPlayer, 'id' | 'bats' | 'throws'> & Partial<Pick<WpblPlayer, 'api_id' | 'api_ids' | 'height_in'>>

export type Hand = 'L' | 'R'

export interface ExplorerPitch {
  id: string
  game_id: string
  /** Our players, not the feed's ids. Null for the few pitches nobody could name. */
  pitcherId: string | null
  batterId: string | null
  pitcherHand: Hand | null
  /** The side the batter stood in for this pitch: a switch hitter's is the one facing the pitcher's
   *  other hand. */
  batterSide: Hand | null
  /** normType's key: Fastball … Splitter, or Other. */
  type: string
  /** The type is pitchEstimate's, not the radar's. */
  estimated: boolean
  speed: number | null
  spin: number | null
  hbreak: number | null
  vbreak: number | null
  extension: number | null
  side: number | null
  /** The height on the drawn box (zoneGeometry's `toZoneHeight`): moved from the batter's own zone,
   *  so every zone test and every chart reads it against the one box. `plateHeight` is the radar's. */
  height: number | null
  plateHeight: number | null
  exitSpeed: number | null
  launchAngle: number | null
  /** The scorer's call, or null for a pitch the linker could not place. */
  call: PitchKind | null
  /** The count the pitch was thrown in. Null with no call. */
  balls: number | null
  strikes: number | null
  /** When TrackMan saw it, ISO; the order of `chronological`. */
  at: string | null
  /** Its place in the play's pitch sequence, from 1. */
  pitchIndex: number | null
  /** This pitch ended the plate appearance. */
  final: boolean
  /** On a final pitch, what the plate appearance came to (classifyPa), and its event. */
  pa: PaOutcome | null
  event: string | null
  /** For the dot's detail: the play the pitch belongs to, and its inning. */
  playSequence: number | null
  inning: number | null
  half: string | null
  /** The play's own words, for the detail's result line ("Smith singles to center"). */
  narrative: string | null
  /** An intentional ball, thrown wide by order: left out of the zone and chase counts. */
  intentional: boolean
}

const BASES: Record<string, number> = { single: 1, double: 2, triple: 3, home_run: 4 }
export const totalBases = (p: Pick<ExplorerPitch, 'pa' | 'event'>): number =>
  p.pa?.h ? BASES[p.event ?? ''] ?? 1 : 0

const handOf = (v: string | null | undefined): Hand | null => (v === 'L' || v === 'R' ? v : null)

/** The side a batter stands in against a pitcher's hand: a switch hitter takes the other one. */
export function batterSideOf(bats: string | null | undefined, pitcherHand: Hand | null): Hand | null {
  if (bats === 'S') return pitcherHand === 'L' ? 'R' : pitcherHand === 'R' ? 'L' : null
  return handOf(bats)
}

/** The count before the pitch at `index` (1-based) of a sequence: balls to 3, strikes to 2, a
 *  foul with two strikes adding none. Letters the table does not know are skipped. */
export function countBefore(seq: string, index: number): { balls: number; strikes: number } {
  let balls = 0, strikes = 0
  for (let j = 0; j < index - 1 && j < seq.length; j++) {
    const kind = PITCH_CODES[seq[j]]
    if (kind === 'ball') balls = Math.min(3, balls + 1)
    else if (kind === 'called' || kind === 'swinging') strikes = Math.min(2, strikes + 1)
    else if (kind === 'foul' && strikes < 2) strikes++
  }
  return { balls, strikes }
}

/**
 * Every row given its players, hands, call, count and result.
 *
 * `estimate`: give the untyped pitches a type from each pitcher's own typed ones (pitchEstimate.ts).
 * Only when the rows are each chosen pitcher's WHOLE record (the pitcher view), since the estimate
 * needs the pitcher's mix; a batter's rows hold a few pitches from each of many pitchers, too few
 * to estimate any one of them from, so there the untyped stay Other.
 */
export function explorerPitches(
  rows: readonly ExplorerRow[], plays: readonly ExplorerPlay[], players: readonly ExplorerPlayer[],
  { estimate }: { estimate: boolean },
): ExplorerPitch[] {
  const playAt = new Map<string, ExplorerPlay>()
  for (const p of plays) playAt.set(`${p.game_id}:${p.sequence}`, p)
  const byId = new Map<string, ExplorerPlayer>()
  const byFeed = new Map<string, ExplorerPlayer>()
  for (const p of players) {
    byId.set(p.id, p)
    for (const f of [p.api_id, ...(p.api_ids ?? [])]) if (f) byFeed.set(f, p)
  }

  // The estimate runs per pitcher, over every pitch of theirs on hand.
  const typed = new Map<string, { type: string; estimated: boolean }>()
  if (estimate) {
    const groups = new Map<string, ExplorerRow[]>()
    for (const r of rows) {
      const k = r.pitcher_feed_id ? byFeed.get(r.pitcher_feed_id)?.id ?? r.pitcher_feed_id : ''
      const g = groups.get(k) ?? []
      g.push(r); groups.set(k, g)
    }
    for (const [k, g] of groups) {
      if (!k) continue
      for (const r of estimatePitchTypes(g)) typed.set(r.activity_id, { type: normType(r.pitch_type), estimated: r.estimated })
    }
  }

  return rows.map(r => {
    const play = r.play_sequence != null ? playAt.get(`${r.game_id}:${r.play_sequence}`) : undefined
    const seq = play?.pitch_sequence ?? ''
    const at = r.pitch_index
    const call = play && at != null ? PITCH_CODES[seq[at - 1] ?? ''] ?? null : null
    const count = call && at != null ? countBefore(seq, at) : null
    const final = !!call && at === seq.length
    const pa = final && play ? classifyPa(play) : null

    const pitcher = (play?.pitcher_id ? byId.get(play.pitcher_id) : undefined)
      ?? (r.pitcher_feed_id ? byFeed.get(r.pitcher_feed_id) : undefined)
    const batter = (play?.batter_id ? byId.get(play.batter_id) : undefined)
      ?? (r.batter_feed_id ? byFeed.get(r.batter_feed_id) : undefined)
    const pitcherHand = handOf(pitcher?.throws)
    const t = typed.get(r.activity_id)

    return {
      id: r.activity_id,
      game_id: r.game_id,
      pitcherId: pitcher?.id ?? null,
      batterId: batter?.id ?? null,
      pitcherHand,
      batterSide: batterSideOf(batter?.bats, pitcherHand),
      type: t?.type ?? normType(r.pitch_type),
      estimated: t?.estimated ?? false,
      speed: r.release_speed,
      spin: r.spin,
      hbreak: r.hbreak,
      vbreak: r.vbreak,
      extension: r.extension,
      side: r.side,
      height: r.height == null ? null : toZoneHeight(r.height, batter?.height_in),
      plateHeight: r.height,
      exitSpeed: r.exit_speed,
      launchAngle: r.launch_angle,
      call,
      balls: count?.balls ?? null,
      strikes: count?.strikes ?? null,
      at: r.occurred_at ?? null,
      pitchIndex: r.pitch_index,
      final,
      pa,
      event: final ? play?.event_type ?? null : null,
      playSequence: play ? play.sequence : null,
      inning: play?.inning ?? null,
      half: play?.half ?? r.half ?? null,
      narrative: final ? play?.narrative ?? null : null,
      intentional: r.intentional ?? false,
    }
  })
}

// ─── Filters ───────────────────────────────────────────────────────────────────

/** Counts by who is ahead in them, the split every broadcast reads. "Even" includes 0-0. */
export const COUNT_FILTERS = [
  { value: 'all', label: 'All counts' },
  { value: 'first', label: 'First pitch' },
  { value: 'even', label: 'Even' },
  { value: 'pitcher', label: 'Pitcher ahead' },
  { value: 'batter', label: 'Batter ahead' },
  { value: 'two', label: 'Two strikes' },
  { value: 'full', label: 'Full count' },
] as const
export type CountFilter = typeof COUNT_FILTERS[number]['value']

export const RESULT_FILTERS = [
  { value: 'all', label: 'All pitches' },
  { value: 'swing', label: 'Swings' },
  { value: 'whiff', label: 'Whiffs' },
  { value: 'take', label: 'Takes' },
  { value: 'called', label: 'Called strikes' },
  { value: 'ball', label: 'Balls' },
  { value: 'foul', label: 'Fouls' },
  { value: 'inplay', label: 'In play' },
  { value: 'hit', label: 'Hits' },
  { value: 'so', label: 'Strikeouts' },
] as const
export type ResultFilter = typeof RESULT_FILTERS[number]['value']

export interface ExplorerFilters {
  /** Pitch types shown; null is every type. */
  types: ReadonlySet<string> | null
  /** The other player's hand: the batter's side for a pitcher, the pitcher's arm for a batter. */
  hand: 'all' | Hand
  count: CountFilter
  result: ResultFilter
  /** Release speed in mph, both ends inclusive; null is every speed. */
  speed: readonly [number, number] | null
}

export const NO_FILTERS: ExplorerFilters = { types: null, hand: 'all', count: 'all', result: 'all', speed: null }

export function countMatches(p: Pick<ExplorerPitch, 'balls' | 'strikes'>, f: CountFilter): boolean {
  if (f === 'all') return true
  const { balls: b, strikes: s } = p
  if (b == null || s == null) return false
  switch (f) {
    case 'first': return b === 0 && s === 0
    case 'even': return b === s
    case 'pitcher': return s > b
    case 'batter': return b > s
    case 'two': return s === 2
    case 'full': return b === 3 && s === 2
  }
}

export function resultMatches(p: Pick<ExplorerPitch, 'call' | 'final' | 'pa'>, f: ResultFilter): boolean {
  if (f === 'all') return true
  const c = p.call
  if (!c) return false
  switch (f) {
    case 'swing': return c === 'swinging' || c === 'foul' || c === 'inplay'
    case 'whiff': return c === 'swinging'
    case 'take': return c === 'ball' || c === 'called'
    case 'called': return c === 'called'
    case 'ball': return c === 'ball'
    case 'foul': return c === 'foul'
    case 'inplay': return c === 'inplay'
    case 'hit': return p.final && !!p.pa?.h
    case 'so': return p.final && !!p.pa?.so
  }
}

/** The other player's hand for a pitch, from the side of the view. */
export const opposingHand = (p: ExplorerPitch, role: 'pitcher' | 'batter'): Hand | null =>
  role === 'pitcher' ? p.batterSide : p.pitcherHand

export function applyFilters(pitches: readonly ExplorerPitch[], f: ExplorerFilters, role: 'pitcher' | 'batter'): ExplorerPitch[] {
  return pitches.filter(p =>
    (f.types == null || f.types.has(p.type))
    && (f.hand === 'all' || opposingHand(p, role) === f.hand)
    && countMatches(p, f.count)
    && resultMatches(p, f.result)
    && (f.speed == null || (p.speed != null && p.speed >= f.speed[0] && p.speed <= f.speed[1])))
}

// ─── Coloring by result ────────────────────────────────────────────────────────

/** What the pitch came to, as the dots are colored by it. A hit batter is drawn with the balls. */
export type ResultKey = 'ball' | 'called' | 'whiff' | 'foul' | 'out' | 'hit' | 'none'
export const RESULT_KEYS: readonly { key: ResultKey; label: string }[] = [
  { key: 'ball', label: 'Ball' },
  { key: 'called', label: 'Called strike' },
  { key: 'whiff', label: 'Whiff' },
  { key: 'foul', label: 'Foul' },
  { key: 'out', label: 'In play, out' },
  { key: 'hit', label: 'Hit' },
  { key: 'none', label: 'No call' },
]

export function resultKey(p: Pick<ExplorerPitch, 'call' | 'pa'>): ResultKey {
  switch (p.call) {
    case null: return 'none'
    case 'ball': case 'hbp': return 'ball'
    case 'called': return 'called'
    case 'swinging': return 'whiff'
    case 'foul': return 'foul'
    case 'inplay': return p.pa?.h ? 'hit' : 'out'
  }
}

// ─── The batter's zone and the zones around it ────────────────────────────────

// `inZone` is discipline.ts's, the one definition the Tracked board and the reliability script share.
export { inZone }

/**
 * Which of thirteen zones a location is in, the grid Statcast draws: 1-9 inside the box, read like a
 * page from the catcher's top left, and 11-14 the four corners of everything outside it (11 up and
 * to the left, 12 up and right, 13 down and left, 14 down and right), split at the box's middle.
 */
export function zoneOf(side: number, height: number): number {
  if (inZone(side, height)) {
    const w = (ZONE_HALF * 2) / 3, h = (ZONE_TOP - ZONE_BOT) / 3
    const col = Math.min(2, Math.floor((side + ZONE_HALF) / w))
    const row = Math.min(2, Math.floor((ZONE_TOP - height) / h))
    return row * 3 + col + 1
  }
  const up = height >= (ZONE_BOT + ZONE_TOP) / 2
  const left = side < 0
  return up ? (left ? 11 : 12) : (left ? 13 : 14)
}

// ─── What a set of pitches did ─────────────────────────────────────────────────

export interface ExplorerSummary {
  pitches: number
  /** With a call. Every rate below is over these, since an unlinked pitch has no call to count. */
  called: number
  located: number
  inZone: number
  /** Located, with a call: the denominators of Chase% and the zone swing rates. */
  outCalled: number
  swings: number
  whiffs: number
  chases: number
  calledStrikes: number
  pa: number
  ab: number
  h: number
  tb: number
  so: number
  bb: number
  speedSum: number
  speeds: number
  exitSum: number
  exits: number
  /** Balls in play at WPBL_HARD_HIT_MPH or harder, of `exits`. */
  hard: number
}

export function summarize(pitches: readonly ExplorerPitch[]): ExplorerSummary {
  const s: ExplorerSummary = {
    pitches: 0, called: 0, located: 0, inZone: 0, outCalled: 0, swings: 0, whiffs: 0, chases: 0, calledStrikes: 0,
    pa: 0, ab: 0, h: 0, tb: 0, so: 0, bb: 0, speedSum: 0, speeds: 0, exitSum: 0, exits: 0, hard: 0,
  }
  for (const p of pitches) {
    s.pitches++
    if (p.speed != null) { s.speedSum += p.speed; s.speeds++ }
    // Swing, whiff, zone and chase are discipline.ts's, so this page and the Tracked board agree.
    const r = readPitch(p)
    if (r.zone != null) { s.located++; if (r.zone) s.inZone++ }
    if (r.swing == null) continue
    s.called++
    if (r.swing) s.swings++
    if (r.whiff) s.whiffs++
    if (r.calledStrike) s.calledStrikes++
    if (r.zone === false) { s.outCalled++; if (r.swing) s.chases++ }
    if (p.call === 'inplay' && p.exitSpeed != null) {
      s.exitSum += p.exitSpeed; s.exits++
      if (p.exitSpeed >= WPBL_HARD_HIT_MPH) s.hard++
    }
    if (p.final && p.pa) {
      s.pa++; s.ab += p.pa.ab; s.h += p.pa.h; s.so += p.pa.so; s.bb += p.pa.bb
      s.tb += totalBases(p)
    }
  }
  return s
}

/** A share as a whole percent, or null with nothing under it. */
export const pct = (n: number, d: number): number | null => (d > 0 ? Math.round((100 * n) / d) : null)

/** Rows of a summary table: one per group, in the order given. */
export function summarizeBy<K extends string>(
  pitches: readonly ExplorerPitch[], keyOf: (p: ExplorerPitch) => K, order: readonly K[],
): { key: K; summary: ExplorerSummary }[] {
  const groups = new Map<K, ExplorerPitch[]>()
  for (const p of pitches) {
    const k = keyOf(p)
    const g = groups.get(k) ?? []
    g.push(p); groups.set(k, g)
  }
  const rank = (k: K) => { const i = order.indexOf(k); return i < 0 ? order.length : i }
  return [...groups.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || b[1].length - a[1].length)
    .map(([key, ps]) => ({ key, summary: summarize(ps) }))
}

/** The pitch types present, in the palette's order, with how many of each. */
export function typeCounts(pitches: readonly ExplorerPitch[]): { type: string; n: number }[] {
  const m = new Map<string, number>()
  for (const p of pitches) m.set(p.type, (m.get(p.type) ?? 0) + 1)
  return TYPE_ORDER.filter(t => m.has(t)).map(t => ({ type: t, n: m.get(t)! }))
}

/** The 13 zones' figures for the grid view: each zone's pitches and what they did. */
export function zoneSummaries(pitches: readonly ExplorerPitch[]): Map<number, ExplorerSummary> {
  const groups = new Map<number, ExplorerPitch[]>()
  for (const p of pitches) {
    if (p.side == null || p.height == null) continue
    const z = zoneOf(p.side, p.height)
    const g = groups.get(z) ?? []
    g.push(p); groups.set(z, g)
  }
  return new Map([...groups].map(([z, ps]) => [z, summarize(ps)]))
}

// ─── Order, teams and counts ──────────────────────────────────────────────────

/** Pitches in the order they were thrown: TrackMan's clock, then the game, play and pitch for the
 *  few with no time. Stepping through a view goes in this order. */
export function chronological(pitches: readonly ExplorerPitch[]): ExplorerPitch[] {
  return [...pitches].sort((a, b) =>
    (a.at && b.at ? a.at.localeCompare(b.at) : 0)
    || a.game_id.localeCompare(b.game_id)
    || (a.playSequence ?? 0) - (b.playSequence ?? 0)
    || (a.pitchIndex ?? 0) - (b.pitchIndex ?? 0)
    || a.id.localeCompare(b.id))
}

/** The team on the mound for a pitch: the home team pitches the top of an inning. A pitch whose
 *  half or game is unknown has none, and stays out of a team's view rather than guessing. */
export function pitchingTeamOf(p: Pick<ExplorerPitch, 'game_id' | 'half'>, gameById: ReadonlyMap<string, Pick<WpblGame, 'home_team_id' | 'away_team_id'>>): string | null {
  const g = gameById.get(p.game_id)
  if (!g || (p.half !== 'top' && p.half !== 'bottom')) return null
  return p.half === 'top' ? g.home_team_id : g.away_team_id
}

/** The batting team, the other side of `pitchingTeamOf`. */
export function battingTeamOf(p: Pick<ExplorerPitch, 'game_id' | 'half'>, gameById: ReadonlyMap<string, Pick<WpblGame, 'home_team_id' | 'away_team_id'>>): string | null {
  const g = gameById.get(p.game_id)
  if (!g || (p.half !== 'top' && p.half !== 'bottom')) return null
  return p.half === 'top' ? g.away_team_id : g.home_team_id
}

/** Every count a pitch can be thrown in, in the order a broadcast reads them. */
export const ALL_COUNTS: readonly string[] = ['0-0', '1-0', '0-1', '2-0', '1-1', '0-2', '3-0', '2-1', '1-2', '3-1', '2-2', '3-2']

/** The pitch mix in each count: how many pitches, and how many of each type. Counts nobody threw
 *  in are left out. Pitches with no call have no count and are not in it. */
export function mixByCount(pitches: readonly ExplorerPitch[]): { count: string; n: number; byType: Map<string, number> }[] {
  const m = new Map<string, Map<string, number>>()
  for (const p of pitches) {
    if (p.balls == null || p.strikes == null) continue
    const k = `${p.balls}-${p.strikes}`
    const t = m.get(k) ?? new Map<string, number>()
    t.set(p.type, (t.get(p.type) ?? 0) + 1); m.set(k, t)
  }
  return ALL_COUNTS.filter(c => m.has(c)).map(c => {
    const byType = m.get(c)!
    return { count: c, n: [...byType.values()].reduce((a, b) => a + b, 0), byType }
  })
}
