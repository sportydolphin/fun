import { Box, Typography } from '@mui/material'
import { StatHead, StatCell, tableSx, nameHeadSx, nameCellSx } from '../gameDetail/shared'
import { TYPE_SCALE } from '../ui'
import { labelOf, pitchColor } from '../pitchPalette'
import { pct } from '../derive/pitchExplorer'

// The pitch mix in each count: what comes 0-2 and what comes 3-1. A row per count, a column per
// pitch type in the view, each the share of that count's pitches.

export function CountMixTable({ rows, types, mode }: {
  rows: { count: string; n: number; byType: Map<string, number> }[]
  /** The types to give a column, in the palette's order. */
  types: readonly string[]
  mode: 'light' | 'dark'
}) {
  if (rows.length === 0 || types.length === 0) return null
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Box component="table" sx={tableSx}>
        <Box component="thead">
          <Box component="tr">
            <Box component="th" sx={nameHeadSx}>Count</Box>
            <StatHead w={40}>Pitches</StatHead>
            {types.map(t => (
              <StatHead key={t} w={44}>
                <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.4 }}>
                  <Box component="span" aria-hidden sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: pitchColor(t, mode), flexShrink: 0 }} />
                  {labelOf(t)}%
                </Box>
              </StatHead>
            ))}
          </Box>
        </Box>
        <Box component="tbody">
          {rows.map(r => (
            <Box component="tr" key={r.count} sx={{ borderTop: '1px solid', borderColor: 'divider' }}>
              <Box component="td" sx={nameCellSx}>
                <Typography component="span" sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{r.count}</Typography>
              </Box>
              <StatCell bold dense>{r.n}</StatCell>
              {types.map(t => {
                const v = pct(r.byType.get(t) ?? 0, r.n)
                return <StatCell key={t} dense>{v == null || v === 0 ? '—' : v}</StatCell>
              })}
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  )
}
