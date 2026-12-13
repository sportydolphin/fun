import React from 'react'
import { Box } from '@mui/material'
import { pressable, hoverOnly, FOCUS_RING, FOCUS_WITHIN_RING } from './interaction'
import { CARD_BORDER, ACCENT_EDGE, TYPE_SCALE } from './card'
import { chromePx } from './scale'
import { TapTip } from './TapTip'
import { VISUALLY_HIDDEN } from './heading'

// A FILTER on the board in front of the reader: a team, a slice of the season, the qualifying
// bar. Moved out of WPBL's StatsView in Oct 2026 for MLB's stats table, which drew its qualifying
// bar as a "✓ Qual" pill of its own. The third of the boards' three visual languages: PageTabs
// for pages, PillGroup for a switch, this for a filter. WPBL's browse pages (the gallery, Reading,
// Watch) had a second chip, filled solid and a size larger, until Oct 2026; it is this one now,
// with its row and its new-item dot, so a filter reads the same on every page of both sections.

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

/** `dot` marks a chip with something new behind it (newSince.ts). `disabled` keeps a chip DRAWN
 *  where the board cannot take it, so a row of filters is the same shape on every board: a dotted
 *  edge and the disabled ink, unpressable but focusable, with `hint` saying why as a tooltip on
 *  hover, focus and tap. `active` still shows what the board does read (Overall's regular season). */
export function FilterChip({ active, onClick, children, dot, disabled = false, hint }: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
  dot?: boolean
  disabled?: boolean
  hint?: string
}) {
  if (disabled) {
    const chip = (
      <Box role="button" tabIndex={0} aria-pressed={active} aria-disabled sx={{
        ...filterChipSx(active), cursor: 'not-allowed', borderStyle: 'dotted',
        // Disabled controls are exempt from the 3:1 edge and 4.5:1 text floors (src/CLAUDE.md), and
        // the dotted edge is what tells them apart from a chip that is simply off. A lit one keeps
        // its accent: it is still the slice the board reads, only not one the reader can change.
        ...(active ? {} : { bgcolor: 'transparent', borderColor: 'text.disabled', color: 'text.disabled' }),
        '&:hover': {},
      }}>
        {children}
        {hint && <span style={VISUALLY_HIDDEN}>, {hint}</span>}
      </Box>
    )
    return hint ? <TapTip title={hint} sx={{ display: 'flex', cursor: 'not-allowed' }}>{chip}</TapTip> : chip
  }
  return (
    <Box {...pressable(onClick)} aria-pressed={active} sx={filterChipSx(active)}>
      {children}
      {dot && (
        <Box component="span" role="img" aria-label="new" sx={{
          display: 'inline-block', width: 6, height: 6, borderRadius: '50%', ml: 0.6, flexShrink: 0,
          bgcolor: 'var(--wpbl-accent-solid)',
        }} />
      )}
    </Box>
  )
}

/** A row of filter chips: ONE LINE THAT SCROLLS SIDEWAYS ON A PHONE, wrapping from sm up.
 *
 *  Wrapped at 375px the gallery's subject row was twenty-odd pills stacked eleven lines deep, a full
 *  screen of names in front of the first photo, on the page whose whole point is the photos. One
 *  swipeable line costs one line, and the chip cut off at the right edge is what says there is more.
 *  Full-bleed on a phone (canceling the page's gutter and handing it back as padding) so a chip
 *  scrolls out under the screen edge rather than being clipped at an invisible margin. From sm up
 *  there is room for a few rows and wrapping shows every name at once. */
export function ChipRow({ mb, children }: { mb: number; children: React.ReactNode }) {
  return (
    <Box sx={{
      display: 'flex', gap: 0.75, mb,
      flexWrap: { xs: 'nowrap', sm: 'wrap' },
      overflowX: { xs: 'auto', sm: 'visible' },
      // `50% - 50vw` rather than a fixed -16px: the page sits inside two 16px gutters (the
      // section's and the page's), and this reaches the screen edge whatever they add up to.
      mx: { xs: 'calc(50% - 50vw)', sm: 0 }, px: { xs: 'calc(50vw - 50%)', sm: 0 },
      scrollbarWidth: 'none', '&::-webkit-scrollbar': { display: 'none' },
      // The containing block for a disabled chip's visually hidden hint (position: absolute). Without
      // it the hint is placed against the page, outside this scroller's clip, and a disabled chip
      // past the right edge widened the whole page on a phone (/wpbl/pitches, Dec 11, 2026).
      position: 'relative',
    }}>
      {children}
    </Box>
  )
}

/** A chip that picks one of many (a season), as a native select so the list is the platform's.
 *  Lit while it is off its default, as a filter chip is while it is on. */
export function FilterSelect({ value, options, onChange, active, ariaLabel, disabled = false, hint, fitChoice = false }: {
  value: string
  /** `group` sorts an option under a heading in the open list (an `<optgroup>`); options with the
   *  same group should be adjacent. Ungrouped options render as they are. `shown` is the chip's
   *  words while the option is picked, where they differ from the list's (`fitChoice` only): the
   *  list says "Boston" under its Team heading, and the closed chip, with no heading beside it,
   *  says "2027: Boston". A plain select can only ever show the option's own text. */
  options: { value: string; label: string; group?: string; shown?: string; disabled?: boolean; hint?: string }[]
  onChange: (v: string) => void
  active: boolean
  ariaLabel: string
  /** As on FilterChip: drawn, unpickable, with `hint` saying why. */
  disabled?: boolean
  hint?: string
  /** As wide as the choice showing, not the widest choice. A native select is always as wide as its
   *  longest option, which for a list that grows after the first paint (the 2027 rosters' teams and
   *  statuses) means a chip that widens under the reader when the read lands, and one wide enough
   *  for "Not yet re-signed" while it says "All". The words are drawn in a span and the select
   *  lies over them, unpainted, so the list, the keyboard and the screen reader are still native. */
  fitChoice?: boolean
}) {
  // Runs of the same group, in order, so the list reads as the caller wrote it.
  const runs: { group?: string; items: typeof options }[] = []
  for (const o of options) {
    const last = runs[runs.length - 1]
    if (last && last.group === o.group) last.items.push(o)
    else runs.push({ group: o.group, items: [o] })
  }
  // A disabled option names why in its own text, the one place an open native list can say it.
  const opt = (o: (typeof options)[number]) => (
    <option key={o.value} value={o.value} disabled={o.disabled}>{o.disabled && o.hint ? `${o.label} (${o.hint})` : o.label}</option>
  )
  const pad = { py: 0.4, pl: 1, pr: 2.25 } as const
  return (
    <Box title={disabled ? hint : undefined} sx={{
      // The ring as well as the edge: an active select's edge is already the accent, so the edge alone
      // drew it focused the same as blurred, and the keyboard sweep could not see where focus was.
      ...filterChipSx(active), position: 'relative', p: 0, '&:focus-within': { borderColor: ACCENT_EDGE }, ...FOCUS_WITHIN_RING,
      ...(disabled ? { cursor: 'not-allowed', bgcolor: 'transparent', borderColor: 'text.disabled', color: 'text.disabled' } : {}),
    }}>
      {fitChoice && (
        <Box component="span" aria-hidden sx={{ ...pad, display: 'block', whiteSpace: 'nowrap' }}>
          {(o => o?.shown ?? o?.label ?? '')(options.find(o => o.value === value))}
        </Box>
      )}
      <Box component="select" value={value} aria-label={disabled && hint ? `${ariaLabel}, ${hint}` : ariaLabel} disabled={disabled}
        onChange={e => onChange((e.target as HTMLSelectElement).value)}
        sx={{
          appearance: 'none', border: 'none', outline: 'none', bgcolor: 'transparent', color: 'inherit',
          font: 'inherit', cursor: disabled ? 'not-allowed' : 'pointer', borderRadius: 999,
          // The chip's own padding, with room on the right for the caret drawn over it.
          ...pad,
          // Over the span, the whole chip its target, its own text unpainted (the span draws it).
          // Transparent ink rather than opacity, so the open list's options keep theirs.
          ...(fitChoice ? { position: 'absolute', inset: 0, width: '100%', color: 'transparent' } : {}),
          '& option, & optgroup': { color: 'text.primary', bgcolor: 'background.paper' },
        }}>
        {runs.map(r => r.group
          ? <optgroup key={`g:${r.group}`} label={r.group}>{r.items.map(opt)}</optgroup>
          : r.items.map(opt))}
      </Box>
      <Box component="span" aria-hidden sx={{ position: 'absolute', right: chromePx(8), fontSize: TYPE_SCALE.caption, pointerEvents: 'none' }}>▾</Box>
    </Box>
  )
}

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
