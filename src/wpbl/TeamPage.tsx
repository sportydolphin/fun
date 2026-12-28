import { useDark } from '../ui/useDark'
import { useEffect, useMemo, useState } from 'react'
import { edge } from '../ui/card'
import { Box, Typography, Skeleton, useMediaQuery } from '@mui/material'
import { ChevronLeft, GridViewRounded } from '@mui/icons-material'
import { fetchWpblRoster, fetchWpblAllPlayers, fetchWpblAllLines, fetchWpblAllFielding, getCachedWpblAllFielding, fetchWpblPlayerSeasons, getCachedWpblPlayerSeasons, fetchWpblLineupHistory, fetchWpblPitchingUsage, fetchWpblAllPitchPlays, computeStandings, getCachedWpblRoster, getCachedWpblLineupHistory, getCachedWpblPitchingUsage } from './api'
import { wpblAccent, wpblFullName, formatGameTime, positionRank } from './constants'
import { buildPositionIndex, displayPositionFromIndex, leadsWithPitching } from './positions'
import { buildBracket } from './derive/bracket'
import { isPostseasonGame } from './season'
import type { GridGameInfo } from './GameGrid'
import { SectionCard, SectionLabel, CardLink, TeamBadge, PlayerPortrait, FittedName, ModalShell, pressable, FOCUS_RING, CARD_BORDER, CARD_FILL, INNER_BORDER, TAPPABLE, hoverOnly } from './ui'
import { teamDer, teamRecords } from './derive/teamValue'
import { storedTeamWar } from './derive/playerSeasons'
import { fmtPythWl, signed } from './stats/columns'
import {
  aggregateBatting, aggregatePitching, sumBatting, sumPitching, sumFielding, fmtRate, fmtTwo,
  wpblQualifiers, plateAppearances,
  type WpblBattingTotals, type WpblPitchingTotals,
} from './stats'
import { outsToIp } from './constants'
import { useEraBasis } from './EraBasisContext'
import { TeamSpecRadar, TeamSpecReadout, TeamSpecDetail, TeamSpecPlaceholder, TeamSpecSkeleton } from './TeamSpecRadar'
import { TEAM_SPEC_MIN_GAMES, teamSpecs, specLeagueGames, formatSpecStat, TEAM_SPEC_AXES, type TeamSpecKey } from './derive/teamSpec'
import { useWpblPlayerLink, useWpblGameLink } from './LinkContext'
import { headToHead as headToHeadGrid } from './derive/matchups'
import { useWpblHeadingTag } from './PageHeading'
import { wpblSeriesPath } from './routes'
import { linkTo, UNSTYLED_LINK } from '../nav'
import LineupHistory from './LineupHistory'
import PitchingUsage from './PitchingUsage'
import type { WpblTeam, WpblPlayer, WpblGame, WpblBattingLine, WpblPitchingLine, WpblFieldingLine, WpblLineupHistoryRow, WpblPitchingUsageRow, WpblPitchPlay } from './types'
import { typePx } from '../ui/scale'
import { useWpblSeason } from './SeasonContext'
import { SeasonMenu } from './SeasonMenu'
import { sectionAnchorId, useSectionScroll } from '../lib/sectionScroll'
import { ICON_SIZE, TYPE_SCALE, TextGhost } from '../ui/card'
import { chromePx } from '../ui/scale'
import { ordinal } from '../lib/format'
import { PickTarget } from '../ui/pickMorph'
import { TeamVideos } from './Watch'
import { NewsAboutSlot } from './news/NewsAboutSlot'
import CalendarButton from './CalendarSheet'

// A team's page: header + record, results, season batting/pitching totals, top hitters /
// pitchers, and a roster with inline stats. Self-contained: fetches its own roster + box-score
// lines (league-wide, then filtered to this team; cheap for a four-team league) and derives
// everything.

// Pitcher position codes: P, SP, RP, and the handed variants RHP / LHP. No fielding
// position ends in "P", so a trailing P is a reliable pitcher marker.
const isPitcherPos = (pos: string | null | undefined) => /P$/i.test((pos ?? '').trim())

// Width of the result/kickoff column in the Results card. One number so the W/L letter, the
// score and the scheduled time all land on the same axis.
// 4.5rem (72px at the default root size): a text column, so it follows the type. See the
// three kinds of fixed size in ROADMAP-WPBL item 0, phase 2.
const SCORE_COL_W = '4.5rem'

/** A postseason game's round, short: it shares a Results row with the opponent's name, which
 *  "Championship" cut to "Que…" at a desktop's two-column width, and sits over a 2.75rem grid column.
 *  "Title", not "Final": the tag sits beside W/L and the score, where every scoreboard prints
 *  "Final" for a finished game, so five championship games read as five ordinary finals. */
const ROUND_SHORT = { championship: 'Title', semifinal: 'Semi', postseason: 'Post' } as const

/**
 * The roster's grid: one column, or two once the card can give each a whole row.
 *
 * A CONTAINER QUERY IN REM, NOT A VIEWPORT QUERY IN PX. A row is a position, a face, a name and
 * three numbers, nearly all of it type, so the room a row needs grows with the reader's text size
 * while the viewport does not. Split at a fixed 900px, Large text on a desktop left each column
 * too narrow for "J. Leguizamon" even at its last stage, and six names ended in an ellipsis. 42rem
 * is two rows of about 20.5rem ("J. Leguizamon", measured) and the gap between them, so it moves with the type.
 */
const ROSTER_GRID_SX = {
  display: 'grid',
  // Without an explicit width the grid sizes to its content and leaves the right of the card
  // empty instead of splitting it in two.
  width: '100%',
  gridTemplateColumns: '1fr',
  columnGap: 2.5,
  // Grid items default to min-width:auto, so a row refuses to shrink below its content and
  // overflows its track; the name's own minWidth:0 doesn't help, because the constraint is on
  // the row, not on the text inside it.
  '& > *': { minWidth: 0 },
  '& > :first-of-type': { borderTop: 'none' },
  '@container roster (min-width: 42rem)': {
    // minmax(0, 1fr), not 1fr: a bare 1fr floors at the track's min-content width, so a long
    // name widens its own column and the two end up uneven.
    gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
    // The first row of the SECOND column has no rule above it either.
    '& > :nth-of-type(2)': { borderTop: 'none' },
  },
} as const

// A block of centered stat tiles (value over a small caps label), laid out on a fixed
// four-column grid.
//
// Not a wrapping flex row of `flex: 1 1 0` tiles: once that wraps, the trailing tiles each take
// an equal share of the LAST row's width instead of sitting under the columns above, so eight
// stats render as five across the top and three at different offsets beneath. A grid pins the
// columns, so every tile lines up with the one above it however many there are.
//
// Four columns is also the honest grouping for these stats: the four slash-line rates read
// as one row, the four counting stats as another.
function StatTiles({ items, ghost }: { items: { label: string; value: string }[]; ghost?: boolean }) {
  return (
    <Box sx={{
      display: 'grid',
      gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
      columnGap: 1,
      rowGap: 1.5,
    }}>
      {items.map(it => (
        <Box key={it.label} sx={{ textAlign: 'center', minWidth: 0 }}>
          <Typography sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 800, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>{ghost ? <TextGhost>{it.value}</TextGhost> : it.value}</Typography>
          <Typography sx={{ fontSize: TYPE_SCALE.caption, fontWeight: 700, textTransform: 'uppercase', letterSpacing: typePx(0.4), color: 'text.disabled' }}>{it.label}</Typography>
        </Box>
      ))}
    </Box>
  )
}

/** Rows the Results card shows, and the size the card is drawn to fill. */
export const SCHEDULE_WINDOW = 6
/** Preferred split of that window: the last four results and the next two games. */
const RECENT_DONE = 4
const NEXT_UP = 2

/**
 * The Results card's window: the last few results and the next couple of games, in order.
 *
 * A PREFERENCE, NOT A PAIR OF CAPS, and that is the whole point of it being a function. Two
 * independent slices (four results, two fixtures) give six rows only while both ends of the
 * season have games in them, and for most of the year one end does not: nothing is played before
 * the opener and nothing is scheduled after the last game, so the card would draw four rows and
 * two of nothing, in a card that shares a stretched grid row with Team stats, whose height is
 * fixed by its tiles.
 *
 * So the window is topped up from whichever side can pay, results first, since a game that
 * happened outranks one that has not. Both lists are expected in chronological order and come
 * back that way.
 */
export function scheduleWindow<T>(played: T[], upcoming: T[]): T[] {
  const wantDone = Math.min(RECENT_DONE, played.length)
  const wantUp = Math.min(NEXT_UP, upcoming.length)
  const done = Math.min(played.length, wantDone + Math.max(0, SCHEDULE_WINDOW - wantDone - wantUp))
  const up = Math.min(upcoming.length, wantUp + Math.max(0, SCHEDULE_WINDOW - done - wantUp))
  return [...played.slice(played.length - done), ...upcoming.slice(0, up)]
}

// One game in the Results card and in the full-schedule modal, which is why it lives out
// here rather than inline: the two must not drift apart.
function ScheduleRow({ game, teamId, teamById, onOpenGame, tag }: {
  game: WpblGame
  /** The round, on a postseason game. Without it the final series read as five more meetings of
   *  a regular season the record above says ended at fifteen games. */
  tag?: string
  teamId: string
  teamById: Map<string, WpblTeam>
  onOpenGame: (g: WpblGame) => void
}) {
  const gameLink = useWpblGameLink()
  const home = game.home_team_id === teamId
  const opp = teamById.get(home ? game.away_team_id : game.home_team_id)
  const us = home ? game.home_score : game.away_score
  const them = home ? game.away_score : game.home_score
  const final = game.status === 'final' && us != null && them != null
  const live = game.status === 'live'
  const win = final && (us as number) > (them as number)
  const loss = final && (us as number) < (them as number)
  return (
    <Box {...gameLink(game, onOpenGame)} sx={{
      display: 'flex', alignItems: 'center', gap: 1, py: 0.85, cursor: 'pointer',
      borderTop: '1px solid', borderColor: 'divider', '&:first-of-type': { borderTop: 'none' },
      borderRadius: 1, ...TAPPABLE, ...FOCUS_RING,
    }}>
      <Typography sx={{ width: '2.875rem', fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.disabled', flexShrink: 0 }}>
        {new Date(`${game.game_date}T00:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })}
      </Typography>
      <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.disabled', width: '1rem', flexShrink: 0 }}>{home ? 'vs' : '@'}</Typography>
      {opp && <TeamBadge team={opp} size={22} />}
      <Typography sx={{ flex: 1, minWidth: 0, fontSize: TYPE_SCALE.body, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {opp ? opp.name : '—'}
      </Typography>
      {tag && (
        <Typography sx={{ fontSize: TYPE_SCALE.caption, fontWeight: 800, textTransform: 'uppercase', letterSpacing: typePx(0.4), color: 'text.secondary', flexShrink: 0 }}>
          {tag}
        </Typography>
      )}
      {/* Fixed widths, not intrinsic ones. The score column varies between three and five
          characters ("1–6" vs "6–11"), and with the group simply right-aligned that difference
          would push the W/L letter left on every wider score, so the column of W's and L's would
          wobble down the card. Pinning the box keeps that letter on one axis, and the same total
          width on scheduled rows lines the kickoff times up with the scores above. */}
      {final ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexShrink: 0, width: SCORE_COL_W }}>
          <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 800, width: '0.875rem', textAlign: 'center', flexShrink: 0, color: win ? 'success.main' : loss ? 'error.main' : 'text.secondary' }}>
            {win ? 'W' : loss ? 'L' : 'T'}
          </Typography>
          <Typography sx={{ flex: 1, fontSize: TYPE_SCALE.body, fontWeight: 700, fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>{us}–{them}</Typography>
        </Box>
      ) : (
        <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: live ? 'error.main' : 'text.secondary', flexShrink: 0, width: SCORE_COL_W, textAlign: 'right' }}>
          {live ? '● Live' : formatGameTime(game.game_date, game.start_time) || 'TBD'}
        </Typography>
      )}
    </Box>
  )
}

// One "top N by stat" mini-list within the leaders card.
function LeaderList({ label, note, rows, accent, teamId, onOpenPlayer }: {
  label: string
  /** The team the lists are built from. The portrait rings in it, not the roster's club: a player
   *  traded since played these games here, and the roster's `team_id` is where they are now. */
  teamId: string
  /** The qualifying bar, on the lists that have one. Only the RATE stats do, so this appears
   *  beside OPS and ERA and not beside home runs: a reader who cannot find a .900 hitter on
   *  this board deserves to be told why rather than left to think the page is wrong. */
  note?: string
  rows: { player: WpblPlayer; value: string; rank: number }[]
  accent: string
  onOpenPlayer: (p: WpblPlayer) => void
}) {
  const playerLink = useWpblPlayerLink()
  if (rows.length === 0) return null
  return (
    <Box sx={{ mb: 1.25, '&:last-of-type': { mb: 0 } }}>
      <Typography sx={{ fontSize: TYPE_SCALE.caption, fontWeight: 800, textTransform: 'uppercase', letterSpacing: typePx(0.8), color: 'text.disabled', mb: 0.4 }}>
        {label}
        {note && <Box component="span" sx={{ ml: 0.75, fontWeight: 600, letterSpacing: typePx(0.3), textTransform: 'none' }}>{note}</Box>}
      </Typography>
      {rows.map(r => (
        <Box key={r.player.id} {...playerLink(r.player, onOpenPlayer)} sx={{
          display: 'flex', alignItems: 'center', gap: 0.75, py: 0.4, cursor: 'pointer',
          borderRadius: 1, ...TAPPABLE, ...FOCUS_RING,
        }}>
          <Typography sx={{ width: '0.875rem', fontSize: TYPE_SCALE.meta, fontWeight: 800, color: r.rank === 1 ? accent : 'text.disabled' }}>{r.rank}</Typography>
          <PlayerPortrait name={r.player.name} teamId={teamId} size={20} />
          <FittedName name={r.player.name} wrapperSx={{ flex: 1, minWidth: 0 }} sx={{ fontSize: TYPE_SCALE.body, fontWeight: r.rank === 1 ? 700 : 600 }} />
          <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 800, fontVariantNumeric: 'tabular-nums', minWidth: '2.5rem', textAlign: 'right' }}>{r.value}</Typography>
        </Box>
      ))}
    </Box>
  )
}

/** A leader list before the lines arrive: the label, then three rows the shape of real ones. */
function LeaderListGhost({ label }: { label: string }) {
  return (
    <Box sx={{ mb: 1.25, '&:last-of-type': { mb: 0 } }} aria-hidden>
      <Typography sx={{ fontSize: TYPE_SCALE.caption, fontWeight: 800, textTransform: 'uppercase', letterSpacing: typePx(0.8), color: 'text.disabled', mb: 0.4 }}>
        {label}
      </Typography>
      {[1, 2, 3].map(i => (
        <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 0.75, py: 0.4 }}>
          <Typography sx={{ width: '0.875rem', fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'text.disabled' }}>{i}</Typography>
          <Skeleton variant="circular" width={chromePx(20)} height={chromePx(20)} sx={{ flexShrink: 0 }} />
          <Typography sx={{ flex: 1, minWidth: 0, fontSize: TYPE_SCALE.body, fontWeight: 600 }}><TextGhost>Firstname Last</TextGhost></Typography>
          <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 800, minWidth: '2.5rem', textAlign: 'right' }}><TextGhost>.000</TextGhost></Typography>
        </Box>
      ))}
    </Box>
  )
}

// ─── Sticky header ──────────────────────────────────────────────────────────────

/** Vertical padding inside the pinned bar. Small on purpose: it is on screen for the whole
 *  page, and this page is thousands of pixels tall on a phone. */
const BAR_PAD_Y = 0.75

/**
 * The four-team switcher, and the thing that answers "whose page is this?" once the name
 * at the top has scrolled a roster's length away.
 *
 * Order is the league's, NOT the standings'. A control that reshuffles itself as results
 * land is a mis-tap generator: the team that was third from the left this morning is third
 * from the left tonight, whatever happened last night. (The active pill is wider than a bare
 * badge, so its neighbors do shift a little as you move along the rail. But the sequence
 * never changes, which is the half that matters for finding a team without looking.)
 *
 * The active team is the only one that spells itself out (badge, abbreviation and record)
 * because that is the orientation cue; the other three are badges alone, which is all a
 * destination needs and what keeps the whole bar inside a phone's width.
 */
function TeamRail({ teams, current, record, onSelect, onBack, onAllTeams }: {
  teams: WpblTeam[]
  current: WpblTeam
  /** The active team's record ("4–3"), or null before the first game. */
  record: string | null
  onSelect?: (t: WpblTeam) => void
  onBack: () => void
  onAllTeams?: () => void
}) {
  const isDark = useDark()
  const accent = wpblAccent(current.id, isDark)

  const iconBtn = {
    ...FOCUS_RING,
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    width: 32, height: 32, flexShrink: 0, borderRadius: '50%', cursor: 'pointer',
    color: 'text.secondary',
    ...hoverOnly({ bgcolor: 'action.hover', color: 'text.primary' }),
  }

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
      <Box {...pressable(onBack)} aria-label="Back" sx={iconBtn}>
        <ChevronLeft sx={{ fontSize: ICON_SIZE.md}} />
      </Box>

      <Box role="group" aria-label="Teams" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flex: 1, minWidth: 0 }}>
        {teams.map(t => {
          const active = t.id === current.id
          if (active) {
            return (
              <Box key={t.id} aria-current="page" sx={{
                display: 'flex', alignItems: 'center', gap: 0.6, minWidth: 0,
                pl: 0.5, pr: 1, py: 0.4, borderRadius: 999,
                border: '1px solid', borderColor: edge(accent),
                // A wash of the team's color rather than the color itself: a solid fill
                // needs a per-team contrast check for the text on top of it (seven of the
                // eight team/theme pairs fail AA against white), and the border already
                // carries the identity.
                bgcolor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)',
              }}>
                <TeamBadge team={t} size={22} />
                <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 800, letterSpacing: typePx(0.3), color: accent }}>{t.abbr}</Typography>
                {record && (
                  <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                    {record}
                  </Typography>
                )}
              </Box>
            )
          }
          return (
            <Box
              key={t.id}
              {...pressable(onSelect ? () => onSelect(t) : undefined)}
              aria-label={wpblFullName(t)}
              sx={{
                ...FOCUS_RING,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: 34, height: 34, flexShrink: 0, borderRadius: '50%',
                cursor: onSelect ? 'pointer' : 'default',
                // Dimmed so the active pill wins the row at a glance; full strength on touch
                // or hover, which is also the only feedback a bare badge can give.
                opacity: 0.55, transition: 'opacity 0.15s, background-color 0.15s',
                ...hoverOnly({ opacity: 1, bgcolor: 'action.hover' }),
              }}
            >
              <TeamBadge team={t} size={26} />
            </Box>
          )
        })}
      </Box>

      {onAllTeams && (
        <Box {...pressable(onAllTeams)} aria-label="All teams" sx={iconBtn}>
          <GridViewRounded sx={{ fontSize: ICON_SIZE.md}} />
        </Box>
      )}
    </Box>
  )
}

export default function TeamPage({ team, teams, games: allGames, onBack, onAllTeams, onSelectTeam, onOpenGame, onOpenPlayer, onOpenStats }: {
  team: WpblTeam
  teams: WpblTeam[]
  games: WpblGame[]
  onBack: () => void
  /** Switch to another team from the pinned rail. Optional so the page still renders
   *  standalone; without it the rail is a read-only "you are here" strip. */
  onSelectTeam?: (t: WpblTeam) => void
  /** Up to the four-team grid. Distinct from `onBack`, which returns to wherever this page
   *  was opened from, often the Stats table, which is not "up". */
  onAllTeams?: () => void
  onOpenGame: (g: WpblGame) => void
  onOpenPlayer: (p: WpblPlayer) => void
  /** Jump to the Stats tab on a particular board. Optional so the page still renders
   *  standalone; the two links simply don't appear without it. */
  onOpenStats?: (group: 'hitting' | 'pitching', sortKey?: string,
                 opts?: { mode?: 'players' | 'teams'; teamId?: string | null; qualified?: boolean }) => void
}) {
  // "Firebells roster" in the search lands here scrolled to the roster.
  useSectionScroll()
  const isDark = useDark()
  const accent = wpblAccent(team.id, isDark)
  const playerLink = useWpblPlayerLink()
  const headingTag = useWpblHeadingTag()
  const { fmtEra, fmtK, kLabel, scale: scaleK } = useEraBasis()
  const teamById = useMemo(() => new Map(teams.map(t => [t.id, t])), [teams])
  // ONE SEASON. The league reads below hold every year, so each is cut to the one on screen, and
  // `games` from here down is that year's schedule: the record, the results, the leaders.
  const { season, current, cut, seasonGames: games } = useWpblSeason(allGames)
  const pastSeason = season != null && season !== current


  const [roster, setRoster] = useState<WpblPlayer[] | null>(null)
  // Everyone in the league, which is a different list from the roster and needed beside it.
  // A player traded away still batted for this team before the trade: those lines are in
  // `lines` (they carry the team the player played that game FOR), but the player is on somebody
  // else's roster now, and every helper below that resolves a line back to a person does it
  // through a player list. Hand those the roster and those games disappear from this page's
  // leaders and the name from its lineup grid, which reads as a hole in the data rather than as
  // a trade. The roster list itself still uses `roster`: they do not play here any more.
  const [league, setLeague] = useState<WpblPlayer[]>([])
  // The same fetch, UNFILTERED. The spec chart is a comparison against the league average, so a
  // team's own lines cannot answer it: handed those, every axis reads 50 and the chart looks
  // finished. `fetchWpblAllLines` is league-wide and cached, so this costs nothing extra.
  const [leagueLines, setAllLines] = useState<{ batting: WpblBattingLine[]; pitching: WpblPitchingLine[] } | null>(null)
  const allLines = useMemo(
    () => leagueLines && { batting: cut(leagueLines.batting), pitching: cut(leagueLines.pitching) },
    [leagueLines, cut])
  // League-wide too, and NOT cleared between teams for the same reason `allLines` is not: see
  // the note in the effect below.
  // The year on screen's plays, held with the year they were read for: a team tapped on the rail
  // keeps them (they are league-wide), a year picked from the menu reads that year.
  const [pitchRead, setPitchRead] = useState<{ season: number | null; plays: WpblPitchPlay[] } | null>(null)
  const leaguePitchPlays = pitchRead && pitchRead.season === season ? pitchRead.plays : null
  const pitchPlays = useMemo(() => leaguePitchPlays && cut(leaguePitchPlays), [leaguePitchPlays, cut])
  // DERIVED, NOT FETCHED. This is `allLines` with one team picked out of it. As state written
  // inside the same `.then` as everything else, a team whose box scores were already in memory
  // would still wait on the slowest read in that batch before anything below could render.
  // Nothing about it needs the network once the league's lines are in hand.
  const lines = useMemo(() => allLines ? {
    batting: allLines.batting.filter(x => x.team_id === team.id),
    pitching: allLines.pitching.filter(x => x.team_id === team.id),
  } : null, [allLines, team.id])
  // Where each player has actually been playing. The roster's own labels go stale as a season
  // goes on, and a team list that says "C" beside someone who has played third all year is
  // wrong in the one place a reader goes to learn the shape of the team.
  const positionIndex = useMemo(() => buildPositionIndex(lines?.batting ?? [], games), [lines, games])
  // Sorted by the position we are going to SHOW, not the one on file, or the list reads as
  // unsorted the moment a label is overridden.
  // A PAST SEASON'S ROSTER IS WHO PLAYED, not who is signed now: the team's current roster under
  // "2026" would list this year's signings beside last year's numbers. Taken from the lines, which
  // carry the team each game was played for, so a player traded away since is still listed here.
  const seasonRoster = useMemo(() => {
    if (!pastSeason) return roster
    if (!roster || !lines) return null
    const ids = new Set([...lines.batting, ...lines.pitching].map(l => l.player_id))
    return league.filter(p => ids.has(p.id))
  }, [pastSeason, roster, lines, league])
  const sortedRoster = useMemo(() => seasonRoster && [...seasonRoster].sort((a, b) =>
    positionRank(displayPositionFromIndex(a, positionIndex).label)
      - positionRank(displayPositionFromIndex(b, positionIndex).label)
    || a.name.localeCompare(b.name)), [seasonRoster, positionIndex])
  const [allLineups, setLineups] = useState<WpblLineupHistoryRow[]>([])
  const [allUsage, setUsage] = useState<WpblPitchingUsageRow[]>([])
  const lineups = useMemo(() => cut(allLineups), [allLineups, cut])
  const usage = useMemo(() => cut(allUsage), [allUsage, cut])
  const [scheduleOpen, setScheduleOpen] = useState(false)

  // ─── Switching teams, without the spinner ──────────────────────────────────
  //
  // The team rail is four buttons whose whole purpose is to be tapped back and forth, so the
  // three per-team reads are cached (see keyedCache in api/core.ts) and this repaints from that
  // cache, rather than clearing to null and waiting on the network, which would make the second
  // visit to a team spin exactly as long as the first.
  //
  // DURING RENDER, NOT IN AN EFFECT. An effect runs after the browser has painted, so seeding
  // there still shows one frame of something wrong: either the empty state (a flash of spinner)
  // or, worse, the previous team's roster under the new team's name. Setting state during
  // render while a prop has changed is the documented way to do this; React discards the pass
  // and re-renders before anything reaches the screen. Cache miss puts us back to null, which
  // is the spinner, which is correct for a team nobody has opened yet.
  const [shownTeam, setShownTeam] = useState(team.id)
  if (shownTeam !== team.id) {
    setShownTeam(team.id)
    setRoster(getCachedWpblRoster(team.id))
    setLineups(getCachedWpblLineupHistory(team.id) ?? [])
    setUsage(getCachedWpblPitchingUsage(team.id) ?? [])
  }

  useEffect(() => {
    let cancelled = false
    // NOTHING IS CLEARED HERE. `allLines`, `league` and `pitchPlays` are league-wide, so they
    // are the same objects for every club: clearing them would blank the spec chart to
    // "Loading." and back on every tap of the rail, and that switch is the one moment the chart
    // is most worth watching, since the shape is supposed to morph from one team to the next.
    // This team's own three were already re-seeded from the cache during render above; the
    // reads below revalidate behind whatever is on screen rather than replacing it with a gap.
    Promise.all([
      fetchWpblRoster(team.id), fetchWpblAllPlayers(), fetchWpblAllLines(),
      fetchWpblLineupHistory(team.id), fetchWpblPitchingUsage(team.id),
    ]).then(([r, all, l, lh, pu]) => {
      if (cancelled) return
      setLineups(lh); setUsage(pu)
      setRoster(r); setLeague(all); setAllLines(l)
    })
    return () => { cancelled = true }
  }, [team.id])
  // League-wide and cached like the lines: the errors behind DER, and the stored seasons that hold
  // each team's WAR (the engine needs the play log, which this page never reads).
  // 'failed' rather than an empty list, which would read as a team that never made an error.
  const [allFielding, setAllFielding] = useState<WpblFieldingLine[] | 'failed' | null>(() => getCachedWpblAllFielding())
  useEffect(() => {
    let cancelled = false
    fetchWpblAllFielding().then(f => { if (!cancelled) setAllFielding(f) }).catch(() => { if (!cancelled) setAllFielding('failed') })
    return () => { cancelled = true }
  }, [])
  const [storedRead, setStoredRead] = useState<{ season: number; war: ReturnType<typeof storedTeamWar> } | null>(() => {
    const read = season != null ? getCachedWpblPlayerSeasons(season) : null
    return read && season != null ? { season, war: read.current ? storedTeamWar(read.rows) : null } : null
  })
  useEffect(() => {
    if (season == null) return
    let cancelled = false
    // Rows that no longer describe the lines (`current` false) are not trusted, as everywhere else.
    fetchWpblPlayerSeasons(season).then(read => { if (!cancelled) setStoredRead({ season, war: read.current ? storedTeamWar(read.rows) : null }) })
      .catch(() => { if (!cancelled) setStoredRead({ season, war: null }) })
    return () => { cancelled = true }
  }, [season])
  useEffect(() => {
    let cancelled = false
    fetchWpblAllPitchPlays(season).then(plays => { if (!cancelled) setPitchRead({ season, plays }) })
      .catch(() => { /* the spec chart keeps its placeholder */ })
    return () => { cancelled = true }
  }, [season])


  // Record + standing from the shared derivation.
  const standingRows = useMemo(() => computeStandings(teams, games), [teams, games])
  const standing = useMemo(() => {
    const i = standingRows.findIndex(r => r.team.id === team.id)
    return i === -1 ? null : { row: standingRows[i], rank: i + 1 }
  }, [standingRows, team.id])

  // The postseason, from the same bracket Standings draws. The record above stops at the regular
  // season, as it must, so without this the page never said how the year ended.
  const bracket = useMemo(() => buildBracket(standingRows, games), [standingRows, games])
  const postseasonText = useMemo(() => {
    if (!bracket?.started) return null
    const mine = [bracket.championship, ...bracket.semifinals].find(x =>
      x.played > 0 && (x.home.team?.id === team.id || x.away.team?.id === team.id))
    if (!mine) return null
    const us = mine.home.team?.id === team.id ? mine.home : mine.away
    const them = us === mine.home ? mine.away : mine.home
    const round = mine.round === 'championship' ? 'championship' : 'semifinal'
    const score = `${us.wins}–${them.wins}`
    if (mine.status === 'done') return `${mine.winner?.id === team.id ? 'Won' : 'Lost'} ${round} ${score}`
    return `${round === 'championship' ? 'Championship' : 'Semifinal'} ${score}`
  }, [bracket, team.id])
  // Each postseason game's round. The two finalists meet only in the championship, so a
  // postseason game between them is a title game and any other is a semifinal.
  const roundOf = useMemo(() => {
    const finalists = new Set([bracket?.championship.home.team?.id, bracket?.championship.away.team?.id])
    return (g: WpblGame): 'championship' | 'semifinal' | 'postseason' | null => {
      if (!isPostseasonGame(g)) return null
      if (!bracket) return 'postseason'
      return finalists.has(g.home_team_id) && finalists.has(g.away_team_id) ? 'championship' : 'semifinal'
    }
  }, [bracket])

  // This team's games, chronological (date then start time).
  const schedule = useMemo(() => {
    const startMin = (t: string | null) => {
      const m = /^(\d{1,2}):(\d{2})\s*(am|pm)$/i.exec((t ?? '').trim())
      if (!m) return 0
      let h = Number(m[1]) % 12; if (/pm/i.test(m[3])) h += 12
      return h * 60 + Number(m[2])
    }
    return games
      .filter(g => g.home_team_id === team.id || g.away_team_id === team.id)
      .sort((a, b) => a.game_date !== b.game_date ? (a.game_date < b.game_date ? -1 : 1) : startMin(a.start_time) - startMin(b.start_time))
  }, [games, team.id])

  // `lines` is already filtered to this team, so aggregating against the whole league gives
  // exactly the people who played for it, current roster or not.
  const batSeasons = useMemo(() => lines ? aggregateBatting(league, lines.batting, games) : [], [league, lines, games])
  const pitSeasons = useMemo(() => lines ? aggregatePitching(league, lines.pitching, games) : [], [league, lines, games])
  // The spec chart's six numbers, for every team, so this page can draw its own solid and the
  // other three as faint outlines. League-wide input on purpose; see `allLines`.
  const teamIds = useMemo(() => teams.map(t => t.id), [teams])
  // Contact is whiff rate, so the chart also needs every plate appearance's pitch sequence.
  // Same cached, deduped read the Pitch by pitch boards use, and `teamSpecs` requires it: with
  // the lines alone there is no honest chart to draw, only one axis silently pinned.
  const specs = useMemo(
    () => allLines && pitchPlays ? teamSpecs(teamIds, allLines.batting, allLines.pitching, games, pitchPlays) : null,
    [allLines, pitchPlays, teamIds, games])
  // Only for the placeholder's "the league is on N" line, which is why it is computed even when
  // `specs` came back null.
  const specGames = useMemo(() => specLeagueGames(teamIds, games), [teamIds, games])
  // The phone layout puts the team's numbers on the spokes and drops the readout beside the
  // chart; see the `values` prop. What a readout would say permanently is one tap away instead.
  const narrow = useMediaQuery('(max-width:600px)')
  const [specAxis, setSpecAxis] = useState<TeamSpecKey | null>(null)
  // A tapped axis is about the team you tapped it on. Carrying it to the next team would show
  // its Glove number under a heading the reader chose for somebody else.
  useEffect(() => { setSpecAxis(null) }, [team.id])
  const specValues = useMemo(() => {
    if (!specs || !narrow) return null
    const row = specs.byTeam.get(team.id)
    if (!row) return null
    return Object.fromEntries(TEAM_SPEC_AXES.map(a =>
      [a.key, formatSpecStat(a.key, a.key === 'arms' ? (scaleK(row.raw[a.key]) ?? row.raw[a.key]) : row.raw[a.key])],
    )) as Record<TeamSpecKey, string>
  }, [specs, narrow, team.id, scaleK])

  const teamBat = useMemo(() => lines ? sumBatting(lines.batting, games) : null, [lines, games])
  const teamPit = useMemo(() => lines ? sumPitching(lines.pitching, games) : null, [lines, games])
  // The Teams board's own figures for this team, regular season: the record against its runs,
  // defensive efficiency and WAR. The same functions the board calls (derive/teamValue.ts).
  const teamRecord = useMemo(() => teamRecords(games).get(team.id), [games, team.id])
  const teamDefEff = useMemo(() => {
    if (!teamPit || !allFielding) return undefined
    if (allFielding === 'failed') return null
    return teamDer(teamPit, sumFielding(cut(allFielding).filter(l => l.team_id === team.id), games).e)
  }, [teamPit, allFielding, cut, games, team.id])
  // Undefined while the read is out, null when there is nothing to show (a stale or older row).
  // Every season at once (`season` null) has no stored row of its own.
  const teamWarNow = season == null ? null : storedRead && storedRead.season === season
    ? (storedRead.war?.get(team.id) ?? null) : undefined

  const batByPid = useMemo(() => new Map(batSeasons.map(s => [s.player.id, s.totals])), [batSeasons])
  const pitByPid = useMemo(() => new Map(pitSeasons.map(s => [s.player.id, s.totals])), [pitSeasons])

  // Roster seed carries the whole draft board (118 players), but ~half were drafted and
  // never signed to an active roster. Show only signed players, plus anyone who has
  // actually recorded a stat line (a drafted player who got into a game, or a feed-only
  // call-up), so the override self-corrects the moment someone debuts. Hides the stale
  // draft-board entries (status 'Drafted'/none with no stats) that clutter the roster.
  const statPlayerIds = useMemo(() => {
    const s = new Set<string>()
    if (lines) { for (const b of lines.batting) s.add(b.player_id); for (const p of lines.pitching) s.add(p.player_id) }
    return s
  }, [lines])
  const visibleRoster = useMemo(
    () => (sortedRoster ?? []).filter(p => p.status === 'Signed' || statPlayerIds.has(p.id)),
    [sortedRoster, statPlayerIds],
  )

  /**
   * The two sideways grids, collapsed on a phone.
   *
   * Measured on a 390px screen: the page is 4,259px, of which Lineup history is 646 and
   * Pitching usage 471. Both are horizontal scrollers inside a vertical one, which is the
   * most awkward control there is on a touchscreen, and neither is what a reader opened a
   * team page to see. Above 600px they stay open: there the page is two columns and the room
   * exists.
   *
   * COLLAPSING UNMOUNTS. `SectionCard` renders `{!collapsed && children}`, so a collapsed
   * section is gone from the DOM rather than hidden in it. That is fine for exactly these two
   * and is why the roster is NOT one of them: see `rosterLimit`.
   */
  const [openGrids, setOpenGrids] = useState<{ lineups: boolean; usage: boolean }>(() => {
    // Read the width directly rather than waiting for `useMediaQuery`, which returns false on
    // the first render and corrects itself in an effect. Fine for a layout swap, and not fine
    // here: a phone would paint both grids open and then snap them shut under the reader.
    const wide = typeof window === 'undefined' || window.innerWidth > 600
    return { lineups: wide, usage: wide }
  })
  useEffect(() => { setOpenGrids({ lineups: !narrow, usage: !narrow }) }, [narrow, team.id])

  /**
   * How much of the roster to show before the reader asks for the rest.
   *
   * DELIBERATELY A WINDOW AND NOT A COLLAPSE, which is what the two grids above get. The
   * roster is the only block on this page carrying real `<a href="/wpbl/players/…">` links (18
   * of them on New York; the leader cards carry the other 18, and the two grids carry none,
   * their cells being onClick-only). `SectionCard` unmounts a collapsed body, Googlebot crawls
   * mobile-first, and CLAUDE.md has a standing note about `/mlb` sitting undiscovered for
   * months because a control had no href. Collapsing this by default would take 18 internal
   * links per team page out of what Google renders, to save 953px.
   *
   * Ten rows keeps ten of those links, saves most of the height, and expands in place rather
   * than into a modal because the roster is the LAST section: nothing below it can jump.
   */
  const ROSTER_WINDOW = 10
  const [rosterAll, setRosterAll] = useState(false)
  useEffect(() => { setRosterAll(false) }, [team.id])
  const rosterRows = useMemo(
    () => (narrow && !rosterAll ? visibleRoster.slice(0, ROSTER_WINDOW) : visibleRoster),
    [visibleRoster, narrow, rosterAll],
  )

  /**
   * The top three, and anyone level with the third, up to five. A tie is ranked as one: three
   * players on 13 RBI behind the leader all read 2. Cutting at exactly three let the tiebreak
   * (at-bats) drop a player off the board with the same number as the one above, which read as
   * the page not knowing about them.
   */
  const top = <T,>(list: { player: WpblPlayer; totals: T }[], val: (t: T) => number | null, disp: (t: T) => string, tie: (t: T) => number, n = 3, cap = 5) => {
    const sorted = list.filter(x => val(x.totals) != null)
      .sort((a, b) => (val(b.totals) as number) - (val(a.totals) as number) || tie(b.totals) - tie(a.totals))
    const edge = sorted.length > n ? val(sorted[n - 1].totals) : null
    return sorted
      .filter((x, i) => i < n || (i < cap && val(x.totals) === edge))
      .map(x => ({
        player: x.player,
        value: disp(x.totals),
        rank: 1 + sorted.filter(y => (val(y.totals) as number) > (val(x.totals) as number)).length,
      }))
  }

  /**
   * The same qualifying bar the league boards use, applied to the two RATE lists here.
   *
   * `ab > 0` or `outs > 0` is not a bar at all: one at-bat and one hit is a 2.000 OPS and the top
   * of the team's board, and a reliever who recorded a single out without conceding leads it in
   * ERA. Both are the leaderboard reading as a fact about the team when it is really a fact about
   * a cameo.
   *
   * PLATE APPEARANCES, NOT AT-BATS, which is CLAUDE.md's standing trap and is why this goes
   * through `plateAppearances()`: half of OPS is OBP, and a denominator of at-bats throws away
   * every walk, so gating on `ab` quietly keeps the team's most patient hitter off its own
   * board. `wpblQualifiers` returns zeroes before the season is far enough along for a bar to
   * mean anything, which lets everyone through early on exactly as the league boards do.
   *
   * The counting lists (home runs, RBI, strikeouts, innings) are deliberately NOT gated. Nobody
   * hits four home runs in a cameo, and a bar there would only hide a real leader.
   */
  const qual = useMemo(() => wpblQualifiers(teams, games), [teams, games])
  const paNote = qual.active ? `min ${qual.minPa} PA` : undefined
  const ipNote = qual.active ? `min ${outsToIp(qual.minOuts)} IP` : undefined

  const hitLeaders = useMemo(() => [
    { label: 'OPS', note: paNote, rows: top(batSeasons, t => plateAppearances(t) >= qual.minPa ? t.ops : null, t => fmtRate(t.ops), t => plateAppearances(t)) },
    { label: 'Home runs', rows: top(batSeasons, t => t.hr > 0 ? t.hr : null, t => String(t.hr), t => t.ab) },
    { label: 'RBI', rows: top(batSeasons, t => t.rbi > 0 ? t.rbi : null, t => String(t.rbi), t => t.ab) },
  ], [batSeasons, qual, paNote])
  // Three lists, matching the hitting card. Two against three leaves the pitching card short and
  // the row ragged, and innings is a leaderboard worth having on its own merits: it's the
  // workload number, and nothing else on the page says who is carrying the staff.
  const pitLeaders = useMemo(() => [
    { label: 'ERA', note: ipNote, rows: top(pitSeasons, t => t.era != null && t.outs >= qual.minOuts && t.outs > 0 ? -t.era : null, t => fmtEra(t.era), t => t.outs) },
    { label: 'Strikeouts', rows: top(pitSeasons, t => t.so > 0 ? t.so : null, t => String(t.so), t => t.outs) },
    { label: 'Innings', rows: top(pitSeasons, t => t.outs > 0 ? t.outs : null, t => outsToIp(t.outs), t => t.so) },
  ], [pitSeasons, fmtEra, qual, ipNote])

  // Head-to-head. In a four-team league every team plays every other constantly, so a bare
  // "4–3 · 2nd" hides the shape of the record: a team can be unbeaten against two opponents
  // and swept by the third, and that is the thing worth knowing before the next meeting.
  //
  // The shared `headToHead`, NOT a loop of its own. This page had one until Sep 28, 2026 that
  // tested only for a final, so every playoff game landed in these chips as one more
  // regular-season meeting, beside a record line that correctly left them out. Same leak the
  // standings grid had on Sep 9, one component over.
  const headToHead = useMemo(() => {
    const grid = headToHeadGrid(games)
    return teams
      .filter(t => t.id !== team.id)
      .map(opp => {
        const c = grid.get(team.id, opp.id)
        return c ? { opp, w: c.wins, l: c.losses } : null
      })
      .filter((x): x is { opp: WpblTeam; w: number; l: number } => x != null)
      // Worst matchup first: the opponent a team can't beat is the interesting one.
      .sort((a, b) => (a.w - a.l) - (b.w - b.l))
  }, [games, team.id, teams])

  // The full schedule grows all season, and as the top card on a phone it is most of a
  // screenful before you reach anything else. Default to a window around now (see
  // scheduleWindow): the last few results and the next couple of games, which is what anyone
  // opening a team page actually wants. The rest is one tap away.
  const { played: playedGames, upcoming: upcomingGames } = useMemo(() => ({
    played: schedule.filter(g => g.status !== 'scheduled'),
    upcoming: schedule.filter(g => g.status === 'scheduled'),
  }), [schedule])
  // Chronological still, just trimmed at both ends.
  const visibleSchedule = useMemo(
    () => scheduleWindow(playedGames, upcomingGames), [playedGames, upcomingGames])
  const hiddenCount = schedule.length - visibleSchedule.length
  const roundTag = (g: WpblGame) => { const r = roundOf(g); return r ? ROUND_SHORT[r] : undefined }
  const gridInfo = useMemo(() => new Map<string, GridGameInfo>(schedule.map(g => {
    const r = roundOf(g)
    return [g.id, { game: g, home: g.home_team_id === team.id, tag: r ? ROUND_SHORT[r] : undefined }]
  })), [schedule, roundOf, team.id])
  // The modal's sections: the regular season played, the postseason, and what is still to come.
  const regularPlayed = useMemo(() => playedGames.filter(g => !isPostseasonGame(g)), [playedGames])
  const postseasonGames = useMemo(() => schedule.filter(isPostseasonGame), [schedule])
  const regularUpcoming = useMemo(() => upcomingGames.filter(g => !isPostseasonGame(g)), [upcomingGames])

  // Stand-in rows for the two grids while their reads are out, one per game already played, so
  // each card draws at its loaded size. The player counts are a typical team's: the lineup grid
  // ran fourteen to sixteen rows in 2026 and the pitching grid eight to ten.
  const ghostLineups = useMemo<WpblLineupHistoryRow[]>(() => ghostRows(playedGames, team.id, 15).map(r => ({
    ...r, opp_starter_name: 'Starter', opp_starter_throws: 'R', lineup_spot: 1, position: 'CF', started: true, slot_shared: false,
  })), [playedGames, team.id])
  const ghostUsage = useMemo<WpblPitchingUsageRow[]>(() => ghostRows(playedGames, team.id, 9).map(r => ({
    ...r, started: false, outs: 3, pitches: 20, bf: 4, er: 0, so: 0, bb: 0, decision: null, days_rest: null,
  })), [playedGames, team.id])

  const loading = roster == null || lines == null
  const played = schedule.some(g => g.status === 'final')
  const recordText = standing
    ? `${standing.row.wins}–${standing.row.losses}${played ? `  ·  ${ordinal(standing.rank)} place` : ''}${postseasonText ? `  ·  ${postseasonText}` : ''}`
    : 'Inaugural season'

  /**
   * Where the roster goes. On a desktop it comes right after Results and Team stats: it is what
   * most readers open a team page for, and below the two sideways grids (open above 600px) and the
   * leader cards it sat about 2,500px down a 4,300px page (Dec 16, 2026 audit). On a phone it stays
   * LAST, because there it is a ten-row window that grows in place, and growing pushes down only
   * what is under it. Rendered in DOM order rather than moved with CSS `order`, so focus and screen
   * readers follow what is on screen. `noSsr` reads the width on the first render, as `openGrids`
   * does: the default answer is wrong on a phone's first paint and the card would jump.
   */
  const rosterLast = useMediaQuery('(max-width:600px)', { noSsr: true })
  // Roster with inline stats.
  const rosterCard = (
    <SectionCard
      id={sectionAnchorId('roster')}
      title="Roster"
      subtitle={loading ? <TextGhost>00 players</TextGhost> : rosterRows.length < visibleRoster.length
        ? `${rosterRows.length} of ${visibleRoster.length} players`
        : `${visibleRoster.length} players`}
      action={onOpenStats ? (
        // The roster row shows three stats; this is the door to all of them, with the
        // team filter chip already set so you don't land in the whole league.
        //
        // AND QUALIFIED OFF, because this card is the whole roster and the board it opens should be
        // too. Landing on the qualified board would answer a question nobody asked here: most of the
        // names the reader had just scrolled past would be gone, with only a lit chip above the table
        // as a clue.
        <CardLink label="Full stats"
          onClick={() => onOpenStats('hitting', undefined, { mode: 'players', teamId: team.id, qualified: false })} />
      ) : undefined}
    >
      <Box sx={{ containerType: 'inline-size', containerName: 'roster' }}>
      {loading ? (
        <RosterGhost rows={narrow ? ROSTER_WINDOW : 16} more={narrow} />
      ) : visibleRoster.length === 0 ? (
        <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.disabled', py: 1 }}>No roster</Typography>
      ) : (
        // Two columns on a wide screen. A roster row is a position, a face, a name and three numbers,
        // so across a full-width card most of the row is empty while the card runs well over a
        // thousand pixels tall. The nth-of-type rule clears the top border on the first row of the
        // SECOND column too; without it that row gets a stray rule above it.
        <Box sx={ROSTER_GRID_SX}>
          {rosterRows.map(p => {
            const pit = pitByPid.get(p.id)
            const bat = batByPid.get(p.id)
            // The same rule as the player's own page (`leadsWithPitching`), on the same
            // evidence as the label beside it. This read the filed position alone, so Kelsie
            // Whitmore, filed RHP and labeled CF from the box score, showed the league's
            // home run leader as a 5.25 ERA, and Rosi del Castillo, filed CF and labeled P,
            // showed a batting average. A label the box score moved to the mound leads with
            // the pitching for the same reason.
            const shown = displayPositionFromIndex(p, positionIndex)
            const pa = bat ? plateAppearances(bat) : 0
            const hasPitching = pit != null && pit.outs > 0
            const pitcher = (!hasPitching && pa === 0) ? isPitcherPos(p.position)
              : (shown.overridden && isPitcherPos(shown.label) && hasPitching) || leadsWithPitching({
                position: p.position, played: shown.overridden ? shown.label : null,
                hasBatting: pa > 0, hasPitching, gs: pit?.gs ?? 0, bf: pit?.bf ?? 0, pa,
              })
            const stats = pitcher ? pitcherStats(pit, fmtEra) : batterStats(bat)
            return (
              <Box key={p.id} {...playerLink(p, onOpenPlayer)} sx={{
                // Tighter on a phone, where a surname like Greenwood was still cut off at its
                // last stage ("B. Greenw…"), 16px short. The room comes out of the gaps, not
                // the name: a name that does not fit as "F. Last" has nowhere left to go.
                display: 'flex', alignItems: 'center', gap: { xs: 1, sm: 1.25 }, py: 0.9, cursor: 'pointer',
                borderTop: '1px solid', borderColor: 'divider',
                borderRadius: 1, ...TAPPABLE, ...FOCUS_RING,
              }}>
                {/* 2rem, the width of "RHP,": a two-way player's label ("RHP, UTL") wraps to two
                    lines, and at 1.625rem its first word spilled the column at Large text. */}
                <Typography sx={{ width: '2rem', textAlign: 'center', flexShrink: 0, fontSize: TYPE_SCALE.meta, fontWeight: 800, lineHeight: 1.15, color: accent }}>
                  {displayPositionFromIndex(p, positionIndex).label || '—'}
                </Typography>
                <PlayerPortrait name={p.name} teamId={team.id} size={34} />
                <FittedName name={p.name} wrapperSx={{ flex: 1, minWidth: 0 }} sx={{ fontSize: TYPE_SCALE.title, fontWeight: 600 }} />
                <Box sx={{ display: 'flex', gap: { xs: 0.75, sm: 1.5 }, flexShrink: 0 }}>
                  {stats.map(s => (
                    // No floor on a phone: the widest value (".500", "12.1") is narrower than
                    // 2.125rem, and the three floors were the room "R. del Castillo" lacked at
                    // Large text.
                    <Box key={s.label} sx={{ textAlign: 'right', minWidth: { xs: 0, sm: '2.125rem' } }}>
                      <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>{s.value}</Typography>
                      <Typography sx={{ fontSize: TYPE_SCALE.caption, fontWeight: 700, textTransform: 'uppercase', letterSpacing: typePx(0.3), color: 'text.disabled' }}>{s.label}</Typography>
                    </Box>
                  ))}
                </Box>
              </Box>
            )
          })}
        </Box>
      )}
      </Box>
      {/* The rest of the roster, in place. Not a modal, unlike Results: the window only
          exists on a phone, where this is the last section on the page (`rosterLast`), so there is nothing below it to be pushed out from under
          the reader, and a modal would put ten player links behind a control Googlebot
          does not press. */}
      {!loading && rosterRows.length < visibleRoster.length && (
        <Box
          role="button"
          tabIndex={0}
          onClick={() => setRosterAll(true)}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setRosterAll(true) } }}
          sx={{
            mt: 1, py: 0.9, borderRadius: 1, textAlign: 'center', cursor: 'pointer',
            border: '1px solid', borderColor: INNER_BORDER,
            ...TAPPABLE, ...FOCUS_RING,
          }}
        >
          <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: accent }}>
            {`Show all ${visibleRoster.length}`}
          </Typography>
        </Box>
      )}
    </SectionCard>
  )

  return (
    <Box>
      {/* Header row. It says whose page this is, carries the record, and switches teams in one
          tap. It scrolls away with the page rather than pinning to the top.

          Back and "All teams" are different journeys, so both are here as icons: Back retraces
          how you got here (arriving from the Stats table, that is the stats board), while the
          grid icon always goes up to all four. */}
      <Box
        sx={{
          bgcolor: 'background.default',
          // Full-bleed to the screen edge on mobile (canceling the swipe pane's 16px inset,
          // then handing it back inside) so the bar spans the width rather than showing through
          // a gutter either side of it.
          mx: { xs: -2, sm: 0 },
          px: { xs: 2, sm: 0 },
          py: BAR_PAD_Y, mb: 1.5,
        }}
      >
        <TeamRail
          teams={teams}
          current={team}
          record={standing && played ? `${standing.row.wins}–${standing.row.losses}` : null}
          onSelect={onSelectTeam && (t => {
            // A different team's page starts at its own top. Keeping the scroll depth would
            // land you at whatever section happens to sit at that pixel on a page of a
            // different length: the roster of one team against the leaders of another.
            window.scrollTo({ top: 0 })
            onSelectTeam(t)
          })}
          onBack={onBack}
          onAllTeams={onAllTeams}
        />
      </Box>

      {/* Identity on the left, spec chart on the right. On a wide screen the right of this block
          is otherwise the widest empty run on the section, and too short for six labeled
          spokes, so the row grows into it rather than squeezing the chart into the exact gap:
          the cards below move down a little and the space stops being a hole. On a phone there
          is no gap to fill and it stacks under the chips. */}
      <Box sx={{
        display: 'grid', gap: 2, mb: 2, alignItems: 'center',
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(min-content, 1fr) minmax(0, auto)' },
      }}>
       <Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
        {/* Where a team picked in the search lands, its row's badge and name morphing into these. */}
        <PickTarget part="badge" id={`team-${team.id}`}><TeamBadge team={team} size={52} /></PickTarget>
        <Box sx={{ minWidth: 0 }}>
          {/* The page's heading. A selected team replaces the Teams grid, which is why that
              grid's own h1 is not also on screen; this drops to a plain div if a player or
              game modal opens over it. See PageHeading.tsx. */}
          <Typography component={headingTag} sx={{ fontSize: TYPE_SCALE.display, fontWeight: 900, lineHeight: 1.1, m: 0 }}>
            {/* Inline-block, so the box is the letters' and never splits across lines, which a view
                transition cannot capture. */}
            <PickTarget part="name" id={`team-${team.id}`}><span style={{ display: 'inline-block' }}>{wpblFullName(team)}</span></PickTarget>
          </Typography>
          <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{recordText}</Typography>
        </Box>
        </Box>
        <SeasonMenu label="season" sx={{ mt: 1.5 }} />

      {headToHead.length > 0 && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 2 }}>
          {headToHead.map(h => {
            const better = h.w > h.l
            const worse = h.w < h.l
            return (
              // Each chip opens the pair's season series page: a real link, so the team page is a
              // crawl path to its three series as well as the way a reader gets there.
              <Box
                key={h.opp.id}
                {...linkTo(`${wpblSeriesPath(team, h.opp, teams)}${pastSeason ? `?season=${season}` : ''}`)}
                aria-label={`${team.name} vs ${h.opp.name}: the season series`}
                sx={{
                  ...UNSTYLED_LINK,
                  display: 'flex', alignItems: 'center', gap: 0.6,
                  px: 0.9, py: 0.4, borderRadius: 999,
                  border: '1px solid', borderColor: CARD_BORDER,
                  bgcolor: CARD_FILL,
                  ...FOCUS_RING, ...hoverOnly({ borderColor: 'text.secondary' }),
                }}
              >
                <TeamBadge team={h.opp} size={16} />
                <Typography sx={{ fontSize: TYPE_SCALE.micro, fontWeight: 700, color: 'text.secondary' }}>
                  {h.opp.abbr}
                </Typography>
                <Typography sx={{
                  fontSize: TYPE_SCALE.meta, fontWeight: 800, fontVariantNumeric: 'tabular-nums',
                  color: better ? 'success.main' : worse ? 'error.main' : 'text.secondary',
                }}>
                  {h.w}–{h.l}
                </Typography>
              </Box>
            )
          })}
        </Box>
      )}
       </Box>

       {/* The chart, and the same six numbers as text beside it. The readout is not decoration:
           a radar is a picture of six figures, and a `points` attribute is nothing to a screen
           reader or a crawler, so this list is the accessible copy as well as the detail. */}
       <Box sx={{
         display: 'flex', alignItems: 'center', gap: 1.5,
         justifyContent: { xs: 'center', md: 'flex-end' },
         flexWrap: 'wrap',
       }}>
         {specs ? narrow ? (
           // PHONE. The chart takes the whole column and carries its own numbers, and the one line under
           // it replaces the readout: a small chart beside a table explaining what the spokes already show
           // wastes much of a phone's width to take more height.
           <Box sx={{ width: '100%' }}>
             <TeamSpecRadar
               specs={specs} teams={teams} focusId={team.id} radius={104}
               values={specValues} selected={specAxis} onSelect={setSpecAxis}
             />
             <Box sx={{ mt: 0.75 }}>
               <TeamSpecDetail specs={specs} teamId={team.id} selected={specAxis}
                 kLabel={kLabel} scaleK={v => scaleK(v) ?? v} onClear={() => setSpecAxis(null)} />
             </Box>
           </Box>
         ) : (
           <>
             {/* 260 rather than 230 because the box is drawn at whatever fraction of its own
                 viewBox the container allows, and below about 0.85 the 12px axis labels stop
                 being legible. The width comes out of the identity column, which is a name, a
                 record and three chips in a 340px slot and has it to give. */}
             <Box sx={{ width: 260, flexShrink: 0 }}>
               <TeamSpecRadar specs={specs} teams={teams} focusId={team.id} radius={88} />
             </Box>
             <Box sx={{ minWidth: 132 }}>
               {/* With the other three teams gone from the chart, the middle ring is the only
                   thing left saying what the shape is measured against, so it has to be named.
                   The readout under it is the same comparison in numbers.

                   RIGHT-ALIGNED, BECAUSE IT IS A COLUMN HEADING AND NOT A TITLE. The readout
                   is a three-column grid and only the last of them holds the pair this names;
                   left-aligned, the words "Team / League" sat over "Power" and "Contact",
                   which are the axis names, and pointed at nothing. Both this and the value
                   column are flush to the same right edge, so aligning it there parks it
                   directly above the ".192 / .148" it is explaining. */}
               <Typography sx={{ fontSize: TYPE_SCALE.caption, fontWeight: 800, letterSpacing: typePx(0.4), textTransform: 'uppercase', color: 'text.disabled', mb: 0.5, textAlign: 'right' }}>
                 Team / League
               </Typography>
               <TeamSpecReadout specs={specs} teamId={team.id} kLabel={kLabel}
                 scaleK={v => scaleK(v) ?? v} />
             </Box>
           </>
         // Only when there will be a chart: a season's first weeks have too few games for one, which the
         // schedule already says, and the empty chart shut to the small box when the lines landed.
         ) : specGames >= TEAM_SPEC_MIN_GAMES && (allLines == null || pitchPlays == null) ? (
           <TeamSpecSkeleton narrow={narrow} kLabel={kLabel} />
         ) : (
           <Box sx={{ width: '100%', maxWidth: 340 }}>
             <TeamSpecPlaceholder minGames={specGames} />
           </Box>
         )}
       </Box>
      </Box>

      {/* NO SPINNER. Until Dec 2026 this whole column was one spinner until the roster and the
          lines landed, and then every card arrived at once and pushed the footer a screen down.
          Each card now draws itself empty at its loaded size (src/CLAUDE.md, loading states):
          Results needs nothing fetched, and the rest draw their real titles over gray bars. */}
      {(
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {/* Results, team totals and leaders are all narrow-content cards: on a phone they
              stack, but on a wide screen a single 720px column leaves each one mostly empty
              space with a very tall list down the left. Auto-flow into two columns instead.
              `alignItems: start` stops a short card stretching to match a tall neighbor. */}
          <Box sx={{
            display: 'grid', gap: 2,
            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
            // Cards stretch to their row's height rather than each ending wherever its
            // content does. Ragged bottoms are what made this read as four loose boxes
            // instead of a grid; the two cards in a row now share a baseline.
            alignItems: 'stretch',
          }}>
          {/* Results */}
          <SectionCard
            id={sectionAnchorId('schedule')}
            title="Results"
            action={hiddenCount > 0 ? (
              // Opens the full season in a modal. Expanding in place pushed everything below
              // it down by nine rows, so the card you were reading jumped out from under you
              // and you had to find your way back up to collapse it again.
              <CardLink label={`All ${schedule.length}`}
                onClick={() => setScheduleOpen(true)} />
            ) : undefined}
          >
            <Box sx={{ display: 'flex', flexDirection: 'column' }}>
              {visibleSchedule.map(g => (
                <ScheduleRow key={g.id} game={g} teamId={team.id} teamById={teamById} onOpenGame={onOpenGame} tag={roundTag(g)} />
              ))}
              {visibleSchedule.length === 0 && <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.disabled', py: 1 }}>No games</Typography>}
            </Box>
          </SectionCard>

          {/* Team season totals */}
          <SectionCard
            id={sectionAnchorId('stats')}
            title="Team stats"
            action={onOpenStats ? (
              // Lands on the Teams board, which is where these totals become meaningful: a .355 team
              // average says nothing until you can see the other three.
              <CardLink label="Compare teams"
                onClick={() => onOpenStats('hitting', undefined, { mode: 'teams' })} />
            ) : undefined}
          >
            {loading && played ? (
              <>
                <SectionLabel>Batting</SectionLabel>
                <StatTiles ghost items={['AVG', 'OBP', 'SLG', 'OPS', 'R', 'HR', 'RBI', 'SB'].map((label, i) => ({ label, value: i < 4 ? '.000' : '00' }))} />
                <Box sx={{ mt: 1.75 }}>
                  <SectionLabel>Pitching</SectionLabel>
                  <StatTiles ghost items={['ERA', 'WHIP', kLabel, 'K/BB', 'IP', 'SO', 'BB', 'HR'].map((label, i) => ({ label, value: i < 4 ? '0.00' : '00' }))} />
                </Box>
                <Box sx={{ mt: 1.75 }}>
                  <SectionLabel>Value</SectionLabel>
                  <StatTiles ghost items={VALUE_GHOST} />
                </Box>
              </>
            ) : teamBat && teamBat.g > 0 ? (
              <>
                <SectionLabel>Batting</SectionLabel>
                <StatTiles items={[
                  { label: 'AVG', value: fmtRate(teamBat.avg) },
                  { label: 'OBP', value: fmtRate(teamBat.obp) },
                  { label: 'SLG', value: fmtRate(teamBat.slg) },
                  { label: 'OPS', value: fmtRate(teamBat.ops) },
                  { label: 'R', value: String(teamBat.r) },
                  { label: 'HR', value: String(teamBat.hr) },
                  { label: 'RBI', value: String(teamBat.rbi) },
                  { label: 'SB', value: String(teamBat.sb) },
                ]} />
                {teamPit && teamPit.g > 0 && (
                  <Box sx={{ mt: 1.75 }}>
                    <SectionLabel>Pitching</SectionLabel>
                    {/* Mirrors the batting block: four rates on top, four counting stats below. No W–L here:
                        that is the record, and the record is already the first thing on the page, under the
                        team name. The K rate and K/BB earn those slots instead: this league walks a great many
                        batters, so command is the thing the raw totals hide. */}
                    <StatTiles items={[
                      { label: 'ERA', value: fmtEra(teamPit.era) },
                      { label: 'WHIP', value: fmtTwo(teamPit.whip) },
                      { label: kLabel, value: fmtK(teamPit.k9) },
                      { label: 'K/BB', value: fmtTwo(teamPit.kbb) },
                      { label: 'IP', value: outsToIp(teamPit.outs) },
                      { label: 'SO', value: String(teamPit.so) },
                      { label: 'BB', value: String(teamPit.bb) },
                      { label: 'HR', value: String(teamPit.hr) },
                    ]} />
                  </Box>
                )}
                <Box sx={{ mt: 1.75 }}>
                  <SectionLabel>Value</SectionLabel>
                  {teamWarNow === undefined || teamDefEff === undefined
                    ? <StatTiles ghost items={VALUE_GHOST} />
                    : <StatTiles items={[
                      { label: 'WAR', value: teamWarNow ? fmtWar(teamWarNow.bat + teamWarNow.pit) : '—' },
                      { label: 'Diff', value: teamRecord ? signed(teamRecord.rs - teamRecord.ra) : '—' },
                      { label: 'Pyth W-L', value: fmtPythWl(teamRecord) },
                      { label: 'DER', value: fmtRate(teamDefEff) },
                    ]} />}
                </Box>
              </>
            ) : (
              <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.disabled', py: 1 }}>No team stats</Typography>
            )}
          </SectionCard>

          </Box>

          {!rosterLast && rosterCard}

          {/* Full-width next, because they scroll sideways. These two are also the most distinctive
              thing on the page (season leaders are the most replaceable), so they come before the
              leader cards rather than three scrolls below them. */}

          {/* How the manager has actually been filling out the card */}
          {(roster ? lineups.length > 0 : ghostLineups.length > 0) && (
            <LineupHistory rows={roster ? lineups : ghostLineups} ghost={!roster} roster={league} onOpenPlayer={onOpenPlayer}
              gameInfo={gridInfo} onOpenGame={onOpenGame}
              collapsed={!openGrids.lineups}
              onToggleCollapse={() => setOpenGrids(o => ({ ...o, lineups: !o.lineups }))} />
          )}

          {/* Who's been worked, and who's available */}
          {(roster ? usage.length > 0 : ghostUsage.length > 0) && (
            <PitchingUsage rows={roster ? usage : ghostUsage} ghost={!roster} roster={league} onOpenPlayer={onOpenPlayer}
              gameInfo={gridInfo} onOpenGame={onOpenGame}
              collapsed={!openGrids.usage}
              onToggleCollapse={() => setOpenGrids(o => ({ ...o, usage: !o.usage }))} />
          )}

          {/* Leaders, back in a two-column grid of their own. */}
          <Box sx={{
            display: 'grid', gap: 2, alignItems: 'stretch',
            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
            mb: 0,
          }}>
          {/* Leaders, split by side of the ball. One combined card would stack five lists into a
              single very tall column, awkward on a phone and alone in one grid column on a wide
              screen. Two cards fill the row and read better besides: nobody scans hitting and
              pitching leaders in one pass. */}
          {loading && played && (
            <>
              <SectionCard id={sectionAnchorId('leaders')} title="Hitting leaders" subtitle="Season">
                {['OPS', 'Home runs', 'RBI'].map(l => <LeaderListGhost key={l} label={l} />)}
              </SectionCard>
              <SectionCard title="Pitching leaders" subtitle="Season">
                {['ERA', 'Strikeouts', 'Innings'].map(l => <LeaderListGhost key={l} label={l} />)}
              </SectionCard>
            </>
          )}
          {!loading && hitLeaders.some(b => b.rows.length) && (
            <SectionCard id={sectionAnchorId('leaders')} title="Hitting leaders" subtitle="Season">
              {hitLeaders.map(b => <LeaderList key={b.label} label={b.label} note={'note' in b ? b.note : undefined} rows={b.rows} accent={accent} teamId={team.id} onOpenPlayer={onOpenPlayer} />)}
            </SectionCard>
          )}
          {!loading && pitLeaders.some(b => b.rows.length) && (
            <SectionCard title="Pitching leaders" subtitle="Season">
              {pitLeaders.map(b => <LeaderList key={b.label} label={b.label} note={'note' in b ? b.note : undefined} rows={b.rows} accent={accent} teamId={team.id} onOpenPlayer={onOpenPlayer} />)}
            </SectionCard>
          )}

          </Box>

          {rosterLast && rosterCard}
        </Box>
      )}

      {/* Last, under every card, so a strip that arrives with the videos pushes nothing down. */}
      <TeamVideos teamId={team.id} />
      <NewsAboutSlot kind="team" id={team.id} />

      {/* Full season, in a modal rather than an in-place expansion. Split into what has been
          played and what is still to come: a flat run of rows makes you hunt for the boundary,
          and it is the one thing a schedule is actually asked. */}
      {scheduleOpen && (
        <ModalShell
          eyebrow={`${wpblFullName(team)} · ${schedule.length} games`}
          onClose={() => setScheduleOpen(false)}
          maxWidth={560}
          actions={<CalendarButton teams={teams} games={allGames} teamId={team.id} from="team" />}
        >
          <Box sx={{ px: 2, pb: 2 }}>
            {/* Three runs, not two: the postseason gets its own, or the final series reads as five
                more games of a season the record says is over. */}
            {[
              { label: 'Played', list: regularPlayed },
              { label: 'Postseason', list: postseasonGames },
              { label: 'Upcoming', list: regularUpcoming },
            ].filter(x => x.list.length > 0).map((x, i) => (
              <Box key={x.label} sx={{ pt: i > 0 ? 2.5 : 1.5 }}>
                <SectionLabel>{`${x.label} · ${x.list.length}`}</SectionLabel>
                {x.list.map(g => (
                  <ScheduleRow
                    key={g.id} game={g} teamId={team.id} teamById={teamById} tag={roundTag(g)}
                    // Close first: leaving the modal stacked over the game center would
                    // trap the reader behind two layers of back.
                    onOpenGame={g2 => { setScheduleOpen(false); onOpenGame(g2) }}
                  />
                ))}
              </Box>
            ))}
          </Box>
        </ModalShell>
      )}
    </Box>
  )
}

/** The Value row before its reads land, drawn to the loaded row's widths. */
const VALUE_GHOST = [{ label: 'WAR', value: '00.0' }, { label: 'Diff', value: '+00' }, { label: 'Pyth W-L', value: '0–00' }, { label: 'DER', value: '.000' }]
/** WAR to a tenth, with a true minus as the boards print it. */
const fmtWar = (v: number) => (v < 0 ? `−${(-v).toFixed(1)}` : v.toFixed(1))

function batterStats(t: WpblBattingTotals | undefined): { label: string; value: string }[] {
  if (!t || t.ab === 0) return [{ label: 'AVG', value: '—' }, { label: 'HR', value: '—' }, { label: 'RBI', value: '—' }]
  return [
    { label: 'AVG', value: fmtRate(t.avg) },
    { label: 'HR', value: String(t.hr) },
    { label: 'RBI', value: String(t.rbi) },
  ]
}
function pitcherStats(t: WpblPitchingTotals | undefined, fmtEra: (v: number | null) => string): { label: string; value: string }[] {
  if (!t || t.outs === 0) return [{ label: 'IP', value: '—' }, { label: 'ERA', value: '—' }, { label: 'SO', value: '—' }]
  return [
    { label: 'IP', value: outsToIp(t.outs) },
    { label: 'ERA', value: fmtEra(t.era) },
    { label: 'SO', value: String(t.so) },
  ]
}

/** The roster before it arrives: rows built like the real ones, every figure a gray bar. `more`
 *  draws the "Show all" bar a phone gets under its first ten. */
function RosterGhost({ rows, more }: { rows: number; more: boolean }) {
  return (
    <Box aria-hidden>
      <Box sx={ROSTER_GRID_SX}>
        {Array.from({ length: rows }, (_, i) => (
          <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: { xs: 1, sm: 1.25 }, py: 0.9, borderTop: '1px solid', borderColor: 'divider' }}>
            <Typography sx={{ width: '2rem', textAlign: 'center', flexShrink: 0, fontSize: TYPE_SCALE.meta, fontWeight: 800, lineHeight: 1.15 }}><TextGhost>CF</TextGhost></Typography>
            <Skeleton variant="circular" width={chromePx(34)} height={chromePx(34)} sx={{ flexShrink: 0 }} />
            <Typography sx={{ flex: 1, minWidth: 0, fontSize: TYPE_SCALE.title, fontWeight: 600 }}><TextGhost>Firstname Last</TextGhost></Typography>
            <Box sx={{ display: 'flex', gap: { xs: 0.75, sm: 1.5 }, flexShrink: 0 }}>
              {['AVG', 'HR', 'RBI'].map(l => (
                <Box key={l} sx={{ textAlign: 'right', minWidth: { xs: 0, sm: '2.125rem' } }}>
                  <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, lineHeight: 1.1 }}><TextGhost>.000</TextGhost></Typography>
                  <Typography sx={{ fontSize: TYPE_SCALE.caption, fontWeight: 700, textTransform: 'uppercase', letterSpacing: typePx(0.3), color: 'text.disabled' }}>{l}</Typography>
                </Box>
              ))}
            </Box>
          </Box>
        ))}
      </Box>
      {more && (
        <Box sx={{ mt: 1, py: 0.9, borderRadius: 1, textAlign: 'center', border: '1px solid', borderColor: INNER_BORDER }}>
          <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700 }}><TextGhost>Show all 00</TextGhost></Typography>
        </Box>
      )}
    </Box>
  )
}

/** One stand-in row per player per game played, for a grid drawn before its rows arrive. */
function ghostRows(games: WpblGame[], teamId: string, players: number) {
  return games.flatMap(g => Array.from({ length: players }, (_, i) => ({
    game_id: g.id, team_id: teamId, player_id: `ghost-${i}`, game_date: g.game_date, game_status: g.status,
    opponent_team_id: g.home_team_id === teamId ? g.away_team_id : g.home_team_id,
  })))
}
