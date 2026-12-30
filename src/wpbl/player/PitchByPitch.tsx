import { useMemo, useState } from 'react'
import { Box, Typography } from '@mui/material'
import { useUnits } from '../../UnitsContext'
import { fmtSpeed, speedUnit } from '../../lib/units'
import { shortDate } from '../../lib/format'
import { linkTo } from '../../nav'
import { useEdgeFade } from '../../ui/edgeFade'
import { FilterSelect } from '../../ui/FilterChip'
import { InfoDot } from '../../ui/InfoDot'
import { NameColumn, NameText } from '../../ui/NameText'
import { PillGroup } from '../../ui/PillGroup'
import {
  BLOCK_GAP, ExpandToggle, LOG_MAX_H, LOG_MAX_H_XS, bleedSx, tdSx, thSx, useCollapsibleTable,
} from '../../ui/playerCard'
import { rowStripe } from '../../ui/tableRows'
import { SectionHead } from '../cardParts'
import { pitchResult, pitchTableRows, pitchTypesOf, type PitchSort, type PitchSortKey, type PitchView } from '../derive/pitchTable'
import type { ExplorerPitch } from '../derive/pitchExplorer'
import { labelOf } from '../pitchPalette'
import { wpblPlayerPath } from '../routes'
import type { WpblGame, WpblPlayer } from '../types'
import { FOCUS_RING, TYPE_SCALE, TextGhost, chromePx, hoverOnly } from '../ui'

// A player's tracked pitches, a row each: the ones a batter saw, or the ones a pitcher threw. The
// card had the averages (Quality of contact, Pitch types) and the places (Hit locations, Pitch
// locations) and nowhere to read the speed of one pitch or one ball hit, which is what a player
// asked for (Dec 2026).
//
// THE TWO SIDES DIFFER WHERE THE QUESTION DOES. A batter's opens on balls in play, with both speeds
// first; a pitcher's opens on every pitch, names the pitch before its speed, and adds its spin and a
// pitch type filter, which with a sort finds the best curveball.

export type PitchSide = 'batting' | 'pitching'
type ColKey = 'date' | 'name' | 'type' | 'speed' | 'spin' | 'exit' | 'result'
/** `ghost` is the loading cell's text, about as wide as a real one. */
const COLS: Record<ColKey, { label: string; sort?: PitchSortKey; right?: boolean; ghost: string }> = {
  date: { label: 'Date', sort: 'date', ghost: 'Aug 00' },
  name: { label: '', ghost: 'K. Whitmore' },
  type: { label: 'Pitch', ghost: 'Fastball' },
  speed: { label: 'Velo', sort: 'speed', right: true, ghost: '00.0' },
  spin: { label: 'Spin', sort: 'spin', right: true, ghost: '0,000' },
  exit: { label: 'EV', sort: 'exit', right: true, ghost: '00.0' },
  result: { label: 'Result', ghost: 'Groundout' },
}
// A batter's speeds come before the type and the result, so a phone shows them unscrolled.
const ORDER: Record<PitchSide, readonly ColKey[]> = {
  batting: ['date', 'name', 'speed', 'exit', 'type', 'result'],
  pitching: ['date', 'name', 'type', 'speed', 'spin', 'result', 'exit'],
}

const IN_PLAY: { value: PitchView; label: string } = { value: 'inplay', label: 'In play' }
const ALL: { value: PitchView; label: string } = { value: 'all', label: 'All pitches' }
/** Each side's own opening view first. */
const VIEWS: Record<PitchSide, { value: PitchView; label: string }[]> = { batting: [IN_PLAY, ALL], pitching: [ALL, IN_PLAY] }
/** Rows before "Show more". */
export const PITCH_ROWS = 10

const linkSx = {
  font: 'inherit', color: 'inherit', textDecoration: 'none', cursor: 'pointer', borderRadius: 0.5,
  ...FOCUS_RING, ...hoverOnly({ textDecoration: 'underline' }),
} as const
// Capped on a phone, so the name steps down to "K. Whitmore" and both speeds stay on screen.
const nameSx = { ...linkSx, display: 'block', maxWidth: { xs: '7rem', sm: 'none' } } as const
const buttonSx = { ...linkSx, bgcolor: 'transparent', border: 'none', p: 0, m: 0 } as const

export function PitchByPitch({ side, pitches, expected = PITCH_ROWS, games, players, accent, onOpenGame }: {
  /** Whose table it is: the batter's who saw the pitches, or the pitcher's who threw them. */
  side: PitchSide
  /** The player's pitches for the season and scope on the card; null while they are read. */
  pitches: readonly ExplorerPitch[] | null
  /** While loading, the rows of the opening view the box score says to expect, so the table holds its height. */
  expected?: number
  games: ReadonlyMap<string, WpblGame>
  players: readonly WpblPlayer[]
  accent: string
  onOpenGame?: (game: WpblGame) => void
}) {
  const { units } = useUnits()
  const [view, setView] = useState<PitchView>(VIEWS[side][0].value)
  const [pickedType, setType] = useState('')
  const [sort, setSort] = useState<PitchSort>({ key: 'date', asc: false })
  const { expanded, toggle, sectionRef, scrollerRef } = useCollapsibleTable()
  const fade = useEdgeFade(scrollerRef)
  const byId = useMemo(() => new Map(players.map(p => [p.id, p])), [players])
  const types = useMemo(() => pitchTypesOf(pitches ?? []), [pitches])
  // A type picked on one season or slice and not thrown in the next filters nothing there.
  const type = types.includes(pickedType) ? pickedType : ''
  const rows = useMemo(() => pitchTableRows(pitches ?? [], view, sort, type || null), [pitches, view, sort, type])
  if (pitches?.length === 0) return null

  const total = pitches ? rows.length : expected
  // Not for a row or two, as the game log has it: a button the height of the row it hides.
  const cut = total > PITCH_ROWS + 2 ? PITCH_ROWS : total
  const shown = expanded ? rows : rows.slice(0, cut)
  const unit = speedUnit(units)
  const cols = ORDER[side]
  const otherOf = (p: ExplorerPitch) => (side === 'batting' ? p.pitcherId : p.batterId)

  const pick = (key: PitchSortKey) => setSort(s => ({ key, asc: s.key === key ? !s.asc : false }))
  const head = (key: PitchSortKey, label: string, sx?: object) => (
    <Box component="th" scope="col" key={key} aria-sort={sort.key === key ? (sort.asc ? 'ascending' : 'descending') : undefined} sx={{ ...thSx, ...sx }}>
      <Box component="button" type="button" onClick={() => pick(key)}
        sx={{ ...buttonSx, letterSpacing: 'inherit', textTransform: 'inherit', color: sort.key === key ? accent : 'inherit' }}>
        {label}{sort.key === key ? (sort.asc ? ' ↑' : ' ↓') : ''}
      </Box>
    </Box>
  )
  const left = { textAlign: 'left' } as const
  const cell = (k: ColKey, p: ExplorerPitch) => {
    if (k === 'date') {
      const game = games.get(p.game_id)
      const date = game?.game_date ? shortDate(game.game_date) : '—'
      return game && onOpenGame
        ? <Box component="button" type="button" onClick={() => onOpenGame(game)} sx={buttonSx}>{date}</Box>
        : date
    }
    if (k === 'name') {
      const other = byId.get(otherOf(p) ?? '')
      return other ? <NameText name={other.name} linkProps={linkTo(wpblPlayerPath(other, players))} sx={nameSx} /> : '—'
    }
    if (k === 'type') return `${labelOf(p.type)}${p.estimated ? '*' : ''}`
    if (k === 'result') return pitchResult(p) ?? '—'
    if (k === 'spin') return p.spin == null ? '—' : Math.round(p.spin).toLocaleString('en-US')
    const mph = k === 'speed' ? p.speed : p.exitSpeed
    return mph == null ? '—' : fmtSpeed(mph, units)
  }

  return (
    <Box ref={sectionRef} sx={{ mt: BLOCK_GAP }}>
      <SectionHead title="Pitch by pitch" caption={pitches ? `${total} tracked` : <TextGhost>00 tracked</TextGhost>} />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
        <PillGroup dense options={VIEWS[side]} value={view} onChange={v => setView(v as PitchView)} />
        {side === 'pitching' && (
          <FilterSelect fitChoice value={type} active={type !== ''} ariaLabel="Pitch type" onChange={setType}
            options={[{ value: '', label: 'All types' }, ...types.map(t => ({ value: t, label: labelOf(t) }))]} />
        )}
        <InfoDot label="About these pitches" text={[
          `Velo: the pitch's speed. EV: exit velocity, the ball's speed off the bat. Both in ${unit}.`,
          ...(side === 'pitching' ? ['Spin: the pitch\'s spin rate, in rpm.', 'Other: a rarer pitch, or one with no type recorded.'] : []),
          ...(pitches?.some(p => p.estimated) ? ['*: no type recorded, estimated from the pitcher\'s other pitches.'] : []),
          'Only pitches the radar tracked.',
        ]} />
      </Box>
      {pitches && rows.length === 0 ? (
        <Typography sx={{ fontSize: TYPE_SCALE.caption, color: 'text.secondary' }}>No data</Typography>
      ) : (
        <Box ref={scrollerRef} sx={{
          ...bleedSx(0.85), overflowX: 'auto', overflowY: 'auto',
          maxHeight: { xs: expanded ? LOG_MAX_H_XS : 'none', md: chromePx(LOG_MAX_H) }, ...fade,
        }}>
          <Box component="table" sx={{ width: '100%', minWidth: 'max-content', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' }}>
            <Box component="thead">
              <Box component="tr">
                {cols.map(k => {
                  const { label, sort: key, right } = COLS[k]
                  const text = k === 'name' ? (side === 'batting' ? 'Pitcher' : 'Batter') : label
                  return key ? head(key, text, right ? undefined : left)
                    : <Box component="th" scope="col" key={k} sx={{ ...thSx, ...left }}>{text}</Box>
                })}
              </Box>
            </Box>
            <Box component="tbody" aria-hidden={!pitches || undefined}>
              {!pitches ? Array.from({ length: cut }, (_, i) => (
                <Box component="tr" key={i} sx={rowStripe(i)}>
                  {cols.map(k => (
                    <Box component="td" key={k} sx={{ ...tdSx, ...(COLS[k].right ? null : left) }}><TextGhost>{COLS[k].ghost}</TextGhost></Box>
                  ))}
                </Box>
              )) : <NameColumn names={shown.flatMap(p => byId.get(otherOf(p) ?? '')?.name ?? [])}>{shown.map((p, i) => (
                <Box component="tr" key={p.id} sx={rowStripe(i)}>
                  {cols.map(k => (
                    <Box component="td" key={k} sx={{
                      ...tdSx, ...(COLS[k].right ? null : left),
                      ...(k === 'date' ? { color: 'text.secondary' } : k === 'name' ? { fontWeight: 700 } : null),
                    }}>{cell(k, p)}</Box>
                  ))}
                </Box>
              ))}</NameColumn>}
            </Box>
          </Box>
        </Box>
      )}
      {pitches ? <ExpandToggle expanded={expanded} hidden={total - cut} noun={['pitch', 'pitches']} onToggle={toggle} accent={accent} />
        : <Box aria-hidden inert sx={{ visibility: 'hidden' }}><ExpandToggle expanded={false} hidden={total - cut} noun={['pitch', 'pitches']} onToggle={toggle} accent={accent} /></Box>}
    </Box>
  )
}
