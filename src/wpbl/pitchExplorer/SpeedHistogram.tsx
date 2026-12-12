import { Box } from '@mui/material'
import { TYPE_ORDER, pitchColor } from '../pitchPalette'
import type { ExplorerPitch } from '../derive/pitchExplorer'

// The speeds under the speed slider: one bar per mph, stacked by pitch type, on the slider's own
// axis. A bare slider said only the slowest and the fastest; this shows where the fastball and the
// breaking balls sit, so a range can be drawn around one of them. Bars outside the kept range fade.

export function SpeedHistogram({ pitches, bounds, range, mode, height = 36 }: {
  pitches: readonly ExplorerPitch[]
  /** The slider's ends, whole mph. */
  bounds: [number, number] | null
  /** The range kept (or being dragged); null is every speed. */
  range: readonly [number, number] | null
  mode: 'light' | 'dark'
  height?: number
}) {
  if (!bounds) return <Box sx={{ height }} />
  const [lo, hi] = bounds
  const bins = Math.max(1, hi - lo + 1)
  // Each bin's count per type, in the palette's order so the stacks read the same way up.
  const by: Map<string, number>[] = Array.from({ length: bins }, () => new Map())
  for (const p of pitches) {
    if (p.speed == null) continue
    const i = Math.min(bins - 1, Math.max(0, Math.floor(p.speed) - lo))
    by[i].set(p.type, (by[i].get(p.type) ?? 0) + 1)
  }
  const tot = by.map(m => [...m.values()].reduce((a, b) => a + b, 0))
  const top = Math.max(1, ...tot)
  const inRange = (i: number) => !range || (lo + i >= range[0] && lo + i <= range[1])
  return (
    <Box component="svg" aria-hidden viewBox={`0 0 ${bins} ${height}`} preserveAspectRatio="none"
      sx={{ display: 'block', width: '100%', height }}>
      {by.map((m, i) => {
        let y = height
        return (
          <g key={i} opacity={inRange(i) ? 1 : 0.25}>
            {TYPE_ORDER.filter(t => m.has(t)).map(t => {
              const h = (m.get(t)! / top) * height
              y -= h
              return <rect key={t} x={i + 0.08} width={0.84} y={y} height={h} fill={pitchColor(t, mode)} />
            })}
          </g>
        )
      })}
    </Box>
  )
}
