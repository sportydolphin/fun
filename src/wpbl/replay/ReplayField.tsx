import { useEffect, useState } from 'react'
import { Box, Typography } from '@mui/material'
import type { BaseOrHome, FieldPosition, RunnerMove } from '../../league/liveField'
import { useUnits } from '../../UnitsContext'
import { distanceUnit, fmtDistance, fmtSpeed, speedUnit } from '../../lib/units'
import { NameColumn, NameText } from '../../ui/NameText'
import { TYPE_SCALE } from '../../ui/card'
import { useDark } from '../../ui/useDark'
import { wpblAccent } from '../constants'
import type { ReplayFrame } from '../derive/gameReplay'
import { fielderAt, outAt, throwsAt } from '../derive/fieldMotion'
import { GOING, PITCH_MS, bagAt, goingFrom, leavesAt, motionMs, playClock, runnerAt, safeAt, type FieldPoint } from '../derive/replayPlayer'
import { ballAt } from '../derive/ballPath'
import type { SprayZone } from '../derive/spray'

// The field from above, at true scale in feet: the nine fielders, the runners on their way, and the
// ball to where it was fielded or came down.
//
// WHAT THE RADAR SAW AND WHAT IS WORKED OUT LOOK DIFFERENT (derive/ballPath.ts). Dots are the ball in
// the air and a ring is where the radar saw it land; dashes are the ground from there to a fielder's
// usual depth, ending in a plain dot. A ball with no usable direction is drawn to the scorer's zone,
// and the zone is shaded to say that is all there is. A runner whose path the log does not give (`inferred`) changes
// base without running there.
//
// THE FIELDERS AND THE THROWS are derive/fieldMotion.ts: who and in what order is recorded, the way each
// went is not, so throws are dashes too, in ink rather than the ball's red. A play whose two accounts
// disagree draws no throw, and a clean hit draws none in from the outfield, which nobody recorded.
//
// NO FENCE. The feed does not say where the parks' fences are, so the grass runs out of the frame and
// the arcs are distances, as on the player page's radar chart. The names are HTML over the drawing,
// not text in it, so they are real type at every width.

// Room behind the plate for the catcher's name on a phone, where it is 37 feet tall.
const X = 240, TOP = 384, BELOW = 40
const VW = 2 * X, VH = TOP + BELOW

/** The scorer's zones, as degrees from center and feet out: the split SprayChart.tsx draws. */
const ZONES: Record<SprayZone, [number, number, number, number]> = {
  LF: [-45, -27, 151, 340], LCF: [-27, -9, 151, 340], CF: [-9, 9, 151, 340], RCF: [9, 27, 151, 340], RF: [27, 45, 151, 340],
  '3B': [-45, -22.5, 58, 151], SS: [-22.5, 0, 58, 151], '2B': [0, 22.5, 58, 151], '1B': [22.5, 45, 58, 151],
  P: [-45, 45, 0, 58], C: [135, 225, 0, 26],
}
/** Under this the radar's distance is a bounce in the infield, not worth a number. */
const OUTFIELD_FT = 110

const at = (r: number, deg: number) => {
  const a = deg * Math.PI / 180
  return `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`
}
const sector = (a1: number, a2: number, r0: number, r1: number) =>
  `M${at(r1, a1)} A${r1} ${r1} 0 0 1 ${at(r1, a2)} L${at(r0, a2)}${r0 ? ` A${r0} ${r0} 0 0 0 ${at(r0, a1)}` : ''} Z`

/** The infield dirt: 95 feet around the rubber, inside the lines. */
const INFIELD = (() => {
  // Where that circle meets a foul line, x = y.
  const c = 60.5, t = (c + Math.sqrt(2 * 95 ** 2 - c ** 2)) / 2
  return `M0 0 L${-t} ${-t} A95 95 0 0 1 ${t} ${-t} Z`
})()
/** Every other band of the outfield, mown the other way. */
const MOWN = [0, 1, 2, 3, 4, 5].map(i => sector(-45, 45, 150 + i * 70, 185 + i * 70)).join(' ')

const INK = {
  light: { grass: '#c9e3bf', mown: '#d6ebcd', foul: '#e9f3e4', dirt: '#e6cfa9', skin: '#dcc094', line: '#ffffff', arc: '#8aa583', ball: '#b91c1c', thrown: '#1f2937' },
  dark: { grass: '#1a3d28', mown: '#1f4830', foul: '#11241a', dirt: '#523a25', skin: '#614630', line: '#cbd5e1', arc: '#4d6b56', ball: '#f87171', thrown: '#f8fafc' },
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

/** How long an out takes to leave the field, once it is made. */
const GONE_MS = 300

const NOBODY = { 1: null, 2: null, 3: null }
const basesBefore = (f: ReplayFrame, prev: ReplayFrame | null) => (prev && prev.inning === f.inning && prev.half === f.half ? prev.bases : NOBODY)

/** Who is on the bases, `ms` after the pitch arrived and `t` of the way through the play. `off` is the one
 *  runner already on the way, and how far. */
function runners(f: ReplayFrame, prev: ReplayFrame | null, t: number, ms: number, off: { runner: string; share: number } | null): Runner[] {
  const standing = (bases: ReplayFrame['bases'], moving: readonly RunnerMove[]): Runner[] => ([1, 2, 3] as const)
    .filter(b => bases[b] && !moving.some(m => m.runner === bases[b]))
    .map(b => ({ id: bases[b]!, at: bases[b] === off?.runner ? runnerAt({ from: b, to: (b + 1) as BaseOrHome }, off.share) : bagAt(b), opacity: 1 }))
  if (f.moves.length && t >= 1) off = null
  if (t >= 1 || f.moves.length === 0) return standing(f.bases, [])
  return [...standing(basesBefore(f, prev), f.moves), ...f.moves.map((m): Runner => {
    const lead = m.runner === off?.runner && !m.inferred ? off.share : 0
    // An out runs to the base it was made at and goes when the ball gets there. With no base known (a
    // catch, a strikeout) it goes from where it started.
    if (m.out) {
      const base = f.play?.outs[m.runner]?.at ?? m.outAt, end = outAt(m.runner, f)
      return {
        id: m.runner, at: base == null && !lead ? bagAt(m.from) : runnerAt({ from: m.from, to: base || null }, end > 0 ? ease(clamp(ms / end)) : 1, lead),
        opacity: end > 0 ? 1 - clamp((ms - end) / GONE_MS) : 1 - t,
      }
    }
    if (m.inferred) return { id: m.runner, at: bagAt(t < 0.5 ? m.from : m.to ?? m.from), opacity: Math.abs(1 - 2 * t) }
    const from = leavesAt(m, f)
    return { id: m.runner, at: runnerAt(m, ease(clamp((ms - from) / (safeAt(m, f) - from))), lead), opacity: 1 }
  })]
}

const place = (p: FieldPoint) => ({ left: `${(p.x + X) / VW * 100}%`, top: `${(TOP - p.y) / VH * 100}%` })
/** The room a name has: the gap between the two middle infielders, enough for "C. O'Sullivan" on a phone. */
const NAME_W = `${124 / VW * 100}%`
/** A runner's has more: it is bolder, on a pill, and nothing it covers stays covered. */
const RUNNER_W = `${170 / VW * 100}%`
/** A runner's name sits below the bag at first and third and above it at second, clear of the fielders'
 *  names, and slides from one to the other on the way. */
const runnerLift = (p: FieldPoint, phone: boolean) => `translate(${phone ? -50 + 25 * Math.min(0.2, Math.max(-1, p.x / bagAt(1).x)) : -50}%, ${30 - 160 * clamp((p.y - bagAt(1).y) / bagAt(1).y)}%)`

/** A fielder's name goes above, but for the catcher, whose room is behind the plate, and whoever covers
 *  second, where the runner's name is. At first and third the runner's is below and the pitcher's is
 *  alongside, so a name there also moves out toward the foul line. One who has run to a ball beside
 *  another fielder (`crowded`) goes below. */
const near = (p: FieldPoint, b: 1 | 2 | 3) => Math.hypot(p.x - bagAt(b).x, p.y - bagAt(b).y) < 12
/** On a phone, how far across its name each infielder stands: names there are wider than the gaps, so the
 *  corners' and the middle infielders' lean out from second base. */
const LEAN: Partial<Record<FieldPosition, number>> = { SS: -60, '2B': -40, '3B': -65, '1B': -35 }
const PHONE_NAME_W = '6rem'

const nameLift = (pos: FieldPosition, p: FieldPoint, crowded: boolean, phone: boolean) => (pos === 'C' || near(p, 2) || crowded ? 'translate(-50%, 15%)'
  : `translate(${near(p, 1) ? -10 : near(p, 3) ? -90 : (phone && LEAN[pos]) || -50}%, -135%)`)

const isFar = (f: ReplayFrame | null) => f?.ball != null && (f.ball.distance ?? 0) >= OUTFIELD_FT && f.path != null && (f.path.tracked || f.path.bounce != null)
const zoneOf = (f: ReplayFrame | null) => (f?.hitTo && !f.path?.radar ? f.hitTo : null)

/** The radar on a ball to the outfield, or where the scorer had one it missed. */
function readingOf(f: ReplayFrame | null, units: ReturnType<typeof useUnits>['units']): string[] {
  const zone = zoneOf(f)
  if (!f || !isFar(f)) return zone ? [`Scorer's zone: ${zone}`] : []
  return [...(f.ball!.launchSpeed != null ? [`${fmtSpeed(f.ball!.launchSpeed, units)} ${speedUnit(units)}`] : []),
    `${fmtDistance(f.ball!.distance, units)} ${distanceUnit(units)}`]
}

/** The same words apart from the field, for one drawn too small to hold them. */
export function BallReading({ frame }: { frame: ReplayFrame | null }) {
  const { units } = useUnits()
  return <>{readingOf(frame, units).map(line => (
    <Box key={line} sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 800, lineHeight: 1.35, fontVariantNumeric: 'tabular-nums' }}>{line}</Box>
  ))}</>
}

/** The ground outside the lines, for a box the field does not fill. */
export const foulGround = (dark: boolean) => (dark ? INK.dark : INK.light).foul

export function ReplayField({ frame, prev, settled, speed, players, batting, fielding, phone, spill }: {
  /** Null while the game loads: the field with nobody on it. */
  frame: ReplayFrame | null
  prev: ReplayFrame | null
  /** The frame has finished moving, or never moves (a jump, reduced motion). */
  settled: boolean
  speed: number
  players: Record<string, string>
  batting: string
  fielding: string
  /** On a phone names spread out from each other, the grass runs past the frame and the reading is the
   *  caller's to place. `small` is a field beside the video, with room for dots and no names. */
  phone?: 'whole' | 'small'
  /** The grass runs past the frame, into a card of another shape. */
  spill?: boolean
}) {
  const dark = useDark()
  const { units } = useUnits()
  const ink = dark ? INK.dark : INK.light
  const total = frame ? motionMs(frame) : 0
  const ms = useProgress(frame?.index ?? -1, total / speed, settled) * total
  const pitchFor = frame?.pitch ? PITCH_MS : 0
  const pitchT = pitchFor ? clamp(ms / pitchFor) : 1
  const playT = settled ? 1 : total > pitchFor ? clamp((ms - pitchFor) / (total - pitchFor)) : 0
  const playMs = playT * (total - pitchFor)
  const name = (id: string) => players[id] ?? id

  const ball = frame?.ball ?? null
  const path = frame?.path ?? null
  const far = isFar(frame)
  const zone = zoneOf(frame) && pitchT >= 1 ? frame!.hitTo : null
  // Down before the runners stop, as it is on a field.
  const flown = frame && total > pitchFor ? clamp(playMs / playClock(frame).fielded) : 1
  // Its height off the ground, from its hang time (g t squared over 8 at the top), drawn as a lift.
  const now = path ? ballAt(path, ball?.hang ?? null, flown) : null
  const lift = ball && now ? Math.min(90, 4 * (ball.hang ?? 0) ** 2) * 4 * now.air * (1 - now.air) * 0.5 : 0
  // The bend in the line: the first bounce once the ball is past it.
  const bounced = path?.bounce && now?.air === 1 ? path.bounce : null

  // Off with the pitch, and still off when a steal is the next frame. On the pitch that ends the at-bat
  // the play's own moves take it from there, or the runner goes back.
  const going = frame && goingFrom(frame, basesBefore(frame, prev))
  const left = !going && frame?.moves.length && prev?.going && !prev.source?.done ? goingFrom(prev, prev.bases) : null
  const share = !going || !frame ? GOING
    : GOING * ease(pitchT) * (frame.source?.done && !frame.moves.some(m => m.runner === going.runner) ? 1 - playT : 1)
  const off = going ?? left
  const on = frame ? runners(frame, prev, playT, playMs, off && { runner: off.runner, share }) : []
  /** The way they were headed, up for as long as they are off. */
  const headed = going && share > 0 && (playT < 1 || !frame?.source?.done) ? going.from : null
  const fielders = frame ? (Object.entries(frame.defense) as [FieldPosition, string][])
    .map(([pos, id]) => ({ pos, id, at: fielderAt(pos, frame, playMs) })) : []
  const throws = frame && pitchT >= 1 ? throwsAt(frame, playMs) : []
  const atPlate = frame?.batter && !(frame.result && playT > 0) && !on.some(r => r.id === frame.batter) ? frame.batter : null
  const pill = {
    px: '0.3rem', borderRadius: '0.25rem', bgcolor: wpblAccent(batting, dark), color: dark ? '#111317' : '#ffffff',
    fontSize: TYPE_SCALE.meta, fontWeight: 800, lineHeight: 1.45, minWidth: 0,
  } as const

  const reading = settled || !far ? readingOf(zone || far ? frame : null, units) : []

  // On a phone, the two gaps between the names: over second base, and left of center.
  const arcLabel = (ft: number) => (phone ? (ft === 200 ? 0 : -21) : -15) * Math.PI / 180

  return (
    <Box sx={{ position: 'relative', width: '100%', aspectRatio: `${VW} / ${VH}`, overflow: spill || phone === 'whole' ? 'visible' : 'hidden' }}>
      <Box component="svg" viewBox={`${-X} ${-TOP} ${VW} ${VH}`} aria-hidden
        sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', overflow: 'inherit' }}>
        {/* Drawn past its frame: a phone's box is rarely the field's own shape, and clips it instead. */}
        <rect x={-3 * X} y={-2 * TOP} width={3 * VW} height={3 * VH} fill={ink.foul} />
        <path d={sector(-45, 45, 0, 640)} fill={ink.grass} />
        <path d={MOWN} fill={ink.mown} />
        <path d={INFIELD} fill={ink.dirt} />
        <path d={`M0 -8 L${bagAt(1).x - 8} ${-bagAt(1).y} L0 ${8 - bagAt(2).y} L${bagAt(3).x + 8} ${-bagAt(3).y} Z`} fill={ink.grass} />
        <circle cx={0} cy={-60.5} r={9} fill={ink.skin} />
        <rect x={-1.5} y={-61.25} width={3} height={1.5} fill={ink.line} />
        <circle cx={0} cy={0} r={14} fill={ink.skin} />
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
        {headed && (
          <line data-going={headed} x1={bagAt(headed).x} y1={-bagAt(headed).y} x2={bagAt((headed + 1) as BaseOrHome).x} y2={-bagAt((headed + 1) as BaseOrHome).y}
            stroke={ink.thrown} strokeWidth={1.5} strokeDasharray="4 4" />
        )}
        {fielders.map(({ pos, at: p }) => (
          <circle key={pos} data-fielder={pos} cx={p.x} cy={-p.y} r={5.5} fill={wpblAccent(fielding, dark)} stroke={dark ? '#0b1610' : '#ffffff'} strokeWidth={1.5} />
        ))}
        {phone === 'small' && on.map(r => (
          <circle key={r.id} data-runner={r.id} cx={r.at.x} cy={-r.at.y} r={11} opacity={r.opacity} fill={wpblAccent(batting, dark)} stroke={dark ? '#0b1610' : '#ffffff'} strokeWidth={3} />
        ))}
        {frame?.pitch && pitchT < 1 && <circle cx={0} cy={-60.5 * (1 - pitchT)} r={3.5} fill={ink.ball} />}
        {path && now && pitchT >= 1 && (
          <g data-ball-path={path.tracked ? 'landed' : 'fielded'}>
            <line x1={0} y1={0} x2={(bounced ?? now).x} y2={-(bounced ?? now).y} stroke={ink.ball} strokeWidth={2.75} strokeDasharray="0.1 6" strokeLinecap="round" />
            {bounced && (
              <>
                <line x1={bounced.x} y1={-bounced.y} x2={now.x} y2={-now.y} stroke={ink.ball} strokeWidth={1.75} strokeDasharray="7 5" />
                <circle cx={bounced.x} cy={-bounced.y} r={far ? 5 : 3} fill="none" stroke={ink.ball} strokeWidth={1.75} />
              </>
            )}
            {flown >= 1 && path.tracked
              ? <circle cx={path.end.x} cy={-path.end.y} r={7} fill={ink.ball} fillOpacity={0.35} stroke={ink.ball} strokeWidth={2} />
              : throws.length === 0 && <circle cx={now.x} cy={-now.y - lift} r={5 + lift / 18} fill={ink.ball} />}
          </g>
        )}
        {throws.map(({ leg, ball: b }, i) => (
          <g key={i} data-throw={`${leg.by}-${leg.taker ?? 'away'}`}>
            <line x1={leg.from.x} y1={-leg.from.y} x2={b.x} y2={-b.y} stroke={ink.thrown} strokeWidth={1.5} strokeDasharray="4 4" />
            {i === throws.length - 1 && <circle cx={b.x} cy={-b.y} r={3.5} fill={ink.ball} />}
          </g>
        ))}
      </Box>

      {/* On the third base line's side, clear of the center fielder and a ball to center. */}
      {[200, 300].map(ft => (
        <Typography key={ft} aria-hidden sx={{
          position: 'absolute', ...place({ x: ft * Math.sin(arcLabel(ft)), y: ft * Math.cos(arcLabel(ft)) }), transform: 'translate(-50%, -50%)',
          px: '0.3rem', bgcolor: ink.grass, fontSize: TYPE_SCALE.micro, fontWeight: 700, lineHeight: 1.2, color: 'text.secondary',
        }}>{fmtDistance(ft, units)}</Typography>
      ))}

      {phone !== 'small' && <NameColumn names={fielders.map(f => name(f.id))}>
        {fielders.map(({ pos, id, at: p }) => (
          <Box key={pos} data-fielder-name style={{ ...place(p), transform: nameLift(pos, p, pos === frame?.play?.fielder && fielders.some(o => o.pos !== pos && Math.abs(o.at.x - p.x) < 110 && Math.abs(o.at.y - p.y) < 12), phone != null) }} sx={{
            position: 'absolute', width: phone ? PHONE_NAME_W : NAME_W, minWidth: 0, textAlign: 'center',
          }}>
            <NameText name={name(id)} sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, lineHeight: 1.45, color: 'text.primary' }} />
          </Box>
        ))}
      </NameColumn>}

      {/* All whole or all short: a full name among short ones covers its neighbor on a phone. */}
      {phone !== 'small' && <NameColumn names={on.map(r => name(r.id))}>
        {on.map(r => (
          <Box key={r.id} data-runner={r.id} style={{ ...place(r.at), opacity: r.opacity, transform: runnerLift(r.at, phone != null) }} sx={{
            position: 'absolute', width: phone ? PHONE_NAME_W : RUNNER_W, display: 'flex', justifyContent: 'center', zIndex: 1,
          }}>
            <NameText name={name(r.id)} sx={pill} />
          </Box>
        ))}
      </NameColumn>}
      {atPlate && phone !== 'small' && (
        <Box data-batter sx={{ position: 'absolute', ...place({ x: -10, y: 2 }), width: RUNNER_W, display: 'flex', justifyContent: 'flex-end', transform: `translate(-100%, ${phone ? -80 : -50}%)` }}>
          <NameText name={name(atPlate)} sx={pill} />
        </Box>
      )}

      {(!phone || spill) && reading.length > 0 && (
        <Typography sx={{
          position: 'absolute', right: '0.6rem', bottom: '0.5rem', fontSize: TYPE_SCALE.meta, fontWeight: 800,
          color: 'text.primary', fontVariantNumeric: 'tabular-nums',
        }}>{reading.join(' · ')}</Typography>
      )}
    </Box>
  )
}
