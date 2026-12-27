import { useEffect, useMemo, useState } from 'react'
import { Box, Typography } from '@mui/material'
import {
  fetchWpblAllRunValuePlays, getCachedWpblAllRunValuePlays,
  fetchWpblAllGameDetails, getCachedWpblAllGameDetails,
  fetchWpblCalledPitches, getCachedWpblCalledPitches, fetchWpblAllPlayers, getCachedWpblAllPlayers,
  type WpblCalledPitch,
} from './api'
import {
  umpireSeason, zoneTotals, plateUmpireMap, plateUmpiresIn, heightsByFeedId, fmtCorrect,
  UMPIRE_MIN_GAMES, type UmpireLine, type ZoneTotals, type TeamFavor,
} from './derive/umpireCalls'
import { fmtRunValue } from './derive/runExpectancy'
import { SectionCard, TYPE_SCALE, TextGhost, usePhoneLayout, BOARD_COLUMN, TeamBadge } from './ui'
import { SECTION_CAPTION_SX } from './cardParts'
import { NameText } from '../ui/NameText'
import { InfoDot } from '../ui/InfoDot'
import { typePx } from '../ui/scale'
import { CARD_PAD_X } from '../ui/card'
import { edgeRowsSx, rowStripe } from '../ui/tableRows'
import { useWpblSeason } from './SeasonContext'
import type { WpblGame, WpblGameDetails, WpblTeam } from './types'
import type { SeasonScope } from './season'

// The Umpires board: each plate umpire's balls and called strikes, graded against the batter's zone
// and measured against the other umpires on pitches in the same place. The model is in
// derive/umpireCalls.ts. One table per umpire and one per team: until Dec 12, 2026 there was a
// second umpire table priced from the count alone, which location made both redundant and less
// accurate (the module's header has the numbers).
//
// A TABLE, NOT A LEADERBOARD. Nine umpires and figures that only mean something together (how many
// games, how many calls, how many right): a ranked list of one figure would hide the games column,
// which is what tells a reader whether a figure is one night or a season.
//
// THE ROWS DRAW BEFORE THE NUMBERS. The crews are a few dozen small rows and arrive long before the
// season's calls, and the number of rows and which side of the two-game bar each falls on are both
// known from the crews alone. So the table is drawn at its loaded size from the crews, with the
// figures ghosted, and nothing moves when they land. Above, Per G and Runs wait on the play log too
// (the count each call came in), so they can ghost a moment longer than the rest.

/** Columns past the name, in order. `phone` keeps the ones a 351px row has room for. */
const COLS: { key: string; head: string; phone: boolean; ghost: string }[] = [
  { key: 'g', head: 'G', phone: true, ghost: '00' },
  { key: 'calls', head: 'Calls', phone: false, ghost: '0,000' },
  { key: 'pct', head: 'Correct%', phone: true, ghost: '00.0' },
  { key: 'out', head: 'Str out', phone: true, ghost: '000' },
  { key: 'wide', head: 'Wide', phone: false, ghost: '000' },
  { key: 'high', head: 'High', phone: false, ghost: '00' },
  { key: 'low', head: 'Low', phone: false, ghost: '00' },
  { key: 'in', head: 'Balls in', phone: false, ghost: '00' },
  { key: 'above', head: 'Above', phone: false, ghost: '+00.0' },
  { key: 'pg', head: 'Per G', phone: true, ghost: '+0.0' },
  { key: 'runs', head: 'Runs', phone: false, ghost: '+0.0' },
]

/** A cell's text, or null while what it needs is still in flight. The league row leaves the zone's
 *  size out: every umpire is measured against the others, so the league's own is only the leftover. */
function cell(key: string, t: ZoneTotals & { games: number }, league: boolean, playsIn: boolean): string | null {
  switch (key) {
    case 'g': return String(t.games)
    case 'calls': return t.calls.toLocaleString()
    case 'pct': return fmtCorrect(t)
    case 'out': return String(t.strikesOutside)
    case 'wide': return String(t.wide)
    case 'high': return String(t.high)
    case 'low': return String(t.low)
    case 'in': return String(t.ballsInside)
    // Expected waits on the play log, which says each call's count (derive/umpireCalls.ts).
    case 'above': return league ? '—' : playsIn ? fmtRunValue(t.aboveExpected) : null
    case 'pg': return league ? '—' : playsIn ? fmtRunValue(t.games ? t.aboveExpected / t.games : null) : null
    case 'runs': return league ? '—' : playsIn ? fmtRunValue(t.runImpact) : null
    default: return '—'
  }
}

/** The By team table: the season's calls split by which team they were made on. */
const TEAM_COLS: { key: 'pitching' | 'batting' | 'net'; head: string; ghost: string }[] = [
  { key: 'pitching', head: 'Pitching', ghost: '+00.0' },
  { key: 'batting', head: 'Batting', ghost: '+00.0' },
  { key: 'net', head: 'Net runs', ghost: '+0.0' },
]
const teamCell = (key: (typeof TEAM_COLS)[number]['key'], f: TeamFavor): string =>
  fmtRunValue(key === 'net' ? f.net : f[key].aboveExpected)

const thSx = {
  fontSize: TYPE_SCALE.micro, fontWeight: 700, textTransform: 'uppercase', letterSpacing: typePx(0.4),
  color: 'text.secondary', py: 0.6, px: { xs: 0.4, sm: 0.85 }, textAlign: 'right', whiteSpace: 'nowrap',
  borderBottom: '1px solid', borderColor: 'divider',
} as const
const tdSx = {
  fontSize: TYPE_SCALE.body, fontWeight: 600, py: 0.75, px: { xs: 0.4, sm: 0.85 }, textAlign: 'right',
  borderTop: '1px solid', borderColor: 'divider', whiteSpace: 'nowrap', verticalAlign: 'middle',
  fontVariantNumeric: 'tabular-nums',
} as const
/** The name column takes whatever the figures leave, and the name shortens to fit it. Its left
 *  padding is the card's, from `edgeRowsSx`, so the names sit under the card's title. Never less
 *  than a shortened name ("F. Last"), in rem so it grows with the type: with no floor, a 24px
 *  browser font left the figures the whole row and "Umpire" and "League" spilled 73px out of a
 *  column of nothing (CI's zoom sweep, Dec 12, 2026). Past that the table scrolls sideways. */
const nameSx = { textAlign: 'left', width: '100%', maxWidth: 0, minWidth: '7.5rem' } as const
/** Each table runs its stripes and rules to the card's border (tableRows.ts). */
const scrollerSx = { overflowX: 'auto', ...edgeRowsSx(CARD_PAD_X) } as const

/** A row before the calls have answered: the umpire and their games, the rest ghosted. */
interface Shell { umpire: string; games: number }

export default function UmpiresView({ games, teams, scope }: {
  games: WpblGame[]
  teams: WpblTeam[]
  /** The bar's season slice: which games' calls are summed. */
  scope: SeasonScope
}) {
  const { season, cut, seasonGames } = useWpblSeason()
  const phone = usePhoneLayout()

  // The play log, for the count each call came in (Runs) and the batting team (By team).
  const [read, setRead] = useState(() => ({ season, plays: getCachedWpblAllRunValuePlays(season) }))
  const allPlays = read.season === season ? read.plays : null
  const plays = useMemo(() => (allPlays ? cut(allPlays) : null), [allPlays, cut])
  const [details, setDetails] = useState<WpblGameDetails[] | null>(() => getCachedWpblAllGameDetails())
  const [playsFailed, setPlaysFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetchWpblAllGameDetails().then(d => { if (!cancelled) setDetails(d) })
    fetchWpblAllRunValuePlays(season)
      .then(p => { if (!cancelled) setRead({ season, plays: p }) })
      .catch(() => { if (!cancelled) setPlaysFailed(true) })
    return () => { cancelled = true }
  }, [season])

  // The located calls: the season's finals only, which is every game the radar can have. Every
  // final, whatever the slice, since each umpire is measured against the whole season's others.
  const finalIds = useMemo(() => seasonGames.filter(g => g.status === 'final').map(g => g.id), [seasonGames])
  const [called, setCalled] = useState<{ key: string; pitches: WpblCalledPitch[] } | null>(() => {
    const hit = getCachedWpblCalledPitches(finalIds)
    return hit ? { key: finalIds.join(), pitches: hit } : null
  })
  const [players, setPlayers] = useState(() => getCachedWpblAllPlayers())
  const [callsFailed, setCallsFailed] = useState(false)
  useEffect(() => {
    let cancelled = false
    const key = finalIds.join()
    Promise.all([fetchWpblCalledPitches(finalIds), fetchWpblAllPlayers()])
      .then(([pitches, ps]) => { if (!cancelled) { setCalled({ key, pitches }); setPlayers(ps) } })
      .catch(() => { if (!cancelled) setCallsFailed(true) })
    return () => { cancelled = true }
  }, [finalIds])
  const pitches = called?.key === finalIds.join() ? called.pitches : null

  // Only the season on screen: a crew from another year names a game this season's calls do not
  // have, and would add its games to that umpire's count.
  const seasonIds = useMemo(() => new Set(seasonGames.map(g => g.id)), [seasonGames])
  const umps = useMemo(
    () => plateUmpireMap((details ?? []).filter(d => seasonIds.has(d.game_id))), [details, seasonIds])
  const heightOf = useMemo(() => heightsByFeedId(players ?? []), [players])
  // Drawn as soon as the calls land; scored again with the play log for Runs and the teams.
  const zone = useMemo(
    () => (pitches && players ? umpireSeason(pitches, plays, games, umps, scope, heightOf) : null),
    [pitches, players, plays, games, umps, scope, heightOf])
  const lines = zone?.lines ?? null
  const league = useMemo(() => (zone ? zoneTotals(zone.calls, heightOf) : null), [zone, heightOf])
  const leagueGames = useMemo(() => (zone ? new Set(zone.calls.map(c => c.game_id)).size : 0), [zone])
  const playsIn = plays != null || playsFailed

  // The rows as the crews alone give them, for the table's shape while the calls are in flight.
  const shells = useMemo<Shell[]>(() => {
    const count = new Map<string, number>()
    for (const u of plateUmpiresIn(umps, games, scope).values()) count.set(u, (count.get(u) ?? 0) + 1)
    return [...count].map(([umpire, g]) => ({ umpire, games: g })).sort((a, b) => a.umpire.localeCompare(b.umpire))
  }, [umps, games, scope])

  // The teams that played this season, for the By team table's rows before the plays land.
  const seasonTeams = useMemo(() => {
    const ids = new Set(seasonGames.flatMap(g => [g.home_team_id, g.away_team_id]))
    return teams.filter(t => ids.has(t.id))
  }, [teams, seasonGames])
  const favor = zone && plays ? zone.favor : null

  // Only umpires past the bar, and no list of the rest: one game is one night, not a zone, and a
  // row for it reads as a finding however it is labeled (owner, Dec 7, 2026).
  const rows = ((lines ?? shells) as (UmpireLine | Shell)[]).filter(r => r.games >= UMPIRE_MIN_GAMES)
  // Before the crews arrive there is nothing to size the table by, so it is drawn at 2026's eight
  // umpires and the league's row: at three, By Team dropped 193px on a phone when they landed.
  const ghostRows = details == null ? 9 : 0
  const cols = COLS.filter(c => !phone || c.phone)
  const loading = details == null || (lines == null && !callsFailed)

  const figure = (key: string, t: (ZoneTotals & { games: number }) | null, isLeague: boolean, ghost: string) => {
    const text = t ? cell(key, t, isLeague, playsIn) : callsFailed ? '—' : null
    return text ?? <TextGhost>{ghost}</TextGhost>
  }

  return (
    <Box sx={{ maxWidth: BOARD_COLUMN, mx: 'auto', display: 'flex', flexDirection: 'column', gap: { xs: 1.5, sm: 2 } }}>
      <SectionCard title="Plate umpires"
        titleAdornment={<InfoDot text={[
          'Calls: balls and called strikes the radar located. Intentional balls are left out.',
          'Correct%: calls that match the zone. Each batter\'s zone runs from 27% to 53.5% of the batter\'s height, over the 17-inch plate, and any part of the ball counts. A call within 2 inches of the edge counts as correct either way.',
          'Str out: called strikes outside the zone, by the edge they were past (Wide, High, Low). Balls in: balls called on pitches inside it.',
          'Above: called strikes minus expected, where expected is how often the other umpires called pitches in the same place, in the same count, a strike. Positive is a larger zone. Per G: the same per game behind the plate.',
          'Runs: what those extra strikes cost hitters, priced by the count.',
          'Heights from team, college and national-team rosters. A batter with none uses 5\' 6".',
          `Umpires with ${UMPIRE_MIN_GAMES} or more games behind the plate.`,
        ]} />}>
        <Typography sx={{ ...SECTION_CAPTION_SX, mb: 1 }}>
          {'TrackMan · Crews via '}
          <Box component="a" href="https://github.com/exu6jh/RetroWPBL" target="_blank" rel="noopener noreferrer"
            sx={{ color: 'inherit', textDecoration: 'underline' }}>RetroWPBL</Box>
        </Typography>

        {!loading && rows.length === 0 ? (
          <Typography sx={{ color: 'text.secondary', fontSize: TYPE_SCALE.body, py: 3 }}>No data</Typography>
        ) : (
          <Box sx={scrollerSx}>
            <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
              <Box component="thead">
                <Box component="tr">
                  <Box component="th" sx={{ ...thSx, ...nameSx }}>Umpire</Box>
                  {cols.map(c => <Box component="th" key={c.key} sx={thSx}>{c.head}</Box>)}
                </Box>
              </Box>
              <Box component="tbody" aria-busy={loading || undefined}>
                {Array.from({ length: ghostRows }, (_, i) => (
                  <Box component="tr" key={`ghost${i}`} aria-hidden sx={rowStripe(i)}>
                    <Box component="td" sx={{ ...tdSx, ...nameSx }}><TextGhost>Plate umpire</TextGhost></Box>
                    {cols.map(c => <Box component="td" key={c.key} sx={tdSx}><TextGhost>{c.ghost}</TextGhost></Box>)}
                  </Box>
                ))}
                {rows.map((r, i) => (
                  <Box component="tr" key={r.umpire} sx={rowStripe(i)}>
                    <Box component="td" sx={{ ...tdSx, ...nameSx }}>
                      <NameText name={r.umpire} component="span" sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, display: 'block' }} />
                    </Box>
                    {cols.map(c => (
                      <Box component="td" key={c.key} sx={tdSx}>
                        {c.key === 'g' ? r.games : figure(c.key, 'calls' in r ? r : null, false, c.ghost)}
                      </Box>
                    ))}
                  </Box>
                ))}
                {(league || (!callsFailed && details != null)) && (
                  <Box component="tr" sx={{ '& td': { fontWeight: 800 } }}>
                    <Box component="td" sx={{ ...tdSx, ...nameSx }}>League</Box>
                    {cols.map(c => (
                      <Box component="td" key={c.key} sx={tdSx}>
                        {figure(c.key, league && { ...league, games: leagueGames }, true, c.ghost)}
                      </Box>
                    ))}
                  </Box>
                )}
              </Box>
            </Box>
          </Box>
        )}
      </SectionCard>

      <SectionCard title="By team"
        titleAdornment={<InfoDot text={[
          'Pitching: strikes above expected on the team’s pitches. Batting: the same on pitches to its hitters.',
          'Net runs: what those calls were worth to the team, runs saved pitching minus runs lost batting. Positive helped the team.',
          'Every column is net of the league average, so the teams sum to zero.',
        ]} />}>
        <Box sx={scrollerSx}>
          <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
            <Box component="thead">
              <Box component="tr">
                <Box component="th" sx={{ ...thSx, ...nameSx }}>Team</Box>
                {TEAM_COLS.map(c => <Box component="th" key={c.key} sx={thSx}>{c.head}</Box>)}
              </Box>
            </Box>
            <Box component="tbody" aria-busy={(favor == null && !callsFailed && !playsFailed) || undefined}>
              {((favor ?? seasonTeams.map(t => ({ teamId: t.id }))) as (TeamFavor | { teamId: string })[]).map((f, i) => {
                const team = teams.find(t => t.id === f.teamId)
                const full = 'net' in f ? f : null
                return (
                  <Box component="tr" key={f.teamId} sx={rowStripe(i)}>
                    <Box component="td" sx={{ ...tdSx, ...nameSx }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                        {team && <TeamBadge team={team} size={22} />}
                        <Typography component="span" noWrap sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700 }}>
                          {team?.name ?? f.teamId}
                        </Typography>
                      </Box>
                    </Box>
                    {TEAM_COLS.map(c => (
                      <Box component="td" key={c.key} sx={tdSx}>
                        {full ? teamCell(c.key, full) : callsFailed || playsFailed ? '—' : <TextGhost>{c.ghost}</TextGhost>}
                      </Box>
                    ))}
                  </Box>
                )
              })}
            </Box>
          </Box>
        </Box>
      </SectionCard>
    </Box>
  )
}
