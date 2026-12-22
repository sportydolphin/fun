import { useEffect, useRef, useState } from 'react'
import { Box, Typography } from '@mui/material'
import { TYPE_SCALE } from '../../ui/card'
import type { Clip } from '../derive/playClips'
import { loadApi, STATE_PLAYING, type YtPlayer } from './youtubeApi'

const READ_EVERY_MS = 100
/** Past the end by more than this, the reader went there on YouTube's own bar and is left alone. */
const OVERRUN_S = 1.5

/**
 * A stretch of a video: starts at the clip's first second and pauses at its last. Apart from YouTubePlayer,
 * whose job is a whole video: a clip saves no place, marks nothing watched and brings up nothing next, or
 * ten seconds of a broadcast would file the whole game as started.
 *
 * ONE PLAYER, SENT TO THE NEXT CLIP, never remounted: a seek inside a video brings no ad where a load can,
 * and a phone allows sound only to a player the reader has already started.
 */
export function ClipPlayer({ videoId, title, clip, replay }: {
  videoId: string
  title: string
  clip: Clip
  /** Changed to play the same clip again. */
  replay?: number
}) {
  const box = useRef<HTMLDivElement>(null)
  const player = useRef<YtPlayer | null>(null)
  const ready = useRef(false)
  const wanted = useRef({ videoId, title, clip })
  wanted.current = { videoId, title, clip }
  /** Paused at the end by this player: its own play button then starts the clip over. */
  const stopped = useRef(false)
  const [mode, setMode] = useState<'api' | 'plain'>('api')
  const [broken, setBroken] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    let tick: ReturnType<typeof setInterval> | undefined
    const read = () => {
      const p = player.current
      if (!p) return
      const { end } = wanted.current.clip
      const t = p.getCurrentTime()
      if (t >= end && t < end + OVERRUN_S) { stopped.current = true; p.pauseVideo() }
    }
    void loadApi().then(YT => {
      if (!live || !box.current) return
      if (!YT) { setMode('plain'); return }
      // Made here rather than in JSX: the API replaces it with its iframe (see YouTubePlayer).
      const host = document.createElement('div')
      box.current.appendChild(host)
      const first = wanted.current
      const made = new YT.Player(host, {
        host: 'https://www.youtube-nocookie.com',
        videoId: first.videoId,
        width: '100%',
        height: '100%',
        // YouTube takes whole seconds here.
        playerVars: { autoplay: 1, rel: 0, modestbranding: 1, playsinline: 1, start: Math.floor(first.clip.start) },
        events: {
          onReady: () => {
            if (!live) return
            ready.current = true
            made.getIframe().title = wanted.current.title
            // Moved on to another play while the player was loading.
            if (wanted.current.clip !== first.clip) made.seekTo(wanted.current.clip.start, true)
          },
          onStateChange: e => {
            clearInterval(tick)
            if (e.data !== STATE_PLAYING) return
            const { start, end } = wanted.current.clip
            if (stopped.current && Math.abs(made.getCurrentTime() - end) < OVERRUN_S) made.seekTo(start, true)
            stopped.current = false
            tick = setInterval(read, READ_EVERY_MS)
          },
          // 100 is removed or private; 101 and 150 are its owner refusing embeds.
          onError: e => { if ([100, 101, 150].includes(e.data)) setBroken(wanted.current.videoId) },
        },
      })
      player.current = made
    })
    return () => {
      live = false
      clearInterval(tick)
      ready.current = false
      try { player.current?.destroy() } catch { /* already gone */ }
      player.current = null
    }
  }, [])

  const aimed = useRef({ videoId, start: clip.start, end: clip.end, replay })
  useEffect(() => {
    const was = aimed.current
    if (was.videoId === videoId && was.start === clip.start && was.end === clip.end && was.replay === replay) return
    aimed.current = { videoId, start: clip.start, end: clip.end, replay }
    const p = player.current
    if (!p || !ready.current) return
    stopped.current = false
    if (was.videoId !== videoId) p.loadVideoById({ videoId, startSeconds: clip.start })
    else { p.seekTo(clip.start, true); p.playVideo() }
  }, [videoId, clip.start, clip.end, replay])

  const fill = { position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 } as const
  return (
    <Box ref={box} sx={{ ...fill, bgcolor: '#000', '& iframe': fill }}>
      {mode === 'plain' && (
        <Box
          key={`${videoId}:${clip.start}:${clip.end}:${replay}`}
          component="iframe"
          src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&modestbranding=1&playsinline=1&start=${Math.floor(clip.start)}&end=${Math.ceil(clip.end)}`}
          title={title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          sx={fill}
        />
      )}
      {broken === videoId && (
        <Box sx={{ ...fill, zIndex: 1, bgcolor: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2 }}>
          <Typography sx={{ color: '#fff', fontSize: TYPE_SCALE.body, fontWeight: 700 }}>Not playable here</Typography>
        </Box>
      )}
    </Box>
  )
}
