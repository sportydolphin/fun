import { Box, Typography } from '@mui/material'
import { formatDelta } from './lib/analyticsAdmin'
import { TYPE_SCALE } from './ui/card'

// The small pieces /admin's Overview and Audience tabs share.

/** "1 visitor" / "2 visitors": the counts here are small enough that "1 visitors" shows. */
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

export function Delta({ pct, size = '0.7rem' }: { pct: number | null; size?: string }) {
  const s = formatDelta(pct)
  const color = pct == null || Math.round(pct) === 0
    ? 'text.disabled'
    : pct > 0 ? 'success.main' : 'error.main'
  return <Typography component="span" sx={{ fontSize: size, fontWeight: 700, color }}>{s}</Typography>
}

/** A proportional bar for a table row, drawn relative to the biggest row in the table. */
export function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  return (
    <Box sx={{ height: 5, borderRadius: 999, bgcolor: 'action.hover', overflow: 'hidden' }}>
      <Box sx={{ width: `${max > 0 ? (value / max) * 100 : 0}%`, height: '100%', bgcolor: color, borderRadius: 999 }} />
    </Box>
  )
}

/** A label on the left, the number that matters on the right, a quieter one under it. The one
 *  row shape the new cards share, sized for a thumb and a phone's width. */
export function MetricRow({ label, value, sub, bar }: {
  label: React.ReactNode; value: React.ReactNode; sub?: React.ReactNode; bar?: React.ReactNode
}) {
  return (
    <Box sx={{ py: 0.8, '&:not(:last-child)': { borderBottom: '1px solid', borderColor: 'divider' } }}>
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
        <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 600, flex: 1, minWidth: 0 }}>{label}</Typography>
        <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
      </Box>
      {bar && <Box sx={{ mt: 0.5 }}>{bar}</Box>}
      {sub && <Typography sx={{ fontSize: TYPE_SCALE.micro, color: 'text.disabled', mt: 0.35 }}>{sub}</Typography>}
    </Box>
  )
}
