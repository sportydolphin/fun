import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Box, Typography } from '@mui/material'
import { ChipRow, FilterChip } from '../ui/FilterChip'
import { InfoDot } from '../ui/InfoDot'
import { NameText } from '../ui/NameText'
import { CARD_BORDER, TYPE_SCALE } from './ui'
import { supabase } from '../lib/supabase'
import { safe } from './api/core'
import { fetchWpblAllPlayers, fetchWpblPlayerSeasons, fetchWpblSchedule, fetchWpblTeams, fetchWpblTrackedBoard, type WpblTrackedBoardRead } from './api'
import { countsInStandings, seasonOf, standingsFinals } from './season'
import { useWpblRosterMoves } from './useRosterMoves'
import { useEraBasis } from './EraBasisContext'
import { battingFromCounts, fmtPct, fmtRate } from './stats'
import { joinMoves } from './rosterMoveNames'
import { DRAFT_ORDER_2027, DRAFT_POOL_RETURNING, ROSTERS_2026, ROSTER_SEASON, ROSTER_SIZE, club2026, heldPlayers } from './offseason2027'
import { wobaContext } from './derive/linearWeights'
import { fmtOdds, pythagenpat } from './derive/seriesOdds'
import { SEMIFINAL_PAIRS } from './derive/seeding'
import { winsNeeded } from './derive/series'
import { LEAGUE_ROW, type WpblPlayerSeasonRow } from './derive/playerSeasons'
import {
  BAT_KEYS, PIT_KEYS, REPLACEMENT_AFTER_ROUND, TRACKED_EVIDENCE, applyTracked, batEvents, blendSeasons, depthChart, hitterRuns, pitEvents,
  pitcherRuns, playingTimeCurve, posterior, ratingDraws, runValuer, seasonOdds, projectHitter, projectPitcher, regressionPoints, replacementRates,
  returningProduction, seasonProgress, trackedBlend, trackedLines, worldCupEvents, worldCupTranslation,
  type BatKey, type BatProjection, type Events, type PitKey, type PitProjection, type RateModel, type TeamSlots, type TrackedBlend, type TrackedFigure,
  type TrackedLine, type Translation,
} from './derive/projections'
import { TRACKED_STATS } from './derive/trackedSeasonRow'
import type { InternationalEvent } from '../intl/wbsc/international'
import type { WpblGame, WpblPlayer, WpblTeam } from './types'

// /admin → Projections: the 2027 projections while they are built, owner-only because a team is
// still mostly unsigned (6 to 9 of 20 when this opened, Nov 20, 2026), and a projected roster that
// is half empty reads as a ranking it is not. The model is derive/projections.ts, which says why
// every constant is what it is. Public once the draft and free agency fill the rosters.

/** The season projected FROM: the one before the rosters being built. */
const FROM = ROSTER_SEASON - 1

const WC_WEIGHTS = [
  { value: 0, label: 'No World Cup' },
  { value: 0.5, label: 'World Cup at half' },
  { value: 1, label: 'World Cup in full' },
]

type Show = 'rostered' | 'pool' | 'all'

interface WcRow { wpbl_player_id: string; events: InternationalEvent[] }

const pct = (n: number, d: number) => (d > 0 ? `${Math.round((100 * n) / d)}%` : '—')

export default function AdminProjections() {
  const [rows, setRows] = useState<{ rows: WpblPlayerSeasonRow[]; current: boolean } | null>(null)
  const [players, setPlayers] = useState<WpblPlayer[]>([])
  const [teams, setTeams] = useState<WpblTeam[]>([])
  const [wc, setWc] = useState<WcRow[]>([])
  const [weight, setWeight] = useState(0.5)
  const [tracked, setTracked] = useState<WpblTrackedBoardRead | null>(null)
  // The season the rosters are for, once it is played: its lines, its radar and its schedule.
  const [now, setNow] = useState<{ rows: WpblPlayerSeasonRow[]; tracked: WpblTrackedBoardRead | null; games: WpblGame[] }>({ rows: [], tracked: null, games: [] })
  const [useTracked, setUseTracked] = useState(true)
  const [show, setShow] = useState<Show>('rostered')
  const moves = useWpblRosterMoves()
  const { fmtEra } = useEraBasis()

  useEffect(() => {
    let alive = true
    void Promise.all([
      fetchWpblPlayerSeasons(FROM),
      fetchWpblAllPlayers(),
      fetchWpblTeams(),
      fetchWpblTrackedBoard(FROM, 'regular'),
      fetchWpblPlayerSeasons(ROSTER_SEASON),
      fetchWpblTrackedBoard(ROSTER_SEASON, 'regular'),
      fetchWpblSchedule(),
      // One row per player with a World Cup, a few dozen: no paging needed, ordered all the same.
      safe<WcRow[]>('world cup lines', () =>
        supabase.from('wbsc_world_cup_lines').select('wpbl_player_id,events').order('wpbl_player_id'), []),
    ]).then(([r, p, t, tr, nr, ntr, g, w]) => {
      if (!alive) return
      setRows(r); setPlayers(p); setTeams(t); setTracked(tr); setWc(w)
      setNow({
        rows: nr.rows.filter(x => x.scope === 'regular' && x.player_id !== LEAGUE_ROW),
        tracked: ntr,
        games: g.filter(x => seasonOf(x) === ROSTER_SEASON && countsInStandings(x)),
      })
    })
    return () => { alive = false }
  }, [])

  const held = useMemo(() => heldPlayers(joinMoves(moves ?? [], players)), [moves, players])
  const clubOf = (id: string) => held.get(id) ?? club2026(id)

  const model = useMemo(() => {
    if (!rows) return null
    const regular = rows.rows.filter(r => r.scope === 'regular')
    const league = regular.find(r => r.player_id === LEAGUE_ROW)
    const own = regular.filter(r => r.player_id !== LEAGUE_ROW)
    if (!league?.batting || !league.pitching) return null
    const bat = new Map(own.filter(r => r.batting).map(r => [r.player_id, batEvents(r.batting!)]))
    const pit = new Map(own.filter(r => r.pitching && r.pitching.bf > 0).map(r => [r.player_id, pitEvents(r.pitching!)]))
    const batNow = new Map(now.rows.filter(r => r.batting).map(r => [r.player_id, batEvents(r.batting!)]))
    const pitNow = new Map(now.rows.filter(r => r.pitching && r.pitching.bf > 0).map(r => [r.player_id, pitEvents(r.pitching!)]))
    // How far into ROSTER_SEASON: the FROM line and every World Cup age by this share of a year.
    const progress = seasonProgress(standingsFinals(now.games).length, now.games.length)
    const cup = new Map(wc.map(w => [w.wpbl_player_id, worldCupEvents(w.events, FROM + progress)]))
    // The draft pool's declared players: no WPBL line, so the World Cup is all there is. The
    // translation below needs both lines, so they never enter it.
    for (const p of players) {
      if (p.pool?.world_cup && !cup.has(p.id)) cup.set(p.id, worldCupEvents(p.pool.world_cup, FROM + progress))
    }
    const batModel = regressionPoints(BAT_KEYS, [...bat.values()])
    const pitModel = regressionPoints(PIT_KEYS, [...pit.values()])
    // The center for a player with no line anywhere: the FROM season's picks after the rounds a team keeps.
    const late = (id: string) => (players.find(p => p.id === id)?.draft_round ?? 0) > REPLACEMENT_AFTER_ROUND
    const batRepl = replacementRates(BAT_KEYS, [...bat].filter(([id]) => late(id)).map(([, e]) => e))
    const pitRepl = replacementRates(PIT_KEYS, [...pit].filter(([id]) => late(id)).map(([, e]) => e))
    const batT = worldCupTranslation(BAT_KEYS, [...bat].flatMap(([id, e]) => {
      const c = cup.get(id)?.bat; return c ? [{ wpbl: e, wc: c }] : []
    }))
    const pitT = worldCupTranslation(PIT_KEYS, [...pit].flatMap(([id, e]) => {
      const c = cup.get(id)?.pit; return c ? [{ wpbl: e, wc: c }] : []
    }))
    // A full season for the ranges: an everyday hitter's share of the league's trips, a starter's.
    const clubs = DRAFT_ORDER_2027.length
    const hitterN = Math.round(batEvents(league.batting).n / (clubs * 9))
    const pitcherN = Math.round(pitEvents(league.pitching).n / (clubs * 4))
    // The stored tracked figures, only while current: stale ones would blend last week's radar into
    // this week's lines.
    const figs = (board: WpblTrackedBoardRead | null, role: string) => new Map((board?.current ? board.rows : []).filter(r => r.role === role)
      .map(r => [r.player_id, new Map<string, TrackedFigure>(r.stats.map(s => [s.key, { value: s.value, n: s.n }]))]))
    const batFigs = figs(tracked, 'hitting'), pitFigs = figs(tracked, 'pitching')
    const batFigsNow = figs(now.tracked, 'hitting'), pitFigsNow = figs(now.tracked, 'pitching')
    const batLines = trackedLines(TRACKED_EVIDENCE.bat, [...bat], batFigs, batModel)
    const pitLines = trackedLines(TRACKED_EVIDENCE.pit, [...pit], pitFigs, pitModel)
    // Each player's own line in each role: ROSTER_SEASON's with FROM's at its age (`blendSeasons`).
    // The radar is blended into each season's line by that season's figures, on FROM's fitted lines:
    // a few weeks of the new season is too few players to fit a line on, and the figure means the same.
    const lines = <K extends string>(keys: readonly K[], from: Map<string, Events<K>>, cur: Map<string, Events<K>>) =>
      (id: string, blendFrom: TrackedBlend<K> | null, blendNow: TrackedBlend<K> | null) => {
        const a = cur.get(id), b = from.get(id)
        return blendSeasons(keys, a ? applyTracked(keys, a, blendNow) : null, b ? applyTracked(keys, b, blendFrom) : null, progress)
      }
    const batLine = lines(BAT_KEYS, bat, batNow), pitLine = lines(PIT_KEYS, pit, pitNow)
    // Trips in either season, for who has a line at all and in which role.
    const trips = (from: Map<string, { n: number }>, cur: Map<string, { n: number }>) =>
      new Map([...new Set([...from.keys(), ...cur.keys()])].map(id => [id, { n: (from.get(id)?.n ?? 0) + (cur.get(id)?.n ?? 0) }]))
    return {
      league, own, bat: trips(bat, batNow), pit: trips(pit, pitNow), batFrom: bat, pitFrom: pit, batLine, pitLine, progress,
      cup, batModel, pitModel, batRepl, pitRepl, batT, pitT, hitterN, pitcherN,
      batFigs, pitFigs, batFigsNow, pitFigsNow, batLines, pitLines,
    }
  }, [rows, wc, tracked, players, now])

  const byId = useMemo(() => new Map(players.map(p => [p.id, p])), [players])
  // The draft pool: the league's returning list and the players it named since, less anyone a team
  // has taken. A pool player's position is the league's for the draft where the post gives one.
  const poolIds = useMemo(() => [...DRAFT_POOL_RETURNING.map(p => p.id), ...players.filter(p => p.pool).map(p => p.id)]
    .filter(id => byId.has(id) && !held.has(id)), [players, byId, held])
  const pool = useMemo(() => new Set(poolIds), [poolIds])
  const positionOf = useCallback((id: string) => {
    const p = byId.get(id)
    return p ? DRAFT_POOL_RETURNING.find(x => x.id === id)?.pos ?? p.position : undefined
  }, [byId])
  const teamName = (id: string | null) => (id ? teams.find(t => t.id === id)?.name ?? id : '—')

  // One posterior per player per role, shared by the lists and the team card so both read the same
  // player the same way under every setting.
  const posts = useMemo(() => {
    if (!model) return null
    const bat = (id: string) => {
      const c = model.cup.get(id)?.bat ?? null
      const blend = (figs: typeof model.batFigs) => useTracked ? trackedBlend(model.batLines, TRACKED_EVIDENCE.bat, figs.get(id)) : null
      const ownLine = model.batLine(id, blend(model.batFigs), blend(model.batFigsNow))
      return posterior(BAT_KEYS, model.batModel, ownLine,
        c ? { events: c, translation: model.batT, weight } : null, null,
        ownLine || c ? null : model.batRepl)
    }
    const pit = (id: string) => {
      const c = model.cup.get(id)?.pit ?? null
      const blend = (figs: typeof model.pitFigs) => useTracked ? trackedBlend(model.pitLines, TRACKED_EVIDENCE.pit, figs.get(id)) : null
      const ownLine = model.pitLine(id, blend(model.pitFigs), blend(model.pitFigsNow))
      return posterior(PIT_KEYS, model.pitModel, ownLine,
        c ? { events: c, translation: model.pitT, weight } : null, null,
        ownLine || c ? null : model.pitRepl)
    }
    return { bat, pit }
  }, [model, weight, useTracked])

  const hitters = useMemo(() => {
    if (!model || !posts) return []
    const ids = new Set([...model.bat.keys(), ...[...model.cup].filter(([, c]) => c.bat).map(([id]) => id), ...unproven([...held.keys(), ...poolIds], model, positionOf, 'bat')])
    return [...ids].filter(id => byId.has(id) && (show === 'all' || (show === 'pool' ? pool.has(id) : held.has(id)))).map(id => {
      const post = posts.bat(id)
      const p: BatProjection = projectHitter(post, model.batModel,
        { counts: model.league.batting!, weights: model.league.weights?.woba ?? null },
        { n: model.hitterN, seed: hash(id) })
      return { id, own: post.own, wc: post.wc, p }
    }).filter(h => h.own >= 10 || h.wc >= 10 || (h.own === 0 && h.wc === 0)).sort((a, b) => (b.p.wrcPlus ?? 0) - (a.p.wrcPlus ?? 0))
  }, [model, posts, byId, held, show, pool, poolIds, positionOf])

  const pitchers = useMemo(() => {
    if (!model || !posts) return []
    const ids = new Set([...model.pit.keys(), ...[...model.cup].filter(([, c]) => c.pit).map(([id]) => id), ...unproven([...held.keys(), ...poolIds], model, positionOf, 'pit')])
    return [...ids].filter(id => byId.has(id) && (show === 'all' || (show === 'pool' ? pool.has(id) : held.has(id)))).map(id => {
      const post = posts.pit(id)
      const p: PitProjection = projectPitcher(post, model.pitModel,
        { counts: model.league.pitching!, weights: model.league.weights?.fip ?? null },
        { n: model.pitcherN, seed: hash(id) })
      return { id, own: post.own, wc: post.wc, p }
    }).filter(h => h.own >= 10 || h.wc >= 10 || (h.own === 0 && h.wc === 0)).sort((a, b) => (a.p.fip ?? 99) - (b.p.fip ?? 99))
  }, [model, posts, byId, held, show, pool, poolIds, positionOf])

  const strength = useMemo(() => {
    if (!model || !posts) return null
    const lgBat = { counts: model.league.batting!, weights: model.league.weights?.woba ?? null }
    const ctx = wobaContext(battingFromCounts(lgBat.counts), lgBat.weights)
    // One start per team-game, so the league's starts count its team-games.
    const games = model.league.pitching!.gs
    if (!ctx || games <= 0) return null
    const paPerGame = batEvents(lgBat.counts).n / games
    const bfPerGame = model.league.pitching!.bf / games
    // The curve from the FROM season's rosters: each team's players' trips, ranked within the team.
    const batCurve = playingTimeCurve(DRAFT_ORDER_2027.map(t => (ROSTERS_2026[t] ?? []).map(id => model.batFrom.get(id)?.n ?? 0).filter(n => n > 0)))
    const pitCurve = playingTimeCurve(DRAFT_ORDER_2027.map(t => (ROSTERS_2026[t] ?? []).map(id => model.pitFrom.get(id)?.n ?? 0).filter(n => n > 0)))
    const valuer = runValuer(lgBat)
    if (!valuer) return null
    const replBatPost = posterior(BAT_KEYS, model.batModel, null, null, null, model.batRepl)
    const replPitPost = posterior(PIT_KEYS, model.pitModel, null, null, null, model.pitRepl)
    const replBat = hitterRuns(replBatPost, lgBat) ?? 0
    const replPit = pitcherRuns(replPitPost, lgBat) ?? 0
    // A player takes a spot in a role their listed position names, or where they have a line to go
    // on: 10 trips, the lists' floor, or a World Cup line. Without the floor a pitcher's one plate
    // appearance regressed to a league-average hitter, worth more than the replacement in an open
    // lineup spot, and every pitcher in the pool read as a bat too.
    const plays = (id: string, role: 'bat' | 'pit') => roles(positionOf(id))[role]
      || (model[role].get(id)?.n ?? 0) >= 10 || !!model.cup.get(id)?.[role]
    const chart = (ids: readonly string[]) => ({
      hit: depthChart(ids.filter(id => plays(id, 'bat')).map(id => ({ id, value: hitterRuns(posts.bat(id), lgBat) ?? replBat })), batCurve, replBat),
      pit: depthChart(ids.filter(id => plays(id, 'pit')).map(id => ({ id, value: pitcherRuns(posts.pit(id), lgBat) ?? replPit })), pitCurve, replPit),
    })
    // Calibrated on the FROM season's own rosters, whose teams must average a league-average team:
    // best first puts the most trips on the best projections, which real lineups only partly do, and
    // the rates-to-runs read sits a little over zero. Unadjusted, every 2026 team projected over .500
    // (about +0.76 runs scored and -0.47 allowed a game). Subtracting the mean puts that league back
    // at average and leaves the gaps between teams as measured.
    const before = DRAFT_ORDER_2027.map(t => chart(ROSTERS_2026[t] ?? []))
    const biasHit = before.reduce((s, c) => s + c.hit.value, 0) / before.length
    const biasPit = before.reduce((s, c) => s + c.pit.value, 0) / before.length
    const runs = (hit: number, pit: number) => ({
      rs: (ctx.lgRPerPA + hit - biasHit) * paPerGame,
      ra: (ctx.lgRPerPA - pit + biasPit) * bfPerGame,
    })
    const project = (ids: readonly string[]) => {
      const { hit, pit } = chart(ids)
      return { hit, pit, ...runs(hit.value, pit.value) }
    }
    const teams = DRAFT_ORDER_2027.map(team => {
      const ids = [...held].filter(([id, t]) => t === team && byId.has(id)).map(([id]) => id)
      const p = project(ids)
      // The same chart for the rating draws: an open rank is an unknown player at the No line center.
      const slots: TeamSlots = {
        hit: p.hit.slots.filter(x => x.share > 0).map(x => ({ share: x.share, post: x.id ? posts.bat(x.id) : replBatPost })),
        pit: p.pit.slots.filter(x => x.share > 0).map(x => ({ share: x.share, post: x.id ? posts.pit(x.id) : replPitPost })),
      }
      return { team, ids, players: ids.length, ...p, w: pythagenpat(p.rs, p.ra, 1), slots }
    })
    const draws = ratingDraws(teams.map(t => t.slots), valuer, (_, hit, pit) => {
      const r = runs(hit, pit)
      return pythagenpat(r.rs, r.ra, 1)
    })
    const wRange = teams.map((_, i) => {
      const xs = draws.map(d => d[i]).sort((a, b) => a - b)
      return { p10: xs[Math.floor(0.1 * xs.length)], p90: xs[Math.floor(0.9 * xs.length)] }
    })
    // What a player adds to a team: its projected run difference a game with them, less without.
    // They take whatever rank their projection earns, pushing everyone below down a rank, so a
    // team with open spots gains more from the same player than a full one.
    const gain = (team: (typeof teams)[number], id: string) => {
      const p = project([...team.ids, id])
      return (p.rs - p.ra) - (team.rs - team.ra)
    }
    return { teams, gain, draws, wRange }
  }, [model, posts, held, byId, positionOf])

  const standings = useMemo(() => {
    if (!model || !strength) return []
    // The FROM season's format, until the league publishes the next one: every pair met equally, so
    // the games per pair are the league's games (one start a side) over its pairs.
    const n = strength.teams.length
    const gamesPerPair = Math.round(model.league.pitching!.gs / 2 / (n * (n - 1) / 2))
    // Once ROSTER_SEASON has a schedule, its own games: the finals as they ended, the rest played out.
    const at = new Map<string, number>(strength.teams.map((t, i) => [t.team, i]))
    const pair = (g: WpblGame) => {
      const h = at.get(g.home_team_id), a = at.get(g.away_team_id)
      return h == null || a == null ? null : [h, a] as const
    }
    const finals = standingsFinals(now.games)
    const done = new Set(finals.map(g => g.id))
    const wins = strength.teams.map(() => 0), played = strength.teams.map(() => 0)
    for (const g of finals) {
      const p = pair(g)
      if (!p) continue
      wins[g.home_score! > g.away_score! ? p[0] : p[1]]++
      played[p[0]]++; played[p[1]]++
    }
    const remaining = now.games.filter(g => !done.has(g.id)).flatMap(g => { const p = pair(g); return p ? [p] : [] })
    const schedule = now.games.length ? { wins, remaining } : undefined
    const odds = seasonOdds(strength.draws, {
      gamesPerPair, schedule, pairs: SEMIFINAL_PAIRS, semiWins: winsNeeded('semifinal'), finalWins: winsNeeded('championship'),
    })
    const games = (i: number) => schedule ? played[i] + remaining.filter(([a, b]) => a === i || b === i).length : gamesPerPair * (n - 1)
    return strength.teams.map((t, i) => ({ team: t.team, games: games(i), ...odds[i] })).sort((a, b) => b.wins - a.wins)
  }, [model, strength, now])

  const board = useMemo(() => {
    if (!model || !posts || !strength) return []
    const lgBat = { counts: model.league.batting!, weights: model.league.weights?.woba ?? null }
    const lgPit = { counts: model.league.pitching!, weights: model.league.weights?.fip ?? null }
    return poolIds.map(id => {
      const r = roles(positionOf(id))
      const bat = r.bat || (model.bat.get(id)?.n ?? 0) >= 10 || model.cup.get(id)?.bat
      const pit = r.pit || (model.pit.get(id)?.n ?? 0) >= 10 || model.cup.get(id)?.pit
      const gains = strength.teams.map(t => strength.gain(t, id))
      return {
        id, pos: positionOf(id) ?? null,
        pa: model.batFrom.get(id)?.n ?? 0, bf: model.pitFrom.get(id)?.n ?? 0, wc: model.cup.has(id),
        wrc: bat ? projectHitter(posts.bat(id), model.batModel, lgBat, { n: model.hitterN, draws: 1 }).wrcPlus : null,
        fip: pit ? projectPitcher(posts.pit(id), model.pitModel, lgPit, { n: model.pitcherN, draws: 1 }).fip : null,
        gains, mean: gains.reduce((s, g) => s + g, 0) / gains.length,
      }
    }).sort((a, b) => b.mean - a.mean)
  }, [model, posts, strength, poolIds, positionOf])

  const returning = useMemo(() => {
    if (!model) return []
    // The whole 2026 roster, so a player who never got into a game still counts toward "Back".
    const stored = new Map(model.own.map(r => [r.player_id, r]))
    const input = DRAFT_ORDER_2027.flatMap(team => (ROSTERS_2026[team] ?? []).map(id => {
      const r = stored.get(id)
      const pa = r?.batting ? batEvents(r.batting).n : 0
      return { teamId: team, playerId: id, pa, outs: r?.pitching?.outs ?? 0, war: rows?.current ? r?.value?.war ?? 0 : null }
    }))
    const out = returningProduction(input, held)
    return DRAFT_ORDER_2027.flatMap(id => out.filter(c => c.teamId === id))
  }, [model, held, rows])

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Card title="Returning production" info={`Each team's ${FROM} regular season held by the players still with it for ${ROSTER_SEASON}. Added: players from another team's ${FROM} roster, and their WAR there.`}>
        <Table cols={['Team', 'Back', 'PA', 'IP', 'WAR back', 'WAR', 'Added', 'WAR added']} widths="minmax(6rem, 1fr) repeat(7, 4.5rem)"
          rows={returning.map(c => [
            teamName(c.teamId), `${c.back}/${c.players}`, pct(c.pa.back, c.pa.total), pct(c.outs.back, c.outs.total),
            // WAR, not a share of it: a team's total can sit at or under zero, where a share means nothing.
            c.war ? c.war.back.toFixed(1) : '—', c.war ? c.war.total.toFixed(1) : '—',
            String(c.added.players), c.added.war == null ? '—' : c.added.war.toFixed(1),
          ])} />
      </Card>

      <Card title="Team strength" info={`Projected runs per game from each team's ${ROSTER_SEASON} players, best first, played at the share of their team's trips each rank got in ${FROM}. Open: ranks no signed player fills, played at the No line rates. W%: Pythagenpat on the projected runs. Range: W% over 1,000 draws of every player's talent from what the projections do not know about them, an open rank an unknown player, 10th to 90th percentile. Follows the settings below.`}>
        <Table cols={['Team', 'Roster', 'Open bat', 'Open pit', 'RS/G', 'RA/G', 'Diff', 'W%', 'Range']} widths="minmax(6rem, 1fr) repeat(7, 4.5rem) 6rem"
          rows={(strength?.teams ?? []).map((t, i) => [
            teamName(t.team), `${t.players}/${ROSTER_SIZE}`, String(t.hit.open), String(t.pit.open),
            t.rs.toFixed(2), t.ra.toFixed(2), `${t.rs >= t.ra ? '+' : ''}${(t.rs - t.ra).toFixed(2)}`, fmtRate(t.w),
            `${fmtRate(strength!.wRange[i].p10)}–${fmtRate(strength!.wRange[i].p90)}`,
          ])} />
      </Card>

      <Card title="Projected standings" info={`The ${ROSTER_SEASON} season played 10,000 times on the Team strength rating draws, each season on one draw, in the ${FROM} format: each pair of teams meets equally, 1 plays 4 and 2 plays 3 in the semifinals. Once the ${ROSTER_SEASON} schedule is out, its games: finals as they ended, the rest simulated. W–L: mean wins. Range: wins, 10th to 90th percentile. The odds carry a short season's luck and the doubt in each player's projection; not injuries or a manager's choices.`}>
        <Table cols={['Team', 'W–L', 'Range', '1 seed', 'Final', 'Title']} widths="minmax(6rem, 1fr) 5rem repeat(4, 4.5rem)"
          rows={standings.map(t => [
            teamName(t.team), `${t.wins.toFixed(1)}–${(t.games - t.wins).toFixed(1)}`,
            `${t.winsRange.p10}–${t.winsRange.p90}`, fmtOdds(t.first), fmtOdds(t.final), fmtOdds(t.title),
          ])} />
      </Card>

      <Card title="Draft board" info={`The ${ROSTER_SEASON} draft pool, less anyone a team has taken. Each team: the projected run difference a game the player adds there, taking the depth-chart rank their projection earns, so a team with open spots gains more from the same player. Ordered by the mean of the four. PA, BF: ${FROM} WPBL. Follows the settings below.`}>
        <Table cols={['Player', 'Pos', 'PA', 'BF', 'wRC+', 'FIP', ...DRAFT_ORDER_2027.map(t => teamName(t))]}
          widths="minmax(8rem, 1.4fr) 4rem 3rem 3rem 3rem 3.5rem repeat(4, 4.5rem)"
          rows={board.map(b => [
            <NameText key="n" name={byId.get(b.id)?.name ?? b.id} sx={{ fontSize: 'inherit' }} />, b.pos ?? '—',
            b.pa ? String(b.pa) : '—', b.bf ? String(b.bf) : '—',
            b.wrc == null ? '—' : String(Math.round(b.wrc)), b.fip == null ? '—' : fmtEra(b.fip),
            ...b.gains.map(g => `${g >= 0 ? '+' : ''}${g.toFixed(2)}`),
          ])} />
      </Card>

      <ChipRow mb={0}>
        <FilterChip active={show === 'rostered'} onClick={() => setShow('rostered')}>{ROSTER_SEASON} rosters</FilterChip>
        <FilterChip active={show === 'pool'} onClick={() => setShow('pool')}>Draft pool</FilterChip>
        <FilterChip active={show === 'all'} onClick={() => setShow('all')}>All</FilterChip>
      </ChipRow>
      <ChipRow mb={0}>
        {WC_WEIGHTS.map(w => (
          <FilterChip key={w.value} active={weight === w.value} onClick={() => setWeight(w.value)}>{w.label}</FilterChip>
        ))}
      </ChipRow>
      <ChipRow mb={0}>
        <FilterChip active={useTracked} onClick={() => setUseTracked(true)}>TrackMan</FilterChip>
        <FilterChip active={!useTracked} onClick={() => setUseTracked(false)}>No TrackMan</FilterChip>
      </ChipRow>

      <Card title="Hitters" info={`Projected rates. PA: ${FROM} and ${ROSTER_SEASON} WPBL, ${FROM} at its age. Range: wRC+ over a ${model?.hitterN ?? '—'} PA season, 10th to 90th percentile. Own: the share of the projection that is the player's own line and World Cup; the rest is league average, or for a player with no WPBL or World Cup line, the No line rates on the model card.`}>
        <Table cols={['Player', 'Team', 'PA', 'WC PA', 'AVG/OBP/SLG', 'wRC+', 'Range', 'Own']}
          widths="minmax(8rem, 1.4fr) 4.5rem 3rem 3.5rem 8.5rem 3rem 5.5rem 3rem"
          rows={hitters.map(h => [
            <NameText key="n" name={byId.get(h.id)?.name ?? h.id} sx={{ fontSize: 'inherit' }} />, teamName(clubOf(h.id)),
            String(Math.round(h.own)), h.wc ? String(h.wc) : '—',
            `${fmtRate(h.p.avg)}/${fmtRate(h.p.obp)}/${fmtRate(h.p.slg)}`,
            h.p.wrcPlus == null ? '—' : String(Math.round(h.p.wrcPlus)),
            h.p.wrcRange ? `${Math.round(h.p.wrcRange.p10)}–${Math.round(h.p.wrcRange.p90)}` : '—',
            `${Math.round(100 * h.p.ownShare)}%`,
          ])} />
      </Card>

      <Card title="Pitchers" info={`Projected rates. BF: ${FROM} and ${ROSTER_SEASON} WPBL, ${FROM} at its age. Range: FIP over a ${model?.pitcherN ?? '—'} batter season, 10th to 90th percentile.`}>
        <Table cols={['Player', 'Team', 'BF', 'WC BF', 'K%', 'BB%', 'FIP', 'Range', 'Own']}
          widths="minmax(8rem, 1.4fr) 4.5rem 3rem 3.5rem 3.5rem 3.5rem 3.5rem 6rem 3rem"
          rows={pitchers.map(h => [
            <NameText key="n" name={byId.get(h.id)?.name ?? h.id} sx={{ fontSize: 'inherit' }} />, teamName(clubOf(h.id)),
            String(Math.round(h.own)), h.wc ? String(h.wc) : '—', fmtPct(h.p.kPct), fmtPct(h.p.bbPct), fmtEra(h.p.fip),
            h.p.fipRange ? `${fmtEra(h.p.fipRange.p10)}–${fmtEra(h.p.fipRange.p90)}` : '—',
            `${Math.round(100 * h.p.ownShare)}%`,
          ])} />
      </Card>

      <Card title="Model" info={`No line: the rate a player with no WPBL or World Cup line is pulled toward, from the ${FROM} picks after round ${REPLACEMENT_AFTER_ROUND}; League is the center for everyone else. Point: the PA (or batters faced) at which a player's own rate counts for half, measured from the season's spread in talent. Measured: the WPBL rate over the World Cup rate for the players with both. Events: the counts behind it, WPBL/World Cup. Factor: the measured ratio pulled toward 1 by how few events it rests on; a World Cup rate times this reads in WPBL terms. A World Cup line counts 0.8 times as much for each year before the season. Once ${ROSTER_SEASON} starts, a player's line is ${ROSTER_SEASON} in full plus ${FROM} aging toward 0.8 as the games are played${model?.progress ? ` (${Math.round(100 * model.progress)}% played)` : ''}. r: World Cup rate against WPBL rate for the players with both.`}>
        <ModelTable label="Hitting" keys={BAT_KEYS} model={model?.batModel ?? null} repl={model?.batRepl ?? null} t={model?.batT ?? null} names={BAT_NAMES} />
        <ModelTable label="Pitching" keys={PIT_KEYS} model={model?.pitModel ?? null} repl={model?.pitRepl ?? null} t={model?.pitT ?? null} names={PIT_NAMES} />
      </Card>

      <Card title="TrackMan" info="Figure: the tracked stat a rate is read from, fit as a straight line across the season's players. Weight: the share of the player's own line it replaces, from npm run projection-check. Per 10 pts: the rate's change for 10 points of the figure.">
        <TrackedTable lines={[
          ...(model?.batLines ?? []).map(l => ({ label: `Hitting ${BAT_NAMES[l.key]}`, line: l as TrackedLine, weight: TRACKED_EVIDENCE.bat[l.key]?.weight ?? 0 })),
          ...(model?.pitLines ?? []).map(l => ({ label: `Pitching ${PIT_NAMES[l.key]}`, line: l as TrackedLine, weight: TRACKED_EVIDENCE.pit[l.key]?.weight ?? 0 })),
        ]} current={tracked?.current ?? null} />
      </Card>
    </Box>
  )
}

const BAT_NAMES: Record<BatKey, string> = { k: 'K', bb: 'BB+HBP', s1: '1B', xbh: '2B+3B', hr: 'HR' }
const PIT_NAMES: Record<PitKey, string> = { k: 'K', bb: 'BB+HBP', hr: 'HR', h: 'Non-HR hit' }

function ModelTable<K extends string>({ label, keys, model, repl, t, names }: {
  label: string; keys: readonly K[]; model: RateModel<K> | null; repl: Record<K, number> | null; t: Translation<K> | null
  names: Record<K, string>
}) {
  return (
    <Box sx={{ mb: 1.5 }}>
      <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary', px: 0.75, pb: 0.5 }}>
        {label}{model ? ` · ${model.players} players · ${t?.players ?? 0} with both` : ''}
      </Typography>
      <Table cols={['Rate', 'League', 'No line', 'Point', 'Measured', 'Events', 'Factor', 'r']} widths="minmax(6rem, 1fr) repeat(7, 4.5rem)"
        rows={model ? keys.map(k => [
          names[k], fmtPct(model.lg[k]), repl ? fmtPct(repl[k]) : '—', String(Math.round(model.point[k])),
          t ? t.raw[k].toFixed(2) : '—', t ? `${Math.round(t.counts[k].wpbl)}/${Math.round(t.counts[k].wc)}` : '—',
          t ? t.factor[k].toFixed(2) : '—', t?.r[k] == null ? '—' : t.r[k]!.toFixed(2),
        ]) : []} />
    </Box>
  )
}

function TrackedTable({ lines, current }: {
  lines: { label: string; line: TrackedLine; weight: number }[]; current: boolean | null
}) {
  const figureName = (key: string) => TRACKED_STATS.find(s => s.key === key)?.label ?? key
  if (current === false) {
    return <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', px: 0.75 }}>Tracked figures out of date</Typography>
  }
  return (
    <Table cols={['Rate', 'Figure', 'Weight', 'Per 10 pts', 'Players']} widths="minmax(8rem, 1fr) 6rem repeat(3, 4.5rem)"
      rows={lines.map(({ label, line, weight }) => [
        label, figureName(line.figure), weight.toFixed(2),
        `${line.slope >= 0 ? '+' : ''}${(10 * line.slope).toFixed(1)}`, String(line.players),
      ])} />
  )
}

function Card({ title, info, children }: { title: string; info: string; children: ReactNode }) {
  return (
    <Box sx={{ border: '1px solid', borderColor: CARD_BORDER, borderRadius: 2, p: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 0.75, pb: 1 }}>
        <Typography sx={{ fontSize: TYPE_SCALE.title, fontWeight: 700 }}>{title}</Typography>
        <InfoDot text={info} label={`About ${title}`} />
      </Box>
      {children}
    </Box>
  )
}

/** A plain grid table, scrolling sideways on a phone rather than squeezing the numbers. */
function Table({ cols, widths, rows }: { cols: string[]; widths: string; rows: ReactNode[][] }) {
  const line = { display: 'grid', gridTemplateColumns: widths, gap: 1, px: 0.75, py: 0.5, alignItems: 'center' }
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Box sx={{ minWidth: 'max-content' }}>
        <Box sx={{ ...line, fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary' }}>
          {cols.map((c, i) => <Box key={c} sx={{ textAlign: i === 0 ? 'left' : 'right' }}>{c}</Box>)}
        </Box>
        {rows.map((r, j) => (
          <Box key={j} sx={{ ...line, borderTop: '1px solid', borderColor: 'divider', fontSize: TYPE_SCALE.body, fontVariantNumeric: 'tabular-nums' }}>
            {r.map((cell, i) => <Box key={i} sx={{ textAlign: i === 0 ? 'left' : 'right', minWidth: 0 }}>{cell}</Box>)}
          </Box>
        ))}
      </Box>
    </Box>
  )
}

/** Held players with no WPBL or World Cup line in this role, by their listed position: the drafted
 *  and signed newcomers, who project from the replacement center alone. A listed "RHP, UTL" is both. */
function unproven(
  ids: Iterable<string>,
  model: { bat: ReadonlyMap<string, unknown>; pit: ReadonlyMap<string, unknown>; cup: ReadonlyMap<string, { bat: unknown; pit: unknown }> },
  positionOf: (id: string) => string | null | undefined, role: 'bat' | 'pit',
): string[] {
  return [...ids].filter(id => {
    const position = positionOf(id)
    if (position === undefined || model.bat.has(id) || model.pit.has(id) || model.cup.get(id)?.[role]) return false
    return roles(position)[role]
  })
}

/** The roles a listed position names: "RHP" pitches, "SS" hits, "RHP/OF" and "RHP, UTL" both, and
 *  no position at all hits, the more common role. */
function roles(position: string | null | undefined): { bat: boolean; pit: boolean } {
  const parts = (position ?? '').split(/[\s,/]+/).filter(Boolean)
  const pit = parts.some(x => /^[RL]?HP$|^P$/.test(x))
  return { bat: !pit || parts.length > 1, pit }
}

/** A seed per player, so a player's range does not move when the list around them changes. */
function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
