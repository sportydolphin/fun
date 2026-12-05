import { useDark } from '../ui/useDark'
import { useEffect, useMemo, useState } from 'react'
import { edge } from '../ui/card'
import { Box, Typography } from '@mui/material'
import { computeStandings, fetchWpblAllLines, fetchWpblAllPitchPlays } from './api'
import { wpblAccent, wpblFullName, formatGameTime, relativeDayShort } from './constants'
import { TeamBadge, FOCUS_RING, CARD_BORDER, CARD_FILL, FormDots, WPBL_WIN as WIN, WPBL_LOSS as LOSS, hoverOnly } from './ui'
import { useWpblTeamLink } from './LinkContext'
import { fmtSigned } from './stats'
import HeadToHead from './HeadToHead'
import type { WpblTeam, WpblGame, WpblStandingRow, WpblBattingLine, WpblPitchingLine, WpblPitchPlay } from './types'
import { TeamSpecRadar, TeamSpecPlaceholder, TeamSpecRadarSkeleton } from './TeamSpecRadar'
import { teamSpecs, specLeagueGames, TEAM_SPEC_AXES, TEAM_SPEC_MIN_GAMES } from './derive/teamSpec'
import { TabTitle } from './PageHeading'
import { typePx } from '../ui/scale'
import { useWpblSeason } from './SeasonContext'
import { SeasonMenu } from './SeasonMenu'
import { TYPE_SCALE } from '../ui/card'

/**
 * The Teams tab's landing screen: one card per team, in standings order.
 *
 * Not four cards holding a badge, a name and an abbreviation: that is a menu, and a
 * near-duplicate of the Teams card on Home, so a whole nav slot would buy nothing you couldn't
 * get by scrolling. Everything below is derived from `teams` + `games`, both of which the
 * section already has in memory, so the cards cost no request.
 *
 * What each card says that the Standings table can't: the SHAPE of the record (five form
 * dots, where the table can only count them), and what's next. What it deliberately leaves
 * to the table: GB, L10 and the season run totals. Two views of four teams only justify
 * themselves if they answer different questions.
 */

/** Chronological order for a team's games: date, then wall-clock start so a doubleheader's
 *  two games don't swap. Mirrors the ordering `computeStandings` uses, kept local because
 *  this is a display concern: the standings derivation owns its own copy and should. */
function startMin(t: string | null | undefined): number {
  const m = /^(\d{1,2}):(\d{2})\s*(am|pm)$/i.exec((t ?? '').trim())
  if (!m) return 0
  let h = Number(m[1]) % 12
  if (/pm/i.test(m[3])) h += 12
  return h * 60 + Number(m[2])
}
const byStart = (a: WpblGame, b: WpblGame) =>
  a.game_date !== b.game_date ? (a.game_date < b.game_date ? -1 : 1) : startMin(a.start_time) - startMin(b.start_time)

/** What the card's footer is about: the game in progress if there is one, else the next
 *  one scheduled, else the last one played. Every team has one of the three from the moment
 *  the schedule exists, so the footer is never an empty row holding space. */
type Fixture =
  | { kind: 'live'; game: WpblGame; opp: WpblTeam | undefined; home: boolean }
  | { kind: 'next'; game: WpblGame; opp: WpblTeam | undefined; home: boolean }
  | { kind: 'last'; game: WpblGame; opp: WpblTeam | undefined; home: boolean; us: number; them: number }
  | null

function fixtureFor(teamId: string, games: WpblGame[], byId: Map<string, WpblTeam>): Fixture {
  const mine = games.filter(g => g.home_team_id === teamId || g.away_team_id === teamId).sort(byStart)
  const shape = (g: WpblGame) => {
    const home = g.home_team_id === teamId
    return { game: g, home, opp: byId.get(home ? g.away_team_id : g.home_team_id) }
  }
  const live = mine.find(g => g.status === 'live')
  if (live) return { kind: 'live', ...shape(live) }
  const next = mine.find(g => g.status === 'scheduled')
  if (next) return { kind: 'next', ...shape(next) }
  const played = mine.filter(g => g.status === 'final' && g.home_score != null && g.away_score != null)
  const last = played[played.length - 1]
  if (!last) return null
  const s = shape(last)
  return {
    kind: 'last', ...s,
    us: s.home ? last.home_score! : last.away_score!,
    them: s.home ? last.away_score! : last.home_score!,
  }
}

function FixtureLine({ fixture }: { fixture: Fixture }) {
  if (!fixture) {
    return <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.disabled' }}>Schedule to come</Typography>
  }
  const { kind, game, opp, home } = fixture
  const label = kind === 'live' ? 'Live' : kind === 'next' ? 'Next' : 'Last'
  const time = formatGameTime(game.game_date, game.start_time)
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6, minWidth: 0 }}>
      <Typography sx={{
        fontSize: TYPE_SCALE.caption, fontWeight: 800, textTransform: 'uppercase', letterSpacing: typePx(0.4),
        color: kind === 'live' ? LOSS : 'text.disabled', flexShrink: 0,
      }}>
        {label}
      </Typography>
      <Typography sx={{ fontSize: TYPE_SCALE.micro, color: 'text.disabled', flexShrink: 0 }}>{home ? 'vs' : '@'}</Typography>
      {opp && <TeamBadge team={opp} size={16} />}
      {/* The abbreviation as well as the badge. A 16px logo is a color, not an identifier:
          two of the four crests are a dark disc with a monogram at that size. */}
      {opp && (
        <Typography sx={{ fontSize: TYPE_SCALE.micro, fontWeight: 800, letterSpacing: typePx(0.2), color: 'text.secondary', flexShrink: 0 }}>
          {opp.abbr}
        </Typography>
      )}
      <Typography sx={{
        fontSize: TYPE_SCALE.meta, fontWeight: 600, color: 'text.secondary', minWidth: 0,
        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
        fontVariantNumeric: 'tabular-nums',
      }}>
        {fixture.kind === 'last'
          ? `${fixture.us > fixture.them ? 'W' : fixture.us < fixture.them ? 'L' : 'T'} ${fixture.us}–${fixture.them}`
          : `${relativeDayShort(game.game_date)}${time ? ` · ${time}` : ''}`}
      </Typography>
    </Box>
  )
}

function TeamCard({ row, rank, ranked, fixture, onOpen }: {
  row: WpblStandingRow
  rank: number
  /** False before the first result, when every team is 0–0 and a rank number would be
   *  inventing an order out of whatever the tiebreakers happened to do with zeroes. */
  ranked: boolean
  fixture: Fixture
  onOpen: () => void
}) {
  const teamLink = useWpblTeamLink()
  const isDark = useDark()
  const accent = wpblAccent(row.team.id, isDark)
  const gp = row.wins + row.losses
  const diff = row.runsFor - row.runsAgainst
  // .571, dropping the leading zero the way a batting line is written.
  const pct = gp > 0 ? row.pct.toFixed(3).replace(/^0\./, '.') : null
  const link = teamLink(row.team, onOpen)

  return (
    // A REAL ANCHOR, NOT A role="button" DIV. This is the only link on the page a crawler can
    // follow to a team, which is the hub that leads it to eighteen player pages. Same treatment,
    // same reasons, as every player name on the section: see the note at the top of
    // LinkContext.tsx.
    <Box {...link} sx={{
      ...FOCUS_RING,
      display: 'flex', flexDirection: 'column', gap: 0.9,
      p: 1.5, pl: 1.25, cursor: 'pointer',
      borderRadius: 2, border: '1px solid', borderColor: CARD_BORDER,
      // The team's color, permanently, rather than only on hover. Four cards of identical
      // chrome is what made the old grid read as a list of links. Hover still lifts the whole
      // hairline to the same color, so the two states are one idea at two strengths.
      borderLeft: '3px solid', borderLeftColor: accent,
      bgcolor: CARD_FILL,
      transition: 'border-color 0.15s',
      // On a phone a bare :hover latches on tap, so the card a reader opened stayed ringed in
      // its team color behind them, reading as selected rather than as opened.
      ...hoverOnly({ borderColor: edge(accent) }),
    }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
        {ranked && (
          <Typography sx={{
            width: '0.875rem', flexShrink: 0, textAlign: 'center',
            fontSize: TYPE_SCALE.body, fontWeight: 800, color: 'text.disabled', fontVariantNumeric: 'tabular-nums',
          }}>
            {rank}
          </Typography>
        )}
        <TeamBadge team={row.team} size={38} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{
            fontSize: TYPE_SCALE.title, fontWeight: 700, lineHeight: 1.2,
            // Wraps rather than ending in an ellipsis: on a 375px phone at Large text "San
            // Francisco Firebells" was 4px too wide and read "San Francisco Fireb…". A team's
            // name is never cut, any more than a player's; balanced so it breaks between words.
            textWrap: 'balance',
          }}>
            {wpblFullName(row.team)}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mt: 0.4, minWidth: 0 }}>
            <FormDots recent={row.recent} />
            {/* Only once it's longer than the dot strip can show. Below three it's a fact the
                dots already carry; at three and up it's the headline about the team. */}
            {row.streak && row.streak.count >= 3 && (
              <Typography sx={{
                fontSize: TYPE_SCALE.micro, fontWeight: 800, fontVariantNumeric: 'tabular-nums',
                color: row.streak.type === 'W' ? WIN : LOSS,
              }}>
                {row.streak.type}{row.streak.count}
              </Typography>
            )}
            {gp === 0 && (
              <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.disabled' }}>Yet to play</Typography>
            )}
          </Box>
        </Box>
        <Box sx={{ flexShrink: 0, textAlign: 'right' }}>
          <Typography sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 800, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
            {row.wins}–{row.losses}
          </Typography>
          {pct && (
            <Typography sx={{ fontSize: TYPE_SCALE.micro, fontWeight: 600, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
              {pct}
            </Typography>
          )}
        </Box>
      </Box>

      <Box sx={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1,
        pt: 0.85, borderTop: '1px solid', borderColor: 'divider', minWidth: 0,
      }}>
        <FixtureLine fixture={fixture} />
        {gp > 0 && (
          <Typography sx={{
            fontSize: TYPE_SCALE.meta, fontWeight: 700, flexShrink: 0, fontVariantNumeric: 'tabular-nums',
            color: diff > 0 ? WIN : diff < 0 ? LOSS : 'text.secondary',
          }}>
            {fmtSigned(diff)}
            <Box component="span" sx={{ ml: 0.5, fontWeight: 700, fontSize: TYPE_SCALE.caption, letterSpacing: typePx(0.3), color: 'text.disabled' }}>DIFF</Box>
          </Typography>
        )}
      </Box>
    </Box>
  )
}

export default function TeamsGrid({ teams, games: allGames, onSelect }: {
  teams: WpblTeam[]
  games: WpblGame[]
  onSelect: (t: WpblTeam) => void
}) {
  // One year: the records, the fixtures, the spec chart and head to head all read that season.
  const { season, cut, seasonGames: games } = useWpblSeason(allGames)
  const rows = useMemo(() => computeStandings(teams, games), [teams, games])
  const byId = useMemo(() => new Map(teams.map(t => [t.id, t])), [teams])
  const fixtures = useMemo(
    () => new Map(teams.map(t => [t.id, fixtureFor(t.id, games, byId)])),
    [teams, games, byId])
  const ranked = rows.some(r => r.wins + r.losses > 0)
  const isDark = useDark()

  // The spec chart needs league-wide box-score lines AND every plate appearance's pitch
  // sequence, neither of which this page reads for anything else. Both fetches are cached and
  // deduped, and the section warms the lines on open, so in practice the first resolves from
  // memory. Nothing else on the page waits for either: the card renders when they arrive and
  // the four team cards above never blink.
  //
  // BOTH, OR NOTHING. `teamSpecs` takes the plays as a required argument because Contact is
  // whiff rate; a chart drawn from the lines alone would be five axes and a lie.
  const [lines, setLines] = useState<{ batting: WpblBattingLine[]; pitching: WpblPitchingLine[] } | null>(null)
  // The year on screen's plays, held with the year they were read for, so a year picked from the
  // menu reads that year rather than cutting the last one's to nothing.
  const [pitchRead, setPitchRead] = useState<{ season: number | null; plays: WpblPitchPlay[] } | null>(null)
  const pitchPlays = pitchRead && pitchRead.season === season ? pitchRead.plays : null
  useEffect(() => {
    let cancelled = false
    fetchWpblAllLines().then(l => { if (!cancelled) setLines(l) }).catch(() => { /* empty card */ })
    return () => { cancelled = true }
  }, [])
  useEffect(() => {
    let cancelled = false
    fetchWpblAllPitchPlays(season).then(plays => { if (!cancelled) setPitchRead({ season, plays }) }).catch(() => { /* empty card */ })
    return () => { cancelled = true }
  }, [season])
  const teamIds = useMemo(() => teams.map(t => t.id), [teams])
  const specs = useMemo(
    () => lines && pitchPlays ? teamSpecs(teamIds, cut(lines.batting), cut(lines.pitching), games, cut(pitchPlays)) : null,
    [lines, pitchPlays, teamIds, games, cut])
  const specGames = useMemo(() => specLeagueGames(teamIds, games), [teamIds, games])
  // WHETHER THE CHART IS COMING, decided from the schedule alone, which is here before either
  // fetch. `teamSpecs` draws nothing until every team has TEAM_SPEC_MIN_GAMES, and that count is
  // `specGames`, so a qualifying league means the chart will land and its box is drawn now, gray,
  // at the chart's own size. The card used to hold a one-line "Loading." here and then grow 210px
  // under the reader when the chart arrived.
  const chartComing = specGames >= TEAM_SPEC_MIN_GAMES
  const chartPending = chartComing && (lines == null || pitchPlays == null)

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* The page's one <h1>: /wpbl/teams. A selected team renders TeamPage instead, which
          carries the team name as its own heading. */}
      <TabTitle>WPBL Teams</TabTitle>
      <SeasonMenu label="season" />
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5 }}>
        {rows.map((r, i) => (
          <TeamCard
            key={r.team.id}
            row={r}
            rank={i + 1}
            ranked={ranked}
            fixture={fixtures.get(r.team.id) ?? null}
            onOpen={() => onSelect(r.team)}
          />
        ))}
      </Box>
      {/* All four overlaid, which is the one place in the section they can be. A team's own
      page draws its shape alone, because there is a subject there; here there is not, and
      the comparison IS the page. Sits with Head to head rather than above the cards: both
      answer "how do these four differ", while the cards answer "who is who". */}
      {ranked && (
        <Box sx={{ border: '1px solid', borderColor: CARD_BORDER, borderRadius: 2, p: 1.5 }}>
          <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 800, mb: 0.25 }}>Team profiles</Typography>
          <Typography sx={{ fontSize: TYPE_SCALE.micro, color: 'text.disabled', mb: 1 }}>
            {specs || chartPending ? `vs league average · ${specs?.minGames ?? specGames} games` : 'Six traits'}
          </Typography>
          {specs || chartPending ? (
            <>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, mb: 0.5 }}>
                {rows.map(r => (
                  <Box key={r.team.id} sx={{ display: 'flex', alignItems: 'center', gap: 0.6 }}>
                    <Box sx={{ width: 10, height: 10, borderRadius: '2px', bgcolor: wpblAccent(r.team.id, isDark), flexShrink: 0 }} />
                    <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary' }}>{r.team.name}</Typography>
                  </Box>
                ))}
              </Box>
              {specs ? <TeamSpecRadar specs={specs} teams={teams} radius={110} /> : <TeamSpecRadarSkeleton radius={110} />}
              <Typography sx={{ fontSize: TYPE_SCALE.micro, color: 'text.disabled', mt: 0.5 }}>
                {TEAM_SPEC_AXES.map(a => `${a.label}: ${a.stat}`).join(' · ')}
              </Typography>
            </>
          ) : (
            <TeamSpecPlaceholder minGames={specGames} ready={lines != null} />
          )}
        </Box>
      )}

      {/* Only once there is a result to show. Before the first game it is sixteen dots, which
          is a worse answer than not asking the question. */}
      {ranked && <HeadToHead rows={rows} games={games} onSelect={onSelect} />}
    </Box>
  )
}
