import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Box, Typography, useTheme } from '@mui/material'
import { useDark } from '../../ui/useDark'
import { PillGroup } from '../../ui/PillGroup'
import { InfoDot } from '../../ui/InfoDot'
import { SectionHead } from '../cardParts'
import { FOCUS_RING } from '../../ui/interaction'
import { TYPE_SCALE } from '../../ui/card'
import { useUnits, type UnitSystem } from '../../UnitsContext'
import { fmtSpeed, speedUnit } from '../../lib/units'
import { ZONE_BOT, ZONE_HALF, ZONE_TOP } from '../zoneGeometry'
import {
  ZONE_FRAME, ZONE_SPOTS, ZONE_STATS, type TrackedZones, type ZoneMapStat, type ZoneStatDef, type ZoneStatKey,
} from '../derive/zoneMap'

// The player page's Strike zone chart: one stat across the plate, from the hitter's stored maps
// (derive/zoneMap.ts explains the smoothing and why only these three stats). Color is the gap to the
// league for batters on the same side, or to the hitter's own level; it fades where the hitter saw
// few pitches, so an empty corner reads as empty rather than as average.
//
// A CANVAS UNDER THE SVG, NOT BLURRED SVG RECTANGLES. The 16 by 17 grid is upsampled here by
// Catmull-Rom to four pixels a cell and the browser scales that smoothly, so it reads as a surface
// with clean edges. The mockup's blurred rectangles were some 400 SVG nodes under a filter, and the
// blur faded out into the card at the frame. The box, figures and crosshair stay in the SVG above
// it, where the sweep and a screen reader can see them.

/** The plot is 100 px a foot: 320 by 340 for the frame, and the plate under it. */
const PX = 100
const W = (ZONE_FRAME.x1 - ZONE_FRAME.x0) * PX
const PH = (ZONE_FRAME.y1 - ZONE_FRAME.y0) * PX
const VH = PH + 52
const CELL_W = W / ZONE_FRAME.nx, CELL_H = PH / ZONE_FRAME.ny
const hx = (x: number) => (x - ZONE_FRAME.x0) * PX
const hy = (y: number) => (ZONE_FRAME.y1 - y) * PX

type Rgb = readonly [number, number, number]
// Blue worse for the hitter, red better. Swing% is a tendency, not good or bad, so teal and purple.
// White figures, with their dark edge, hold on every full-strength stop.
const PAL: Record<'dir' | 'neutral', { cool: [Rgb, Rgb]; warm: [Rgb, Rgb] }> = {
  dir: { cool: [[47, 111, 208], [23, 52, 128]], warm: [[201, 60, 60], [125, 21, 21]] },
  neutral: { cool: [[30, 120, 120], [14, 70, 72]], warm: [[143, 82, 196], [80, 38, 124]] },
}
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [0, 1, 2].map(i => Math.round(a[i] + (b[i] - a[i]) * k)) as unknown as Rgb
const css = (c: Rgb) => `rgb(${c[0]},${c[1]},${c[2]})`
function shade(d: number, cap: number, pal: { cool: [Rgb, Rgb]; warm: [Rgb, Rgb] }, mid: Rgb): Rgb {
  const side = d < 0 ? pal.cool : pal.warm
  const t = Math.min(1, Math.abs(d) / Math.max(cap, 1e-9))
  return t < 0.55 ? mix(mid, side[0], t / 0.55) : mix(side[0], side[1], (t - 0.55) / 0.45)
}
/** `#rrggbb` or `rgb(r, g, b)`; the paper color the fade runs toward. */
function parseColor(c: string, fallback: Rgb): Rgb {
  const hex = /^#([0-9a-f]{6})$/i.exec(c)
  if (hex) { const n = parseInt(hex[1], 16); return [n >> 16, (n >> 8) & 255, n & 255] }
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : fallback
}
/** How far to trust a spot: full at `k` events' weight nearby, half at a third of it. */
const confidence = (near: number, k: number) => Math.min(1, (2 * near) / (near + k))

function fmtValue(def: ZoneStatDef, v: number, u: UnitSystem): string {
  return def.kind === 'pct' ? `${Math.round(v * 100)}%` : fmtSpeed(v, u, 1)
}
/** A zone's two lines: the hitter's actual figure there, and what it is out of ("75%" over "3/4").
 *  A row stored without sums prints the estimate over the bare count, as it always did. */
function spotLines(def: ZoneStatDef, v: ZoneMapStat['spots'][number], u: UnitSystem): [string, string] {
  if (v.sum == null) return [fmtValue(def, v.est, u), String(v.n)]
  if (v.n === 0) return ['—', def.kind === 'pct' ? '0/0' : '0 BIP']
  return [fmtValue(def, v.sum / v.n, u), def.kind === 'pct' ? `${v.sum}/${v.n}` : `${v.n} BIP`]
}
function fmtGap(def: ZoneStatDef, v: number, u: UnitSystem): string {
  const a = Math.abs(v), s = a < 1e-9 ? '±' : v > 0 ? '+' : '−'
  return def.kind === 'pct' ? `${s}${Math.round(a * 100)} pts` : `${s}${fmtSpeed(a, u, 1)} ${speedUnit(u)}`
}

/** Catmull-Rom weights for a sample `t` of the way from p1 to p2. */
const cubic = (p0: number, p1: number, p2: number, p3: number, t: number) =>
  p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)))
/** Pixels drawn per grid cell before the browser's own smooth scaling takes over. */
const UPSAMPLE = 4

/** The surface, upsampled by Catmull-Rom from the grid's cell centers and clamped at its edges. */
function paintSurface(el: HTMLCanvasElement, fills: readonly Rgb[]) {
  const ctx = el.getContext('2d')
  if (!ctx) return
  const { nx, ny } = ZONE_FRAME
  const w = nx * UPSAMPLE, h = ny * UPSAMPLE
  el.width = w; el.height = h
  const img = ctx.createImageData(w, h)
  const at = (i: number, j: number, c: number) => fills[Math.max(0, Math.min(ny - 1, j)) * nx + Math.max(0, Math.min(nx - 1, i))][c]
  for (let py = 0; py < h; py++) {
    const gy = (py + 0.5) / UPSAMPLE - 0.5, j = Math.floor(gy), ty = gy - j
    for (let px = 0; px < w; px++) {
      const gx = (px + 0.5) / UPSAMPLE - 0.5, i = Math.floor(gx), tx = gx - i
      for (let c = 0; c < 3; c++) {
        const row = (jj: number) => cubic(at(i - 1, jj, c), at(i, jj, c), at(i + 1, jj, c), at(i + 2, jj, c), tx)
        const v = cubic(row(j - 1), row(j), row(j + 1), row(j + 2), ty)
        img.data[(py * w + px) * 4 + c] = Math.max(0, Math.min(255, Math.round(v)))
      }
      img.data[(py * w + px) * 4 + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
}

const BASES = [{ value: 'league', label: 'League' }, { value: 'own', label: 'Own average' }]

/** `zones` undefined while the row is read: the same box, drawn empty. */
export function ZoneMap({ zones }: { zones: TrackedZones | undefined }) {
  const theme = useTheme()
  const dark = useDark()
  const { units } = useUnits()
  const available = ZONE_STATS.filter(d => zones?.stats[d.key])
  const [picked, setPicked] = useState<ZoneStatKey | null>(null)
  const [own, setOwn] = useState(false)
  const [hover, setHover] = useState<{ i: number; j: number } | null>(null)
  const def = available.find(d => d.key === picked) ?? available[0] ?? ZONE_STATS[0]
  const s: ZoneMapStat | undefined = zones?.stats[def.key]

  const bg = parseColor(theme.palette.background.paper, dark ? [30, 30, 30] : [255, 255, 255])
  const mid: Rgb = dark ? [110, 110, 110] : [168, 168, 168]
  const pal = def.dir === 0 ? PAL.neutral : PAL.dir
  const cap = s ? (own ? s.cap.own : s.cap.league) : 1
  /** The gap the color shows at a grid point: to the league, or to the hitter's own level. */
  const gap = (n: number) => {
    if (!s) return 0
    const d = s.est[n] - s.lg[n]
    return own ? d - s.g * s.near[n] / (s.near[n] + def.k) : d
  }

  const fills = useMemo(() => {
    const out: Rgb[] = []
    for (let n = 0; n < ZONE_FRAME.nx * ZONE_FRAME.ny; n++) {
      if (!s) { out.push(mix(bg, mid, 0.35)); continue }
      const d = s.est[n] - s.lg[n]
      const g = own ? d - s.g * s.near[n] / (s.near[n] + def.k) : d
      out.push(mix(bg, shade(g, cap, pal, mid), 0.25 + 0.75 * confidence(s.near[n], def.k)))
    }
    return out
    // `bg`, `mid` and `pal` follow `dark` and `def`, and `cap` follows `s` and `own`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, own, def, dark])
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => { if (canvas.current) paintSurface(canvas.current, fills) }, [fills])

  const zx0 = hx(-ZONE_HALF), zx1 = hx(ZONE_HALF), zy0 = hy(ZONE_TOP), zy1 = hy(ZONE_BOT)
  const cw = (zx1 - zx0) / 3, ch = (zy1 - zy0) / 3
  const inner = [
    [zx0 + cw, zy0, zx0 + cw, zy1], [zx0 + 2 * cw, zy0, zx0 + 2 * cw, zy1],
    [zx0, zy0 + ch, zx1, zy0 + ch], [zx0, zy0 + 2 * ch, zx1, zy0 + 2 * ch],
  ]
  const side = zones?.side ?? 'R'
  const sideWord = side === 'L' ? 'left-handed' : 'right-handed'
  const base = own ? 'own average' : 'league'
  const sgn = def.dir === 0 ? 1 : def.dir

  const f = ZONE_FRAME
  const move = (i: number, j: number) => {
    if (!hover || hover.i !== i || hover.j !== j) setHover({ i, j })
  }
  const onPointer = (e: PointerEvent<SVGSVGElement>) => {
    if (!s) return
    const r = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * W, py = ((e.clientY - r.top) / r.height) * VH
    if (px < 0 || px >= W || py < 0 || py >= PH) { if (hover) setHover(null); return }
    move(Math.floor(px / CELL_W), Math.floor(py / CELL_H))
  }
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (!s) return
    if (e.key === 'Escape') { setHover(null); return }
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key]
    if (!d) return
    e.preventDefault()
    if (!hover) { move(Math.floor(f.nx / 2), Math.floor(f.ny / 2)); return }
    move(Math.max(0, Math.min(f.nx - 1, hover.i + d[0])), Math.max(0, Math.min(f.ny - 1, hover.j + d[1])))
  }

  // The readout: the hitter's whole figure until a spot is picked, then that spot's.
  let readTitle = s ? `${def.label} ${fmtValue(def, s.mean, units)}` : def.label
  let readMeta = s ? `League ${fmtValue(def, s.lgMean, units)} · ${s.n} ${def.unit}` : '—'
  if (s && hover) {
    const n = hover.j * f.nx + hover.i
    const [x, y] = [f.x0 + (hover.i + 0.5) * CELL_W / PX, f.y1 - (hover.j + 0.5) * CELL_H / PX]
    const inside = Math.abs(x) <= ZONE_HALF && y >= ZONE_BOT && y <= ZONE_TOP
    readTitle = `${def.label} ${fmtValue(def, s.est[n], units)} here`
    readMeta = `League ${fmtValue(def, s.lg[n], units)} · ${fmtGap(def, gap(n), units)} vs ${base} · `
      + `${Math.round(s.near[n])} ${def.unit} nearby · ${inside ? 'in the zone' : 'out of the zone'}`
  }

  const legend = [pal.cool[1], pal.cool[0], mid, pal.warm[0], pal.warm[1]].map(css).join(', ')
  const below = def.dir === 0 ? `Swings less than ${own ? 'usual' : 'league'}` : `Worse than ${base}`
  const above = def.dir === 0 ? `Swings more than ${own ? 'usual' : 'league'}` : `Better than ${base}`
  const capText = (v: number) => (s ? fmtGap(def, v, units) : '—')
  const statOptions = ZONE_STATS.map(d => ({
    value: d.key, label: d.label,
    disabled: !!zones && !zones.stats[d.key],
    hint: zones && !zones.stats[d.key] ? `Fewer than ${d.floor} ${d.unit}` : undefined,
  }))
  const ink = '#ffffff', edge = '#121212'

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 1 }}>
        <SectionHead title="Strike zone" caption={s ? `${s.n} ${def.unit}` : undefined} sx={{ mb: 0, flex: 1 }} />
        <InfoDot label="About the strike zone chart" text={[
          `Catcher's view. Color: the hitter's ${def.label} at each spot against ${own ? 'their own average' : `the league's for ${sideWord} batters`}, `
            + "pulled toward the league where they saw few pitches, and faded there.",
          def.kind === 'pct'
            ? `Figures: the hitter's actual ${def.label} in each zone, with ${def.key === 'swing' ? 'swings over pitches' : 'hard-hit balls over balls in play'} under it.`
            : "Figures: the hitter's actual average exit velocity in each zone, with balls in play (BIP) under it.",
          'Shown for hitters with at least 26 balls in play (Hard-hit%, exit velocity) or 150 pitches (Swing%) from one side.',
        ]} />
      </Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 1.5 }}>
        <PillGroup dense options={statOptions} value={def.key} onChange={v => { setPicked(v as ZoneStatKey); setHover(null) }} />
        <PillGroup dense options={BASES} value={own ? 'own' : 'league'} onChange={v => setOwn(v === 'own')} />
      </Box>
      {/* The key under the plot, both centered, as the spray chart beside or above it sits: the plot
          stops at 400px, and left-packed it sat against one edge of the column with a gutter on the
          other. Every place it is drawn (half a desktop page, the side panel, a phone) is too narrow
          for the key beside it. */}
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
        <Box sx={{ width: '100%', maxWidth: 400, minWidth: 0, position: 'relative' }}>
          <Box component="canvas" ref={canvas} aria-hidden sx={{
            position: 'absolute', left: 0, top: 0, width: '100%', height: `${(PH / VH) * 100}%`, borderRadius: '6px',
          }} />
          <Box component="svg" viewBox={`0 0 ${W} ${VH}`}
            role="application" aria-roledescription="zone map" tabIndex={s ? 0 : -1}
            aria-label={`${def.label} by location against the ${base}. Arrow keys move the readout.`}
            onPointerMove={onPointer} onPointerDown={onPointer} onPointerLeave={() => setHover(null)}
            onKeyDown={onKey} onBlur={() => setHover(null)}
            sx={{ position: 'relative', display: 'block', width: '100%', height: 'auto', touchAction: 'pan-y pinch-zoom', cursor: s ? 'crosshair' : 'default', borderRadius: 1, ...FOCUS_RING }}>
            {/* The box and its lines in white over a dark edge, so they hold over red, navy and the faded paper alike. */}
            <rect x={zx0} y={zy0} width={zx1 - zx0} height={zy1 - zy0} fill="none" stroke={edge} strokeWidth={4} />
            <rect x={zx0} y={zy0} width={zx1 - zx0} height={zy1 - zy0} fill="none" stroke={ink} strokeWidth={2} />
            {inner.map(([x1, y1, x2, y2], n) => (
              <line key={n} x1={x1} y1={y1} x2={x2} y2={y2} stroke={ink} strokeWidth={1} />
            ))}
            {s && ZONE_SPOTS.map((spot, n) => {
              const v = s.spots[n]
              const thin = confidence(v.near, def.k) < 0.5
              const [figure, count] = spotLines(def, v, units)
              return (
                <g key={spot.zone}>
                  <text x={hx(spot.x)} y={hy(spot.y) + 2} textAnchor="middle" fill={ink} stroke={edge} strokeWidth={3} paintOrder="stroke"
                    fontSize={thin ? 13 : 15} fontWeight={thin ? 500 : 700}>{figure}</text>
                  <text x={hx(spot.x)} y={hy(spot.y) + 16} textAnchor="middle" fill={ink} stroke={edge} strokeWidth={3} paintOrder="stroke"
                    fontSize={11}>{count}</text>
                </g>
              )
            })}
            {s && hover && (() => {
              const cx = (hover.i + 0.5) * CELL_W, cy = (hover.j + 0.5) * CELL_H
              return (
                <g pointerEvents="none">
                  <line x1={cx} y1={0} x2={cx} y2={PH} stroke={ink} strokeWidth={1} strokeDasharray="3 3" />
                  <line x1={0} y1={cy} x2={W} y2={cy} stroke={ink} strokeWidth={1} strokeDasharray="3 3" />
                  <circle cx={cx} cy={cy} r={7} fill="none" stroke={edge} strokeWidth={4} />
                  <circle cx={cx} cy={cy} r={7} fill="none" stroke={ink} strokeWidth={2} />
                </g>
              )
            })()}
            {/* The batter's box on the side they stand, from the catcher: a righty on the left. */}
            <rect x={side === 'L' ? W - 72 : 16} y={PH + 8} width={56} height={38} rx={3} fill="none"
              stroke={theme.palette.text.secondary} strokeWidth={1.5} strokeDasharray="4 3" />
            <text x={side === 'L' ? W - 44 : 44} y={PH + 31} textAnchor="middle" fill={theme.palette.text.secondary} fontSize={11} fontWeight={600}>
              {side === 'L' ? 'Bats L' : 'Bats R'}
            </text>
            <polygon points={`${hx(-17 / 24)},${PH + 12} ${hx(17 / 24)},${PH + 12} ${hx(17 / 24)},${PH + 23} ${hx(0)},${PH + 38} ${hx(-17 / 24)},${PH + 23}`}
              fill={theme.palette.text.secondary} />
          </Box>
        </Box>
        {/* The plot's own cap, so the key lines up with both of its edges. */}
        <Box sx={{ width: '100%', minWidth: 0, maxWidth: 400, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Box>
            <Box sx={{ height: 12, borderRadius: 999, background: `linear-gradient(90deg, ${legend})` }} />
            <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 0.5, fontSize: TYPE_SCALE.caption, fontVariantNumeric: 'tabular-nums' }}>
              <span>{capText(-cap * sgn)}</span>
              <span>{own ? 'Own average' : 'League'}</span>
              <span>{capText(cap * sgn)}</span>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1.5, fontSize: TYPE_SCALE.caption, color: 'text.secondary' }}>
              <span>{below}</span>
              <span style={{ textAlign: 'right' }}>{above}</span>
            </Box>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, fontSize: TYPE_SCALE.caption, color: 'text.secondary' }}>
            <Box sx={{ width: 48, height: 12, flex: 'none', borderRadius: 999, background: `linear-gradient(90deg, ${css(mix(bg, pal.warm[0], 0.25))}, ${css(pal.warm[0])})` }} />
            <span>Faded: few {def.unit} nearby</span>
          </Box>
          <Box aria-live="polite" sx={{
            minHeight: '4.5rem', px: 1.5, py: 1, borderRadius: 1, bgcolor: 'action.hover',
            display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 0.25,
          }}>
            <Typography sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{readTitle}</Typography>
            <Typography sx={{ fontSize: TYPE_SCALE.caption, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{readMeta}</Typography>
          </Box>
        </Box>
      </Box>
    </Box>
  )
}
