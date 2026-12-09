import { useEffect, useMemo, useState } from 'react'
import { Box, Typography } from '@mui/material'
import {
  fetchWpblAllRunValuePlays, getCachedWpblAllRunValuePlays,
  fetchWpblAllGameDetails, getCachedWpblAllGameDetails,
} from './api'
import { fmtRunValue } from './derive/runExpectancy'
import { umpireSeason, plateUmpireMap, plateUmpiresIn, UMPIRE_MIN_GAMES, type UmpireLine, type TeamFavor } from './derive/umpires'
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

// The Umpires board: each plate umpire's called strikes against what the league would have called
// on the same pitches. The model, and what it cannot say, is in derive/umpires.ts.
//
// A TABLE, NOT A LEADERBOARD. Nine umpires and five numbers that only mean something together (how
// many games, how many strikes, against how many expected): a ranked list of one figure would hide
// the games column, which is what tells a reader whether a figure is one night or a season.
//
// THE ROWS DRAW BEFORE THE NUMBERS. The crews are a few dozen small rows and arrive long before the
// season's play log, which the numbers need, and the number of rows and which side of the
// two-game bar each falls on are both known from the crews alone. So the table is drawn at its
// loaded size from the crews, with the figures ghosted, and nothing moves when they land.

/** Columns past the name, in order. `phone` keeps the ones a 351px row has room for. */
const COLS: { key: string; head: string; phone: boolean; ghost: string }[] = [
  { key: 'g', head: 'G', phone: true, ghost: '00' },
  { key: 'takes', head: 'Takes', phone: false, ghost: '0,000' },
  { key: 'cs', head: 'CS%', phone: true, ghost: '00.0' },
  { key: 'x', head: 'xCS%', phone: true, ghost: '00.0' },
  { key: 'above', head: 'Above', phone: false, ghost: '+00.0' },
  { key: 'pg', head: 'Per G', phone: true, ghost: '+0.0' },
  { key: 'runs', head: 'Runs', phone: false, ghost: '+0.0' },
  { key: 'k', head: 'K%', phone: false, ghost: '00.0' },
  { key: 'bb', head: 'BB%', phone: false, ghost: '00.0' },
  { key: 'rg', head: 'R/G', phone: false, ghost: '00.0' },
]

/** The By team table: the season's zone split by which team it was called on. */
const TEAM_COLS: { key: 'pitching' | 'batting' | 'net'; head: string; ghost: string }[] = [
  { key: 'pitching', head: 'Pitching', ghost: '+00.0' },
  { key: 'batting', head: 'Batting', ghost: '+00.0' },
  { key: 'net', head: 'Net runs', ghost: '+0.0' },
]
const teamCell = (key: (typeof TEAM_COLS)[number]['key'], f: TeamFavor): string =>
  fmtRunValue(key === 'net' ? f.net : f[key].aboveExpected)

const pct = (n: number, d: number) => (d > 0 ? (100 * n / d).toFixed(1) : '—')

function cell(key: string, l: UmpireLine): string {
  switch (key) {
    case 'g': return String(l.games)
    case 'takes': return l.takes.toLocaleString()
    case 'cs': return pct(l.called, l.takes)
    case 'x': return pct(l.expected, l.takes)
    case 'above': return fmtRunValue(l.aboveExpected)
    case 'pg': return fmtRunValue(l.games ? l.aboveExpected / l.games : null)
    case 'runs': return fmtRunValue(l.runImpact)
    case 'k': return pct(l.strikeouts, l.pa)
    case 'bb': return pct(l.walks, l.pa)
    case 'rg': return l.scoredGames ? (l.runs / l.scoredGames).toFixed(1) : '—'
    default: return '—'
  }
}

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
 *  padding is the card's, from `edgeRowsSx`, so the names sit under the card's title. */
const nameSx = { textAlign: 'left', width: '100%', maxWidth: 0 } as const
/** Each table runs its stripes and rules to the card's border (tableRows.ts). */
const scrollerSx = { overflowX: 'auto', ...edgeRowsSx(CARD_PAD_X) } as const

/** A row before the play log has answered: the umpire and their games, the rest ghosted. */
interface Shell { umpire: string; games: number }

export default function UmpiresView({ games, teams, scope }: {
  games: WpblGame[]
  teams: WpblTeam[]
  /** The bar's season slice: which games' takes are summed. */
  scope: SeasonScope
}) {
  const { season, cut, seasonGames } = useWpblSeason()
  const phone = usePhoneLayout()

  const [read, setRead] = useState(() => ({ season, plays: getCachedWpblAllRunValuePlays(season) }))
  const allPlays = read.season === season ? read.plays : null
  const plays = useMemo(() => (allPlays ? cut(allPlays) : null), [allPlays, cut])
  const [details, setDetails] = useState<WpblGameDetails[] | null>(() => getCachedWpblAllGameDetails())
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetchWpblAllGameDetails().then(d => { if (!cancelled) setDetails(d) })
    fetchWpblAllRunValuePlays(season)
      .then(p => { if (!cancelled) setRead({ season, plays: p }) })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true }
  }, [season])

  // Only the season on screen: a crew from another year names a game this season's plays do not
  // have, and would add its games to that umpire's count.
  const seasonIds = useMemo(() => new Set(seasonGames.map(g => g.id)), [seasonGames])
  const umps = useMemo(
    () => plateUmpireMap((details ?? []).filter(d => seasonIds.has(d.game_id))), [details, seasonIds])
  // The same pricing the Run value board does, so a run here is a run there. Scored over every
  // game, summed over the bar's slice (umpireSeason says why).
  const zone = useMemo(() => (plays ? umpireSeason(plays, games, umps, scope) : null), [plays, games, umps, scope])
  const lines = zone?.lines ?? null

  // The rows as the crews alone give them, for the table's shape while the plays are in flight.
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
  const favor = zone?.favor ?? null

  const loading = details == null || (lines == null && !failed)
  // Only umpires past the bar, and no list of the rest: one game is one night, not a zone, and a
  // row for it reads as a finding however it is labeled (owner, Dec 7, 2026).
  // A PHONE RANKS BY PER G. The lines come biggest total first (`umpireLines`), but a phone has no room
  // for Above, so that order read as a Per G column out of order: −7.0 over −5.2 (Dec 8, 2026 audit).
  const perGame = (l: UmpireLine) => l.aboveExpected / l.games
  const ranked = lines && phone
    ? [...lines].sort((a, b) => perGame(b) - perGame(a) || a.umpire.localeCompare(b.umpire))
    : lines
  const rows = ((ranked ?? shells) as (UmpireLine | Shell)[]).filter(r => r.games >= UMPIRE_MIN_GAMES)
  // Before the crews arrive there is nothing to size the table by; three rows hold its place.
  const ghostRows = details == null ? 3 : 0
  const cols = COLS.filter(c => !phone || c.phone)

  const row = (r: UmpireLine | Shell, i: number) => {
    const full = 'takes' in r ? r : null
    return (
      <Box component="tr" key={r.umpire} sx={rowStripe(i)}>
        <Box component="td" sx={{ ...tdSx, ...nameSx }}>
          <NameText name={r.umpire} component="span" sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, display: 'block' }} />
        </Box>
        {cols.map(c => (
          <Box component="td" key={c.key} sx={tdSx}>
            {c.key === 'g' ? r.games : full ? cell(c.key, full) : <TextGhost>{c.ghost}</TextGhost>}
          </Box>
        ))}
      </Box>
    )
  }

  return (
    <Box sx={{ maxWidth: BOARD_COLUMN, mx: 'auto', display: 'flex', flexDirection: 'column', gap: { xs: 1.5, sm: 2 } }}>
      <SectionCard title="Plate umpires"
        titleAdornment={<InfoDot text={[
          'Takes: balls and called strikes, the pitches the plate umpire called.',
          'CS%: called strikes per take. xCS%: the rate expected on the same pitches, from the count, the pitcher and the batter, measured on every other umpire\'s games.',
          'Above: called strikes minus expected. Positive is a larger zone. Per G: the same per game behind the plate.',
          'Runs: what those extra strikes cost hitters, priced by the count.',
          'K%, BB% and R/G: strikeouts and walks per plate appearance, and runs per game, in their games.',
          `Umpires with ${UMPIRE_MIN_GAMES} or more games behind the plate.`,
          'No pitch locations, so these measure how the zone played, not whether a call was right. Ball and strike codes are the official scorer\'s.',
        ]} />}>
        <Typography sx={{ ...SECTION_CAPTION_SX, mb: 1 }}>
          {'Crews via '}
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
                {rows.map(row)}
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
            <Box component="tbody" aria-busy={(favor == null && !failed) || undefined}>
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
                        {full ? teamCell(c.key, full) : failed ? '—' : <TextGhost>{c.ghost}</TextGhost>}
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
