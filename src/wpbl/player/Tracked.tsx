import { useEffect, useRef, useState } from 'react'
import { Box, Skeleton, Typography, alpha } from '@mui/material'
import { fmtRate, scaleToBasis, type EraBasis } from '../stats'
import { useEraBasis } from '../EraBasisContext'
import { useDark } from '../../ui/useDark'
import { percentileTone } from './percentileTone'
import { PANEL_SECTIONS } from './panelSections'
import { SectionHead } from '../cardParts'
import { InfoDot } from '../../ui/InfoDot'
import { BLOCK_GAP, bleedSx, thSx, tdSx } from '../../ui/playerCard'
import { TYPE_SCALE } from '../../ui/card'
import { rowStripe } from '../../ui/tableRows'
import { useEdgeFade } from '../../ui/edgeFade'
import { fetchWpblTrackedSeasons, getCachedWpblTrackedSeasons, type WpblTrackedSeasonsRead } from '../api'
import type { SeasonScope } from '../season'
import {
  TRACKED_STATS, type TrackedSeasonRow, type TrackedRole, type TrackedSplit, type TrackedStat, type TrackedStatDef,
} from '../derive/trackedSeasonRow'

// The player page's two Tracked blocks: the percentile panel, where each ranked tracked stat stands
// in the league, and a hitter's season by the group of the pitch. Both read one stored row (wpbl_tracked_seasons), never
// the season's pitches.

/**
 * One player's stored Tracked row for a role, in the season and slice on screen. `undefined` while
 * the read is out, null where there is nothing to show: a career (a percentile is one season's), a
 * season the job has not written, or rows an input has changed under since (not `current`).
 */
export function useTrackedSeason(playerId: string, season: number | null, scope: SeasonScope, career: boolean):
  (role: TrackedRole) => TrackedSeasonRow | null | undefined {
  const [read, setRead] = useState<{ id: string; data: WpblTrackedSeasonsRead } | null>(() => {
    const hit = getCachedWpblTrackedSeasons(playerId)
    return hit ? { id: playerId, data: hit } : null
  })
  useEffect(() => {
    let live = true
    fetchWpblTrackedSeasons(playerId).then(data => { if (live) setRead({ id: playerId, data }) })
    return () => { live = false }
  }, [playerId])
  return role => {
    if (career || season == null) return null
    if (read?.id !== playerId) return undefined
    if (!read.data.current) return null
    return read.data.rows.find(r => r.season === season && r.scope === scope && r.role === role) ?? null
  }
}

const fmtFigure = (def: TrackedStatDef, v: number, basis: EraBasis): string => {
  if (def.percent) return `${(v * 100).toFixed(def.places)}%`
  if (def.eraBasis) return (scaleToBasis(v, basis) ?? v).toFixed(def.places)
  if (def.places === 3) return fmtRate(v)
  const text = v.toLocaleString('en-US', { minimumFractionDigits: def.places, maximumFractionDigits: def.places })
  return def.signed && v > 0 ? `+${text}` : text
}

const ordinal = (n: number): string => {
  const tens = n % 100
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'
  return `${n}${suffix}`
}

const defFor = (role: TrackedRole, key: string): TrackedStatDef => {
  const def = TRACKED_STATS.find(d => d.role === role && d.key === key)
  if (!def) throw new Error(`No tracked stat ${role}:${key}`)
  return def
}

/** The sample's unit in the panel's words. The stored ones are the Tracked board's, and three of
 *  them are its own jargon: "located" and "graded" pitches are, to a reader, pitches the radar
 *  caught. Agreed with the owner Dec 13, 2026; the board and the search answers keep theirs. */
const PANEL_UNIT: Record<string, string> = {
  'pitches out of the zone': 'pitches outside the zone',
  'swings in the zone': 'swings at strikes',
  pitches: 'tracked pitches',
  'located pitches': 'tracked pitches',
  'graded pitches': 'tracked pitches',
}

const LABEL_W = '7.75rem'
const VALUE_W = '3.5rem'
/** The circle holds a number up to 100, so it is type-sized. */
const DOT = '1.5rem'

/** Where the circle's left edge sits: inside the track at both ends. Positioned by `left` alone,
 *  never a centering transform (Firefox widens the page by where a transformed box stood). */
const dotLeft = (pct: number) => `calc((100% - ${DOT}) * ${pct.toFixed(3)})`

/** The empty track and the tick at the league's middle, under every row's fill. */
function TrackBase() {
  return (
    <>
      <Box sx={{ position: 'absolute', left: 0, right: 0, top: '50%', height: 6, mt: '-3px', borderRadius: 999, bgcolor: 'action.hover' }} />
      <Box sx={{ position: 'absolute', left: '50%', top: '22%', bottom: '22%', width: '1px', bgcolor: 'text.disabled' }} />
    </>
  )
}

/** A qualified stat: color filling from the left to a circle at the percentile, the number in it. */
function PercentileTrack({ pct, isDark }: { pct: number; isDark: boolean }) {
  const shown = Math.max(1, Math.round(pct * 100))
  const { fill, ink } = percentileTone(shown, isDark)
  return (
    <Box role="img" aria-label={`${ordinal(shown)} percentile`} sx={{ position: 'relative', height: DOT }}>
      <TrackBase />
      <Box sx={{ position: 'absolute', left: 0, top: '50%', height: 6, mt: '-3px', borderRadius: 999, bgcolor: fill, width: `calc(${dotLeft(pct)} + ${DOT} / 2)` }} />
      <Box sx={{
        position: 'absolute', top: 0, left: dotLeft(pct), width: DOT, height: DOT,
        borderRadius: '50%', bgcolor: fill, color: ink, display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: TYPE_SCALE.caption, fontWeight: 800, fontVariantNumeric: 'tabular-nums',
      }}>
        {shown}
      </Box>
    </Box>
  )
}

/** A faded fill: the panel's mark for a stat short of its minimum (the key under the panel says so). */
const faded = (fill: string, isDark: boolean) => alpha(fill, isDark ? 0.5 : 0.42)

/** A stat short of its minimum: a faded bar, in its color, to where the figure would sit among the
 *  qualified, with no circle and no number, so it never reads as a rank (owner's call, Dec 13, 2026,
 *  after a hollow numbered circle and a sample line on every row read as too much). Below half the
 *  minimum the track is empty: a handful of balls can sit anywhere. The sample is in the label
 *  for a screen reader, which has no key to read. */
function ProvisionalTrack({ def, stat, isDark }: { def: TrackedStatDef; stat: TrackedStat; isDark: boolean }) {
  const p = stat.provisional
  const fill = p != null ? percentileTone(Math.max(1, Math.round(p * 100)), isDark).fill : null
  return (
    <Box role="img" aria-label={`Not qualified: ${stat.n} of ${stat.gate} ${PANEL_UNIT[def.unit] ?? def.unit}`}
      sx={{ position: 'relative', height: DOT }}>
      <TrackBase />
      {p != null && fill != null && (
        <Box sx={{ position: 'absolute', left: 0, top: '50%', height: 10, mt: '-5px', borderRadius: 999, bgcolor: faded(fill, isDark), width: `calc(${dotLeft(p)} + ${DOT} / 2)` }} />
      )}
    </Box>
  )
}

/** One stat: its label, the track, the figure. */
function PanelLine({ def, stat, loading, isDark, basis }: {
  def: TrackedStatDef; stat: TrackedStat | null; loading: boolean; isDark: boolean; basis: EraBasis
}) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, height: '1.75rem' }}>
      <Typography sx={{ width: LABEL_W, flexShrink: 0, fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary' }}>
        {def.label}
      </Typography>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        {loading ? <Skeleton variant="text" sx={{ width: '7em', fontSize: TYPE_SCALE.micro }} />
          : stat?.pct != null ? <PercentileTrack pct={stat.pct} isDark={isDark} />
          : stat ? <ProvisionalTrack def={def} stat={stat} isDark={isDark} />
          : <Typography sx={{ fontSize: TYPE_SCALE.micro, color: 'text.secondary' }}>No data</Typography>}
      </Box>
      <Typography sx={{ width: VALUE_W, flexShrink: 0, textAlign: 'right', fontSize: TYPE_SCALE.body, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
        {loading ? <Skeleton variant="text" sx={{ width: '2.5em', ml: 'auto' }} /> : stat ? fmtFigure(def, stat.value, basis) : '—'}
      </Typography>
    </Box>
  )
}

/** The scale's three words over the track column, once above the rows. */
function ScaleHead() {
  return (
    <Box aria-hidden sx={{ display: 'flex', gap: 1, mt: 0.5 }}>
      <Box sx={{ width: LABEL_W, flexShrink: 0 }} />
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', justifyContent: 'space-between', fontSize: TYPE_SCALE.caption, color: 'text.secondary' }}>
        <span>Poor</span><span>Average</span><span>Great</span>
      </Box>
      <Box sx={{ width: VALUE_W, flexShrink: 0 }} />
    </Box>
  )
}

/** The key for the faded bar, drawn under every panel so the panel's height never depends on
 *  whether a row is short of its minimum (the loading panel cannot know). */
function FadedKey({ isDark }: { isDark: boolean }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mt: 0.75 }}>
      <Box sx={{ width: '1.4rem', height: 10, borderRadius: 999, bgcolor: faded(percentileTone(75, isDark).fill, isDark), flexShrink: 0 }} />
      <Typography sx={{ fontSize: TYPE_SCALE.caption, color: 'text.secondary' }}>Faded: not qualified</Typography>
    </Box>
  )
}

/**
 * Where a player stands in the league on each ranked tracked stat, Value and Hitting (with a
 * catcher's Fielding) or Pitching. `rows` gives each role's stored stats, null while the row loads,
 * when the panel is drawn with its real labels (the loading rule in src/CLAUDE.md). `catcher`
 * reserves the Fielding block while loading; once loaded it shows where the row has a catcher's
 * stats.
 */
export function PercentilePanel({ side, rows, catcher }: {
  side: 'hitting' | 'pitching'
  rows: Partial<Record<TrackedRole, readonly TrackedStat[] | null>>
  catcher: boolean
}) {
  const isDark = useDark()
  const { basis } = useEraBasis()
  const loading = rows[side] == null
  const sections = PANEL_SECTIONS[side].filter(s => {
    if (s.role !== 'fielding') return true
    if (loading) return catcher
    return (rows.fielding ?? []).some(st => s.keys.includes(st.key))
  })
  return (
    <Box sx={{ mt: BLOCK_GAP }}>
      <SectionHead title="Percentiles" caption={
        <InfoDot label="About the percentiles"
          text="Percentile among qualified players, red above average, blue below. A faded bar hasn't qualified." />
      } />
      <ScaleHead />
      {sections.map(s => (
        <Box key={s.title}>
          {sections.length > 1 && (
            <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, mt: 1, mb: 0.25, pb: 0.25, borderBottom: 1, borderColor: 'divider' }}>
              {s.title}
            </Typography>
          )}
          {s.keys.map(key => (
            <PanelLine key={key} def={defFor(s.role, key)} isDark={isDark} basis={basis} loading={rows[s.role] == null && loading}
              stat={rows[s.role]?.find(st => st.key === key) ?? null} />
          ))}
        </Box>
      ))}
      <FadedKey isDark={isDark} />
    </Box>
  )
}

const GROUP_LABEL: Record<TrackedSplit['group'], string> = { fastball: 'Fastball', breaking: 'Breaking', offspeed: 'Offspeed' }
const HEADS = ['Pitches', 'Swing%', 'Whiff%', 'AB', 'H', 'HR', 'BB', 'SO', 'AVG', 'SLG']
const SAMPLE = ['000', '00.0%', '00.0%', '00', '00', '0', '0', '00', '.000', '.000']
const LOADING_GROUPS: TrackedSplit['group'][] = ['fastball', 'breaking', 'offspeed']

const share = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : '—')
const rate = (n: number, d: number) => (d > 0 ? fmtRate(n / d) : '—')

/**
 * A hitter's season against fastballs, breaking balls and offspeed pitches: what they swung at and
 * missed, and every plate appearance by the pitch it ended on. Feed types only (trackedSplits says
 * why). Null `splits` is loading; an empty list draws nothing.
 */
export function PitchTypeSplits({ splits }: { splits: readonly TrackedSplit[] | null }) {
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const fade = useEdgeFade(scrollerRef)
  if (splits != null && splits.length === 0) return null
  const loading = splits == null
  const rows = loading ? LOADING_GROUPS.map(group => ({ group }) as TrackedSplit) : splits
  return (
    <Box sx={{ mt: BLOCK_GAP }}>
      <SectionHead title="By pitch type" caption={
        <InfoDot label="About the pitch type splits" text="Pitches the radar typed. A plate appearance counts under the pitch it ended on. Whiff% is misses per swing." />
      } />
      <Box ref={scrollerRef} sx={{ ...bleedSx(0.85), overflowX: 'auto', ...fade }}>
        <Box component="table" sx={{ width: '100%', minWidth: 'max-content', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' }}>
          <Box component="thead">
            <Box component="tr">
              <Box component="th" sx={{ ...thSx, textAlign: 'left' }}>Type</Box>
              {HEADS.map(h => <Box component="th" key={h} sx={thSx}>{h}</Box>)}
            </Box>
          </Box>
          <Box component="tbody">
            {rows.map((t, i) => {
              const cells = loading ? SAMPLE : [
                String(t.pitches), share(t.swings, t.called), share(t.whiffs, t.swings),
                String(t.ab), String(t.h), String(t.hr), String(t.bb), String(t.so), rate(t.h, t.ab), rate(t.tb, t.ab),
              ]
              return (
                <Box component="tr" key={t.group} sx={rowStripe(i)}>
                  <Box component="th" scope="row" sx={{ ...tdSx, textAlign: 'left', fontWeight: 700 }}>{GROUP_LABEL[t.group]}</Box>
                  {cells.map((c, j) => (
                    <Box component="td" key={j} sx={tdSx}>
                      {loading ? <Skeleton variant="text" sx={{ display: 'inline-block', width: `${c.length * 0.62}em` }} /> : c}
                    </Box>
                  ))}
                </Box>
              )
            })}
          </Box>
        </Box>
      </Box>
    </Box>
  )
}
