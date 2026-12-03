// THE QUESTION AS CHIPS, IN THE SEARCH BOX (src/searchChips.ts has the why). One line under the
// field: each piece of the lit row's reading a button, which opens Find's own list for that piece.
// A pick writes new words into the box, and the box answers them as it answers typing.
//
// The menu (ChipSurface and ChoiceList, src/ui/finderChips.tsx) loads on the first tap, since most
// searches are a name and never open one: the box's own module stays the size it was.

import React, { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { questionChips, settleOptions, type ChipOption, type ChipReading, type QuestionChip, type TopHref } from '../searchChips'
import type { FinderSection } from '../finderSearch'
import { CARD_BORDER, TYPE_SCALE, ACCENT_EDGE } from './card'
import { chromePx } from './scale'

const ChipMenu = lazy(() => import('./searchChipMenu'))

/** The bar's look, written once with the box's own stylesheet (CommandPalette's PaletteStyles). */
export const CHIPS_SX = {
  // ONE LINE, scrolled sideways on a phone rather than wrapped, so the list under it moves by one
  // line when a question first reads, and never again as the chips change.
  '.cmdk-chips': {
    display: 'flex', alignItems: 'center', gap: 0.75, px: 2, py: 0.75, borderBottom: '1px solid', borderColor: 'divider',
    overflowX: 'auto', scrollbarWidth: 'none', '&::-webkit-scrollbar': { display: 'none' }, minHeight: chromePx(44), boxSizing: 'border-box',
  },
  '.cmdk-chip': {
    display: 'inline-flex', alignItems: 'center', flexShrink: 0, minHeight: chromePx(30), px: 1.25, borderRadius: 999,
    border: '1px solid', borderColor: CARD_BORDER, bgcolor: 'transparent', color: 'text.primary', font: 'inherit',
    fontSize: TYPE_SCALE.meta, fontWeight: 700, whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none',
    '&:hover': { borderColor: ACCENT_EDGE, '@media (hover: none)': { borderColor: CARD_BORDER } },
    '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
    '&[aria-disabled="true"]': { cursor: 'default', '&:hover': { borderColor: CARD_BORDER } },
  },
  '.cmdk-chip-add': { width: chromePx(30), px: 0, justifyContent: 'center', fontSize: TYPE_SCALE.body },
  '.cmdk-chip-sep': { color: 'text.secondary', fontSize: TYPE_SCALE.meta, flexShrink: 0 },
} as const

export interface ChipPick {
  /** The words the box now holds. */
  text: string
  /** Which piece changed: "stat", "season", "hand". */
  chip: string
  /** Dropped rather than changed. */
  removed: boolean
}

/**
 * The bar. `top` is the box's top-row link for a text (searchChips' `boxTopHref`, with the section's
 * player questions), which every choice is checked against before its menu lists it.
 */
export function QuestionChipsBar({ section, reading, seasons, top, onPick }: {
  section: FinderSection
  reading: ChipReading
  seasons: readonly number[]
  top: TopHref
  onPick: (pick: ChipPick) => void
}) {
  const chips = useMemo(() => questionChips(section, reading, { seasons }), [section, reading, seasons])
  const [open, setOpen] = useState<{ chip: QuestionChip; anchor: HTMLElement; options: (ChipOption & { text: string })[]; drop: string | null } | null>(null)
  // A second tap while the first chip's choices are still being checked opens the second.
  const asked = useRef(0)
  const openChip = async (chip: QuestionChip, anchor: HTMLElement) => {
    const ask = ++asked.current
    const removal = chip.remove?.() ?? null
    const [options, dropped] = await Promise.all([
      settleOptions(chip.options(), top),
      removal ? settleOptions([removal], top) : Promise.resolve([]),
    ])
    if (ask !== asked.current) return
    setOpen({ chip, anchor, options, drop: dropped[0]?.text ?? null })
  }
  const pick = (text: string, removed: boolean) => {
    const chip = open?.chip.key.replace(/-\d+$/, '') ?? ''
    setOpen(null)
    onPick({ text, chip, removed })
  }
  return (
    <div className="cmdk-chips" role="toolbar" aria-label="Question" data-testid="cmdk-chips">
      {chips.map(c => {
        const add = c.key === 'add'
        const label = add ? 'Add to the question' : `${c.name}: ${c.face}`
        return (
          <button key={c.key} type="button" className={add ? 'cmdk-chip cmdk-chip-add' : 'cmdk-chip'} aria-label={label} aria-haspopup="dialog"
            data-chip={c.key}
            // Kept in the box: a press here must not take focus from the field until the menu opens.
            onMouseDown={e => e.preventDefault()}
            onClick={e => { void openChip(c, e.currentTarget) }}>
            {add ? '+' : c.face}
          </button>
        )
      })}
      {open && (
        <Suspense fallback={null}>
          <ChipMenu chip={open.chip} anchor={open.anchor} options={open.options} drop={open.drop}
            onPick={text => pick(text, false)} onDrop={text => pick(text, true)}
            // Closed without a pick (Done, Escape): back to the chip it came from.
            onClose={() => { const at = open.anchor; setOpen(null); at.focus() }} />
        </Suspense>
      )}
    </div>
  )
}
