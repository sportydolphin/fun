import { Box, Typography } from '@mui/material'
import { TYPE_SCALE, FOCUS_RING, hoverOnly } from '../ui'
import { labelOf, pitchColor } from '../pitchPalette'
import { pct } from '../derive/pitchExplorer'
import { ACCENT_EDGE } from '../../ui/card'

// The pitch mix in each count, laid out as the count is: balls across, strikes down, so 0-0 sits
// top left and 3-2 bottom right and "ahead" and "behind" are directions rather than rows to find.
// It was a twelve-row table until Dec 11, 2026, taller than the chart beside it, and a wall of
// percentages nobody could scan. Each cell is a bar of the mix; the figures for one count are the
// line under the grid. Hovering a cell, or reaching it by keyboard (a mouse click also focuses it, and
// that must not hold the highlight after the click unpins it), highlights its pitches on the chart; a click
// keeps the highlight until the same cell (or Escape) clears it.

type MixRow = { count: string; n: number; byType: Map<string, number> }

export function CountGrid({ rows, types, mode, active, pinned, onHover, onPick }: {
  rows: MixRow[]
  /** The types in the view, in the palette's order. */
  types: readonly string[]
  mode: 'light' | 'dark'
  /** The count whose pitches are highlighted, hovered or pinned ("1-2"). */
  active: string | null
  /** The pinned one, drawn pressed. */
  pinned: string | null
  onHover: (count: string | null) => void
  onPick: (count: string) => void
}) {
  const byCount = new Map(rows.map(r => [r.count, r]))
  const all: MixRow = { count: 'All', n: 0, byType: new Map() }
  for (const r of rows) {
    all.n += r.n
    for (const [t, k] of r.byType) all.byType.set(t, (all.byType.get(t) ?? 0) + k)
  }
  const shown = (active && byCount.get(active)) || all
  const bar = (r: MixRow, h: number) => (
    <Box aria-hidden sx={{ display: 'flex', height: h, borderRadius: 0.5, overflow: 'hidden', width: '100%' }}>
      {types.map(t => {
        const k = r.byType.get(t) ?? 0
        return k > 0 ? <Box key={t} sx={{ flex: k, bgcolor: pitchColor(t, mode) }} /> : null
      })}
    </Box>
  )
  const head = { fontSize: TYPE_SCALE.caption, fontWeight: 700, color: 'text.secondary', textAlign: 'center' } as const
  return (
    <Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'auto repeat(4, minmax(0, 1fr))', gap: 0.5, alignItems: 'center' }}>
        <Box />
        {[0, 1, 2, 3].map(b => <Typography key={b} sx={head}>{b} {b === 1 ? 'ball' : 'balls'}</Typography>)}
        {[0, 1, 2].map(s => [
          <Typography key={`s${s}`} sx={{ ...head, textAlign: 'right', pr: 0.5 }}>{s} {s === 1 ? 'strike' : 'strikes'}</Typography>,
          ...[0, 1, 2, 3].map(b => {
            const c = `${b}-${s}`
            const r = byCount.get(c)
            const on = pinned === c
            const lit = active === c
            if (!r) {
              return (
                <Box key={c} sx={{ border: '1px dashed', borderColor: 'outline', borderRadius: 1, px: 0.75, py: 0.6, color: 'text.secondary', fontSize: TYPE_SCALE.meta, fontWeight: 700 }}>
                  {c}<Box component="span" sx={{ display: 'block', fontSize: TYPE_SCALE.caption, fontWeight: 500 }}>—</Box>
                </Box>
              )
            }
            return (
              <Box key={c} component="button" type="button" aria-pressed={on}
                aria-label={`${c}, ${r.n} ${r.n === 1 ? 'pitch' : 'pitches'}: highlight on the chart`}
                onMouseEnter={() => onHover(c)} onMouseLeave={() => onHover(null)}
                onFocus={e => { if (e.currentTarget.matches(':focus-visible')) onHover(c) }} onBlur={() => onHover(null)}
                onClick={() => onPick(c)}
                sx={{
                  ...FOCUS_RING, font: 'inherit', textAlign: 'left', cursor: 'pointer', minWidth: 0,
                  display: 'flex', flexDirection: 'column', gap: 0.4, px: 0.75, py: 0.6, borderRadius: 1,
                  border: '1px solid', borderColor: on || lit ? ACCENT_EDGE : 'outline',
                  bgcolor: on ? 'action.selected' : lit ? 'action.hover' : 'transparent', color: 'text.primary',
                  ...hoverOnly({ borderColor: ACCENT_EDGE }),
                }}>
                <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 0.5, width: '100%' }}>
                  <Box component="span" sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{c}</Box>
                  <Box component="span" sx={{ fontSize: TYPE_SCALE.caption, fontWeight: 600, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{r.n}</Box>
                </Box>
                {bar(r, 6)}
              </Box>
            )
          }),
        ])}
      </Box>
      {/* The figures for the count in hand, or every count: one line, the same height either way. */}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1.5, rowGap: 0.25, mt: 1, minHeight: '1.5rem' }}>
        <Typography component="span" sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
          {shown.count === 'All' ? 'All counts' : shown.count} · {shown.n}
        </Typography>
        {types.map(t => {
          const v = pct(shown.byType.get(t) ?? 0, shown.n)
          if (!v) return null
          return (
            <Box key={t} component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.4, fontSize: TYPE_SCALE.meta, fontVariantNumeric: 'tabular-nums' }}>
              <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: pitchColor(t, mode), flexShrink: 0 }} />
              {labelOf(t)} <Box component="span" sx={{ fontWeight: 700 }}>{v}%</Box>
            </Box>
          )
        })}
      </Box>
    </Box>
  )
}
