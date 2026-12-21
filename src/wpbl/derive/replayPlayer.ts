import type { Base, Half, RunnerMove } from '../../league/liveField'
import { outsToIp } from '../innings'
import type { GameReplay, ReplayBatting, ReplayFrame, ReplayNote, ReplayPitching } from './gameReplay'

/**
 * Moving through a replay (derive/gameReplay.ts): where each control goes, how long each frame stays
 * up, and the address of a moment. Pure, so the screen only draws.
 */

type Frames = readonly ReplayFrame[]

// ── Where a control goes ────────────────────────────────────────────────────────

/** The next finished play after a frame, or the one before it; the ends of the game past the last. */
export function stepPlay(frames: Frames, from: number, dir: 1 | -1): number {
  for (let i = from + dir; i >= 0 && i < frames.length; i += dir) if (frames[i].source?.done) return i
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
/** The ball off the bat and the runners, once the pitch is there. */
const PLAY_MS = 1900
const PITCH_DWELL = 2000
/** What a finished play is left up for once everything has stopped moving. */
const SETTLE_MS = 900
const NOTE_MS = 2500

/** How long a frame moves for: nothing on a substitution or a strikeout with nobody running. */
export function motionMs(f: ReplayFrame): number {
  const moves = f.ball != null || f.hitTo != null || f.moves.some(m => !m.out)
  return (f.pitch ? PITCH_MS : 0) + (moves ? PLAY_MS : 0)
}

/** How long a frame is up while playing: about two seconds a pitch, longer when a note lands on it. */
export function frameMs(f: ReplayFrame, notesLand: boolean): number {
  return Math.max(PITCH_DWELL, motionMs(f) + SETTLE_MS) + (notesLand ? NOTE_MS : 0)
}

// ── What the at-bat card says ───────────────────────────────────────────────────

/** The frames of this plate appearance's pitches so far. */
export function pitchesSoFar(frames: Frames, i: number): ReplayFrame[] {
  const out: ReplayFrame[] = []
  for (let j = i; j >= 0 && frames[j].atBat === frames[i].atBat; j--) if (frames[j].pitch) out.unshift(frames[j])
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

// ── The field, in feet from home plate (league/liveField.ts) ────────────────────

export interface FieldPoint { x: number; y: number }

const SIDE = 90 / Math.SQRT2
/** Home, first, second, third, home again. */
const BAGS: readonly FieldPoint[] = [{ x: 0, y: 0 }, { x: SIDE, y: SIDE }, { x: 0, y: 2 * SIDE }, { x: -SIDE, y: SIDE }, { x: 0, y: 0 }]
export const bagAt = (b: 0 | Base | 4): FieldPoint => BAGS[b]

/** A runner part of the way through a move, along the base paths rather than across the infield. */
export function runnerAt(m: Pick<RunnerMove, 'from' | 'to'>, t: number): FieldPoint {
  const at = m.from + ((m.to ?? m.from) - m.from) * Math.min(1, Math.max(0, t))
  const leg = Math.min(3, Math.floor(at)), part = at - leg
  return { x: BAGS[leg].x + (BAGS[leg + 1].x - BAGS[leg].x) * part, y: BAGS[leg].y + (BAGS[leg + 1].y - BAGS[leg].y) * part }
}
