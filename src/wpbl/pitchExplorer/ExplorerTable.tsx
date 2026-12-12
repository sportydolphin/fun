import type { ReactNode } from 'react'
import { Box, Typography, type Theme } from '@mui/material'
import { useUnits } from '../../UnitsContext'
import { fmtSpeed, speedUnit } from '../../lib/units'
import { StatHead, StatCell, tableSx, nameHeadSx, nameCellSx } from '../gameDetail/shared'
import { TYPE_SCALE, TextGhost, FOCUS_RING } from '../ui'
import { pct, type ExplorerSummary } from '../derive/pitchExplorer'

// What the pitches on the chart did, one row per group (each player, or each pitch type) and a total.
// The same filters as the chart: narrow the zone to two-strike sliders and this is their line.

/** ".250", "1.000", "—" with nothing under it. */
const rate3 = (n: number, d: number) => (d > 0 ? (n / d).toFixed(3).replace(/^0(?=\.)/, '') : '—')
const pctText = (n: number, d: number) => { const v = pct(n, d); return v == null ? '—' : v }

export interface TableRow { key: string; label: ReactNode; dot?: string; summary: ExplorerSummary }

/** The columns, each a reader's question about the pitches: where they went (Zone%), whether the
 *  batter offered (Swing%, Chase%), missed (Whiff%) or was beaten (CSW%), and what came of the
 *  plate appearances they ended. */
export const HEADS = ['Pitches', 'Velo', 'Zone%', 'Swing%', 'Chase%', 'Whiff%', 'CSW%', 'EV', 'AVG', 'SLG', 'K', 'BB'] as const

export function ExplorerTable({ head, rows, total, league, skeleton, active, pinned, onHover, onPick }: {
  head: string
  /** The row whose pitches are highlighted on the chart, hovered or pinned, and the pinned one. */
  active?: string | null
  pinned?: string | null
  /** Hovering or focusing a row's name highlights its pitches; a click keeps it. */
  onHover?: (key: string | null) => void
  onPick?: (key: string) => void
  rows: TableRow[]
  /** The whole selection, under the groups when there is more than one. */
  total: ExplorerSummary | null
  /** The league under the same filters, last, when the reader asked for it; 'loading' holds its row
   *  while every pitch is read. */
  league?: ExplorerSummary | 'loading' | null
  skeleton?: boolean
}) {
  const { units } = useUnits()
  const cells = (s: ExplorerSummary): ReactNode[] => [
    s.pitches,
    s.speeds > 0 ? fmtSpeed(s.speedSum / s.speeds, units) : '—',
    pctText(s.inZone, s.located),
    pctText(s.swings, s.called),
    pctText(s.chases, s.outCalled),
    pctText(s.whiffs, s.swings),
    pctText(s.calledStrikes + s.whiffs, s.called),
    s.exits > 0 ? fmtSpeed(s.exitSum / s.exits, units) : '—',
    rate3(s.h, s.ab),
    rate3(s.tb, s.ab),
    s.so,
    s.bb,
  ]
  const row = (key: string, label: ReactNode, s: ExplorerSummary | null, opts: { dot?: string; strong?: boolean; quiet?: boolean; pick?: boolean } = {}) => {
    const name = (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
        {opts.dot && <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: opts.dot, flexShrink: 0 }} />}
        <Typography component="span" noWrap sx={{ fontSize: TYPE_SCALE.body, fontWeight: opts.strong ? 800 : 600, minWidth: 0, color: opts.quiet ? 'text.secondary' : undefined }}>{label}</Typography>
      </Box>
    )
    const lit = opts.pick && active === key
    return (
    // The row's click is a larger target for a mouse; the name's button is the same action for the
    // keyboard and a screen reader.
    <Box component="tr" key={key}
      onMouseEnter={opts.pick && onHover ? () => onHover(key) : undefined}
      onMouseLeave={opts.pick && onHover ? () => onHover(null) : undefined}
      sx={{ borderTop: '1px solid', borderColor: 'divider', bgcolor: lit ? 'action.hover' : undefined, cursor: opts.pick ? 'pointer' : undefined }}
      onClick={opts.pick && onPick ? () => onPick(key) : undefined}>
      {/* The pinned name cell keeps its solid paper (it scrolls over the figures on a phone) and lays
          the hover tint over it. */}
      <Box component="td" sx={{ ...nameCellSx, ...(lit ? { backgroundImage: (t: Theme) => `linear-gradient(${t.palette.action.hover}, ${t.palette.action.hover})` } : {}) }}>
        {opts.pick && onPick ? (
          <Box component="button" type="button" aria-pressed={pinned === key}
            onFocus={e => { if (e.currentTarget.matches(':focus-visible')) onHover?.(key) }} onBlur={() => onHover?.(null)}
            onClick={e => { e.stopPropagation(); onPick(key) }}
            sx={{
              ...FOCUS_RING, font: 'inherit', color: 'inherit', bgcolor: 'transparent', border: 'none', p: 0, m: 0,
              cursor: 'pointer', textAlign: 'left', maxWidth: '100%', minWidth: 0, display: 'block', borderRadius: 0.5,
              // The pinned row says so in its name, not only in a fill a reader could take for hover.
              textDecoration: pinned === key ? 'underline' : 'none', textUnderlineOffset: '3px', textDecorationThickness: '2px',
            }}>
            {name}
          </Box>
        ) : name}
      </Box>
      {/* Dense: twelve figures beside a name have to fit the column beside the chart. */}
      {s ? cells(s).map((c, i) => <StatCell key={HEADS[i]} bold={i === 0} dense>{c}</StatCell>)
        : HEADS.map(h => <StatCell key={h} dense><TextGhost>{h === 'AVG' || h === 'SLG' ? '.000' : h === 'Velo' || h === 'EV' ? '00.0' : '00'}</TextGhost></StatCell>)}
    </Box>
    )
  }
  const group = (label: string, span: number) => (
    <Box component="th" colSpan={span} sx={{
      fontSize: TYPE_SCALE.caption, fontWeight: 800, color: 'text.secondary', textAlign: 'center', pt: 0.25, pb: 0.1,
      ...(label ? { borderBottom: '1px solid', borderColor: 'divider' } : {}),
    }}>{label}</Box>
  )
  return (
    // Sideways on a phone, the name column pinned (nameCellSx), as the box scores do.
    <Box sx={{ overflowX: 'auto' }}>
      <Box component="table" sx={tableSx}>
        <Box component="thead">
          {/* Two groups a reader reads as one: how the batter answered the pitches, and what came of
              the ones put in play. Nine bare columns in a row read as one long run of numbers. */}
          <Box component="tr">
            <Box component="th" sx={{ ...nameHeadSx, py: 0 }} />
            {group('', 2)}
            {group('Discipline', 5)}
            {group('Contact', 3)}
            {group('', 2)}
          </Box>
          <Box component="tr">
            <Box component="th" sx={nameHeadSx}>{head}</Box>
            {HEADS.map(h => <StatHead key={h} w={h === 'Pitches' ? 40 : h.endsWith('%') ? 40 : h === 'AVG' || h === 'SLG' || h === 'EV' ? 40 : 24}>{h === 'Velo' ? speedUnit(units) : h}</StatHead>)}
          </Box>
        </Box>
        <Box component="tbody" aria-hidden={skeleton || undefined}>
          {skeleton
            ? Array.from({ length: 4 }, (_, i) => row(`g${i}`, <TextGhost>Changeup</TextGhost>, null))
            : rows.map(r => row(r.key, r.label, r.summary, { dot: r.dot, pick: !!onPick }))}
          {!skeleton && total && rows.length > 1 && row('total', 'All', total, { strong: true })}
          {!skeleton && league && row('league', 'League', league === 'loading' ? null : league, { quiet: true })}
        </Box>
      </Box>
    </Box>
  )
}
