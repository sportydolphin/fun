import { Box } from '@mui/material'
import { chromePx } from '../ui'
import { PLATE_HALF, strikeZone } from '../zoneGeometry'

/** One pitch to draw: where it crossed the plate, its number in the at-bat, its call's color (a
 *  light tint: the numeral on it is dark). */
export interface ZonePitch { n: number; side: number; height: number; color: string
  /** A ring rather than a dot, for a swing and a miss among plain dots: it shares a called strike's red. */
  ring?: boolean }

// One at-bat's pitches over the zone, catcher's view, numbered in the order thrown. Feet both
// ways, so the box keeps its true shape. The player page's location card draws a season of dots
// around the same zone (PitchLocation.tsx); this one is a handful of numbered ones, so a reader can
// follow the at-bat the list above it spells out.
//
// CROPPED TO THE AT-BAT: the zone and the plate with a margin, widened to take in every pitch. The
// season frame is 5.5 feet wide to hold 98% of all pitches, and drawn whole for four pitches in a
// tooltip it left the zone a thumbnail in an empty box. The frame grows to take a wild pitch at
// its true place, so ball four three feet outside (Aug 27, 2026's first walk) is drawn there; only
// a reading past REACH, a misread rather than a pitch, is left off, never pinned to the edge where
// it would read as thrown there. Its line in the list still says what it was.
//
// DRAWN FOR A DARK SURFACE, the pitch tooltip's in both themes (PITCH_TIP in PlayByPlay.tsx). The
// dots are the calls' light tints with a near-black numeral (6.7:1 at the worst, red), where white
// on the old mid-tones read 3.2:1 on amber and green. Each dot is ringed in the surface's own color,
// so two pitches in the same spot stay two dots rather than one blot with a clipped number.
const MARGIN = 0.55
const REACH = { side: 4, low: -1, high: 6.5 }
const NUMERAL = '#111317'
export function PitchZone({ pitches, label, surface, heightIn, numeral = NUMERAL, numbered = true, width = 150, maxHeight = 190 }: {
  pitches: ZonePitch[]; label: string; surface: string
  /** The batter's height in inches: the box drawn is this batter's own zone (zoneGeometry.ts), and
   *  the pitches stay at the heights the radar read. Null draws a 5'6" batter's. */
  heightIn?: number | null
  /** The numerals' ink, for dots in a light card's darker inks (AtBatPitches.tsx). */
  numeral?: string
  /** Off for many at-bats at once: plain, smaller dots, since every at-bat has its own first pitch. */
  numbered?: boolean
  width?: number
  maxHeight?: number
}) {
  const r = numbered ? 0.3 : 0.13
  const { half: ZONE_HALF, bottom: ZONE_BOT, top: ZONE_TOP } = strikeZone(heightIn)
  const shown = pitches.filter(p => Math.abs(p.side) <= REACH.side && p.height >= REACH.low && p.height <= REACH.high)
  const x0 = Math.min(-ZONE_HALF - MARGIN, ...shown.map(p => p.side - r))
  const x1 = Math.max(ZONE_HALF + MARGIN, ...shown.map(p => p.side + r))
  const y0 = Math.min(-0.45, ...shown.map(p => p.height - r))
  const y1 = Math.max(ZONE_TOP + MARGIN, ...shown.map(p => p.height + r))
  const px = (s: number) => s - x0
  const py = (h: number) => y1 - h
  const zx1 = px(-ZONE_HALF), zx2 = px(ZONE_HALF), zyT = py(ZONE_TOP), zyB = py(ZONE_BOT)
  return (
    <Box component="svg" role="img" aria-label={label} viewBox={`0 0 ${x1 - x0} ${y1 - y0}`}
      sx={{ width: chromePx(width), maxHeight: chromePx(maxHeight), height: 'auto', display: 'block', color: 'inherit' }}>
      <polygon points={[[-PLATE_HALF, -0.12], [PLATE_HALF, -0.12], [PLATE_HALF, -0.22], [0, -0.34], [-PLATE_HALF, -0.22]]
        .map(([x, y]) => `${px(x)},${py(y)}`).join(' ')}
        fill="currentColor" fillOpacity={0.25} stroke="currentColor" strokeWidth={0.03} />
      <rect x={zx1} y={zyT} width={zx2 - zx1} height={zyB - zyT} fill="currentColor" fillOpacity={0.06}
        stroke="currentColor" strokeWidth={0.05} />
      {[1, 2].map(i => {
        const x = zx1 + (zx2 - zx1) * i / 3, y = zyT + (zyB - zyT) * i / 3
        return (
          <g key={i} stroke="currentColor" strokeOpacity={0.45} strokeWidth={0.025}>
            <line x1={x} y1={zyT} x2={x} y2={zyB} />
            <line x1={zx1} y1={y} x2={zx2} y2={y} />
          </g>
        )
      })}
      {/* Later pitches on top, so the last one, the one the at-bat ended on, is never hidden. */}
      {shown.map((p, i) => (
        <g key={i}>
          <circle cx={px(p.side)} cy={py(p.height)} r={r} 
            {...(p.ring ? { fill: surface, stroke: p.color, strokeWidth: 0.07 } : { fill: p.color, stroke: surface, strokeWidth: numbered ? 0.06 : 0.03 })} />
          {numbered && <text x={px(p.side)} y={py(p.height)} textAnchor="middle" dominantBaseline="central"
            fontSize={0.36} fontWeight={800} fill={numeral} style={{ fontVariantNumeric: 'tabular-nums' }}>{p.n}</text>}
        </g>
      ))}
    </Box>
  )
}
