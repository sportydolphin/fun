// THE QUESTION AS CHIPS, IN THE SEARCH BOX (src/searchChips.ts has the why). One line under the
// field: each piece of the lit row's reading a button, which opens Find's own list for that piece.
// A pick writes new words into the box, and the box answers them as it answers typing.
//
// The menu (ChipSurface and ChoiceList, src/ui/finderChips.tsx) loads on the first tap, since most
// searches are a name and never open one: the box's own module stays the size it was.

import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { questionChips, settleOptions, type ChipOption, type ChipReading, type QuestionChip, type TopHref } from '../searchChips'
import type { FinderSection } from '../finderSearch'
import { CARD_BORDER, TYPE_SCALE, ACCENT_EDGE } from './card'
import { chromePx } from './scale'

const loadMenu = () => import('./searchChipMenu')
const ChipMenu = lazy(loadMenu)
type Settled = { options: (ChipOption & { text: string })[]; drop: string | null }
/** How long the box is left alone before the side and grain chips' menus are checked ahead of a tap. */
const SETTLE_IDLE_MS = 300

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
  // HOW IT IS COUNTED, FILLED: the side and the grain are switches, the rest is the question, and as
  // a row of identical outlines "3-2 count, K, Plate appearances, Pitching" read as four of one thing.
  '.cmdk-chip-mode': { bgcolor: 'action.selected' },
  // Checking its choices: the edge says the tap landed while the words are read back.
  '.cmdk-chip[aria-busy="true"]': { borderColor: ACCENT_EDGE, cursor: 'progress' },
  // A PIECE WITH NOTHING TO CHANGE IT TO is words, not a button (`fixed`).
  '.cmdk-chip-fixed': { borderColor: 'transparent', bgcolor: 'transparent', color: 'text.secondary', cursor: 'default', px: 0.5, '&:hover': { borderColor: 'transparent' } },
  '.cmdk-chip-sep': { alignSelf: 'center', flexShrink: 0, width: '1px', height: chromePx(18), bgcolor: 'divider', mx: 0.25 },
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
  const [open, setOpen] = useState<{ chip: QuestionChip; anchor: HTMLElement } & Settled | null>(null)
  // EACH CHIP'S CHOICES ARE CHECKED ONCE PER READING, whether a tap or the look-ahead below asks first.
  // A new map for each set of chips: the keys repeat across readings ("grain"), the choices do not.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const settled = useMemo(() => new Map<string, Promise<Settled>>(), [chips])
  const settle = (chip: QuestionChip): Promise<Settled> => {
    let s = settled.get(chip.key)
    if (!s) {
      const removal = chip.remove?.() ?? null
      s = Promise.all([settleOptions(chip.options(), top), removal ? settleOptions([removal], top) : Promise.resolve([])])
        .then(([options, dropped]) => ({ options, drop: dropped[0]?.text ?? null }))
      settled.set(chip.key, s)
    }
    return s
  }
  // THE SIDE AND THE GRAIN, CHECKED AHEAD of a tap once typing stops: a handful of choices each, and
  // the two whose words most often fail to read back. One that has none left is drawn as words.
  const [dead, setDead] = useState<ReadonlySet<string>>(() => new Set())
  useEffect(() => {
    setDead(new Set())
    let gone = false
    const t = setTimeout(() => {
      for (const c of chips.filter(x => x.mode && !x.fixed)) {
        void settle(c).then(r => {
          if (!gone && !r.drop && !r.options.some(o => !o.on)) setDead(d => new Set(d).add(c.key))
        })
      }
    }, SETTLE_IDLE_MS)
    return () => { gone = true; clearTimeout(t) }
    // `settle` is new each render but reads only `settled` and `top`; the chips are what change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chips])
  // The menu's code ahead of the first tap, which waited on it with nothing on screen (the bar only
  // draws for a stat question, so the box's own module is still the size it was).
  useEffect(() => { void loadMenu() }, [])
  const [busy, setBusy] = useState<string | null>(null)
  // A second tap while the first chip's choices are still being checked opens the second.
  const asked = useRef(0)
  const openChip = async (chip: QuestionChip, anchor: HTMLElement) => {
    const ask = ++asked.current
    setBusy(chip.key)
    const r = await settle(chip)
    if (ask !== asked.current) return
    setBusy(null)
    setOpen({ chip, anchor, ...r })
  }
  const pick = (text: string, removed: boolean) => {
    const chip = open?.chip.key.replace(/-\d+$/, '') ?? ''
    setOpen(null)
    onPick({ text, chip, removed })
  }
  return (
    <div className="cmdk-chips" role="toolbar" aria-label="Question" data-testid="cmdk-chips">
      {chips.map((c, i) => {
        const add = c.key === 'add'
        const label = add ? 'Add to the question' : `${c.name}: ${c.face}`
        const mode = c.mode ? ' cmdk-chip-mode' : ''
        // The rule between how it is counted and what it asks.
        const sep = c.mode && !chips[i + 1]?.mode && i < chips.length - 1 ? <span className="cmdk-chip-sep" aria-hidden /> : null
        if (c.fixed || dead.has(c.key)) {
          return (
            <React.Fragment key={c.key}>
              <span className={`cmdk-chip cmdk-chip-fixed${mode}`} data-chip={c.key} aria-label={label}>{c.face}</span>
              {sep}
            </React.Fragment>
          )
        }
        return (
          <React.Fragment key={c.key}>
            <button type="button" className={add ? 'cmdk-chip cmdk-chip-add' : `cmdk-chip${mode}`} aria-label={label} aria-haspopup="dialog"
              aria-busy={busy === c.key || undefined} data-chip={c.key}
              // Kept in the box: a press here must not take focus from the field until the menu opens.
              onMouseDown={e => e.preventDefault()}
              onClick={e => { void openChip(c, e.currentTarget) }}>
              {add ? '+' : c.face}
            </button>
            {sep}
          </React.Fragment>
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
