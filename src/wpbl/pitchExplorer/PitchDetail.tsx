import { useEffect, useRef } from 'react'
import { Box, Typography } from '@mui/material'
import { useUnits } from '../../UnitsContext'
import { fmtSpeed, speedUnit } from '../../lib/units'
import { shortDate } from '../../lib/format'
import { isModified } from '../../nav'
import { TYPE_SCALE, FOCUS_RING, hoverOnly, chromePx } from '../ui'
import { CARD_BORDER } from '../../ui/card'
import { wpblGamePath, wpblPlayerPath } from '../routes'
import { breakText } from '../trackingReadings'
import { inducedBreak } from '../pitchEstimate'
import { ballOutcome } from '../ballOutcome'
import { labelOf } from '../pitchPalette'
import type { ExplorerPitch } from '../derive/pitchExplorer'
import type { WpblGame, WpblPlayer, WpblTeam } from '../types'

// One pitch, picked on the chart: who, when, the count and the call, what the radar read, and what
// the plate appearance came to if it ended there. A link to the game, which holds the at-bat.

const CALL: Record<string, string> = {
  ball: 'Ball', called: 'Called strike', swinging: 'Swinging strike', foul: 'Foul', inplay: 'In play', hbp: 'Hit by pitch',
}
/** The events ballOutcome leaves alone, since a batted ball is all it names. */
const NOT_BATTED: Record<string, string> = {
  strikeout: 'Strikeout', walk: 'Walk', intentional_walk: 'Intentional walk', hit_by_pitch: 'Hit by pitch',
}

/** "18 glove" as a reader says it: "18 in glove side" (TrackingView's phrasing). */
const breakPhrase = (t: string) => {
  const [n, side] = t.split(' ')
  return side ? `${n} in ${side} side` : `${n} in`
}

export function PitchDetail({ pitch: p, games, teams, players, role, onClose, onNavigate, step, scrollIntoView }: {
  pitch: ExplorerPitch
  /** Its place among the view's pitches in the order thrown, and the way to the one before or after:
   *  the keyboard's way through the chart, whose dots are not tab stops. */
  step?: { at: number; of: number; onStep: (d: -1 | 1) => void }
  /** Bring the panel into view when the pitch changes: on a phone it sits under the chart. */
  scrollIntoView?: boolean
  games: WpblGame[]
  teams: WpblTeam[]
  players: WpblPlayer[]
  role: 'pitcher' | 'batter'
  onClose: () => void
  onNavigate: (to: string) => void
}) {
  const { units } = useUnits()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (scrollIntoView) box.current?.scrollIntoView({ block: 'nearest' })
  }, [p.id, scrollIntoView])
  const game = games.find(g => g.id === p.game_id)
  const abbr = (id: string | null | undefined) => teams.find(t => t.id === id)?.abbr ?? ''
  const pitcher = players.find(x => x.id === p.pitcherId)
  const batter = players.find(x => x.id === p.batterId)
  const gameHref = game && teams.length > 0 ? wpblGamePath(game, teams, games) : null
  const result = p.final && p.event
    ? ballOutcome({ event_type: p.event, narrative: p.narrative }) ?? NOT_BATTED[p.event] ?? null
    : null
  const ivb = inducedBreak(p.vbreak, p.speed, p.extension)

  const link = (href: string, text: string) => (
    <Box component="a" href={href} onClick={(e: React.MouseEvent) => { if (!isModified(e)) { e.preventDefault(); onNavigate(href) } }}
      sx={{ color: 'inherit', fontWeight: 700, textDecoration: 'none', borderRadius: 0.5, ...FOCUS_RING, ...hoverOnly({ textDecoration: 'underline' }) }}>
      {text}
    </Box>
  )
  const person = (pl: WpblPlayer | undefined) => (pl ? link(wpblPlayerPath(pl, players), pl.name) : <span>—</span>)

  // Figures in a two-column list: a name, then its value. Only what the radar read is listed.
  const facts: [string, string][] = [
    ['Pitch', `${labelOf(p.type)}${p.estimated ? ' (estimated)' : ''}`],
    ['Speed', p.speed != null ? `${fmtSpeed(p.speed, units)} ${speedUnit(units)}` : '—'],
    ...(p.spin != null ? [['Spin', `${Math.round(p.spin).toLocaleString('en-US')} rpm`] as [string, string]] : []),
    ...(p.hbreak != null ? [['Horizontal break', breakPhrase(breakText(p.hbreak, pitcher?.throws))] as [string, string]] : []),
    ...(ivb != null ? [['Induced vertical break', `${Math.round(ivb)} in`] as [string, string]] : []),
    ...(p.exitSpeed != null ? [['Exit speed', `${fmtSpeed(p.exitSpeed, units)} ${speedUnit(units)}${p.launchAngle != null ? ` · ${Math.round(p.launchAngle)}°` : ''}`] as [string, string]] : []),
  ]

  return (
    <Box ref={box} sx={{ border: '1px solid', borderColor: CARD_BORDER, borderRadius: 2, p: 1.5, mb: 2, position: 'relative', scrollMarginBottom: chromePx(80) }}>
      <Box component="button" type="button" aria-label="Close pitch" onClick={onClose} sx={{
        position: 'absolute', top: chromePx(6), right: chromePx(6), border: 'none', bgcolor: 'transparent', color: 'text.secondary',
        cursor: 'pointer', font: 'inherit', fontSize: TYPE_SCALE.body, lineHeight: 1, p: 0.75, borderRadius: 999, ...FOCUS_RING,
        ...hoverOnly({ color: 'text.primary' }),
      }}>✕</Box>
      <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', pr: 4 }}>
        {game ? <>{gameHref ? link(gameHref, `${shortDate(game.game_date)} · ${abbr(game.away_team_id)} at ${abbr(game.home_team_id)}`) : shortDate(game.game_date)}</> : '—'}
        {p.inning != null && <> · {p.half === 'bottom' ? 'Bottom' : 'Top'} {p.inning}</>}
      </Typography>
      <Typography sx={{ fontSize: TYPE_SCALE.body, mt: 0.25 }}>
        {role === 'pitcher' ? <>{person(pitcher)} to {person(batter)}</> : <>{person(batter)} vs {person(pitcher)}</>}
      </Typography>
      <Typography sx={{ fontSize: TYPE_SCALE.title, fontWeight: 800, mt: 0.75 }}>
        {p.call ? CALL[p.call] : 'No call'}
        {p.balls != null && <Box component="span" sx={{ fontWeight: 600, color: 'text.secondary', ml: 1, fontVariantNumeric: 'tabular-nums' }}>{p.balls}-{p.strikes}</Box>}
        {result && <Box component="span" sx={{ fontWeight: 700, ml: 1 }}>· {result}</Box>}
      </Typography>
      <Box component="dl" sx={{
        display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 1.5, rowGap: 0.25, m: 0, mt: 1,
        fontSize: TYPE_SCALE.meta, '& dt': { color: 'text.secondary', fontWeight: 600 }, '& dd': { m: 0, fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
      }}>
        {facts.map(([k, v]) => [<dt key={`k${k}`}>{k}</dt>, <dd key={`v${k}`}>{v}</dd>])}
      </Box>
      {step && (
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mt: 1.25 }}>
          <StepButton label="Previous pitch" disabled={step.at <= 1} onClick={() => step.onStep(-1)}>‹ Previous</StepButton>
          <Typography aria-live="polite" sx={{ fontSize: TYPE_SCALE.caption, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
            {step.at} of {step.of}
          </Typography>
          <StepButton label="Next pitch" disabled={step.at >= step.of} onClick={() => step.onStep(1)}>Next ›</StepButton>
        </Box>
      )}
    </Box>
  )
}

function StepButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Box component="button" type="button" aria-label={label} disabled={disabled} onClick={onClick} sx={{
      border: '1px solid', borderColor: 'outline', bgcolor: 'transparent', color: 'text.primary', cursor: 'pointer',
      font: 'inherit', fontSize: TYPE_SCALE.meta, fontWeight: 700, px: 1.25, py: 0.5, borderRadius: 999, ...FOCUS_RING,
      ...hoverOnly({ bgcolor: 'action.hover' }),
      '&:disabled': { cursor: 'default', color: 'text.disabled', borderColor: 'divider' },
    }}>{children}</Box>
  )
}
