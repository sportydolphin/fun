import { useMemo, useState } from 'react'
import { Box } from '@mui/material'
import { SectionCard, TYPE_SCALE } from './ui'
import { NameText } from '../ui/NameText'
import { InfoDot } from '../ui/InfoDot'
import { typePx } from '../ui/scale'
import { CARD_PAD_X } from '../ui/card'
import { edgeRowsSx, rowStripe } from '../ui/tableRows'
import { FOCUS_RING } from '../ui/interaction'
import { useUnits } from '../UnitsContext'
import { fmtSpeed, speedUnit } from '../lib/units'
import { breakText, pitchTypeLabel } from './trackingReadings'
import { useWpblPlayerLink } from './LinkContext'
import type { ArsenalRow } from './derive/pitchArsenal'
import type { WpblPlayer } from './types'

// The Tracked board's pitch types (derive/pitchArsenal.ts): one row per pitcher and type, sortable
// by any column. Opens on the pitcher, busiest pitch first, so a pitcher's arsenal reads as a block;
// a figure's header ranks every pitch in the league by it.

type Key = 'pitcher' | 'pitches' | 'usage' | 'velo' | 'spin' | 'hbreak' | 'vbreak' | 'xWhiff' | 'whiff'
const pct = (v: number | null) => (v == null ? '—' : `${(100 * v).toFixed(1)}%`)

const thSx = {
  fontSize: TYPE_SCALE.micro, fontWeight: 700, textTransform: 'uppercase', letterSpacing: typePx(0.4),
  color: 'text.secondary', py: 0.6, px: { xs: 0.4, sm: 0.85 }, textAlign: 'right', whiteSpace: 'nowrap',
  borderBottom: '1px solid', borderColor: 'divider',
} as const
const tdSx = {
  fontSize: TYPE_SCALE.body, fontWeight: 600, py: 0.75, px: { xs: 0.4, sm: 0.85 }, textAlign: 'right',
  borderTop: '1px solid', borderColor: 'divider', whiteSpace: 'nowrap', verticalAlign: 'middle',
  fontVariantNumeric: 'tabular-nums',
} as const
const nameSx = { textAlign: 'left', width: '100%', maxWidth: 0, minWidth: '7.5rem' } as const
const scrollerSx = { overflowX: 'auto', ...edgeRowsSx(CARD_PAD_X) } as const
const headButtonSx = {
  ...FOCUS_RING, all: 'unset', cursor: 'pointer', borderRadius: 0.5, font: 'inherit', color: 'inherit',
  letterSpacing: 'inherit', textTransform: 'inherit',
} as const

export default function PitchArsenalTable({ rows, players, min, accent, onOpen }: {
  rows: ArsenalRow[]
  /** Labeled with the team each played for that season. */
  players: WpblPlayer[]
  /** The fewest pitches of a type to list: the board's own (`minTyped`). */
  min: number
  accent: string
  onOpen: (p: WpblPlayer) => void
}) {
  const { units } = useUnits()
  const playerLink = useWpblPlayerLink()
  const byId = useMemo(() => new Map(players.map(p => [p.id, p])), [players])
  const [sort, setSort] = useState<{ key: Key; asc: boolean }>({ key: 'pitcher', asc: true })

  const cols: { key: Key; head: string; cell: (r: ArsenalRow, throws: string | null) => string; asc?: boolean }[] = [
    { key: 'pitches', head: '#', cell: r => String(r.pitches) },
    { key: 'usage', head: 'Usage', cell: r => pct(r.usage) },
    { key: 'velo', head: 'Velo', cell: r => fmtSpeed(r.velo, units) },
    { key: 'spin', head: 'Spin', cell: r => (r.spin == null ? '—' : String(Math.round(r.spin))) },
    { key: 'hbreak', head: 'HB', cell: (r, t) => breakText(r.hbreak, t) },
    { key: 'vbreak', head: 'VB', cell: r => (r.vbreak == null ? '—' : String(Math.round(r.vbreak))) },
    { key: 'xWhiff', head: 'xWhiff%', cell: r => pct(r.xWhiff) },
    { key: 'whiff', head: 'Whiff%', cell: r => pct(r.whiff) },
  ]

  const listed = useMemo(() => {
    const named = rows.filter(r => byId.has(r.pitcherId))
    const name = (r: ArsenalRow) => byId.get(r.pitcherId)!.name
    const dir = sort.asc ? 1 : -1
    return [...named].sort((a, b) => {
      if (sort.key === 'pitcher') return dir * name(a).localeCompare(name(b)) || b.pitches - a.pitches
      // Arm-side break ranks by its size: the sign only says which way, and that depends on the hand.
      const v = (r: ArsenalRow) => (sort.key === 'hbreak' ? (r.hbreak == null ? null : Math.abs(r.hbreak)) : r[sort.key])
      const x = v(a), y = v(b)
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1
      return dir * (x - y) || b.pitches - a.pitches || name(a).localeCompare(name(b))
    })
  }, [rows, byId, sort])

  const pick = (key: Key, asc = false) => setSort(s => (s.key === key ? { key, asc: !s.asc } : { key, asc }))
  const head = (key: Key, label: string, asc?: boolean) => (
    <Box component="button" type="button" onClick={() => pick(key, asc)} sx={{ ...headButtonSx, color: sort.key === key ? accent : 'inherit' }}>
      {label}{sort.key === key ? (sort.asc ? ' ↑' : ' ↓') : ''}
    </Box>
  )
  const ariaSort = (key: Key) => (sort.key === key ? (sort.asc ? 'ascending' as const : 'descending' as const) : undefined)

  if (listed.length === 0) return null
  return (
    <SectionCard bare title="Pitch types" titleAdornment={<InfoDot text={[
      'Each pitcher\'s pitches by the type the radar gave them. Usage: share of the pitcher\'s typed pitches.',
      `Velo in ${speedUnit(units)}, spin in rpm. HB: sideways break in inches, toward the arm or glove side. VB: vertical break in inches, gravity included.`,
      "xWhiff%: the league's whiff rate on swings at pitches with the same speed, spin, break and extension. Whiff%: the pitcher's own share of swings missed.",
      `Minimum ${min} pitches of the type.`,
    ]} />}>
      <Box sx={scrollerSx}>
        <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
          <Box component="thead">
            <Box component="tr">
              <Box component="th" aria-sort={ariaSort('pitcher')} sx={{ ...thSx, ...nameSx }}>{head('pitcher', 'Pitcher', true)}</Box>
              <Box component="th" sx={{ ...thSx, textAlign: 'left' }}>Type</Box>
              {cols.map(c => <Box component="th" key={c.key} aria-sort={ariaSort(c.key)} sx={thSx}>{head(c.key, c.head, c.asc)}</Box>)}
            </Box>
          </Box>
          <Box component="tbody">
            {listed.map((r, i) => {
              const p = byId.get(r.pitcherId)!
              return (
                <Box component="tr" key={`${r.pitcherId}|${r.type}`} sx={rowStripe(i)}>
                  <Box component="td" sx={{ ...tdSx, ...nameSx }}>
                    <NameText name={p.name} linkProps={playerLink(p, onOpen)} sx={{ display: 'block', fontSize: TYPE_SCALE.body, fontWeight: 700 }} />
                  </Box>
                  <Box component="td" sx={{ ...tdSx, textAlign: 'left' }}>{pitchTypeLabel(r.type)}</Box>
                  {cols.map(c => <Box component="td" key={c.key} sx={tdSx}>{c.cell(r, p.throws ?? null)}</Box>)}
                </Box>
              )
            })}
          </Box>
        </Box>
      </Box>
    </SectionCard>
  )
}
