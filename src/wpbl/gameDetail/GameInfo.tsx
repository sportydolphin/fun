import type { ReactNode } from 'react'
import { Box, Typography } from '@mui/material'
import { boxScoreRevision, formatRevisionDay } from '../derive/feedHealth'
import { typePx } from '../../ui/scale'
import type { WpblGame, WpblGameDetails } from '../types'
import { TYPE_SCALE, TextGhost } from '../../ui/card'
import { linkTo, UNSTYLED_LINK } from '../../nav'
import { fmtRunValue } from '../derive/runExpectancy'
import { UMPIRE_MIN_GAMES } from '../derive/umpires'
import { fmtCorrect } from '../derive/umpireCalls'
import { STATS_PATH } from '../stats/address'
import { useGameZone, type GameZone } from './useGameZone'

/** The Umpires board, which lists an umpire once they have two games behind the plate. */
const UMPIRES_PATH = `${STATS_PATH}?board=umpires`

/** The two umpire rows' values, or ghosts the same length while the season's plays load. */
function zoneFacts(zone: Exclude<GameZone, { state: 'none' }>): { label: string; value: ReactNode }[] {
  if (zone.state === 'loading') {
    return [
      { label: 'Calls', value: <TextGhost>000 of 000 correct (00.0%) · 00 strikes outside · 0 balls inside</TextGhost> },
      { label: 'Called strikes', value: <TextGhost>00 of 000 takes · 00.0 expected (+0.0)</TextGhost> },
      { label: 'Plate umpire', value: <TextGhost>Plate umpire: +00.0 above expected in 0 G</TextGhost> },
    ]
  }
  if (zone.state === 'failed') return [{ label: 'Called strikes', value: 'No data' }, { label: 'Plate umpire', value: 'No data' }]
  const g = zone.game
  const s = zone.season
  const season = `${s.umpire}: ${fmtRunValue(s.aboveExpected)} above expected in ${s.games} G`
  const c = zone.calls
  return [
    ...(c ? [{
      label: 'Calls',
      value: `${c.correct} of ${c.calls} correct (${fmtCorrect(c)}%) · ${c.strikesOutside} ${c.strikesOutside === 1 ? 'strike' : 'strikes'} outside · ${c.ballsInside} ${c.ballsInside === 1 ? 'ball' : 'balls'} inside`,
    }] : []),
    { label: 'Called strikes', value: `${g.called} of ${g.takes} takes · ${g.expected.toFixed(1)} expected (${fmtRunValue(g.aboveExpected)})` },
    {
      label: 'Plate umpire',
      // A link only where the board lists them: one game is not on it (UMPIRE_MIN_GAMES).
      value: s.games >= UMPIRE_MIN_GAMES
        ? <Box component="a" {...linkTo(zone.scope === 'all' ? `${UMPIRES_PATH}&games=all` : UMPIRES_PATH)} sx={{ ...UNSTYLED_LINK, textDecoration: 'underline' }}>{season}</Box>
        : season,
    },
  ]
}

/**
 * The reference block: the facts about a game that are not the game.
 *
 * AT THE FOOT OF THE RECAP, NOT IN THE HEADER. On a phone the header is above the fold, and a
 * grid of length, weather, umpires, a transcription credit and a revision stamp there takes close
 * to half the sheet before anything a reader opened the game for. None of it is junk; all of it
 * is reference, wanted on the fifth visit and never on the first.
 *
 * ONE LABEL STYLE AND ONE VALUE STYLE, so four kinds of fact do not arrive drawn four ways.
 *
 * THE CREDIT IS TIED TO ITS OWN DATA. Length, weather and the crew are RetroWPBL's, given with
 * permission, and the credit is the consideration: it renders whenever any of those do, in the
 * same block. Errors and the revision stamp are ours, off our own row, so a game with no
 * transcription yet shows those and no credit. Crediting them for our numbers would be worse
 * than not crediting them at all.
 *
 * IT DOES NOT REPEAT THE LINE SCORE. The line score carries H and E, so this does not: one
 * number in two places is how the two come to disagree.
 */
export function GameInfo({ game, games, details }: { game: WpblGame; games: readonly WpblGame[]; details: WpblGameDetails | null }) {
  const facts: { label: string; value: ReactNode }[] = []
  const zone = useGameZone(game, games, details)

  if (details?.duration_minutes != null) {
    const h = Math.floor(details.duration_minutes / 60)
    facts.push({ label: 'Length', value: h > 0 ? `${h}h ${details.duration_minutes % 60}m` : `${details.duration_minutes}m` })
  }
  const weather = [
    details?.temp_f != null ? `${details.temp_f}°F` : null,
    details?.sky,
    // "none" is the transcriber saying they checked, which is not worth a line of its own.
    details?.precip && details.precip.toLowerCase() !== 'none' ? details.precip : null,
    details?.field_cond && details.field_cond.toLowerCase() !== 'dry' ? `${details.field_cond} field` : null,
  ].filter(Boolean).join(' · ')
  if (weather) facts.push({ label: 'Weather', value: weather })
  // `umpire_crew` and not the four positional columns: those are the assignment at first
  // pitch, and one game this season changed the plate umpire in the 6th, which left that
  // game's third official off the list entirely.
  const crew = details?.umpire_crew?.filter(Boolean) ?? []
  if (crew.length) facts.push({ label: crew.length > 1 ? 'Umpires' : 'Umpire', value: crew.join(', ') })
  // Under the crew: the plate umpire's zone in this game and over the season, from the play log.
  // Calls is graded on location (derive/umpireCalls.ts); Called strikes, from the count alone,
  // says above expected and never "missed": it does not know where a pitch was (derive/umpires.ts).
  if (zone.state !== 'none') facts.push(...zoneFacts(zone))
  /** Whether anything above came from RetroWPBL, which is what the credit is for. */
  const transcribed = facts.length > 0

  const revision = boxScoreRevision(game)
  if (revision) {
    facts.push({ label: 'Box score revised', value: formatRevisionDay(revision.on) })
  }
  if (!facts.length) return null

  return (
    <Box sx={{ px: 2, pt: 2.5, pb: 1 }}>
      <Typography sx={{
        fontSize: TYPE_SCALE.caption, fontWeight: 800, textTransform: 'uppercase', letterSpacing: typePx(1),
        color: 'text.disabled', mb: 0.75,
      }}>Game info</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 2, rowGap: 0.5 }}>
        {facts.map(f => (
          <Box key={f.label} sx={{ display: 'contents' }}>
            <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.disabled', whiteSpace: 'nowrap' }}>{f.label}</Typography>
            <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>{f.value}</Typography>
          </Box>
        ))}
      </Box>
      {transcribed && (
        <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.disabled', mt: 1 }}>
          Length, weather and the crew transcribed by{' '}
          <Box component="a" href="https://github.com/exu6jh/RetroWPBL" target="_blank" rel="noopener noreferrer"
            sx={{ color: 'inherit', textDecoration: 'underline' }}>RetroWPBL</Box>
          , used with permission.
        </Typography>
      )}
    </Box>
  )
}
