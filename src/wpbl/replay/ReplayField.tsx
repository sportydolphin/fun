import { useEffect, useState } from 'react'
import { Box, Typography } from '@mui/material'
import type { FieldPosition, RunnerMove } from '../../league/liveField'
import { useUnits } from '../../UnitsContext'
import { distanceUnit, fmtDistance, fmtSpeed, speedUnit } from '../../lib/units'
import { NameColumn, NameText } from '../../ui/NameText'
import { TYPE_SCALE } from '../../ui/card'
import { useDark } from '../../ui/useDark'
import { wpblAccent } from '../constants'
import type { ReplayFrame } from '../derive/gameReplay'
import { PITCH_MS, bagAt, motionMs, runnerAt, type FieldPoint } from '../derive/replayPlayer'
import type { SprayZone } from '../derive/spray'

// The field from above, at true scale in feet: the nine fielders, the runners on their way, and the
// ball to where the radar saw it come down.
//
// NOTHING HERE IS GUESSED AT. A ball with no direction on the radar has no spot, so the scorer's zone
// is shaded instead ("lined out to p"). A ground ball's reading is its first bounce, often a foot from
// the plate, so its zone is shaded too. A runner whose path the log does not give (`inferred`) changes
// base without running there. Fielders stand at their position: nothing tracks where they went.
//
// NO FENCE. The feed does not say where the parks' fences are, so the grass runs out of the frame and
// the arcs are distances, as on the player page's radar chart. The names are HTML over the drawing,
// not text in it, so they are real type at every width.

// Room behind the plate for the catcher's name on a phone, where it is 37 feet tall.
const X = 240, TOP = 384, BELOW = 40
const VW = 2 * X, VH = TOP + BELOW

const SPOTS: Record<FieldPosition, FieldPoint> = {
  P: { x: 0, y: 60.5 }, C: { x: 0, y: -7 }, '1B': { x: 84, y: 96 }, '2B': { x: 62, y: 158 }, SS: { x: -62, y: 158 },
  '3B': { x: -84, y: 96 }, LF: { x: -130, y: 225 }, CF: { x: 0, y: 270 }, RF: { x: 130, y: 225 },
}

/** The scorer's zones, as degrees from center and feet out: the split SprayChart.tsx draws. */
const ZONES: Record<SprayZone, [number, number, number, number]> = {
  LF: [-45, -27, 151, 340], LCF: [-27, -9, 151, 340], CF: [-9, 9, 151, 340], RCF: [9, 27, 151, 340], RF: [27, 45, 151, 340],
  '3B': [-45, -22.5, 58, 151], SS: [-22.5, 0, 58, 151], '2B': [0, 22.5, 58, 151], '1B': [22.5, 45, 58, 151],
  P: [-45, 45, 0, 58], C: [135, 225, 0, 26],
}
/** Under this the radar's reading is a bounce in the infield, not where the ball went. */
const OUTFIELD_FT = 110

const at = (r: number, deg: number) => {
  const a = deg * Math.PI / 180
  return `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`
}
const sector = (a1: number, a2: number, r0: number, r1: number) =>
  `M${at(r1, a1)} A${r1} ${r1} 0 0 1 ${at(r1, a2)} L${at(r0, a2)}${r0 ? ` A${r0} ${r0} 0 0 0 ${at(r0, a1)}` : ''} Z`

const INK = {
  light: { grass: '#d8ead2', dirt: '#ecdcc2', line: '#ffffff', arc: '#8aa583', ball: '#b91c1c' },
  dark: { grass: '#16301f', dirt: '#3b2d1f', line: '#cbd5e1', arc: '#4d6b56', ball: '#f87171' },
}

/** How far a frame's motion has got, 0 to 1. Drawn on animation frames, which a hidden tab never gets,
 *  so `settled`, set by the player's own timer, is what says it is over. */
function useProgress(key: number, ms: number, settled: boolean): number {
  const [state, setState] = useState({ key: -1, t: 0 })
  useEffect(() => {
    if (settled || ms <= 0) return
    const start = performance.now()
    let raf = requestAnimationFrame(function tick(now) {
      const t = Math.min(1, Math.max(0, now - start) / ms)
      setState({ key, t })
      if (t < 1) raf = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(raf)
  }, [key, ms, settled])
  if (settled) return 1
  return state.key === key ? state.t : 0
}

const clamp = (t: number) => Math.min(1, Math.max(0, t))
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2)

interface Runner { id: string; at: FieldPoint; opacity: number }

/** Who is on the bases, part of the way through the frame. */
function runners(f: ReplayFrame, prev: ReplayFrame | null, t: number): Runner[] {
  const standing = (bases: ReplayFrame['bases'], moving: readonly RunnerMove[]): Runner[] => ([1, 2, 3] as const)
    .filter(b => bases[b] && !moving.some(m => m.runner === bases[b]))
    .map(b => ({ id: bases[b]!, at: bagAt(b), opacity: 1 }))
  if (t >= 1 || f.moves.length === 0) return standing(f.bases, [])
  const before = prev && prev.inning === f.inning && prev.half === f.half ? prev.bases : { 1: null, 2: null, 3: null }
  return [...standing(before, f.moves), ...f.moves.map((m): Runner => {
    // Where a runner was put out is not in the log, so an out fades where it started.
    if (m.out) return { id: m.runner, at: bagAt(m.from), opacity: 1 - t }
    if (m.inferred) return { id: m.runner, at: bagAt(t < 0.5 ? m.from : m.to ?? m.from), opacity: Math.abs(1 - 2 * t) }
    return { id: m.runner, at: runnerAt(m, ease(t)), opacity: 1 }
  })]
}

const place = (p: FieldPoint) => ({ left: `${(p.x + X) / VW * 100}%`, top: `${(TOP - p.y) / VH * 100}%` })
/** The room a name has: the gap between the two middle infielders, enough for "C. O'Sullivan" on a phone. */
const NAME_W = `${124 / VW * 100}%`
/** A runner's has more: it is bolder, on a pill, and nothing it covers stays covered. */
const RUNNER_W = `${170 / VW * 100}%`
/** A runner's name sits below the bag at first and third and above it at second, clear of the fielders'
 *  names, and slides from one to the other on the way. */
const runnerLift = (p: FieldPoint) => `translate(-50%, ${30 - 160 * clamp((p.y - bagAt(1).y) / bagAt(1).y)}%)`

export function ReplayField({ frame, prev, settled, speed, players, batting, fielding }: {
  /** Null while the game loads: the field with nobody on it. */
  frame: ReplayFrame | null
  prev: ReplayFrame | null
  /** The frame has finished moving, or never moves (a jump, reduced motion). */
  settled: boolean
  speed: number
  players: Record<string, string>
  batting: string
  fielding: string
}) {
  const dark = useDark()
  const { units } = useUnits()
  const ink = dark ? INK.dark : INK.light
  const total = frame ? motionMs(frame) : 0
  const ms = useProgress(frame?.index ?? -1, total / speed, settled) * total
  const pitchFor = frame?.pitch ? PITCH_MS : 0
  const pitchT = pitchFor ? clamp(ms / pitchFor) : 1
  const playT = settled ? 1 : total > pitchFor ? clamp((ms - pitchFor) / (total - pitchFor)) : 0
  const name = (id: string) => players[id] ?? id

  const ball = frame?.ball ?? null
  const far = ball != null && (ball.distance ?? 0) >= OUTFIELD_FT
  const zone = frame?.hitTo && !far && pitchT >= 1 ? frame.hitTo : null
  // Down before the runners stop, as it is on a field.
  const flown = clamp(playT / 0.75)
  // Its height off the ground, from its hang time (g t squared over 8 at the top), drawn as a lift.
  const lift = ball ? Math.min(90, 4 * (ball.hang ?? 0) ** 2) * 4 * flown * (1 - flown) * 0.5 : 0

  const on = frame ? runners(frame, prev, playT) : []
  const fielders = frame ? (Object.entries(frame.defense) as [FieldPosition, string][]) : []
  const atPlate = frame?.batter && !(frame.result && playT > 0) && !on.some(r => r.id === frame.batter) ? frame.batter : null
  const pill = {
    px: '0.3rem', borderRadius: '0.25rem', bgcolor: wpblAccent(batting, dark), color: dark ? '#111317' : '#ffffff',
    fontSize: TYPE_SCALE.meta, fontWeight: 800, lineHeight: 1.45, minWidth: 0,
  } as const

  const reading = far && settled
    ? [ball.launchSpeed != null && `${fmtSpeed(ball.launchSpeed, units)} ${speedUnit(units)}`,
      `${fmtDistance(ball.distance, units)} ${distanceUnit(units)}`].filter(Boolean).join(' · ')
    : zone ? `Scorer's zone: ${zone}` : null

  return (
    <Box sx={{ position: 'relative', width: '100%', aspectRatio: `${VW} / ${VH}`, overflow: 'hidden' }}>
      <Box component="svg" viewBox={`${-X} ${-TOP} ${VW} ${VH}`} aria-hidden
        sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }}>
        <path d={sector(-45, 45, 0, 640)} fill={ink.grass} />
        <path d={sector(-45, 45, 0, 151)} fill={ink.dirt} />
        <path d={`M0 -8 L${bagAt(1).x - 8} ${-bagAt(1).y} L0 ${8 - bagAt(2).y} L${bagAt(3).x + 8} ${-bagAt(3).y} Z`} fill={ink.grass} />
        <circle cx={0} cy={-60.5} r={9} fill={ink.dirt} />
        <circle cx={0} cy={0} r={13} fill={ink.dirt} />
        {[200, 300].map(ft => (
          <path key={ft} d={`M${at(ft, -45)} A${ft} ${ft} 0 0 1 ${at(ft, 45)}`} fill="none" stroke={ink.arc} strokeWidth={1} strokeDasharray="5 5" />
        ))}
        {zone && <path d={sector(...ZONES[zone])} fill={ink.ball} fillOpacity={0.3} stroke={ink.ball} strokeWidth={1.5} />}
        <path d={`M${at(640, -45)} L0 0 L${at(640, 45)}`} fill="none" stroke={ink.line} strokeWidth={1.5} />
        {([1, 2, 3] as const).map(b => (
          <rect key={b} x={-4} y={-4} width={8} height={8} fill={ink.line} stroke={ink.arc} strokeWidth={0.75}
            transform={`translate(${bagAt(b).x} ${-bagAt(b).y}) rotate(45)`} />
        ))}
        <path d="M-3 -3 H3 V0 L0 3 L-3 0 Z" fill={ink.line} stroke={ink.arc} strokeWidth={0.75} />
        {fielders.map(([pos]) => (
          <circle key={pos} cx={SPOTS[pos].x} cy={-SPOTS[pos].y} r={4.5} fill={wpblAccent(fielding, dark)} stroke={ink.line} strokeWidth={1} />
        ))}
        {frame?.pitch && pitchT < 1 && <circle cx={0} cy={-60.5 * (1 - pitchT)} r={3.5} fill={ink.ball} />}
        {ball && pitchT >= 1 && (
          <g>
            <line x1={0} y1={0} x2={ball.x * flown} y2={-ball.y * flown} stroke={ink.ball} strokeWidth={1.75} strokeDasharray="1 5" strokeLinecap="round" />
            {flown < 1
              ? <circle cx={ball.x * flown} cy={-ball.y * flown - lift} r={5 + lift / 18} fill={ink.ball} />
              : <circle cx={ball.x} cy={-ball.y} r={far ? 7 : 4} fill={ink.ball} fillOpacity={0.35} stroke={ink.ball} strokeWidth={2} />}
          </g>
        )}
      </Box>

      {/* On the third base line's side, clear of the center fielder and a ball to center. */}
      {[200, 300].map(ft => (
        <Typography key={ft} aria-hidden sx={{
          position: 'absolute', ...place({ x: -ft * Math.sin(Math.PI / 12), y: ft * Math.cos(Math.PI / 12) }), transform: 'translate(-50%, -50%)',
          px: '0.3rem', bgcolor: ink.grass, fontSize: TYPE_SCALE.micro, fontWeight: 700, lineHeight: 1.2, color: 'text.secondary',
        }}>{fmtDistance(ft, units)}</Typography>
      ))}

      <NameColumn names={fielders.map(([, id]) => name(id))}>
        {fielders.map(([pos, id]) => (
          <Box key={pos} sx={{
            position: 'absolute', ...place(SPOTS[pos]), width: NAME_W, minWidth: 0, textAlign: 'center',
            // Above the fielder, but for the catcher, whose room is behind the plate.
            transform: pos === 'C' ? 'translate(-50%, 15%)' : 'translate(-50%, -135%)',
          }}>
            <NameText name={name(id)} sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, lineHeight: 1.45, color: 'text.primary' }} />
          </Box>
        ))}
      </NameColumn>

      {/* All whole or all short: a full name among short ones covers its neighbor on a phone. */}
      <NameColumn names={on.map(r => name(r.id))}>
        {on.map(r => (
          <Box key={r.id} data-runner={r.id} style={{ ...place(r.at), opacity: r.opacity, transform: runnerLift(r.at) }} sx={{
            position: 'absolute', width: RUNNER_W, display: 'flex', justifyContent: 'center', zIndex: 1,
          }}>
            <NameText name={name(r.id)} sx={pill} />
          </Box>
        ))}
      </NameColumn>
      {atPlate && (
        <Box sx={{ position: 'absolute', ...place({ x: -10, y: 2 }), width: RUNNER_W, display: 'flex', justifyContent: 'flex-end', transform: 'translate(-100%, -50%)' }}>
          <NameText name={name(atPlate)} sx={pill} />
        </Box>
      )}

      {reading && (
        <Typography sx={{
          position: 'absolute', right: '0.6rem', bottom: '0.5rem', fontSize: TYPE_SCALE.meta, fontWeight: 800,
          color: 'text.primary', fontVariantNumeric: 'tabular-nums',
        }}>{reading}</Typography>
      )}
    </Box>
  )
}
