import { useDark } from '../ui/useDark'
import { useId, useMemo, useState, useRef, useEffect } from 'react'
import { Box, Skeleton, Typography } from '@mui/material'
import { useReducedMotion } from '../AccessibilityContext'
import { wpblAccent } from './constants'
import { CARD_BORDER, INNER_BORDER } from './ui'
import {
  TEAM_SPEC_AXES, TEAM_SPEC_MIN_GAMES, formatSpecStat, specHighlights, specRank, specDirectionHint,
  type TeamSpecKey, type TeamSpecs,
} from './derive/teamSpec'
import type { WpblTeam } from './types'
import { typePx } from '../ui/scale'
import { TYPE_SCALE } from '../ui/card'

// The spec chart. Six spokes, one polygon per team, drawn as SVG because the repo has no chart
// library and a hexagon does not justify adding one: the whole geometry is `pt()` below.
//
// TWO CALLERS, ONE COMPONENT, AND `focusId` IS THE WHOLE DIFFERENCE. Set, it draws that team
// and only that club: the league context comes from the RINGS, whose midpoint is the league
// average by construction, not from three more polygons. The other three as faint dashed
// outlines are noise, because a spec chart is read as a silhouette and four overlapping ones
// have no silhouette. Unset, every team is drawn solid, which is the Teams grid, where there is
// no subject and the comparison is the point.
//
// WHY THE POLYGON IS NOT ALSO THE ACCESSIBLE VERSION. A radar is a picture of six numbers, and a
// screen reader gets nothing from a `points` attribute, so the numbers are also rendered as a
// real list beside it on the team page and as an SVG <desc> here. Do not delete the desc to
// tidy the markup: it is the only thing a non-visual reader gets from this file.

/** Where a spoke's end lands. `-PI/2` starts the first axis at twelve o'clock, and the rest run
 *  clockwise, which is the direction a reader expects a spec chart to be labeled in. */
function pt(cx: number, cy: number, r: number, i: number, n: number): [number, number] {
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / n
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
}

const polygon = (cx: number, cy: number, R: number, values: number[]): string =>
  values.map((v, i) => pt(cx, cy, (R * v) / 100, i, values.length).map(n => n.toFixed(1)).join(',')).join(' ')

/**
 * The shape MORPHS from one team to the next instead of cutting.
 *
 * WHY IT IS WORTH THE CODE. The four buttons above this chart exist to be tapped back and
 * forth, and the whole claim of a spec chart is that a team has a recognizable silhouette. Cut
 * between two hexagons and a reader gets two pictures to remember and compare; tween between
 * them and they get the DIFFERENCE, drawn: the Speed spoke visibly collapsing as you go from
 * New York to San Francisco says more than either shape does standing still.
 *
 * `requestAnimationFrame` rather than a CSS transition, because there is no CSS to hang it on.
 * A polygon's `points` is not an animatable property, and the `d` of a path only became one
 * recently enough that it is not worth the browser matrix. Interpolating is trivial here in any
 * case: every team has the same six spokes in the same order, so it is six lerps and no path
 * matching at all.
 *
 * STATE, NOT A REF WRITING THE ATTRIBUTE. Mutating `points` behind React's back is smoother by
 * a re-render or two and breaks the moment anything else re-renders this component mid-flight,
 * which would snap the shape to its target. Two dozen renders of thirty SVG nodes over a third
 * of a second is not a cost worth that.
 *
 * Returns the target unchanged when `enabled` is false, which covers both the Teams grid (four
 * static polygons, nothing to morph between) and a reader who has asked for reduced motion.
 */
export const MORPH_MS = 380
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3)

export function useMorphedScores(target: number[] | null, enabled: boolean): number[] | null {
  const [shown, setShown] = useState(target)
  // What is currently ON SCREEN, which is where the next tween starts from. Not the previous
  // target: tapping a third team mid-flight has to set off from the half-drawn shape, or the
  // polygon jumps backwards to where the last one finished before setting out again.
  const fromRef = useRef(target)
  const key = target ? target.join(',') : ''

  useEffect(() => {
    if (!target) { setShown(null); fromRef.current = null; return }
    const from = fromRef.current
    if (!enabled || !from || from.length !== target.length) {
      setShown(target); fromRef.current = target
      return
    }
    // Already there: the first mount, and any re-run where the shape did not actually move.
    // Without this, every mount schedules a frame and a timer to tween a team into itself.
    if (from.every((v, i) => v === target[i])) return
    let raf = 0
    const start = performance.now()
    const finish = () => { fromRef.current = target; setShown(target) }
    const tick = (now: number) => {
      const e = easeOutCubic(Math.min(1, (now - start) / MORPH_MS))
      if (e >= 1) { finish(); return }
      const next = target.map((v, i) => from[i] + (v - from[i]) * e)
      fromRef.current = next
      setShown(next)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    // THE TIMER IS WHAT GUARANTEES ARRIVAL, and it is not belt and braces. A hidden or
    // backgrounded tab does not throttle `requestAnimationFrame`, it stops calling it
    // altogether, so a switch made while the tab is not on screen would leave the polygon
    // frozen on the previous team forever, with that team's shape sitting under the new team's
    // name and numbers. A page rendered in a hidden pane shows exactly that: without the timer
    // the chart never moves. Timers are only throttled, never stopped, so this lands the shape
    // whatever the browser decided to do with the frames.
    const backstop = setTimeout(finish, MORPH_MS + 120)
    return () => { cancelAnimationFrame(raf); clearTimeout(backstop) }
    // `key` rather than `target`: the array is rebuilt on every render and would restart the
    // tween forever.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled])

  return shown
}

export interface TeamSpecRadarProps {
  specs: TeamSpecs
  teams: WpblTeam[]
  /** The one team to draw. Null on the Teams grid, where every team is drawn. */
  focusId?: string | null
  /** Ring radius in px. The box adds the label margins below. */
  radius?: number
  showLabels?: boolean
  /**
   * The team's own number for each axis, printed under the trait name.
   *
   * This is the phone layout. With the numbers on the spokes the six-row readout beside the
   * chart has nothing left to say that the chart is not already saying, so it comes off: on a
   * 390px screen that table takes 121px of the 312px the whole block spends, and squeezes the
   * chart it explains to 210px inside a 358px column. The league value is the one thing lost,
   * and it is not really lost, because the middle ring IS the league average.
   */
  values?: Partial<Record<TeamSpecKey, string>> | null
  /** The axis a reader has tapped, drawn brighter with its spoke picked out. */
  selected?: TeamSpecKey | null
  /** Tapping a label. Tapping the selected one again clears it, so there is always a way back
   *  to the summary without hunting for a close button. */
  onSelect?: (key: TeamSpecKey | null) => void
}

/**
 * Room for the labels, and the two are NOT the same number.
 *
 * The four side labels hang outward from a spoke at 60 degrees off vertical, so most of a word
 * sits beyond the ring: "Contact" is about 58px at this size, and a uniform 40px margin cuts it
 * to "Conta". The top and bottom labels are centered on their spoke and need only their own line
 * height. A single padding wide enough for the sides would waste 40px of vertical on a chart
 * that is already fighting for it, so the box is deliberately not square.
 */
const LABEL_GAP = 14
/**
 * Horizontal reserve, PER SIDE, because the six words are not the same length.
 *
 * The right-hand labels are "Contact" and "Eye", the left-hand ones "Glove" and "Arms", and at
 * 12px bold the longest of those is 47px against 35. One HPAD for both leaves 30px of air on
 * the left and 17 on the right: the hexagon sits at the exact center of its box while the INK
 * does not, which reads as the chart being off-center. Reserving each side for its own longest
 * word puts the ink back in the middle. Both are measured against the words rather than the
 * values: the values are at most six characters and always narrower than the word above them,
 * and the longest stat name never renders here.
 */
const HPAD_L = 50
const HPAD_R = 62
const VPAD = 26

/** Extra room when a label is two lines (trait over value) rather than one. The side labels
 *  gain nothing horizontally, since the value is always narrower than the word above it.
 *
 *  8, not 16, because the blocks are centered on their anchors: the top label needs only half a
 *  line below its anchor, and 16 leaves 13px of dead margin at each end of a chart that is
 *  already the tallest thing on the phone layout. At 8 the outermost text clears the box by 5px
 *  top and 6px bottom. */
const VALUE_VPAD = 8

/**
 * The distance between the two baselines of a label, and the drop from a point to the baseline
 * of a single line centered on it.
 *
 * These exist because a two-line label has to be CENTERED ON ITS ANCHOR. Placing both baselines
 * downward from the anchor (`y + 4` and `y + 18`) hangs every block below the point it belongs
 * to. That is invisible with one line and obvious with two, because the anchor itself moves
 * radially: it is above the spoke on the upper axes and below it on the lower ones, so a block
 * growing downward lands centered on Contact and Glove and 13.5px too low on Eye and Arms.
 * Measured on a phone, block center against spoke end: Power 14.5 above, Contact 0.5 above,
 * Eye 13.5 BELOW, Speed 27.5 below, with 13px of air above the top label and 0 below the
 * bottom one. A vertical `shift` on the top and bottom labels would only paper over the same
 * thing from the other end.
 */
const LINE = 14
const CAP = 4

/** A tap target around each label. 44px is the smallest thing a thumb reliably hits, and the
 *  words themselves are 34 to 58px wide by 14 tall, so the box has to be drawn rather than
 *  inherited from the text. Transparent, and only present when there is a handler. */
const HIT_W = 76
const HIT_H = 44

/** The box the chart draws in. */
function radarBox(radius: number, showLabels: boolean, withValues: boolean) {
  const padL = showLabels ? HPAD_L : 8
  const padR = showLabels ? HPAD_R : 8
  return {
    w: radius * 2 + padL + padR,
    h: (radius + (showLabels ? VPAD + (withValues ? VALUE_VPAD : 0) : 8)) * 2,
  }
}

export function TeamSpecRadar({
  specs, teams, focusId = null, radius = 96, showLabels = true,
  values = null, selected = null, onSelect,
}: TeamSpecRadarProps) {
  const isDark = useDark()
  const titleId = useId()
  const n = TEAM_SPEC_AXES.length
  const padL = showLabels ? HPAD_L : 8
  const { w, h } = radarBox(radius, showLabels, values != null)
  // NOT w / 2: the two reserves differ, so the ring's center is offset from the box's.
  const cx = radius + padL
  const cy = h / 2

  const byId = useMemo(() => new Map(teams.map(t => [t.id, t])), [teams])
  const ordered = useMemo(() => {
    const rows = specs.rows.filter(r => byId.has(r.teamId))
    return focusId ? rows.filter(r => r.teamId === focusId) : rows
  }, [specs, byId, focusId])

  // Only the single-team chart morphs. The Teams grid draws four polygons that never change,
  // and a reader who has asked for less motion gets the cut.
  // The Settings toggle as well as the OS: the media query alone ignored a reader who asked here.
  const reduceMotion = useReducedMotion()
  const focusTarget = useMemo(
    () => (focusId && ordered.length === 1 ? TEAM_SPEC_AXES.map(a => ordered[0].score[a.key]) : null),
    [focusId, ordered])
  const morphed = useMorphedScores(focusTarget, !reduceMotion)

  const grid = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.12)'
  const gridMid = isDark ? 'rgba(255,255,255,0.26)' : 'rgba(0,0,0,0.22)'
  const labelFill = isDark ? 'rgba(255,255,255,0.62)' : 'rgba(0,0,0,0.58)'
  // The number is the thing being read, so it gets full-strength ink while the trait name
  // beside it stays secondary. Both drop to the team's color on the tapped axis.
  const valueFill = isDark ? 'rgba(255,255,255,0.92)' : 'rgba(0,0,0,0.88)'
  const focusColor = focusId && byId.has(focusId) ? wpblAccent(focusId, isDark) : null

  const desc = ordered.map(r => {
    const t = byId.get(r.teamId)!
    return `${t.name}: ${TEAM_SPEC_AXES.map(a => `${a.label} ${r.score[a.key]}`).join(', ')}`
  }).join('. ')

  return (
    <Box
      component="svg"
      role="img"
      aria-labelledby={titleId}
      viewBox={`0 0 ${w} ${h}`}
      sx={{ width: '100%', height: 'auto', display: 'block', maxWidth: w, mx: 'auto' }}
    >
      <title id={titleId}>
        {focusId && byId.get(focusId)
          ? `${byId.get(focusId)!.name} team profile against the league average, six traits`
          : 'All four teams compared on six traits'}
      </title>
      <desc>{desc}</desc>

      {[0.25, 0.5, 0.75, 1].map(f => (
        <polygon
          key={f}
          points={polygon(cx, cy, radius, Array(n).fill(f * 100))}
          fill="none"
          stroke={f === 0.5 ? gridMid : grid}
          strokeWidth={1}
        />
      ))}
      {Array.from({ length: n }, (_, i) => {
        const [x, y] = pt(cx, cy, radius, i, n)
        const on = selected === TEAM_SPEC_AXES[i].key
        return (
          <line key={i} x1={cx} y1={cy} x2={x.toFixed(1)} y2={y.toFixed(1)}
            stroke={on ? gridMid : grid} strokeWidth={on ? 2 : 1} />
        )
      })}

      {ordered.map(r => {
        const t = byId.get(r.teamId)!
        const color = wpblAccent(t.id, isDark)
        return (
          <polygon
            // ONE STABLE KEY WHILE FOCUSED, so React reuses the same node from team to team.
            // Keyed by team it would be a different element each time, which unmounts the shape
            // mid-tween and puts the new one straight at its target: the morph would be written
            // and never seen.
            key={focusId ? 'focus' : r.teamId}
            points={polygon(cx, cy, radius, morphed ?? TEAM_SPEC_AXES.map(a => r.score[a.key]))}
            fill={color}
            // A single team can afford a solid-looking fill. Four overlapping ones cannot: at
            // anything above about 0.15 the middle of the Teams chart turns to mud and the
            // outlines stop being readable through it.
            fillOpacity={focusId ? 0.3 : 0.13}
            stroke={color}
            strokeWidth={2}
            strokeLinejoin="round"
            // The colors are CSS paint properties, so they tween for free. Same duration as
            // the shape, or the team's red arrives while the hexagon is still New York's.
            style={reduceMotion ? undefined : { transition: `fill ${MORPH_MS}ms ease, stroke ${MORPH_MS}ms ease` }}
          />
        )
      })}

      {showLabels && TEAM_SPEC_AXES.map((a, i) => {
        const [x, y] = pt(cx, cy, radius + LABEL_GAP, i, n)
        // The two spokes on the vertical are centered; the four on the sides hang off their own
        // side, or a long word crosses back over the polygon it is labeling.
        const anchor = Math.abs(x - cx) < 1 ? 'middle' : x > cx ? 'start' : 'end'
        const on = selected === a.key
        // Centered on the anchor, so a two-line block reaches as far above the point as below it
        // and every label sits the same way round its own spoke. See LINE / CAP.
        const stacked = values?.[a.key] != null
        const first = y + CAP - (stacked ? LINE / 2 : 0)
        const label = (
          <>
            <text x={x.toFixed(1)} y={first.toFixed(1)} textAnchor={anchor}
              fontSize={12} fontWeight={700} fill={on ? focusColor ?? labelFill : labelFill}>
              {a.label}
            </text>
            {stacked && (
              <text x={x.toFixed(1)} y={(first + LINE).toFixed(1)} textAnchor={anchor}
                fontSize={12.5} fontWeight={800} fill={on ? focusColor ?? valueFill : valueFill}
                style={{ fontVariantNumeric: 'tabular-nums' }}>
                {values![a.key]}
              </text>
            )}
          </>
        )
        if (!onSelect) return <g key={a.key}>{label}</g>
        return (
          <g key={a.key} role="button" tabIndex={0}
            aria-pressed={on}
            // The direction hint belongs here more than anywhere: a screen reader is given the
            // number with no polygon to read the direction off.
            aria-label={`${a.label}, ${a.stat}${values?.[a.key] ? ` ${values[a.key]}` : ''}${specDirectionHint(a) ? `, ${specDirectionHint(a)}` : ''}`}
            style={{ cursor: 'pointer' }}
            onClick={() => onSelect(on ? null : a.key)}
            onKeyDown={e => {
              if (e.key !== 'Enter' && e.key !== ' ') return
              e.preventDefault()
              onSelect(on ? null : a.key)
            }}>
            {/* The thumb target. The words are 34 to 58px wide and 14 tall, which is well under
                the 44px a finger reliably lands on, so the box is drawn rather than inherited
                from the text. Transparent, and never in the way when nothing can be tapped. */}
            <rect
              x={(anchor === 'start' ? x - 8 : anchor === 'end' ? x - HIT_W + 8 : x - HIT_W / 2).toFixed(1)}
              y={(y - HIT_H / 2).toFixed(1)}
              width={HIT_W} height={HIT_H} fill="transparent"
            />
            {label}
          </g>
        )
      })}
    </Box>
  )
}

const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th']

const DETAIL_SHELL = {
  px: 1.25, py: 0.9, borderRadius: 2, border: '1px solid', borderColor: INNER_BORDER,
  display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: 0.75, minHeight: 34,
} as const

/**
 * The one line under the chart on a phone, which is what the six-row readout becomes there.
 *
 * TWO STATES, AND THE DEFAULT ONE IS THE POINT. Untapped it names the team's strongest and
 * weakest trait, which is the silhouette said out loud: a reader who does not parse charts gets
 * the same answer the shape gives, in 32px instead of the readout's 121. Tapped, it becomes the
 * detail the wide readout carries in its middle column: the stat behind the axis, the league
 * average, and where the team ranks.
 *
 * The rank is here rather than in the chart because it is the figure a fan actually says. "1st
 * of 4" travels; an ISO of .192 means nothing yet in a league playing its first season.
 */
export function TeamSpecDetail({ specs, teamId, selected, kLabel, scaleK, onClear }: {
  specs: TeamSpecs
  teamId: string
  selected: TeamSpecKey | null
  kLabel: string
  scaleK: (v: number) => number
  onClear: () => void
}) {
  const isDark = useDark()
  const row = specs.byTeam.get(teamId)
  if (!row) return null
  const accent = wpblAccent(teamId, isDark)
  const shell = DETAIL_SHELL

  if (selected) {
    const ax = TEAM_SPEC_AXES.find(a => a.key === selected)!
    const shown = (v: number) => formatSpecStat(selected, selected === 'arms' ? scaleK(v) : v)
    const rank = specRank(specs, teamId, selected)
    return (
      <Box sx={{ ...shell, cursor: 'pointer' }} onClick={onClear} role="button" tabIndex={0}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClear() } }}>
        <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 800, color: accent }}>{ax.label}</Typography>
        <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>
          {selected === 'arms' ? kLabel : ax.stat}
        </Typography>
        <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
          {shown(row.raw[selected])}
        </Typography>
        <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.disabled', fontVariantNumeric: 'tabular-nums' }}>
          League {shown(specs.league[selected])}
        </Typography>
        <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary', ml: 'auto', fontVariantNumeric: 'tabular-nums' }}>
          {ORDINAL[rank] ?? rank} of {specs.rows.length}
        </Typography>
      </Box>
    )
  }

  const high = specHighlights(specs, teamId)
  return (
    <Box sx={shell}>
      {high ? (
        <>
          <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>Best</Typography>
          <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 800, color: accent }}>{high.best.label}</Typography>
          <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', ml: 0.5 }}>Weakest</Typography>
          <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'text.secondary' }}>{high.worst.label}</Typography>
        </>
      ) : (
        <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>Even</Typography>
      )}
    </Box>
  )
}

const NO_SPECS: TeamSpecs = {
  rows: [], byTeam: new Map(), minGames: 0,
  league: Object.fromEntries(TEAM_SPEC_AXES.map(a => [a.key, 0])) as Record<TeamSpecKey, number>,
}
/** Holds each number's line under its label without drawing one. */
const NO_VALUES = Object.fromEntries(TEAM_SPEC_AXES.map(a => [a.key, '\u00a0'])) as Record<TeamSpecKey, string>

/** The chart before its numbers: rings and labels, no shape, at the loaded size. The page drew a
 *  90px dashed box here and then a chart three times that, which moved everything under it by
 *  225px on a phone (Dec 26, 2026). */
export function TeamSpecSkeleton({ narrow, kLabel }: { narrow: boolean; kLabel: string }) {
  if (narrow) {
    return (
      <Box aria-busy sx={{ width: '100%' }}>
        <Box aria-hidden>
          <TeamSpecRadar specs={NO_SPECS} teams={[]} radius={104} values={NO_VALUES} />
          <Box sx={{ mt: 0.75, ...DETAIL_SHELL }}>
            <Skeleton variant="text" width="55%" sx={{ fontSize: TYPE_SCALE.meta }} />
          </Box>
        </Box>
      </Box>
    )
  }
  return (
    <Box aria-busy sx={{ display: 'contents' }}>
      <Box aria-hidden sx={{ width: 260, flexShrink: 0 }}>
        <TeamSpecRadar specs={NO_SPECS} teams={[]} radius={88} />
      </Box>
      <Box aria-hidden sx={{ minWidth: 132 }}>
        <Typography sx={{ fontSize: TYPE_SCALE.caption, mb: 0.5 }}>&nbsp;</Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto', columnGap: 1, rowGap: 0.35, alignItems: 'baseline' }}>
          {TEAM_SPEC_AXES.map(a => (
            <Box key={a.key} sx={{ display: 'contents' }}>
              <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 800, letterSpacing: typePx(0.2), color: 'text.secondary' }}>{a.label}</Typography>
              <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.disabled' }}>{a.key === 'arms' ? kLabel : a.stat}</Typography>
              <Skeleton variant="text" sx={{ width: '6.5em', fontSize: TYPE_SCALE.meta }} />
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  )
}

/** The six numbers as text, beside the chart. Also the whole of what a crawler and a screen
 *  reader get, so it is a real list rather than a second drawing. */
export function TeamSpecReadout({ specs, teamId, kLabel, scaleK }: {
  specs: TeamSpecs
  teamId: string
  /** "K/9" or "K/7", from the reader's basis setting. */
  kLabel: string
  /** Rescales the stored per-9 strikeout rate to that basis. Identity on the default. */
  scaleK: (v: number) => number
}) {
  const row = specs.byTeam.get(teamId)
  if (!row) return null
  const value = (key: TeamSpecKey) => formatSpecStat(key, key === 'arms' ? scaleK(row.raw[key]) : row.raw[key])
  const leagueValue = (key: TeamSpecKey) => formatSpecStat(key, key === 'arms' ? scaleK(specs.league[key]) : specs.league[key])
  return (
    <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'auto 1fr auto', columnGap: 1, rowGap: 0.35, alignItems: 'baseline' }}>
      {TEAM_SPEC_AXES.map(a => (
        <Box key={a.key} sx={{ display: 'contents' }}>
          <Typography component="dt" sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 800, letterSpacing: typePx(0.2), color: 'text.secondary' }}>
            {a.label}
          </Typography>
          <Typography component="dd" sx={{ m: 0, fontSize: TYPE_SCALE.meta, color: 'text.disabled' }}>
            {a.key === 'arms' ? kLabel : a.stat}
          </Typography>
          <Typography component="dd" sx={{ m: 0, fontSize: TYPE_SCALE.meta, fontWeight: 700, fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>
            {value(a.key)}
            {/* The league number in the same cell, because a rate nobody has a feel for yet
                ("11.1% strikeouts") says nothing without the thing it is being measured
                against, and that comparison is the entire chart. */}
            <Box component="span" sx={{ color: 'text.disabled', fontWeight: 600 }}> / {leagueValue(a.key)}</Box>
          </Typography>
        </Box>
      ))}
    </Box>
  )
}

/**
 * What stands in the space when there is no chart. Says WHY rather than rendering an empty box,
 * which reads as a bug.
 *
 * TWO DIFFERENT NOTHINGS, and collapsing them says something false. `teamSpecs` returns null
 * both when the league has not played enough AND when the box-score lines have not arrived yet,
 * and printing the games copy for both reads, on a page whose lines are still in flight,
 * "appears once every team has played 5 games. The league is on 13", which is a sentence
 * arguing with itself. `ready` is what separates them, and it is the caller's `lines` state
 * rather than anything this component can work out.
 */
export function TeamSpecPlaceholder({ minGames, ready = true }: { minGames: number | null; ready?: boolean }) {
  const waiting = !ready
  return (
    // aria-busy while the lines are in flight, as the Home skeletons do: it tells assistive tech
    // the box is mid-update, and it is what the layout sweep waits on before it measures the page.
    <Box aria-busy={waiting || undefined} sx={{
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      gap: 0.5, py: 3, px: 2, borderRadius: 2, border: '1px dashed', borderColor: CARD_BORDER,
    }}>
      <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, color: 'text.secondary' }}>
        Team profile
      </Typography>
      <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.disabled', textAlign: 'center' }}>
        {waiting
          ? 'Loading.'
          : minGames == null
            ? `Min. ${TEAM_SPEC_MIN_GAMES} G per team`
            : `Min. ${TEAM_SPEC_MIN_GAMES} G per team · League: ${minGames}`}
      </Typography>
    </Box>
  )
}
