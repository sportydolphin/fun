import { useMemo, useState } from 'react'
import { Box, Typography } from '@mui/material'
import { useUnits } from '../../UnitsContext'
import { fmtSpeed, speedUnit } from '../../lib/units'
import { shortDate } from '../../lib/format'
import { linkTo } from '../../nav'
import { useEdgeFade } from '../../ui/edgeFade'
import { InfoDot } from '../../ui/InfoDot'
import { NameColumn, NameText } from '../../ui/NameText'
import { PillGroup } from '../../ui/PillGroup'
import {
  BLOCK_GAP, ExpandToggle, LOG_MAX_H, LOG_MAX_H_XS, bleedSx, tdSx, thSx, useCollapsibleTable,
} from '../../ui/playerCard'
import { rowStripe } from '../../ui/tableRows'
import { SectionHead } from '../cardParts'
import { batterPitchRows, pitchResult, type PitchSort, type PitchSortKey, type PitchView } from '../derive/batterPitches'
import type { ExplorerPitch } from '../derive/pitchExplorer'
import { labelOf } from '../pitchPalette'
import { wpblPlayerPath } from '../routes'
import type { WpblGame, WpblPlayer } from '../types'
import { FOCUS_RING, TYPE_SCALE, TextGhost, chromePx, hoverOnly } from '../ui'

// A batter's tracked pitches, a row each. The card had the averages (Quality of contact) and the
// places (Hit locations) and nowhere to read the speed of one pitch or one ball hit, which is what a
// player asked for (Dec 2026).

const VIEWS: { value: PitchView; label: string }[] = [{ value: 'inplay', label: 'In play' }, { value: 'all', label: 'All pitches' }]
/** Rows before "Show more". */
export const PITCH_ROWS = 10

const linkSx = {
  font: 'inherit', color: 'inherit', textDecoration: 'none', cursor: 'pointer', borderRadius: 0.5,
  ...FOCUS_RING, ...hoverOnly({ textDecoration: 'underline' }),
} as const
// Capped on a phone, so the name steps down to "K. Whitmore" and both speeds stay on screen.
const nameSx = { ...linkSx, display: 'block', maxWidth: { xs: '7rem', sm: 'none' } } as const
const buttonSx = { ...linkSx, bgcolor: 'transparent', border: 'none', p: 0, m: 0 } as const

export function PitchByPitch({ pitches, expected = PITCH_ROWS, games, players, accent, onOpenGame }: {
  /** The batter's pitches for the season and scope on the card; null while they are read. */
  pitches: readonly ExplorerPitch[] | null
  /** While loading, the balls in play the box score says to expect, so the table holds its height. */
  expected?: number
  games: ReadonlyMap<string, WpblGame>
  players: readonly WpblPlayer[]
  accent: string
  onOpenGame?: (game: WpblGame) => void
}) {
  const { units } = useUnits()
  const [view, setView] = useState<PitchView>('inplay')
  const [sort, setSort] = useState<PitchSort>({ key: 'date', asc: false })
  const { expanded, toggle, sectionRef, scrollerRef } = useCollapsibleTable()
  const fade = useEdgeFade(scrollerRef)
  const byId = useMemo(() => new Map(players.map(p => [p.id, p])), [players])
  const rows = useMemo(() => batterPitchRows(pitches ?? [], view, sort), [pitches, view, sort])
  if (pitches?.length === 0) return null

  const total = pitches ? rows.length : expected
  // Not for a row or two, as the game log has it: a button the height of the row it hides.
  const cut = total > PITCH_ROWS + 2 ? PITCH_ROWS : total
  const shown = expanded ? rows : rows.slice(0, cut)
  const unit = speedUnit(units)

  const pick = (key: PitchSortKey) => setSort(s => ({ key, asc: s.key === key ? !s.asc : false }))
  const head = (key: PitchSortKey, label: string, sx?: object) => (
    <Box component="th" scope="col" aria-sort={sort.key === key ? (sort.asc ? 'ascending' : 'descending') : undefined} sx={{ ...thSx, ...sx }}>
      <Box component="button" type="button" onClick={() => pick(key)}
        sx={{ ...buttonSx, letterSpacing: 'inherit', textTransform: 'inherit', color: sort.key === key ? accent : 'inherit' }}>
        {label}{sort.key === key ? (sort.asc ? ' ↑' : ' ↓') : ''}
      </Box>
    </Box>
  )
  const left = { textAlign: 'left' } as const

  return (
    <Box ref={sectionRef} sx={{ mt: BLOCK_GAP }}>
      <SectionHead title="Pitch by pitch" caption={pitches ? `${total} tracked` : <TextGhost>00 tracked</TextGhost>} />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
        <PillGroup dense options={VIEWS} value={view} onChange={v => setView(v as PitchView)} />
        <InfoDot label="About these pitches" text={[
          `Velo: the pitch's speed. EV: exit velocity, the ball's speed off the bat. Both in ${unit}.`,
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
                {head('date', 'Date', left)}
                <Box component="th" scope="col" sx={{ ...thSx, ...left }}>Pitcher</Box>
                {/* Both speeds before the type and the result, so a phone shows them unscrolled. */}
                {head('speed', 'Velo')}
                {head('exit', 'EV')}
                <Box component="th" scope="col" sx={{ ...thSx, ...left }}>Pitch</Box>
                <Box component="th" scope="col" sx={{ ...thSx, ...left }}>Result</Box>
              </Box>
            </Box>
            <Box component="tbody" aria-hidden={!pitches || undefined}>
              {!pitches ? Array.from({ length: cut }, (_, i) => (
                <Box component="tr" key={i} sx={rowStripe(i)}>
                  {['Aug 00', 'K. Whitmore', '00.0', '00.0', 'Fastball', 'Groundout'].map((t, j) => (
                    <Box component="td" key={j} sx={{ ...tdSx, ...(j === 2 || j === 3 ? null : left) }}><TextGhost>{t}</TextGhost></Box>
                  ))}
                </Box>
              )) : <NameColumn names={shown.flatMap(p => byId.get(p.pitcherId ?? '')?.name ?? [])}>{shown.map((p, i) => {
                const game = games.get(p.game_id)
                const date = game?.game_date ? shortDate(game.game_date) : '—'
                const pitcher = p.pitcherId ? byId.get(p.pitcherId) : undefined
                return (
                  <Box component="tr" key={p.id} sx={rowStripe(i)}>
                    <Box component="td" sx={{ ...tdSx, ...left, color: 'text.secondary' }}>
                      {game && onOpenGame
                        ? <Box component="button" type="button" onClick={() => onOpenGame(game)} sx={buttonSx}>{date}</Box>
                        : date}
                    </Box>
                    <Box component="td" sx={{ ...tdSx, ...left, fontWeight: 700 }}>
                      {pitcher
                        ? <NameText name={pitcher.name} linkProps={linkTo(wpblPlayerPath(pitcher, players))} sx={nameSx} />
                        : '—'}
                    </Box>
                    <Box component="td" sx={tdSx}>{p.speed == null ? '—' : fmtSpeed(p.speed, units)}</Box>
                    <Box component="td" sx={tdSx}>{p.exitSpeed == null ? '—' : fmtSpeed(p.exitSpeed, units)}</Box>
                    <Box component="td" sx={{ ...tdSx, ...left }}>{labelOf(p.type)}</Box>
                    <Box component="td" sx={{ ...tdSx, ...left }}>{pitchResult(p) ?? '—'}</Box>
                  </Box>
                )
              })}</NameColumn>}
            </Box>
          </Box>
        </Box>
      )}
      {pitches ? <ExpandToggle expanded={expanded} hidden={total - cut} noun={['pitch', 'pitches']} onToggle={toggle} accent={accent} />
        : <Box aria-hidden inert sx={{ visibility: 'hidden' }}><ExpandToggle expanded={false} hidden={total - cut} noun={['pitch', 'pitches']} onToggle={toggle} accent={accent} /></Box>}
    </Box>
  )
}
