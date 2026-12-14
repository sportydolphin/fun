import { useDark } from '../ui/useDark'
import { useEffect, useMemo, useState } from 'react'
import { Box, Typography } from '@mui/material'
import { fetchWpblAllPitchPlays, getCachedWpblAllPitchPlays } from './api'
import { aggregatePitchCodes, pitchQualifiers, fmtPct, type PitchCounts } from './derive/pitches'
import type { PitchProfile } from '../league/pitches'
import { BLOCK_GAP, CARD_TYPE } from '../ui/playerCard'
import { wpblQualifiers } from './stats'
import { SectionHead, SECTION_CAPTION_SX } from './cardParts'
import { inSeason, gamesInSeason, type SeasonScope } from './season'
import type { WpblGame, WpblPitchPlay, WpblPlayer, WpblTeam } from './types'
import { TYPE_SCALE } from '../ui/card'
import { percentileTone } from './player/percentileTone'
import { textTone } from '../lib/contrast'

// The pitch profile on a player page: what the league's pitch-by-pitch log says about how this
// player pitched, or how this player hit. One component, two sides.
//
// FROM EVERY GAME, which is the point of it. The pitch-location plot beside it is built from the
// league's radar, which the league publishes in batches (two games of 2026 until December); the
// pitch-by-pitch codes (ball, called strike, whiff, foul, in play) are in the play log for every
// plate appearance of the season. The numbers are the Pitches board's (derive/pitches.ts), read
// for one player.
//
// NOT RANKED. Each tile carried "league 12% · 7th of 16", three facts under one figure, on a card
// that already ranks the season line above it. The league figure is the comparison that explains
// the number; the Pitches board is where a reader goes for the order.
//
// NO BOX AROUND IT. It sits after the game log and the matchups: the whole pitch mix against the
// league, placement by position rather than by rank, since ranking every row would bring back the
// clutter the rows replaced, and the outs in play on the ground.
//
// THE RATES LIVE IN THE SEASON'S TABLES since Oct 2026. The block used to lead with four large
// tiles (walk, strikeout, swing and contact, or the pitcher's four) and a row of extras, in a type
// of their own; they are the Plate discipline table now, in the same cells as every other rate on
// the card, and this file reads the pitches for both (usePitchProfiles).
//
// ONE MEANING PER COLOR. A row notably better than the league is the percentile panel's red, worse
// is its blue (percentileTone.ts), and an outcome with no better direction (a foul, a ball in play)
// is never colored at all. It was the site blue for better and amber for worse until Dec 13, 2026,
// which a few inches under the panel said the opposite of it.
// An early version lit a hitter's high whiff rate green, which read as an achievement.
//
// NOTHING HERE USES THE TEAM'S COLOR, because "better" cannot depend on which team you play
// for: the Firebells' color is red, and a pitcher's good walk rate drawn in red read as a warning.

type Side = 'pitching' | 'batting'
type Better = 'high' | 'low' | null

/** The pitch outcomes in the Pitches board's two groups, each with the direction that is good for
 *  a hitter and for a pitcher. Hit by pitch is not a row: it is 0 or 1% for nearly everyone and
 *  never the story, so it only unbalanced the grid. It is still in the counts. */
const MIX: { key: keyof PitchCounts; label: string; swung: boolean; batting: Better; pitching: Better }[] = [
  { key: 'ball', label: 'Ball', swung: false, batting: 'high', pitching: 'low' },
  { key: 'called', label: 'Called strike', swung: false, batting: 'low', pitching: 'high' },
  { key: 'swinging', label: 'Swinging strike', swung: true, batting: 'low', pitching: 'high' },
  { key: 'foul', label: 'Foul', swung: true, batting: null, pitching: null },
  { key: 'inplay', label: 'In play', swung: true, batting: null, pitching: null },
]

/** How far from the league a row has to be before it is marked. Three points is about where a
 *  difference stops being rounding and one short season's sample. */
const NOTABLE_POINTS = 0.03


type Verdict = 'good' | 'bad' | null
function verdict(v: number | null, league: number | null, better: Better, threshold: number): Verdict {
  if (v == null || league == null || !better || Math.abs(v - league) < threshold) return null
  return (v > league) === (better === 'high') ? 'good' : 'bad'
}

/** The smallest half-width of the scale, in points of share. Without it a player within a point of
 *  the league on every row would draw full-length bars, and the block would shout about nothing. */
const MIN_SPAN = 0.08

/**
 * The pitch outcomes as BARS FROM THE LEAGUE: one row per outcome, the center line the league's
 * share, a bar growing right when the player's share is above it and left when below, the share
 * itself at the end of the row. One scale for every row, set by the widest gap, so a bar's length
 * means the same thing as its neighbor's.
 *
 * NOT DOTS ON A LINE, which this replaced on Dec 13, 2026 (owner's pick): the player's dot and the
 * league's tick sat a few pixels apart on most rows, so how far from the league, the one thing the
 * block is for, was the hardest thing to see. Before the dots it was a pair of stacked bars, whose
 * segments after the first start somewhere different on each and cannot be compared by eye.
 * Red and blue are told apart by every common color-vision deficiency, and the label says it too.
 */
function MixRows({ me, league, side, better, worse, neutral, text }: {
  me: PitchCounts; league: PitchCounts; side: Side; better: string; worse: string; neutral: string
  /** The two colors as text shades: the dark theme's red is a fill at 3:1, not text at 4.5:1. */
  text: { better: string; worse: string }
}) {
  // Shares of EVERY pitch, hit-by-pitch included, so a row reads the same as the Pitches board.
  const total = (c: PitchCounts) => c.ball + c.called + c.hbp + c.swinging + c.foul + c.inplay
  const tMe = total(me), tLg = total(league)
  if (tMe === 0 || tLg === 0) return null
  const span = Math.max(MIN_SPAN, ...MIX.map(m => Math.abs(me[m.key] / tMe - league[m.key] / tLg)))
  const group = (swung: boolean) => (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ ...CARD_TYPE.column, color: 'text.disabled', mb: 0.25 }}>
        {swung ? 'Swung at' : 'Taken'}
      </Typography>
      {MIX.filter(m => m.swung === swung).map(m => {
        const v = me[m.key] / tMe, lg = league[m.key] / tLg
        const call = verdict(v, lg, m[side], NOTABLE_POINTS)
        const fill = call === 'good' ? better : call === 'bad' ? worse : neutral
        const textInk = call === 'good' ? text.better : call === 'bad' ? text.worse : null
        const d = v - lg
        const w = (Math.abs(d) / span) * 50
        const gap = Math.round(Math.abs(d) * 100)
        return (
          <Box key={m.key} role="img"
            aria-label={`${m.label}: ${fmtPct(v, 0)}, league ${fmtPct(lg, 0)}${gap ? `, ${gap} ${gap === 1 ? 'point' : 'points'} ${d > 0 ? 'above' : 'below'}` : ''}${call === 'good' ? ', better than the league' : call === 'bad' ? ', worse than the league' : ''}`}
            sx={{ display: 'grid', gridTemplateColumns: '6.75rem minmax(0, 1fr) 2.25rem', alignItems: 'center', columnGap: 1, height: '1.5rem' }}>
            <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', whiteSpace: 'nowrap' }}>{m.label}</Typography>
            <Box sx={{ position: 'relative', height: 14 }}>
              {/* The league: the line every bar starts from. */}
              <Box sx={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: '1px', bgcolor: 'text.secondary' }} />
              <Box sx={{
                position: 'absolute', top: 2, height: 10, borderRadius: '2px', bgcolor: fill,
                left: d < 0 ? `${50 - w}%` : '50%', width: `${w}%`,
              }} />
            </Box>
            <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 800, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: textInk ?? 'text.primary' }}>
              {fmtPct(v, 0)}
            </Typography>
          </Box>
        )
      })}
    </Box>
  )
  return (
    // Taken and swung side by side from sm up, stacked on a phone.
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, columnGap: 3, rowGap: 1 }}>
      {group(false)}
      {group(true)}
    </Box>
  )
}

/** One side of a player's pitch record and the league's, or null below the bar (see usePitchProfiles). */
export interface PitchProfilePair { me: PitchProfile<WpblPlayer>; league: PitchProfile<WpblPlayer> }

/**
 * The player's pitch record from both sides, and the league's, for the slice on the card.
 *
 * ONE READ FOR TWO BLOCKS: the plate discipline table (with the season's other tables) and the pitch
 * mix under the game log. Undefined while the play log is read, null for a side below the bar.
 *
 * THE BAR IS THE PITCHES BOARD'S, a third of it. A profile over a handful of pitches is noise wearing
 * a percentage sign, so a side under it draws neither block. The bar is a SEASON's, so the playoff
 * slice, a handful of games that the reader chose on purpose, only has to clear the 20-pitch floor.
 */
export function usePitchProfiles({ player, players, teams, games, season, scope }: {
  player: WpblPlayer
  players: WpblPlayer[]
  teams: WpblTeam[]
  /** The whole schedule, every year: `inSeason` needs it to place a play in its year. */
  games: WpblGame[]
  /** The year on the card, or null for every season (a career). */
  season: number | null
  scope: SeasonScope
}): Record<Side, PitchProfilePair | null> | undefined {
  // The card's season alone, or every season for a career. Cached app-wide and shared with the
  // Stats tab's Pitches board, so a reader who has opened either pays once.
  const [read, setRead] = useState<{ season: number | null; plays: WpblPitchPlay[] } | null>(() => {
    const cached = getCachedWpblAllPitchPlays(season)
    return cached ? { season, plays: cached } : null
  })
  useEffect(() => {
    let cancelled = false
    fetchWpblAllPitchPlays(season)
      .then(p => { if (!cancelled) setRead({ season, plays: p }) })
      // A failed read draws neither block, as a thin record does.
      .catch(() => { if (!cancelled) setRead({ season, plays: [] }) })
    return () => { cancelled = true }
  }, [season])
  const plays = read && read.season === season ? read.plays : null

  const seasonGames = useMemo(() => (season == null ? games : gamesInSeason(games, season)), [games, season])
  const board = useMemo(
    () => (plays ? aggregatePitchCodes(season == null ? plays : inSeason(plays, games, season), players, seasonGames, scope) : null),
    [plays, players, games, season, seasonGames, scope])
  const mins = useMemo(() => {
    const q = wpblQualifiers(teams, seasonGames)
    return pitchQualifiers(q.active ? q.teamGames : 0)
  }, [teams, seasonGames])

  return useMemo(() => {
    if (!board) return undefined
    const pair = (side: Side): PitchProfilePair | null => {
      const me = (side === 'pitching' ? board.pitchers : board.batters).find(p => p.player?.id === player.id)
      const min = side === 'pitching' ? mins.minPitcher : mins.minBatter
      const floor = scope === 'postseason' ? 20 : Math.max(20, min / 3)
      return me && me.pitches >= floor ? { me, league: board.league } : null
    }
    return { batting: pair('batting'), pitching: pair('pitching') }
  }, [board, mins, player.id, scope])
}

/**
 * THE PITCH MIX: every pitch seen or thrown, by outcome, against the league, and the outs in play
 * on the ground. What is left of the pitch profile once its headline rates moved into the season's
 * Plate discipline table, where they sit in the same table as every other rate on the card.
 */
export default function PitchProfileBlock({ side, profile, legend = true, anchored = true }: {
  side: Side
  profile: PitchProfilePair | null | undefined
  /** False for a two-way player's pitches seen: "pitch mix" asks for what they throw, and the card
   *  holds one anchor per part. */
  anchored?: boolean
  /** False under a second pitch mix on the same page, which shares the first one's key. */
  legend?: boolean
}) {
  const dark = useDark()
  // The panel's two ends, the same for every team.
  const better = percentileTone(100, dark).fill
  const worse = percentileTone(0, dark).fill
  const neutral = percentileTone(50, dark).fill
  const text = { better: textTone(better, dark), worse: textTone(worse, dark) }
  if (!profile) return null
  const { me, league } = profile
  const outs = me.groundOuts + me.airOuts
  // Pitches only. The PA or batters-faced count is on the season line above, and the one here
  // counts only plate appearances with pitch data, so it could read one short of that line.
  const coverage = `${me.pitches} pitches`

  return (
    <Box sx={{ mt: BLOCK_GAP }}>
      <SectionHead title="Pitch mix" part={anchored ? 'pitches' : undefined} caption={coverage} />
      <MixRows me={me.counts} league={league.counts} side={side} better={better} worse={worse} neutral={neutral} text={text} />
      {legend && (
        <Typography sx={{ mt: 0.5, fontSize: TYPE_SCALE.caption, color: 'text.disabled' }}>
          Share of pitches {side === 'pitching' ? 'thrown' : 'seen'} · Center: league ·{' '}
          <Box component="span" sx={{ color: text.better, fontWeight: 700 }}>Red</Box>: better ·{' '}
          <Box component="span" sx={{ color: text.worse, fontWeight: 700 }}>Blue</Box>: worse
        </Typography>
      )}
      {/* OUTS IN PLAY, AND IT SAYS SO. A hit in the play text reads "singled to center field"
          whatever it was, so only the outs can be sorted into ground and air. See battedOutKind. */}
      {outs >= 10 && (
        <Typography sx={{ mt: 1, ...SECTION_CAPTION_SX, color: 'text.secondary' }}>
          Outs on the ground: {fmtPct(me.groundOutPct, 0)} ({me.groundOuts} of {outs}), league {fmtPct(league.groundOutPct, 0)}
        </Typography>
      )}
    </Box>
  )
}
