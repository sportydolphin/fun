import type { Base, Bases, Half, RunnerMove } from '../../league/liveField'
import { outsToIp } from '../innings'
import type { GameReplay, ReplayBatting, ReplayFrame, ReplayNote, ReplayPitching } from './gameReplay'

/**
 * Moving through a replay (derive/gameReplay.ts): where each control goes, how long each frame stays
 * up, and the address of a moment. Pure, so the screen only draws.
 */

type Frames = readonly ReplayFrame[]

// ── Where a control goes ────────────────────────────────────────────────────────

/** A throw over that moved nobody. The league logs some of them as plays and not others. */
export const isHeld = (f: Pick<ReplayFrame, 'thrown' | 'moves'>): boolean => f.thrown != null && f.moves.length === 0

/** The next finished play after a frame, or the one before it; the ends of the game past the last. */
export function stepPlay(frames: Frames, from: number, dir: 1 | -1): number {
  for (let i = from + dir; i >= 0 && i < frames.length; i += dir) if (frames[i].source?.done && !isHeld(frames[i])) return i
  return dir === 1 ? Math.max(0, frames.length - 1) : 0
}

const halfOrder = (inning: number, half: Half) => inning * 2 + (half === 'bottom' ? 1 : 0)

/** The first frame of a half, or the last of the game when the half was never played (a home team
 *  ahead after the top of the 7th). */
export function halfStart(frames: Frames, inning: number, half: Half): number {
  const i = frames.findIndex(f => halfOrder(f.inning, f.half) >= halfOrder(inning, half))
  return i < 0 ? Math.max(0, frames.length - 1) : i
}

/** A note replaced on the frame it arrived on is never up, so nothing stops for it. */
const isEverUp = (n: ReplayNote) => n.until == null || n.until > n.from

/** The frames a top note lands on, in order, each once. */
export function topNoteStops(r: Pick<GameReplay, 'notes'>): number[] {
  return [...new Set(r.notes.filter(n => n.note.feed && isEverUp(n)).map(n => n.from))].sort((a, b) => a - b)
}

/** Every inning a jump menu may offer: the seven any game has, and an extra one only once the replay
 *  has reached it, since the menu would otherwise say the game goes on. */
export function inningsOffered(reached: number): number[] {
  return Array.from({ length: Math.max(7, reached) }, (_, i) => i + 1)
}

// ── The address of a moment ─────────────────────────────────────────────────────

/** "b7" is the start of the bottom of the 7th and "b7.12" its 12th frame. Counted inside the half, so
 *  a correction elsewhere in the game does not move a link. */
export function momentOf(frames: Frames, i: number): string {
  const f = frames[i]
  if (!f) return ''
  const at = i - halfStart(frames, f.inning, f.half) + 1
  return `${f.half === 'top' ? 't' : 'b'}${f.inning}${at > 1 ? `.${at}` : ''}`
}

export function frameAtMoment(frames: Frames, moment: string | null): number {
  const m = /^([tb])(\d{1,2})(?:\.(\d{1,3}))?$/.exec(moment ?? '')
  if (!m) return 0
  const inning = Number(m[2]), half: Half = m[1] === 't' ? 'top' : 'bottom'
  let i = halfStart(frames, inning, half)
  // Past the end of the half is its last frame, not the next half's.
  for (let n = Number(m[3] ?? 1); n > 1; n--) {
    const next = frames[i + 1]
    if (!next || next.inning !== inning || next.half !== half) break
    i++
  }
  return i
}

// ── Pace, in milliseconds at normal speed ───────────────────────────────────────

/** The pitch on its way to the plate. */
export const PITCH_MS = 350
/** The least a play takes: the ball off the bat and the runners, once the pitch is there. */
const PLAY_MS = 1900
const PITCH_DWELL = 2000
/** What a finished play is left up for once everything has stopped moving. */
const SETTLE_MS = 900
const NOTE_MS = 2500

/** The ball off the bat until it is fielded or down. */
const FLIGHT_MS = 1425
/** A throw, or a fielder running it to the base. Every one the same: nobody timed them. */
const LEG_MS = 500
/** One on a ball that went to the outfield, where the throws are longer and so is getting to the ball. */
const FAR_LEG_MS = 800
/** The runners still going once the ball is dead. */
const TAIL_MS = 475

/** The field's own ms in a second of a real play with somebody running. */
const MS_A_SECOND = 375

type Playing = Pick<ReplayFrame, 'ball' | 'hitTo' | 'path' | 'moves' | 'play'>

const OUTFIELD: ReadonlySet<string> = new Set(['LF', 'CF', 'RF'])
const toOutfield = (f: Playing) => OUTFIELD.has(f.play?.fielder ?? '') || OUTFIELD.has(f.play?.legs[0]?.by ?? '')
/** A throw on a ball hit to the outfield. */
export const isFarThrow = (f: Playing): boolean => toOutfield(f) && (f.play?.legs.length ?? 0) > 0

/** The ball was caught in the outfield, so a runner who moved up tagged first. */
const isTagUp = (f: Playing) => toOutfield(f) && f.moves.some(m => m.from === 0 && m.out)
/** Release to the plate, in seconds. */
const PITCH_S = 0.5
/** An outfielder's catch to the throw, off the broadcast of Sep 3, 2026. */
const RELEASE_S = 0.8

/**
 * About how long a runner takes on a ball in play, in seconds after the pitch is let go. Not recorded:
 * from the broadcasts of Aug 13 and Sep 3, 2026, rounded up, since a run shown late is behind the picture
 * and one shown early gives it away. A runner from second scored in 7, one from first in 10.5, a batter
 * was at second in 10.5, and one who tagged up at third was home 5 after the catch. Zero on a home run,
 * which is over when it lands.
 */
export function runSeconds(m: Pick<RunnerMove, 'from' | 'to' | 'out'>, f: Playing): number {
  const batter = f.moves.find(x => x.from === 0)
  if (m.out || m.to == null || (batter?.to === 4 && !batter.out)) return 0
  if (m.from === 0) return [0, 5.5, 11, 15][m.to] ?? 0
  const bases = m.to - m.from
  return isTagUp(f) ? (f.ball?.hang ?? 4) + PITCH_S + 4.5 * bases : 1.2 + 3.2 * bases
}

/** The same on the field's clock, in ms after the pitch arrived. */
const runMs = (m: RunnerMove, f: Playing): number => Math.max(PLAY_MS, runSeconds(m, f) * MS_A_SECOND - PITCH_MS)

/** When a runner is at their base, in ms after the pitch arrived: with the play's end on an infield throw,
 *  and on any other ball in their own time, so one from third is not still running with one from first. */
export function safeAt(m: RunnerMove, f: Playing): number {
  const { total } = playClock(f)
  return f.play?.legs.length && !isFarThrow(f) ? total : Math.min(total, runMs(m, f))
}

/** When a runner goes: with the ball, or once it is caught. */
export const leavesAt = (m: RunnerMove, f: Playing): number => (m.from > 0 && isTagUp(f) ? playClock(f).fielded : 0)

/** A play's parts, in ms after the pitch arrived. With no ball in play (a steal) the throws come at the
 *  end, so the runner is on the way first. */
export function playClock(f: Playing): { fielded: number; leg: number; tail: number; total: number } {
  const hit = f.ball != null || f.hitTo != null || f.path != null
  const leg = hit && isFarThrow(f) ? FAR_LEG_MS : LEG_MS
  const throws = (f.play?.legs.length ?? 0) * leg
  const moves = hit || throws > 0 || f.moves.some(m => !m.out)
  // No throw before the catch: a ball that hung stays up its whole time, and is then gripped and thrown.
  const held = hit && isFarThrow(f) ? RELEASE_S : 0
  const flight = Math.max(FLIGHT_MS, ((f.ball?.hang ?? 0) + PITCH_S + held) * MS_A_SECOND - PITCH_MS)
  const total = moves ? Math.max(PLAY_MS, (hit ? flight : 0) + throws + TAIL_MS, ...(hit ? f.moves.map(m => runMs(m, f)) : [])) : 0
  return { fielded: hit ? flight : Math.max(0, total - TAIL_MS - throws), leg, tail: TAIL_MS, total }
}

/** How long a frame moves for: nothing on a substitution or a strikeout with nobody running. */
export function motionMs(f: ReplayFrame): number {
  return (f.pitch ? PITCH_MS : 0) + playClock(f).total
}

/** Time to read RetroWPBL's remark, up to the longest worth stopping the game for. */
const readMs = (f: ReplayFrame): number => Math.min(9000, (f.scorer ?? []).join(' ').length * 45)

/** How long a frame is up while playing: about two seconds a pitch, longer when a note lands on it or there
 *  is a remark to read. */
export function frameMs(f: ReplayFrame, notesLand: boolean): number {
  return Math.max(PITCH_DWELL, motionMs(f) + SETTLE_MS) + Math.max(notesLand ? NOTE_MS : 0, readMs(f))
}

// ── What the at-bat card says ───────────────────────────────────────────────────

/** The frames of this plate appearance's pitches so far. A runner put out for the third out is on the last
 *  finished one's `atBat`, with the next batter up: those pitches are not theirs. */
export function pitchesSoFar(frames: Frames, i: number): ReplayFrame[] {
  const out: ReplayFrame[] = []
  for (let j = i; j >= 0 && frames[j].atBat === frames[i].atBat; j--) {
    if (frames[j].result != null && frames[j].batter !== frames[i].batter) break
    if (frames[j].pitch) out.unshift(frames[j])
  }
  return out
}

/** The batter's and pitcher's lines before a frame's own play counted, for while it is in the air. */
export function linesBefore(frames: Frames, i: number): { batting: ReplayBatting | null; pitching: ReplayPitching | null } {
  const last = (is: (f: ReplayFrame) => boolean) => {
    for (let j = i - 1; j >= 0; j--) if (is(frames[j])) return frames[j]
    return null
  }
  const { batter, pitcher } = frames[i]
  return {
    batting: last(f => f.batter === batter)?.batting ?? null,
    pitching: last(f => f.pitcher === pitcher)?.pitching ?? null,
  }
}

const count = (n: number, label: string) => (n ? [n > 1 ? `${n} ${label}` : label] : [])

/** "2-4, 2B, HR, 5 RBI". */
export function battingText(b: ReplayBatting | null): string {
  if (!b) return '0-0'
  return [`${b.h}-${b.ab}`, ...count(b.doubles, '2B'), ...count(b.triples, '3B'), ...count(b.hr, 'HR'),
    ...(b.rbi ? [`${b.rbi} RBI`] : []), ...count(b.bb, 'BB'), ...count(b.hbp, 'HBP'), ...count(b.so, 'K')].join(', ')
}

/** "2.1 IP, 3 H, 1 BB, 4 K, 38 pitches". No earned runs: they are ruled after the fact (gameReplay.ts). */
export function pitchingText(p: ReplayPitching | null): string {
  if (!p) return '0.0 IP'
  return [`${outsToIp(p.outs)} IP`, `${p.h} H`, `${p.bb} BB`, `${p.so} K`, `${p.pitches} ${p.pitches === 1 ? 'pitch' : 'pitches'}`].join(', ')
}

/** "2.1 IP, 38 pitches", for half a phone's width. */
export function pitchingShort(p: ReplayPitching | null): string {
  return p ? `${outsToIp(p.outs)} IP, ${p.pitches} ${p.pitches === 1 ? 'pitch' : 'pitches'}` : '0.0 IP'
}

// ── The field, in feet from home plate (league/liveField.ts) ────────────────────

export interface FieldPoint { x: number; y: number }

const SIDE = 90 / Math.SQRT2
/** Home, first, second, third, home again. */
const BAGS: readonly FieldPoint[] = [{ x: 0, y: 0 }, { x: SIDE, y: SIDE }, { x: 0, y: 2 * SIDE }, { x: -SIDE, y: SIDE }, { x: 0, y: 0 }]
export const bagAt = (b: 0 | Base | 4): FieldPoint => BAGS[b]

/** How far to the next base a runner going on the pitch is drawn when it arrives, as a share of the way.
 *  Nobody measured one. */
export const GOING = 0.2

/** The runner who was going on a pitch, from the bases before it: known only with one on. The scorers say
 *  that somebody was going and never who, and the steal that might tell is a later play. */
export function goingFrom(f: Pick<ReplayFrame, 'going'>, before: Bases): { runner: string; from: Base } | null {
  const on = ([1, 2, 3] as const).filter(b => before[b])
  return f.going && on.length === 1 ? { runner: before[on[0]]!, from: on[0] } : null
}

/** A runner part of the way through a move, along the base paths rather than across the infield. `lead` is
 *  how far along they already were. */
export function runnerAt(m: Pick<RunnerMove, 'from' | 'to'>, t: number, lead = 0): FieldPoint {
  const start = m.from + lead
  const at = start + ((m.to ?? m.from) - start) * Math.min(1, Math.max(0, t))
  const leg = Math.min(3, Math.floor(at)), part = at - leg
  return { x: BAGS[leg].x + (BAGS[leg + 1].x - BAGS[leg].x) * part, y: BAGS[leg].y + (BAGS[leg + 1].y - BAGS[leg].y) * part }
}
