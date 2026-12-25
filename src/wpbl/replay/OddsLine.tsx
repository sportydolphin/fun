import { useId, useMemo } from 'react'
import { Box } from '@mui/material'
import { TYPE_SCALE } from '../../ui/card'
import { useDark } from '../../ui/useDark'
import { WPBL_TEAMS, wpblAccent } from '../constants'
import type { ReplayFrame } from '../derive/gameReplay'
import { fmtWinPct } from '../derive/winProbability'
import type { WpblTeam } from '../types'
import { INNING_ROW } from './ReplayControls'

// The win probability on the player's bar: who is ahead beside it, and the line that got there behind it.

/** Who is likelier to win, beside the line that says how it got there. */
export function Lead({ frame, away, home }: { frame: ReplayFrame | null; away: WpblTeam; home: WpblTeam }) {
  const p = frame?.homeWin ?? null
  const dark = useDark()
  const team = p == null ? null : p >= 0.5 ? home : away
  return (
    <Box role="group" aria-label="Win probability" sx={{ width: '2.6rem', flexShrink: 0, fontSize: TYPE_SCALE.meta, fontWeight: 800, lineHeight: 1.25, fontVariantNumeric: 'tabular-nums', color: team ? wpblAccent(team.id, dark) : undefined }}>
      {team && <><Box>{WPBL_TEAMS[team.id]?.abbr ?? team.abbr}</Box><Box>{fmtWinPct(Math.max(p!, 1 - p!))}</Box></>}
    </Box>
  )
}

/** The home team's chance, up to the moment on screen and never past it: the slider's own line is 50%. */
export function OddsLine({ away, home, frames, upTo }: { away: string; home: string; frames: readonly ReplayFrame[]; upTo: number }) {
  const dark = useDark()
  const id = useId()
  const points = useMemo(() => {
    const last = Math.max(1, frames.length - 1)
    return frames.slice(0, upTo + 1).flatMap((f, i) => (f.homeWin == null ? [] : [`${(i / last * 100).toFixed(2)} ${((1 - f.homeWin) * 100).toFixed(1)}`]))
  }, [frames, upTo])
  return (
    <Box component="svg" aria-hidden data-odds viewBox="0 0 100 100" preserveAspectRatio="none" sx={{ position: 'absolute', top: '4px', left: '6px', width: 'calc(100% - 12px)', height: `calc(100% - 8px - ${INNING_ROW})`, overflow: 'visible', pointerEvents: 'none' }}>
      {/* Each side of 50% in the color of the team ahead there. */}
      {points.length > 0 && ([[home, 0], [away, 50]] as const).map(([team, y]) => (
        <g key={y} clipPath={`url(#${id}${y})`}>
          <clipPath id={`${id}${y}`}><rect x={-1} y={y} width={102} height={50} /></clipPath>
          <path d={`M${points[0].split(' ')[0]} 50 L${points.join(' L')} L${points[points.length - 1].split(' ')[0]} 50 Z`} fill={wpblAccent(team, dark)} fillOpacity={0.35} />
          <path data-line d={`M${points.join(' L')}`} fill="none" stroke={wpblAccent(team, dark)} strokeWidth={1.75} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </g>
      ))}
    </Box>
  )
}
