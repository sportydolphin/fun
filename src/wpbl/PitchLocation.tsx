import { useMemo } from 'react'
import { Box, Typography, useTheme } from '@mui/material'
import { useUnits } from '../UnitsContext'
import { fmtSpeed, speedUnit } from '../lib/units'
import type { WpblPitchLoc } from './api'
import { chromePx, AccentPanel } from './ui'
import { TYPE_SCALE } from '../ui/card'
import { InfoDot } from '../ui/InfoDot'
import { typePx } from '../ui/scale'
import { pitchTypeKey, pitchTypeLabel } from './trackingReadings'
import { StatHead, StatCell, tableSx, nameHeadSx, nameCellSx } from './gameDetail/shared'

// Pitch-location plots for a pitcher: one zone with every pitch, colored by type, then one small
// zone per pitch type. Locations are the radar's plate_location_side/height, on every tracked
// pitch. Translucent dots rather than a density surface: a pitcher has a few hundred pitches, and
// overlaps darkening into clusters reads more honestly than a smoothed heatmap would. Drawn from
// the catcher's view.

// The categorical slots of the dataviz reference palette, in its fixed order, one step per theme
// (validated Dec 11, 2026: CVD separation and the normal-vision floor pass in both; on white the
// light steps sit under 3:1, so every color is also named in the legend and on each panel). Until
// then this was red, blue and green, the pair a red-green colorblind reader cannot separate.
const PITCH_COLORS: Record<string, { light: string; dark: string }> = {
  Fastball: { light: '#257de0', dark: '#338ced' },
  Slider: { light: '#f47230', dark: '#e76624' },
  Curveball: { light: '#00b894', dark: '#00a888' },
  ChangeUp: { light: '#f2a600', dark: '#d28e05' },
  Splitter: { light: '#ee7fac', dark: '#e24d8b' },
  Other: { light: '#8a8a8a', dark: '#9c9c9c' },
}
// Fixed legend/plot order regardless of how the feed happens to list them. A pitch outside it (a
// cutter, a sinker, a knuckleball: 16 of 2026's 10,849) or with no type at all is "Other".
const TYPE_ORDER = ['Fastball', 'Slider', 'Curveball', 'ChangeUp', 'Splitter', 'Other']

function normType(t: string | null): string {
  const k = pitchTypeKey(t)
  return k && PITCH_COLORS[k] ? k : 'Other'
}
const labelOf = (t: string) => t === 'Other' ? 'Other' : pitchTypeLabel(t)

// A small zone for a pitch type needs enough pitches to show a shape; fewer is a dot or two in an
// empty box. They stay in the combined zone and the legend.
const PANEL_MIN = 10

// THE FRAME, in feet, measured on 2026's 10,785 located pitches rather than guessed: it holds 98%
// of them. The rest are dropped and counted under the plot. They used to be clamped to the edge,
// which stacked a wild pitch on the frame as if it had been thrown there.
const SIDE_MIN = -2.75, SIDE_MAX = 2.75, H_MIN = -0.5, H_MAX = 5.25

// THE RULEBOOK ZONE'S WIDTH: a 17-inch plate plus a ball's width, 0.83 feet a side. Its height is
// this league's: half of 2026's taken pitches at mid-plate were called strikes from 1.4 to 3.4
// feet up, about knee to midriff on a shorter batter than MLB's usual 1.5 to 3.5.
//
// For a few hours on Dec 11, 2026 the box was drawn 1.4 feet a side, where the umpires called half
// of taken pitches strikes, and read as a wide, flat box. The radar's scale is not why: hit
// batters sit 1.9 feet out on average and balls put in play within 1.0 foot for 90%, both about
// MLB's. The umpires called it wide, which belongs on the umpire board, not in the zone.
const ZONE_HALF = 0.83, ZONE_BOT = 1.4, ZONE_TOP = 3.4
const PLATE_HALF = 17 / 24

interface Pt { side: number; height: number; color: string; title: string }

const inFrame = (p: WpblPitchLoc) =>
  p.side! >= SIDE_MIN && p.side! <= SIDE_MAX && p.height! >= H_MIN && p.height! <= H_MAX

// One zone panel, in feet: x and y are the same scale, so the box keeps its true shape.
function Zone({ points, r, label }: { points: Pt[]; r: number; label: string }) {
  const W = SIDE_MAX - SIDE_MIN, H = H_MAX - H_MIN
  const px = (s: number) => s - SIDE_MIN
  const py = (h: number) => H_MAX - h
  const zx1 = px(-ZONE_HALF), zx2 = px(ZONE_HALF), zyT = py(ZONE_TOP), zyB = py(ZONE_BOT)
  const pad = r * 1.2
  return (
    <Box component="svg" role="img" aria-label={label} viewBox={`${-pad} ${-pad} ${W + pad * 2} ${H + pad * 2}`}
      sx={{ width: '100%', height: 'auto', display: 'block', color: 'text.secondary' }}>
      <line x1={0} x2={W} y1={py(0)} y2={py(0)} stroke="currentColor" strokeOpacity={0.35} strokeWidth={0.03} />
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
      {points.map((p, i) => (
        <circle key={i} cx={px(p.side)} cy={py(p.height)} r={r} fill={p.color} fillOpacity={0.4} stroke={p.color} strokeOpacity={0.85} strokeWidth={r * 0.18}>
          <title>{p.title}</title>
        </circle>
      ))}
    </Box>
  )
}

const mean = (xs: (number | null)[]): number | null => {
  const v = xs.filter((x): x is number => x != null)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}

// THE BREAK'S SIDE, from the pitcher's hand. TrackMan signs horizontal break toward third base,
// checked on 2026's pitchers: right-handers' fastballs average +5.3 inches and their breaking balls
// -14.0, left-handers' -8.9 and +4.6. A raw sign would read backwards for every lefty, so the table
// names the side instead. Unknown hand: inches alone.
function breakText(hb: number | null, throws: string | null | undefined): string {
  if (hb == null) return '—'
  const n = Math.round(Math.abs(hb))
  if (throws !== 'R' && throws !== 'L') return `${n}`
  if (n === 0) return '0'
  const arm = throws === 'R' ? hb > 0 : hb < 0
  return `${n} ${arm ? 'arm' : 'glove'}`
}

// `gamesPitched` (the pitcher's season game count) lets the card show tracking coverage, "6 of 6
// games". The card opens by itself only when tracking reaches every game the pitcher threw in; a
// partial sample starts closed.
export function PitchLocationCard({ rows, accent, gamesPitched, throws }: { rows: WpblPitchLoc[]; accent: string; gamesPitched?: number; throws?: string | null }) {
  const { units } = useUnits()
  const mode = useTheme().palette.mode
  const colorOf = (t: string): string => (PITCH_COLORS[t] ?? PITCH_COLORS.Other)[mode]

  // Group located pitches by type, in the fixed display order.
  const groups = useMemo(() => {
    const m = new Map<string, WpblPitchLoc[]>()
    for (const r of rows) {
      if (r.side == null || r.height == null) continue
      const t = normType(r.pitch_type)
      const list = m.get(t) ?? []
      list.push(r); m.set(t, list)
    }
    return [...m.entries()].sort((a, b) => TYPE_ORDER.indexOf(a[0]) - TYPE_ORDER.indexOf(b[0]))
  }, [rows])

  // The table reads every pitch, located or not: velocity, spin and break do not need a location.
  const byType = useMemo(() => {
    const m = new Map<string, WpblPitchLoc[]>()
    for (const r of rows) {
      const t = normType(r.pitch_type)
      const list = m.get(t) ?? []
      list.push(r); m.set(t, list)
    }
    return [...m.entries()].sort((a, b) => TYPE_ORDER.indexOf(a[0]) - TYPE_ORDER.indexOf(b[0]))
  }, [rows])
  const thrown = rows.length

  const total = groups.reduce((n, [, ps]) => n + ps.length, 0)
  const outside = groups.reduce((n, [, ps]) => n + ps.filter(p => !inFrame(p)).length, 0)
  const trackedGames = useMemo(() => new Set(rows.map(r => r.game_id)).size, [rows])
  const complete = gamesPitched != null && gamesPitched > 0 && trackedGames >= gamesPitched

  if (total === 0) return null

  const coverage = gamesPitched != null && gamesPitched > 0
    ? `${trackedGames} of ${gamesPitched} game${gamesPitched === 1 ? '' : 's'}`
    : `${trackedGames} game${trackedGames === 1 ? '' : 's'}`
  const summary = `${total} pitch${total === 1 ? '' : 'es'} · ${coverage}`

  const ptsOf = (t: string, ps: WpblPitchLoc[]): Pt[] => ps.filter(inFrame).map(p => ({
    side: p.side!, height: p.height!, color: colorOf(t),
    title: p.release_speed != null ? `${labelOf(t)} · ${fmtSpeed(p.release_speed, units)} ${speedUnit(units)}` : labelOf(t),
  }))
  const allPoints = groups.flatMap(([t, ps]) => ptsOf(t, ps))
  const panels = groups.filter(([, ps]) => ps.length >= PANEL_MIN)
  const avgVelo = (ps: WpblPitchLoc[]): number | null => {
    const v = ps.map(p => p.release_speed).filter((x): x is number => x != null)
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
  }

  return (
    // The shared secondary-block treatment, so this and the fielding line read as one kind of
    // block. `defaultOpen` stays its own: tracking that reaches every game is worth opening.
    <AccentPanel
      label="Pitch locations"
      summary={summary}
      accent={accent}
      defaultOpen={complete}
      sx={{ mb: 2 }}
    >
      <>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 1 }}>
          <Typography sx={{ fontSize: TYPE_SCALE.micro, color: 'text.secondary' }}>Catcher&apos;s view</Typography>
          <InfoDot label="About the zone" text={[
            'The box is the strike zone: the width of the plate plus a ball, from 1.4 to 3.4 feet up.',
            'Locations are from the league\'s in-park radar.',
          ]} />
        </Box>
        <Box sx={{ maxWidth: chromePx(230), mx: 'auto' }}>
          <Zone points={allPoints} r={0.085} label={`${total} pitch locations`} />
        </Box>
        {outside > 0 && (
          <Typography sx={{ fontSize: TYPE_SCALE.micro, color: 'text.secondary', textAlign: 'center', mt: 0.5 }}>
            {outside} outside the frame
          </Typography>
        )}

        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, justifyContent: 'center', mt: 1 }}>
          {groups.map(([t, ps]) => (
            <Box key={t} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 0.75, py: 0.35, borderRadius: 1, bgcolor: 'action.hover' }}>
              <Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: colorOf(t), flexShrink: 0 }} />
              <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700 }}>{labelOf(t)}</Typography>
              <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{ps.length}</Typography>
            </Box>
          ))}
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 2, mb: 0.5 }}>
          <Typography sx={{ fontSize: TYPE_SCALE.micro, fontWeight: 800, textTransform: 'uppercase', letterSpacing: typePx(1), color: 'text.secondary' }}>Pitch types</Typography>
          <InfoDot label="About the columns" text={[
            'Avg: average velocity. Spin: average spin rate, in revolutions per minute.',
            "Break: average sideways movement, in inches, toward the pitcher's arm side or glove side.",
          ]} />
        </Box>
        <Box component="table" sx={tableSx}>
          <Box component="thead">
            <Box component="tr">
              <Box component="th" sx={nameHeadSx}>Pitch</Box>
              <StatHead w={30}>P</StatHead>
              <StatHead w={36}>%</StatHead>
              <StatHead w={40}>Avg</StatHead>
              <StatHead w={44}>Spin</StatHead>
              <StatHead w={60}>Break</StatHead>
            </Box>
          </Box>
          <Box component="tbody">
            {byType.map(([t, ps]) => {
              const v = mean(ps.map(p => p.release_speed)), s = mean(ps.map(p => p.spin))
              return (
                <Box component="tr" key={t} sx={{ borderTop: '1px solid', borderColor: 'divider' }}>
                  <Box component="td" sx={nameCellSx}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                      <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: colorOf(t), flexShrink: 0 }} />
                      <Typography component="span" sx={{ fontSize: TYPE_SCALE.body, fontWeight: 600 }}>{labelOf(t)}</Typography>
                    </Box>
                  </Box>
                  <StatCell>{ps.length}</StatCell>
                  <StatCell>{100 * ps.length / thrown < 0.5 ? '<1' : Math.round(100 * ps.length / thrown)}</StatCell>
                  <StatCell bold>{v != null ? fmtSpeed(v, units) : '—'}</StatCell>
                  <StatCell>{s != null ? Math.round(s) : '—'}</StatCell>
                  <StatCell>{breakText(mean(ps.map(p => p.hbreak)), throws)}</StatCell>
                </Box>
              )
            })}
          </Box>
        </Box>

        {panels.length > 1 && (
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))', gap: 1.5, mt: 2 }}>
            {panels.map(([t, ps]) => {
              const av = avgVelo(ps)
              return (
                <Box key={t}>
                  {/* Name on its own line, figures under it: side by side, the name was cut to
                      "Fa…" and "Cur…" on a phone. */}
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: colorOf(t), flexShrink: 0 }} />
                    <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 800 }}>{labelOf(t)}</Typography>
                  </Box>
                  <Typography sx={{ fontSize: TYPE_SCALE.caption, color: 'text.secondary', fontVariantNumeric: 'tabular-nums', mb: 0.4 }}>
                    {ps.length}{av != null ? ` · ${fmtSpeed(av, units)} ${speedUnit(units)}` : ''}
                  </Typography>
                  <Zone points={ptsOf(t, ps)} r={0.12} label={`${labelOf(t)}: ${ps.length} pitch locations`} />
                </Box>
              )
            })}
          </Box>
        )}
      </>
    </AccentPanel>
  )
}
