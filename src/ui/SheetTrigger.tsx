import React from 'react'
import { Box } from '@mui/material'
import { ExpandMore } from '@mui/icons-material'
import { pressable, hoverOnly, FOCUS_RING, FOCUS_WITHIN_RING } from './interaction'
import { TYPE_SCALE } from './card'
import { typePx } from './scale'

// THE PHONE'S ONE CONTROL that opens a stats board's sheet: "Sort WAR", "Filters". Both sections'
// stats pages draw it beside a PillGroup (Hitting / Pitching), so it is drawn as that switch's
// twin: the same gray track, height and type. Until Nov 2026 each section drew its own, and all of
// them were an outlined chip lit in the accent whenever it sorted, a size of type larger than the
// switch, with a 5px "▾" for a caret. It looked selected when nothing was, and the row read as two
// components from two pages. The accent is now only the dot, which says a filter is set, so a
// filter is never silently on.

/** `lead` is the secondary word before the label ("Sort", or "Worst" when reversed). */
export function SheetTrigger({ lead, label, set, open, onOpen, ariaLabel }: {
  lead?: string
  label: React.ReactNode
  /** Something in the sheet is off its default: draws the dot. */
  set: boolean
  open: boolean
  onOpen: () => void
  ariaLabel: string
}) {
  return (
    <Box {...pressable(onOpen)} aria-haspopup="dialog" aria-expanded={open} aria-label={ariaLabel} sx={{ ...FOCUS_RING, ...TRIGGER_SX }}>
      {lead && <Box component="span" sx={{ color: 'text.secondary' }}>{lead}</Box>}
      {label}
      {set && <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: 'var(--wpbl-accent-solid)' }} />}
      <ExpandMore aria-hidden sx={{ fontSize: '1.15em', color: 'text.secondary', ml: -0.25 }} />
    </Box>
  )
}

// 34 is the PillGroup's height beside it: 28 per segment plus its 3px track on each side.
const TRIGGER_SX = {
  display: 'inline-flex', alignItems: 'center', gap: 0.5, flexShrink: 0,
  cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap',
  minHeight: 34, pl: 1.25, pr: 0.75, borderRadius: 999, bgcolor: 'action.hover',
  fontSize: TYPE_SCALE.micro, fontWeight: 800, letterSpacing: typePx(0.3),
  color: 'text.primary', transition: 'background-color 0.15s',
  ...hoverOnly({ bgcolor: 'action.selected' }),
} as const

/**
 * SheetTrigger's twin for a plain choice of one: the same gray pill, opening the platform's own list.
 * For the phone's Stats row, where "Standard", "Sort xwOBA" and "Filters" sit side by side and have to
 * read as one family of controls, though only two of them open a sheet. A native select, so the list,
 * the keyboard and the screen reader are the platform's; the words are drawn in a span and the select
 * lies over them unpainted, so the pill is as wide as the choice showing, not the longest option.
 */
export function TriggerSelect({ value, options, onChange, ariaLabel }: {
  value: string
  /** `group` puts an option under a heading in the open list; options of one group must be adjacent. */
  options: { value: string; label: string; group?: string; disabled?: boolean; hint?: string }[]
  onChange: (v: string) => void
  ariaLabel: string
}) {
  const runs: { group?: string; items: typeof options }[] = []
  for (const o of options) {
    const last = runs[runs.length - 1]
    if (last && last.group === o.group) last.items.push(o)
    else runs.push({ group: o.group, items: [o] })
  }
  const opt = (o: (typeof options)[number]) => (
    <option key={o.value} value={o.value} disabled={o.disabled}>{o.disabled && o.hint ? `${o.label} (${o.hint})` : o.label}</option>
  )
  return (
    <Box sx={{ ...TRIGGER_SX, ...FOCUS_WITHIN_RING, position: 'relative' }}>
      <Box component="span" aria-hidden>{options.find(o => o.value === value)?.label ?? ''}</Box>
      <ExpandMore aria-hidden sx={{ fontSize: '1.15em', color: 'text.secondary', ml: -0.25 }} />
      <Box component="select" value={value} aria-label={ariaLabel}
        onChange={e => onChange((e.target as HTMLSelectElement).value)}
        sx={{
          position: 'absolute', inset: 0, width: '100%', appearance: 'none', border: 'none', outline: 'none',
          bgcolor: 'transparent', color: 'transparent', font: 'inherit', cursor: 'pointer', borderRadius: 999,
          '& option, & optgroup': { color: 'text.primary', bgcolor: 'background.paper' },
        }}>
        {runs.map(r => r.group
          ? <optgroup key={`g:${r.group}`} label={r.group}>{r.items.map(opt)}</optgroup>
          : r.items.map(opt))}
      </Box>
    </Box>
  )
}
