import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cueFor, frameAtSecond, frameClocks, motionRate, type Broadcast } from '../derive/broadcastSync'
import type { ReplayFrame } from '../derive/gameReplay'
import { stepPlay } from '../derive/replayPlayer'
import { loadApi, STATE_ENDED, STATE_PAUSED, STATE_PLAYING } from '../watch/youtubeApi'
import { makeFilePlayer, type VideoPlayer } from './filePlayer'
import type { Player } from './usePlayer'

const READ_EVERY_MS = 100
/** A drag along the bar asks for many moments; the video is sent to the one it stops on. */
const SEEK_AFTER_MS = 200

export interface BroadcastPlayer extends Player {
  /** The box the video goes in. */
  box: React.RefObject<HTMLDivElement | null>
  /** The video did not load or will not play here; the timed player takes over. */
  failed: boolean
}

/**
 * The replay run by the league's own video: what is on screen is worked out from the second the video
 * is at, so an ad, a stall or a drag of the video's own bar cannot put the two apart. YouTube, or a file
 * (filePlayer.ts) for a game YouTube blocks in the US.
 *
 * WHILE PAUSED ON A FRAME THE READER PICKED, that frame is `held` at rest and the video is cued just
 * before it. Playing lets go of it, so the play is seen happening. It is let go only once the video
 * reports a time near the cue: through an ad it reports the start of the file, which would throw the
 * screen back to the first pitch.
 */
export function useBroadcast(frames: readonly ReplayFrame[], broadcast: Broadcast | null, on: boolean, start: number, still: boolean): BroadcastPlayer {
  const box = useRef<HTMLDivElement>(null)
  const yt = useRef<VideoPlayer | null>(null)
  const cue = useRef<number | null>(null)
  const started = useRef(false)
  const wanted = useRef(false)
  const pace = useRef(1)
  const [seen, setSeen] = useState<{ frame: number; stage: 0 | 1 | 2 }>({ frame: start, stage: 2 })
  const [held, setHeld] = useState<number | null>(start)
  const [playing, setPlaying] = useState(false)
  const [speed, setRate] = useState(1)
  const [failed, setFailed] = useState(false)
  const clocks = useMemo(() => (broadcast ? frameClocks(frames, broadcast) : []), [frames, broadcast])
  const now = useRef({ clocks, frames })
  useEffect(() => { now.current = { clocks, frames } })

  const source = on ? broadcast?.source : undefined
  useEffect(() => {
    if (!source) return
    let live = true
    let tick: ReturnType<typeof setInterval> | undefined
    let made: VideoPlayer | undefined
    const read = () => {
      const t = yt.current?.getCurrentTime() ?? 0
      if (cue.current != null) {
        if (Math.abs(t - cue.current) > 3) return
        cue.current = null
      }
      const next = frameAtSecond(now.current.clocks, now.current.frames, t)
      setSeen(s => (s.frame === next.frame && s.stage === next.stage ? s : next))
      setHeld(null)
    }
    const ready = () => {
      yt.current = made ?? null
      made?.setPlaybackRate(pace.current)
      // Play was pressed while it was loading.
      if (wanted.current) { made?.seekTo(cue.current ?? 0, true); made?.playVideo() }
    }
    const onState = (state: number) => {
      clearInterval(tick)
      if (state === STATE_PLAYING) {
        started.current = true
        // Played from the video's own button, which knows nothing of the frame on screen.
        if (!wanted.current && cue.current != null && made && Math.abs(made.getCurrentTime() - cue.current) > 3) made.seekTo(cue.current, true)
        wanted.current = true
        setPlaying(true)
        tick = setInterval(read, READ_EVERY_MS)
      }
      if (state === STATE_PAUSED || state === STATE_ENDED) { wanted.current = false; setPlaying(false) }
    }
    const onError = () => setFailed(true)
    if ('file' in source) {
      if (!box.current) return
      made = makeFilePlayer(box.current, source.file, {
        onReady: () => {
          ready()
          // A file can be sent somewhere before it has played, so it opens on the play and not a black box.
          started.current = true
          if (!wanted.current && cue.current != null) made?.seekTo(cue.current, true)
        },
        onState, onError,
        // The reader's own move is where they want to be, not the frame that was picked before it.
        onDragged: () => { cue.current = null; read() },
      })
    } else {
      const { videoId } = source
      void loadApi().then(YT => {
        if (!live || !box.current) return
        if (!YT) { setFailed(true); return }
        // Made here, not in JSX: the API replaces this element with its iframe.
        const host = document.createElement('div')
        box.current.appendChild(host)
        made = new YT.Player(host, {
          host: 'https://www.youtube-nocookie.com', videoId, width: '100%', height: '100%',
          playerVars: { rel: 0, playsinline: 1 },
          events: { onReady: ready, onStateChange: e => onState(e.data), onError },
        })
      })
    }
    return () => {
      live = false
      clearInterval(tick)
      try { made?.destroy() } catch { /* already gone */ }
      yt.current = null
      started.current = false
      wanted.current = false
      setPlaying(false)
    }
  }, [source])

  // A frame picked while paused: the video waits just before it. Not before the first play, when
  // seekTo would start the video by itself.
  useEffect(() => {
    if (held == null) return
    cue.current = cueFor(clocks, held)
    const t = setTimeout(() => { if (started.current && !wanted.current && cue.current != null) yt.current?.seekTo(cue.current, true) }, SEEK_AFTER_MS)
    return () => clearTimeout(t)
  }, [held, clocks])

  const last = Math.max(0, frames.length - 1)
  // Asked for less motion: a frame appears once it is over.
  const shown = held != null ? { frame: held, stage: 2 as const }
    : still && seen.stage < 2 && seen.frame > 0 ? { frame: seen.frame - 1, stage: 2 as const } : seen
  const frame = Math.min(shown.frame, last)

  const pause = useCallback(() => {
    wanted.current = false
    setPlaying(false)
    if (started.current) yt.current?.pauseVideo()
  }, [])
  const jump = useCallback((to: number) => { pause(); setHeld(Math.max(0, Math.min(last, to))) }, [pause, last])
  const toggle = useCallback(() => {
    if (playing) { pause(); return }
    wanted.current = true
    setPlaying(true)
    const p = yt.current
    if (!p) return
    if (cue.current != null) p.seekTo(cue.current, true)
    p.playVideo()
  }, [playing, pause])
  const step = useCallback((by: 'pitch' | 'play', dir: 1 | -1) => jump(by === 'play' ? stepPlay(frames, frame, dir) : frame + dir), [jump, frames, frame])
  const setSpeed = useCallback((s: number) => { setRate(s); pace.current = s; yt.current?.setPlaybackRate(s) }, [])

  return {
    box, failed, frame, playing, speed, thrown: shown.stage >= 1, settled: shown.stage === 2,
    rate: speed * motionRate(frames[frame], clocks[frame]), setSpeed, toggle, pause, jump, step,
  }
}
