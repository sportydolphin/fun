import type { MouseEvent, ReactNode } from 'react'
import { Box } from '@mui/material'
import { SIDE_MIN, SIDE_MAX, H_MIN, H_MAX, ZONE_HALF, ZONE_BOT, ZONE_TOP, PLATE_HALF } from './zoneGeometry'

// The strike-zone plot every pitch-location chart draws: the player card's (PitchLocation.tsx) and
// /wpbl/pitches. In feet, catcher's view, x and y on the same scale so the box keeps its true shape.
// The frame is one component and the marks are the caller's, so the card's plain dots and the
// explorer's selectable dots and zone grid sit on exactly the same plate and box.

export const FRAME_W = SIDE_MAX - SIDE_MIN
export const FRAME_H = H_MAX - H_MIN
/** Feet to the SVG's user units: x from the frame's left edge, y down from its top. */
export const px = (side: number) => side - SIDE_MIN
export const py = (height: number) => H_MAX - height

/** Whether a location falls inside the drawn frame. The rest are counted, never clamped to its edge,
 *  which would stack a wild pitch on the frame as if it had been thrown there. */
export const inFrame = (side: number, height: number) =>
  side >= SIDE_MIN && side <= SIDE_MAX && height >= H_MIN && height <= H_MAX

/** The plate, the zone and its thirds, under whatever `children` draws. `pad` is room around the
 *  frame for a mark at its edge (a dot's radius). `under` draws beneath the zone's lines (a grid's
 *  fills), `children` above them (dots). */
export function ZoneFrame({ label, pad, under, children, onClick, onMouseMove, onMouseLeave, crop }: {
  label: string
  pad: number
  /** Draw only this part of the frame, in feet (catcher's view): the zone grid, whose marks never
   *  reach the frame's edges, crops to its zones and the plate. */
  crop?: { side: [number, number]; height: [number, number] }
  under?: ReactNode
  children?: ReactNode
  /** A click anywhere on the plot: the explorer picks the nearest dot from it. */
  onClick?: (e: MouseEvent<SVGSVGElement>) => void
  /** The pointer over the plot: the explorer names the nearest dot from it. */
  onMouseMove?: (e: MouseEvent<SVGSVGElement>) => void
  onMouseLeave?: () => void
}) {
  const zx1 = px(-ZONE_HALF), zx2 = px(ZONE_HALF), zyT = py(ZONE_TOP), zyB = py(ZONE_BOT)
  return (
    <Box component="svg" role="img" aria-label={label} viewBox={crop
      ? `${px(crop.side[0]) - pad} ${py(crop.height[1]) - pad} ${crop.side[1] - crop.side[0] + pad * 2} ${crop.height[1] - crop.height[0] + pad * 2}`
      : `${-pad} ${-pad} ${FRAME_W + pad * 2} ${FRAME_H + pad * 2}`}
      onClick={onClick} onMouseMove={onMouseMove} onMouseLeave={onMouseLeave}
      sx={{ width: '100%', height: 'auto', display: 'block', color: 'text.secondary' }}>
      {under}
      <line x1={0} x2={FRAME_W} y1={py(0)} y2={py(0)} stroke="currentColor" strokeOpacity={0.35} strokeWidth={0.03} />
      {/* The plate, seen from behind it: its 17-inch front edge, then the point toward the catcher. */}
      <polygon points={[[-PLATE_HALF, -0.12], [PLATE_HALF, -0.12], [PLATE_HALF, -0.22], [0, -0.34], [-PLATE_HALF, -0.22]]
        .map(([x, y]) => `${px(x)},${py(y)}`).join(' ')}
        fill="currentColor" fillOpacity={0.15} stroke="currentColor" strokeOpacity={0.5} strokeWidth={0.025} />
      <rect x={zx1} y={zyT} width={zx2 - zx1} height={zyB - zyT} fill="none" stroke="currentColor" strokeOpacity={0.7} strokeWidth={0.035} />
      {[1, 2].map(i => {
        const x = zx1 + (zx2 - zx1) * i / 3, y = zyT + (zyB - zyT) * i / 3
        return (
          <g key={i} stroke="currentColor" strokeOpacity={0.2} strokeWidth={0.02}>
            <line x1={x} y1={zyT} x2={x} y2={zyB} />
            <line x1={zx1} y1={y} x2={zx2} y2={y} />
          </g>
        )
      })}
      {children}
    </Box>
  )
}

/** One dot. `est`: the pitch's type is estimated (pitchEstimate.ts), drawn as a ring with no fill. */
export interface ZonePt { side: number; height: number; color: string; title: string; est?: boolean }

/** A zone of plain dots, the player card's. Translucent rather than a density surface: a pitcher
 *  has a few hundred pitches, and overlaps darkening into clusters reads more honestly than a
 *  smoothed heatmap would. */
export function Zone({ points, r, label }: { points: ZonePt[]; r: number; label: string }) {
  return (
    <ZoneFrame label={label} pad={r * 1.2}>
      {points.map((p, i) => (
        <circle key={i} cx={px(p.side)} cy={py(p.height)} r={r} fill={p.color} fillOpacity={p.est ? 0 : 0.4} stroke={p.color} strokeOpacity={0.85} strokeWidth={r * 0.18}>
          <title>{p.title}</title>
        </circle>
      ))}
    </ZoneFrame>
  )
}
