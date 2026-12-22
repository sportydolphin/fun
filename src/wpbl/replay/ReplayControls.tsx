import { useEffect, useMemo, useRef } from 'react'
import { Box, IconButton, Slider } from '@mui/material'
import { FirstPage, LastPage, NavigateBefore, NavigateNext, Pause, PlayArrow } from '@mui/icons-material'
import type { Half } from '../../league/liveField'
import { ordinal } from '../../lib/format'
import { FilterChip, FilterSelect } from '../../ui/FilterChip'
import { FOCUS_RING } from '../../ui/interaction'
import { TYPE_SCALE } from '../../ui/card'
import type { ReplayFrame } from '../derive/gameReplay'
import { halfStart, inningsOffered } from '../derive/replayPlayer'
import type { Player } from './usePlayer'

const SPEEDS = [0.5, 1, 2, 4]
/** YouTube plays no faster. */
const VIDEO_SPEEDS = [0.5, 1, 1.5, 2]
const HALVES: [Half, string][] = [['top', 'Top'], ['bottom', 'Bot']]

/** The player's bar, pinned to the foot of the screen. The marks on it are where a top note lands: how
 *  many are left and when, never what they say. */
export function ReplayControls({ player, frames, stops, video, onVideo }: {
  player: Player
  frames: readonly ReplayFrame[]
  stops: readonly number[]
  /** The league's broadcast is running the replay; null for a game with none timed. */
  video: boolean | null
  onVideo: (on: boolean) => void
}) {
  const { frame, playing, speed, setSpeed, toggle, jump, step } = player
  const f = frames[frame]
  const last = Math.max(0, frames.length - 1)
  const next = stops.find(s => s > frame)
  const marks = useMemo(() => stops.map(value => ({ value })), [stops])
  useKeys({ player, last, next })

  const half = f ? `${f.half} ${f.inning}` : 'top 1'
  const button = (label: string, key: string, icon: React.ReactNode, onClick: () => void, off = false) => (
    <IconButton aria-label={label} title={`${label} (${key})`} onClick={onClick} disabled={!f || off} sx={{ width: 40, height: 40, color: 'text.primary', ...FOCUS_RING }}>{icon}</IconButton>
  )
  return (
    <Box role="group" aria-label="Player" sx={{
      position: 'sticky', bottom: 0, zIndex: 5, bgcolor: 'background.paper',
      border: '1px solid', borderColor: 'outline', borderBottom: 0, borderRadius: '12px 12px 0 0',
      px: { xs: 1.5, md: 2 }, pt: 0.5, pb: 'calc(0.4rem + env(safe-area-inset-bottom, 0px))',
    }}>
      <Slider
        size="small" min={0} max={last || 1} step={1} value={frame} marks={marks} disabled={!f}
        onChange={(_, v) => { player.pause(); jump(v as number) }}
        aria-label="Moment"
        getAriaValueText={v => {
          const m = frames[v]
          return m ? `${m.half === 'top' ? 'Top' : 'Bottom'} ${ordinal(m.inning)}, ${m.outs} out, ${m.balls}-${m.strikes}` : ''
        }}
        sx={{
          display: 'block', py: '10px', color: 'var(--wpbl-accent-fg)',
          '& .MuiSlider-rail': { bgcolor: 'text.secondary', opacity: 0.45 },
          '& .MuiSlider-mark': { width: 4, height: 14, borderRadius: 1, bgcolor: 'var(--wpbl-accent-fg)', opacity: 1, transform: 'translate(-2px, -50%)' },
          '& .MuiSlider-markActive': { bgcolor: 'var(--wpbl-accent-fg)' },
        }}
      />
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center' }}>
          {button('Previous play', 'Shift+←', <FirstPage />, () => step('play', -1), frame === 0)}
          {button('Previous pitch', '←', <NavigateBefore />, () => step('pitch', -1), frame === 0)}
          <IconButton aria-label={playing ? 'Pause' : 'Play'} title={`${playing ? 'Pause' : 'Play'} (Space)`} onClick={toggle} disabled={!f} sx={{
            width: 46, height: 46, mx: 0.5, bgcolor: 'var(--wpbl-accent-solid)', color: '#ffffff', ...FOCUS_RING,
            '&:hover': { bgcolor: 'var(--wpbl-accent-solid)', filter: 'brightness(1.1)' },
          }}>{playing ? <Pause /> : <PlayArrow />}</IconButton>
          {button('Next pitch', '→', <NavigateNext />, () => step('pitch', 1), frame >= last)}
          {button('Next play', 'Shift+→', <LastPage />, () => step('play', 1), frame >= last)}
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <FilterSelect ariaLabel="Inning" value={half} active={false} disabled={!f}
            onChange={v => { const [h, n] = v.split(' '); player.pause(); jump(halfStart(frames, Number(n), h as Half)) }}
            options={inningsOffered(f?.inning ?? 1).flatMap(n => HALVES.map(([h, word]) => ({ value: `${h} ${n}`, label: `${word} ${ordinal(n)}` })))} />
          <Box component="button" type="button" title="Next top note (N)" disabled={next == null}
            onClick={() => { if (next != null) { player.pause(); jump(next) } }}
            sx={{
              font: 'inherit', fontSize: TYPE_SCALE.meta, fontWeight: 700, lineHeight: 1.6, whiteSpace: 'nowrap', px: 1.1, py: 0.35, borderRadius: 999,
              border: '1px solid', borderColor: 'outline', bgcolor: 'transparent', color: 'text.primary', cursor: 'pointer', ...FOCUS_RING,
              '&:disabled': { color: 'text.disabled', borderStyle: 'dotted', borderColor: 'text.disabled', cursor: 'default' },
            }}>Next note</Box>
          <FilterSelect ariaLabel="Speed" value={String(speed)} active={speed !== 1} onChange={v => setSpeed(Number(v))}
            options={(video ? VIDEO_SPEEDS : SPEEDS).map(s => ({ value: String(s), label: `${s}x` }))} />
          {video != null && <FilterChip active={video} onClick={() => onVideo(!video)}>Broadcast</FilterChip>}
        </Box>
      </Box>
    </Box>
  )
}

/** Space plays, the arrows step a pitch, Shift and an arrow a play, N goes to the next top note, Home
 *  and End to either end. Caught before the slider, whose own Shift+arrow moves ten. */
function useKeys(now: { player: Player; last: number; next: number | undefined }) {
  const latest = useRef(now)
  useEffect(() => { latest.current = now })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
      const el = e.target instanceof HTMLElement ? e.target : null
      const slider = el instanceof HTMLInputElement && el.type === 'range'
      if (!slider && el?.closest('input, select, textarea, [contenteditable="true"], [role="tablist"], [role="dialog"]')) return
      // A focused button keeps its own Space.
      if (e.key === ' ' && el?.closest('button, a, [role="button"]')) return
      const { player, last, next } = latest.current
      const run = {
        ' ': () => player.toggle(),
        ArrowLeft: () => player.step(e.shiftKey ? 'play' : 'pitch', -1),
        ArrowRight: () => player.step(e.shiftKey ? 'play' : 'pitch', 1),
        n: () => { if (next != null) { player.pause(); player.jump(next) } },
        Home: () => { player.pause(); player.jump(0) },
        End: () => { player.pause(); player.jump(last) },
      }[e.key.length === 1 ? e.key.toLowerCase() : e.key]
      if (!run) return
      e.preventDefault()
      e.stopPropagation()
      run()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
}
