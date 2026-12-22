import { useEffect, useMemo, useState } from 'react'
import { Box, Typography } from '@mui/material'
import { useIsAdmin } from '../../lib/admin'
import { TYPE_SCALE } from '../../ui/card'
import { PillGroup } from '../../ui/PillGroup'
import { useDark } from '../../ui/useDark'
import { fetchWpblGameMarks } from '../api'
import { clipFor, clipsOf, type ClipPart, type VideoMark, type VideoMarks } from '../derive/playClips'
import { PagerButton } from '../Highlights'
import { PITCH_CALLS } from '../pitchCalls'
import type { WpblGamePlay } from '../types'
import { chromePx, FOCUS_RING, hoverOnly, ModalShell } from '../ui'
import { ClipPlayer } from '../watch/ClipPlayer'

export interface GameClips { videoId: string; marks: Map<number, VideoMark> }

/**
 * A game's plays on the league's broadcast, by play `sequence`; null until there are any.
 *
 * OWNER ONLY FOR NOW (Dec 22, 2026): the ends of the clips are worked out and have to be watched before
 * readers see them. Nobody else's browser asks for the marks. To open it, drop the check.
 */
export function useGameClips(gameId: string, plays: readonly WpblGamePlay[]): GameClips | null {
  const isAdmin = useIsAdmin()
  const [row, setRow] = useState<VideoMarks | null>(null)
  useEffect(() => {
    if (!isAdmin) return
    let live = true
    void fetchWpblGameMarks(gameId).then(r => { if (live) setRow(r) })
    return () => { live = false }
  }, [isAdmin, gameId])
  return useMemo(() => {
    if (!isAdmin || row?.game_id !== gameId) return null
    const marks = clipsOf(row.marks, plays)
    return marks.size ? { videoId: row.video_id, marks } : null
  }, [isAdmin, row, gameId, plays])
}

/** One play on video, with the rest of the at-bat's pitches and the plays either side of it. */
export function PlayClipLightbox({ clips, sequence, heading, situation, onSequence, onClose }: {
  clips: GameClips
  sequence: number
  /** The play in words, and where in the game it came. */
  heading: string
  situation: string
  onSequence: (sequence: number) => void
  onClose: () => void
}) {
  const dark = useDark()
  const [part, setPart] = useState<ClipPart>('play')
  const [replay, setReplay] = useState(0)
  const order = useMemo(() => [...clips.marks.keys()].sort((a, b) => a - b), [clips])
  const at = order.indexOf(sequence)
  const go = (to: number | undefined) => (to == null ? undefined : () => { if (typeof part === 'number') setPart('play'); onSequence(to) })
  const prev = go(order[at - 1])
  const next = go(order[at + 1])
  const mark = clips.marks.get(sequence)
  const clip = mark ? clipFor(mark, part) ?? clipFor(mark, 'play') : null

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && prev) { e.preventDefault(); prev() }
      if (e.key === 'ArrowRight' && next) { e.preventDefault(); next() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!mark || !clip) return null
  // Pressed again, a part plays again.
  const pick = (p: ClipPart) => { setPart(p); setReplay(n => n + 1) }
  return (
    <ModalShell eyebrow={situation} onClose={onClose} maxWidth={880} zIndex={1600}>
      <Box sx={{ p: { xs: 1.5, sm: 2 } }}>
        <Box sx={{ position: 'relative', borderRadius: 2, overflow: 'hidden', bgcolor: '#000', aspectRatio: '16 / 9', width: '100%' }}>
          <ClipPlayer videoId={clips.videoId} title={heading} clip={clip} replay={replay} />
        </Box>
        <Typography sx={{ mt: 1.25, fontSize: TYPE_SCALE.title, fontWeight: 600, lineHeight: 1.3 }}>{heading}</Typography>
        <Box sx={{ mt: 1, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
          <PillGroup value={typeof part === 'number' ? '' : part} onChange={v => pick(v as ClipPart)}
            options={[{ value: 'play', label: 'Result' }, { value: 'atBat', label: 'At-bat' }]} />
          <Box role="group" aria-label="Pitches" sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
            {[...mark.pitches].map((code, i) => {
              const call = PITCH_CALLS[code]
              const on = part === i + 1
              return (
                <Box key={i} component="button" type="button" disabled={mark.at[i] == null} onClick={() => pick(i + 1)}
                  aria-pressed={on} aria-label={`Pitch ${i + 1}: ${call?.label ?? code}`} title={call?.label}
                  sx={{
                    minWidth: chromePx(32), height: chromePx(32), px: 0.5, borderRadius: 1, cursor: 'pointer', font: 'inherit',
                    '@media (pointer: coarse)': { minWidth: 44, height: 44 },
                    fontSize: TYPE_SCALE.meta, fontWeight: 800, bgcolor: on ? 'action.selected' : 'transparent',
                    color: call ? (dark ? call.dark : call.light) : 'text.primary',
                    border: on ? '2px solid' : '1px solid', borderColor: on ? 'text.primary' : 'outline',
                    '&:disabled': { color: 'text.disabled', cursor: 'default' },
                    ...FOCUS_RING, ...hoverOnly({ borderColor: 'text.secondary' }),
                  }}>{code}</Box>
              )
            })}
          </Box>
          <Box sx={{ ml: 'auto', display: 'flex', gap: 1 }}>
            <PagerButton label="Previous play" glyph="‹" onClick={prev} />
            <PagerButton label="Next play" glyph="›" onClick={next} />
          </Box>
        </Box>
        <Box component="a" href={`https://www.youtube.com/watch?v=${clips.videoId}&t=${Math.floor(clip.start)}s`} target="_blank" rel="noopener noreferrer"
          sx={{ display: 'inline-block', mt: 1.25, fontSize: TYPE_SCALE.meta, color: 'text.secondary', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}>
          Watch on YouTube ↗
        </Box>
      </Box>
    </ModalShell>
  )
}
