import { useMemo } from 'react'
import { Box, Typography, useTheme } from '@mui/material'
import { useUnits } from '../UnitsContext'
import { fmtSpeed, speedUnit } from '../lib/units'
import type { WpblPitchLoc } from './api'
import { chromePx, AccentPanel } from './ui'
import { TYPE_SCALE } from '../ui/card'
import { InfoDot } from '../ui/InfoDot'
import { typePx } from '../ui/scale'
import { pitchTypeKey, pitchTypeLabel, breakText } from './trackingReadings'
import { inducedBreak } from './pitchEstimate'
import { StatHead, StatCell, tableSx, nameHeadSx, nameCellSx } from './gameDetail/shared'
import { resultsByPitchType, type ResultPlay } from './derive/pitchResults'
import { SIDE_MIN, SIDE_MAX, H_MIN, H_MAX, ZONE_HALF, ZONE_BOT, ZONE_TOP, PLATE_HALF } from './zoneGeometry'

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


// `est`: the pitch's type is estimated (pitchEstimate.ts), drawn as a ring with no fill.
interface Pt { side: number; height: number; color: string; title: string; est?: boolean }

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
        <circle key={i} cx={px(p.side)} cy={py(p.height)} r={r} fill={p.color} fillOpacity={p.est ? 0 : 0.4} stroke={p.color} strokeOpacity={0.85} strokeWidth={r * 0.18}>
          <title>{p.title}</title>
        </circle>
      ))}
    </Box>
  )
}

// THE MOVEMENT CHART: sideways break against up-and-down, one dot per pitch, so each pitch type
// shows as its own cluster. Inches, the same scale both ways. Sideways is from the pitcher's hand
// (arm side to the right, the way the table names it); up-and-down is induced break, the radar's
// total break with gravity's estimated drop taken out (inducedBreak), so a fastball sits high and a
// curveball low. The frame holds 2026's pitches; anything past it is counted, not clamped.
const MV_X = 30, MV_TOP = 35, MV_BOT = -25

interface MovePt { x: number; y: number; color: string; title: string; est: boolean }

function Movement({ points, label, xLabel }: { points: MovePt[]; label: string; xLabel: [string, string] }) {
  const W = MV_X * 2, H = MV_TOP - MV_BOT, r = 0.9, pad = 1.5
  const px = (x: number) => x + MV_X
  const py = (y: number) => MV_TOP - y
  return (
    <Box>
      <Box component="svg" role="img" aria-label={label} viewBox={`${-pad} ${-pad} ${W + pad * 2} ${H + pad * 2}`}
        sx={{ width: '100%', height: 'auto', display: 'block', color: 'text.secondary' }}>
        <rect x={0} y={0} width={W} height={H} fill="none" stroke="currentColor" strokeOpacity={0.35} strokeWidth={0.2} />
        <line x1={0} x2={W} y1={py(0)} y2={py(0)} stroke="currentColor" strokeOpacity={0.45} strokeWidth={0.2} />
        <line x1={px(0)} x2={px(0)} y1={0} y2={H} stroke="currentColor" strokeOpacity={0.45} strokeWidth={0.2} />
        {[-20, -10, 10, 20].map(v => (
          <g key={v} stroke="currentColor" strokeOpacity={0.15} strokeWidth={0.15}>
            <line x1={px(v)} x2={px(v)} y1={0} y2={H} />
            {v > MV_BOT && v < MV_TOP && <line x1={0} x2={W} y1={py(v)} y2={py(v)} />}
          </g>
        ))}
        {[30].map(v => <line key={v} x1={0} x2={W} y1={py(v)} y2={py(v)} stroke="currentColor" strokeOpacity={0.15} strokeWidth={0.15} />)}
        {points.map((p, i) => (
          <circle key={i} cx={px(p.x)} cy={py(p.y)} r={r} fill={p.color} fillOpacity={p.est ? 0 : 0.4} stroke={p.color} strokeOpacity={0.85} strokeWidth={0.2}>
            <title>{p.title}</title>
          </circle>
        ))}
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 0.25 }}>
        <Typography sx={{ fontSize: TYPE_SCALE.micro, color: 'text.secondary' }}>{xLabel[0]}</Typography>
        <Typography sx={{ fontSize: TYPE_SCALE.micro, color: 'text.secondary' }}>{xLabel[1]}</Typography>
      </Box>
    </Box>
  )
}

const mean = (xs: (number | null)[]): number | null => {
  const v = xs.filter((x): x is number => x != null)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}

// `gamesPitched` (the pitcher's season game count) lets the card show tracking coverage, "6 of 6
// games". The card opens by itself only when tracking reaches every game the pitcher threw in; a
// partial sample starts closed.
/** A rate to three places, baseball's way: ".250", "1.000", "—" with nothing under it. */
const rate3 = (n: number, d: number) => (d > 0 ? (n / d).toFixed(3).replace(/^0(?=\.)/, '') : '—')

/**
 * THE CARD'S PARTS IN PAIRS where there is room: the zone beside the movement, the pitch types
 * beside their results. Stacked in one column they made the card 1,671px tall on a desktop, beside
 * a 400px chart, with the rest of that half of the page empty (Dec 11, 2026). Fit to the card's own
 * width rather than a breakpoint, so a phone and the desktop side panel still stack them.
 */
const PARTS_SX = {
  display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${chromePx(320)}), 1fr))`,
  columnGap: 4, rowGap: 2, alignItems: 'start',
} as const

export function PitchLocationCard({ rows, accent, gamesPitched, throws, plays }: {
  rows: (WpblPitchLoc & { estimated?: boolean })[]; accent: string; gamesPitched?: number; throws?: string | null
  /** The season's play log, for what each pitch type did. Null while it loads: the table waits. */
  plays?: readonly ResultPlay[] | null
}) {
  const { units } = useUnits()
  const mode = useTheme().palette.mode
  const colorOf = (t: string): string => (PITCH_COLORS[t] ?? PITCH_COLORS.Other)[mode]
  // The caller has already given the untyped pitches an estimated type (estimatePitchTypes, over
  // every pitch on the card, before the page cut them to a season or the playoffs).
  const estimated = useMemo(() => rows.filter(r => r.estimated).length, [rows])

  // Group located pitches by type, in the fixed display order.
  const groups = useMemo(() => {
    const m = new Map<string, typeof rows>()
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
    const m = new Map<string, typeof rows>()
    for (const r of rows) {
      const t = normType(r.pitch_type)
      const list = m.get(t) ?? []
      list.push(r); m.set(t, list)
    }
    return [...m.entries()].sort((a, b) => TYPE_ORDER.indexOf(a[0]) - TYPE_ORDER.indexOf(b[0]))
  }, [rows])
  const thrown = rows.length
  // Swings, misses and results per type, through each pitch's link to its play. Only once the play
  // log is here, and only when some pitch reached a play, or the table would be a row of dashes.
  const results = useMemo(() => {
    if (!plays) return null
    const r = resultsByPitchType(rows.map(p => ({ ...p, pitch_type: normType(p.pitch_type) })), plays, TYPE_ORDER)
    return r.some(x => x.linked > 0) ? r : null
  }, [rows, plays])

  const total = groups.reduce((n, [, ps]) => n + ps.length, 0)
  const outside = groups.reduce((n, [, ps]) => n + ps.filter(p => !inFrame(p)).length, 0)
  const trackedGames = useMemo(() => new Set(rows.map(r => r.game_id)).size, [rows])
  const complete = gamesPitched != null && gamesPitched > 0 && trackedGames >= gamesPitched

  if (total === 0) return null

  const coverage = gamesPitched != null && gamesPitched > 0
    ? `${trackedGames} of ${gamesPitched} game${gamesPitched === 1 ? '' : 's'}`
    : `${trackedGames} game${trackedGames === 1 ? '' : 's'}`
  const summary = `${total} pitch${total === 1 ? '' : 'es'} · ${coverage}`

  const ptsOf = (t: string, ps: typeof rows): Pt[] => ps.filter(inFrame).map(p => ({
    side: p.side!, height: p.height!, color: colorOf(t), est: p.estimated,
    title: p.release_speed != null ? `${labelOf(t)} · ${fmtSpeed(p.release_speed, units)} ${speedUnit(units)}` : labelOf(t),
  }))
  const allPoints = groups.flatMap(([t, ps]) => ptsOf(t, ps))
  const panels = groups.filter(([, ps]) => ps.length >= PANEL_MIN)
  // Movement, from the pitcher's hand: arm side is + whichever hand throws (breakText
  // says why the raw sign is not), and a pitcher with no hand on file keeps the radar's sign.
  const hand = throws === 'R' || throws === 'L' ? throws : null
  const moves: MovePt[] = []
  let moveOutside = 0
  for (const [t, ps] of byType) for (const p of ps) {
    const y = inducedBreak(p.vbreak, p.release_speed, p.extension)
    if (p.hbreak == null || y == null) continue
    const x = hand === 'L' ? -p.hbreak : p.hbreak
    if (Math.abs(x) > MV_X || y > MV_TOP || y < MV_BOT) { moveOutside++; continue }
    moves.push({ x, y, color: colorOf(t), est: !!p.estimated,
      title: `${labelOf(t)}: ${Math.round(Math.abs(x))} in ${x >= 0 ? (hand ? 'arm side' : 'toward 3B') : (hand ? 'glove side' : 'toward 1B')}, ${Math.round(y)} in ${y >= 0 ? 'up' : 'down'}` })
  }
  const avgVelo = (ps: typeof rows): number | null => {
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
        <Box sx={PARTS_SX}>
        <Box>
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
          {estimated > 0 && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 0.75, py: 0.35 }}>
              <Box sx={{ width: 9, height: 9, borderRadius: '50%', border: '1.5px solid', borderColor: 'text.secondary', flexShrink: 0 }} />
              <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>Estimated type</Typography>
              <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{estimated}</Typography>
              <InfoDot label="About estimated types" text={[
                'The radar left these pitches without a type. Each takes the type of the most similar typed pitches from the same pitcher, by velocity, spin and movement.',
              ]} />
            </Box>
          )}
        </Box>

        </Box>

        {moves.length >= PANEL_MIN && (
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
              <Typography sx={{ fontSize: TYPE_SCALE.micro, fontWeight: 800, textTransform: 'uppercase', letterSpacing: typePx(1), color: 'text.secondary' }}>Movement</Typography>
              <InfoDot label="About movement" text={[
                'Inches of break, sideways and up or down, with the drop from gravity taken out. Up is a pitch that falls less than gravity alone would make it.',
                "Gravity's drop is estimated from each pitch's speed, so the figures are approximate.",
              ]} />
            </Box>
            <Box sx={{ maxWidth: chromePx(260), mx: 'auto' }}>
              <Movement points={moves} label={`${moves.length} pitches by movement`}
                xLabel={hand ? ['Glove side', 'Arm side'] : ['Toward 1B', 'Toward 3B']} />
            </Box>
            {moveOutside > 0 && (
              <Typography sx={{ fontSize: TYPE_SCALE.micro, color: 'text.secondary', textAlign: 'center', mt: 0.5 }}>
                {moveOutside} outside the frame
              </Typography>
            )}
          </Box>
        )}
        </Box>

        <Box sx={{ ...PARTS_SX, mt: 2 }}>
        <Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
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

        </Box>

        {results && (
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
              <Typography sx={{ fontSize: TYPE_SCALE.micro, fontWeight: 800, textTransform: 'uppercase', letterSpacing: typePx(1), color: 'text.secondary' }}>Results by pitch type</Typography>
              <InfoDot label="About the results" text={[
                'Whiff%: swings missed per swing. AVG and SLG: batting average and slugging against, on at-bats that ended on the pitch. K: strikeouts on the pitch.',
                "The call on each pitch is the official scorer's.",
              ]} />
            </Box>
            <Box component="table" sx={tableSx}>
              <Box component="thead">
                <Box component="tr">
                  <Box component="th" sx={nameHeadSx}>Pitch</Box>
                  <StatHead w={44}>Whiff%</StatHead>
                  <StatHead w={30}>AB</StatHead>
                  <StatHead w={40}>AVG</StatHead>
                  <StatHead w={40}>SLG</StatHead>
                  <StatHead w={28}>K</StatHead>
                </Box>
              </Box>
              <Box component="tbody">
                {results.map(r => (
                  <Box component="tr" key={r.type} sx={{ borderTop: '1px solid', borderColor: 'divider' }}>
                    <Box component="td" sx={nameCellSx}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: colorOf(r.type), flexShrink: 0 }} />
                        <Typography component="span" sx={{ fontSize: TYPE_SCALE.body, fontWeight: 600 }}>{labelOf(r.type)}</Typography>
                      </Box>
                    </Box>
                    <StatCell bold>{r.swings > 0 ? Math.round(100 * r.whiffs / r.swings) : '—'}</StatCell>
                    <StatCell>{r.ab}</StatCell>
                    <StatCell>{rate3(r.h, r.ab)}</StatCell>
                    <StatCell>{rate3(r.tb, r.ab)}</StatCell>
                    <StatCell>{r.so}</StatCell>
                  </Box>
                ))}
              </Box>
            </Box>
          </Box>
        )}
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
