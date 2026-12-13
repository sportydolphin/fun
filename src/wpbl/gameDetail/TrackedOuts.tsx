import { useMemo } from 'react'
import { Box, Typography } from '@mui/material'
import { InfoDot } from '../../ui/InfoDot'
import { NameText } from '../../ui/NameText'
import { rate3 } from '../../lib/format'
import { fmtSpeed, speedUnit } from '../../lib/units'
import { useUnits } from '../../UnitsContext'
import { linkColor, useWpblPlayerLink, type WpblPlayerLinkProps } from '../LinkContext'
import { TYPE_SCALE, hoverOnly } from '../ui'
import { recapOuts, type RecapBall, type RecapOut } from '../derive/recapOuts'
import type { WpblPlayer } from '../types'

// A game recap's two tracked outs: the one hit hardest and the one most likely to have been a hit.
// From the stored balls (wpbl_tracked_balls) through the recap engine's own pick (recapOuts), so the
// game sheet and anything else reading a recap name the same two plays.

/** One of the recap's two tracked outs: label, definition, batter, figure. A row of its own, so the
 *  labels line up down the left and the figures down the right. */
function TrackedOutRow({ label, info, out, figure, link }: {
  label: string; info: string; out: RecapOut; figure: React.ReactNode; link: WpblPlayerLinkProps
}) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, flexShrink: 0, width: '9.5rem' }}>
        <Typography component="span" sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary' }}>{label}</Typography>
        <InfoDot text={info} label={label} />
      </Box>
      <NameText name={out.name} component="span" linkProps={linkColor(link, 'inherit')}
        sx={{ flex: '0 1 auto', minWidth: 0, fontSize: TYPE_SCALE.body, fontWeight: 600, color: 'text.primary', ...hoverOnly({ textDecoration: 'underline' }) }} />
      <Typography component="span" sx={{ flexShrink: 0, fontSize: TYPE_SCALE.meta, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{figure}</Typography>
    </Box>
  )
}

// The units are read only here, where a speed is drawn: useUnits throws outside its provider, and a
// recap with no tracked out (every test of it) has no reason to need one.
function ExitFigure({ mph }: { mph: number }) {
  const { units } = useUnits()
  return <>{fmtSpeed(mph, units)} {speedUnit(units)}</>
}

const HARDEST_OUT_INFO = 'The out with the highest exit speed, as TrackMan read it. Errors and fielder\'s choices are not outs here.'
const UNLUCKIEST_OUT_INFO = 'The out with the highest expected batting average (xBA): the share of balls this league hit at '
  + 'that exit speed and launch angle that fell for hits, from every tracked ball, both kinds of game, this one left out.'

/** The two rows, or nothing for a game with no tracked out (or rows not yet current). */
export function TrackedOuts({ balls, names, onOpenPlayer }: {
  balls: readonly RecapBall[]
  names: Map<string, WpblPlayer>
  onOpenPlayer?: (p: WpblPlayer) => void
}) {
  const playerLink = useWpblPlayerLink()
  const outs = useMemo(() => recapOuts(balls, id => names.get(id)?.name ?? '—'), [balls, names])
  if (!outs) return null
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      {outs.hardest?.exit != null && (
        <TrackedOutRow label="Hardest-hit out" info={HARDEST_OUT_INFO} out={outs.hardest}
          figure={<ExitFigure mph={outs.hardest.exit} />}
          link={playerLink(names.get(outs.hardest.playerId), onOpenPlayer)} />
      )}
      {outs.unluckiest?.xba != null && (
        <TrackedOutRow label="Unluckiest out" info={UNLUCKIEST_OUT_INFO} out={outs.unluckiest}
          figure={`${rate3(outs.unluckiest.xba)} xBA`}
          link={playerLink(names.get(outs.unluckiest.playerId), onOpenPlayer)} />
      )}
    </Box>
  )
}
