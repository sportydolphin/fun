import { Box, Typography } from '@mui/material'
import { useUnits } from '../../UnitsContext'
import { fmtSpeed, speedUnit } from '../../lib/units'
import { ordinal } from '../../lib/format'
import { NameText } from '../../ui/NameText'
import { TYPE_SCALE } from '../../ui/card'
import { typePx } from '../../ui/scale'
import { useDark } from '../../ui/useDark'
import { Pips, pipTint } from '../LiveGameView'
import { WPBL_TEAMS, wpblAccent } from '../constants'
import { PITCH_CALLS } from '../pitchCalls'
import { PlayerPortrait } from '../ui'
import type { ReplayBatting, ReplayFrame, ReplayPitching } from '../derive/gameReplay'
import { battingText, pitchingText } from '../derive/replayPlayer'
import { PLATE_HALF, strikeZone } from '../zoneGeometry'

/** Lines of the pitch list the card always has room for; a longer at-bat grows it. */
const PITCH_ROWS = 7

export const callOf = (letter: string, dark: boolean) => {
  const c = PITCH_CALLS[letter]
  return { label: c?.label ?? letter, color: c ? (dark ? c.dark : c.light) : dark ? '#e5e7eb' : '#374151' }
}

/** Who is up and who is pitching, the count, and each pitch of the at-bat as it arrives. */
export function ReplayAtBat({ frame, shown, pitches, players, heightIn, batting, pitching, battingTeam, fieldingTeam }: {
  /** Whose at-bat it is; null while the game loads. */
  frame: ReplayFrame | null
  /** The last frame that has finished moving: the count and the outs are its. */
  shown: ReplayFrame | null
  pitches: readonly ReplayFrame[]
  players: Record<string, string>
  heightIn: number | null
  batting: ReplayBatting | null
  pitching: ReplayPitching | null
  battingTeam: string
  fieldingTeam: string
}) {
  const dark = useDark()
  const { units } = useUnits()
  const name = (id: string | null | undefined) => (id ? players[id] ?? id : null)
  return (
    <>
      <Box sx={{ px: 1.5, py: 1, bgcolor: 'action.hover', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.5 }}>
        <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 800, whiteSpace: 'nowrap', minHeight: '1.2rem' }}>
          {shown && `${shown.half === 'top' ? '▲ Top' : '▼ Bot'} ${ordinal(shown.inning)}`}
        </Typography>
        <Box sx={{ display: 'flex', gap: 1.5 }}>
          <Pips label="Balls" unit="ball" filled={Math.min(shown?.balls ?? 0, 3)} of={3} tint={pipTint('ball', dark)} />
          <Pips label="Strikes" unit="strike" filled={Math.min(shown?.strikes ?? 0, 2)} of={2} tint={pipTint('strike', dark)} />
          <Pips label="Outs" unit="out" filled={shown?.outs ?? 0} of={3} tint={pipTint('out', dark)} />
        </Box>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 1.5, px: 1.5, pt: 1.25 }}>
        <Person label="At bat" team={battingTeam} name={name(frame?.batter)} line={battingText(batting)} />
        <Person label="Pitching" team={fieldingTeam} name={name(frame?.pitcher)} line={pitchingText(pitching)} />
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 8.5rem) minmax(0, 1fr)', sm: 'minmax(0, 13rem) minmax(0, 1fr)' }, gap: { xs: 1, sm: 2 }, px: 1.5, py: 1.25 }}>
        <Zone pitches={pitches} heightIn={heightIn} dark={dark} newest={frame?.pitch ? frame.index : null} />
        <Box component="ol" aria-label="Pitches" sx={{ m: 0, p: 0, listStyle: 'none', minHeight: `${PITCH_ROWS * 1.6}rem`, fontSize: TYPE_SCALE.body, lineHeight: '1.6rem' }}>
          {pitches.map((f, i) => {
            const p = f.pitch!, call = callOf(p.description, dark)
            const reading = [p.type, p.speed != null && `${fmtSpeed(p.speed, units)} ${speedUnit(units)}`].filter(Boolean).join(' ')
            return (
              <Box component="li" key={f.index} sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                <Box component="span" sx={{ width: '1.1rem', flexShrink: 0, textAlign: 'right', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{i + 1}</Box>
                <Box component="span" sx={{ fontWeight: 700, color: call.color }}>{call.label}</Box>
                {/* Under the call where the two do not fit on a line, not under the number. */}
                {reading && <Box component="span" sx={{ ml: { xs: '1.7rem', sm: 0 }, width: { xs: '100%', sm: 'auto' }, mt: { xs: '-0.45rem', sm: 0 }, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{reading}</Box>}
              </Box>
            )
          })}
        </Box>
      </Box>
    </>
  )
}

function Person({ label, team, name, line }: { label: string; team: string; name: string | null; line: string }) {
  const dark = useDark()
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ mb: 0.5, fontSize: TYPE_SCALE.micro, fontWeight: 800, letterSpacing: typePx(0.6), textTransform: 'uppercase', color: 'text.secondary' }}>
        {label}{team && ` · ${WPBL_TEAMS[team]?.abbr ?? team}`}
      </Typography>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', minHeight: 40 }}>
        {name && <PlayerPortrait name={name} teamId={team} size={36} />}
        {name && <NameText name={name} sx={{ minWidth: 0, fontSize: { xs: TYPE_SCALE.body, sm: TYPE_SCALE.title }, fontWeight: 800, color: wpblAccent(team, dark) }} />}
      </Box>
      {/* Two lines reserved: a long pitching line wraps on a phone, and the zone must not move. */}
      <Typography sx={{ mt: 0.5, fontSize: TYPE_SCALE.meta, color: 'text.secondary', fontVariantNumeric: 'tabular-nums', lineHeight: 1.4, minHeight: '2.8em' }}>
        {name && line}
      </Typography>
    </Box>
  )
}

// This batter's zone from the catcher's side, in feet. A FIXED FRAME, unlike the play-by-play's
// PitchZone, which is cropped to a finished at-bat: here the pitches arrive one at a time, and a box
// that resized on each would jump. It widens only for a pitch outside it.
const FRAMES = {
  wide: { side: 2.2, bottom: -0.45, top: 4.5, r: 0.24, font: 0.32 },
  // On a phone, close around the zone and with no plate, or the zone is a third of a 100px drawing.
  close: { side: 1.4, bottom: 0.85, top: 4.05, r: 0.18, font: 0.25 },
} as const

export function Zone({ pitches, heightIn, dark, newest, frame = 'wide', pin, fill }: {
  pitches: readonly ReplayFrame[]; heightIn: number | null; dark: boolean; newest: number | null
  frame?: keyof typeof FRAMES
  /** A pitch past the frame sits on its edge, rather than the frame growing to hold it. */
  pin?: boolean
  /** Take the parent's height as well as its width. */
  fill?: boolean
}) {
  const zone = strikeZone(heightIn)
  const { side, bottom, top, r: R, font } = FRAMES[frame]
  const keep = (v: number, lo: number, hi: number) => (pin ? Math.min(hi - R, Math.max(lo + R, v)) : v)
  const dots = pitches.flatMap((f, i) => (f.pitch!.px != null && f.pitch!.pz != null
    ? [{ n: i + 1, key: f.index, x: keep(f.pitch!.px, -side, side), y: keep(f.pitch!.pz, bottom, top), color: callOf(f.pitch!.description, dark).color }] : []))
  const x0 = Math.min(-side, ...dots.map(d => d.x - R)), x1 = Math.max(side, ...dots.map(d => d.x + R))
  const y0 = Math.min(bottom, ...dots.map(d => d.y - R)), y1 = Math.max(top, ...dots.map(d => d.y + R))
  const third = (i: number) => ({ x: -zone.half + 2 * zone.half * i / 3, y: -zone.top + (zone.top - zone.bottom) * i / 3 })
  return (
    <Box component="svg" role="img" aria-label={`Pitch locations, catcher's view: ${dots.length} of ${pitches.length}`}
      viewBox={`${x0} ${-y1} ${x1 - x0} ${y1 - y0}`}
      sx={{
        width: '100%', ...(fill ? { height: '100%' } : { aspectRatio: `${2 * side} / ${top - bottom}` }), display: 'block', color: 'text.primary',
        // styles.css stops it for a reader who asked for less motion.
        '@keyframes replay-pitch': { from: { transform: 'scale(2.4)', opacity: 0 }, to: { transform: 'scale(1)', opacity: 1 } },
        '& .newest': { transformBox: 'fill-box', transformOrigin: 'center', animation: 'replay-pitch 260ms ease-out' },
      }}>
      {frame === 'wide' && <polygon points={`${-PLATE_HALF},0.12 ${PLATE_HALF},0.12 ${PLATE_HALF},0.22 0,0.36 ${-PLATE_HALF},0.22`}
        fill="currentColor" fillOpacity={0.25} stroke="currentColor" strokeWidth={0.03} />}
      <rect x={-zone.half} y={-zone.top} width={2 * zone.half} height={zone.top - zone.bottom}
        fill="currentColor" fillOpacity={0.05} stroke="currentColor" strokeWidth={0.045} />
      {[1, 2].map(i => (
        <g key={i} stroke="currentColor" strokeOpacity={0.35} strokeWidth={0.02}>
          <line x1={third(i).x} x2={third(i).x} y1={-zone.top} y2={-zone.bottom} />
          <line x1={-zone.half} x2={zone.half} y1={third(i).y} y2={third(i).y} />
        </g>
      ))}
      {dots.map(d => (
        <g key={d.key} className={d.key === newest ? 'newest' : undefined}>
          <Box component="circle" cx={d.x} cy={-d.y} r={R} sx={{ fill: d.color, stroke: t => t.palette.background.paper, strokeWidth: 0.05 }} />
          <text x={d.x} y={-d.y} textAnchor="middle" dominantBaseline="central" fontSize={font} fontWeight={800}
            fill={dark ? '#111317' : '#ffffff'} style={{ fontVariantNumeric: 'tabular-nums' }}>{d.n}</text>
        </g>
      ))}
    </Box>
  )
}
