import { catcherEra, type WpblValueTotals, type PlayerValueSeason } from '../derive/playerValue'
import { compareRows, overallSample } from '../leaderOrder'
import { wpblFullName } from '../constants'
import { buildPositionIndex, displayPositionFromIndex } from '../positions'
import {
  aggregateBatting, aggregatePitching, aggregateFielding, catcherSteals, sumBatting, sumPitching, sumFielding,
  wpblQualifiers, plateAppearances,
  type WpblBattingTotals, type WpblPitchingTotals, type WpblFieldingTotals,
  NO_SITU, situRates, type Situ,
} from '../stats'
import type { WpblTeam, WpblPlayer, WpblGame, WpblBattingLine, WpblPitchingLine, WpblFieldingLine } from '../types'
import { decidedFinals, scopedGames, scopedLines, type SeasonScope } from '../season'
import type { TeamRecord } from './columns'
import { useWpblPlayerLink } from '../LinkContext'
import type { Col } from '../statColumns'
import { matchesPositionFilter, type PositionFilter } from '../../league/positionFilter'
import { matchesRosterFilter, type RosterFilter, type RosterStatus } from '../offseason2027'
import type { Side, Totals, Mode } from './axes'
import type { Row } from './shared'
import { FIELD_POSITIONS, type FieldPosition } from '../derive/fielding'
import type { TrackedRowRole, TrackedStat } from '../derive/trackedSeasonRow'

// The ledger's positions each filter covers. DH fields nowhere, so a DH filter reads zero innings,
// which is the truth about the role.
const FILTER_POSITIONS: Record<PositionFilter, readonly FieldPosition[]> = {
  C: ['c'], '1B': ['1b'], '2B': ['2b'], '3B': ['3b'], SS: ['ss'], IF: ['1b', '2b', '3b', 'ss'],
  OF: ['lf', 'cf', 'rf'], DH: [], P: ['p'], SP: ['p'], RP: ['p'],
}

/** Outs played at the positions a filter names, or at every position without one. With a filter
 *  on, Inn is the playing time at that position, so "Catcher" sorted by Inn ranks the catching. */
export function outsAt(outs: Partial<Record<FieldPosition, number>> | undefined, pos: PositionFilter | null): number {
  if (!outs) return 0
  const at = pos ? FILTER_POSITIONS[pos] : FIELD_POSITIONS
  return at.reduce((n, p) => n + (outs[p] ?? 0), 0)
}

/** A hitter's or pitcher's totals with their priced season on, or as they are without one. */
const withValue = <T extends object>(t: T, by: Map<string, WpblValueTotals> | null, id: string): T =>
  (by ? { ...t, value: by.get(id) ?? null } : t)

/** A hitter's or pitcher's totals with their tracked figures on (the Tracked view), or as they are. */
const withTracked = <T extends object>(t: T, by: Map<string, Map<string, TrackedStat>> | null, id: string): T =>
  (by ? { ...t, tracked: by.get(id) ?? null } : t)

/** The table's rows, sorted: one per player on Players (any side), one per team on Teams. */
export function buildRows({ mode, side, players, lines, fielding, valueSeasons, batSeasons, pitSeasons, teams,
  teamById, teamId, qualified, qual, activeCol, sortAsc, onOpenPlayer, onOpenTeam, playerLink, lobByGameTeam,
  games, scope, positionIndex, pos, teamDp, armCs, fieldOutsBy = null, roster = null, rosterStatuses = null, teamSitu = null,
  valueOn = false, trackedBy = null }: {
  mode: Mode
  side: Side
  players: WpblPlayer[]
  lines: { batting: WpblBattingLine[]; pitching: WpblPitchingLine[] }
  fielding: WpblFieldingLine[] | null
  valueSeasons: PlayerValueSeason<WpblPlayer>[] | null
  /** Join each hitter's or pitcher's priced season on, for the Win Prob view. Off on the last-games
   *  cut, whose lines are a few games while the priced season is all of them. */
  valueOn?: boolean
  /** Each player's stored tracked figures by role, for the Tracked view; null off it. */
  trackedBy?: Record<TrackedRowRole, Map<string, Map<string, TrackedStat>>> | null
  batSeasons: ReturnType<typeof aggregateBatting>
  pitSeasons: ReturnType<typeof aggregatePitching>
  teams: WpblTeam[]
  teamById: Map<string, WpblTeam>
  teamId: string | null
  qualified: boolean
  qual: ReturnType<typeof wpblQualifiers>
  activeCol: Col<Totals>
  sortAsc: boolean
  onOpenPlayer: (p: WpblPlayer) => void
  onOpenTeam?: (t: WpblTeam) => void
  playerLink: ReturnType<typeof useWpblPlayerLink>
  lobByGameTeam: Map<string, number>
  games: WpblGame[]
  scope: SeasonScope
  positionIndex: ReturnType<typeof buildPositionIndex>
  pos: PositionFilter | null
  /** Double plays per team in this scope, null until they are to hand. */
  teamDp: Map<string, number> | null
  /** Runners caught stealing per catcher in this scope, null until they are to hand. */
  armCs: Map<string, number> | null
  /** Outs played at each position per player in this scope, null until they are to hand. */
  fieldOutsBy?: Map<string, Partial<Record<FieldPosition, number>>> | null
  /** The 2027 roster filter and every player's status. A filter with no statuses yet lists nobody:
   *  StatsView draws the board's loading state until they land, so that is never on screen. */
  roster?: RosterFilter | null
  rosterStatuses?: ReadonlyMap<string, RosterStatus> | null
  /** Each team's plate appearances with runners on (derive/situational.ts), null until the plays land. */
  teamSitu?: Map<string, Situ> | null
}): Row[] {
  const onRoster = (id: string) => !roster || (!!rosterStatuses && matchesRosterFilter(roster, rosterStatuses.get(id)))
  let built: Row[]
  let stealsMemo: ReturnType<typeof catcherSteals> | null = null
  const steals = () => (stealsMemo ??= catcherSteals(fielding ?? [], lines.batting, games, scope))
  if (mode === 'teams') {
    // Each team's record over the same slice as the rest of its row: the decided finals in this
    // season (`games` is the year on screen) and this scope.
    const records = new Map<string, TeamRecord>()
    // The standings' rule for what a result is (`decidedFinals`), over this slice.
    for (const g of decidedFinals(scopedGames(games, scope))) {
      for (const [id, us, them] of [[g.home_team_id, g.home_score!, g.away_score!], [g.away_team_id, g.away_score!, g.home_score!]] as const) {
        const r = records.get(id) ?? { w: 0, l: 0, rs: 0, ra: 0 }
        if (us > them) r.w++
        else r.l++
        r.rs += us; r.ra += them
        records.set(id, r)
      }
    }
    const withRecord = <T extends object>(totals: T, id: string): T => Object.assign(totals, { record: records.get(id) })
    // One row per team (only four). Team G is the team's games played (the count of distinct
    // game_ids), not the number of player lines that sumBatting/sumPitching add up.
    built = teams.map(team => {
      if (side === 'fielding') {
        // The team's fielding lines summed, scoped like the rest. G is the team's games off its
        // BATTING lines, which are written for every game: a fielding line exists only for a game
        // in which someone recorded something (see `gamesAppeared` in stats.ts).
        const totals = sumFielding((fielding ?? []).filter(l => l.team_id === team.id), games, scope)
        totals.g = new Set(scopedLines(lines.batting.filter(l => l.team_id === team.id), games, scope).map(l => l.game_id)).size
        totals.catching = { sba: steals().byTeam.get(team.id) ?? 0, cs: null }
        // Null until the play log or the stored seasons say, so the cell dashes. A team that has
        // turned none reads 0 once either has: the map only holds teams that turned one.
        totals.dpTurned = teamDp ? teamDp.get(team.id) ?? 0 : null
        // A team's innings in the field are its innings pitched: every out recorded on defense.
        const pit = sumPitching(scopedLines(lines.pitching.filter(l => l.team_id === team.id), games, scope), games, scope)
        totals.fieldOuts = pit.outs
        // Balls in play from the team's pitching lines, the errors from its fielding lines.
        const bip = pit.bf - pit.bb - pit.so - pit.hbp - pit.hr
        totals.der = bip > 0 ? 1 - (pit.h - pit.hr + totals.e) / bip : null
        return {
          key: team.id, team, label: wpblFullName(team), shortLabel: team.name,
          totals: withRecord(totals, team.id) as Totals, qualified: true,
          onClick: onOpenTeam ? () => onOpenTeam(team) : undefined,
        }
      }
      const src = side === 'hitting'
        ? lines.batting.filter(l => l.team_id === team.id)
        : lines.pitching.filter(l => l.team_id === team.id)
      // SCOPED ONCE, HERE, AND EVERYTHING ON THE ROW READS OFF IT.
      //
      // `sumBatting` and `sumPitching` take the schedule and the scope as required arguments
      // precisely so a season total cannot silently include the postseason. The two figures this
      // branch computes ITSELF, G and LOB, get no such protection: built from unfiltered lines they
      // would count a team's playoff games and runners on every scope, and nothing on screen would
      // look wrong, because the other columns in the same row are filtered.
      //
      // Filtering here and still passing `games` and `scope` below is deliberate belt and
      // braces: `scopedLines` is idempotent, and keeping the required arguments means nobody
      // can later take this line out and leave the sums quietly unscoped.
      const scoped = scopedLines(src as (WpblBattingLine | WpblPitchingLine)[], games, scope)
      const totals = side === 'hitting'
        ? sumBatting(scoped as WpblBattingLine[], games, scope)
        : sumPitching(scoped as WpblPitchingLine[], games, scope)
      const gameIds = new Set(scoped.map(l => l.game_id))
      totals.g = gameIds.size
      if (side === 'hitting') {
        // Summed over exactly the games this team has box-score lines for, so LOB covers
        // the same games as the rest of the row rather than drifting ahead of it when a
        // game's score lands before its boxscore does. Left null when none of them
        // reported one, so the cell dashes instead of claiming a tidy zero.
        let lob = 0, any = false
        for (const gid of gameIds) {
          const v = lobByGameTeam.get(`${gid}|${team.id}`)
          if (v != null) { lob += v; any = true }
        }
        ;(totals as WpblBattingTotals).lob = any ? lob : null
        // A team that batted in none of the chances still has the plays read, so zeros, not dashes.
        if (teamSitu) {
          const c = teamSitu.get(team.id) ?? NO_SITU
          Object.assign(totals, { situ: c, ...situRates(c) })
        }
      }
      // The Tracked view's figures: the team's own stored row, never its players' added up.
      const tracked = withTracked(totals, trackedBy?.[side === 'hitting' ? 'team_hitting' : 'team_pitching'] ?? null, team.id)
      return {
        key: team.id, team, label: wpblFullName(team), shortLabel: team.name,
        totals: withRecord(tracked, team.id), qualified: true,
        onClick: onOpenTeam ? () => onOpenTeam(team) : undefined,
      }
    })
  } else if (side === 'overall') {
    // No qualifier: every figure is a total against an average player, so a cameo reads as a
    // small number rather than an extreme one, and the bar would only hide the bench.
    let list = valueSeasons ?? []
    if (teamId) list = list.filter(s => s.player.team_id === teamId)
    if (roster) list = list.filter(s => onRoster(s.player.id))
    if (pos) list = list.filter(s => matchesPositionFilter(pos, displayPositionFromIndex(s.player, positionIndex).label))
    built = list.map(s => ({
      key: s.player.id, team: teamById.get(s.player.team_id),
      label: s.player.name, fullName: s.player.name, sublabel: displayPositionFromIndex(s.player, positionIndex).label ?? undefined,
      totals: s.totals, qualified: true,
      onClick: () => onOpenPlayer(s.player),
      link: playerLink(s.player, onOpenPlayer),
    }))
  } else {
    const valueBy = (side === 'fielding' || valueOn) && valueSeasons ? new Map(valueSeasons.map(s => [s.player.id, s.totals])) : null
    const seasons = side === 'hitting'
      ? batSeasons.map(s => ({ player: s.player, totals: withTracked(withValue(s.totals, valueBy, s.player.id), trackedBy?.hitting ?? null, s.player.id) as Totals, qualified: plateAppearances(s.totals) >= qual.minPa }))
      : side === 'fielding'
      ? aggregateFielding(players, fielding ?? [], lines.batting, lines.pitching, games, scope).map(s => {
        const sba = steals().byPlayer.get(s.player.id)
        // Caught stealing, innings and CERA come from the WAR engine, over the same slice.
        const cs = armCs?.get(s.player.id) ?? (armCs ? 0 : null)
        const fieldOuts = fieldOutsBy ? outsAt(fieldOutsBy.get(s.player.id), pos) : null
        const v = valueBy?.get(s.player.id)
        const totals = { ...s.totals, catching: sba == null ? null : { sba, cs, cera: v ? catcherEra(v) : null }, fieldOuts }
        return { player: s.player, totals: withTracked(totals, trackedBy?.fielding ?? null, s.player.id) as Totals, qualified: s.totals.g >= qual.minG }
      })
      : pitSeasons.map(s => ({ player: s.player, totals: withTracked(withValue(s.totals, valueBy, s.player.id), trackedBy?.pitching ?? null, s.player.id) as Totals, qualified: s.totals.outs >= qual.minOuts }))
    // A column with a sample bar of its own (the Tracked view's) qualifies a row by that bar while it
    // is the sort, as Savant's leaderboards take a minimum of the stat's own events: the PA bar would
    // rank a hitter on six balls in play, and keep off one with forty who sat a week.
    let list = activeCol.qualifies
      ? seasons.map(s => ({ ...s, qualified: activeCol.qualifies!(s.totals) }))
      : seasons
    if (teamId) list = list.filter(s => s.player.team_id === teamId)
    if (roster) list = list.filter(s => onRoster(s.player.id))
    if (pos) {
      list = list.filter(s => matchesPositionFilter(pos, displayPositionFromIndex(s.player, positionIndex).label,
        side === 'pitching' ? s.totals as WpblPitchingTotals : null))
    }
    // The qualifier applies to every sort, counting stats included: a 1-for-1 HR leader shouldn't
    // top the board over a full-season slugger, and a lit "✓ Qualified" chip must not silently do
    // nothing on a counting stat.
    if (qualified) list = list.filter(s => s.qualified)
    built = list.map(s => ({
      key: s.player.id, team: teamById.get(s.player.team_id),
      label: s.player.name, fullName: s.player.name, sublabel: displayPositionFromIndex(s.player, positionIndex).label ?? undefined,
      totals: s.totals, qualified: s.qualified,
      onClick: () => onOpenPlayer(s.player),
      link: playerLink(s.player, onOpenPlayer),
    }))
  }

  const val = (r: Row) => activeCol.value(r.totals)
  // Ties break toward the bigger sample, innings pitched (outs) for pitching and plate
  // appearances for hitting, regardless of sort direction (more is always the better
  // tiebreak). Both are the unit that side's qualifier is set in. Fielding breaks on chances
  // rather than games: a 1.000 off forty chances outranks one off four.
  const sample = (r: Row) => side === 'pitching' ? (r.totals as WpblPitchingTotals).outs
    : side === 'fielding' ? (r.totals as WpblFieldingTotals).tc
    : side === 'overall' ? overallSample(r.totals as WpblValueTotals, activeCol.key)
    : plateAppearances(r.totals as WpblBattingTotals)
  // Then the name, so a tie reads the same whichever source built the rows (leaderOrder.ts).
  return built.sort((a, b) => compareRows(val(a), val(b), sortAsc, sample(a), sample(b), a.label, b.label))
}
