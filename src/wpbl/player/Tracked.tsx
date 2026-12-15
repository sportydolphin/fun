import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Box, Skeleton, Typography, alpha } from '@mui/material'
import { IosShare } from '@mui/icons-material'
import { FOCUS_RING, hoverOnly } from '../../ui/interaction'
import { fmtRate, scaleToBasis, type EraBasis } from '../stats'
import { useEraBasis } from '../EraBasisContext'
import { useDark } from '../../ui/useDark'
import { NameText } from '../../ui/NameText'
import { percentileTone } from './percentileTone'
import { PANEL_SECTIONS } from './panelSections'
import { SectionHead } from '../cardParts'
import { InfoDot } from '../../ui/InfoDot'
import { BLOCK_GAP, bleedSx, thSx, tdSx } from '../../ui/playerCard'
import { chromePx } from '../../ui/scale'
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

export const fmtFigure = (def: TrackedStatDef, v: number, basis: EraBasis): string => {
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

export const defFor = (role: TrackedRole, key: string): TrackedStatDef => {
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
/** The panel's widest, in structure px. */
const PANEL_MAX_W = 640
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
export const faded = (fill: string, isDark: boolean) => alpha(fill, isDark ? 0.5 : 0.42)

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

/** The scale's three words over the track column. A grid, not `space-between`: with the outer
 *  words of different widths, `space-between` set "Average" off the middle tick it names. */
function ScaleWords() {
  return (
    <Box aria-hidden sx={{
      flex: 1, minWidth: 0, display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'baseline',
      fontSize: TYPE_SCALE.caption, fontWeight: 400, color: 'text.secondary',
    }}>
      <Box component="span">Poor</Box>
      <Box component="span">Average</Box>
      <Box component="span" sx={{ textAlign: 'right' }}>Great</Box>
    </Box>
  )
}

/** A row in the panel's three columns: the label column, the track column, the figure column. */
function ScaleRow({ label, words, sx }: { label?: ReactNode; words: boolean; sx?: object }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, ...sx }}>
      <Box sx={{ width: LABEL_W, flexShrink: 0 }}>{label}</Box>
      {words ? <ScaleWords /> : <Box sx={{ flex: 1 }} />}
      <Box sx={{ width: VALUE_W, flexShrink: 0 }} />
    </Box>
  )
}

/** The key for the faded bar, beside the info dot on the heading's row, drawn only where a bar is
 *  faded (on most players it keyed nothing). It had a row of its own under the panel, held open on
 *  every player so the height never moved, which left a blank band above the credit (Dec 14, 2026).
 *  The heading row has the room on a phone, so showing it costs no height. Spans throughout: it
 *  sits inside the caption's paragraph. */
function FadedKey({ isDark }: { isDark: boolean }) {
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, mr: 1.25, verticalAlign: 'middle' }}>
      <Box component="span" sx={{ width: '1.4rem', height: 10, borderRadius: 999, bgcolor: faded(percentileTone(75, isDark).fill, isDark), flexShrink: 0 }} />
      <Box component="span" sx={{ fontSize: TYPE_SCALE.caption, color: 'text.secondary', whiteSpace: 'nowrap' }}>Faded: not qualified</Box>
    </Box>
  )
}

/** Whose panel and which season, as the panel's footer prints them; the team for the shared picture. */
export interface PanelCredit {
  name: string; season: number; postseason: boolean
  /** The team that season was played for (PlayerDetail's `clubId`), and its full name. */
  teamId: string | null; teamName: string | null
  /** The page's position line ("Center field / Pitcher"), for the shared picture. */
  position: string | null
  /** The season line the percentiles rest on (["24.0 IP", "5.25 ERA"]), the date it runs through
   *  while the season is being played, and the player's link, all for the shared picture. */
  sample: readonly string[]; through: string | null; url: string
}

// The share sheet and its card are a chunk of their own: html2canvas alone is about 48 KB gzipped,
// and almost nobody who opens a player presses Share.
const PercentileShareDialog = lazy(() => import('./PercentileShare'))

/** The heading's share button: an icon beside the info dot, the same size, so the heading row keeps
 *  its height and a screenshot of the panel is not dominated by a control. Held invisibly until the
 *  panel has something to share, so the row does not shift when the stats land. */
function ShareButton({ shown, onOpen }: { shown: boolean; onOpen: () => void }) {
  // Fetch the sheet's chunk and the capture library on the way to a press, not inside it.
  const warm = () => { void import('./PercentileShare').then(m => m.preload()).catch(() => {}) }
  return (
    <Box component="button" type="button" aria-label="Share the percentiles as an image" title="Share as an image"
      aria-hidden={!shown || undefined} tabIndex={shown ? undefined : -1}
      onClick={onOpen} onPointerEnter={warm} onFocus={warm} onTouchStart={warm}
      sx={{
        visibility: shown ? 'visible' : 'hidden', position: 'relative', border: 'none', bgcolor: 'transparent', p: 0,
        mr: 1.25, color: 'text.secondary', cursor: 'pointer', display: 'inline-flex', verticalAlign: 'middle', borderRadius: 1,
        '&::after': { content: '""', position: 'absolute', inset: -10 },
        ...hoverOnly({ color: 'text.primary' }), ...FOCUS_RING,
      }}>
      <IosShare sx={{ fontSize: TYPE_SCALE.heading, display: 'block' }} />
    </Box>
  )
}

/** The credit a screenshot carries: the site's mark, the player, the season, the address. The panel
 *  is the part of the page most often cropped and posted, and a crop of the bars alone said nothing
 *  about whose they were or where they came from (Dec 14, 2026). A full-width strip under a rule, its
 *  ends on the label and figure columns' edges, so it reads as the panel's own footer; right-aligned
 *  on its own it floated under the last row. Secondary ink, never `opacity`. */
function CreditFooter({ credit, isDark }: { credit: PanelCredit | undefined; isDark: boolean }) {
  // The loading page has no credit: the mark and the address draw, the name and year hold their room.
  const who = credit ? { visibility: 'visible' } : { visibility: 'hidden' }
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1.5, pt: 1.25, borderTop: 1, borderColor: 'divider' }}>
      <Box component="img" src="/logo-mark.png" alt="" width={312} height={168} sx={{
        height: chromePx(15), width: 'auto', display: 'block', flexShrink: 0, ...(isDark && { filter: 'invert(1)' }),
      }} />
      <NameText name={credit?.name ?? 'Player'} component="span" sx={{ ...who, minWidth: 0, fontSize: TYPE_SCALE.meta, fontWeight: 700 }} />
      <Typography component="span" aria-hidden={!credit || undefined} sx={{ ...who, flexShrink: 0, fontSize: TYPE_SCALE.caption, color: 'text.secondary' }}>
        {credit?.season ?? 2026} WPBL{credit?.postseason ? ' playoffs' : ''}
      </Typography>
      <Typography component="span" sx={{ ml: 'auto', pl: 1, flexShrink: 0, fontSize: TYPE_SCALE.caption, fontWeight: 700, color: 'text.secondary' }}>
        sportydolphin.fun
      </Typography>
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
export function PercentilePanel({ side, rows, catcher, credit }: {
  side: 'hitting' | 'pitching'
  rows: Partial<Record<TrackedRole, readonly TrackedStat[] | null>>
  catcher: boolean
  /** Absent on the loading page, which reserves the footer's row with a blank one. */
  credit?: PanelCredit
}) {
  const isDark = useDark()
  const { basis } = useEraBasis()
  const loading = rows[side] == null
  const sections = PANEL_SECTIONS[side].filter(s => {
    if (s.role !== 'fielding') return true
    if (loading) return catcher
    return (rows.fielding ?? []).some(st => s.keys.includes(st.key))
  })
  const anyFaded = !loading && sections.some(s =>
    (rows[s.role] ?? []).some(st => s.keys.includes(st.key) && st.pct == null))
  const [sharing, setSharing] = useState(false)
  return (
    // CAPPED ON A DESKTOP: across the full 1,050px column each track was about 700px, a long way
    // for the eye to travel from a label to its circle and on to the figure (Dec 14, 2026).
    <Box sx={{ mt: BLOCK_GAP, maxWidth: chromePx(PANEL_MAX_W) }}>
      <SectionHead title="Percentiles" caption={
        <>
          {anyFaded && <FadedKey isDark={isDark} />}
          <ShareButton shown={!loading && credit != null} onOpen={() => setSharing(true)} />
          <InfoDot label="About the percentiles"
            text="Percentile among qualified players, red above average, blue below. A faded bar hasn't qualified." />
        </>
      } />
      {/* The scale's words sit on the first group's title row, over the tracks they label. On a
          row of their own above "Value" they floated between the heading and the group. Every
          panel titles its groups, one group or three: the pitcher's, a single group, once said
          "Pitching" nowhere, which a cropped screenshot needs (Dec 14, 2026). */}
      {sections.map((s, i) => (
        <Box key={s.title}>
          <ScaleRow words={i === 0} sx={{ mt: 1, mb: 0.25, pb: 0.25, borderBottom: 1, borderColor: 'divider' }}
            label={<Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700 }}>{s.title}</Typography>} />
          {s.keys.map(key => (
            <PanelLine key={key} def={defFor(s.role, key)} isDark={isDark} basis={basis} loading={rows[s.role] == null && loading}
              stat={rows[s.role]?.find(st => st.key === key) ?? null} />
          ))}
        </Box>
      ))}
      <CreditFooter credit={credit} isDark={isDark} />
      {sharing && credit && (
        <Suspense fallback={null}>
          <PercentileShareDialog data={{ sections, rows, credit, isDark }} onClose={() => setSharing(false)} />
        </Suspense>
      )}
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
