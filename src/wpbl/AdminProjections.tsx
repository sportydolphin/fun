import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Box, Typography } from '@mui/material'
import { ChipRow, FilterChip } from '../ui/FilterChip'
import { InfoDot } from '../ui/InfoDot'
import { NameText } from '../ui/NameText'
import { CARD_BORDER, TYPE_SCALE } from './ui'
import { supabase } from '../lib/supabase'
import { safe } from './api/core'
import { fetchWpblAllPlayers, fetchWpblPlayerSeasons, fetchWpblTeams, fetchWpblTrackedBoard, type WpblTrackedBoardRead } from './api'
import { useWpblRosterMoves } from './useRosterMoves'
import { useEraBasis } from './EraBasisContext'
import { battingFromCounts, fmtPct, fmtRate } from './stats'
import { DRAFT_ORDER_2027, ROSTERS_2026, ROSTER_SEASON, ROSTER_SIZE, club2026, heldPlayers } from './offseason2027'
import { wobaContext } from './derive/linearWeights'
import { pythagenpat } from './derive/seriesOdds'
import { LEAGUE_ROW, type WpblPlayerSeasonRow } from './derive/playerSeasons'
import {
  BAT_KEYS, PIT_KEYS, REPLACEMENT_AFTER_ROUND, TRACKED_EVIDENCE, batEvents, depthChart, hitterRuns, pitEvents,
  pitcherRuns, playingTimeCurve, posterior, projectHitter, projectPitcher, regressionPoints, replacementRates,
  returningProduction, trackedBlend, trackedLines, worldCupEvents, worldCupTranslation,
  type BatKey, type BatProjection, type PitKey, type PitProjection, type RateModel, type TrackedFigure,
  type TrackedLine, type Translation,
} from './derive/projections'
import { TRACKED_STATS } from './derive/trackedSeasonRow'
import type { InternationalEvent } from '../intl/wbsc/international'
import type { WpblPlayer, WpblTeam } from './types'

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
      // One row per player with a World Cup, a few dozen: no paging needed, ordered all the same.
      safe<WcRow[]>('world cup lines', () =>
        supabase.from('wbsc_world_cup_lines').select('wpbl_player_id,events').order('wpbl_player_id'), []),
    ]).then(([r, p, t, tr, w]) => {
      if (!alive) return
      setRows(r); setPlayers(p); setTeams(t); setTracked(tr); setWc(w)
    })
    return () => { alive = false }
  }, [])

  const held = useMemo(() => heldPlayers(moves ?? []), [moves])
  const clubOf = (id: string) => held.get(id) ?? club2026(id)

  const model = useMemo(() => {
    if (!rows) return null
    const regular = rows.rows.filter(r => r.scope === 'regular')
    const league = regular.find(r => r.player_id === LEAGUE_ROW)
    const own = regular.filter(r => r.player_id !== LEAGUE_ROW)
    if (!league?.batting || !league.pitching) return null
    const bat = new Map(own.filter(r => r.batting).map(r => [r.player_id, batEvents(r.batting!)]))
    const pit = new Map(own.filter(r => r.pitching && r.pitching.bf > 0).map(r => [r.player_id, pitEvents(r.pitching!)]))
    const cup = new Map(wc.map(w => [w.wpbl_player_id, worldCupEvents(w.events, FROM)]))
    // The draft pool's declared players: no WPBL line, so the World Cup is all there is. Kept out of
    // the translation below, which needs both lines.
    const pool = new Set<string>()
    for (const p of players) {
      if (!p.pool?.world_cup || cup.has(p.id)) continue
      cup.set(p.id, worldCupEvents(p.pool.world_cup, FROM))
      pool.add(p.id)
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
    const figs = (role: string) => new Map((tracked?.current ? tracked.rows : []).filter(r => r.role === role)
      .map(r => [r.player_id, new Map<string, TrackedFigure>(r.stats.map(s => [s.key, { value: s.value, n: s.n }]))]))
    const batFigs = figs('hitting'), pitFigs = figs('pitching')
    const batLines = trackedLines(TRACKED_EVIDENCE.bat, [...bat], batFigs, batModel)
    const pitLines = trackedLines(TRACKED_EVIDENCE.pit, [...pit], pitFigs, pitModel)
    return { league, own, bat, pit, cup, pool, batModel, pitModel, batRepl, pitRepl, batT, pitT, hitterN, pitcherN, batFigs, pitFigs, batLines, pitLines }
  }, [rows, wc, tracked, players])

  const byId = useMemo(() => new Map(players.map(p => [p.id, p])), [players])
  const teamName = (id: string | null) => (id ? teams.find(t => t.id === id)?.name ?? id : '—')

  // One posterior per player per role, shared by the lists and the team card so both read the same
  // player the same way under every setting.
  const posts = useMemo(() => {
    if (!model) return null
    const bat = (id: string) => {
      const c = model.cup.get(id)?.bat ?? null
      const ownLine = model.bat.get(id) ?? null
      return posterior(BAT_KEYS, model.batModel, ownLine,
        c ? { events: c, translation: model.batT, weight } : null,
        useTracked ? trackedBlend(model.batLines, TRACKED_EVIDENCE.bat, model.batFigs.get(id)) : null,
        ownLine || c ? null : model.batRepl)
    }
    const pit = (id: string) => {
      const c = model.cup.get(id)?.pit ?? null
      const ownLine = model.pit.get(id) ?? null
      return posterior(PIT_KEYS, model.pitModel, ownLine,
        c ? { events: c, translation: model.pitT, weight } : null,
        useTracked ? trackedBlend(model.pitLines, TRACKED_EVIDENCE.pit, model.pitFigs.get(id)) : null,
        ownLine || c ? null : model.pitRepl)
    }
    return { bat, pit }
  }, [model, weight, useTracked])

  const hitters = useMemo(() => {
    if (!model || !posts) return []
    const ids = new Set([...model.bat.keys(), ...[...model.cup].filter(([, c]) => c.bat).map(([id]) => id), ...unproven(held, model, byId, 'bat')])
    return [...ids].filter(id => byId.has(id) && (show === 'all' || (show === 'pool' ? model.pool.has(id) : held.has(id)))).map(id => {
      const post = posts.bat(id)
      const p: BatProjection = projectHitter(post, model.batModel,
        { counts: model.league.batting!, weights: model.league.weights?.woba ?? null },
        { n: model.hitterN, seed: hash(id) })
      return { id, own: post.own, wc: post.wc, p }
    }).filter(h => h.own >= 10 || h.wc >= 10 || (h.own === 0 && h.wc === 0)).sort((a, b) => (b.p.wrcPlus ?? 0) - (a.p.wrcPlus ?? 0))
  }, [model, posts, byId, held, show])

  const pitchers = useMemo(() => {
    if (!model || !posts) return []
    const ids = new Set([...model.pit.keys(), ...[...model.cup].filter(([, c]) => c.pit).map(([id]) => id), ...unproven(held, model, byId, 'pit')])
    return [...ids].filter(id => byId.has(id) && (show === 'all' || (show === 'pool' ? model.pool.has(id) : held.has(id)))).map(id => {
      const post = posts.pit(id)
      const p: PitProjection = projectPitcher(post, model.pitModel,
        { counts: model.league.pitching!, weights: model.league.weights?.fip ?? null },
        { n: model.pitcherN, seed: hash(id) })
      return { id, own: post.own, wc: post.wc, p }
    }).filter(h => h.own >= 10 || h.wc >= 10 || (h.own === 0 && h.wc === 0)).sort((a, b) => (a.p.fip ?? 99) - (b.p.fip ?? 99))
  }, [model, posts, byId, held, show])

  const strength = useMemo(() => {
    if (!model || !posts) return []
    const lgBat = { counts: model.league.batting!, weights: model.league.weights?.woba ?? null }
    const ctx = wobaContext(battingFromCounts(lgBat.counts), lgBat.weights)
    // One start per team-game, so the league's starts count its team-games.
    const games = model.league.pitching!.gs
    if (!ctx || games <= 0) return []
    const paPerGame = batEvents(lgBat.counts).n / games
    const bfPerGame = model.league.pitching!.bf / games
    // The curve from the FROM season's rosters: each team's players' trips, ranked within the team.
    const batCurve = playingTimeCurve(DRAFT_ORDER_2027.map(t => (ROSTERS_2026[t] ?? []).map(id => model.bat.get(id)?.n ?? 0).filter(n => n > 0)))
    const pitCurve = playingTimeCurve(DRAFT_ORDER_2027.map(t => (ROSTERS_2026[t] ?? []).map(id => model.pit.get(id)?.n ?? 0).filter(n => n > 0)))
    const replBat = hitterRuns(posterior(BAT_KEYS, model.batModel, null, null, null, model.batRepl), lgBat) ?? 0
    const replPit = pitcherRuns(posterior(PIT_KEYS, model.pitModel, null, null, null, model.pitRepl), lgBat) ?? 0
    const hitIds = new Set([...model.bat.keys(), ...[...model.cup].filter(([, c]) => c.bat).map(([id]) => id), ...unproven(held, model, byId, 'bat')])
    const pitIds = new Set([...model.pit.keys(), ...[...model.cup].filter(([, c]) => c.pit).map(([id]) => id), ...unproven(held, model, byId, 'pit')])
    const chart = (ids: readonly string[]) => ({
      hit: depthChart(ids.filter(id => hitIds.has(id)).map(id => ({ id, value: hitterRuns(posts.bat(id), lgBat) ?? replBat })), batCurve, replBat),
      pit: depthChart(ids.filter(id => pitIds.has(id)).map(id => ({ id, value: pitcherRuns(posts.pit(id), lgBat) ?? replPit })), pitCurve, replPit),
    })
    // Calibrated on the FROM season's own rosters, whose teams must average a league-average team:
    // best first puts the most trips on the best projections, which real lineups only partly do, and
    // the rates-to-runs read sits a little over zero. Unadjusted, every 2026 team projected over .500
    // (about +0.76 runs scored and -0.47 allowed a game). Subtracting the mean puts that league back
    // at average and leaves the gaps between teams as measured.
    const before = DRAFT_ORDER_2027.map(t => chart(ROSTERS_2026[t] ?? []))
    const biasHit = before.reduce((s, c) => s + c.hit.value, 0) / before.length
    const biasPit = before.reduce((s, c) => s + c.pit.value, 0) / before.length
    return DRAFT_ORDER_2027.map(team => {
      const ids = [...held].filter(([id, t]) => t === team && byId.has(id)).map(([id]) => id)
      const { hit, pit } = chart(ids)
      const rs = (ctx.lgRPerPA + hit.value - biasHit) * paPerGame
      const ra = (ctx.lgRPerPA - pit.value + biasPit) * bfPerGame
      return { team, players: ids.length, hit, pit, rs, ra, w: pythagenpat(rs, ra, 1) }
    })
  }, [model, posts, held, byId])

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

      <Card title="Team strength" info={`Projected runs per game from each team's ${ROSTER_SEASON} players, best first, played at the share of their team's trips each rank got in ${FROM}. Open: ranks no signed player fills, played at the No line rates. W%: Pythagenpat on the projected runs. Follows the settings below.`}>
        <Table cols={['Team', 'Roster', 'Open bat', 'Open pit', 'RS/G', 'RA/G', 'Diff', 'W%']} widths="minmax(6rem, 1fr) repeat(7, 4.5rem)"
          rows={strength.map(t => [
            teamName(t.team), `${t.players}/${ROSTER_SIZE}`, String(t.hit.open), String(t.pit.open),
            t.rs.toFixed(2), t.ra.toFixed(2), `${t.rs >= t.ra ? '+' : ''}${(t.rs - t.ra).toFixed(2)}`, fmtRate(t.w),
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

      <Card title="Hitters" info={`Projected rates. Range: wRC+ over a ${model?.hitterN ?? '—'} PA season, 10th to 90th percentile. Own: the share of the projection that is the player's own line and World Cup; the rest is league average, or for a player with no WPBL or World Cup line, the No line rates on the model card.`}>
        <Table cols={['Player', 'Team', 'PA', 'WC PA', 'AVG/OBP/SLG', 'wRC+', 'Range', 'Own']}
          widths="minmax(8rem, 1.4fr) 4.5rem 3rem 3.5rem 8.5rem 3rem 5.5rem 3rem"
          rows={hitters.map(h => [
            <NameText key="n" name={byId.get(h.id)?.name ?? h.id} sx={{ fontSize: 'inherit' }} />, teamName(clubOf(h.id)),
            String(h.own), h.wc ? String(h.wc) : '—',
            `${fmtRate(h.p.avg)}/${fmtRate(h.p.obp)}/${fmtRate(h.p.slg)}`,
            h.p.wrcPlus == null ? '—' : String(Math.round(h.p.wrcPlus)),
            h.p.wrcRange ? `${Math.round(h.p.wrcRange.p10)}–${Math.round(h.p.wrcRange.p90)}` : '—',
            `${Math.round(100 * h.p.ownShare)}%`,
          ])} />
      </Card>

      <Card title="Pitchers" info={`Projected rates. Range: FIP over a ${model?.pitcherN ?? '—'} batter season, 10th to 90th percentile.`}>
        <Table cols={['Player', 'Team', 'BF', 'WC BF', 'K%', 'BB%', 'FIP', 'Range', 'Own']}
          widths="minmax(8rem, 1.4fr) 4.5rem 3rem 3.5rem 3.5rem 3.5rem 3.5rem 6rem 3rem"
          rows={pitchers.map(h => [
            <NameText key="n" name={byId.get(h.id)?.name ?? h.id} sx={{ fontSize: 'inherit' }} />, teamName(clubOf(h.id)),
            String(h.own), h.wc ? String(h.wc) : '—', fmtPct(h.p.kPct), fmtPct(h.p.bbPct), fmtEra(h.p.fip),
            h.p.fipRange ? `${fmtEra(h.p.fipRange.p10)}–${fmtEra(h.p.fipRange.p90)}` : '—',
            `${Math.round(100 * h.p.ownShare)}%`,
          ])} />
      </Card>

      <Card title="Model" info={`No line: the rate a player with no WPBL or World Cup line is pulled toward, from the ${FROM} picks after round ${REPLACEMENT_AFTER_ROUND}; League is the center for everyone else. Point: the PA (or batters faced) at which a player's own rate counts for half, measured from the season's spread in talent. Measured: the WPBL rate over the World Cup rate for the players with both. Events: the counts behind it, WPBL/World Cup. Factor: the measured ratio pulled toward 1 by how few events it rests on; a World Cup rate times this reads in WPBL terms. A World Cup line counts 0.8 times as much for each year before the season. r: World Cup rate against WPBL rate for the players with both.`}>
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
  held: ReadonlyMap<string, string>,
  model: { bat: ReadonlyMap<string, unknown>; pit: ReadonlyMap<string, unknown>; cup: ReadonlyMap<string, { bat: unknown; pit: unknown }> },
  byId: ReadonlyMap<string, WpblPlayer>, role: 'bat' | 'pit',
): string[] {
  return [...held.keys()].filter(id => {
    const p = byId.get(id)
    if (!p || model.bat.has(id) || model.pit.has(id) || model.cup.get(id)?.[role]) return false
    const parts = (p.position ?? '').split(/[\s,/]+/).filter(Boolean)
    const pitches = parts.some(x => /^[RL]?HP$|^P$/.test(x))
    return role === 'pit' ? pitches : !pitches || parts.length > 1
  })
}

/** A seed per player, so a player's range does not move when the list around them changes. */
function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
