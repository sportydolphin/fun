// One chip's menu in the search box: Find's own list of choices (src/ui/finderChips.tsx), each one
// already checked to read back as itself (searchChips' `settleOptions`), and Remove where the piece
// can go. Loaded on the first tap (searchChipsBar.tsx).

import { Box, Typography } from '@mui/material'
import { ChipSurface, ChoiceList, type ChoiceGroup } from './finderChips'
import type { ChipOption, QuestionChip } from '../searchChips'
import { TYPE_SCALE } from './card'
import { FOCUS_RING, hoverOnly, pressable } from './interaction'
import { chromePx } from './scale'

// Over the search box (CommandPalette's `.cmdk-root`, 1900), or the menu opens behind it.
const CHIP_MENU_Z = 1950

export default function SearchChipMenu({ chip, anchor, options, drop, onPick, onDrop, onClose }: {
  chip: QuestionChip
  anchor: HTMLElement
  options: (ChipOption & { text: string })[]
  /** The words without this piece, when it can go. */
  drop: string | null
  onPick: (text: string) => void
  onDrop: (text: string) => void
  onClose: () => void
}) {
  const groups: ChoiceGroup[] = []
  options.forEach((o, i) => {
    const g = groups.find(x => x.label === o.group) ?? (groups.push({ label: o.group, options: [] }), groups[groups.length - 1])
    g.options.push({ value: String(i), label: o.label })
  })
  const on = options.findIndex(o => o.on)
  const choices = options.filter(o => !o.on).length
  return (
    <ChipSurface anchor={anchor} open onClose={onClose} title={chip.key === 'add' ? 'Add' : chip.name} zIndex={CHIP_MENU_Z} keepFocus>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {choices > 0 && (
          <ChoiceList groups={groups} value={on >= 0 ? String(on) : ''} searchLabel={`Find ${chip.name.toLowerCase()}`}
            onPick={v => { const o = options[Number(v)]; if (o.on) onClose(); else onPick(o.text) }} />
        )}
        {/* Said, not left blank: a piece with nothing else the box can read in its place. */}
        {!choices && !drop && <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>No other reading</Typography>}
        {drop != null && (
          <Box {...pressable(() => onDrop(drop))} sx={{
            ...FOCUS_RING, alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', minHeight: chromePx(34), px: 1.25,
            borderRadius: 999, cursor: 'pointer', userSelect: 'none', fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary',
            ...hoverOnly({ color: 'text.primary' }),
          }}>Remove</Box>
        )}
      </Box>
    </ChipSurface>
  )
}
