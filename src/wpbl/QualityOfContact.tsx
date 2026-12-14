import { Fragment, useMemo } from 'react'
import { Box, Typography } from '@mui/material'
import { useUnits } from '../UnitsContext'
import { fmtSpeed, speedUnit } from '../lib/units'
import { TYPE_SCALE } from '../ui/card'
import { InfoDot } from '../ui/InfoDot'
import { SectionHead } from './cardParts'
import { CARD_TYPE } from '../ui/playerCard'
import { contactFromBalls, hardHitText, type ContactLine } from './tracking'
import type { WpblContactBall } from './api'

// QUALITY OF CONTACT, from the league's radar: how hard a batter hits the ball, at what angle,
// and where it landed. Fair balls only. The radar reads an exit speed off fouls too, and they
// were a third of 2026's readings until migration 20261211044659 took them out.
//
// AGAINST THE LEAGUE, NOT RANKED: the Tracking board is where the order is, and this sits on a card
// that already ranks the season line. The league column is every fair ball of the season's
// regular-season games.
//
// WHERE THE BALLS LANDED is the Radar view of the spray chart under "Hit locations", not here.

/** Fewer fair balls than this and the averages say little; the section is not drawn. */
export const CONTACT_MIN_BALLS = 10

/** One row's type: a meta-size line, roomy enough to scan. */
const ROW_SX = { fontSize: TYPE_SCALE.meta, lineHeight: '1.6rem' } as const

const pct = (n: number, d: number) => (d > 0 ? `${Math.round(100 * n / d)}%` : '—')

export function QualityOfContact({ balls, league, ranked = false }: {
  balls: WpblContactBall[]
  league: ContactLine | null
  /** The percentile panel above already prints exit velocity and hard-hit, so leave them out here. */
  ranked?: boolean
}) {
  const me = useMemo(() => contactFromBalls(balls), [balls])
  // Nothing past this line runs for a batter the radar has not seen enough of, which is most of a
  // page's renders before the read lands, so the section asks for nothing it will not draw.
  if (me.balls < CONTACT_MIN_BALLS) return null
  return <ContactBody me={me} league={league} ranked={ranked} />
}

function ContactBody({ me, league, ranked }: {
  me: ContactLine
  league: ContactLine | null
  ranked: boolean
}) {
  const { units } = useUnits()

  const lg = league && league.balls > 0 ? league : null
  const speed = (c: ContactLine) => `${fmtSpeed(c.exitSum / c.balls, units)}`
  const angle = (c: ContactLine) => (c.angles > 0 ? `${Math.round(c.angleSum / c.angles)}°` : '—')
  // EXIT VELOCITY AND HARD-HIT ONLY WHERE NOTHING ELSE PRINTS THEM. Under the percentile panel they
  // were the same two figures twice, a screen apart and at two precisions (39.5% and 40%), so
  // there they go; a career or a season the panel cannot rank still shows them here (Dec 14, 2026).
  const rows: [string, string, string][] = [
    ...(ranked ? [] : [
      [`Exit velocity (${speedUnit(units)})`, speed(me), lg ? speed(lg) : '—'],
      ['Hard-hit', `${pct(me.hard, me.balls)} (${me.hard} of ${me.balls})`, lg ? pct(lg.hard, lg.balls) : '—'],
    ] as [string, string, string][]),
    ['Launch angle', angle(me), lg ? angle(lg) : '—'],
    ['Ground balls', pct(me.grounders, me.angles), lg ? pct(lg.grounders, lg.angles) : '—'],
    ['Line drives', pct(me.liners, me.angles), lg ? pct(lg.liners, lg.angles) : '—'],
    ['Fly balls', pct(me.flies, me.angles), lg ? pct(lg.flies, lg.angles) : '—'],
    ['Popups', pct(me.popups, me.angles), lg ? pct(lg.popups, lg.angles) : '—'],
  ]

  return (
    <Box>
      {/* The dot beside the heading rather than inside it, as LeagueChart does: inside, the
          heading's name read "Quality of contacti". */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 1 }}>
        <SectionHead title="Quality of contact" caption={`${me.balls} fair balls`} sx={{ mb: 0, flex: 1 }} />
        <InfoDot label="About quality of contact" text={[
          ranked ? "Fair balls tracked by the league's in-park radar."
            : "Fair balls tracked by the league's in-park radar. Exit velocity: how fast the ball left the bat.",
          ...(ranked ? [] : [`Hard-hit: ${hardHitText(units)} ${speedUnit(units)} or harder, about the hardest quarter of the league's fair balls.`]),
          'Ground balls under 10 degrees, line drives 10 to 25, fly balls 25 to 50, popups above 50.',
        ]} />
      </Box>
      {/* Rows in the card's quiet type: a meta-size label, the player's figure bold, the league's
          quiet. A box-score table's large figures read as the loudest block on the card here. */}
      <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto 3.5rem', columnGap: 1.5, alignItems: 'center' }}>
        <Box />
        <Typography sx={{ ...CARD_TYPE.column, color: 'text.disabled', textAlign: 'right' }}>Player</Typography>
        <Typography sx={{ ...CARD_TYPE.column, color: 'text.disabled', textAlign: 'right' }}>League</Typography>
        {rows.map(([label, mine, theirs]) => (
          <Fragment key={label}>
            <Typography sx={{ ...ROW_SX, color: 'text.secondary', whiteSpace: 'nowrap' }}>{label}</Typography>
            <Typography sx={{ ...ROW_SX, fontWeight: 800, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{mine}</Typography>
            <Typography sx={{ ...ROW_SX, color: 'text.secondary', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{theirs}</Typography>
          </Fragment>
        ))}
      </Box>
    </Box>
  )
}
