import React, { useEffect, useRef } from 'react'
import { Box } from '@mui/material'
import { linkPress, pressable, FOCUS_RING } from './interaction'
import { TYPE_SCALE } from './card'
import { TapTip } from './TapTip'
import { VISUALLY_HIDDEN } from './heading'

// THE ROW THAT PICKS A PAGE WITHIN A TAB: WPBL Stats' boards, MLB Stats' boards, MLB Standings'
// modes. Moved out of WPBL's StatsView in Oct 2026, when MLB's equivalents were still a centered
// segmented pill, the same control MLB used for a setting, so a page and a filter on that page
// looked alike. Underline tabs because that is what they are: tapping one replaces what is under
// it. Three visual languages, one per job, in both sections: these for pages, PillGroup for a
// switch that applies to whichever page you are on, chips for filters.
//
// Left-aligned and scrolling sideways rather than wrapping, with the chosen tab kept in view.

/** Both sections' accent. The foreground-safe var would lose the underline's weight in light mode;
 *  a 2px rule is not text, so the raw accent clears the non-text contrast bar. */
const UNDERLINE = '#60a5fa'

export interface PageTab {
  value: string
  label: string
  /** A real link (linkPress): a tab that is its own address must be one a crawler can follow and a
   *  reader can open in a new tab. Leave it off for one that only switches what is drawn. */
  href?: string
  /** Drawn after the label, e.g. WPBL's NewDot. Aria-hidden by its owner, so pass `ariaLabel` too. */
  adornment?: React.ReactNode
  ariaLabel?: string
  /** A hover tooltip: what the adornment means, where it is a dot. */
  title?: string
  /** Drawn, in the disabled ink and unpressable, with `hint` saying why on hover, focus and tap, as
   *  PillGroup does: a tab that comes and goes would move every tab after it (Tracked on a slice the
   *  radar does not cover). */
  disabled?: boolean
  hint?: string
}

export function PageTabs({ options, value, onChange, mb = 1.25, sub = false }: {
  options: PageTab[]
  value: string
  onChange: (v: string) => void
  mb?: number | { xs?: number; sm?: number; md?: number }
  /** A second row, picking a page WITHIN the tab above it (WPBL's Analysis boards): smaller type,
   *  so the two rows read as a level and the level under it rather than as two rows of equals. */
  sub?: boolean
}) {
  // THE CHOSEN TAB IS KEPT IN VIEW. The row scrolls sideways on a phone, and a link to one of the
  // later tabs opened with its own underline off the right edge, so nothing on screen said which
  // page this was. Sideways only, and only as far as it takes: `scrollIntoView` would also scroll
  // the page. Mount covers a move between parents, which remounts the row.
  const rowRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = rowRef.current
    const tab = row?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!row || !tab) return
    const r = row.getBoundingClientRect(), t = tab.getBoundingClientRect()
    const pad = 16
    if (t.right > r.right) row.scrollLeft += t.right - r.right + pad
    else if (t.left < r.left) row.scrollLeft -= r.left - t.left + pad
  }, [value])

  return (
    <Box ref={rowRef} sx={{
      display: 'flex', alignItems: 'flex-end', gap: { xs: 1.5, sm: 2 }, mb,
      borderBottom: '1px solid', borderColor: 'divider',
      overflowX: 'auto', '&::-webkit-scrollbar': { display: 'none' },
      msOverflowStyle: 'none', scrollbarWidth: 'none',
    }}>
      {options.map(o => {
        const on = o.value === value
        const off = !!o.disabled && !on
        // Focusable when off, so a keyboard reaches the hint the way a mouse does on hover.
        const press = off ? { role: 'button', tabIndex: 0, 'aria-disabled': true }
          : o.href ? linkPress(o.href, () => onChange(o.value)) : pressable(() => onChange(o.value))
        const tab = (
          // aria-current on a plain button too: it is the page indicator either way, and it is what
          // the keep-in-view effect above looks for.
          <Box key={o.value} {...press} aria-current={on ? 'page' : undefined} aria-label={o.ariaLabel} title={o.title} sx={{
            ...FOCUS_RING,
            pb: sub ? 0.75 : 1, mb: '-1px', flexShrink: 0, cursor: off ? 'not-allowed' : 'pointer', userSelect: 'none',
            whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center',
            textDecoration: 'none',
            borderBottom: '2px solid', borderColor: on ? UNDERLINE : 'transparent',
            color: on ? 'text.primary' : off ? 'text.disabled' : 'text.secondary',
            // Tightened on a phone so WPBL's five fit 375px without the last one hanging off the edge.
            fontSize: sub ? TYPE_SCALE.body : { xs: TYPE_SCALE.body, sm: TYPE_SCALE.title },
            fontWeight: on ? 800 : 600, transition: 'color 0.15s',
            '&:hover': off ? {} : { color: 'text.primary' },
          }}>
            {o.label}
            {off && o.hint && <span style={VISUALLY_HIDDEN}>, {o.hint}</span>}
            {o.adornment}
          </Box>
        )
        return off && o.hint
          ? <TapTip key={o.value} title={o.hint} sx={{ display: 'flex', cursor: 'not-allowed' }}>{tab}</TapTip>
          : tab
      })}
    </Box>
  )
}
