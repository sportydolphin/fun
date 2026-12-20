import { useState } from 'react'
import { Box } from '@mui/material'
import { FOCUS_RING, TYPE_SCALE } from '../ui'
import { chromePx } from '../../ui/scale'
import type { YouTubeRef } from './youtube'

// A WPBL NOW video in a story or under a roster move. The thumbnail first and the player only on a
// tap: a feed with a few videos in it would otherwise load YouTube's player once per video before
// the reader asked for any. A Short is drawn upright, capped so it never fills a desktop column.

export function VideoEmbed({ video, title, compact = false }: { video: YouTubeRef; title: string; compact?: boolean }) {
  const [playing, setPlaying] = useState(false)
  const frame = {
    position: 'relative', width: '100%', borderRadius: 2, overflow: 'hidden', bgcolor: '#000',
    aspectRatio: video.short ? '9 / 16' : '16 / 9',
    // A Short is also held to most of the screen's height, so on a phone its top and bottom are both
    // in view with the headline above it.
    maxWidth: video.short ? `min(${chromePx(compact ? 180 : 320)}, calc(50vh * 9 / 16))` : compact ? chromePx(420) : undefined,
  } as const
  const fill = { position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 } as const
  return (
    <Box sx={frame}>
      {playing
        ? <Box component="iframe" title={title} sx={fill}
          src={`https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&rel=0&modestbranding=1&playsinline=1`}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen />
        : <Box component="button" type="button" onClick={() => setPlaying(true)} aria-label={`Play ${title}`} sx={{
          all: 'unset', ...fill, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', ...FOCUS_RING,
        }}>
          <Box component="img" src={`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`} alt="" loading="lazy"
            sx={{ ...fill, objectFit: 'cover' }} />
          <Box aria-hidden sx={{
            position: 'relative', width: '3.25rem', height: '2.25rem', borderRadius: 2, bgcolor: 'rgba(0,0,0,0.75)',
            color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: TYPE_SCALE.title,
          }}>▶</Box>
        </Box>}
    </Box>
  )
}

/** A video in a feed row: its thumbnail and a play mark, not a player. The row around it is the link
 *  to the story, which has the player. A Short is upright and narrower, so both sit close to the
 *  height of a row's text and a Short no longer fills a phone screen. */
export function VideoThumb({ video }: { video: YouTubeRef }) {
  return (
    <Box aria-hidden sx={{
      position: 'relative', flexShrink: 0, alignSelf: 'flex-start', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 1.5, overflow: 'hidden', bgcolor: '#000',
      aspectRatio: video.short ? '9 / 16' : '16 / 9',
      // The row's right column (StoryRow) sets the width.
      width: '100%',
    }}>
      <Box component="img" src={`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`} alt="" loading="lazy"
        sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
      <Box sx={{
        position: 'relative', width: '1.75rem', height: '1.25rem',
        borderRadius: 1, bgcolor: 'rgba(0,0,0,0.75)', color: '#fff', display: 'flex', alignItems: 'center',
        justifyContent: 'center', fontSize: TYPE_SCALE.caption,
      }}>▶</Box>
    </Box>
  )
}
