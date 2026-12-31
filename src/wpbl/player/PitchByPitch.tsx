import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { Box, Typography } from '@mui/material'
import { useUnits } from '../../UnitsContext'
import { fmtSpeed, speedUnit } from '../../lib/units'
import { shortDate } from '../../lib/format'
import { linkTo } from '../../nav'
import { useDark } from '../../ui/useDark'
import { useEdgeFade } from '../../ui/edgeFade'
import { FilterSelect } from '../../ui/FilterChip'
import { InfoDot } from '../../ui/InfoDot'
import { NameColumn, NameText } from '../../ui/NameText'
import { PillGroup } from '../../ui/PillGroup'
import {
  BLOCK_GAP, ExpandToggle, LOG_MAX_H, LOG_MAX_H_XS, bleedSx, tdSx, thSx, useCollapsibleTable,
} from '../../ui/playerCard'
import { STRIPE_SX, rowStripe } from '../../ui/tableRows'
import { SectionHead } from '../cardParts'
import { PITCH_CALL_LABEL, atBatsOf, openingAtBats, pitchResult, pitchTableRows, pitchTypesOf, type PitchSort, type PitchSortKey, type PitchView } from '../derive/pitchTable'
import type { ExplorerPitch } from '../derive/pitchExplorer'
import { labelOf, pitchColor } from '../pitchPalette'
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
//
// EVERY PITCH BY DATE IS GROUPED BY AT-BAT, one heading each. A flat list printed the same date and
// name eight times running, newest pitch first, so every at-bat read backwards. Sorted on a
// speed or cut to one type the rows come from anywhere, so they go flat and carry date and name. Exit velocity is on
// In play alone: among all pitches it was a column of dashes.

export type PitchSide = 'batting' | 'pitching'
type ColKey = 'date' | 'name' | 'count' | 'type' | 'speed' | 'spin' | 'exit' | 'result'
/** `ghost` is the loading cell's text, about as wide as a real one. */
const COLS: Record<ColKey, { label: string; sort?: PitchSortKey; right?: boolean; ghost: string }> = {
  date: { label: 'Date', sort: 'date', ghost: 'Aug 00' },
  name: { label: '', ghost: 'K. Whitmore' },
  count: { label: 'Count', ghost: '0-0' },
  type: { label: 'Pitch', ghost: 'Fastball' },
  speed: { label: 'Velo', sort: 'speed', right: true, ghost: '00.0' },
  spin: { label: 'Spin', sort: 'spin', right: true, ghost: '0,000' },
  exit: { label: 'EV', sort: 'exit', right: true, ghost: '00.0' },
  result: { label: 'Result', ghost: 'Groundout' },
}
type Layout = PitchView | 'atbats'
// The speeds, and a batter's result, sit where a phone shows them unscrolled.
const ORDER: Record<PitchSide, Record<Layout, readonly ColKey[]>> = {
  batting: {
    inplay: ['date', 'name', 'speed', 'exit', 'result', 'type', 'count'],
    all: ['date', 'name', 'speed', 'result', 'type', 'count'],
    atbats: ['count', 'type', 'speed', 'result'],
  },
  pitching: {
    inplay: ['date', 'name', 'type', 'speed', 'spin', 'exit', 'result', 'count'],
    all: ['date', 'name', 'type', 'speed', 'spin', 'result', 'count'],
    atbats: ['count', 'type', 'speed', 'spin', 'result'],
  },
}
/** The loading table's at-bats, by pitches in each: PITCH_ROWS of them. */
const GHOST_AT_BATS = [4, 3, 3]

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
const groupNameSx = { ...linkSx, display: 'block', maxWidth: { xs: '10rem', sm: 'none' } } as const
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
  const mode = useDark() ? 'dark' : 'light'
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
  const grouped = view === 'all' && sort.key === 'date' && !type
  const atBats = useMemo(() => (grouped ? atBatsOf(pitches ?? [], sort.asc) : []), [grouped, pitches, sort.asc])
  if (pitches?.length === 0) return null

  const total = pitches ? rows.length : expected
  // Not for a row or two, as the game log has it: a button the height of the row it hides.
  const opening = total > PITCH_ROWS + 2 ? openingAtBats(atBats, PITCH_ROWS) : atBats
  const cut = total <= PITCH_ROWS + 2 ? total
    : grouped && pitches ? opening.reduce((n, a) => n + a.pitches.length, 0) : PITCH_ROWS
  const shown = expanded ? rows : rows.slice(0, cut)
  const shownAtBats = expanded ? atBats : opening
  const unit = speedUnit(units)
  const cols = ORDER[side][grouped ? 'atbats' : view]
  const otherOf = (p: ExplorerPitch) => (side === 'batting' ? p.pitcherId : p.batterId)

  // A new view opens on its newest pitches, unless it was sorted on a figure the view still has.
  const pickView = (v: PitchView) => {
    setView(v)
    setSort(s => (s.key === 'date' || (s.key === 'exit' && v === 'all') ? { key: 'date', asc: false } : s))
  }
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
  const dateOf = (p: ExplorerPitch) => {
    const game = games.get(p.game_id)
    const date = game?.game_date ? shortDate(game.game_date) : '—'
    return game && onOpenGame
      ? <Box component="button" type="button" onClick={() => onOpenGame(game)} sx={buttonSx}>{date}</Box>
      : date
  }
  const nameOf = (p: ExplorerPitch, sx: object) => {
    const other = byId.get(otherOf(p) ?? '')
    return other ? <NameText name={other.name} linkProps={linkTo(wpblPlayerPath(other, players))} sx={sx} /> : '—'
  }
  const cell = (k: ColKey, p: ExplorerPitch) => {
    if (k === 'date') return dateOf(p)
    if (k === 'name') return nameOf(p, nameSx)
    if (k === 'count') return p.balls == null ? '—' : `${p.balls}-${p.strikes}`
    if (k === 'type') {
      return (
        <>
          {/* The pitch charts' color for the type, hollow where they draw an estimate hollow. */}
          <Box component="span" aria-hidden sx={{
            display: 'inline-block', width: 8, height: 8, borderRadius: '50%', mr: 0.75, boxSizing: 'border-box',
            border: '1.5px solid', borderColor: pitchColor(p.type, mode), bgcolor: p.estimated ? 'transparent' : pitchColor(p.type, mode),
          }} />
          {`${labelOf(p.type)}${p.estimated ? '*' : ''}`}
        </>
      )
    }
    // Under an at-bat's heading, which has said how it ended, the last pitch keeps its own call.
    if (k === 'result') return (grouped ? p.call && PITCH_CALL_LABEL[p.call] : pitchResult(p)) ?? '—'
    if (k === 'spin') return p.spin == null ? '—' : Math.round(p.spin).toLocaleString('en-US')
    const mph = k === 'speed' ? p.speed : p.exitSpeed
    return mph == null ? '—' : fmtSpeed(mph, units)
  }

  // Only a flat list is striped: under headings the tint is the heading's, one to an at-bat.
  const row = (p: ExplorerPitch, i: number, striped: boolean) => (
    <Box component="tr" key={p.id} sx={striped ? rowStripe(i) : undefined}>
      {cols.map(k => (
        <Box component="td" key={k} sx={{
          ...tdSx, ...(COLS[k].right ? null : left),
          ...(k === 'date' || k === 'count' ? { color: 'text.secondary' } : k === 'name' ? { fontWeight: 700 } : null),
        }}>{cell(k, p)}</Box>
      ))}
    </Box>
  )
  const ghostRow = (i: number, striped: boolean) => (
    <Box component="tr" key={i} sx={striped ? rowStripe(i) : undefined}>
      {cols.map(k => (
        <Box component="td" key={k} sx={{ ...tdSx, ...(COLS[k].right ? null : left) }}><TextGhost>{COLS[k].ghost}</TextGhost></Box>
      ))}
    </Box>
  )
  const heading = (date: ReactNode, name: ReactNode, result: ReactNode) => (
    <Box component="tr" sx={STRIPE_SX}>
      <Box component="th" scope="rowgroup" colSpan={cols.length} sx={{ ...tdSx, ...left }}>
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
          <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400, flexShrink: 0 }}>{date}</Box>
          <Box sx={{ minWidth: 0, flex: 1, fontWeight: 700 }}>{name}</Box>
          <Box component="span" sx={{ flexShrink: 0, fontWeight: 700 }}>{result}</Box>
        </Box>
      </Box>
    </Box>
  )

  return (
    <Box ref={sectionRef} sx={{ mt: BLOCK_GAP }}>
      <SectionHead title="Pitch by pitch" caption={pitches ? `${total} tracked` : <TextGhost>00 tracked</TextGhost>} />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
        <PillGroup dense options={VIEWS[side]} value={view} onChange={v => pickView(v as PitchView)} />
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
          // Collapsed at-bats run past the cap with their headings, and ten rows should not scroll.
          maxHeight: { xs: expanded ? LOG_MAX_H_XS : 'none', md: expanded || !grouped ? chromePx(LOG_MAX_H) : 'none' }, ...fade,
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
            {!pitches ? (
              <Box component="tbody" aria-hidden>
                {grouped ? GHOST_AT_BATS.map((n, g) => (
                  <Fragment key={g}>
                    {heading(<TextGhost>Aug 00</TextGhost>, <TextGhost>K. Whitmore</TextGhost>, <TextGhost>Groundout</TextGhost>)}
                    {Array.from({ length: n }, (_, i) => ghostRow(i, false))}
                  </Fragment>
                )) : Array.from({ length: cut }, (_, i) => ghostRow(i, true))}
              </Box>
            ) : (
              <NameColumn names={(grouped ? shownAtBats.map(a => a.pitches[0]) : shown).flatMap(p => byId.get(otherOf(p) ?? '')?.name ?? [])}>
                {grouped ? shownAtBats.map(a => (
                  <Box component="tbody" key={a.key}>
                    {heading(dateOf(a.pitches[0]), nameOf(a.pitches[0], groupNameSx), a.result)}
                    {a.pitches.map((p, i) => row(p, i, false))}
                  </Box>
                )) : <Box component="tbody">{shown.map((p, i) => row(p, i, true))}</Box>}
              </NameColumn>
            )}
          </Box>
        </Box>
      )}
      {pitches ? <ExpandToggle expanded={expanded} hidden={total - cut} noun={['pitch', 'pitches']} onToggle={toggle} accent={accent} />
        : <Box aria-hidden inert sx={{ visibility: 'hidden' }}><ExpandToggle expanded={false} hidden={total - cut} noun={['pitch', 'pitches']} onToggle={toggle} accent={accent} /></Box>}
    </Box>
  )
}
