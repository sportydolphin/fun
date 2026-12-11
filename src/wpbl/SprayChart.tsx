import { useMemo, useState } from 'react'
import { Box, Typography, useTheme } from '@mui/material'
import { sprayProfile, pullProfile, OUTFIELD_ZONES } from './derive/spray'
import type { SprayZone, ZoneTally } from './derive/spray'
import type { WpblSprayPlay } from './types'
import type { WpblContactBall } from './api'
import { WPBL_HARD_HIT_MPH, hardHitText } from './tracking'
import { useUnits } from '../UnitsContext'
import { fmtSpeed, speedUnit, fmtDistance, distanceUnit } from '../lib/units'
import { TYPE_SCALE, chromePx } from './ui'
import { CARD_TYPE } from '../ui/playerCard'
import { InfoDot } from '../ui/InfoDot'

// ─── Spray chart ──────────────────────────────────────────────────────────────
//
// WHERE A HITTER PUTS THE BALL, out of the only thing the feed publishes about it: the
// scorer's English. There is no coordinate anywhere in the league's data (see derive/spray.ts),
// so this is ELEVEN ZONES AND NOT A SCATTER PLOT, and it is drawn as eleven shaded regions
// precisely so that nobody reads a position out of it that the league never recorded.
//
// THE TEMPTATION IS TO SCATTER DOTS INSIDE THE ZONES and it has to be refused. Jittered points
// look like the chart everyone has seen on a major-league site and every one of them would be
// a coordinate we invented. When RetroWPBL's hit locations land, these zones stay correct and
// gain real points inside them; a chart that had been faking it until then would have no way
// to tell a reader which season was which.
//
// THE ZONES TILE THE WHOLE FIELD, because A POSITION IS NOT A REGION. Discs floating on an empty
// fan, or on a drawn field, both miss that. A ball is hit somewhere, every somewhere on this
// field belongs to exactly one zone, and the picture should therefore have no gaps in it: the
// pitcher's circle at the apex, four infield wedges across the dirt, five outfield wedges beyond
// it, and the catcher behind the plate in the one piece of foul ground a batted ball routinely
// lands in.
//
// TWO MISTAKES ARE WARNED AGAINST IN THE COMMENTS BELOW, because both are easy to make:
// painting a count in the same ink as the zone under it, and drawing fielders with no field.

// Geometry. The fan is 90 degrees, so a radius r is r*sin(45) = 0.707r wide EITHER SIDE of
// home plate: the box has to be wider than it is tall, and R_OUT plus the label ring has to
// fit inside half its width or the corner zones clip.
const VW = 440, VH = 430
// The position names, in viewBox units. The 440 box is drawn at about 0.78 of its size in a phone's
// 343px, so 11 printed at 8.6px; 13 is the smallest that clears the sweep's 10px floor for chart text.
const ZONE_FONT = 13
const CX = 220, CY = 360        // home plate
const BASE = 100                // home to first, along the foul line
const R_MOUND = 64              // the pitcher's circle
const R_DIRT = 168              // the edge of the infield dirt
const R_OUT = 286               // the fence
const R_BACKSTOP = 48           // how far behind the plate the catcher's ground reaches
const R_LABEL = R_OUT + 13
const SPAN = 45                 // foul line to foul line, degrees either side of straight away

/** Screen point for a polar coordinate measured from home plate, 0 = straight to center. */
function polar(r: number, deg: number): [number, number] {
  const rad = (deg * Math.PI) / 180
  return [CX + r * Math.sin(rad), CY - r * Math.cos(rad)]
}

/**
 * An annulus sector, or a pie slice when the inner radius is zero.
 *
 * The zero case is not decoration: the pitcher's circle and the catcher's ground both start at
 * home plate, and an arc of radius 0 draws nothing, so they need the apex as a point instead.
 */
function sector(a1: number, a2: number, r0: number, r1: number): string {
  const [x1, y1] = polar(r1, a1), [x2, y2] = polar(r1, a2)
  const outer = `A${r1} ${r1} 0 0 1 ${x2} ${y2}`
  if (r0 <= 0) return `M${CX} ${CY} L${x1} ${y1} ${outer} Z`
  const [x3, y3] = polar(r0, a2), [x4, y4] = polar(r0, a1)
  return `M${x1} ${y1} ${outer} L${x3} ${y3} A${r0} ${r0} 0 0 0 ${x4} ${y4} Z`
}

/**
 * Every zone's shape, as [from, to, innerRadius, outerRadius] in degrees and pixels.
 *
 * THE INFIELD IS FOUR WEDGES AND THE OUTFIELD IS FIVE, and the boundaries deliberately do not
 * line up. Four fielders stand across the dirt, while the scorer describes the outfield in
 * fifths ("left", "left center", "center"...), so forcing one onto the other would either
 * invent a fifth infielder or throw away the center-field splits the narrative actually makes.
 * Two rings divided differently is how a real spray chart reads anyway.
 *
 * THE CATCHER IS BEHIND THE PLATE, in foul ground, which is the one region here outside the
 * fair 90 degrees. The catcher's 23 balls in a season are almost all foul pops, and a catcher
 * placed among the infielders draws every one of them in fair territory.
 */
const ZONE_SHAPE: Record<SprayZone, [number, number, number, number]> = {
  LF:   [-SPAN, -27, R_DIRT, R_OUT],
  LCF:  [-27, -9, R_DIRT, R_OUT],
  CF:   [-9, 9, R_DIRT, R_OUT],
  RCF:  [9, 27, R_DIRT, R_OUT],
  RF:   [27, SPAN, R_DIRT, R_OUT],
  '3B': [-SPAN, -22.5, R_MOUND, R_DIRT],
  SS:   [-22.5, 0, R_MOUND, R_DIRT],
  '2B': [0, 22.5, R_MOUND, R_DIRT],
  '1B': [22.5, SPAN, R_MOUND, R_DIRT],
  P:    [-SPAN, SPAN, 0, R_MOUND],
  C:    [135, 225, 0, R_BACKSTOP],
}

const ALL_ZONES = Object.keys(ZONE_SHAPE) as SprayZone[]

/** The infield names go inside their own wedge; the outfield's sit outside the fence. */
const NAMED_INSIDE: readonly SprayZone[] = ['3B', 'SS', '2B', '1B', 'P', 'C']

/** Where a zone's figure sits: the middle of its arc, at the middle of its band. */
function centerOf(zone: SprayZone): [number, number] {
  const [a1, a2, r0, r1] = ZONE_SHAPE[zone]
  // FURTHER OUT IN THE INFIELD THAN THE MIDDLE OF ITS BAND. A wedge gets wider the further
  // from home it goes, and at the midpoint a 22.5-degree infield slice is about 45px across,
  // which is not enough to hold a position name over a two-digit count. At 0.62 it is 55px.
  const t = r0 === 0 ? 0.55 : (r1 === R_DIRT ? 0.62 : 0.5)
  return polar(r0 + (r1 - r0) * t, (a1 + a2) / 2)
}

/** First, second, third. Home is the apex of the fan and is added by the caller. */
const BASES: ReadonlyArray<[number, number]> = [
  [BASE, 45], [BASE * Math.SQRT2, 0], [BASE, -45],
]

type Mode = 'all' | 'hits' | 'outs'
const MODES: ReadonlyArray<[Mode, string]> = [['all', 'All'], ['hits', 'Hits'], ['outs', 'Outs']]

// Two views of where a batter hits the ball: the scorer's zones, every ball in play, and the radar's
// points, the balls it tracked. The zones stay first, since they cover every game and every ball.
type Source = 'zones' | 'radar'
const SOURCES: ReadonlyArray<[Source, string]> = [['zones', 'Zones'], ['radar', 'Radar']]

/** One row of pills, the chart's own small switch. */
function Pills<T extends string>({ options, value, onChange }: {
  options: ReadonlyArray<[T, string]>; value: T; onChange: (v: T) => void
}) {
  return (
    <Box sx={{ display: 'flex', gap: 0.5 }}>
      {options.map(([m, text]) => (
        <Box key={m} onClick={() => onChange(m)} role="button" tabIndex={0} aria-pressed={value === m}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChange(m) } }}
          sx={{
            px: 1.1, py: 0.35, borderRadius: 999, cursor: 'pointer',
            border: '1px solid', borderColor: value === m ? 'transparent' : 'outline',
            bgcolor: value === m ? 'text.primary' : 'transparent',
            // 22px suits a cursor, not a thumb: taller on a touch screen only, as SegNav does.
            '@media (pointer: coarse)': { py: 0.75 },
          }}>
          <Typography sx={{
            fontSize: TYPE_SCALE.caption, fontWeight: 800,
            color: value === m ? 'background.paper' : 'text.secondary',
          }}>{text}</Typography>
        </Box>
      ))}
    </Box>
  )
}

const valueOf = (t: ZoneTally | undefined, mode: Mode): number =>
  !t ? 0 : mode === 'hits' ? t.hits : mode === 'outs' ? t.outs : t.total

export default function SprayChart({ plays, bats, maxWidth = 520, radar }: {
  plays: readonly WpblSprayPlay[]
  /** The radar's fair balls, for the Radar view beside the zones. Left out, or too few to draw, and
   *  the chart is the zones alone with no switch. */
  radar?: readonly WpblContactBall[]
  /** From the roster. Null or 'S' means no pull rate is claimed; see spraySide. */
  bats?: string | null
  /** SIZED BY WIDTH, NOT HEIGHT. A fixed height letterboxes the fan inside a wide column and
   *  leaves most of the card empty; width-first fills the column and scales down on a phone. */
  maxWidth?: number
}) {
  const [mode, setMode] = useState<Mode>('all')
  const [source, setSource] = useState<Source>('zones')
  const theme = useTheme()
  const radarBalls = useMemo(() => (radar ?? []).filter(b => b.spray != null && b.distance != null && b.distance > 0), [radar])
  const hasRadar = radarBalls.length >= RADAR_MIN

  const profile = useMemo(() => sprayProfile(plays), [plays])
  /**
   * The plays the chart is currently showing, which is what the pull rate has to be measured
   * over too.
   *
   * Measured over ALL batted balls regardless of the mode, the three figures at the top of the
   * breakdown would describe, on Hits, a different set of balls from the list directly beneath
   * them: a hitter reading 56% pull over a list whose zones sum to a different split. Two numbers
   * on one card that disagree about the same question.
   */
  const modePlays = useMemo(
    () => (mode === 'all' ? plays : plays.filter(p => !!p.is_hit === (mode === 'hits'))),
    [plays, mode])
  const pull = useMemo(() => pullProfile(modePlays, bats), [modePlays, bats])

  const byZone = useMemo(() => {
    const m = new Map<SprayZone, ZoneTally>()
    for (const z of profile.zones) m.set(z.zone, z)
    return m
  }, [profile])

  const max = useMemo(
    () => Math.max(1, ...profile.zones.map(z => valueOf(z, mode))),
    [profile, mode])

  // THE DENOMINATOR IS THE ZONES, NOT THE PROFILE'S TOTALS. `profile.hits` counts every hit
  // including the ones whose wording named no direction, so dividing by it would leave the
  // shares adding up to less than 100 and quietly blame the difference on the zones.
  const placedInMode = useMemo(
    () => profile.zones.reduce((n, z) => n + valueOf(z, mode), 0),
    [profile, mode])

  // The switch between the scorer's zones and the radar's points: one row of pills, the view first
  // and the zones' filter after it, so both charts open on the same line.
  const sourcePills = hasRadar && (
    <Pills<Source> options={SOURCES} value={source} onChange={setSource} />
  )
  if (hasRadar && (source === 'radar' || profile.placed === 0)) {
    return (
      <Box>
        <Box sx={{ display: 'flex', gap: 1.5, mb: 1, flexWrap: 'wrap' }}>{sourcePills}</Box>
        <RadarView balls={radarBalls} bats={bats} maxWidth={maxWidth} />
      </Box>
    )
  }

  if (profile.placed === 0) {
    return (
      <Typography sx={{ fontSize: TYPE_SCALE.caption, color: 'text.disabled' }}>
        No data
      </Typography>
    )
  }

  // Opacity, floored so a zone with one ball in it is still visibly different from an empty
  // one. Linear in share of the busiest zone: this is a count, not a rate, and a perceptual
  // curve here would make a hot zone look hotter than it is.
  const shade = (n: number) => (n === 0 ? 0 : 0.18 + 0.72 * (n / max))

  // THE NUMBER HAS TO BEAT ITS OWN BACKGROUND. With the count and the zone under it both
  // `currentColor`, a zone's figure fades out exactly as that zone gets busier and the hottest
  // cell on the chart is the least readable thing on it. The fill is the heat and the number is
  // the fact; they cannot be the same ink.
  //
  // THE THRESHOLD IS CALIBRATED FOR LIGHT MODE AND ONLY LIGHT MODE, which is why one constant
  // does for both. In dark mode `text.primary` is already near-white, so both branches return
  // a light ink and where the line sits changes nothing. In light mode it is near-black, and
  // the crossover is the only thing standing between a mid-red zone and an unreadable figure:
  // at 0.5 the middle of the scale prints white on medium red, which is the worst pairing on
  // the card.
  const inkFor = (n: number) => (shade(n) >= 0.62 ? '#fff' : theme.palette.text.primary)

  /**
   * A zone's share of the balls on screen.
   *
   * ROUNDED, BUT NEVER TO ZERO. A single ball in a season is 2% of a busy hitter's chart and
   * about 0.7% of the league's, and printing "0%" over a zone that visibly has something in it
   * reads as a bug rather than as a small number.
   */
  const pct = (n: number): string => {
    if (!placedInMode) return ''
    const p = (n / placedInMode) * 100
    return p < 1 ? '<1%' : `${Math.round(p)}%`
  }

  /**
   * The heat color, and it is deliberately NOT the section accent.
   *
   * Every other chart in this section is drawn in the WPBL blue, which is exactly the problem:
   * on a player page the accent is already carrying the team, the header band and half the
   * furniture, so a blue field reads as more chrome. Red is the convention for a spray chart
   * anyway, and it is the only warm thing on the page, which is what makes the busy zones the
   * first thing the eye lands on.
   *
   * Two of them, because one red cannot serve both themes: the darker one holds up against
   * white, the brighter one against a near-black card.
   */
  const heat = theme.palette.mode === 'dark' ? '#ef4444' : '#d92020'

  const line = theme.palette.divider
  const faint = theme.palette.text.disabled
  const [lfx, lfy] = polar(R_OUT, -SPAN)
  const [rfx, rfy] = polar(R_OUT, SPAN)

  return (
    <Box>
      <Box sx={{ display: 'flex', gap: 1.5, mb: 1, flexWrap: 'wrap' }}>
        {sourcePills}
        <Pills<Mode> options={MODES} value={mode} onChange={setMode} />
      </Box>

      {/* THE PICTURE, AND BESIDE IT ON A DESKTOP WHAT THE PICTURE CANNOT SAY: pull / center /
      oppo and how many balls it is made of. There used to be a bar per zone here too, which put
      every zone's share on the page twice, a few inches apart, beside the wedges already printing
      it; the field is the one place those figures are read.

      It stacks below `md`, where the card is a sheet and there is no width to share. Above it,
      the figures WRAP under the picture where the two do not fit side by side (the player page's
      half-width chart cell): kept on the row, they squeezed a 400px field to 222px. */}
      <Box sx={{
        display: 'flex', flexDirection: { xs: 'column', md: 'row' }, flexWrap: { md: 'wrap' },
        alignItems: { md: 'center' }, gap: { xs: 1, md: 2.5 },
      }}>
      <Box
        component="svg" viewBox={`0 0 ${VW} ${VH}`}
        role="img"
        aria-label={`Where this batter put the ball: ${profile.zones
          .map(z => `${valueOf(z, mode)} to ${z.zone}`).join(', ')}.`}
        /* Counts, not shares: the figure on screen is a percentage, but the underlying record
           is the number of balls and that is what a reader listening to this wants. */
        sx={{
          width: '100%', maxWidth, height: 'auto', display: 'block', mx: { xs: 'auto', md: 0 },
          // NOT GROWN ON A DESKTOP. Grown and centered, the fan sat mid-column and Pull / Center /
          // Oppo floated at the far edge, a column's width from the picture they describe.
          flex: { md: '0 1 auto' }, minWidth: 0,
          color: heat,
        }}
      >
        {/* The dirt, UNDER the zones rather than over them, so an empty infield still reads as
            an infield instead of as a hole in the fan. */}
        <path d={sector(-SPAN, SPAN, 0, R_DIRT)} fill={faint} opacity={0.12} />
        {/* The catcher's ground gets the same treatment, or the one zone outside fair
            territory is the one blank thing on a chart that otherwise tiles the field. */}
        <path d={sector(135, 225, 0, R_BACKSTOP)} fill={faint} opacity={0.12} />

        <path
          d={`M${CX} ${CY} ${BASES.map(([r, a]) => { const [x, y] = polar(r, a); return `L${x} ${y}` }).join(' ')} Z`}
          fill="none" stroke={line} strokeWidth={1.5} />
        {([[0, 0], ...BASES] as ReadonlyArray<[number, number]>).map(([r, a], i) => {
          const [x, y] = polar(r, a)
          return <rect key={i} x={x - 4} y={y - 4} width={8} height={8} fill={line}
            transform={`rotate(45 ${x} ${y})`} />
        })}

        {/* EVERY ZONE, TILING THE WHOLE FIELD. An empty one is drawn at zero opacity over the
            ground beneath it, which is why nothing here is ever blank. */}
        {ALL_ZONES.map(z => {
          const [a1, a2, r0, r1] = ZONE_SHAPE[z]
          return (
            <path key={z} d={sector(a1, a2, r0, r1)} fill="currentColor"
              opacity={shade(valueOf(byZone.get(z), mode))}
              stroke={line} strokeWidth={0.75} />
          )
        })}

        {/* THE OUTLINE OF THE FIELD ON TOP, THE DIAMOND UNDERNEATH. The diamond crosses the
        infield band at exactly the radius the figures live at, so drawn over the shading
        it runs a line through every infield label. Beneath them it still says "this is a
        ballfield" wherever the shading is light, and gets out of the way where it is not.
        The foul lines, the fence and the dirt's edge stay on top: those are the outline,
        and an outline a busy zone can swallow is not one. */}
        <line x1={CX} y1={CY} x2={lfx} y2={lfy} stroke={line} strokeWidth={1.5} />
        <line x1={CX} y1={CY} x2={rfx} y2={rfy} stroke={line} strokeWidth={1.5} />
        <path d={sector(-SPAN, SPAN, R_OUT - 1.5, R_OUT)} fill={line} />
        <path d={sector(-SPAN, SPAN, R_DIRT - 1, R_DIRT)} fill={line} opacity={0.7} />

        {/* Figures last, so nothing can be painted over a number. */}
        {ALL_ZONES.map(z => {
          const n = valueOf(byZone.get(z), mode)
          const [x, y] = centerOf(z)
          const named = NAMED_INSIDE.includes(z)
          // AN EMPTY POSITION IS THE HARDEST THING ON THE CHART TO READ. In the faintest ink the
          // theme has, at 9px, over ground that is nearly the page color, it cannot be read, and in
          // Hits mode most of the infield is empty, so most of the labels are that case.
          // `text.secondary` is the quietest color that is still meant to be read, which is what a
          // label is.
          const ink = n === 0 ? theme.palette.text.secondary : inkFor(n)
          return (
            <g key={`f-${z}`}>
              {named && (
                <text x={x} y={y - (n === 0 ? 0 : 10)} textAnchor="middle" dominantBaseline="central"
                  fontSize={ZONE_FONT} fontWeight={800} fill={ink}>{z}</text>
              )}
              {n > 0 && (
                <text x={x} y={named ? y + 6 : y} textAnchor="middle" dominantBaseline="central"
                  fontSize={14} fontWeight={800} fill={ink}>{pct(n)}</text>
              )}
            </g>
          )
        })}

        {/* Outfield names outside the fence, so the picture reads without a legend. */}
        {OUTFIELD_ZONES.map(z => {
          const [a1, a2] = ZONE_SHAPE[z]
          const [x, y] = polar(R_LABEL, (a1 + a2) / 2)
          return (
            <text key={`n-${z}`} x={x} y={y} textAnchor="middle" dominantBaseline="central"
              fontSize={ZONE_FONT} fontWeight={800} fill={theme.palette.text.secondary}>{z}</text>
          )
        })}
      </Box>

      <Box sx={{ flex: { md: '0 0 auto' }, width: { md: chromePx(210) }, minWidth: 0 }}>
        {/* WHERE THE MISSING FIGURE IS, rather than in the note at the foot of the card. "Pull"
        is defined by which box the batter stood in, and the feed records a switch hitter's
        handedness only on the roster, never per plate appearance. Eight players are in that
        position, and a blank explained a paragraph away from it is not explained. The tile reads
        as the others do, a label over a figure, and the reason is a definition behind the dot:
        it was a sentence in brackets until Oct 21, 2026 (labels, not narration). */}
        {pull.pullPct == null && profile.placed > 0 && (
          <Box sx={{ mb: 1 }}>
            {/* A div, because the InfoDot inside is one: a <p> holding a <div> is invalid HTML. */}
            <Typography component="div" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, ...CARD_TYPE.column, color: 'text.disabled' }}>
              Pull
              <InfoDot label="Why no pull share" text="Switch hitter. The feed records which side a switch hitter bats from only on the roster, not per plate appearance, so pull and opposite field cannot be told apart." />
            </Typography>
            <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 900, color: 'text.secondary' }}>—</Typography>
          </Box>
        )}
        {pull.pullPct != null && (
          <Box sx={{ display: 'flex', gap: 1.5, mb: 1 }}>
            {([['Pull', pull.pull], ['Center', pull.center], ['Oppo', pull.oppo]] as const).map(([label, n]) => (
              <Box key={label} sx={{ minWidth: 0 }}>
                <Typography sx={{ ...CARD_TYPE.column, color: 'text.disabled' }}>
                  {label}
                </Typography>
                <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 900, fontVariantNumeric: 'tabular-nums' }}>
                  {Math.round((n / pull.total) * 100)}%
                </Typography>
              </Box>
            ))}
          </Box>
        )}
        {/* THE DENOMINATOR, because the field shows shares and a share with no count behind it
            cannot be judged: 100% of one ball and 44% of thirty-two look equally confident. Only
            the count the shares are of: what could not be placed is on the source line below, so
            "64 of 64 placed" said nothing, and on Hits it read "22 of 64" as if 42 were missing. */}
        <Typography sx={{ fontSize: TYPE_SCALE.caption, color: 'text.disabled', mt: 0.75, display: 'block' }}>
          {placedInMode} {mode === 'hits' ? (placedInMode === 1 ? 'hit' : 'hits')
            : mode === 'outs' ? (placedInMode === 1 ? 'out' : 'outs')
              : placedInMode === 1 ? 'batted ball' : 'batted balls'}
        </Typography>
      </Box>
      </Box>

      {/* ONE LINE, AND IT STILL HAS TO SAY THE HONEST THING. The zones are read out of the
      scorer's words rather than measured, and a reader who takes them for coordinates has
      been misled by us. Left out: the explanation of WHY the league has none, which is our
      problem rather than the reader's, and the switch-hitter caveat, which sits on the Pull
      tiles where the figure it explains is missing. The count that could not be placed
      stays, because a chart quietly dropping what it cannot read claims a completeness it
      does not have. */}
      <Typography sx={{ fontSize: TYPE_SCALE.caption, color: 'text.disabled', mt: 0.5, lineHeight: 1.5 }}>
        Source: play descriptions, not measured locations
        {profile.unplaced > 0 && ` · ${profile.unplaced} not placed`}
      </Typography>
    </Box>
  )
}

// ─── The radar's view ──────────────────────────────────────────────────────────
//
// WHERE EACH TRACKED BALL LANDED, from the league's in-park radar: its direction off the bat
// (degrees from straight away center, negative toward third base) and its distance. Unlike the
// zones these are measured coordinates, so they are drawn as points, at true scale: the field is the
// same 440 box and fan, with the fence arc at FENCE_FT and the diamond 90 feet a side. No real fence
// is drawn: the league's parks differ and the feed does not say where theirs stand, so the arc is a
// distance ring like the two inside it.

/** Tracked balls a batter needs before the Radar view is offered. */
const RADAR_MIN = 10
const FENCE_FT = 350
const PX_PER_FT = R_OUT / FENCE_FT

function RadarView({ balls, bats, maxWidth }: { balls: readonly WpblContactBall[]; bats?: string | null; maxWidth: number }) {
  const theme = useTheme()
  const { units } = useUnits()
  const heat = theme.palette.mode === 'dark' ? '#ef4444' : '#d92020'
  const line = theme.palette.divider
  const faint = theme.palette.text.disabled
  const inFrame = (b: WpblContactBall) => b.distance! <= FENCE_FT && Math.abs(b.spray!) <= SPAN + 5
  const shown = balls.filter(inFrame)
  const outside = balls.length - shown.length
  const hard = balls.filter(b => b.exit >= WPBL_HARD_HIT_MPH).length
  // Pull and opposite field by the radar's angle, Statcast's thirds: within 15 degrees of center is
  // center. A right-handed batter pulls toward third base. No side for a switch hitter (spraySide).
  const side = bats === 'R' || bats === 'L' ? bats : null
  let pull = 0, center = 0, oppo = 0
  for (const b of balls) {
    if (Math.abs(b.spray!) < 15) center++
    else if ((b.spray! < 0) === (side === 'R')) pull++
    else oppo++
  }
  const [lfx, lfy] = polar(R_OUT, -SPAN)
  const [rfx, rfy] = polar(R_OUT, SPAN)
  const base = 90 * PX_PER_FT
  const bases: ReadonlyArray<[number, number]> = [[base, 45], [base * Math.SQRT2, 0], [base, -45]]
  const pctOf = (n: number) => `${Math.round(100 * n / balls.length)}%`
  return (
    <Box>
      <Box sx={{
        display: 'flex', flexDirection: { xs: 'column', md: 'row' }, flexWrap: { md: 'wrap' },
        alignItems: { md: 'center' }, gap: { xs: 1, md: 2.5 },
      }}>
        {/* Cut at home plate: the zones' box runs on below it for the catcher's ground, which no
            fair ball reaches, and kept here it was an empty band under the field. */}
        <Box component="svg" viewBox={`0 0 ${VW} ${CY + 8}`} role="img"
          aria-label={`${balls.length} tracked fair balls by where they landed`}
          sx={{ width: '100%', maxWidth, height: 'auto', display: 'block', mx: { xs: 'auto', md: 0 }, flex: { md: '0 1 auto' }, minWidth: 0 }}>
          <path d={sector(-SPAN, SPAN, 0, R_OUT)} fill={faint} opacity={0.06} />
          <path d={`M${CX} ${CY} ${bases.map(([r, a]) => { const [x, y] = polar(r, a); return `L${x} ${y}` }).join(' ')} Z`}
            fill={faint} fillOpacity={0.12} stroke={line} strokeWidth={1.5} />
          <line x1={CX} y1={CY} x2={lfx} y2={lfy} stroke={line} strokeWidth={1.5} />
          <line x1={CX} y1={CY} x2={rfx} y2={rfy} stroke={line} strokeWidth={1.5} />
          {[100, 200, 300, FENCE_FT].map(ft => {
            const r = ft * PX_PER_FT
            const [x1, y1] = polar(r, -SPAN), [x2, y2] = polar(r, SPAN)
            const [tx, ty] = polar(r + 4, SPAN)
            return (
              <g key={ft}>
                <path d={`M${x1} ${y1} A${r} ${r} 0 0 1 ${x2} ${y2}`} fill="none" stroke={line}
                  strokeWidth={ft === FENCE_FT ? 1.5 : 1} strokeDasharray={ft === FENCE_FT ? undefined : '4 4'} />
                {ft !== FENCE_FT && (
                  <text x={tx + 4} y={ty} dominantBaseline="central" fontSize={ZONE_FONT} fontWeight={800}
                    fill={theme.palette.text.secondary}>{fmtDistance(ft, units)}</text>
                )}
              </g>
            )
          })}
          {shown.map((b, i) => {
            const [x, y] = polar(b.distance! * PX_PER_FT, b.spray!)
            const isHard = b.exit >= WPBL_HARD_HIT_MPH
            return (
              <circle key={i} cx={x} cy={y} r={5} fill={heat} fillOpacity={isHard ? 0.85 : 0} stroke={heat} strokeWidth={1.5}>
                <title>{`${fmtDistance(b.distance!, units)} ${distanceUnit(units)}, ${fmtSpeed(b.exit, units)} ${speedUnit(units)}`}</title>
              </circle>
            )
          })}
        </Box>

        <Box sx={{ flex: { md: '0 0 auto' }, width: { md: chromePx(210) }, minWidth: 0 }}>
          {side && (
            <Box sx={{ display: 'flex', gap: 1.5, mb: 1 }}>
              {([['Pull', pull], ['Center', center], ['Oppo', oppo]] as const).map(([label, n]) => (
                <Box key={label} sx={{ minWidth: 0 }}>
                  <Typography sx={{ ...CARD_TYPE.column, color: 'text.disabled' }}>{label}</Typography>
                  <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 900, fontVariantNumeric: 'tabular-nums' }}>{pctOf(n)}</Typography>
                </Box>
              ))}
            </Box>
          )}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mt: 0.75 }}>
            <Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: heat, flexShrink: 0 }} />
            <Typography sx={{ fontSize: TYPE_SCALE.caption, color: 'text.disabled' }}>
              Hard-hit, {hardHitText(units)}+ {speedUnit(units)}: {hard}
            </Typography>
          </Box>
          <Typography sx={{ fontSize: TYPE_SCALE.caption, color: 'text.disabled', mt: 0.5, display: 'block' }}>
            {balls.length} tracked balls
          </Typography>
        </Box>
      </Box>
      <Typography sx={{ fontSize: TYPE_SCALE.caption, color: 'text.disabled', mt: 0.5, lineHeight: 1.5 }}>
        Source: the league&apos;s in-park radar{outside > 0 && ` · ${outside} outside the frame`}
      </Typography>
    </Box>
  )
}
