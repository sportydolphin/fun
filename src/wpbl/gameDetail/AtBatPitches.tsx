import { useMemo, useState, type ReactNode } from 'react'
import { Box, Typography, useTheme } from '@mui/material'
import { FilterSelect } from '../../ui/FilterChip'
import { TYPE_SCALE } from '../../ui/card'
import { ordinal } from '../../lib/format'
import { fmtSpeed, speedUnit } from '../../lib/units'
import { useUnits } from '../../UnitsContext'
import { track, EVENTS } from '../../lib/analytics'
import { atBatPitchers, callCounts, gameAtBats, isLocated, type AtBat } from '../derive/gameAtBats'
import type { LinkedPitch } from '../derive/pitchLinks'
import { PITCH_CALLS } from '../pitchCalls'
import type { WpblGamePlay, WpblPlayer } from '../types'
import { PitchZone } from './PitchZone'

/** Swings and misses, drawn as rings: a called strike is the same red. */
const MISSED = new Set(['S', 'T'])

/**
 * A finished game's pitch locations: one pitcher's whole game colored by call, or one at-bat with its
 * pitches numbered beside the list of them. It took the place of the last 24 pitches thrown, which on
 * a live game is the news and on a finished one is only the end of it.
 *
 * ONE PITCHER AT A TIME, opening on the first: both teams' 250 pitches over one zone is a cloud.
 */
export function AtBatPitches({ heading, plays, tracked, names }: {
  /** The section's label, drawn only when there is a chart under it. */
  heading: ReactNode
  plays: readonly WpblGamePlay[]
  tracked: ReadonlyMap<number, LinkedPitch[]>
  names: ReadonlyMap<string, WpblPlayer>
}) {
  const { palette } = useTheme()
  const dark = palette.mode === 'dark'
  const { units } = useUnits()
  const all = useMemo(() => gameAtBats(plays, tracked), [plays, tracked])
  const pitchers = useMemo(() => atBatPitchers(all), [all])
  const [picked, setPicked] = useState<string | null>(null)
  const [atBat, setAtBat] = useState<number | null>(null)
  const pitcher = picked && pitchers.includes(picked) ? picked : pitchers[0]
  if (!pitcher) return null

  const faced = all.filter(a => a.pitcher === pitcher)
  const one = faced.find(a => a.sequence === atBat) ?? null
  const shown = one ? [one] : faced
  const pitches = shown.flatMap(a => a.pitches)
  const located = pitches.filter(p => isLocated(p.tracked))
  const ink = (code: string) => PITCH_CALLS[code]?.[dark ? 'dark' : 'light'] ?? (dark ? '#e5e7eb' : '#374151')
  const call = (code: string) => PITCH_CALLS[code]?.label ?? code
  const batterOf = (a: AtBat) => (a.batterId && names.get(a.batterId)?.name) || a.batter
  const note = (control: string) => track(EVENTS.WPBL_PAGE_CONTROL, { page: 'game', control })
  const rowSx = { display: 'flex', alignItems: 'baseline', gap: 1, py: 0.4, fontSize: TYPE_SCALE.body } as const

  return (
    <Box sx={{ mb: 2.5 }}>
      {heading}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mb: 1.25 }}>
        <FilterSelect ariaLabel="Pitcher" value={pitcher} active={pitcher !== pitchers[0]} fitChoice
          options={pitchers.map(p => ({ value: p, label: p }))}
          onChange={v => { setPicked(v); setAtBat(null); note('pitcher') }} />
        <FilterSelect ariaLabel="At-bat" value={one ? String(one.sequence) : 'all'} active={!!one} fitChoice
          options={[{ value: 'all', label: 'All at-bats' }, ...faced.map(a => ({
            value: String(a.sequence), label: `${batterOf(a)} ${a.result}`, shown: batterOf(a),
            group: `${a.half === 'top' ? 'Top' : 'Bottom'} ${ordinal(a.inning)}`,
          }))]}
          onChange={v => { setAtBat(v === 'all' ? null : Number(v)); note('at_bat') }} />
      </Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: 2.5, rowGap: 1.5 }}>
        <PitchZone surface={palette.background.paper} numeral={dark ? '#111317' : '#ffffff'}
          numbered={!!one} width={200} maxHeight={260}
          label={`Pitch locations, catcher's view: ${located.length} of ${pitches.length}`}
          heightIn={one?.batterId ? names.get(one.batterId)?.height_in : null}
          pitches={shown.flatMap(a => a.pitches.flatMap(p => isLocated(p.tracked)
            ? [{ n: p.n, side: p.tracked.side, height: p.tracked.height, color: ink(p.code), ring: !one && MISSED.has(p.code) }] : []))} />
        <Box sx={{ flex: '1 1 10rem', minWidth: 0 }}>
          {one ? (<>
            <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, mb: 0.5 }}>
              {batterOf(one)} <Box component="span" sx={{ fontWeight: 400 }}>{one.result}</Box>
            </Typography>
            {one.pitches.map(p => (
              <Box key={p.n} sx={{ ...rowSx, flexWrap: 'wrap' }}>
                <Box component="span" sx={{ color: 'text.secondary', minWidth: '1rem', fontVariantNumeric: 'tabular-nums' }}>{p.n}</Box>
                <Box component="span" sx={{ color: ink(p.code), fontWeight: 700 }}>{p.calledThird ? 'Called third strike' : call(p.code)}</Box>
                <Box component="span" sx={{ ml: 'auto', color: 'text.secondary', fontSize: TYPE_SCALE.meta, fontVariantNumeric: 'tabular-nums' }}>
                  {[p.tracked?.type, p.tracked?.speed != null ? `${fmtSpeed(p.tracked.speed, units, 0)} ${speedUnit(units)}` : null]
                    .filter(Boolean).join(' ') || '—'}
                </Box>
              </Box>
            ))}
          </>) : callCounts(shown).map(c => (
            <Box key={c.code} sx={rowSx}>
              <Box component="span" aria-hidden sx={{ width: '0.625rem', height: '0.625rem', borderRadius: '50%', flexShrink: 0, border: '2px solid', borderColor: ink(c.code), bgcolor: MISSED.has(c.code) ? 'transparent' : ink(c.code) }} />
              <Box component="span">{call(c.code)}</Box>
              <Box component="span" sx={{ ml: 'auto', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{c.n}</Box>
              <Box component="span" sx={{ width: '2.75rem', textAlign: 'right', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                {Math.round(100 * c.n / pitches.length)}%
              </Box>
            </Box>
          ))}
          <Typography sx={{ mt: 0.75, fontSize: TYPE_SCALE.micro, color: 'text.secondary' }}>
            {located.length === pitches.length ? `${pitches.length} pitches` : `${located.length} of ${pitches.length} pitches located`}
          </Typography>
        </Box>
      </Box>
    </Box>
  )
}
