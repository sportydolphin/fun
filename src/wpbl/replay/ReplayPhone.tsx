import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Box, Drawer, IconButton, Popover, Typography } from '@mui/material'
import { Close, Fullscreen, MoreHoriz } from '@mui/icons-material'
import { useUnits } from '../../UnitsContext'
import type { LiveNote } from '../../league/liveNotes'
import { fmtSpeed, speedUnit } from '../../lib/units'
import { ordinal } from '../../lib/format'
import { TYPE_SCALE } from '../../ui/card'
import { FOCUS_RING, INSET_FOCUS_RING } from '../../ui/interaction'
import { NameText } from '../../ui/NameText'
import { useDark } from '../../ui/useDark'
import { pipTint } from '../LiveGameView'
import { WPBL_TEAMS, wpblAccent, wpblSurface } from '../constants'
import { PlayerPortrait, TeamBadge } from '../ui'
import type { ReplayBatting, ReplayFrame, ReplayPitching } from '../derive/gameReplay'
import { battingText, pitchingShort } from '../derive/replayPlayer'
import { fmtWinPct } from '../derive/winProbability'
import type { WpblTeam } from '../types'
import { Zone, callOf } from './ReplayAtBat'
import { INNING_ROW, MomentSlider, Settings, StepButtons, useKeys } from './ReplayControls'
import { BallReading, foulGround } from './ReplayField'
import { ReplayScore } from './ReplayScore'
import type { Player } from './usePlayer'

/** A phone on its side: wider than a phone's layout, and too short for any other. */
export const SHORT_TOUCH = '(max-height: 500px) and (pointer: coarse)'
/** An upright phone too short for the video and everything under it. */
const SQUAT = '@media (orientation: portrait) and (max-height: 600px)'
const SIDE = '@media (orientation: landscape) and (max-height: 500px)'
/** Height over width from which the field under the video is drawn whole. Beside the zone it is 0.4 of the
 *  width tall, and on a tall phone the rest of the row was empty. */
const TALL = 0.68
/** Over the app's bars (1100) and under a sheet (1200) or a menu (1300). */
const Z = 1150
/** The controls on one line, on a phone on its side. */
const SIDE_CONTROLS = '3.75rem'

/**
 * The replay on a phone: everything about the pitch on one screen, and the same screen without the
 * site around it.
 *
 * ONE TREE, WHATEVER THE SHAPE. The broadcast's iframe starts over if React moves it, so full screen,
 * a phone on its side and the video coming on are all styles on the same boxes, never another tree.
 */
export function ReplayPhone({
  player, frames, stops, frame, shown, shownAt, over, away, home, batting, fielding, players, heightIn, pitches, battingLine, pitchingLine,
  scored, landed, video, onVideo, picture, field, words, notes, odds,
}: {
  player: Player
  frames: readonly ReplayFrame[]
  /** Where the top notes land; null where the notes are not shown. */
  stops: readonly number[] | null
  frame: ReplayFrame | null
  /** The last frame that has finished moving, and its place. */
  shown: ReplayFrame | null
  shownAt: number
  over: boolean
  away: WpblTeam
  home: WpblTeam
  batting: string
  fielding: string
  players: Record<string, string>
  heightIn: number | null
  pitches: readonly ReplayFrame[]
  battingLine: ReplayBatting | null
  pitchingLine: ReplayPitching | null
  /** Runs that came in on the frame on screen. */
  scored: number
  /** The top notes that arrived on the frame on screen. */
  landed: readonly LiveNote[]
  video: boolean | null
  onVideo: (on: boolean) => void
  picture: React.ReactNode
  field: (size: 'whole' | 'small') => React.ReactNode
  /** What just happened, shorter when a note shares the box. */
  words: (size: 'whole' | 'brief', live: boolean) => React.ReactNode
  notes: React.ReactNode
  odds: React.ReactNode
}) {
  const dark = useDark()
  const { units } = useUnits()
  const [full, setFull] = useFullScreen()
  const [line, setLine] = useState(false)
  const [sheet, setSheet] = useState<'notes' | 'play' | null>(null)
  const [large, setLarge] = useState(false)
  const zoneButton = useRef<HTMLButtonElement>(null)
  const details = useRef<HTMLOListElement>(null)
  // The newest pitch in view, in a list longer than its room.
  useEffect(() => { if (large && details.current) details.current.scrollTop = details.current.scrollHeight }, [large, pitches.length])
  const closeZone = useCallback(() => { setLarge(false); zoneButton.current?.focus() }, [])
  // On the way down, so the Escape that closes this is spent before full screen hears it.
  useEffect(() => {
    if (!large) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (e.target instanceof Element && e.target.closest('.MuiModal-root'))) return
      e.preventDefault()
      closeZone()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [large, closeZone])
  const [more, setMore] = useState<HTMLElement | null>(null)
  const root = useRef<HTMLDivElement>(null), videoBox = useRef<HTMLDivElement>(null), eventBox = useRef<HTMLDivElement>(null)
  /** What the video leaves free for a sheet, or null with none on screen. */
  const [room, setRoom] = useState<{ side: 'right' | 'bottom'; px: number } | null>(null)
  useAwake(player.playing)
  useKeys({ player, last: Math.max(0, frames.length - 1), next: stops?.find(s => s > player.frame) })

  const on = video === true
  /** The room under the video fits a field at the screen's width: a tall phone in full screen. */
  const fieldBox = useRef<HTMLDivElement>(null)
  const [tall, setTall] = useState(false)
  useLayoutEffect(() => {
    const el = fieldBox.current
    if (!el || !on || !full || typeof ResizeObserver === 'undefined') { setTall(false); return }
    // The row is what the fixed rows leave, so what is drawn in it cannot change its size and flip this back.
    const measure = () => setTall(!window.matchMedia(SIDE.replace('@media ', '')).matches && el.clientHeight >= el.clientWidth * TALL)
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [on, full])
  /** The small field with the zone beside it, rather than the zone in the corner of a whole one. */
  const beside = on && !tall
  // NOTHING IS EVER DRAWN OVER THE VIDEO, a sheet included: it gets the room beside or under it.
  const openSheet = (which: 'notes' | 'play') => {
    player.pause()
    const measure = () => {
      const v = on ? videoBox.current?.getBoundingClientRect() : null
      if (!v || v.bottom <= 0 || v.top >= window.innerHeight) return null
      return v.right < window.innerWidth * 0.8
        ? { side: 'right' as const, px: window.innerWidth - v.right }
        : { side: 'bottom' as const, px: window.innerHeight - v.bottom }
    }
    let free = measure()
    if (free?.side === 'bottom' && free.px < 280) {
      root.current?.scrollIntoView({ block: 'start' })
      free = measure()
    }
    setRoom(free)
    setSheet(which)
  }
  // Both were placed for the shape the phone had.
  useEffect(() => {
    if (!sheet && !more) return
    const width = window.innerWidth
    const onResize = () => { if (window.innerWidth !== width) { setSheet(null); setMore(null) } }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [sheet, more])
  /** The play is longer than its box: about one in fifty, nearly all of them a long RetroWPBL quote. */
  const wordsBox = useRef<HTMLDivElement>(null)
  const [long, setLong] = useState(false)
  const isPlay = shown?.words != null || shown?.scorer != null
  const quoteLeftOut = landed.length > 0 && shown?.scorer != null
  useLayoutEffect(() => {
    const el = wordsBox.current
    if (!el) return
    const measure = () => setLong(isPlay && (quoteLeftOut || el.scrollHeight > el.clientHeight + 1))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [shown?.index, isPlay, quoteLeftOut, landed.length])
  const speedOf = (f: ReplayFrame) => (f.pitch?.speed != null ? fmtSpeed(f.pitch.speed, units) : null)
  const zone = { pitches, heightIn, dark, newest: frame?.pitch ? frame.index : null, frame: 'close' } as const
  const small = (
    <Box component="button" type="button" ref={zoneButton} aria-label="Strike zone" aria-expanded={large} onClick={() => setLarge(true)}
      sx={{ display: 'block', width: '100%', p: 0, border: 0, bgcolor: 'transparent', color: 'inherit', cursor: 'pointer', ...FOCUS_RING }}>
      <Zone {...zone} pin />
    </Box>
  )
  const iconButton = { width: 40, height: 40, color: 'text.primary', ...FOCUS_RING } as const

  return (
    <Box ref={root} data-replay-phone={full ? 'full' : 'page'} sx={{
      display: 'grid', bgcolor: 'background.paper', color: 'text.primary',
      gridTemplateColumns: 'minmax(0, 1fr)',
      gridTemplateRows: full ? `auto auto minmax(0, 1fr) auto auto auto auto` : undefined,
      gridTemplateAreas: '"strip" "video" "field" "who" "event" "pitches" "controls"',
      ...(full ? {
        position: 'fixed', inset: 0, zIndex: Z, height: '100dvh', overflow: 'hidden',
        pt: 'env(safe-area-inset-top, 0px)', pl: 'env(safe-area-inset-left, 0px)', pr: 'env(safe-area-inset-right, 0px)',
      } : { position: 'relative', border: '1px solid', borderColor: 'outline', borderRadius: 2 }),
      [SIDE]: {
        height: '100dvh', overflow: 'hidden',
        gridTemplateColumns: on
          ? `minmax(0, calc((100dvh - ${SIDE_CONTROLS}) * 16 / 9)) minmax(17.5rem, 1fr)`
          : `minmax(0, calc((100dvh - ${SIDE_CONTROLS}) * 1.13)) minmax(0, 1fr)`,
        gridTemplateRows: on ? `auto auto minmax(0, 1fr) auto ${SIDE_CONTROLS}` : `auto auto minmax(0, 1fr) auto ${SIDE_CONTROLS}`,
        gridTemplateAreas: on
          ? '"video strip" "video who" "video field" "video event" "controls controls"'
          : '"field strip" "field who" "field event" "field pitches" "controls controls"',
      },
    }}>
      <Box sx={{ gridArea: 'strip', position: 'relative', display: 'flex', alignItems: 'center', gap: 1, pl: 1.25, pr: 0.25, minHeight: '2.75rem', borderBottom: '1px solid', borderColor: 'divider',
        // Two scores of ten and a full count, in the column beside the video.
        ...(on ? { [SIDE]: { gap: 0.5, pl: 1, '& [data-score]': { fontSize: TYPE_SCALE.title }, '& [data-count]': { gap: 0.75 } } } : {}) }}>
        <Box component="button" type="button" aria-expanded={line} aria-label="Line score" onClick={() => setLine(!line)} sx={{
          display: 'flex', alignItems: 'center', gap: 1, p: 0, py: 0.5, border: 0, bgcolor: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer', ...FOCUS_RING,
        }}>
          {([['away', away], ['home', home]] as const).map(([side, team]) => (
            <Box key={side} component="span" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <TeamBadge team={team} size={24} />
              <Box component="span" data-score={side} sx={{ fontSize: TYPE_SCALE.page, fontWeight: 800, lineHeight: 1, fontVariantNumeric: 'tabular-nums', minWidth: '1.1rem', textAlign: 'left' }}>{shown?.[side] ?? ''}</Box>
            </Box>
          ))}
        </Box>
        <Box data-count sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1.25, fontSize: TYPE_SCALE.body, fontWeight: 800, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
          {shown && (over ? <span>Final</span> : (
            <>
              <span role="img" aria-label={`${shown.half === 'top' ? 'Top' : 'Bottom'} ${ordinal(shown.inning)}`}>{shown.half === 'top' ? '▲' : '▼'}{shown.inning}</span>
              <span role="img" aria-label={`${shown.balls} balls, ${shown.strikes} strikes`}>{Math.min(shown.balls, 3)}-{Math.min(shown.strikes, 2)}</span>
              <Box component="span" role="img" aria-label={`${shown.outs} out`} sx={{ display: 'flex', gap: '3px' }}>
                {[0, 1, 2].map(i => (
                  <Box key={i} component="span" sx={{ width: 10, height: 10, borderRadius: '50%', border: '1.5px solid', borderColor: i < shown.outs ? pipTint('out', dark) : 'outline', bgcolor: i < shown.outs ? pipTint('out', dark) : 'transparent' }} />
                ))}
              </Box>
            </>
          ))}
        </Box>
        <IconButton aria-label={full ? 'Close full screen' : 'Full screen'} onClick={() => setFull(!full)} sx={iconButton}>{full ? <Close /> : <Fullscreen />}</IconButton>
      </Box>

      {line && (
        <Box sx={{ gridArea: 'field', alignSelf: 'start', zIndex: 6, px: 1.25, py: 0.75, bgcolor: 'background.paper', borderBottom: '1px solid', borderColor: 'outline', overflowX: 'auto' }}>
          <ReplayScore frames={shown ? frames : []} at={shownAt} away={away} home={home} over={over} />
        </Box>
      )}

      <Box ref={videoBox} sx={{ gridArea: 'video', minHeight: 0, display: on ? 'block' : 'none', [SIDE]: { display: on ? 'flex' : 'none', alignItems: 'center', bgcolor: '#000' }, '& > *': { width: '100%' } }}>{picture}</Box>

      {/* The zone and the pitch go in the foul corners of a field that has the width, and beside a small one. */}
      <Box ref={fieldBox} data-field={beside ? 'small' : 'whole'} sx={{
        gridArea: 'field', position: 'relative', minHeight: 0, minWidth: 0, bgcolor: foulGround(dark), containerType: full ? 'size' : 'inline-size', overflow: 'hidden',
        ...(full ? {} : { aspectRatio: on ? '375 / 172' : '480 / 424' }),
        [SIDE]: { containerType: 'size', aspectRatio: 'auto' },
      }}>
        <Box sx={{
          // A long name at the plate reaches the pitches in the corner, and the bar underneath has it.
          ...(on ? { '& [data-batter]': { display: 'none' } } : {}),
          position: 'absolute', top: '50%', left: beside ? 0 : '50%', transform: beside ? 'translateY(-50%)' : 'translate(-50%, -50%)',
          width: beside ? '45cqw' : '100cqw',
          ...(full ? { width: beside ? 'min(45cqw, 100cqh * 480 / 424)' : 'min(100cqw, 100cqh * 480 / 424)' } : {}),
          [SIDE]: { width: 'min(100cqw, 100cqh * 480 / 424)', display: on ? 'none' : 'block' },
        }}>
          {field(beside ? 'small' : 'whole')}
        </Box>
        {!beside && (
          <>
            <Box sx={{ position: 'absolute', left: '0.6rem', bottom: '0.6rem', // Under the third baseman's name: four pitches, and the rest scroll.
              ...(on ? { maxHeight: '30cqh', display: 'flex', flexDirection: 'column', gap: 0.25 } : {}) }}>
              {on && <Pitches pitches={pitches} speedOf={speedOf} dark={dark} down />}
              <Box sx={{ flexShrink: 0 }}><BallReading frame={shown} /></Box>
            </Box>
            {/* Under the first baseman's name too, where the row is shorter than without the video. */}
            <Box sx={{ position: 'absolute', right: '0.25rem', bottom: '0.25rem', width: on ? 'min(26%, max(25cqh, 4.9rem))' : '26%' }}>{small}</Box>
          </>
        )}
        {beside && (
          <Box sx={{ position: 'absolute', top: 0, bottom: 0, right: 0, width: '55cqw', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.25, px: 1, [SIDE]: { width: '100%' } }}>
            <Box sx={{ flexShrink: 0, width: full ? 'min(52%, 86cqh)' : '46%', [SIDE]: { width: 'min(50%, 86cqh)' } }}>{small}</Box>
            <Box sx={{ minWidth: '4.6rem', maxHeight: '100%', display: 'flex', flexDirection: 'column', gap: 0.25 }}>
              <Pitches pitches={pitches} speedOf={speedOf} dark={dark} down />
              <Box sx={{ flexShrink: 0 }}><BallReading frame={shown} /></Box>
            </Box>
          </Box>
        )}
      </Box>

      {/* Over the field, or over everything beside or under the video. Out of the flow, so opening it moves nothing. */}
      {large && (
        <Box role="region" aria-label="Strike zone" sx={{
          position: 'absolute', inset: 0, zIndex: 6, gridArea: on ? 'field / field / pitches / pitches' : 'field', bgcolor: 'background.paper',
          borderBottom: '1px solid', borderColor: 'divider', display: 'flex', gap: 1, p: 1, minHeight: 0,
          [SIDE]: { gridArea: on ? 'strip / strip / event / event' : 'field', ...(on ? { flexDirection: 'column' } : {}) },
        }}>
          <Box sx={{ flex: '1 1 0', minWidth: 0, minHeight: 0 }}><Zone {...zone} fill /></Box>
          <Box component="ol" ref={details} aria-label="Pitch details" sx={{
            m: 0, p: 0, pt: '2.4rem', flexShrink: 0, minWidth: '7rem', maxWidth: '40%', overflowY: 'auto', listStyle: 'none', fontSize: TYPE_SCALE.meta, lineHeight: 1.35, fontVariantNumeric: 'tabular-nums',
            [SIDE]: on ? { pt: 0, maxWidth: '100%', maxHeight: '45%', display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 1 } : {},
          }}>
            {pitches.map((f, i) => {
              const c = callOf(f.pitch!.description, dark), speed = speedOf(f)
              return (
                <Box component="li" key={f.index} sx={{ mb: 0.5 }}>
                  {i + 1} <Box component="span" sx={{ fontWeight: 800, color: c.color }}>{c.label}</Box>
                  {(f.pitch!.type || speed) && <Box sx={{ color: 'text.secondary' }}>{[f.pitch!.type, speed && `${speed} ${speedUnit(units)}`].filter(Boolean).join(' ')}</Box>}
                </Box>
              )
            })}
          </Box>
          <IconButton aria-label="Close strike zone" autoFocus onClick={closeZone} sx={{ ...iconButton, position: 'absolute', top: 0, right: 0 }}><Close /></IconButton>
        </Box>
      )}

      <Box sx={{ gridArea: 'who', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) fit-content(50%)', gap: 1.25, px: 1.25, py: 0.5, borderTop: '1px solid', borderColor: 'divider', minHeight: '2.9rem',
        background: `linear-gradient(90deg, ${wpblSurface(batting, dark)} 25%, ${wpblSurface(fielding, dark)} 75%)`, [SIDE]: { borderTop: 0, ...(on ? { '& [data-face]': { display: 'none' } } : {}) },
        ...(on && full ? { [SQUAT]: { minHeight: 0, py: 0.25, '& [data-line], & [data-face]': { display: 'none' } } } : {}) }}>
        <Person label="At bat" team={batting} name={frame?.batter ? players[frame.batter] ?? frame.batter : null} line={battingText(battingLine)} />
        <Person label="Pitching" team={fielding} name={frame?.pitcher ? players[frame.pitcher] ?? frame.pitcher : null} line={pitchingShort(pitchingLine)} right />
      </Box>

      {/* One height, whatever is in it, so nothing under it moves. A long quote scrolls. */}
      <Box ref={eventBox} sx={{ gridArea: 'event', height: '5.9rem', overflow: 'hidden', display: 'flex', flexDirection: 'column', borderTop: '1px solid', borderColor: 'divider',
        // A run is the one thing that lights the box up.
        ...(scored > 0 ? { background: `linear-gradient(90deg, ${wpblSurface(batting, dark)}, transparent)` } : {}), [SIDE]: { height: on ? '5.9rem' : 'auto', minHeight: 0, ...(on ? { '& [data-last-play]': { display: 'none' }, '& [data-play]': { fontSize: TYPE_SCALE.body } } : {}) } }}>
        <Box key={shown?.index} ref={wordsBox} sx={{
          flex: '0 1 auto', minHeight: 0, overflow: 'hidden', display: 'flex', alignItems: 'flex-start', '& > :first-of-type': { flex: 1, minWidth: 0 },
          ...(long ? { maskImage: 'linear-gradient(#000 calc(100% - 1rem), transparent)' } : {}),
          // styles.css stops it for a reader who asked for less motion.
          '@keyframes replay-event': { from: { transform: 'translateY(6px)' }, to: { transform: 'none' } }, animation: 'replay-event 180ms ease-out',
        }}>
          {words(landed.length > 0 ? 'brief' : 'whole', true)}
          <Box sx={{ flexShrink: 0, mt: 0.9, mr: 1.25, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 0.5 }}>
          {scored > 0 && (
            <Box data-scored sx={{
              px: 1, borderRadius: 999, fontSize: TYPE_SCALE.meta, fontWeight: 800, lineHeight: 1.7, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
              bgcolor: wpblAccent(batting, dark), color: dark ? '#111317' : '#ffffff',
              // Beside the video the words need the width.
              ...(on ? { [SIDE]: { display: 'none' } } : {}),
            }}>{scored} {scored === 1 ? 'run' : 'runs'}</Box>
          )}
          {long && (
            <Box component="button" type="button" onClick={() => openSheet('play')} sx={{
              px: 1, py: 0, borderRadius: 999, border: '1px solid', borderColor: 'outline', bgcolor: 'background.paper', color: 'text.primary', font: 'inherit', fontSize: TYPE_SCALE.meta, fontWeight: 700, lineHeight: 1.7, whiteSpace: 'nowrap', cursor: 'pointer',
              // The size of a thumb, not of its word.
              position: 'relative', '&::after': { content: '""', position: 'absolute', inset: '-8px' }, ...FOCUS_RING,
            }}>Full play</Box>
          )}
          </Box>
        </Box>
        {landed.length > 0 && (
          <Box component="button" type="button" data-landed onClick={() => openSheet('notes')} sx={{
            display: 'block', width: '100%', flexShrink: 0, textAlign: 'left', px: 1.25, py: 0.4, border: 0, font: 'inherit', color: 'text.primary', cursor: 'pointer',
            bgcolor: 'action.selected', boxShadow: 'inset 3px 0 0 var(--wpbl-accent-fg)', ...INSET_FOCUS_RING,
          }}>
            <Box component="span" sx={{ display: 'block', fontSize: TYPE_SCALE.meta, fontWeight: 700, lineHeight: 1.35 }}>{landed[0].text}{landed.length > 1 && ` +${landed.length - 1}`}</Box>
          </Box>
        )}
      </Box>

      {!on && <Pitches pitches={pitches} speedOf={speedOf} dark={dark} />}

      <Box role="group" aria-label="Player" sx={{
        gridArea: 'controls', bgcolor: 'background.paper', borderTop: '1px solid', borderColor: 'outline', px: 1, pb: full ? 'env(safe-area-inset-bottom, 0px)' : 0,
        ...(full ? {} : { position: 'sticky', bottom: 'var(--replay-foot, 0px)', zIndex: 5, borderRadius: '0 0 7px 7px' }),
        [SIDE]: { display: 'flex', flexDirection: 'row-reverse', alignItems: 'center', gap: 1 },
      }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, [SIDE]: { flex: 1, minWidth: 0 } }}>
          <Lead frame={shown} away={away} home={home} />
          <Box sx={{ position: 'relative', flex: 1, minWidth: 0, px: '6px',
            // On its side the video is right above the bar, and nothing goes over it.
            ...(on ? { [SIDE]: { '& .MuiSlider-valueLabel': { display: 'none' } } } : {}) }}>
            <OddsLine away={away.id} home={home.id} frames={frames} upTo={shown ? shownAt : -1} />
            <MomentSlider player={player} frames={frames} tall />
          </Box>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          {stops ? <Box component="button" type="button" onClick={() => openSheet('notes')} sx={{
            minWidth: 48, height: 40, p: 0, border: 0, bgcolor: 'transparent', color: 'text.primary', font: 'inherit', fontSize: TYPE_SCALE.meta, fontWeight: 700, cursor: 'pointer', ...FOCUS_RING,
          }}>Notes</Box> : <Box sx={{ width: 48 }} />}
          <StepButtons player={player} frames={frames} />
          <IconButton aria-label="More" aria-haspopup="dialog" onClick={e => setMore(e.currentTarget)} sx={{ ...iconButton, width: 48 }}><MoreHoriz /></IconButton>
        </Box>
      </Box>

      <Popover open={more != null} anchorEl={on ? eventBox.current : more} onClose={() => setMore(null)} anchorOrigin={{ vertical: on ? 'bottom' : 'top', horizontal: 'right' }} marginThreshold={0} transformOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': 'Playback', sx: { p: 1.25, border: '1px solid', borderColor: 'outline', display: 'flex', flexWrap: 'wrap', gap: 0.75, maxWidth: on ? eventBox.current?.clientWidth : 'calc(100vw - 1rem)' } } }}>
        <Settings player={player} frames={frames} stops={stops} video={video} onVideo={onVideo} />
      </Popover>
      <Drawer anchor={room?.side ?? 'bottom'} open={sheet != null} onClose={() => setSheet(null)}
        slotProps={{
          ...(room ? { backdrop: { sx: { bgcolor: 'transparent' } } } : {}),
          paper: { role: 'dialog', 'aria-label': sheet === 'play' ? 'Full play' : 'Notes', sx: {
            border: '1px solid', borderColor: 'outline', pb: 'calc(env(safe-area-inset-bottom, 0px) + 12px)',
            ...(room?.side === 'right' ? { width: room.px } : { maxHeight: room ? room.px : '80dvh', borderBottom: 0, ...(room ? {} : { borderTopLeftRadius: 16, borderTopRightRadius: 16 }) }),
          } },
        }}>
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', px: 0.5 }}>
          <IconButton aria-label="Close" onClick={() => setSheet(null)} sx={iconButton}><Close /></IconButton>
        </Box>
        {sheet === 'play' ? words('whole', false) : <>{notes}<Box sx={{ p: 1.5 }}>{odds}</Box></>}
      </Drawer>
    </Box>
  )
}

function Person({ label, team, name, line, right }: { label: string; team: string; name: string | null; line: string; right?: boolean }) {
  const dark = useDark()
  return (
    <Box role="group" aria-label={label} sx={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 1, flexDirection: right ? 'row-reverse' : 'row', textAlign: right ? 'right' : 'left' }}>
      {name && <Box data-face sx={{ flexShrink: 0 }}><PlayerPortrait name={name} teamId={team} size={36} /></Box>}
      <Box sx={{ flex: 1, minWidth: 0 }}>
      {name && <NameText name={name} sx={{ fontSize: TYPE_SCALE.body, fontWeight: 800, lineHeight: 1.3, color: wpblAccent(team, dark) }} />}
      {name && <Typography noWrap data-line sx={{ fontSize: TYPE_SCALE.meta, lineHeight: 1.3, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{line}</Typography>}
      </Box>
    </Box>
  )
}

/** The at-bat on one line, its newest pitch always in view. */
function Pitches({ pitches, speedOf, dark, down }: {
  pitches: readonly ReplayFrame[]; speedOf: (f: ReplayFrame) => string | null; dark: boolean
  /** One to a line, beside the zone. */
  down?: boolean
}) {
  const row = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const el = row.current
    if (el) { el.scrollLeft = el.scrollWidth; el.scrollTop = el.scrollHeight }
  }, [pitches.length])
  return (
    <Box component="ol" ref={row} aria-label="Pitches" sx={{
      m: 0, listStyle: 'none', display: 'flex', scrollbarWidth: 'none', fontSize: TYPE_SCALE.meta, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
      ...(down ? { p: 0, minHeight: 0, flexDirection: 'column', gap: '3px', overflowY: 'auto', '& > li': { flexShrink: 0 } }
        : { gridArea: 'pitches', px: 1, py: 0, height: '1.9rem', alignItems: 'center', gap: 0.6, overflowX: 'auto' }),
    }}>
      {pitches.map((f, i) => {
        const call = callOf(f.pitch!.description, dark), speed = speedOf(f)
        return (
          <Box component="li" key={f.index} aria-label={[`${i + 1}`, call.label, f.pitch!.type, speed].filter(Boolean).join(', ')}>
            <Box component="span" sx={{
              display: 'inline-block', width: '1.15rem', borderRadius: 999, textAlign: 'center', fontWeight: 800, lineHeight: '1.15rem', fontSize: TYPE_SCALE.micro, bgcolor: call.color, color: dark ? '#111317' : '#ffffff',
            }}>{i + 1}</Box>{' '}
            <Box component="span" sx={{ fontWeight: 800, color: call.color }}>{f.pitch!.description}</Box>{speed && ` ${speed}`}
          </Box>
        )
      })}
    </Box>
  )
}

/** Who is likelier to win, beside the line that says how it got there. */
function Lead({ frame, away, home }: { frame: ReplayFrame | null; away: WpblTeam; home: WpblTeam }) {
  const p = frame?.homeWin ?? null
  const dark = useDark()
  const team = p == null ? null : p >= 0.5 ? home : away
  return (
    <Box role="group" aria-label="Win probability" sx={{ width: '2.6rem', flexShrink: 0, fontSize: TYPE_SCALE.meta, fontWeight: 800, lineHeight: 1.25, fontVariantNumeric: 'tabular-nums', color: team ? wpblAccent(team.id, dark) : undefined }}>
      {team && <><Box>{WPBL_TEAMS[team.id]?.abbr ?? team.abbr}</Box><Box>{fmtWinPct(Math.max(p!, 1 - p!))}</Box></>}
    </Box>
  )
}

/** The home team's chance, up to the moment on screen and never past it: the slider's own line is 50%. */
function OddsLine({ away, home, frames, upTo }: { away: string; home: string; frames: readonly ReplayFrame[]; upTo: number }) {
  const dark = useDark()
  const id = useId()
  const points = useMemo(() => {
    const last = Math.max(1, frames.length - 1)
    return frames.slice(0, upTo + 1).flatMap((f, i) => (f.homeWin == null ? [] : [`${(i / last * 100).toFixed(2)} ${((1 - f.homeWin) * 100).toFixed(1)}`]))
  }, [frames, upTo])
  return (
    <Box component="svg" aria-hidden data-odds viewBox="0 0 100 100" preserveAspectRatio="none" sx={{ position: 'absolute', top: '4px', left: '6px', width: 'calc(100% - 12px)', height: `calc(100% - 8px - ${INNING_ROW})`, overflow: 'visible', pointerEvents: 'none' }}>
      {/* Each side of 50% in the color of the team ahead there. */}
      {points.length > 0 && ([[home, 0], [away, 50]] as const).map(([team, y]) => (
        <g key={y} clipPath={`url(#${id}${y})`}>
          <clipPath id={`${id}${y}`}><rect x={-1} y={y} width={102} height={50} /></clipPath>
          <path d={`M${points[0].split(' ')[0]} 50 L${points.join(' L')} L${points[points.length - 1].split(' ')[0]} 50 Z`} fill={wpblAccent(team, dark)} fillOpacity={0.35} />
          <path data-line d={`M${points.join(' L')}`} fill="none" stroke={wpblAccent(team, dark)} strokeWidth={1.75} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </g>
      ))}
    </Box>
  )
}

/**
 * Full screen, closed by its button, Escape, or the phone's own Back.
 *
 * TWO WAYS, because an iPhone lets only a video fill the screen. Where the browser can do it, its own
 * full screen has a Back of its own. Elsewhere the replay covers the page and a history entry gives
 * Back something to close.
 */
function useFullScreen(): [boolean, (on: boolean) => void] {
  const [full, setFull] = useState(false)
  const pushed = useRef(false)
  useEffect(() => {
    if (!full) return
    const root = document.documentElement, was = root.style.overflow
    root.style.overflow = 'hidden'
    const onChange = () => { if (!document.fullscreenElement) setFull(false) }
    const onPop = () => { pushed.current = false; setFull(false) }
    const onKey = (e: KeyboardEvent) => {
      // A menu or a sheet over it takes the key first.
      if (e.key !== 'Escape' || e.defaultPrevented || (e.target instanceof Element && e.target.closest('.MuiModal-root'))) return
      if (pushed.current) window.history.back()
      else setFull(false)
    }
    document.addEventListener('fullscreenchange', onChange)
    window.addEventListener('popstate', onPop)
    window.addEventListener('keydown', onKey)
    return () => {
      root.style.overflow = was
      document.removeEventListener('fullscreenchange', onChange)
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('keydown', onKey)
    }
  }, [full])
  // Gone from the page with it still on: the site must not stay full screen around another page.
  useEffect(() => () => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}) }, [])
  const cover = () => {
    window.history.pushState({ ...window.history.state, replayFull: true }, '')
    pushed.current = true
    setFull(true)
  }
  const set = (on: boolean) => {
    if (on) {
      const root = document.documentElement
      if (root.requestFullscreen && document.fullscreenEnabled) root.requestFullscreen({ navigationUI: 'hide' }).then(() => setFull(true), cover)
      else cover()
    } else if (document.fullscreenElement) void document.exitFullscreen()
    else if (pushed.current) window.history.back()
    else setFull(false)
  }
  return [full, set]
}

/** The screen stays on while the replay plays: nobody touches it for a whole half inning. */
function useAwake(playing: boolean) {
  useEffect(() => {
    if (!playing || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null, gone = false
    // Refused on a low battery, which is the phone's call. Dropped by the browser when the tab is hidden.
    const ask = () => {
      if (document.visibilityState !== 'visible') return
      navigator.wakeLock.request('screen').then(l => { if (gone) void l.release(); else lock = l }, () => {})
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', ask)
      void lock?.release()
    }
  }, [playing])
}
