import { useEffect, useRef, useState } from 'react'
import { Box, Skeleton, Typography } from '@mui/material'
import { fmtRate } from '../stats'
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

// The player page's two Tracked blocks: where each tracked figure stands in the league, and a
// hitter's season by the group of the pitch. Both read one stored row (wpbl_tracked_seasons), never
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

const fmtFigure = (def: TrackedStatDef, v: number): string => {
  if (def.percent) return `${(v * 100).toFixed(def.places)}%`
  if (def.key === 'xwoba') return fmtRate(v)
  return v.toLocaleString('en-US', { minimumFractionDigits: def.places, maximumFractionDigits: def.places })
}

const ordinal = (n: number): string => {
  const tens = n % 100
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'
  return `${n}${suffix}`
}

const LABEL_W = '8.5rem'
const VALUE_W = '3.75rem'
const PCT_W = '2.5rem'

/** One stat: its label, the figure, then the percentile bar, or the sample against the board's
 *  minimum where the player is short of it. The same four columns as RankProgress. */
function TrackedLine({ def, stat, color, loading }: { def: TrackedStatDef; stat: TrackedStat | null; color: string; loading: boolean }) {
  const pct = stat?.pct
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: '1.6rem' }}>
      <Typography sx={{ width: LABEL_W, flexShrink: 0, fontSize: TYPE_SCALE.caption, fontWeight: 700, color: 'text.secondary' }}>
        {def.label}
      </Typography>
      <Typography sx={{ width: VALUE_W, flexShrink: 0, fontSize: TYPE_SCALE.body, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
        {loading ? <Skeleton variant="text" sx={{ width: '2.5em' }} /> : stat ? fmtFigure(def, stat.value) : '—'}
      </Typography>
      {pct != null && !loading ? (
        <>
          <Box sx={{ flex: 1, minWidth: 0, height: 6, borderRadius: 999, bgcolor: 'action.hover', overflow: 'hidden' }}>
            <Box sx={{ width: `${Math.max(2, Math.round(pct * 100))}%`, height: '100%', bgcolor: color, borderRadius: 999 }} />
          </Box>
          <Typography sx={{ width: PCT_W, flexShrink: 0, textAlign: 'right', fontSize: TYPE_SCALE.micro, fontWeight: 700, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
            {ordinal(Math.max(1, Math.round(pct * 100)))}
          </Typography>
        </>
      ) : (
        <Typography sx={{ flex: 1, minWidth: 0, fontSize: TYPE_SCALE.micro, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
          {loading ? <Skeleton variant="text" sx={{ width: '7em' }} /> : stat ? `${stat.n} of ${stat.gate} ${def.unit}` : 'No data'}
        </Typography>
      )}
    </Box>
  )
}

/**
 * Tracked figures for one role, each with its percentile among the players past the Tracked board's
 * minimum for it. `stats` is null while the row loads, and the block is drawn with its real labels
 * then (the loading rule in src/CLAUDE.md).
 */
export function TrackedStrip({ role, stats, color }: { role: TrackedRole; stats: readonly TrackedStat[] | null; color: string }) {
  const defs = TRACKED_STATS.filter(d => d.role === role && d.strip)
  const loading = stats == null
  return (
    <Box sx={{ mt: BLOCK_GAP }}>
      <SectionHead title="Tracked" caption={
        <InfoDot label="About the Tracked percentiles" text={[
          'Percentile among players past the Tracked board\'s minimum for each stat, 100th the best. Below the minimum: the figure and its sample.',
          'From TrackMan pitches and the play log. Chase% for a hitter is better low; for a pitcher, high.',
        ]} />
      } />
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25 }}>
        {defs.map(d => (
          <TrackedLine key={d.key} def={d} stat={stats?.find(s => s.key === d.key) ?? null} color={color} loading={loading} />
        ))}
      </Box>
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
