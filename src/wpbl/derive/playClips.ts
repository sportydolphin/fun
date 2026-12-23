import { type FrameClock } from './broadcastSync'
import type { ReplayFrame } from './gameReplay'
import type { WpblGamePlay } from '../types'

/**
 * One plate appearance on a video, as `wpbl_video_marks` stores it: the seconds, and enough of the play to
 * know it again. The league renumbers a final's plays when it edits one, so a mark is used only while its
 * batter and pitches are still the ones at that sequence (`clipsOf`): a button on the wrong at-bat is worse
 * than none.
 */
export interface VideoMark {
  seq: number
  batter: string | null
  /** The scorer's letters, one a pitch. */
  pitches: string
  /** The second each pitch is let go, in the order of `pitches`; null for one the radar did not time. */
  at: (number | null)[]
  /** The second what came of it is over, with a moment to see it. Worked out, not watched. */
  end: number
}

export interface VideoMarks { video_id: string; game_id: string; marks: VideoMark[] }

export interface Clip { start: number; end: number }

/** `play` is the last pitch and what came of it, `atBat` every pitch, a number one pitch by its place. */
export type ClipPart = 'play' | 'atBat' | number

/** Video before a pitch is let go: the end of the windup. */
const LEAD_S = 2.5
/** Video after a play has settled. */
const TAIL_S = 2
/** A pitch that ended nothing: the call, and a foul's flight. */
const PITCH_S = 4
/** A home run, from the pitch to home plate. The play is settled long before the batter is around. */
const HOMER_S = 28

const tenth = (s: number) => Math.round(s * 10) / 10

/**
 * The marks for a game whose broadcast has a clock (broadcastSync.ts). A plate appearance whose last pitch
 * was not timed gets none, since its result could not be found; nor does one whose last pitch the
 * broadcast skips.
 */
export function videoMarks(frames: readonly ReplayFrame[], clocks: readonly FrameClock[], plays: readonly WpblGamePlay[], skip: readonly string[] = []): VideoMark[] {
  const skipped = new Set(skip.map(t => Date.parse(t)))
  const byRow = new Map<number, number[]>()
  frames.forEach((f, i) => {
    if (!f.source) return
    const list = byRow.get(f.source.row)
    if (list) list.push(i)
    else byRow.set(f.source.row, [i])
  })
  const out: VideoMark[] = []
  for (const p of [...plays].sort((a, b) => a.sequence - b.sequence)) {
    const seq = p.pitch_sequence ?? ''
    const mine = byRow.get(p.sequence)
    if (!seq || !mine) continue
    const at: (number | null)[] = Array.from(seq, () => null)
    for (const i of mine) {
      const n = frames[i].source!.pitch
      if (n != null && n <= at.length && frames[i].pitch && frames[i].at != null && !skipped.has(Date.parse(frames[i].at!))) at[n - 1] = tenth(clocks[i].start)
    }
    if (at[at.length - 1] == null) continue
    const settled = Math.max(...mine.map(i => clocks[i].settled), p.event_type === 'home_run' ? at[at.length - 1]! + HOMER_S - TAIL_S : 0)
    const next = clocks.find((c, i) => i > mine[mine.length - 1] && frames[i].pitch != null && frames[i].at != null)
    out.push({ seq: p.sequence, batter: p.batter_id, pitches: seq, at, end: tenth(Math.min(settled + TAIL_S, next?.start ?? Infinity)) })
  }
  return out
}

/** The marks that still fit the play log, by play `sequence`. */
export function clipsOf(marks: readonly VideoMark[], plays: readonly WpblGamePlay[]): Map<number, VideoMark> {
  const bySeq = new Map(plays.map(p => [p.sequence, p]))
  return new Map(marks.flatMap(m => {
    const p = bySeq.get(m.seq)
    return p && p.batter_id === m.batter && p.pitch_sequence === m.pitches ? [[m.seq, m] as const] : []
  }))
}

/** Where a part of a plate appearance starts and ends on the video; null when the pitch it needs is untimed. */
export function clipFor(m: VideoMark, part: ClipPart): Clip | null {
  const last = m.at.length - 1
  const n = part === 'play' ? last : part === 'atBat' ? m.at.findIndex(s => s != null) : part - 1
  const from = m.at[n]
  if (from == null) return null
  const start = Math.max(0, from - LEAD_S)
  if (typeof part !== 'number' || n === last) return { start, end: m.end }
  const next = m.at.slice(n + 1).find(s => s != null)
  return { start, end: Math.min(from + PITCH_S, next ?? Infinity) }
}
