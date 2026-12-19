import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useDark } from '../ui/useDark'
import { wpblAccentFg } from './constants'
import { BestsBoards, BestsBoardSkeleton, type BestsBoardShape } from '../ui/bestsBoards'
import { BEST_ROWS } from '../league/bests'
import GameLineRow from './GameLineRow'
import { scopedGames, seasonOf, type SeasonScope } from './season'
import { useWpblSeason } from './SeasonContext'
import { useUnits } from '../UnitsContext'
import { fmtSpeed, fmtDistance, speedUnit, distanceUnit } from '../lib/units'
import {
  fetchWpblTrackingBoard, getCachedWpblTrackingBoard, fetchWpblGamesPitches, getCachedWpblGamesPitches,
  fetchWpblPitchPlaces, type WpblExplorerPitchRow,
} from './api'
import { fetchWpblPlayLog } from './api/plays'
import { fetchWpblTopBalls } from './api/trackedBalls'
import type { TrackedBallRow } from './derive/trackedBalls'
import { fmtRate } from './stats'
import type { WpblLogPlay } from './api/plays'
import { trackedBoard, trackedPitches } from './derive/trackedSeason'
import { tempoGaps } from './derive/tempo'
import { rankEvents, TRACKED_BESTS, TRACKED_GRAIN_LABEL, type TrackedBestRow, type TrackedEvent } from './derive/bestsTracked'
import { ballOutcome } from './ballOutcome'
import type { WpblBattingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblTrackingBoardRows } from './types'

// Bests' Pitch and Batted ball grains (docs/STATS_LAYOUT_PLAN.md, step 3): the single fastest and
// quickest pitches, and the hardest-hit and longest balls. They lived on the Tracked board until
// Dec 2026, which was a board of single events on a tab whose record book is Bests.
//
// THE TEAM IS THE BOX-SCORE LINE'S FOR THAT GAME, as on the Game grain: a roster row means "now".
//
// Read on demand, in a chunk of its own: the Game grain costs no fetch, and these need the season's
// tracking board and, for the quickest pitch, every tracked pitch and play of the season.

/** The tracked games a slice counts: its finals, in the year on screen unless every year is. */
function sliceFinals(games: WpblGame[], season: number | null, scope: SeasonScope): WpblGame[] {
  return scopedGames(games.filter(g => g.status === 'final' && g.game_date != null
    && (season == null || seasonOf({ game_date: g.game_date }) === season)), scope)
}

const SECONDS = (v: number) => v.toFixed(2)

const RESULT_WORD: Record<TrackedBallRow['result'], string> = { out: 'Out', single: 'Single', double: 'Double', triple: 'Triple', hr: 'Home run' }

export default function WpblBestsTracked({ side, players, batting, pitching, games, scope, tabs, onOpenPlayer, onOpenGame }: {
  side: 'hitting' | 'pitching'
  players: WpblPlayer[]
  batting: WpblBattingLine[]
  pitching: WpblPitchingLine[]
  games: WpblGame[]
  scope: SeasonScope
  tabs: ReactNode
  onOpenPlayer?: (p: WpblPlayer) => void
  onOpenGame?: (g: WpblGame) => void
}) {
  const { cut, season, seasons } = useWpblSeason(games, { all: true })
  const accent = wpblAccentFg(useDark())
  const { units } = useUnits()

  // ── The season's tracking board: the fastest pitches, the hardest and longest balls. ──
  const [track, setTrack] = useState<{ season: number | null; rows: WpblTrackingBoardRows } | null>(() => {
    const held = getCachedWpblTrackingBoard(season)
    return held ? { season, rows: held } : null
  })
  useEffect(() => {
    let cancelled = false
    fetchWpblTrackingBoard(season)
      .then(rows => { if (!cancelled) setTrack({ season, rows }) })
      .catch(() => { if (!cancelled) setTrack({ season, rows: { games: [], pitchers: [], batters: [], highlights: [] } }) })
    return () => { cancelled = true }
  }, [season])

  const finals = useMemo(() => sliceFinals(games, season, scope), [games, season, scope])
  const gameById = useMemo(() => new Map(finals.map(g => [g.id, g])), [finals])
  const byId = useMemo(() => new Map(players.map(p => [p.id, p])), [players])
  // The team each player was on that day, off the lines.
  const teamAt = useMemo(() => {
    const m = new Map<string, string>()
    for (const l of side === 'pitching' ? pitching : batting) if (l.team_id) m.set(`${l.player_id}|${l.game_id}`, l.team_id)
    return m
  }, [side, batting, pitching])

  const board = useMemo(() => {
    if (!track || track.season !== season) return null
    const t = track.rows
    return trackedBoard({ games: cut(t.games), pitchers: cut(t.pitchers), batters: cut(t.batters), highlights: cut(t.highlights) },
      [], players, cut(pitching), games, scope)
  }, [track, season, cut, players, pitching, games, scope])

  // ── Pitching: every tracked pitch and play of the slice, for the quickest pitch. ──
  const ids = useMemo(() => finals.map(g => g.id), [finals])
  const idsKey = ids.join(',')
  const [pitchData, setPitchData] = useState<{ key: string; rows: WpblExplorerPitchRow[]; plays: WpblLogPlay[] } | null>(null)
  useEffect(() => {
    if (side !== 'pitching' || !idsKey) return
    let cancelled = false
    const held = getCachedWpblGamesPitches(idsKey.split(','))
    Promise.all([held ? Promise.resolve(held) : fetchWpblGamesPitches(idsKey.split(',')), fetchWpblPlayLog(season)])
      .then(([rows, plays]) => { if (!cancelled) setPitchData({ key: idsKey, rows, plays }) })
      .catch(() => { if (!cancelled) setPitchData({ key: idsKey, rows: [], plays: [] }) })
    return () => { cancelled = true }
  }, [side, idsKey, season])

  // ── Hitting: what came of each listed ball ("Flyout", "Home run"), from its play. ──
  const shownBalls = useMemo(() => side !== 'hitting' || !board ? []
    : [...new Set([...board.hardestHits, ...board.longestHits].map(b => b.activityId))], [board, side])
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

  // ── Hitting: the stored balls' extremes of xBA, an out hit like a hit and a hit hit like an out.
  //    Read per season and kind of game, as they are stored; every season and both kinds are merged. ──
  const ballAsks = useMemo(() => {
    if (side !== 'hitting') return []
    const years = season != null ? [season] : seasons
    const posts = scope === 'all' ? [false, true] : [scope === 'postseason']
    return years.flatMap(y => posts.map(p => ({ y, p })))
  }, [side, season, seasons, scope])
  const asksKey = ballAsks.map(a => `${a.y}${a.p ? 'p' : 'r'}`).join(',')
  const [xbaBalls, setXbaBalls] = useState<{ key: string; outs: TrackedBallRow[]; hits: TrackedBallRow[] } | null>(null)
  useEffect(() => {
    if (!asksKey) return
    let cancelled = false
    const N = 12
    Promise.all(ballAsks.map(a => Promise.all([
      fetchWpblTopBalls(a.y, a.p, 'xba', { kind: 'out' }, N),
      fetchWpblTopBalls(a.y, a.p, 'xba', { kind: 'hit', ascending: true }, N),
    ]))).then(r => {
      if (!cancelled) setXbaBalls({ key: asksKey, outs: r.flatMap(x => x[0]), hits: r.flatMap(x => x[1]) })
    }).catch(() => { if (!cancelled) setXbaBalls({ key: asksKey, outs: [], hits: [] }) })
    return () => { cancelled = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `asksKey` is `ballAsks` spelled as a string, so a new array of the same asks reads nothing again
  }, [asksKey])

  const teamOf = (playerId: string | null | undefined, gameId: string, fallback: string | null) =>
    (playerId ? teamAt.get(`${playerId}|${gameId}`) : undefined) ?? fallback

  const speed = (v: number) => fmtSpeed(v, units)
  const dist = (v: number) => fmtDistance(v, units)

  const boards = useMemo((): BestsBoardShape<TrackedBestRow>[] => {
    const [first, second] = TRACKED_BESTS[side]
    const shape = (b: { key: string; label: string }, unit: string, rows: TrackedBestRow[]) => ({ key: b.key, label: b.label, unit, rows, more: 0 })
    if (side === 'pitching') {
      const fastest: TrackedEvent[] = (board?.fastestPitches ?? []).map((e, i) => ({
        key: `fast-${e.gameId}-${i}`, value: e.velo, detail: e.pitchType ?? '', player: e.player, name: e.name,
        teamId: teamOf(e.player?.id, e.gameId, e.teamId), gameId: e.gameId,
      }))
      let quickest: TrackedEvent[] = []
      if (pitchData && pitchData.key === idsKey && pitchData.plays.length) {
        const pitches = cut(trackedPitches(pitchData.rows, pitchData.plays, players)).filter(p => gameById.has(p.game_id))
        quickest = tempoGaps(pitches, cut(pitchData.plays)).map(({ pitch, gap, on }) => {
          const p = pitch.pitcherId ? byId.get(pitch.pitcherId) ?? null : null
          const batter = pitch.batterId ? byId.get(pitch.batterId)?.name : null
          return {
            key: `quick-${pitch.id}`, value: gap, player: p, name: p?.name ?? '—',
            detail: [on ? 'Runners on' : 'Bases empty', batter ? `to ${batter}` : null].filter(Boolean).join(', '),
            teamId: teamOf(pitch.pitcherId, pitch.game_id, p?.team_id ?? null), gameId: pitch.game_id,
          }
        })
      }
      return [
        shape(first, speedUnit(units), rankEvents(fastest, gameById, speed)),
        shape(second, 's', rankEvents(quickest, gameById, SECONDS, true)),
      ]
    }
    const balls = (list: NonNullable<typeof board>['hardestHits'], value: (b: typeof list[number]) => number | null, more: (b: typeof list[number]) => string | null) =>
      list.flatMap((b): TrackedEvent[] => {
        const v = value(b)
        return v == null ? [] : [{
          key: b.activityId, value: v, player: b.player, name: b.name, gameId: b.gameId,
          teamId: teamOf(b.player?.id, b.gameId, b.teamId),
          detail: [outcomes.get(b.activityId) ?? b.hitType, more(b)].filter(Boolean).join(', '),
        }]
      })
    const [, , third, fourth] = TRACKED_BESTS.hitting
    // A stored ball: what came of it, then its speed and angle, so a .038 xBA double reads as the
    // 80 mph pop-up it was.
    const stored = (list: readonly TrackedBallRow[], word: boolean) => list.flatMap((b): TrackedEvent[] => {
      if (b.xba == null) return []
      const p = b.batter_id ? byId.get(b.batter_id) ?? null : null
      return [{
        key: `${b.game_id}:${b.play_sequence}`, value: b.xba, player: p, name: p?.name ?? '\u2014', gameId: b.game_id,
        teamId: b.team_id ?? p?.team_id ?? null,
        detail: [word ? RESULT_WORD[b.result] : null, b.exit != null ? `${speed(b.exit)} ${speedUnit(units)}` : null,
          b.launch != null ? `${Math.round(b.launch)}\u00b0` : null].filter(Boolean).join(', '),
      }]
    })
    const xb = xbaBalls && xbaBalls.key === asksKey ? xbaBalls : null
    return [
      shape(first, speedUnit(units), rankEvents(
        balls(board?.hardestHits ?? [], b => b.exit, b => b.distance != null ? `${dist(b.distance)} ${distanceUnit(units)}` : null), gameById, speed)),
      shape(second, distanceUnit(units), rankEvents(
        balls(board?.longestHits ?? [], b => b.distance, b => b.exit != null ? `${speed(b.exit)} ${speedUnit(units)} EV` : null), gameById, dist)),
      shape(third, 'xBA', rankEvents(stored(xb?.outs ?? [], false), gameById, fmtRate)),
      shape(fourth, 'xBA', rankEvents(stored(xb?.hits ?? [], true), gameById, fmtRate, true)),
    ]
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `speed`, `dist` and `teamOf` are rebuilt each render from `units` and `teamAt`, both listed
  }, [side, board, pitchData, idsKey, cut, players, gameById, byId, outcomes, units, teamAt, xbaBalls, asksKey])

  const loading = board == null || (side === 'pitching' && (pitchData == null || pitchData.key !== idsKey) && idsKey !== '')
    || (side === 'hitting' && asksKey !== '' && xbaBalls?.key !== asksKey)
  const tracked = board?.gameCount ?? 0

  return (
    <BestsBoards boards={boards} finals={tracked} gamesWord={tracked === 1 ? 'tracked game' : 'tracked games'}
      grain={TRACKED_GRAIN_LABEL[side]} empty="No tracking data" above={tabs}
      loading={loading} skeleton={b => <BestsBoardSkeleton key={b.key} label={b.label} rows={BEST_ROWS} />}
      renderRow={(r, i, b) => (
        <GameLineRow key={r.key} rank={r.rank} tied={r.tied} name={r.name} player={r.player} teamId={r.teamId}
          game={r.game} detail={r.detail} value={r.display} unit={b.unit} accent={accent}
          divider={i > 0} side={side} onOpenPlayer={onOpenPlayer} onOpenGame={onOpenGame} />
      )} />
  )
}

