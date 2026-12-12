// /wpbl/pitches: every tracked pitch a chosen pitcher threw, or a chosen batter saw, on the zone.
//
// WHY A PAGE OF ITS OWN. The player card draws one pitcher's locations, all of them, colored by
// type. The questions a reader brings are narrower and wider than that: where does a pitcher go with two
// strikes, where do lefties see a slider, which of these three starters lives on the edges, where
// does this hitter chase. Those need the pitches cut by count, result, hand and speed, and more
// than one player side by side, which a card on someone's page cannot hold.
//
// CHOSEN PLAYERS OR ONE TEAM, never "every pitcher at once" (owner's call, Dec 11, 2026). A
// selection is a few players and an indexed read of their pitches (fetchWpblExplorerPitches).
// MAX_PLAYERS caps a view at four. The whole table is read only when the reader asks for the
// league's figures beside their own (`?league=1`) or for a team (`?team=`): every pitch, once, cached.
//
// EVERYTHING RIDES THE ADDRESS (pitchExplorerUrl.ts), so a view can be sent and Back restores it.
// The season is the section's `?season=` through WpblAddressSeasonProvider, as /wpbl/compare's is.
//
// THE CALLS ARE THE SCORER'S. Each pitch's call, count and result come from its letter in the play
// log through `wpbl_pitch_links` (derive/pitchExplorer.ts); TrackMan supplies where it went and how
// it moved. A pitch the linker could not place is drawn under "All pitches" and dropped by any
// filter that asks for a call or a count.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Box, Typography, Dialog, DialogTitle, DialogContent, Popover, Slider, useTheme } from '@mui/material'
import {
  fetchWpblSchedule, getCachedWpblSchedule, fetchWpblTeams, getCachedWpblTeams, fetchWpblAllPlayers, getCachedWpblAllPlayers,
  fetchWpblPlayLog, getCachedWpblPlayLog, fetchWpblExplorerPitches, getCachedWpblExplorerPitches,
  type WpblExplorerPitchRow,
} from './api'
import type { WpblLogPlay } from './api/plays'
import {
  explorerPitches, applyFilters, typeCounts, summarize, summarizeBy, zoneSummaries, resultKey, chronological,
  pitchingTeamOf, battingTeamOf, mixByCount, COUNT_FILTERS, RESULT_FILTERS, RESULT_KEYS, type ExplorerPitch, type ExplorerFilters, type ResultKey,
} from './derive/pitchExplorer'
import {
  readExplorerUrl, explorerSearch, MAX_PLAYERS,
  type ExplorerUrlState, type ExplorerRole, type ColorBy, type SplitBy, type ExplorerView, type ZoneMetric,
} from './pitchExplorerUrl'
import { PITCH_COLORS, SERIES_COLORS, TYPE_ORDER, labelOf, pitchColor } from './pitchPalette'
import { DotChart, ZoneGrid, type ChartDot } from './pitchExplorer/ExplorerChart'
import { ExplorerTable, type TableRow } from './pitchExplorer/ExplorerTable'
import { PitchDetail } from './pitchExplorer/PitchDetail'
import { CountGrid } from './pitchExplorer/CountGrid'
import { SpeedHistogram } from './pitchExplorer/SpeedHistogram'
import { inFrame } from './ZonePlot'
import { WpblAddressSeasonProvider, useWpblSeason } from './SeasonContext'
import { SeasonMenu } from './SeasonMenu'
import { scopedGames, scopedLines, type SeasonScope } from './season'
import { isWpblPitchesPage, wpblPlayerSlug, findWpblPlayerBySlug, wpblGamePath } from './routes'
import { shortDate } from '../lib/format'
import { SegNav, TeamBadge, TYPE_SCALE, TextGhost, FOCUS_RING, hoverOnly, chromePx } from './ui'
import { SECTION_CAPTION_SX } from './cardParts'
import WpblPage from './WpblPage'
import { NameText } from '../ui/NameText'
import { FilterChip, FilterSelect, ChipRow, ActiveFilterChip, filterChipSx } from '../ui/FilterChip'
import { PillGroup } from '../ui/PillGroup'
import { ComparePicker, type ComparePick } from '../ui/compare'
import { InfoDot } from '../ui/InfoDot'
import { useUnits } from '../UnitsContext'
import { fmtSpeed, speedUnit } from '../lib/units'
import { trackImpression, EVENTS } from '../lib/analytics'
import { usePhoneLayout } from '../ui/ModalShell'
import { useIsAdmin } from '../lib/admin'
import type { WpblGame, WpblPlayer, WpblTeam } from './types'

/** Every feed id a set of players has held, joined: the explorer read's cache key. */
const feedKeyOf = (ps: readonly WpblPlayer[]): string =>
  [...new Set(ps.flatMap(p => [...(p.api_ids ?? []), p.api_id]).filter((x): x is string => !!x))].sort().join(',')

/** Result colors from the same palette: the misses warm, the strikes cool, the balls gray. */
const RESULT_COLOR: Record<ResultKey, { light: string; dark: string }> = {
  ball: PITCH_COLORS.Other,
  called: PITCH_COLORS.Fastball,
  whiff: PITCH_COLORS.Slider,
  foul: PITCH_COLORS.ChangeUp,
  out: PITCH_COLORS.Curveball,
  hit: PITCH_COLORS.Splitter,
  none: PITCH_COLORS.Other,
}

const CALL_LABEL: Record<string, string> = {
  ball: 'Ball', called: 'Called strike', swinging: 'Swinging strike', foul: 'Foul', inplay: 'In play', hbp: 'Hit by pitch',
}

/** What a zone grid's two lines are, said once under the grid: "50%" over "of 20" is half of 20. */
const ZONE_KEY: Record<ZoneMetric, string> = {
  pitches: 'Share of pitches in each zone',
  swing: 'Swing%, of the pitches in each zone',
  whiff: 'Whiff%, of the swings in each zone',
  avg: 'AVG, and at-bats ending in each zone',
  ev: 'Average exit speed, and balls in play in each zone',
  hard: 'Hard-hit%, of the balls in play in each zone',
}
/** The same, with the league's figure under each zone's. */
const ZONE_KEY_LEAGUE: Record<ZoneMetric, string> = {
  pitches: 'Share of pitches in each zone; lg: the league',
  swing: 'Swing% in each zone; lg: the league',
  whiff: 'Whiff% in each zone; lg: the league',
  avg: 'AVG in each zone; lg: the league',
  ev: 'Average exit speed in each zone; lg: the league',
  hard: 'Hard-hit% in each zone; lg: the league',
}

/** What the chart highlights: a pitch type, a player (a table row each), or a count ("1-2"). */
type Highlight = { kind: 'type' | 'player' | 'count'; key: string }

/** The accent the zone grid's ramp runs to: the palette's blue, the one slot every theme reads. */
const GRID_ACCENT = PITCH_COLORS.Fastball

export default function WpblPitchExplorerPage({ onNavigate }: {
  /** The shell's navigation for a standalone page: a game or a player opens over this page. */
  onNavigate: (to: string) => void
}) {
  const [games, setGames] = useState<WpblGame[]>(() => getCachedWpblSchedule() ?? [])
  useEffect(() => {
    let cancelled = false
    fetchWpblSchedule().then(g => { if (!cancelled) setGames(g) }).catch(() => { /* the empty state is the error path */ })
    return () => { cancelled = true }
  }, [])
  // OWNER ONLY while it is checked on production (Dec 11, 2026): out of the menu, the footer, the
  // sitemap and search too (morePages.ts, build-sitemap.ts, seo.ts). Cosmetic, like every gate in
  // the client (src/lib/admin.ts): the pitches it reads are public. Ungating is this check, those
  // three lists, the player card's link (PlayerDetail) and OWNER_ROUTES in the layout sweep.
  const owner = useIsAdmin()
  if (!owner) {
    return (
      <WpblPage title="Pitch explorer">
        <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>Not available.</Typography>
      </WpblPage>
    )
  }
  return (
    <WpblAddressSeasonProvider schedule={games}>
      <Explorer games={games} onNavigate={onNavigate} />
    </WpblAddressSeasonProvider>
  )
}

function Explorer({ games, onNavigate }: { games: WpblGame[]; onNavigate: (to: string) => void }) {
  const mode = useTheme().palette.mode
  const { units } = useUnits()
  const phone = usePhoneLayout()
  const { season, cut, schedule, seasonGames } = useWpblSeason(games)
  const [teams, setTeams] = useState<WpblTeam[]>(() => getCachedWpblTeams() ?? [])
  const [players, setPlayers] = useState<WpblPlayer[]>(() => getCachedWpblAllPlayers() ?? [])
  useEffect(() => {
    let cancelled = false
    Promise.all([fetchWpblTeams(), fetchWpblAllPlayers()])
      .then(([t, p]) => { if (!cancelled) { setTeams(t); setPlayers(p) } })
      .catch(() => { /* the empty state is the error path */ })
    return () => { cancelled = true }
  }, [])

  // The play log for the season on screen, held WITH the season it was read for (src/wpbl/CLAUDE.md:
  // a year picked from the menu would otherwise cut last year's plays to nothing for a frame).
  const [log, setLog] = useState<{ season: number | null; plays: WpblLogPlay[] } | null>(() => {
    const held = getCachedWpblPlayLog(season)
    return held ? { season, plays: held } : null
  })
  useEffect(() => {
    let cancelled = false
    fetchWpblPlayLog(season).then(plays => { if (!cancelled) setLog({ season, plays }) })
      .catch(() => { if (!cancelled) setLog({ season, plays: [] }) })
    return () => { cancelled = true }
  }, [season])
  const plays = useMemo(() => (log && log.season === season ? cut(log.plays) : null), [log, season, cut])

  // ─── The reader's choices ──────────────────────────────────────────────────
  const [initial] = useState(() => readExplorerUrl(window.location.search))
  const [role, setRole] = useState<ExplorerRole>(initial.role)
  const [slugs, setSlugs] = useState<string[] | null>(initial.players)
  const [types, setTypes] = useState<string[] | null>(initial.types)
  const [hand, setHand] = useState(initial.hand)
  const [count, setCount] = useState(initial.count)
  const [result, setResult] = useState(initial.result)
  const [speed, setSpeed] = useState(initial.speed)
  const [scope, setScope] = useState<SeasonScope>(initial.scope)
  const [color, setColor] = useState<ColorBy>(initial.color)
  const [split, setSplit] = useState<SplitBy>(initial.split)
  const [view, setView] = useState<ExplorerView>(initial.view)
  const [metric, setMetric] = useState<ZoneMetric>(initial.metric)
  const [vs, setVs] = useState<string | null>(initial.vs)
  const [gameSlug, setGameSlug] = useState<string | null>(initial.game)
  const [teamAbbr, setTeamAbbr] = useState<string | null>(initial.team)
  const [league, setLeague] = useState(initial.league)
  const [selected, setSelected] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [filtersAt, setFiltersAt] = useState<HTMLElement | null>(null)
  const [speedDrag, setSpeedDrag] = useState<[number, number] | null>(null)
  // WHAT THE CHART HIGHLIGHTS: a table row (a pitch type, or a player), a count, or a type chip.
  // Hovering shows it for as long as the pointer stays; a click pins it until the same thing is
  // clicked again or Escape. Not in the address: it is a way of reading the view, not the view.
  const [hoverHl, setHoverHl] = useState<Highlight | null>(null)
  const [pinHl, setPinHl] = useState<Highlight | null>(null)
  const togglePin = (h: Highlight) => {
    setPinHl(cur => (cur && cur.kind === h.kind && cur.key === h.key ? null : h)); used(`highlight-${h.kind}`)
  }
  useEffect(() => {
    if (!pinHl) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) setPinHl(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pinHl])

  // Once per load per control: "did anyone use it" is the question, not how often.
  const used = useCallback((control: string) =>
    trackImpression(EVENTS.WPBL_PAGE_CONTROL, { page: 'pitches', control }, `pitches|${control}`), [])

  // ─── Who can be picked, and who is ────────────────────────────────────────
  // From the season's play log, which is read anyway: everyone who threw to (or batted against)
  // anyone, by plate appearances, the busiest first. Its count, not TrackMan's, orders the list,
  // so a pitcher whose games the radar missed is still offered, and reads "0 pitches" once picked.
  const candidates = useMemo(() => {
    const n = new Map<string, number>()
    for (const p of plays ?? []) {
      if (!p.pitch_sequence) continue
      const id = role === 'pitcher' ? p.pitcher_id : p.batter_id
      if (id) n.set(id, (n.get(id) ?? 0) + 1)
    }
    const byId = new Map(players.map(p => [p.id, p]))
    return [...n.entries()]
      .map(([id, pa]) => ({ player: byId.get(id), pa }))
      .filter((c): c is { player: WpblPlayer; pa: number } => !!c.player)
      .sort((a, b) => b.pa - a.pa || a.player.name.localeCompare(b.player.name))
  }, [plays, players, role])

  // A bare address shows the season's busiest pitcher (or batter); an empty list is the reader's.
  const team = useMemo(() => (teamAbbr ? teams.find(t => t.abbr.toLowerCase() === teamAbbr) ?? null : null), [teams, teamAbbr])
  const chosen: WpblPlayer[] = useMemo(() => {
    if (teamAbbr) return []
    if (slugs == null) return candidates[0] ? [candidates[0].player] : []
    return slugs.map(s => findWpblPlayerBySlug(s, players)).filter((p): p is WpblPlayer => p != null)
  }, [slugs, candidates, players, teamAbbr])
  const chosenIds = useMemo(() => chosen.map(p => p.id), [chosen])
  const slugOf = useCallback((p: WpblPlayer) => wpblPlayerSlug(p, players), [players])

  // ─── The pitches ───────────────────────────────────────────────────────────
  const feedKey = feedKeyOf(chosen)
  const readKey = `${role}:${feedKey}`
  const [rows, setRows] = useState<{ key: string; rows: WpblExplorerPitchRow[] } | null>(() => {
    const held = getCachedWpblExplorerPitches(role, feedKey)
    return held ? { key: readKey, rows: held } : null
  })
  useEffect(() => {
    if (!feedKey) { setRows({ key: readKey, rows: [] }); return }
    let cancelled = false
    const held = getCachedWpblExplorerPitches(role, feedKey)
    if (held) setRows({ key: readKey, rows: held })
    fetchWpblExplorerPitches(role, feedKey).then(r => { if (!cancelled) setRows({ key: readKey, rows: r }) })
      .catch(() => { if (!cancelled) setRows({ key: readKey, rows: [] }) })
    return () => { cancelled = true }
  }, [role, feedKey, readKey])

  // EVERY PITCH, for the league's figures or a team's view: read once, when either is asked for.
  const wantLeague = league || !!teamAbbr
  const [leagueRows, setLeagueRows] = useState<WpblExplorerPitchRow[] | null>(() => getCachedWpblExplorerPitches('league', '') ?? null)
  useEffect(() => {
    if (!wantLeague) return
    let cancelled = false
    fetchWpblExplorerPitches('league', '').then(r => { if (!cancelled) setLeagueRows(r) })
      .catch(() => { if (!cancelled) setLeagueRows([]) })
    return () => { cancelled = true }
  }, [wantLeague])
  const gameById = useMemo(() => new Map(games.map(g => [g.id, g])), [games])

  const ready = rows?.key === readKey && plays != null && players.length > 0 && (!teamAbbr || (leagueRows != null && teams.length > 0))
  const skeleton = !ready

  // Every pitch of the chosen players, in the season and slice on screen. The estimate runs before
  // the cut, over the pitcher's whole record (pitchEstimate.ts needs the mix), as the player card's.
  // A pitch the scorer filed under someone else (TrackMan named another batter on 10 plate
  // appearances of 2026) is that player's, not the chosen one's, so it is left out here.
  // The league's pitches: every pitcher's types estimated over their whole record, which a read of
  // everything can do for a batter's view too.
  const leagueAll = useMemo(() => {
    if (!leagueRows || plays == null || players.length === 0) return null
    return scopedLines(cut(explorerPitches(leagueRows, log?.plays ?? [], players, { estimate: true })), schedule, scope)
  }, [leagueRows, plays, log, players, cut, schedule, scope])

  const scoped = useMemo(() => {
    if (!ready || !rows) return []
    if (team) {
      const side = role === 'pitcher' ? pitchingTeamOf : battingTeamOf
      return (leagueAll ?? []).filter(p => side(p, gameById) === team.id)
    }
    const all = explorerPitches(rows.rows, log?.plays ?? [], players, { estimate: role === 'pitcher' })
    const ids = new Set(chosenIds)
    const mine = all.filter(p => ids.has((role === 'pitcher' ? p.pitcherId : p.batterId) ?? ''))
    return scopedLines(cut(mine), schedule, scope)
  }, [ready, rows, log, players, role, chosenIds, cut, schedule, scope, team, leagueAll, gameById])

  // ONE OPPONENT AND ONE GAME narrow the pitches before the filters, so the speed range and the type
  // chips describe what is left. Each list offers only who (and what) the pitches already hold.
  const opponentOf = useCallback((p: ExplorerPitch) => (role === 'pitcher' ? p.batterId : p.pitcherId), [role])
  const opponents = useMemo(() => {
    const n = new Map<string, number>()
    for (const p of scoped) { const id = opponentOf(p); if (id) n.set(id, (n.get(id) ?? 0) + 1) }
    const byId = new Map(players.map(p => [p.id, p]))
    return [...n.entries()].map(([id, k]) => ({ player: byId.get(id), n: k }))
      .filter((o): o is { player: WpblPlayer; n: number } => !!o.player)
      .sort((a, b) => b.n - a.n || a.player.name.localeCompare(b.player.name))
  }, [scoped, opponentOf, players])
  const vsPlayer = useMemo(() => (vs ? findWpblPlayerBySlug(vs, players) ?? null : null), [vs, players])
  const gameSlugOf = useCallback((g: WpblGame) => (teams.length > 0 ? wpblGamePath(g, teams, games).split('/').pop() ?? g.id : g.id), [teams, games])
  const gamesIn = useMemo(() => {
    const ids = new Set(scoped.map(p => p.game_id))
    return games.filter(g => ids.has(g.id)).sort((a, b) => a.game_date.localeCompare(b.game_date))
  }, [scoped, games])
  const pickedGame = useMemo(() => (gameSlug ? gamesIn.find(g => gameSlugOf(g) === gameSlug) ?? null : null), [gameSlug, gamesIn, gameSlugOf])
  const pool = useMemo(() => scoped.filter(p =>
    (!vsPlayer || opponentOf(p) === vsPlayer.id) && (!pickedGame || p.game_id === pickedGame.id)),
  [scoped, vsPlayer, pickedGame, opponentOf])

  const speedBounds = useMemo((): [number, number] | null => {
    const v = pool.map(p => p.speed).filter((x): x is number => x != null)
    if (v.length === 0) return null
    return [Math.floor(Math.min(...v)), Math.ceil(Math.max(...v))]
  }, [pool])
  // A range kept from another player can miss this one's speeds entirely; it is no filter then, not
  // an empty chart.
  const effSpeed = speed && speedBounds && speed[0] <= speedBounds[1] && speed[1] >= speedBounds[0] ? speed : null
  const typeSet = useMemo(() => (types ? new Set(types) : null), [types])
  const filters: ExplorerFilters = useMemo(() => ({ types: typeSet, hand, count, result, speed: effSpeed }), [typeSet, hand, count, result, effSpeed])
  const filtered = useMemo(() => applyFilters(pool, filters, role), [pool, filters, role])
  // The type chips count what every OTHER filter leaves, so a chip says what picking it would show.
  const chipCounts = useMemo(() => {
    const m = new Map(typeCounts(applyFilters(pool, { ...filters, types: null }, role)).map(t => [t.type, t.n]))
    return m
  }, [pool, filters, role])
  // The pitches a count or result filter leaves out for having no call: said under the chart, so a
  // short count is not read as the player's.
  const noCallOut = useMemo(() => (count === 'all' && result === 'all' ? 0
    : applyFilters(pool, { ...filters, count: 'all', result: 'all' }, role).filter(p => !p.call).length), [pool, filters, count, result, role])
  // The view's pitches in the order thrown, for stepping through them.
  const ordered = useMemo(() => chronological(filtered), [filtered])
  // The mix in each count: every count, whatever the count filter says.
  const countMix = useMemo(() => mixByCount(applyFilters(pool, { ...filters, count: 'all' }, role)), [pool, filters, role])
  const mixTypes = useMemo(() => TYPE_ORDER.filter(t => countMix.some(r => r.byType.has(t))), [countMix])

  // THE LEAGUE under the same filters, over the season on screen (never narrowed to one opponent or
  // one game, which would leave the league a handful of pitches).
  const leagueFiltered = useMemo(() => (league && leagueAll ? applyFilters(leagueAll, filters, role) : null), [league, leagueAll, filters, role])
  const leagueTotal = useMemo(() => (leagueFiltered ? summarize(leagueFiltered) : null), [leagueFiltered])
  const leagueZones = useMemo(() => (leagueFiltered ? {
    zones: zoneSummaries(leagueFiltered),
    located: leagueFiltered.filter(p => p.side != null && p.height != null).length,
  } : null), [leagueFiltered])

  const hasPostseason = useMemo(() => scopedGames(seasonGames, 'postseason').length > 0, [seasonGames])
  const effScope: SeasonScope = hasPostseason ? scope : 'regular'
  useEffect(() => { if (!hasPostseason && scope !== 'regular' && games.length > 0) setScope('regular') }, [hasPostseason, scope, games.length])

  // With one player, "by player" is the same as no split and one color; it reads as the type view.
  const multi = chosen.length > 1
  // A team's view groups its table by player, but has no color or panel per player: there can be a
  // dozen of them.
  const byPlayer = multi || !!team
  const effColor: ColorBy = color === 'player' && !multi ? 'type' : color
  const effSplit: SplitBy = split === 'player' && !multi ? 'none' : split

  // ─── The address bar ───────────────────────────────────────────────────────
  // `replaceState`, never push: changing a filter is not navigation. The shell's own snapshot in
  // the history state is carried through.
  useEffect(() => {
    if (!isWpblPitchesPage(window.location.pathname)) return
    const st: ExplorerUrlState = { role, players: slugs, types, hand, count, result, speed, scope, color, split, view, metric, vs, game: gameSlug, team: teamAbbr, league }
    const url = window.location.pathname + explorerSearch(window.location.search, st)
    if (url !== window.location.pathname + window.location.search) window.history.replaceState(window.history.state, '', url)
  }, [role, slugs, types, hand, count, result, speed, scope, color, split, view, metric, vs, gameSlug, teamAbbr, league])

  // ─── Coloring ──────────────────────────────────────────────────────────────
  const playerColor = useCallback((id: string | null) => {
    const i = id ? chosenIds.indexOf(id) : -1
    return (SERIES_COLORS[i] ?? PITCH_COLORS.Other)[mode]
  }, [chosenIds, mode])
  const whoOf = useCallback((p: ExplorerPitch) => (role === 'pitcher' ? p.pitcherId : p.batterId), [role])
  const nameOf = useMemo(() => {
    const m = new Map(players.map(p => [p.id, p.name]))
    return (id: string | null) => (id ? m.get(id) ?? '—' : '—')
  }, [players])

  const oppName = useCallback((id: string) => nameOf(id), [nameOf])
  const dotOf = useCallback((p: ExplorerPitch): ChartDot => {
    const rk = resultKey(p)
    const c = effColor === 'type' ? pitchColor(p.type, mode)
      : effColor === 'result' ? RESULT_COLOR[rk][mode]
        : playerColor(whoOf(p))
    const opp = role === 'pitcher' ? p.batterId : p.pitcherId
    const bits = [
      `${labelOf(p.type)}${p.estimated ? ' (estimated)' : ''}`,
      p.speed != null ? `${fmtSpeed(p.speed, units)} ${speedUnit(units)}` : null,
      [p.balls != null ? `${p.balls}-${p.strikes}` : null, p.call ? CALL_LABEL[p.call] : 'No call'].filter(Boolean).join(', '),
      opp ? `${role === 'pitcher' ? 'vs' : 'from'} ${oppName(opp)}` : null,
    ].filter(Boolean)
    return {
      p, color: c, label: bits.join(' · '),
      ring: effColor === 'type' ? p.estimated : effColor === 'result' ? rk === 'none' : false,
    }
  }, [effColor, mode, playerColor, whoOf, units, role, oppName])

  // The panels: one zone, or one per player or pitch type.
  const panels = useMemo(() => {
    if (effSplit === 'player') {
      return chosen.map(pl => ({ key: pl.id, label: pl.name, dot: playerColor(pl.id), pitches: filtered.filter(p => whoOf(p) === pl.id) }))
    }
    if (effSplit === 'type') {
      return TYPE_ORDER.map(t => ({ key: t, label: labelOf(t), dot: pitchColor(t, mode), pitches: filtered.filter(p => p.type === t) }))
        .filter(x => x.pitches.length > 0)
    }
    return [{ key: 'all', label: '', dot: undefined as string | undefined, pitches: filtered }]
  }, [effSplit, chosen, filtered, whoOf, playerColor, mode])

  const located = filtered.filter(p => p.side != null && p.height != null)
  const outside = located.filter(p => !inFrame(p.side!, p.height!)).length
  const gamesShown = new Set(filtered.map(p => p.game_id)).size
  const selAt = selected ? ordered.findIndex(p => p.id === selected) : -1
  const sel = selAt >= 0 ? ordered[selAt] : null

  // The highlight as a test on a pitch. One that matches nothing in the view (a pinned type the
  // filters have since removed) is no highlight, rather than a chart faded to nothing.
  const hl = hoverHl ?? pinHl
  const focus = useMemo(() => {
    if (!hl) return null
    const test = hl.kind === 'type' ? (p: ExplorerPitch) => p.type === hl.key
      : hl.kind === 'player' ? (p: ExplorerPitch) => whoOf(p) === hl.key
        : (p: ExplorerPitch) => p.balls != null && `${p.balls}-${p.strikes}` === hl.key
    return filtered.some(test) ? test : null
  }, [hl, filtered, whoOf])
  const rowKind: Highlight['kind'] = byPlayer ? 'player' : 'type'
  // The commonest type drawn first and the rarest last, so a handful of splitters are not buried
  // under two hundred fastballs.
  const drawOrder = useMemo(() => {
    const n = new Map<string, number>()
    for (const p of filtered) n.set(p.type, (n.get(p.type) ?? 0) + 1)
    return (ps: ExplorerPitch[]) => [...ps].sort((a, b) => (n.get(b.type) ?? 0) - (n.get(a.type) ?? 0))
  }, [filtered])
  // The speeds every other filter leaves, for the histogram over the speed range.
  const speedPool = useMemo(() => applyFilters(pool, { ...filters, speed: null }, role), [pool, filters, role])

  // The legend: whatever the dots are colored by, as it appears on the chart.
  const legend = useMemo(() => {
    if (effColor === 'type') {
      return TYPE_ORDER.map(t => ({ key: t, label: labelOf(t), color: pitchColor(t, mode), n: filtered.filter(p => p.type === t).length }))
        .filter(x => x.n > 0)
    }
    if (effColor === 'result') {
      return RESULT_KEYS.map(r => ({ key: r.key, label: r.label, color: RESULT_COLOR[r.key][mode], n: filtered.filter(p => resultKey(p) === r.key).length }))
        .filter(x => x.n > 0)
    }
    return chosen.map(pl => ({ key: pl.id, label: pl.name, color: playerColor(pl.id), n: filtered.filter(p => whoOf(p) === pl.id).length }))
  }, [effColor, filtered, mode, chosen, playerColor, whoOf])
  const ringNote = effColor === 'type' && filtered.some(p => p.estimated) ? 'Ring: type estimated'
    : effColor === 'result' && filtered.some(p => !p.call) ? 'Ring: no call' : null

  // The table: per player when there are several, else per pitch type.
  const tableRows: TableRow[] = useMemo(() => {
    if (byPlayer) {
      // A team's players by how many pitches each threw (or saw), the busiest first.
      const by = summarizeBy(filtered, p => whoOf(p) ?? '', team ? [] : chosenIds)
      return by.filter(r => r.key).map(r => ({
        key: r.key, label: <NameText component="span" name={nameOf(r.key)} sx={{ fontSize: 'inherit', fontWeight: 'inherit' }} />,
        dot: team ? undefined : playerColor(r.key), summary: r.summary,
      }))
    }
    return summarizeBy(filtered, p => p.type, TYPE_ORDER)
      .map(r => ({ key: r.key, label: labelOf(r.key), dot: pitchColor(r.key, mode), summary: r.summary }))
  }, [byPlayer, team, filtered, whoOf, chosenIds, nameOf, playerColor, mode])
  const total = useMemo(() => summarize(filtered), [filtered])

  // ─── Changing things ───────────────────────────────────────────────────────
  const anyFilter = types != null || hand !== 'all' || count !== 'all' || result !== 'all' || speed != null || vs != null || gameSlug != null
  const resetFilters = () => {
    setTypes(null); setHand('all'); setCount('all'); setResult('all'); setSpeed(null); setVs(null); setGameSlug(null); used('reset')
  }
  // A new set of players keeps the filters that mean the same for anyone, and drops the two that
  // name someone else's opponent or game.
  const setPlayersTo = (ps: WpblPlayer[]) => { setSlugs(ps.map(slugOf)); setSelected(null); setVs(null); setGameSlug(null) }
  // The other side of the plate: who is picked, which hand faces them, which speeds they see and who
  // they face all mean something else, so they start over.
  const switchRole = (r: ExplorerRole) => {
    if (r === role) return
    setRole(r); setSlugs(null); setHand('all'); setSpeed(null); setVs(null); setGameSlug(null); setSelected(null); setRows(null); used('role')
    if (color === 'player') setColor('type')
  }
  const pickTeam = (abbr: string | null) => {
    setTeamAbbr(abbr); setSelected(null); setVs(null); setGameSlug(null); used('team')
    if (abbr) { if (color === 'player') setColor('type'); if (split === 'player') setSplit('none') }
  }
  const step = sel ? { at: selAt + 1, of: ordered.length, onStep: (d: -1 | 1) => { const n = ordered[selAt + d]; if (n) setSelected(n.id) } } : undefined
  const toggleType = (t: string) => {
    const present = TYPE_ORDER.filter(x => chipCounts.has(x))
    const on = types ?? present
    const next = on.includes(t) ? on.filter(x => x !== t) : [...on, t]
    // Every type on is no filter at all; none on is not a view anyone wants, so it means all too.
    setTypes(next.length === 0 || present.every(x => next.includes(x)) ? null : TYPE_ORDER.filter(x => next.includes(x)))
    used('type')
  }

  const pickCandidates: ComparePick[] = useMemo(() => {
    const teamById = new Map(teams.map(t => [t.id, t]))
    return candidates.filter(c => !chosenIds.includes(c.player.id)).map(({ player: p, pa }) => {
      const team = p.team_id ? teamById.get(p.team_id) : undefined
      return {
        key: p.id, name: p.name, position: p.position,
        playedText: `${pa} ${role === 'pitcher' ? 'BF' : 'PA'}`,
        badge: team && <TeamBadge team={team} size={20} />,
      }
    })
  }, [candidates, chosenIds, teams, role])

  const handOptions = role === 'pitcher'
    ? [{ value: 'all', label: 'All batters' }, { value: 'L', label: 'vs LHB' }, { value: 'R', label: 'vs RHB' }]
    : [{ value: 'all', label: 'All pitchers' }, { value: 'L', label: 'vs LHP' }, { value: 'R', label: 'vs RHP' }]
  const who = role === 'pitcher' ? 'pitcher' : 'batter'

  // ─── Drawing ───────────────────────────────────────────────────────────────
  const caption = skeleton
    ? <TextGhost>000 pitches · 00 games</TextGhost>
    : <>{filtered.length} {filtered.length === 1 ? 'pitch' : 'pitches'} · {gamesShown} {gamesShown === 1 ? 'game' : 'games'}
      {view === 'dots' && outside > 0 ? ` · ${outside} off the chart` : ''}
      {noCallOut > 0 ? ` · ${noCallOut} with no call left out` : ''}</>
  const speedText = useCallback((mph: number) => fmtSpeed(mph, units), [units])

  const chart = (pitches: ExplorerPitch[], label: string, small: boolean) => view === 'zones'
    ? <ZoneGrid zones={zoneSummaries(pitches)} metric={metric} located={pitches.filter(p => p.side != null && p.height != null).length}
        accent={GRID_ACCENT[mode]} label={label} small={small} speed={speedText} league={leagueZones} />
    : <DotChart dots={drawOrder(pitches).map(dotOf)} label={label} small={small} selected={selected} focus={focus}
        onSelect={id => { setSelected(id); if (id) used('pitch') }} />

  // The filters behind the Filters button, each said on the row as a chip with a way out once on.
  const label = (opts: readonly { value: string; label: string }[], v: string) => opts.find(o => o.value === v)?.label ?? v
  const gameLabel = (g: WpblGame) => {
    const ab = (id: string) => teams.find(t => t.id === id)?.abbr ?? ''
    return `${shortDate(g.game_date)} · ${ab(g.away_team_id)} at ${ab(g.home_team_id)}`
  }
  const activeFilters = [
    hand !== 'all' && { key: 'hand', label: label(handOptions, hand), clear: () => setHand('all') },
    count !== 'all' && { key: 'count', label: label(COUNT_FILTERS, count), clear: () => setCount('all') },
    result !== 'all' && { key: 'result', label: label(RESULT_FILTERS, result), clear: () => setResult('all') },
    vsPlayer && { key: 'vs', label: `vs ${vsPlayer.name}`, clear: () => { setVs(null); setSelected(null) } },
    pickedGame && { key: 'game', label: gameLabel(pickedGame), clear: () => { setGameSlug(null); setSelected(null) } },
  ].filter((x): x is { key: string; label: string; clear: () => void } => !!x)
  const filterRow = (name: string, control: React.ReactNode) => (
    <Box sx={{ display: 'contents' }}>
      <Typography component="span" sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary' }}>{name}</Typography>
      <Box>{control}</Box>
    </Box>
  )
  const sectionHead = (text: string, info: { label: string; text: string[] }, mt = 0) => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt, mb: 0.75 }}>
      <Typography component="h2" sx={{ fontSize: TYPE_SCALE.micro, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'text.secondary' }}>
        {text}
      </Typography>
      <InfoDot label={info.label} text={info.text} />
    </Box>
  )
  // The type chips are the chart's legend when the dots are colored by type: a type with none in
  // the view is left off unless the reader has it picked, so the row says what is on the chart.
  const typeChips = TYPE_ORDER.filter(t => skeleton ? ['Fastball', 'Slider', 'Curveball', 'ChangeUp'].includes(t) : (chipCounts.get(t) ?? 0) > 0 || !!types?.includes(t))

  return (
    <WpblPage title="Pitch explorer" maxWidth="70rem">
      <>
        {/* WHO AND WHEN, one row: the side of the plate, the season, players or a team, the slice. */}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mb: 1.25 }}>
          <SegNav
            options={[{ value: 'pitcher', label: 'Pitchers' }, { value: 'batter', label: 'Batters' }]}
            value={role}
            onChange={v => switchRole(v as ExplorerRole)}
            mb={0}
          />
          <SeasonMenu label="season" />
          {/* Players, or one team's whole staff (or lineup). */}
          <FilterSelect ariaLabel="Players or a team" value={teamAbbr ?? 'players'} active={!!teamAbbr} fitChoice
            options={[
              { value: 'players', label: role === 'pitcher' ? 'Picked pitchers' : 'Picked batters' },
              ...[...teams].sort((a, b) => a.name.localeCompare(b.name)).map(t => ({ value: t.abbr.toLowerCase(), label: t.name })),
            ]}
            onChange={v => pickTeam(v === 'players' ? null : v)} />
          {(hasPostseason || skeleton) && (
            <SegNav
              options={[{ value: 'regular', label: 'Regular' }, { value: 'postseason', label: 'Playoffs' }, { value: 'all', label: 'Both' }]}
              value={effScope}
              onChange={v => { setScope(v as SeasonScope); used('scope') }}
              mb={0}
              size="sm"
            />
          )}
        </Box>

        {/* WHO: a chip per player, colored when the dots are colored by player, and the way to add one. */}
        {!teamAbbr && <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.75, mb: 1.25 }}>
          {/* Until the players are known, a ghost chip for each one coming: one for a bare address,
              which shows the busiest player, so "+ Add" does not slide over when the name lands. */}
          {skeleton && chosen.length === 0 && (slugs == null || slugs.length > 0)
            ? (slugs ?? ['default']).map(s => (
              <Box key={s} sx={{ ...filterChipSx(true), cursor: 'default', gap: 0.6, pr: 0.5 }}>
                <TextGhost>Ayami Sato</TextGhost>
                <Box component="span" aria-hidden sx={{ visibility: 'hidden', px: 0.5, py: 0.25, lineHeight: 1 }}>✕</Box>
              </Box>
            ))
            : chosen.map(p => (
              <Box key={p.id} sx={{ ...filterChipSx(true), cursor: 'default', gap: 0.6, pr: 0.5, maxWidth: '100%', minWidth: 0 }}>
                {effColor === 'player' && <Box aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: playerColor(p.id), flexShrink: 0 }} />}
                <NameText component="span" name={p.name} sx={{ fontSize: 'inherit', fontWeight: 'inherit', color: 'text.primary', minWidth: 0 }} />
                <Box component="button" type="button" aria-label={`Remove ${p.name}`}
                  onClick={() => { setPlayersTo(chosen.filter(x => x.id !== p.id)); used('remove') }}
                  sx={{
                    border: 'none', bgcolor: 'transparent', color: 'text.secondary', cursor: 'pointer', font: 'inherit',
                    lineHeight: 1, px: 0.5, py: 0.25, borderRadius: 999, ...FOCUS_RING,
                    ...hoverOnly({ color: 'text.primary' }),
                  }}>✕</Box>
              </Box>
            ))}
          <Box component="button" type="button" disabled={chosen.length >= MAX_PLAYERS || skeleton}
            onClick={() => { setPicking(true); used('add') }}
            sx={{
              // `font` first: the shorthand resets the size and weight, so after the chip's it undid them.
              font: 'inherit', ...filterChipSx(false), bgcolor: 'transparent',
              '&:disabled': { cursor: 'not-allowed', borderStyle: 'dotted', color: 'text.disabled', borderColor: 'text.disabled' },
            }}>
            + Add {who}
          </Box>
          {chosen.length >= MAX_PLAYERS && (
            <Typography component="span" sx={{ fontSize: TYPE_SCALE.caption, color: 'text.secondary' }}>{MAX_PLAYERS} max</Typography>
          )}
        </Box>}

        {/* THE FILTERS: one button holding the five that narrow by situation, and each one that is on
            said beside it as a chip with a way out. Five dropdowns in a row, each reading "All", was
            most of the clutter above the chart. The types and the speed live with the chart. */}
        <ChipRow mb={2}>
          <Box component="button" type="button" aria-haspopup="dialog" aria-expanded={!!filtersAt}
            onClick={e => { setFiltersAt(e.currentTarget); used('filters') }}
            sx={{ font: 'inherit', ...filterChipSx(activeFilters.length > 0), gap: 0.5 }}>
            Filters{activeFilters.length > 0 ? ` · ${activeFilters.length}` : ''}
            <Box component="span" aria-hidden sx={{ fontSize: '0.7em' }}>▾</Box>
          </Box>
          {activeFilters.map(f => <ActiveFilterChip key={f.key} label={f.label} onClear={() => { f.clear(); used(`clear-${f.key}`) }} />)}
          <FilterChip active={league} onClick={() => { setLeague(!league); used('league') }}>vs League</FilterChip>
          {anyFilter && <FilterChip active={false} onClick={resetFilters}>Reset</FilterChip>}
        </ChipRow>
        <Popover open={!!filtersAt} anchorEl={filtersAt} onClose={() => setFiltersAt(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }} transformOrigin={{ vertical: 'top', horizontal: 'left' }}
          slotProps={{ paper: { sx: { mt: 0.5, p: 1.5, border: '1px solid', borderColor: 'outline' } } }}>
          <Box role="group" aria-label="Filters" sx={{ display: 'grid', gridTemplateColumns: 'auto auto', columnGap: 1.5, rowGap: 1, alignItems: 'center' }}>
            {filterRow(role === 'pitcher' ? 'Batter hand' : 'Pitcher hand', (
              <FilterSelect ariaLabel="Opposing hand" value={hand} active={hand !== 'all'} options={handOptions}
                onChange={v => { setHand(v as ExplorerFilters['hand']); used('hand') }} fitChoice />
            ))}
            {filterRow('Count', (
              <FilterSelect ariaLabel="Count" value={count} active={count !== 'all'} options={COUNT_FILTERS.map(c => ({ ...c }))}
                onChange={v => { setCount(v as ExplorerFilters['count']); used('count') }} fitChoice />
            ))}
            {filterRow('Result', (
              <FilterSelect ariaLabel="Result" value={result} active={result !== 'all'} options={RESULT_FILTERS.map(r => ({ ...r }))}
                onChange={v => { setResult(v as ExplorerFilters['result']); used('result') }} fitChoice />
            ))}
            {filterRow(role === 'pitcher' ? 'Batter' : 'Pitcher', (
              <FilterSelect ariaLabel={role === 'pitcher' ? 'Batter faced' : 'Pitcher faced'} value={vsPlayer ? vs! : 'all'} active={!!vsPlayer} fitChoice
                options={[
                  { value: 'all', label: role === 'pitcher' ? 'Any batter' : 'Any pitcher' },
                  ...(vsPlayer && !opponents.some(o => o.player.id === vsPlayer.id) ? [{ value: vs!, label: `vs ${vsPlayer.name}` }] : []),
                  ...opponents.map(o => ({ value: slugOf(o.player), label: `vs ${o.player.name}` })),
                ]}
                onChange={v => { setVs(v === 'all' ? null : v); setSelected(null); used('vs') }} />
            ))}
            {filterRow('Game', (
              <FilterSelect ariaLabel="Game" value={pickedGame ? gameSlug! : 'all'} active={!!pickedGame} fitChoice
                options={[{ value: 'all', label: 'All games' }, ...gamesIn.map(g => ({ value: gameSlugOf(g), label: gameLabel(g) }))]}
                onChange={v => { setGameSlug(v === 'all' ? null : v); setSelected(null); used('game') }} />
            ))}
          </Box>
        </Popover>

        <Box sx={{
          // The chart's column is a share below lg: a fixed 28rem at 960px with large text left the
          // tables a few pixels wide.
          display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 5fr) minmax(0, 6fr)', lg: 'minmax(0, 28rem) minmax(0, 1fr)' },
          columnGap: 4, rowGap: 2.5, alignItems: 'start',
        }}>
          {/* THE CHART: how it is drawn, the types (its legend), the zone or zones, the speeds. */}
          <Box>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.75, mb: 1 }}>
              <PillGroup
                options={[{ value: 'dots', label: 'Pitches' }, { value: 'zones', label: 'Zones' }]}
                value={view}
                onChange={v => { setView(v as ExplorerView); setSelected(null); used('view') }}
                mb={0}
                dense={phone}
              />
              {view === 'dots' ? (
                <FilterSelect ariaLabel="Color by" value={effColor} active={effColor !== 'type'} fitChoice
                  options={[
                    { value: 'type', label: 'Color: type' },
                    { value: 'result', label: 'Color: result' },
                    ...(multi ? [{ value: 'player', label: `Color: ${who}` }] : []),
                  ]}
                  onChange={v => { setColor(v as ColorBy); used('color') }} />
              ) : (
                <FilterSelect ariaLabel="Zone figure" value={metric} active={metric !== 'pitches'} fitChoice
                  options={[
                    { value: 'pitches', label: 'Pitch %' },
                    { value: 'swing', label: 'Swing%' },
                    { value: 'whiff', label: 'Whiff%' },
                    { value: 'avg', label: 'AVG' },
                    { value: 'ev', label: 'Exit speed' },
                    { value: 'hard', label: 'Hard-hit%' },
                  ]}
                  onChange={v => { setMetric(v as ZoneMetric); used('metric') }} />
              )}
              <FilterSelect ariaLabel="Split" value={effSplit} active={effSplit !== 'none'} fitChoice
                options={[
                  { value: 'none', label: 'One zone' },
                  { value: 'type', label: 'By type' },
                  ...(multi ? [{ value: 'player', label: `By ${who}` }] : []),
                ]}
                onChange={v => { setSplit(v as SplitBy); used('split') }} />
            </Box>

            {/* THE TYPES: a toggle each, which is also the legend while the dots are colored by type.
                Hovering one highlights its pitches; a click takes it off the chart or puts it back. */}
            <ChipRow mb={1}>
              {typeChips.map(t => {
                const n = chipCounts.get(t) ?? 0
                const on = types == null ? n > 0 : types.includes(t)
                return (
                  <Box key={t} sx={{ display: 'flex' }}
                    onMouseEnter={() => { if (on && !skeleton) setHoverHl({ kind: 'type', key: t }) }}
                    onMouseLeave={() => setHoverHl(null)}>
                    <FilterChip active={on && !skeleton} onClick={() => { setHoverHl(null); toggleType(t) }}>
                      <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: pitchColor(t, mode), mr: 0.6, flexShrink: 0, opacity: on || skeleton ? 1 : 0.35 }} />
                      {labelOf(t)}
                      <Box component="span" sx={{ ml: 0.5, fontWeight: 600, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                        {skeleton ? <TextGhost>00</TextGhost> : n}
                      </Box>
                    </FilterChip>
                  </Box>
                )
              })}
            </ChipRow>

            <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 1, mb: 0.5 }}>
              <Typography sx={{ ...SECTION_CAPTION_SX, mb: 0, minWidth: 0 }}>{caption}</Typography>
              {/* The keyboard's way into the chart: the first pitch thrown, then Next from there. */}
              {view === 'dots' && (
                <Box component="button" type="button" disabled={skeleton || ordered.length === 0}
                  onClick={() => { setSelected(ordered[0]?.id ?? null); used('step') }}
                  sx={{
                    font: 'inherit', fontSize: TYPE_SCALE.caption, fontWeight: 700, color: 'text.primary', bgcolor: 'transparent',
                    border: 'none', p: 0.5, borderRadius: 1, cursor: 'pointer', flexShrink: 0, textDecoration: 'underline',
                    ...FOCUS_RING, '&:disabled': { color: 'text.disabled', cursor: 'default', textDecoration: 'none' },
                  }}>
                  First pitch ›
                </Box>
              )}
            </Box>

            {effSplit === 'none' || skeleton ? (
              // The grid is cropped to its zones, so it is drawn narrower to stand about as tall.
              <Box sx={{ maxWidth: chromePx(view === 'zones' ? 320 : 470), mx: 'auto' }}>
                {chart(skeleton ? [] : filtered, skeleton ? 'Pitch locations' : `${filtered.length} pitch locations`, false)}
              </Box>
            ) : (
              // Two across, except a zone grid on a phone: half a phone leaves its figures too small
              // to read, where a dot chart still reads as a shape.
              <Box sx={{
                display: 'grid', gap: 1.5,
                gridTemplateColumns: phone && view === 'zones' ? `minmax(0, ${chromePx(300)})` : 'repeat(2, minmax(0, 1fr))',
                justifyContent: 'center',
              }}>
                {panels.map(pn => (
                  <Box key={pn.key} sx={{ minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
                      {pn.dot && <Box aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: pn.dot, flexShrink: 0 }} />}
                      <NameText component="span" name={pn.label} sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 800, minWidth: 0 }} />
                    </Box>
                    <Typography sx={{ fontSize: TYPE_SCALE.caption, color: 'text.secondary', fontVariantNumeric: 'tabular-nums', mb: 0.4 }}>
                      {pn.pitches.length} {pn.pitches.length === 1 ? 'pitch' : 'pitches'}
                    </Typography>
                    {chart(pn.pitches, `${pn.label}: ${pn.pitches.length} pitch locations`, true)}
                  </Box>
                ))}
              </Box>
            )}

            {/* The legend only where the type chips are not it: dots colored by result or player. */}
            {view === 'dots' && !skeleton && (effColor !== 'type' || ringNote) && (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.5, mt: 1, justifyContent: 'center' }}>
                {effColor !== 'type' && legend.map(l => (
                  <Box key={l.key} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
                    <Box aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: l.color, flexShrink: 0 }} />
                    <Typography component="span" sx={{ fontSize: TYPE_SCALE.caption, fontWeight: 600 }}>{l.label}</Typography>
                    <Typography component="span" sx={{ fontSize: TYPE_SCALE.caption, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{l.n}</Typography>
                  </Box>
                ))}
                {ringNote && <Typography component="span" sx={{ fontSize: TYPE_SCALE.caption, color: 'text.secondary' }}>{ringNote}</Typography>}
              </Box>
            )}
            {view === 'zones' && (
              <Typography sx={{ fontSize: TYPE_SCALE.caption, color: 'text.secondary', textAlign: 'center', mt: 1 }}>
                {(leagueZones ? ZONE_KEY_LEAGUE : ZONE_KEY)[metric]}
              </Typography>
            )}

            {/* SPEED: what the pitches' speeds look like, and the range kept, on one axis. */}
            {/* Inset by half a thumb, so the thumb at either end stays inside the column; full width,
                the right one hung 5px off a phone's screen and the page scrolled sideways. */}
            <Box sx={{ mt: 2, maxWidth: chromePx(470), mx: 'auto', px: 1 }}>
              <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', mb: 0.25 }}>
                <Typography component="span" id="pitch-speed-label" sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary' }}>Speed</Typography>
                <Typography component="span" sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                  {skeleton || !speedBounds ? <TextGhost>00–00 mph</TextGhost>
                    : `${fmtSpeed((speedDrag ?? effSpeed)?.[0] ?? speedBounds[0], units, 0)}–${fmtSpeed((speedDrag ?? effSpeed)?.[1] ?? speedBounds[1], units, 0)} ${speedUnit(units)}`}
                </Typography>
              </Box>
              <SpeedHistogram pitches={skeleton ? [] : speedPool} bounds={speedBounds} range={speedDrag ?? effSpeed} mode={mode} />
              <SpeedRange bounds={speedBounds} value={effSpeed} disabled={skeleton}
                onCommit={v => { setSpeed(v); used('speed') }} onDrag={setSpeedDrag} />
            </Box>
          </Box>

          {/* WHAT THEY DID: the picked pitch, the table, the mix by count. */}
          <Box sx={{ minWidth: 0 }}>
            {sel && (
              <PitchDetail pitch={sel} games={schedule} teams={teams} players={players} role={role}
                onClose={() => setSelected(null)} onNavigate={onNavigate} step={step} scrollIntoView={phone} />
            )}
            {sectionHead(byPlayer ? (role === 'pitcher' ? 'By pitcher' : 'By batter') : 'By pitch type', {
              label: 'About the columns',
              text: [
                "Zone%: located pitches inside the batter's own strike zone, any part of the ball. Swing%: swings per pitch. Chase%: swings at pitches outside the zone.",
                "Each batter's zone runs from the knee to midway up the torso by their height (5'6\" where it is not known). Pitches are drawn relative to it, on one box.",
                'Whiff%: misses per swing. CSW%: called strikes and whiffs per pitch. EV: average exit speed of balls in play.',
                'AVG and SLG: on at-bats that ended on these pitches. K and BB: plate appearances they ended.',
                "Calls are the official scorer's. Pitches with no call count toward Pitches, Velo and Zone% only.",
                'Hover a row to highlight its pitches on the chart; click to keep it.',
              ],
            })}
            <ExplorerTable head={byPlayer ? (role === 'pitcher' ? 'Pitcher' : 'Batter') : 'Pitch'} rows={tableRows} total={total}
              league={league ? leagueTotal ?? 'loading' : null} skeleton={skeleton}
              active={hl?.kind === rowKind ? hl.key : null} pinned={pinHl?.kind === rowKind ? pinHl.key : null}
              onHover={k => setHoverHl(k ? { kind: rowKind, key: k } : null)}
              onPick={k => togglePin({ kind: rowKind, key: k })} />
            {!skeleton && chosen.length === 0 && !team && (
              <Typography sx={{ color: 'text.secondary', fontSize: TYPE_SCALE.body, py: 2 }}>No {who} picked</Typography>
            )}
            {!skeleton && countMix.length > 0 && (
              <>
                {sectionHead('Pitch mix by count', {
                  label: 'About the pitch mix',
                  text: [
                    "Each count's pitches by type. Every count, whatever the count filter.",
                    'Hover a count to highlight its pitches on the chart; click to keep it.',
                    'Pitches with no call have no count and are not here.',
                  ],
                }, 3)}
                <CountGrid rows={countMix} types={mixTypes} mode={mode}
                  active={hl?.kind === 'count' ? hl.key : null} pinned={pinHl?.kind === 'count' ? pinHl.key : null}
                  onHover={c => setHoverHl(c ? { kind: 'count', key: c } : null)}
                  onPick={c => togglePin({ kind: 'count', key: c })} />
              </>
            )}
          </Box>
        </Box>

        <Dialog open={picking} onClose={() => setPicking(false)} maxWidth="xs" fullWidth fullScreen={phone}>
          <DialogTitle sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 800, pb: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
            Add {who}
            {/* Full screen on a phone, where there is no backdrop to tap and no Escape key. */}
            <Box component="button" type="button" aria-label="Close" onClick={() => setPicking(false)} sx={{
              border: 'none', bgcolor: 'transparent', color: 'text.secondary', cursor: 'pointer', font: 'inherit',
              fontSize: TYPE_SCALE.title, lineHeight: 1, p: 0.75, borderRadius: 999, ...FOCUS_RING, ...hoverOnly({ color: 'text.primary' }),
            }}>✕</Box>
          </DialogTitle>
          <DialogContent>
            <ComparePicker
              candidates={pickCandidates}
              onPick={id => {
                const p = players.find(x => x.id === id)
                if (p) setPlayersTo([...chosen, p].slice(0, MAX_PLAYERS))
                setPicking(false)
              }}
            />
          </DialogContent>
        </Dialog>
      </>
    </WpblPage>
  )
}

/** The speed range, held while dragging and handed up on release, so the chart is not recomputed
 *  for every step of the thumb. Null is every speed. */
function SpeedRange({ bounds, value, disabled, onCommit, onDrag }: {
  bounds: [number, number] | null
  value: readonly [number, number] | null
  disabled: boolean
  onCommit: (v: [number, number] | null) => void
  /** The range while the thumb moves, so the figures above and the histogram follow it. */
  onDrag: (v: [number, number] | null) => void
}) {
  const { units } = useUnits()
  const lo = bounds?.[0] ?? 40, hi = bounds?.[1] ?? 70
  const shown: [number, number] = value ? [Math.max(lo, value[0]), Math.min(hi, value[1])] : [lo, hi]
  const [drag, setDrag] = useState<[number, number] | null>(null)
  const v = drag ?? shown
  const text = (x: number) => fmtSpeed(x, units, 0)
  return (
      <Slider
        value={v}
        min={lo}
        max={Math.max(hi, lo + 1)}
        step={1}
        disabled={disabled || !bounds}
        onChange={(_, nv) => { setDrag(nv as [number, number]); onDrag(nv as [number, number]) }}
        onChangeCommitted={(_, nv) => {
          const [a, b] = nv as [number, number]
          setDrag(null); onDrag(null)
          onCommit(a <= lo && b >= hi ? null : [a, b])
        }}
        getAriaLabel={i => (i === 0 ? 'Slowest speed' : 'Fastest speed')}
        getAriaValueText={x => `${text(x)} ${speedUnit(units)}`}
        size="small"
        // The rail spans the histogram's width, so a thumb sits under the bar of the speed it names.
        sx={{ display: 'block', py: 1, mt: -0.5 }}
      />
  )
}
