import { useCallback, useEffect, useMemo, useState } from 'react'
import { edge } from '../ui/card'
import { Box, Typography, CircularProgress } from '@mui/material'
import {
  fetchWpblTrackingBoard, fetchWpblAllPlayers, fetchWpblAllLines,
  getCachedWpblTrackingBoard, getCachedWpblAllPlayers, getCachedWpblAllLines, wpblTrackingCacheAgeMs,
  fetchWpblPricedBalls, getCachedWpblPricedBalls, getCachedWpblPlayLog, fetchWpblRunEnvironment, getCachedWpblRunEnvironment,
  type WpblPricedBallRow,
} from './api'
import { aggregateTracking, hardHitText } from './tracking'
import { fetchWpblTrackingPitchTypes, getCachedWpblTrackingPitchTypes, fetchWpblPitchPlaces, fetchWpblPlayLog } from './api'
import { fetchWpblGamesPitches, getCachedWpblGamesPitches, type WpblExplorerPitchRow } from './api'
import { explorerPitches } from './derive/pitchExplorer'
import { tallyDisciplineBy } from './derive/discipline'
import DisciplineCards from './DisciplineCards'
import StuffCard from './StuffCard'
import { stuffByPitchType } from './derive/stuff'
import { ballOutcome } from './ballOutcome'
import { breakText, pitchTypeLabel } from './trackingReadings'
import type { WpblTrackPitchType } from './types'
import { PillGroup } from './ui'
import { seasonClubs, withSeasonClubs } from './stats'
import type { WpblBattingLine } from './types'
import { scopedGames, scopedLines, seasonOf, countsInStandings, type SeasonScope } from './season'
import { expectedStats, fitContactModel, joinBalls } from './derive/expectedStats'
import { wobaWeights } from './derive/linearWeights'
import { buildRunExpectancy, playRunValues } from './derive/runExpectancy'
import { runEnvironmentCurrent, type WpblRunEnvironment } from './derive/runEnvironment'
import { trackedMinBalls } from './tracking'
import type { WpblLogPlay } from './api/plays'
import ExpectedCards from './ExpectedCards'
import type { TrackingBoard, VeloLeader, SpinLeader, FastballLeader, ExitLeader, BattedBall, PitchTypeRow } from './tracking'

type TrackingRows = {
  track: Parameters<typeof aggregateTracking>[0]
  players: Parameters<typeof aggregateTracking>[1]
  pitching: Parameters<typeof aggregateTracking>[2]
  batting: WpblBattingLine[]
  /** For the expected stats: every season's play log and priced balls (expectedStats.ts says why
   *  every season), and the stored run environment for the wOBA weights. Read with the board, so
   *  the cards are there when it draws rather than arriving under the reader. Empty on a failed read,
   *  which leaves the cards out and the board as it was. */
  plays: WpblLogPlay[]
  priced: WpblPricedBallRow[]
  env: WpblRunEnvironment | null
}
import { WPBL_ACCENT, wpblAccentFg } from './constants'
import { useDark } from '../ui/useDark'
import { SectionCard, LeaderRow, leaderPlaces } from './ui'
import { useUnits } from '../UnitsContext'
import { fmtSpeed, fmtDistance, speedUnit, distanceUnit } from '../lib/units'
import type { WpblTeam, WpblPlayer, WpblGame } from './types'
import { typePx } from '../ui/scale'
import { InfoDot } from '../ui/InfoDot'
import { useWpblSeason } from './SeasonContext'
import { TYPE_SCALE } from '../ui/card'

// The section's TrackMan showcase: season-wide velocity, spin, and batted-ball leaderboards
// derived from the feed's pitch tracking (the distinctive data the WPBL feed carries that
// even the MLB app has no equivalent for). Self-contained: fetches + aggregates on mount.

// THE LEAGUE'S PITCH TYPES: one type at a time, every pitcher who throws enough of it, fastest
// first, so a reader can set one pitcher's slider against everyone else's. The feed's own types
// only (wpbl_tracking_pitch_types); a pitcher's page estimates the ones it left untyped, a league
// table does not. Break is named arm or glove side from each pitcher's hand (breakText).
const TYPE_PILLS = ['Fastball', 'Slider', 'Curveball', 'ChangeUp', 'Splitter']
/** "18 glove" as a reader says it: "18 in glove side". */
const breakPhrase = (t: string) => {
  const [n, side] = t.split(' ')
  return side ? `${n} in ${side} side` : `${n} in`
}

function PitchTypeTable({ rows, min, accent, onOpen }: {
  rows: PitchTypeRow[]; min: number; accent: string; onOpen: (p: WpblPlayer) => void
}) {
  const { units } = useUnits()
  const types = TYPE_PILLS.filter(t => rows.some(r => r.type === t))
  const [picked, setPicked] = useState<string | null>(null)
  const type = picked && types.includes(picked) ? picked : types[0]
  if (!type) return null
  const shown = rows.filter(r => r.type === type).slice(0, 10)
  return (
    <SectionCard bare title="Average velocity by pitch type" titleAdornment={<InfoDot text={[
      "Each pitcher's average velocity on one pitch type. Underneath: spin in revolutions per minute, sideways break in inches toward the arm or glove side, and how many were tracked.",
      `Minimum ${min} tracked pitches of the type.`,
    ]} />}>
      <PillGroup mb={1} value={type} onChange={setPicked}
        options={types.map(t => ({ value: t, label: pitchTypeLabel(t) }))} />
      {shown.map((r, i, top) => (
        <LeaderRow key={r.player?.id ?? r.name} {...leaderPlaces(top.map(x => fmtSpeed(x.avgVelo, units)))[i]} player={r.player} name={r.name} teamId={r.teamId}
          value={fmtSpeed(r.avgVelo, units)} unit={speedUnit(units)} accent={accent} onOpen={onOpen}
          sub={[r.avgSpin != null ? `${Math.round(r.avgSpin)} rpm` : null,
            r.avgBreak != null ? breakPhrase(breakText(r.avgBreak, r.player?.throws)) : null,
            `${r.count} pitches`].filter(Boolean).join(' · ')} />
      ))}
    </SectionCard>
  )
}

function EmptyState({ title }: { title: string }) {
  return (
    <Box sx={{ textAlign: 'center', py: 5, px: 2, color: 'text.secondary' }}>
      <Typography sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 700 }}>{title}</Typography>
    </Box>
  )
}

export default function WpblTrackingView({ side, games, scope = 'regular', onOpenPlayer }: {
  teams?: WpblTeam[]
  /** The schedule, so the boards below can be season boards. Required by `aggregateTracking`
   *  for the reason season.ts gives: a tracking row cannot say which game it belongs to. */
  games: WpblGame[]
  // Which half of the game to show. Owned by the Stats bar above, not by this view: it used
  // to keep its own Hitting/Pitching SegNav, so a reader who had already chosen a side one
  // level up was asked the same question again the moment they got here.
  side: 'hitting' | 'pitching'
  /** The Stats bar's slice: the regular season, the playoffs, or both. */
  scope?: SeasonScope
  onOpenPlayer: (p: WpblPlayer) => void
}) {
  // The year on screen. The board is read one season at a time (null, before the schedule has
  // landed, reads every season, which the cut below then narrows).
  const { cut, season } = useWpblSeason()
  // Seed from the shared session cache so swiping back to this tab (SwipeableViews
  // unmounts it on the way out) repaints instantly instead of re-running the whole
  // fetch behind the spinner.
  //
  // THE ROWS ARE STATE AND THE BOARD IS DERIVED, so it follows the schedule. It used to be built
  // once, with whatever `games` held at mount, and the schedule is what keeps postseason pitches
  // out of a season board (CLAUDE.md, "Postseason games must never reach..."): one that arrived or
  // grew later never reached it.
  const [rows, setRows] = useState<TrackingRows | null>(() => {
    const tr = getCachedWpblTrackingBoard(season), pl = getCachedWpblAllPlayers(), ln = getCachedWpblAllLines()
    const plays = getCachedWpblPlayLog(null), priced = getCachedWpblPricedBalls()
    return tr && pl && ln && plays && priced
      ? { track: tr, players: pl, pitching: ln.pitching, batting: ln.batting, plays, priced, env: getCachedWpblRunEnvironment() }
      : null
  })
  // The league's pitch types, read apart from the board (only this side draws them) and merged into
  // it once they land, so the board draws first and the table joins it.
  const [pitchTypes, setPitchTypes] = useState<WpblTrackPitchType[] | null>(() => getCachedWpblTrackingPitchTypes(season))
  useEffect(() => {
    let cancelled = false
    fetchWpblTrackingPitchTypes(season).then(r => { if (!cancelled) setPitchTypes(r) })
    return () => { cancelled = true }
  }, [season])
  // Each leader wears the team they threw or hit for that season (`seasonClubs`), not the
  // roster's, which is where they are now and moves in the offseason.
  const seasonPlayers = useMemo(() => (rows
    ? withSeasonClubs(rows.players, seasonClubs(cut(rows.batting), cut(rows.pitching), rows.players)) : []),
  [rows, cut])
  // Cut to the year on screen first: the lines are every season's, and the board is when the
  // schedule had not yet said which season is on screen.
  const board = useMemo<TrackingBoard | null>(
    () => {
      if (!rows) return null
      const pitching = cut(rows.pitching)
      const track = {
        games: cut(rows.track.games), pitchers: cut(rows.track.pitchers),
        batters: cut(rows.track.batters), highlights: cut(rows.track.highlights),
        pitchTypes: cut(pitchTypes ?? []),
      }
      return aggregateTracking(track, seasonPlayers, pitching, games, scope)
    },
    [rows, games, cut, pitchTypes, scope, seasonPlayers])
  // The player page is about now, so a click hands it the roster's own record, not the relabeled one.
  const rosterById = useMemo(() => new Map((rows?.players ?? []).map(p => [p.id, p])), [rows])
  const openPlayer = useCallback((p: WpblPlayer) => onOpenPlayer(rosterById.get(p.id) ?? p), [onOpenPlayer, rosterById])
  const [loading, setLoading] = useState(() => !(getCachedWpblTrackingBoard(season) && getCachedWpblAllPlayers()
    && getCachedWpblAllLines() && getCachedWpblPlayLog(null) && getCachedWpblPricedBalls()))

  // Revalidate on mount and on a change of season, but skip the round trip when the cache is
  // still fresh. Tracking is a slow, manually-published league batch (it barely moves within a
  // session), so a generous stale window keeps rapid swipes instant while still picking up new
  // batches.
  useEffect(() => {
    const TRACK_STALE_MS = 60_000
    const held = getCachedWpblTrackingBoard(season), pl = getCachedWpblAllPlayers(), ln = getCachedWpblAllLines()
    const heldPlays = getCachedWpblPlayLog(null), heldPriced = getCachedWpblPricedBalls()
    if (held && pl && ln && heldPlays && heldPriced) {
      setRows({ track: held, players: pl, pitching: ln.pitching, batting: ln.batting, plays: heldPlays, priced: heldPriced, env: getCachedWpblRunEnvironment() })
    }
    if (wpblTrackingCacheAgeMs(season) < TRACK_STALE_MS && heldPlays && heldPriced) return
    let cancelled = false
    Promise.all([
      fetchWpblTrackingBoard(season), fetchWpblAllPlayers(), fetchWpblAllLines(),
      fetchWpblPlayLog(null).catch(() => []), fetchWpblPricedBalls().catch(() => []), fetchWpblRunEnvironment().catch(() => null),
    ])
      .then(([track, players, lines, plays, priced, env]) => {
        if (cancelled) return
        setRows({ track, players, pitching: lines.pitching, batting: lines.batting, plays, priced, env })
        setLoading(false)
      })
      .catch(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [season])

  // The slice's finals, to say whether the radar covered all of them. 2026's was two games until
  // Dec 8 and all 30 after, so the note above the board cannot be written once.
  const finals = useMemo(() => season == null ? null : scopedGames(games, scope).filter(g =>
    g.status === 'final' && g.game_date != null && seasonOf({ game_date: g.game_date }) === season).length,
  [games, season, scope])

  // ── Expected stats (derive/expectedStats.ts). The model is fit once to every ball the league has
  //    tracked, both kinds of game, so a slice is priced by the same contact; the slice only picks
  //    which plate appearances are summed. ──
  const expected = useMemo(() => {
    if (!rows || rows.plays.length === 0 || rows.priced.length === 0) return null
    const joined = joinBalls(rows.plays, rows.priced)
    const keys = [...joined.keys()]
    const index = new Map(keys.map((k, i) => [k, i]))
    const model = fitContactModel(keys.map(k => { const j = joined.get(k)!; return { exit: j.ball.exit, launch: j.ball.launch, result: j.result } }))
    return { joined, index, model }
  }, [rows])
  const xstats = useMemo(() => {
    if (!expected || !rows) return null
    const seasonPlays = cut(rows.plays)
    // The wOBA weights the Players board uses: the stored table while it is current for this season,
    // else priced from the season's own regular-season plays, the same rule as StatsView's.
    const seasonGames = season == null ? games : games.filter(g => g.game_date != null && seasonOf({ game_date: g.game_date }) === season)
    const byId = new Map(seasonGames.map(g => [g.id, g]))
    const regular = seasonPlays.filter(p => { const g = byId.get(p.game_id); return g ? countsInStandings(g) : true })
    const w = runEnvironmentCurrent(rows.env, seasonGames) && rows.env
      ? rows.env.woba_weights
      : wobaWeights(playRunValues(regular, seasonGames, buildRunExpectancy(regular, seasonGames)))
    if (!w) return null
    return expectedStats(scopedLines(seasonPlays, games, scope), expected.joined, expected.model, w, k => expected.index.get(k))
  }, [expected, rows, cut, games, season, scope])
  // ── Plate discipline (derive/discipline.ts): every pitch of the season's finals, both kinds of
  //    game, read by its games so the read stays one season as the years pile up, and cut to the
  //    slice like the rest. Read after the board, which it does not hold up; the cards are the
  //    last on each side, so arriving later moves nothing above them. ──
  const seasonGameIds = useMemo(() => season == null ? [] : games
    .filter(g => g.status === 'final' && g.game_date != null && seasonOf({ game_date: g.game_date }) === season)
    .map(g => g.id), [games, season])
  const gamesKey = seasonGameIds.join(',')
  const [pitchRows, setPitchRows] = useState<{ key: string; rows: WpblExplorerPitchRow[] } | null>(() => {
    const held = seasonGameIds.length ? getCachedWpblGamesPitches(seasonGameIds) : null
    return held ? { key: gamesKey, rows: held } : null
  })
  useEffect(() => {
    if (!gamesKey) return
    let cancelled = false
    fetchWpblGamesPitches(gamesKey.split(','))
      .then(r => { if (!cancelled) setPitchRows({ key: gamesKey, rows: r }) })
      .catch(() => { /* the cards stay off; the board is unaffected */ })
    return () => { cancelled = true }
  }, [gamesKey])
  // The season's pitches, each tied to its play and its players: read once for the discipline cards
  // and the stuff grade. The roster's records, for their feed ids and heights (each batter's own
  // zone); the play names who threw and who batted wherever there is one. The cut is free on one
  // season's rows. Feed pitch types only, as the pitch-type table reads them.
  const seasonPitches = useMemo(() => {
    if (!rows || !pitchRows || pitchRows.key !== gamesKey || rows.plays.length === 0) return null
    return cut(explorerPitches(pitchRows.rows, rows.plays, rows.players, { estimate: false }))
  }, [rows, pitchRows, gamesKey, cut])
  const discipline = useMemo(() => {
    if (!seasonPitches) return null
    const pitches = scopedLines(seasonPitches, games, scope)
    return {
      hitting: tallyDisciplineBy(pitches, p => p.batterId),
      pitching: tallyDisciplineBy(pitches, p => p.pitcherId),
    }
  }, [seasonPitches, games, scope])
  // ── The stuff grade (derive/stuff.ts): fit to the whole season's swings, graded over the slice.
  //    Pitching side only, so the other side never pays for the fit. ──
  const stuff = useMemo(() => {
    if (!seasonPitches || side !== 'pitching' || !rows) return null
    const throws = new Map(rows.players.map(p => [p.id, p.throws]))
    return stuffByPitchType(seasonPitches, scopedLines(seasonPitches, games, scope), id => throws.get(id))
  }, [seasonPitches, side, rows, games, scope])

  const outcomeOf = useCallback((b: { game_id: string; sequence: number }) => {
    const play = expected?.joined.get(`${b.game_id}:${b.sequence}`)?.play
    return play ? ballOutcome(play as Parameters<typeof ballOutcome>[0]) : null
  }, [expected])

  const accent = WPBL_ACCENT
  // Text in the accent takes its foreground step: the raw accent is 2.4:1 on the light page, which
  // the sweep caught on every value and rank here once it covered the board (Dec 2026). The raw
  // one stays for the coverage strip's border and wash, where it is ornament, not ink.
  const fg = wpblAccentFg(useDark())
  const { units } = useUnits()

  // Each listed batted ball's result ("Flyout", "Home run"), from its play: the pitch's link names the
  // play, and the corrected play log says what came of it. Read once the hitting lists are on screen,
  // and only for the balls they show; the radar's hit type stands in until then, and for a ball the
  // linker could not place.
  const shownBalls = useMemo(() => side !== 'hitting' || !board ? []
    : [...new Set([...board.hardestHits.slice(0, 10), ...board.longestHits.slice(0, 10)].map(b => b.activityId))],
  [board, side])
  const [outcomes, setOutcomes] = useState<Map<string, string>>(() => new Map())
  useEffect(() => {
    if (shownBalls.length === 0) return
    let cancelled = false
    Promise.all([fetchWpblPitchPlaces(shownBalls), fetchWpblPlayLog(season)]).then(([places, log]) => {
      if (cancelled) return
      const playAt = new Map(log.map(p => [`${p.game_id}:${p.sequence}`, p]))
      const next = new Map<string, string>()
      for (const [id, at] of places) {
        const play = playAt.get(`${at.game_id}:${at.play_sequence}`)
        const label = play ? ballOutcome(play) : null
        if (label) next.set(id, label)
      }
      setOutcomes(next)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [shownBalls, season])
  if (loading) {
    return <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}><CircularProgress /></Box>
  }
  if (!board || board.pitchCount === 0) {
    return <EmptyState title="No tracking data" />
  }
  const whole = finals != null && finals > 0 && board.gameCount >= finals

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* Coverage note: a label and a count, with the why behind the info dot (house rule, Oct 21,
          2026: labels, not narration). A highlighted strip while the radar covers only part of the
          season, since that changes how every list below reads; a plain line once it covers every
          game (Dec 2026), when it is a caption and not a warning. */}
      <Box sx={whole ? { display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' } : {
        display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', p: 1.5, borderRadius: 2,
        border: '1px solid', borderColor: edge(accent),
        background: `linear-gradient(135deg, ${accent}26 0%, ${accent}0d 70%)`,
      }}>
        {!whole && (
          <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 800, textTransform: 'uppercase', letterSpacing: typePx(0.6), color: fg }}>
            Partial tracking data
          </Typography>
        )}
        <Typography sx={{ fontSize: whole ? TYPE_SCALE.meta : TYPE_SCALE.body, color: 'text.secondary' }}>
          {whole ? `Tracking data · ${board.gameCount} ${board.gameCount === 1 ? 'game' : 'games'}`
            : `${finals == null ? board.gameCount : `${board.gameCount} of ${finals}`} ${(finals ?? board.gameCount) === 1 ? 'game' : 'games'}`}
        </Typography>
        <InfoDot text={[
          whole
            ? `Tracking from the league's in-park radar, for every ${scope === 'postseason' ? 'playoff' : scope === 'all' ? '' : 'regular-season '}game.`
            : "Tracking from the league's in-park radar, for the games the league has published so far.",
          'Readings that look like tracking errors are left out.',
        ]} />
      </Box>

      {side === 'pitching' ? (
        <>
          <SectionCard bare title="Fastest pitches" titleAdornment={<InfoDot text={[
            "Each pitcher's fastest tracked pitch. Underneath: their average velocity, and how many pitches were tracked.",
          ]} />}>
            {board.veloLeaders.length === 0
              ? <EmptyState title="No velocity data" />
              : board.veloLeaders.slice(0, 10).map((l: VeloLeader, i, top) => (
                  <LeaderRow key={l.player?.id ?? l.name} {...leaderPlaces(top.map(x => fmtSpeed(x.maxVelo, units)))[i]} player={l.player} name={l.name} teamId={l.teamId}
                    value={fmtSpeed(l.maxVelo, units)} unit={speedUnit(units)} sub={`avg ${fmtSpeed(l.avgVelo, units)} · ${l.count} pitches`} accent={fg} onOpen={openPlayer} />
                ))}
          </SectionCard>

          {board.fastballLeaders.length > 0 && (
            <SectionCard bare title="Average fastball velocity" titleAdornment={<InfoDot text={[
              "Each pitcher's average fastball velocity on tracked pitches.",
              `Minimum ${board.minPitches} tracked fastballs.`,
            ]} />}>
              {board.fastballLeaders.slice(0, 8).map((l: FastballLeader, i, top) => (
                <LeaderRow key={l.player?.id ?? l.name} {...leaderPlaces(top.map(x => fmtSpeed(x.avgFb, units)))[i]} player={l.player} name={l.name} teamId={l.teamId}
                  value={fmtSpeed(l.avgFb, units)} unit={speedUnit(units)} sub={`${l.count} fastballs`} accent={fg} onOpen={openPlayer} />
              ))}
            </SectionCard>
          )}

          {board.pitchTypes.length > 0 && (
            <PitchTypeTable rows={board.pitchTypes} min={board.minTyped} accent={fg} onOpen={openPlayer} />
          )}

          {board.spinLeaders.length > 0 && (
            <SectionCard bare title="Highest average spin rate" titleAdornment={<InfoDot text={[
              "Each pitcher's average spin rate on tracked pitches, in revolutions per minute. Underneath: their highest, and how many pitches were tracked.",
              `Minimum ${board.minPitches} tracked pitches.`,
            ]} />}>
              {board.spinLeaders.slice(0, 8).map((l: SpinLeader, i, top) => (
                <LeaderRow key={l.player?.id ?? l.name} {...leaderPlaces(top.map(x => String(Math.round(x.avgSpin))))[i]} player={l.player} name={l.name} teamId={l.teamId}
                  value={String(Math.round(l.avgSpin))} unit="rpm" sub={`max ${Math.round(l.maxSpin)} · ${l.count} pitches`} accent={fg} onOpen={openPlayer} />
              ))}
            </SectionCard>
          )}

          {xstats && (
            <ExpectedCards side="pitching" stats={xstats} players={seasonPlayers} min={trackedMinBalls(board.gameCount)}
              accent={fg} outcomeOf={outcomeOf} onOpen={openPlayer} />
          )}

          {stuff && (
            <StuffCard rows={stuff.rows} league={stuff.league} players={seasonPlayers} min={board.minTyped}
              accent={fg} onOpen={openPlayer} />
          )}

          {discipline && (
            <DisciplineCards side="pitching" counts={discipline.pitching} players={seasonPlayers}
              trackedGames={board.gameCount} accent={fg} onOpen={openPlayer} />
          )}
        </>
      ) : (
        <>
          {board.hitCount === 0 ? (
            <EmptyState title="No batted-ball data" />
          ) : (
            <>
              <SectionCard bare title="Hardest-hit balls" titleAdornment={<InfoDot text={[
                'Tracked fair balls, by exit velocity: how fast the ball left the bat.',
              ]} />}>
                {board.hardestHits.slice(0, 10).map((b: BattedBall, i, top) => (
                  <LeaderRow key={i} {...leaderPlaces(top.map(x => fmtSpeed(x.exit ?? 0, units)))[i]} player={b.player} name={b.name} teamId={b.teamId}
                    value={fmtSpeed(b.exit ?? 0, units)} unit={speedUnit(units)} accent={fg} onOpen={openPlayer}
                    sub={[outcomes.get(b.activityId) ?? b.hitType, b.distance != null ? `${fmtDistance(b.distance, units)} ${distanceUnit(units)}` : null].filter(Boolean).join(' · ') || undefined} />
                ))}
              </SectionCard>

              {board.exitLeaders.length > 0 && (
                <SectionCard bare title="Average exit velocity" titleAdornment={<InfoDot text={[
                  "Each batter's average exit velocity on tracked fair balls.",
                  `Minimum ${board.minBalls} tracked fair balls.`,
                ]} />}>
                  {board.exitLeaders.slice(0, 8).map((l: ExitLeader, i, top) => (
                    <LeaderRow key={l.player?.id ?? l.name} {...leaderPlaces(top.map(x => fmtSpeed(x.avgExit, units)))[i]} player={l.player} name={l.name} teamId={l.teamId}
                      value={fmtSpeed(l.avgExit, units)} unit={speedUnit(units)} sub={`max ${fmtSpeed(l.maxExit, units)} · ${l.count} balls`} accent={fg} onOpen={openPlayer} />
                  ))}
                </SectionCard>
              )}

              {board.hardHitLeaders.length > 0 && (
                <SectionCard bare title="Hard-hit rate" titleAdornment={<InfoDot text={[
                  `Share of each batter's tracked fair balls hit ${hardHitText(units)} ${speedUnit(units)} or harder, about the hardest quarter of the league's.`,
                  `League: ${Math.round(100 * board.league.hard / Math.max(1, board.league.balls))}%. Minimum ${board.minBalls} tracked fair balls.`,
                ]} />}>
                  {board.hardHitLeaders.slice(0, 8).map((l: ExitLeader, i, top) => (
                    <LeaderRow key={l.player?.id ?? l.name} {...leaderPlaces(top.map(x => `${Math.round(100 * x.hard / x.count)}`))[i]} player={l.player} name={l.name} teamId={l.teamId}
                      value={`${Math.round(100 * l.hard / l.count)}`} unit="%" sub={`${l.hard} of ${l.count} balls`} accent={fg} onOpen={openPlayer} />
                  ))}
                </SectionCard>
              )}

              {board.longestHits.length > 0 && (
                <SectionCard bare title="Longest batted balls" titleAdornment={<InfoDot text={[
                  'Tracked fair balls, by distance.',
                ]} />}>
                  {board.longestHits.slice(0, 10).map((b: BattedBall, i, top) => (
                    <LeaderRow key={i} {...leaderPlaces(top.map(x => fmtDistance(x.distance!, units)))[i]} player={b.player} name={b.name} teamId={b.teamId}
                      value={fmtDistance(b.distance!, units)} unit={distanceUnit(units)} accent={fg} onOpen={openPlayer}
                      sub={[outcomes.get(b.activityId) ?? b.hitType, b.exit != null ? `${fmtSpeed(b.exit, units)} ${speedUnit(units)} EV` : null].filter(Boolean).join(' · ') || undefined} />
                  ))}
                </SectionCard>
              )}

              {xstats && (
                <ExpectedCards side="hitting" stats={xstats} players={seasonPlayers} min={trackedMinBalls(board.gameCount)}
                  accent={fg} outcomeOf={outcomeOf} onOpen={openPlayer} />
              )}

              {discipline && (
                <DisciplineCards side="hitting" counts={discipline.hitting} players={seasonPlayers}
                  trackedGames={board.gameCount} accent={fg} onOpen={openPlayer} />
              )}
            </>
          )}
        </>
      )}
    </Box>
  )
}
