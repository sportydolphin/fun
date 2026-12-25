import { useEffect, useMemo, useRef, useState } from 'react'
import { Box, IconButton, Slider } from '@mui/material'
import { FirstPage, LastPage, NavigateBefore, NavigateNext, Pause, PlayArrow } from '@mui/icons-material'
import type { Half } from '../../league/liveField'
import { ordinal } from '../../lib/format'
import { FilterChip, FilterSelect } from '../../ui/FilterChip'
import { FOCUS_RING } from '../../ui/interaction'
import { TYPE_SCALE } from '../../ui/card'
import type { ReplayFrame } from '../derive/gameReplay'
import { halfStart, inningsOffered } from '../derive/replayPlayer'
import { BAR } from './desktopStage'
import type { Player } from './usePlayer'

const SPEEDS = [0.5, 1, 2, 4]
/** YouTube plays no faster. */
const VIDEO_SPEEDS = [0.5, 1, 1.5, 2]
const HALVES: [Half, string][] = [['top', 'Top'], ['bottom', 'Bot']]

interface Playing { player: Player; frames: readonly ReplayFrame[] }

/** The height of the inning numbers under the bar, which the odds behind it stop above. */
export const INNING_ROW = '0.9rem'

/** The game from end to end, marked where each inning starts. An extra inning is marked only once the
 *  replay is in it. The top notes were marked here before (Dec 24, 2026): a mark could not say what it was,
 *  and a run of them late in a game said that something was coming. */
export function MomentSlider({ player, frames, tall }: Playing & {
  /** Room above and below the line for the odds behind it. */
  tall?: boolean
}) {
  const last = Math.max(0, frames.length - 1)
  const reached = frames[player.frame]?.inning ?? 1
  const marks = useMemo(() => inningsOffered(reached).flatMap(n => {
    const value = frames.findIndex(f => f.inning === n)
    return value < 0 ? [] : [{ value, label: n }]
  }), [frames, reached])
  const half = (f: ReplayFrame, top: string, bottom: string) => `${f.half === 'top' ? top : bottom} ${ordinal(f.inning)}, ${f.outs} out`
  return (
    <Slider
      size="small" min={0} max={last || 1} step={1} value={player.frame} marks={marks} disabled={!frames[player.frame]}
      onChange={(_, v) => { player.pause(); player.jump(v as number) }}
      aria-label="Moment"
      getAriaValueText={v => {
        const m = frames[v]
        return m ? `${half(m, 'Top', 'Bottom')}, ${m.balls}-${m.strikes}` : ''
      }}
      valueLabelDisplay="auto"
      valueLabelFormat={v => (frames[v] ? half(frames[v], 'Top', 'Bot') : '')}
      style={{ '--at': player.frame / (last || 1) } as React.CSSProperties}
      sx={{
        // The coarse-pointer padding MUI adds is matched, or the bar is taller on a phone than drawn here.
        display: 'block', width: '100%', mb: INNING_ROW, py: tall ? '20px' : '10px', color: 'var(--wpbl-accent-fg)',
        // The line the odds cross is a quiet one, or it is read as part of them.
        ...(tall ? { '& .MuiSlider-track': { height: 2, border: 0, bgcolor: 'text.secondary' }, '& .MuiSlider-thumb': { width: 16, height: 16 } } : {}),
        '& .MuiSlider-rail': { bgcolor: 'text.secondary', opacity: 0.45 },
        '& .MuiSlider-mark': { width: tall ? 3 : 4, height: tall ? 10 : 14, borderRadius: 1, bgcolor: 'text.secondary', opacity: 1, transform: 'translate(-50%, -50%)' },
        '& .MuiSlider-markActive': { bgcolor: tall ? 'text.secondary' : 'var(--wpbl-accent-fg)' },
        '& .MuiSlider-markLabel, & .MuiSlider-markLabelActive': { top: '100%', color: 'text.secondary', fontSize: TYPE_SCALE.micro, fontWeight: 700, lineHeight: INNING_ROW, fontVariantNumeric: 'tabular-nums' },
        '@media (pointer: coarse)': { py: tall ? '20px' : '10px', '& .MuiSlider-markLabel': { top: '100%' } },
        // It slides along its thumb, so neither end of the bar pushes it off the screen.
        '& .MuiSlider-valueLabel': { left: '50%', bgcolor: 'text.primary', color: 'background.paper', fontSize: TYPE_SCALE.meta, fontWeight: 700, borderRadius: 1, py: 0.25, px: 0.75, whiteSpace: 'nowrap', transform: 'translate(calc(var(--at) * -100%), -100%) scale(0)', '&::before': { display: 'none' } },
        '& .MuiSlider-valueLabelOpen': { transform: 'translate(calc(var(--at) * -100%), -100%) scale(1)' },
      }}
    />
  )
}

export function StepButtons({ player, frames }: Playing) {
  const { frame, playing, toggle, step } = player
  const f = frames[frame], last = Math.max(0, frames.length - 1)
  const button = (label: string, key: string, icon: React.ReactNode, onClick: () => void, off = false) => (
    <IconButton aria-label={label} title={`${label} (${key})`} onClick={onClick} disabled={!f || off} sx={{ width: 40, height: 40, color: 'text.primary', ...FOCUS_RING }}>{icon}</IconButton>
  )
  return (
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
  )
}

/** The inning, the next top note, the speed and the broadcast. */
export function Settings({ player, frames, stops, video, onVideo }: Playing & {
  /** Where the top notes land; null where the notes are not shown. */
  stops: readonly number[] | null
  /** The league's broadcast is running the replay; null for a game with none timed. */
  video: boolean | null
  onVideo: (on: boolean) => void
}) {
  const { frame, speed, setSpeed, jump } = player
  const f = frames[frame]
  const next = stops?.find(s => s > frame)
  const half = f ? `${f.half} ${f.inning}` : 'top 1'
  return (
    <>
      <FilterSelect ariaLabel="Inning" value={half} active={false} disabled={!f}
        onChange={v => { const [h, n] = v.split(' '); player.pause(); jump(halfStart(frames, Number(n), h as Half)) }}
        options={inningsOffered(f?.inning ?? 1).flatMap(n => HALVES.map(([h, word]) => ({ value: `${h} ${n}`, label: `${word} ${ordinal(n)}` })))} />
      {stops && <Box component="button" type="button" title="Next top note (N)" disabled={next == null}
        onClick={() => { if (next != null) { player.pause(); jump(next) } }}
        sx={{
          font: 'inherit', fontSize: TYPE_SCALE.meta, fontWeight: 700, lineHeight: 1.6, whiteSpace: 'nowrap', px: 1.1, py: 0.35, borderRadius: 999,
          border: '1px solid', borderColor: 'outline', bgcolor: 'transparent', color: 'text.primary', cursor: 'pointer', ...FOCUS_RING,
          '&:disabled': { color: 'text.disabled', borderStyle: 'dotted', borderColor: 'text.disabled', cursor: 'default' },
        }}>Next note</Box>}
      <FilterSelect ariaLabel="Speed" value={String(speed)} active={speed !== 1} onChange={v => setSpeed(Number(v))}
        options={(video ? VIDEO_SPEEDS : SPEEDS).map(s => ({ value: String(s), label: `${s}x` }))} />
      {video != null && <FilterChip active={video} onClick={() => onVideo(!video)}>Broadcast</FilterChip>}
    </>
  )
}

/** The player's bar on a desktop, pinned to the foot of the screen. */
export function ReplayControls({ line, lead, odds, ...props }: Parameters<typeof Settings>[0] & {
  /** One row of the bar's own height, under boxes that fill the window. */
  line?: boolean
  /** Who is ahead, and the line behind the slider that says how it got there. */
  lead?: React.ReactNode
  odds?: React.ReactNode
}) {
  const { player, frames, stops } = props
  useKeys({ player, last: Math.max(0, frames.length - 1), next: stops?.find(s => s > player.frame) })
  return (
    <Box role="group" aria-label="Player" sx={{
      position: 'sticky', bottom: 0, zIndex: 5, bgcolor: 'background.paper',
      border: '1px solid', borderColor: 'outline', borderBottom: 0, borderRadius: '12px 12px 0 0',
      px: { xs: 1.5, md: 2 }, pt: 0.5, pb: 'calc(0.4rem + env(safe-area-inset-bottom, 0px))',
      ...(line && { height: `${BAR}rem`, boxSizing: 'border-box', py: 0, pb: 0, display: 'flex', flexDirection: 'row-reverse', alignItems: 'center', gap: 2 }),
    }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, ...(line && { flex: 1, minWidth: 0 }) }}>
        {lead}
        <Box sx={{ position: 'relative', flex: 1, minWidth: 0, ...(line && { px: '6px' }) }}>
          {odds}
          <MomentSlider player={player} frames={frames} tall={odds != null} />
        </Box>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexWrap: line ? 'nowrap' : 'wrap', columnGap: 1.5, rowGap: 0.5 }}>
        <StepButtons player={player} frames={frames} />
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}><Settings {...props} /></Box>
      </Box>
    </Box>
  )
}

/** Space plays, the arrows step a pitch, Shift and an arrow a play, N goes to the next top note, Home
 *  and End to either end. Caught before the slider, whose own Shift+arrow moves ten. */
export function useKeys(now: { player: Player; last: number; next: number | undefined }) {
  const latest = useRef(now)
  const [path] = useState(() => window.location.pathname)
  useEffect(() => { latest.current = now })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
      // A game open over the replay has its own address, and the keys are its own.
      if (window.location.pathname !== path) return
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
  }, [path])
}
