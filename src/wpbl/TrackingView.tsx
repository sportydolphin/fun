import { useCallback, useEffect, useMemo, useState } from 'react'
import { NameText } from '../ui/NameText'
import { edge } from '../ui/card'
import { Box, Typography, CircularProgress } from '@mui/material'
import {
  fetchWpblTrackingBoard, fetchWpblAllPlayers, fetchWpblAllLines,
  getCachedWpblTrackingBoard, getCachedWpblAllPlayers, getCachedWpblAllLines, wpblTrackingCacheAgeMs,
} from './api'
import { aggregateTracking, hardHitText } from './tracking'
import { fetchWpblTrackingPitchTypes, getCachedWpblTrackingPitchTypes } from './api'
import { breakText, pitchTypeLabel } from './trackingReadings'
import type { WpblTrackPitchType } from './types'
import { PillGroup } from './ui'
import { seasonClubs, withSeasonClubs } from './stats'
import type { WpblBattingLine } from './types'
import { countsInStandings, seasonOf, type WpblDatedSeasonGame } from './season'
import type { TrackingBoard, VeloLeader, SpinLeader, FastballLeader, ExitLeader, BattedBall, PitchTypeRow } from './tracking'

type TrackingRows = {
  track: Parameters<typeof aggregateTracking>[0]
  players: Parameters<typeof aggregateTracking>[1]
  pitching: Parameters<typeof aggregateTracking>[2]
  batting: WpblBattingLine[]
}
import { WPBL_ACCENT, wpblAccentFg } from './constants'
import { useDark } from '../ui/useDark'
import { SectionCard, LeaderRow, leaderPlaces, CARD_BORDER, chromePx } from './ui'
import { useUnits } from '../UnitsContext'
import { fmtSpeed, fmtDistance, speedUnit, distanceUnit } from '../lib/units'
import type { WpblTeam, WpblPlayer } from './types'
import { typePx } from '../ui/scale'
import { InfoDot } from '../ui/InfoDot'
import { useWpblSeason } from './SeasonContext'
import { TYPE_SCALE } from '../ui/card'

// The section's TrackMan showcase: season-wide velocity, spin, and batted-ball leaderboards
// derived from the feed's pitch tracking (the distinctive data the WPBL feed carries that
// even the MLB app has no equivalent for). Self-contained: fetches + aggregates on mount.

// A big league-best callout tile (fastest pitch / hardest hit / longest hit).
function BestTile({ label, value, unit, name, accent }: {
  label: string; value: string; unit: string; name: string; accent: string
}) {
  return (
    <Box sx={{
      flex: 1, minWidth: chromePx(130), p: 1.25, borderRadius: 2, border: '1px solid', borderColor: CARD_BORDER,
      background: `linear-gradient(135deg, ${accent}1f 0%, transparent 70%)`,
    }}>
      <Typography sx={{ fontSize: TYPE_SCALE.caption, fontWeight: 800, textTransform: 'uppercase', letterSpacing: typePx(0.6), color: 'text.secondary' }}>{label}</Typography>
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.4, mt: 0.25 }}>
        <Typography sx={{ fontSize: TYPE_SCALE.page, fontWeight: 800, lineHeight: 1, fontVariantNumeric: 'tabular-nums', color: accent }}>{value}</Typography>
        <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary' }}>{unit}</Typography>
      </Box>
      <NameText name={name} sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 600, mt: 0.4 }} />
    </Box>
  )
}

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
    <SectionCard bare title="Pitch types" titleAdornment={<InfoDot text={[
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

export default function WpblTrackingView({ side, games, onOpenPlayer }: {
  teams?: WpblTeam[]
  /** The schedule, so the boards below can be season boards. Required by `aggregateTracking`
   *  for the reason season.ts gives: a tracking row cannot say which game it belongs to. */
  games: WpblDatedSeasonGame[]
  // Which half of the game to show. Owned by the Stats bar above, not by this view: it used
  // to keep its own Hitting/Pitching SegNav, so a reader who had already chosen a side one
  // level up was asked the same question again the moment they got here.
  side: 'hitting' | 'pitching'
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
    return tr && pl && ln ? { track: tr, players: pl, pitching: ln.pitching, batting: ln.batting } : null
  })
  // The league's pitch types, read apart from the board (only this side draws them) and merged into
  // it once they land, so the board draws first and the table joins it.
  const [pitchTypes, setPitchTypes] = useState<WpblTrackPitchType[] | null>(() => getCachedWpblTrackingPitchTypes(season))
  useEffect(() => {
    let cancelled = false
    fetchWpblTrackingPitchTypes(season).then(r => { if (!cancelled) setPitchTypes(r) })
    return () => { cancelled = true }
  }, [season])
  // Cut to the year on screen first: the lines are every season's, and the board is when the
  // schedule had not yet said which season is on screen.
  const board = useMemo<TrackingBoard | null>(
    () => {
      if (!rows) return null
      const pitching = cut(rows.pitching)
      // Each leader wears the team they threw or hit for that season (`seasonClubs`), not the
      // roster's, which is where they are now and moves in the offseason.
      const players = withSeasonClubs(rows.players, seasonClubs(cut(rows.batting), pitching, rows.players))
      const track = {
        games: cut(rows.track.games), pitchers: cut(rows.track.pitchers),
        batters: cut(rows.track.batters), highlights: cut(rows.track.highlights),
        pitchTypes: cut(pitchTypes ?? []),
      }
      return aggregateTracking(track, players, pitching, games)
    },
    [rows, games, cut, pitchTypes])
  // The player page is about now, so a click hands it the roster's own record, not the relabeled one.
  const rosterById = useMemo(() => new Map((rows?.players ?? []).map(p => [p.id, p])), [rows])
  const openPlayer = useCallback((p: WpblPlayer) => onOpenPlayer(rosterById.get(p.id) ?? p), [onOpenPlayer, rosterById])
  const [loading, setLoading] = useState(
    () => !(getCachedWpblTrackingBoard(season) && getCachedWpblAllPlayers() && getCachedWpblAllLines()))

  // Revalidate on mount and on a change of season, but skip the round trip when the cache is
  // still fresh. Tracking is a slow, manually-published league batch (it barely moves within a
  // session), so a generous stale window keeps rapid swipes instant while still picking up new
  // batches.
  useEffect(() => {
    const TRACK_STALE_MS = 60_000
    const held = getCachedWpblTrackingBoard(season), pl = getCachedWpblAllPlayers(), ln = getCachedWpblAllLines()
    if (held && pl && ln) setRows({ track: held, players: pl, pitching: ln.pitching, batting: ln.batting })
    if (wpblTrackingCacheAgeMs(season) < TRACK_STALE_MS) return
    let cancelled = false
    Promise.all([fetchWpblTrackingBoard(season), fetchWpblAllPlayers(), fetchWpblAllLines()])
      .then(([track, players, lines]) => {
        if (cancelled) return
        setRows({ track, players, pitching: lines.pitching, batting: lines.batting })
        setLoading(false)
      })
      .catch(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [season])

  // The season's regular-season finals, to say whether the radar covered all of them. 2026's was
  // two games until Dec 8 and all 30 after, so the note above the board cannot be written once.
  const finals = useMemo(() => season == null ? null : games.filter(g =>
    g.status === 'final' && countsInStandings(g) && g.game_date != null && seasonOf({ game_date: g.game_date }) === season).length,
  [games, season])

  const accent = WPBL_ACCENT
  // Text in the accent takes its foreground step: the raw accent is 2.4:1 on the light page, which
  // the sweep caught on every value and rank here once it covered the board (Dec 2026). The raw
  // one stays for the coverage strip's border and wash, where it is ornament, not ink.
  const fg = wpblAccentFg(useDark())
  const { units } = useUnits()
  const bests = useMemo(() => {
    if (!board) return []
    const fp = board.fastestPitches[0]
    const hh = board.hardestHits[0]
    const lh = board.longestHits[0]
    const tiles: { label: string; value: string; unit: string; name: string }[] = []
    if (side === 'pitching') {
      if (fp) tiles.push({ label: 'Fastest pitch', value: fmtSpeed(fp.velo, units), unit: speedUnit(units), name: fp.name })
    } else {
      if (hh && hh.exit != null) tiles.push({ label: 'Hardest hit', value: fmtSpeed(hh.exit, units), unit: `${speedUnit(units)} EV`, name: hh.name })
      if (lh && lh.distance != null) tiles.push({ label: 'Longest hit', value: fmtDistance(lh.distance, units), unit: distanceUnit(units), name: lh.name })
    }
    return tiles
  }, [board, units, side])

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
            ? "Tracking from the league's in-park radar, for every regular-season game."
            : "Tracking from the league's in-park radar, for the games the league has published so far.",
          'Readings that look like tracking errors are left out.',
          'Some pitches have no pitcher listed because the feed leaves out the name.',
        ]} />
      </Box>

      {/* League bests */}
      {bests.length > 0 && (
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {bests.map(t => <BestTile key={t.label} {...t} accent={fg} />)}
        </Box>
      )}

      {side === 'pitching' ? (
        <>
          <SectionCard bare title="Fastest pitchers" titleAdornment={<InfoDot text={[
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
            <SectionCard bare title="Fastball velocity" titleAdornment={<InfoDot text={[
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
            <SectionCard bare title="Most spin" titleAdornment={<InfoDot text={[
              "Each pitcher's average spin rate on tracked pitches, in revolutions per minute. Underneath: their highest, and how many pitches were tracked.",
              `Minimum ${board.minPitches} tracked pitches.`,
            ]} />}>
              {board.spinLeaders.slice(0, 8).map((l: SpinLeader, i, top) => (
                <LeaderRow key={l.player?.id ?? l.name} {...leaderPlaces(top.map(x => String(Math.round(x.avgSpin))))[i]} player={l.player} name={l.name} teamId={l.teamId}
                  value={String(Math.round(l.avgSpin))} unit="rpm" sub={`max ${Math.round(l.maxSpin)} · ${l.count} pitches`} accent={fg} onOpen={openPlayer} />
              ))}
            </SectionCard>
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
                    sub={[b.hitType, b.distance != null ? `${fmtDistance(b.distance, units)} ${distanceUnit(units)}` : null].filter(Boolean).join(' · ') || undefined} />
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
                <SectionCard bare title="Longest tracked hits" titleAdornment={<InfoDot text={[
                  'Tracked fair balls, by distance.',
                ]} />}>
                  {board.longestHits.slice(0, 10).map((b: BattedBall, i, top) => (
                    <LeaderRow key={i} {...leaderPlaces(top.map(x => fmtDistance(x.distance!, units)))[i]} player={b.player} name={b.name} teamId={b.teamId}
                      value={fmtDistance(b.distance!, units)} unit={distanceUnit(units)} accent={fg} onOpen={openPlayer}
                      sub={[b.hitType, b.exit != null ? `${fmtSpeed(b.exit, units)} ${speedUnit(units)} EV` : null].filter(Boolean).join(' · ') || undefined} />
                  ))}
                </SectionCard>
              )}
            </>
          )}
        </>
      )}
    </Box>
  )
}
