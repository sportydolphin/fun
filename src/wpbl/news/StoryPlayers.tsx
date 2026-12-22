import { useEffect, useState } from 'react'
import { Box, Skeleton, Typography } from '@mui/material'
import { NameText } from '../../ui/NameText'
import { ExpandRow } from '../../ui/ExpandRow'
import { chromePx } from '../../ui/scale'
import { FOCUS_RING, PlayerPortrait, TeamBadge, TYPE_SCALE, hoverOnly } from '../ui'
import { UNSTYLED_LINK, linkTo } from '../../nav'
import { fetchWpblSchedule } from '../api'
import { wpblColor } from '../constants'
import { useEraBasis } from '../EraBasisContext'
import { wpblPlayerPath } from '../routes'
import { currentSeason } from '../season'
import type { WpblGame, WpblPlayer, WpblTeam } from '../types'
import { SUBJECTS_SHOWN, type StorySubject } from './subjects'
import { newsDay } from './ui'

// The card on a story's page for who it is about. One player gets a face, the move and a season
// line; several (a trade, a story naming a few players) get a row each.

/** The figures under one player, each side of the ball in the order a stat table lists them. */
const FIGURES = {
  hitting: ['g', 'avg', 'hr', 'ops', 'war'],
  pitching: ['g', 'ip', 'era', 'so', 'war'],
} as const

interface SeasonLine { label: string; stats: { label: string; value: string }[] }

/** The player's line (both, for a two-way player) in the season a story was written in: a re-signing in November is about the
 *  season just played, and reading it the next summer should not swap that line for a new one.
 *  Undefined while loading, null when there is none. */
function useSeasonLines(player: WpblPlayer | null, day: string, players: WpblPlayer[], teams: WpblTeam[]): SeasonLine[] | null | undefined {
  const { fmtEra, basis: eraBasis } = useEraBasis()
  const [line, setLine] = useState<SeasonLine[] | null | undefined>(undefined)
  useEffect(() => {
    if (!player) { setLine(null); return }
    if (teams.length === 0) return
    let live = true
    void (async () => {
      // The board's own columns, so a figure reads here exactly as the Stats table prints it.
      const [{ loadWpblBoard, wpblPreviewLines }, schedule] = await Promise.all([import('../searchAnswers'), fetchWpblSchedule()])
      const season = currentSeason((schedule as WpblGame[]).filter(g => (g.game_date ?? '').slice(0, 10) <= day))
      if (season == null) return null
      // No play log: the stored season has WAR in it, and this card is not worth that read.
      const board = await loadWpblBoard({ season, schedule, players, teams, fmtEra, eraBasis }, { weights: false, plays: false })
      const lines = wpblPreviewLines(player, board, FIGURES)
      return lines.length > 0 ? lines : null
    })().catch(() => null).then(l => { if (live) setLine(l) })
    return () => { live = false }
  }, [player, day, players, teams, fmtEra, eraBasis])
  return line
}

const frame = { border: '1px solid', borderColor: 'outline', borderRadius: 2, overflow: 'hidden' } as const
/** Text on the team color. A solid light gray rather than faded white, so it holds its contrast on
 *  all four primaries. */
const ON_TEAM = '#E3E7EE'

/** One empty list for the loading card, so its effects see the same one every render. */
const NONE: never[] = []

export function StoryPlayers({ subjects, expected, players, teams, day }: {
  /** Null while the players and moves load. */
  subjects: StorySubject[] | null
  /** How many to draw empty until then. */
  expected: number
  players: WpblPlayer[] | null
  teams: WpblTeam[]
  /** The day the story was written, YYYY-MM-DD: which season its line is from. */
  day: string
}) {
  if (!subjects || !players) {
    if (expected === 1) return <OnePlayer subject={null} players={NONE} teams={NONE} day={day} />
    return <Box sx={frame} aria-busy>{Array.from({ length: expected }, (_, i) => <EmptyRow key={i} />)}</Box>
  }
  if (subjects.length === 0) return null
  if (subjects.length === 1 && !subjects[0].pick) return <OnePlayer subject={subjects[0]} players={players} teams={teams} day={day} />
  return <SubjectList subjects={subjects} players={players} teams={teams} />
}

function SubjectList({ subjects, players, teams }: { subjects: StorySubject[]; players: WpblPlayer[]; teams: WpblTeam[] }) {
  const [all, setAll] = useState(false)
  const shown = all ? subjects : subjects.slice(0, SUBJECTS_SHOWN)
  return (
    <Box sx={frame}>
      <Box component="ul" aria-label="Players" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {shown.map(s => <SubjectRow key={s.key} s={s} players={players} teams={teams} />)}
      </Box>
      {subjects.length > SUBJECTS_SHOWN && (
        <ExpandRow expanded={all} moreLabel={`Show all ${subjects.length}`} onToggle={() => setAll(x => !x)} />
      )}
    </Box>
  )
}

function MoveDay({ move, color }: { move: NonNullable<StorySubject['move']>; color: string }) {
  if (!move.source || !/^https:\/\//.test(move.source)) return <>{newsDay(move.day)}</>
  return (
    <Box component="a" href={move.source} target="_blank" rel="noopener noreferrer" aria-label={`${newsDay(move.day)}, announcement`}
      sx={{ color, whiteSpace: 'nowrap', textDecoration: 'underline', textUnderlineOffset: '0.15em', ...FOCUS_RING }}>
      {newsDay(move.day)}
    </Box>
  )
}

/** Null `subject` draws the same card empty, which is its loading state. */
function OnePlayer({ subject, players, teams, day }: {
  subject: StorySubject | null; players: WpblPlayer[]; teams: WpblTeam[]; day: string
}) {
  const player = subject?.player ?? null
  const lines = useSeasonLines(player, day, players, teams)
  const team = teams.find(t => t.id === subject?.teamId)
  const nameSx = { fontSize: TYPE_SCALE.heading, fontWeight: 800, lineHeight: 1.3 } as const
  const shown: { label: string | null; stats: SeasonLine['stats'] }[] = lines
    ?? (subject && lines === null ? [] : [{ label: null, stats: FIGURES.hitting.map(k => ({ label: k.toUpperCase(), value: '' })) }])
  return (
    <Box sx={frame} aria-busy={!subject || lines === undefined || undefined}>
      <Box sx={{
        display: 'flex', alignItems: 'center', gap: 1.5, px: 1.5, py: 1.25,
        ...(subject ? { bgcolor: wpblColor(subject.teamId), color: '#fff' } : { bgcolor: 'action.hover' }),
      }}>
        {subject
          ? <PlayerPortrait name={subject.name} teamId={subject.teamId} size={52} eager />
          : <Skeleton variant="circular" sx={{ width: chromePx(52), height: chromePx(52), flexShrink: 0 }} />}
        <Box sx={{ minWidth: 0, flex: 1 }}>
          {subject
            ? <NameText name={subject.name} {...(player ? { linkProps: linkTo(wpblPlayerPath(player, players)) } : {})}
              sx={{ ...UNSTYLED_LINK, display: 'block', ...nameSx, ...hoverOnly(player ? { textDecoration: 'underline' } : {}), ...FOCUS_RING }} />
            : <Typography sx={nameSx}><Skeleton width="70%" /></Typography>}
          <Typography noWrap sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 600, color: subject ? ON_TEAM : 'text.secondary' }}>
            {subject ? [team?.name, player?.position].filter(Boolean).join(' · ') || ' ' : <Skeleton width="50%" />}
          </Typography>
          {/* A third line rather than a column at the right: "Drafted, 2nd round, 3rd pick" beside a
              name left neither enough room. */}
          {(!subject || subject.move) && (
            <Typography noWrap sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 600, color: subject ? ON_TEAM : 'text.secondary' }}>
              {subject?.move ? <>{subject.move.label} · <MoveDay move={subject.move} color={ON_TEAM} /></> : <Skeleton width="60%" />}
            </Typography>
          )}
        </Box>
      </Box>
      {shown.map((line, i) => (
        <Box key={line.label ?? 'loading'} sx={{ px: 1.5, py: 1, ...(i > 0 ? { borderTop: '1px solid', borderColor: 'divider' } : {}) }}>
          <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary', mb: 0.25 }}>
            {line.label ? line.label.replace(/\b[a-z]/, c => c.toUpperCase()) : <Skeleton width="35%" />}
          </Typography>
          <Box component="dl" sx={{ m: 0, display: 'flex', justifyContent: 'space-between', gap: 1 }}>
            {line.stats.map(s => (
              <Box key={s.label} sx={{ minWidth: 0, textAlign: 'center' }}>
                <Typography component="dt" sx={{ fontSize: TYPE_SCALE.micro, fontWeight: 700, color: 'text.secondary' }}>{s.label}</Typography>
                <Typography component="dd" sx={{ m: 0, fontSize: TYPE_SCALE.title, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                  {line.label ? s.value : <Skeleton width="2.25rem" />}
                </Typography>
              </Box>
            ))}
          </Box>
        </Box>
      ))}
    </Box>
  )
}

const rowSx = {
  display: 'flex', alignItems: 'center', gap: 1.25, px: 1.5, py: 1, minWidth: 0,
  borderTop: '1px solid', borderColor: 'divider', '&:first-of-type': { borderTop: 0 },
} as const

function EmptyRow() {
  return (
    <Box sx={rowSx}>
      <Skeleton variant="circular" sx={{ width: chromePx(36), height: chromePx(36), flexShrink: 0 }} />
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography sx={{ fontSize: TYPE_SCALE.body }}><Skeleton width="55%" /></Typography>
        <Typography sx={{ fontSize: TYPE_SCALE.meta }}><Skeleton width="75%" /></Typography>
      </Box>
    </Box>
  )
}

function SubjectRow({ s, players, teams }: { s: StorySubject; players: WpblPlayer[]; teams: WpblTeam[] }) {
  const team = teams.find(t => t.id === s.teamId)
  const sx = { fontSize: TYPE_SCALE.body, fontWeight: 700 } as const
  return (
    <Box component="li" sx={rowSx}>
      {s.pick && team ? <TeamBadge team={team} size={36} /> : <PlayerPortrait name={s.name} teamId={s.teamId} size={36} />}
      <Box sx={{ minWidth: 0, flex: 1 }}>
        {s.player
          ? <NameText name={s.name} linkProps={linkTo(wpblPlayerPath(s.player, players))}
            sx={{ ...UNSTYLED_LINK, display: 'block', ...sx, ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING }} />
          : <NameText name={s.name} sx={sx} />}
        <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>
          {team?.name}{s.move && <>{team ? ' · ' : ''}{s.move.label} <Box component="span" sx={{ whiteSpace: 'nowrap' }}>· <MoveDay move={s.move} color="inherit" /></Box></>}
        </Typography>
      </Box>
    </Box>
  )
}
