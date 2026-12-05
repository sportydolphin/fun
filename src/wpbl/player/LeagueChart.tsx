import { useMemo } from 'react'
import { Box, Typography } from '@mui/material'
import { aggregateBatting, aggregatePitching, fmtRate, wpblQualifiers } from '../stats'
import { leagueLine } from '../statColumns'
import { obpSlgChart, pitcherStrikeoutWalkChart, type ChartData } from '../derive/charts'
import { useWpblPlayerLink } from '../LinkContext'
import { ScatterFrame, ScatterPlot, type ScatterAxis, type ScatterPoint } from '../../ui/charts/ScatterPlot'
import { axisValues, niceDomain, stepDecimals, tickStep } from '../../ui/charts/scale'
import { nameStages } from '../../ui/names'
import { SectionHead } from '../cardParts'
import { InfoDot } from '../../ui/InfoDot'
import { TYPE_SCALE } from '../../ui/card'
import type { WpblBattingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblTeam } from '../types'

// ONE PLAYER AGAINST THE LEAGUE: the Charts board's first chart for the role, with this player's dot
// in the team's color and named, and every regular behind it in gray. The board answers "who is
// where"; a player's page asks "where is this one", which a rank in a cell answers for one stat and
// a dot answers for two.
//
// OFF THE LINES THE PAGE ALREADY HOLDS: `useLeagueReads` reads every box-score line for the ranks,
// so this costs no read. Pitchers get K% vs BB% rather than ERA vs FIP, which needs the season's run
// values (another read) for a chart the ranks already half answer.
//
// THE REGULAR SEASON OF THE YEAR ON SCREEN, whatever the scope toggle says, like the ranks: a dot's
// place is a season rate, and the gray cloud is the qualified regulars of that season.

const pct1 = (v: number) => `${(v * 100).toFixed(1)}%`
const pctTick = (v: number, step: number) => `${(v * 100).toFixed(stepDecimals(step * 100))}%`

interface Axis { label: string; name: string; fmt: (v: number) => string; tick: (v: number, step: number) => string; floor: number; ceil: number; invert?: boolean }

const SPECS: Record<'batting' | 'pitching', { title: string; info: string; x: Axis; y: Axis }> = {
  batting: {
    title: 'OBP vs SLG',
    info: 'This player in color; qualified hitters in gray, sized by PA. Regular season. Dashed lines: league average.',
    x: { label: 'OBP', name: 'OBP', fmt: fmtRate, tick: fmtRate, floor: 0, ceil: 1 },
    y: { label: 'SLG', name: 'SLG', fmt: fmtRate, tick: fmtRate, floor: 0, ceil: 4 },
  },
  pitching: {
    title: 'K% vs BB%',
    info: 'This player in color; qualified pitchers in gray, sized by BF. Regular season. BB% axis inverted. Dashed lines: league average.',
    x: { label: 'K%', name: 'K%', fmt: pct1, tick: pctTick, floor: 0, ceil: 1 },
    y: { label: 'BB% (inverted)', name: 'BB%', fmt: pct1, tick: pctTick, floor: 0, ceil: 1, invert: true },
  },
}

/** The chart's points: the player, wherever their sample, and the season's regulars. Null while the
 *  league's lines are out. Exported for the test. */
export function leagueChartData(
  role: 'batting' | 'pitching', playerId: string, players: WpblPlayer[], teams: WpblTeam[], seasonGames: WpblGame[],
  lines: { batting: WpblBattingLine[]; pitching: WpblPitchingLine[] },
): ChartData | null {
  const qual = wpblQualifiers(teams, seasonGames)
  const league = leagueLine(lines.batting, lines.pitching, seasonGames, 'regular')
  const data = role === 'batting'
    ? obpSlgChart(aggregateBatting(players, lines.batting, seasonGames, 'regular'), league.batting, qual.minPa)
    : pitcherStrikeoutWalkChart(aggregatePitching(players, lines.pitching, seasonGames, 'regular'), league.pitching, qual.minOuts)
  const points = data.points.filter(p => p.player.id === playerId || p.qualified)
  return points.some(p => p.player.id === playerId) ? { ...data, points, notable: [playerId] } : null
}

export function LeagueChart({ role, player, players, teams, seasonGames, lines, color }: {
  role: 'batting' | 'pitching'
  player: WpblPlayer
  players: WpblPlayer[]
  teams: WpblTeam[]
  seasonGames: WpblGame[]
  /** That season's lines for every player; null until they land. */
  lines: { batting: WpblBattingLine[]; pitching: WpblPitchingLine[] } | null
  /** The team's accent, the player's dot. */
  color: string
}) {
  const spec = SPECS[role]
  const playerLink = useWpblPlayerLink()
  const data = useMemo(
    () => (lines ? leagueChartData(role, player.id, players, teams, seasonGames, lines) : null),
    [lines, role, player.id, players, teams, seasonGames])

  const axes = useMemo(() => {
    if (!data) return null
    const xs = axisValues(data.points.map(p => ({ v: p.x, keep: p.qualified || p.player.id === player.id })))
    const ys = axisValues(data.points.map(p => ({ v: p.y, keep: p.qualified || p.player.id === player.id })))
    const avg = data.avg
    const dx = niceDomain(xs, { floor: spec.x.floor, ceil: spec.x.ceil, include: avg ? [avg.x] : [] })
    const dy = niceDomain(ys, { floor: spec.y.floor, ceil: spec.y.ceil, include: avg ? [avg.y] : [] })
    const sx = tickStep(dx), sy = tickStep(dy)
    const x: ScatterAxis = { ...dx, label: spec.x.label, fmt: v => spec.x.tick(v, sx), invert: spec.x.invert }
    const y: ScatterAxis = { ...dy, label: spec.y.label, fmt: v => spec.y.tick(v, sy), invert: spec.y.invert }
    return { x, y, avg }
  }, [data, spec, player.id])

  const points = useMemo<ScatterPoint[]>(() => (data?.points ?? []).map(p => {
    const me = p.player.id === player.id
    const link = playerLink(p.player) as { href?: string; onClick?: (e: React.MouseEvent) => void }
    const stages = nameStages(p.player.name)
    return {
      id: p.player.id, x: p.x, y: p.y, weight: p.weight,
      label: stages[stages.length - 1],
      ariaLabel: `${p.player.name}: ${spec.x.name} ${spec.x.fmt(p.x)}, ${spec.y.name} ${spec.y.fmt(p.y)}, ${p.sample}`,
      // The others are links too, so the cloud is a way to the player beside this one.
      href: me ? undefined : link.href, onOpen: me ? undefined : link.onClick,
      color: me ? color : undefined,
      muted: !me,
      tip: (
        <>
          <Typography sx={{ fontWeight: 800, fontSize: TYPE_SCALE.body, lineHeight: 1.25, mb: 0.25 }}>{p.player.name}</Typography>
          <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>
            {spec.x.name} <Box component="span" sx={{ fontWeight: 700, color: 'text.primary' }}>{spec.x.fmt(p.x)}</Box>
          </Typography>
          <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>
            {spec.y.name} <Box component="span" sx={{ fontWeight: 700, color: 'text.primary' }}>{spec.y.fmt(p.y)}</Box>
          </Typography>
          <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>{p.sample}</Typography>
        </>
      ),
    }
    // The player's own dot draws last, over the cloud.
  }).sort((a, b) => Number(a.id === player.id) - Number(b.id === player.id)), [data, player.id, playerLink, color, spec])

  // With the lines in and no dot for this player (no regular-season PA or BF that year), nothing.
  if (lines && !data) return null
  return (
    <Box sx={{ maxWidth: 560 }}>
      {/* The dot beside the label rather than inside it: the label is one line of small caps, and the
          dot's tap target spilled out of it. */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 1 }}>
        <SectionHead title={spec.title} sx={{ mb: 0 }} />
        <InfoDot label={`About ${spec.title}`} text={spec.info} />
      </Box>
      {!data || !axes ? <ScatterFrame /> : (
        <ScatterPlot points={points} x={axes.x} y={axes.y} labeled={[player.id]} title={spec.title}
          guides={{ avg: axes.avg ? { ...axes.avg, label: 'League avg' } : undefined }} echo={player.id} />
      )}
    </Box>
  )
}
