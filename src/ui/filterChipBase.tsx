import { Box } from '@mui/material'
import { hoverOnly, FOCUS_RING } from './interaction'
import { CARD_BORDER, ACCENT_EDGE, TYPE_SCALE } from './card'

// The filter chip's look, and the chip that clears a filter, apart from FilterChip.tsx and its
// tooltip: the Stats skeleton draws one on the first load, which has a size budget (.size-limit.js).

/** Both sections' accent, raw, for the 7% tint. The EDGE takes the foreground-safe var with the
 *  text: raw #60a5fa measured 2.37:1 on the light page, under the 3:1 an outline needs (CLAUDE.md,
 *  "Borders"), and the var is the same blue in dark mode, where it already passed. */
const ACCENT = '#60a5fa'

/** The chip's look, for the two controls in the same row that are not toggles: a select (the
 *  season) and a button that opens a picker. Until Oct 2026 MLB drew those as pills of their own,
 *  a size and a border weight larger, so its control row read as two sets of controls. */
export const filterChipSx = (active: boolean) => ({
  ...FOCUS_RING,
  display: 'inline-flex', alignItems: 'center', cursor: 'pointer', userSelect: 'none',
  flexShrink: 0, whiteSpace: 'nowrap',
  px: 1, py: 0.4, borderRadius: 999, fontSize: TYPE_SCALE.meta, fontWeight: 700,
  border: '1px solid', transition: 'all 0.15s',
  borderColor: active ? ACCENT_EDGE : CARD_BORDER,
  color: active ? 'var(--wpbl-accent-fg)' : 'text.secondary',
  bgcolor: active ? `${ACCENT}12` : 'transparent',
  ...hoverOnly({ borderColor: ACCENT_EDGE }),
  // 25px tall suits a cursor and not a thumb, and these rows are how a browse page is narrowed on
  // a phone. Taller on a touch screen only, so a desktop row stays compact.
  '@media (pointer: coarse)': { py: 0.7 },
}) as const

/** A filter that is ON and has no picker of its own on the board, said in words with a way out:
 *  "Catchers ✕". The search sets these (`?pos=` from "best catcher"), and a board narrowed by
 *  something the reader cannot see would read as a board missing most of its players. */
export function ActiveFilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <Box component="button" type="button" onClick={onClear} aria-label={`${label}: remove filter`}
      sx={{ ...filterChipSx(true), font: 'inherit', fontSize: TYPE_SCALE.meta, fontWeight: 700, gap: 0.5 }}>
      {label}
      <Box component="span" aria-hidden sx={{ fontSize: '0.9em', lineHeight: 1 }}>✕</Box>
    </Box>
  )
}
