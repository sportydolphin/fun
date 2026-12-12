import type { ReactNode } from 'react'
import { Box, Typography } from '@mui/material'
import { useUnits } from '../../UnitsContext'
import { fmtSpeed, speedUnit } from '../../lib/units'
import { StatHead, StatCell, tableSx, nameHeadSx, nameCellSx } from '../gameDetail/shared'
import { TYPE_SCALE, TextGhost } from '../ui'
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

export function ExplorerTable({ head, rows, total, league, skeleton }: {
  head: string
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
  const row = (key: string, label: ReactNode, s: ExplorerSummary | null, opts: { dot?: string; strong?: boolean; quiet?: boolean } = {}) => (
    <Box component="tr" key={key} sx={{ borderTop: '1px solid', borderColor: 'divider' }}>
      <Box component="td" sx={nameCellSx}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
          {opts.dot && <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: opts.dot, flexShrink: 0 }} />}
          <Typography component="span" noWrap sx={{ fontSize: TYPE_SCALE.body, fontWeight: opts.strong ? 800 : 600, minWidth: 0, color: opts.quiet ? 'text.secondary' : undefined }}>{label}</Typography>
        </Box>
      </Box>
      {/* Dense: twelve figures beside a name have to fit the column beside the chart. */}
      {s ? cells(s).map((c, i) => <StatCell key={HEADS[i]} bold={i === 0} dense>{c}</StatCell>)
        : HEADS.map(h => <StatCell key={h} dense><TextGhost>{h === 'AVG' || h === 'SLG' ? '.000' : h === 'Velo' || h === 'EV' ? '00.0' : '00'}</TextGhost></StatCell>)}
    </Box>
  )
  return (
    // Sideways on a phone, the name column pinned (nameCellSx), as the box scores do.
    <Box sx={{ overflowX: 'auto' }}>
      <Box component="table" sx={tableSx}>
        <Box component="thead">
          <Box component="tr">
            <Box component="th" sx={nameHeadSx}>{head}</Box>
            {HEADS.map(h => <StatHead key={h} w={h === 'Pitches' ? 40 : h.endsWith('%') ? 40 : h === 'AVG' || h === 'SLG' || h === 'EV' ? 34 : 24}>{h === 'Velo' ? speedUnit(units) : h}</StatHead>)}
          </Box>
        </Box>
        <Box component="tbody" aria-hidden={skeleton || undefined}>
          {skeleton
            ? Array.from({ length: 4 }, (_, i) => row(`g${i}`, <TextGhost>Changeup</TextGhost>, null))
            : rows.map(r => row(r.key, r.label, r.summary, { dot: r.dot }))}
          {!skeleton && total && rows.length > 1 && row('total', 'All', total, { strong: true })}
          {!skeleton && league && row('league', 'League', league === 'loading' ? null : league, { quiet: true })}
        </Box>
      </Box>
    </Box>
  )
}
