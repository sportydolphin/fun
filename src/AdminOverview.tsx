import { useEffect, useMemo, useState } from 'react'
import { Box, Typography } from '@mui/material'
import { pressable } from './ui/interaction'
import { InfoDot } from './ui/InfoDot'
import { typePx } from './ui/scale'
import { useChartScrub } from './ui/chartScrub'
import { runningBuild } from './lib/staleBuild'
import { Bar, Delta, MetricRow, plural } from './adminBits'
import {
  EMPTY_BRIEFING, EMPTY_OVERVIEW, EMPTY_TRAFFIC_SOURCES, SELF_SOURCE,
  deltaPct, fetchBriefing, fetchEventCounts, fetchOverview, fetchTopPlayers, fetchTrafficSources,
  formatCount, groupSources, shortDate, topActions,
} from './lib/analyticsAdmin'
import type { Briefing, DayPoint, EventCount, MeFilter, Overview, TopPlayer, TrafficSources } from './lib/analyticsAdmin'
import { TYPE_SCALE } from './ui/card'

// /admin's first view: what needs the owner, whether the week is up or down, and the top of each
// list. Audience holds the full reports. It replaced opening on Audience (Dec 22, 2026), where
// today's three numbers and the range's three sat in matching tiles and nothing said which mattered.

export interface AttentionItem { key: string; label: string; text: string; tone: 'warn' | 'bad' | 'info'; onOpen?: () => void }
const TONE_COLOR: Record<AttentionItem['tone'], string> = { bad: 'error.main', warn: 'warning.main', info: 'primary.main' }

// Holds a line's height while there is nothing to put in it, so nothing moves on load.
const NBSP = '\u00a0'
const TOP = 5
const VISITOR_INFO = 'A visitor is one browser. The same person on a phone and a laptop counts as two, and clearing site data starts a new one.'
const DID_INFO = 'Visitors who did something beyond arriving: opened a player, game or team, searched, changed a control, or followed a link.'

function Card({ title, info, action, children }: {
  title: string; info?: string; action?: { label: string; onPress: () => void }; children: React.ReactNode
}) {
  return (
    <Box component="section" aria-label={title} sx={{
      borderRadius: 2, border: '1px solid', borderColor: 'outline', bgcolor: 'background.paper',
      px: 1.75, pt: 1.25, pb: 1, minWidth: 0,
    }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.5 }}>
        <Typography component="h2" sx={{ fontSize: TYPE_SCALE.title, fontWeight: 800 }}>{title}</Typography>
        {info && <InfoDot text={info} label={`${title}: definition`} />}
        {action && (
          <Box {...pressable(action.onPress)} sx={{
            ml: 'auto', fontSize: TYPE_SCALE.body, fontWeight: 700, color: 'primary.main', cursor: 'pointer', whiteSpace: 'nowrap',
            '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
          }}>{action.label} ›</Box>
        )}
      </Box>
      {children}
    </Box>
  )
}

function Big({ value, children }: { value: string; children?: React.ReactNode }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, flexWrap: 'wrap' }}>
      <Typography sx={{ fontSize: TYPE_SCALE.hero, fontWeight: 800, lineHeight: 1.15, letterSpacing: typePx(-0.5), fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
      {children}
    </Box>
  )
}
const Sub = ({ children }: { children: React.ReactNode }) => (
  <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', lineHeight: 1.5 }}>{children}</Typography>
)

/** Visitors per day as bars. One series, one scale; the line above names the day under the pointer,
 *  or the busiest one. Today is drawn lighter because it is not over. Audience's Activity uses it too. */
export function VisitorsChart({ series, ready }: { series: DayPoint[]; ready: boolean }) {
  const max = Math.max(1, ...series.map(d => d.browsers))
  const peak = series.reduce((b, d, i) => (d.browsers > (series[b]?.browsers ?? -1) ? i : b), 0)
  const scrub = useChartScrub(series.length, 'Visitors per day. Point at the chart, or use the arrow keys, to read any day.')
  const at = scrub.index ?? peak
  const day = series[at]
  // One day is not a shape: a single full-height bar says nothing the count does not.
  if (ready && series.length === 1) return <Sub>{plural(series[0].browsers, 'visitor')} so far today</Sub>
  return (
    <>
      <Typography aria-live="polite" sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', mb: 1 }}>
        {!ready ? NBSP : !day ? 'No data' : (
          <>{scrub.index == null ? 'Busiest day: ' : ''}{shortDate(day.date)}, <Box component="span" sx={{ fontWeight: 800, color: 'text.primary' }}>{plural(day.browsers, 'visitor')}</Box>
            {at === series.length - 1 ? ' so far' : ''}</>
        )}
      </Typography>
      <Box {...scrub.props} sx={{
        height: 130, display: 'flex', alignItems: 'stretch', borderBottom: '1px solid', borderColor: 'outline',
        cursor: 'ew-resize', userSelect: 'none', touchAction: 'pan-y', WebkitTapHighlightColor: 'transparent',
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
      }}>
        {series.map((d, i) => (
          <Box key={d.date} aria-hidden sx={{ flex: 1, minWidth: 0, px: series.length > 45 ? '0.25px' : '1px', display: 'flex', alignItems: 'flex-end' }}>
            <Box sx={{
              width: '100%', height: `${(d.browsers / max) * 100}%`, minHeight: d.browsers ? 2 : 0, borderRadius: '3px 3px 0 0',
              bgcolor: i === at ? 'text.primary' : i === series.length - 1 ? 'text.disabled' : 'primary.main',
            }} />
          </Box>
        ))}
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 0.5 }}>
        <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>{series.length ? shortDate(series[0].date) : NBSP}</Typography>
        <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>{series.length ? 'Today' : NBSP}</Typography>
      </Box>
    </>
  )
}

/** Five rows, or five empty ones of the same height until the read lands. */
function TopList({ rows, ready, color }: { rows: Array<{ key: string; label: string; n: number }>; ready: boolean; color: string }) {
  if (ready && rows.length === 0) return <Sub>No data</Sub>
  const max = Math.max(1, ...rows.map(r => r.n))
  const shown = ready ? rows : Array.from({ length: TOP }, (_, i) => ({ key: String(i), label: NBSP, n: 0 }))
  return <>{shown.map(r => (
    <MetricRow key={r.key} label={r.label} value={ready ? formatCount(r.n) : NBSP} bar={<Bar value={r.n} max={max} color={color} />} />
  ))}</>
}

interface Data { b: Briefing; o: Overview; s: TrafficSources; p: TopPlayer[]; e: EventCount[] }
const EMPTY: Data = { b: EMPTY_BRIEFING, o: EMPTY_OVERVIEW, s: EMPTY_TRAFFIC_SOURCES, p: [], e: [] }

export default function AdminOverview({ tz, me, nonce, attention, attentionReady, onAudience }: {
  tz: string; me: MeFilter
  /** Bumped by the page's refresh button. */
  nonce: number
  attention: AttentionItem[]; attentionReady: boolean
  onAudience: () => void
}) {
  const [data, setData] = useState<Data>(EMPTY)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let live = true
    Promise.all([
      fetchBriefing(tz, runningBuild(), me), fetchOverview(30, tz, 'all', me), fetchTrafficSources(7, tz, me),
      fetchTopPlayers(7, tz, me, 50), fetchEventCounts(7, tz, 'all', me),
    ]).then(([b, o, s, p, e]) => { if (live) { setData({ b, o, s, p, e }); setReady(true) } })
    return () => { live = false }
  }, [tz, me, nonce])

  const { b, o, s, p, e } = data
  const items = useMemo<AttentionItem[]>(() => {
    const { today, today_browsers, on_build, last_message } = b.errors
    if (!today && !on_build) return attention
    const text = [
      today ? `${today} today, ${plural(today_browsers, 'visitor')}` : null,
      on_build ? `${on_build} since the last deploy` : null,
      last_message ? `"${last_message.slice(0, 80)}"` : null,
    ].filter(Boolean).join(' · ')
    return [{ key: 'errors', label: 'Error screens', text, tone: 'bad' }, ...attention]
  }, [b.errors, attention])

  const sources = useMemo(() => groupSources(s.sources).filter(g => g.label !== SELF_SOURCE).slice(0, TOP)
    .map(g => ({ key: g.label, label: g.label, n: g.browsers })), [s])
  const actions = useMemo(() => topActions(e, TOP).map(a => ({ key: a.event, label: a.label, n: a.browsers })), [e])
  // The read ranks by opens, where one reader going back and forth can lead. Fifty deep, then the
  // five that most visitors opened.
  const players = p.map(x => ({ key: x.player_id, label: x.name, n: x.browsers })).sort((x, y) => y.n - x.n).slice(0, TOP)
  const checked = ready && attentionReady
  const full = { label: 'Audience', onPress: onAudience }

  return (
    <Box aria-busy={!ready || undefined} sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(6, minmax(0, 1fr))' } }}>
      <Box sx={{ gridColumn: '1 / -1' }}>
        <Card title="Needs attention">
          {!checked && items.length === 0 ? <Sub>{NBSP}</Sub> : items.length === 0 ? <Sub>Nothing</Sub> : items.map(a => (
            <Box key={a.key} {...pressable(a.onOpen)} sx={{
              display: 'flex', alignItems: 'baseline', gap: 1, py: 0.5, fontSize: TYPE_SCALE.body, cursor: a.onOpen ? 'pointer' : 'default',
              '&:hover': a.onOpen ? { bgcolor: 'action.hover' } : undefined,
              '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
            }}>
              <Box aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: TONE_COLOR[a.tone], flexShrink: 0, alignSelf: 'center' }} />
              <Box component="span" sx={{ fontWeight: 700, flexShrink: 0 }}>{a.label}</Box>
              <Box component="span" sx={{ color: 'text.secondary', minWidth: 0, overflowWrap: 'anywhere' }}>{a.text}</Box>
              {a.onOpen && <Box component="span" aria-hidden sx={{ ml: 'auto', color: 'text.secondary' }}>›</Box>}
            </Box>
          ))}
        </Card>
      </Box>

      <Box sx={{ gridColumn: { md: 'span 3' }, display: 'grid' }}>
        <Card title="Visitors, last 7 days" info={`${VISITOR_INFO} Whole days only, so today is not in it.`}>
          <Big value={ready ? formatCount(b.week.browsers) : '—'}>
            {ready && b.week.prev > 0 && <Delta pct={deltaPct(b.week.browsers, b.week.prev)} size="0.95rem" />}
          </Big>
          <Sub>{ready ? `${formatCount(b.week.prev)} the 7 days before` : NBSP}</Sub>
          <Sub>{ready && b.week.from && b.week.to ? `${shortDate(b.week.from)} to ${shortDate(b.week.to)}` : NBSP}</Sub>
        </Card>
      </Box>
      <Box sx={{ gridColumn: { md: 'span 3' }, display: 'grid' }}>
        <Card title="Today so far" info={DID_INFO}>
          <Big value={ready ? formatCount(b.browsers) : '—'}>
            <Sub>{ready && b.pace.median != null ? `usually ${Math.round(b.pace.median)} by now` : NBSP}</Sub>
          </Big>
          <Sub>{ready ? `${formatCount(b.new)} new, ${formatCount(b.browsers - b.new)} returning` : NBSP}</Sub>
          <Sub>{ready ? `${formatCount(b.engaged)} did something` : NBSP}</Sub>
        </Card>
      </Box>

      <Box sx={{ gridColumn: '1 / -1' }}>
        <Card title="Visitors per day, 30 days"><VisitorsChart series={o.series} ready={ready} /></Card>
      </Box>

      <Box sx={{ gridColumn: { md: 'span 2' } }}>
        <Card title="Sources, 7 days" info={`Visitors by where they came from. Direct is a typed address, a bookmark or a link that hides its page. ${VISITOR_INFO}`} action={full}><TopList rows={sources} ready={ready} color="#60a5fa" /></Card>
      </Box>
      <Box sx={{ gridColumn: { md: 'span 2' } }}>
        <Card title="Players opened, 7 days" info="Visitors who opened each player's page." action={full}><TopList rows={players} ready={ready} color="#22c55e" /></Card>
      </Box>
      <Box sx={{ gridColumn: { md: 'span 2' } }}>
        <Card title="Actions, 7 days" info="Visitors who did each one at least once." action={full}><TopList rows={actions} ready={ready} color="#a78bfa" /></Card>
      </Box>
    </Box>
  )
}
