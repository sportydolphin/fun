import { Box, Typography } from '@mui/material'
import { TYPE_SCALE } from '../../ui/card'
import { TeamBadge } from '../ui'
import { wpblFullName } from '../constants'
import { lineScoreAt, type ReplayFrame } from '../derive/gameReplay'
import { inningsOffered } from '../derive/replayPlayer'
import type { WpblTeam } from '../types'

/** The line score at a moment. An inning not reached is blank, and an eighth is not a column until the
 *  replay is in it. */
export function ReplayScore({ frames, at, away, home, over, short }: {
  frames: readonly ReplayFrame[]
  at: number
  away: WpblTeam
  home: WpblTeam
  /** The last play is on screen, so the game may be called final. */
  over: boolean
  /** The teams' abbreviations at any width, as on a phone. */
  short?: boolean
}) {
  const f: ReplayFrame | undefined = frames[at]
  const line = lineScoreAt(frames, at)
  const innings = inningsOffered(f?.inning ?? 1)
  const cell = { p: 0, textAlign: 'center', fontVariantNumeric: 'tabular-nums' } as const
  const head = { ...cell, fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary' } as const
  const row = (team: WpblTeam, side: 'away' | 'home') => {
    const leads = f != null && f[side] > f[side === 'away' ? 'home' : 'away']
    return (
      <Box component="tr">
        <Box component="th" scope="row" sx={{ p: 0, py: 0.4, textAlign: 'left' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <TeamBadge team={team} size={26} />
            <Typography component="span" sx={{ fontSize: TYPE_SCALE.title, fontWeight: 800, whiteSpace: 'nowrap' }}>
              <Box component="span" sx={{ display: { xs: 'none', md: short ? 'none' : 'inline' } }}>{wpblFullName(team)}</Box>
              <Box component="span" sx={{ display: { md: short ? 'inline' : 'none' } }}>{team.abbr}</Box>
            </Typography>
          </Box>
        </Box>
        {innings.map(n => (
          <Box component="td" key={n} sx={{ ...cell, fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>{line.find(i => i.inning === n)?.[side] ?? ''}</Box>
        ))}
        <Box component="td" sx={{ ...cell, fontSize: TYPE_SCALE.page, lineHeight: 1.1, fontWeight: 800, color: leads ? 'text.primary' : 'text.secondary' }}>{f?.[side] ?? ''}</Box>
        <Box component="td" sx={{ ...cell, fontSize: TYPE_SCALE.body }}>{f?.hits[side] ?? ''}</Box>
        <Box component="td" sx={{ ...cell, fontSize: TYPE_SCALE.body }}>{f?.errors[side] ?? ''}</Box>
      </Box>
    )
  }
  return (
    <Box component="table" aria-label="Line score" sx={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
      <thead>
        <tr>
          <Box component="td" sx={{ ...head, textAlign: 'left', width: { xs: '5rem', md: short ? '5rem' : '13.5rem' } }}>{over && 'Final'}</Box>
          {innings.map(n => (
            <Box component="th" scope="col" key={n} sx={{ ...head, ...(f?.inning === n && !over ? { color: 'text.primary', fontWeight: 800 } : {}) }}>{n}</Box>
          ))}
          {(['R', 'H', 'E'] as const).map(c => (
            <Box component="th" scope="col" key={c} sx={{ ...head, ...(c === 'R' ? { width: '2.6rem' } : {}) }}>{c}</Box>
          ))}
        </tr>
      </thead>
      <tbody>
        {row(away, 'away')}
        {row(home, 'home')}
      </tbody>
    </Box>
  )
}
