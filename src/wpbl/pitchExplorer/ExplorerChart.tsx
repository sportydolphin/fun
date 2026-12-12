import type { MouseEvent } from 'react'
import { useTheme } from '@mui/material'
import { ZoneFrame, px, py, inFrame } from '../ZonePlot'
import { ZONE_HALF, ZONE_BOT, ZONE_TOP } from '../zoneGeometry'
import { mixHex, heatCell } from '../../lib/contrast'
import { pct, type ExplorerPitch, type ExplorerSummary } from '../derive/pitchExplorer'
import type { ZoneMetric } from '../pitchExplorerUrl'
import { fmtRate } from '../stats'

// The explorer's zone: every pitch as a dot, or the thirteen zones shaded by a rate. Drawn on the
// same frame as the player card's (ZonePlot.tsx), so a pitch sits in the same place on both.

/** One dot as the page colors it. `ring`: drawn hollow (an estimated type, or a pitch with no call
 *  when the dots are colored by result). */
export interface ChartDot { p: ExplorerPitch; color: string; ring: boolean; label: string }

/** A dot's radius in feet: smaller as the cloud gets denser, so a few hundred pitches still read as
 *  dots and a couple of thousand still show their shape. `small` is a panel of the split view,
 *  drawn at about half the width, where the same radius would vanish. */
export function dotRadius(n: number, small: boolean): number {
  const r = n > 1500 ? 0.05 : n > 600 ? 0.06 : n > 200 ? 0.07 : 0.085
  return small ? r * 1.35 : r
}

export function DotChart({ dots, label, small = false, selected, onSelect }: {
  dots: ChartDot[]
  label: string
  small?: boolean
  selected: string | null
  onSelect: (id: string | null) => void
}) {
  const ink = useTheme().palette.text.primary
  const r = dotRadius(dots.length, small)
  const shown = dots.filter(d => inFrame(d.p.side!, d.p.height!))
  const sel = selected ? shown.find(d => d.p.id === selected) : undefined

  // ONE CLICK HANDLER FOR THE WHOLE PLOT, picking the nearest dot within a thumb's reach, rather
  // than a handler per circle. A dot is a few pixels wide on a phone; hit-testing the circle itself
  // made a tap that landed a pixel off select nothing, and a few hundred focusable circles would be
  // a few hundred tab stops. The table under the chart carries every figure for the keyboard.
  const pick = (e: MouseEvent<SVGSVGElement>) => {
    const m = e.currentTarget.getScreenCTM()
    if (!m) return
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    // A thumb is about 0.2 feet on a phone-width zone; never less than three radii.
    const reach = Math.max(r * 3, 0.2)
    let best: ChartDot | null = null, bestD = reach * reach
    for (const d of shown) {
      const dx = px(d.p.side!) - pt.x, dy = py(d.p.height!) - pt.y
      const dd = dx * dx + dy * dy
      if (dd < bestD) { best = d; bestD = dd }
    }
    onSelect(best && best.p.id !== selected ? best.p.id : null)
  }

  return (
    <ZoneFrame label={label} pad={r * 1.6} onClick={pick}>
        {shown.map(d => (
          <circle key={d.p.id} cx={px(d.p.side!)} cy={py(d.p.height!)} r={r}
            fill={d.color} fillOpacity={d.ring ? 0 : 0.45} stroke={d.color} strokeOpacity={0.9} strokeWidth={r * 0.2}>
            <title>{d.label}</title>
          </circle>
        ))}
        {sel && (
          // The picked pitch on top of the cloud, ringed in the page's ink so it shows on any color.
          <g pointerEvents="none">
            <circle cx={px(sel.p.side!)} cy={py(sel.p.height!)} r={r * 2.1} fill="none" stroke={ink} strokeWidth={r * 0.45} />
            <circle cx={px(sel.p.side!)} cy={py(sel.p.height!)} r={r * 1.2} fill={sel.color} stroke={sel.color} strokeWidth={r * 0.2} />
          </g>
        )}
    </ZoneFrame>
  )
}

// ─── The zone grid ────────────────────────────────────────────────────────────

/** How far past the box the four outer zones are drawn, in feet. They hold everything outside it
 *  whatever the distance (zoneOf); this is only how much room their figures get. */
const OUT = 0.62
const OX = ZONE_HALF + OUT, OB = ZONE_BOT - OUT, OT = ZONE_TOP + OUT, MID = (ZONE_BOT + ZONE_TOP) / 2

/** Each outer zone's outline (feet, catcher's view) and where its figure goes: in the corner, where
 *  the L is widest. */
const OUTER: Record<number, { pts: [number, number][]; at: [number, number] }> = {
  11: { pts: [[-OX, MID], [-OX, OT], [0, OT], [0, ZONE_TOP], [-ZONE_HALF, ZONE_TOP], [-ZONE_HALF, MID]], at: [-(OX + ZONE_HALF) / 2, (OT + ZONE_TOP) / 2] },
  12: { pts: [[OX, MID], [OX, OT], [0, OT], [0, ZONE_TOP], [ZONE_HALF, ZONE_TOP], [ZONE_HALF, MID]], at: [(OX + ZONE_HALF) / 2, (OT + ZONE_TOP) / 2] },
  13: { pts: [[-OX, MID], [-OX, OB], [0, OB], [0, ZONE_BOT], [-ZONE_HALF, ZONE_BOT], [-ZONE_HALF, MID]], at: [-(OX + ZONE_HALF) / 2, (OB + ZONE_BOT) / 2] },
  14: { pts: [[OX, MID], [OX, OB], [0, OB], [0, ZONE_BOT], [ZONE_HALF, ZONE_BOT], [ZONE_HALF, MID]], at: [(OX + ZONE_HALF) / 2, (OB + ZONE_BOT) / 2] },
}

/** A zone's figure for a metric, as printed, and the share of the ramp it lights (0 to 1). Speeds
 *  are written by `speed` in the reader's units. Null text with nothing under it. */
function metricFigure(s: ExplorerSummary | undefined, metric: ZoneMetric, located: number, speed: (mph: number) => string): { text: string; t: number } {
  const rate = (v: number | null, top: number) => ({ text: v == null ? '—' : `${v}%`, t: v == null ? 0 : Math.min(1, v / top) })
  if (!s) return metric === 'pitches' ? { text: '0%', t: 0 } : { text: '—', t: 0 }
  switch (metric) {
    case 'pitches': return rate(pct(s.located, located), 25)
    case 'swing': return rate(pct(s.swings, s.called), 100)
    case 'whiff': return rate(pct(s.whiffs, s.swings), 60)
    case 'hard': return rate(pct(s.hard, s.exits), 60)
    case 'avg': return s.ab === 0 ? { text: '—', t: 0 } : { text: fmtRate(s.h / s.ab), t: Math.min(1, s.h / s.ab / 0.6) }
    case 'ev': {
      if (s.exits === 0) return { text: '—', t: 0 }
      const v = s.exitSum / s.exits
      return { text: speed(v), t: Math.max(0, Math.min(1, (v - 45) / 40)) }
    }
  }
}

/** A zone's figure and the line under it, each written so it reads on its own: a rate carries its
 *  % sign and the count says what it counts ("of 20" under "50%", "3 AB" under ".333"), so two
 *  bare numbers stacked in a box never leave a reader guessing which is which. With the league's
 *  zone beside it, the line under is the league's figure instead ("lg 42%"). */
export function zoneFigure(s: ExplorerSummary | undefined, metric: ZoneMetric, located: number,
  opts: { speed?: (mph: number) => string; league?: { s: ExplorerSummary | undefined; located: number } } = {},
): { text: string; t: number; under: string | null } {
  const speed = opts.speed ?? (v => v.toFixed(1))
  const f = metricFigure(s, metric, located, speed)
  if (opts.league) {
    const lg = metricFigure(opts.league.s, metric, opts.league.located, speed)
    return { ...f, under: lg.text === '—' ? null : `lg ${lg.text}` }
  }
  if (!s) return { ...f, under: null }
  const under = metric === 'swing' ? (s.called > 0 ? `of ${s.called}` : null)
    : metric === 'whiff' ? (s.swings > 0 ? `of ${s.swings}` : null)
      : metric === 'hard' ? (s.exits > 0 ? `of ${s.exits}` : null)
        : metric === 'ev' ? (s.exits > 0 ? `${s.exits} in play` : null)
          : metric === 'avg' ? (s.ab > 0 ? `${s.ab} AB` : null)
            : null
  return { ...f, under }
}

/** The thirteen zones, each shaded by its figure on one ramp from the surface to `accent`. The
 *  count each rate stands on is printed under it: a zone that saw three swings reads "of 3". */
export function ZoneGrid({ zones, metric, located, accent, label, small = false, speed, league }: {
  zones: Map<number, ExplorerSummary>
  metric: ZoneMetric
  located: number
  /** A speed in the reader's units, for the exit-speed figure. */
  speed?: (mph: number) => string
  /** The league's zones under the same filters: its figure is printed under each zone's. */
  league?: { zones: Map<number, ExplorerSummary>; located: number } | null
  accent: string
  label: string
  small?: boolean
}) {
  const theme = useTheme()
  const paper = /^#[0-9a-f]{6}$/i.test(theme.palette.background.paper)
    ? theme.palette.background.paper : (theme.palette.mode === 'dark' ? '#191b1f' : '#ffffff')
  const cellOf = (t: number) => heatCell(mixHex(accent, paper, 0.08 + 0.82 * t))
  const fs = small ? 0.22 : 0.17, fsN = small ? 0.13 : 0.1
  const w = (ZONE_HALF * 2) / 3, h = (ZONE_TOP - ZONE_BOT) / 3

  // A figure never wider than its cell: ".250" beside "1.000" ran together in a small panel. Bold
  // tabular digits are about 0.62 of the font size wide; the cell keeps a little air either side.
  const fit = (text: string, base: number) => Math.min(base, (w * 0.88) / (text.length * 0.62))
  const figure = (z: number, x: number, y: number) => {
    const f = zoneFigure(zones.get(z), metric, located, {
      speed, league: league ? { s: league.zones.get(z), located: league.located } : undefined,
    })
    const c = cellOf(f.t)
    const big = fit(f.text, fs)
    return { f, c, text: (
      <g key={`t${z}`} pointerEvents="none" textAnchor="middle" fontWeight={700} style={{ fontVariantNumeric: 'tabular-nums' }}>
        <text x={px(x)} y={py(y) + (f.under ? 0 : big * 0.35)} fontSize={big} fill={c.ink}>{f.text}</text>
        {f.under && <text x={px(x)} y={py(y) + big * 0.95} fontSize={fit(f.under, fsN)} fontWeight={500} fill={c.ink}>{f.under}</text>}
      </g>
    ) }
  }

  const outer = [11, 12, 13, 14].map(z => {
    const { f, c, text } = figure(z, OUTER[z].at[0], OUTER[z].at[1])
    return { z, f, c, text }
  })
  const inner = Array.from({ length: 9 }, (_, i) => {
    const row = Math.floor(i / 3), col = i % 3
    const x0 = -ZONE_HALF + col * w, yTop = ZONE_TOP - row * h
    const { c, text } = figure(i + 1, x0 + w / 2, yTop - h / 2)
    return { z: i + 1, x0, yTop, c, text }
  })

  return (
    <ZoneFrame label={label} pad={0.05} crop={{ side: [-OX, OX], height: [OB, OT] }} under={
      <g>
        {outer.map(o => (
          <polygon key={o.z} points={OUTER[o.z].pts.map(([x, y]) => `${px(x)},${py(y)}`).join(' ')}
            fill={o.c.fill} stroke={paper} strokeWidth={0.025} />
        ))}
        {inner.map(c => (
          <rect key={c.z} x={px(c.x0)} y={py(c.yTop)} width={w} height={h} fill={c.c.fill} />
        ))}
      </g>
    }>
      {outer.map(o => o.text)}
      {inner.map(c => c.text)}
    </ZoneFrame>
  )
}
