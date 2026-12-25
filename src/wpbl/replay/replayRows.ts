import { useEffect, useMemo, useState } from 'react'
import {
  fetchWpblAllPlayers, fetchWpblCatcherThrows, fetchWpblGameBalls, fetchWpblGameBetween, fetchWpblGameFielding, fetchWpblGameLines,
  fetchWpblGamePlays, fetchWpblGameTracking, fetchWpblSchedule, fetchWpblTeams,
} from '../api'
import { buildGameReplay, type GameReplay, type ReplayBall, type ScorerNote } from '../derive/gameReplay'
import type { PlayRecord } from '../derive/playFielding'
import type { CatcherThrow } from '../derive/trackedFielding'
import type { GameWinProb } from '../derive/winProbability'
import type { LiveNote } from '../../league/liveNotes'
import { buildWpblTimeline, type BetweenPitches } from '../liveField'
import type { WpblBattingLine, WpblGame, WpblGamePitch, WpblGamePlay, WpblPitchingLine, WpblRunValuePlay } from '../types'
import type { League } from './ReplayScreen'

// What both replays read: the league's names and one game's rows. What each adds of its own (the notes and
// the scorers' remarks, or only the odds) comes through `more`.

export interface GameRows<T> {
  id: string
  more: T
  plays: WpblGamePlay[]
  batting: WpblBattingLine[]
  pitching: WpblPitchingLine[]
  tracking: WpblGamePitch[]
  balls: ReplayBall[]
  records: PlayRecord[]
  between: Map<number, BetweenPitches>
  catcherThrows: CatcherThrow[]
}

export function useReplayLeague(): League | null {
  const [league, setLeague] = useState<League | null>(null)
  useEffect(() => {
    let gone = false
    void Promise.all([fetchWpblSchedule(), fetchWpblAllPlayers(), fetchWpblTeams()])
      .then(([games, players, teams]) => { if (!gone) setLeague({ games, players, teams }) })
    return () => { gone = true }
  }, [])
  return league
}

/** `more` is a function of the module, not of a render: a new one reads everything again. */
export function useReplayRows<T>(gameId: string, more: (gameId: string) => Promise<T>): GameRows<T> | null {
  const [rows, setRows] = useState<GameRows<T> | null>(null)
  useEffect(() => {
    let gone = false
    void Promise.all([fetchWpblGamePlays(gameId), fetchWpblGameLines(gameId), fetchWpblGameTracking(gameId), fetchWpblGameBalls(gameId),
      fetchWpblGameFielding(gameId), fetchWpblGameBetween(gameId), fetchWpblCatcherThrows(), more(gameId)])
      .then(([plays, lines, tracking, balls, records, between, catcherThrows, extra]) => {
        if (!gone) setRows({ id: gameId, more: extra, plays, batting: lines.batting, pitching: lines.pitching, tracking, balls, records, between, catcherThrows })
      })
    return () => { gone = true }
  }, [gameId, more])
  return useMemo(() => (rows?.id === gameId ? rows : null), [rows, gameId])
}

export function replayOf({ league, game, rows, winProb, notes, scorerNotes }: {
  league: League; game: WpblGame; rows: GameRows<unknown>
  winProb: GameWinProb | null; notes: readonly LiveNote[]; scorerNotes: readonly ScorerNote[]
}): GameReplay {
  const heights = new Map(league.players.map(p => [p.id, p.height_in ?? null]))
  return buildGameReplay({
    game, plays: rows.plays as unknown as WpblRunValuePlay[], winProb, tracking: rows.tracking, balls: rows.balls, records: rows.records, catcherThrows: rows.catcherThrows, scorerNotes, notes,
    heightOf: id => heights.get(id) ?? null,
    timeline: buildWpblTimeline({ game, plays: rows.plays, players: league.players, battingLines: rows.batting, pitchingLines: rows.pitching, between: rows.between }),
  })
}
