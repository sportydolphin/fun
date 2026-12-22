import { useCallback, useEffect, useState } from 'react'
import type { ReplayFrame } from '../derive/gameReplay'
import { PITCH_MS, frameMs, motionMs, stepPlay } from '../derive/replayPlayer'

export interface Player {
  frame: number
  playing: boolean
  speed: number
  /** The pitch has reached the plate. */
  thrown: boolean
  /** Everything on the frame has stopped moving, so what it caused may be shown. */
  settled: boolean
  /** How fast the field moves against its own timed pace. */
  rate: number
  setSpeed: (speed: number) => void
  toggle: () => void
  pause: () => void
  /** To a frame, at rest: a jump draws where things ended up. */
  jump: (frame: number) => void
  /** One pitch or one play. A pitch forward is animated; the rest are jumps. */
  step: (by: 'pitch' | 'play', dir: 1 | -1) => void
}

/** How far a frame has got: in motion, the pitch at the plate, or at rest. */
type Stage = 0 | 1 | 2

/**
 * Plays a replay a frame at a time.
 *
 * TIMERS, NOT ANIMATION FRAMES, decide when a pitch lands and when the next one comes: a hidden tab
 * gets no animation frames, and a replay left running behind another tab should be further on, not
 * stuck with a ball in the air. The field's drawing runs on them (ReplayField) and nothing waits for it.
 */
export function usePlayer(frames: readonly ReplayFrame[], stops: ReadonlySet<number>, start: number, still: boolean): Player {
  const [at, setAt] = useState<{ frame: number; stage: Stage }>({ frame: start, stage: 2 })
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const last = Math.max(0, frames.length - 1)
  const frame = Math.min(at.frame, last)
  const f = frames[frame]
  const stage: Stage = still ? 2 : at.stage

  // The frame's own motion, whether playing or stepped to.
  useEffect(() => {
    if (!f || stage === 2) return
    const reach = (s: Stage) => () => setAt(a => (a.frame === frame ? { frame, stage: s } : a))
    const motion = motionMs(f)
    const pitch = stage === 0 && f.pitch && motion > PITCH_MS ? setTimeout(reach(1), PITCH_MS / speed) : undefined
    const end = setTimeout(reach(2), (stage === 1 ? motion - PITCH_MS : motion) / speed)
    return () => { clearTimeout(pitch); clearTimeout(end) }
  }, [f, frame, stage, speed])

  // The next frame. Counted from when this one came to rest, so a pause in mid-play cannot cut it off.
  useEffect(() => {
    if (!playing || !f || stage !== 2) return
    if (frame >= last) { setPlaying(false); return }
    const rest = frameMs(f, stops.has(frame)) - (still ? 0 : motionMs(f))
    const t = setTimeout(() => setAt({ frame: frame + 1, stage: 0 }), rest / speed)
    return () => clearTimeout(t)
  }, [playing, f, frame, stage, last, speed, stops, still])

  const jump = useCallback((to: number) => setAt({ frame: Math.max(0, Math.min(last, to)), stage: 2 }), [last])
  const pause = useCallback(() => setPlaying(false), [])
  const toggle = useCallback(() => {
    // From the end, play starts the game over.
    if (!playing && frame >= last) setAt({ frame: 0, stage: 0 })
    setPlaying(!playing)
  }, [playing, frame, last])
  const step = useCallback((by: 'pitch' | 'play', dir: 1 | -1) => {
    setPlaying(false)
    if (by === 'play') jump(stepPlay(frames, frame, dir))
    else if (dir === 1 && frame < last) setAt({ frame: frame + 1, stage: 0 })
    else jump(frame + dir)
  }, [frames, frame, last, jump])

  return { frame, playing, speed, rate: speed, thrown: stage >= 1, settled: stage === 2, setSpeed, toggle, pause, jump, step }
}
