// Every tracked ball in play, one row each, for `wpbl_tracked_balls` (the migration
// scripts/migrations/20261213210837_wpbl_tracked_balls.sql says why it is stored). Written by the
// tracked-seasons job from the same fit the Tracked board prices with, so a ball's xBA on a game page
// is the number the board's own lists would give it.
//
// PURE: the fit, the plays, the readings, the schedule and the box-score lines in; rows out.
import { contactResult, type ContactResult } from './expectedStats'
import { countsInStandings, seasonOf } from '../season'
import type { ExpectedFit } from './trackedSeason'
import type { WpblLogPlay } from '../api/plays'
import type { WpblBattingLine, WpblGame } from '../types'

/** One radar reading of a fair ball in play, tied to its play, with what the events view kept of it:
 *  the misread exit speeds are already null. */
export interface BallReading {
  game_id: string
  play_sequence: number
  exit: number | null
  launch: number | null
  distance: number | null
}

/** A stored ball, as the job writes it and a page reads it. */
export interface TrackedBallRow {
  game_id: string
  play_sequence: number
  season: number
  postseason: boolean
  batter_id: string | null
  team_id: string | null
  /** The play's pitcher, and the team in the field for that half-inning (the schedule's, never the
   *  roster's now). Null on rows written before Dec 15, 2026 until the job's next run. */
  pitcher_id: string | null
  pitcher_team_id: string | null
  result: ContactResult
  /** The batter was put out: not an error, not a fielder's choice. */
  batter_out: boolean
  exit: number | null
  launch: number | null
  distance: number | null
  xba: number | null
  /** Expected total bases on the ball, priced with xBA. */
  xslg: number | null
}

// The two ways a batter reaches on a ball the scorer still files as an out for batting average.
const REACHED = /reached\b.*\b(error|fielder'?s choice)\b/i

/**
 * Each ball's row. Priced only where the fit holds it (the same filter as the priced read), and with
 * its own training index skipped, as expectedStats prices it: a ball counted as its own neighbor
 * would be pulled toward what it did, and the gap xBA exists to show would shrink.
 */
export function trackedBallRows(
  fit: ExpectedFit | null, plays: readonly WpblLogPlay[], readings: readonly BallReading[],
  games: readonly WpblGame[], batting: readonly WpblBattingLine[],
): TrackedBallRow[] {
  const byPlay = new Map(plays.map(p => [`${p.game_id}:${p.sequence}`, p]))
  const gameById = new Map(games.map(g => [g.id, g]))
  const teamAt = new Map<string, string>()
  for (const l of batting) if (l.team_id) teamAt.set(`${l.player_id}|${l.game_id}`, l.team_id)
  const out: TrackedBallRow[] = []
  const seen = new Set<string>()
  for (const r of readings) {
    const key = `${r.game_id}:${r.play_sequence}`
    const play = byPlay.get(key), game = gameById.get(r.game_id)
    if (!play || !game || seen.has(key)) continue
    const result = contactResult(play)
    const season = seasonOf(game)
    if (!result || season == null) continue
    seen.add(key)
    const i = fit?.index.get(key)
    const ball = fit && i != null ? fit.joined.get(key)?.ball : undefined
    const pr = ball ? fit!.model.predict(ball.exit, ball.launch, i) : null
    const et = play.event_type ?? ''
    out.push({
      game_id: r.game_id, play_sequence: r.play_sequence, season, postseason: !countsInStandings(game),
      batter_id: play.batter_id, team_id: play.batter_id ? teamAt.get(`${play.batter_id}|${r.game_id}`) ?? null : null,
      pitcher_id: play.pitcher_id ?? null,
      pitcher_team_id: play.half === 'top' ? game.home_team_id : play.half === 'bottom' ? game.away_team_id : null,
      result, batter_out: result === 'out' && et !== 'fielders_choice' && !REACHED.test(play.narrative ?? ''),
      exit: r.exit, launch: r.launch, distance: r.distance,
      xba: pr ? 1 - pr.out : null, xslg: pr ? pr.single + 2 * pr.double + 3 * pr.triple + 4 * pr.hr : null,
    })
  }
  return out
}
