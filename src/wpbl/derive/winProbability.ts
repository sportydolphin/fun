import { runsOnPlay } from './playByPlay'
import {
  baseCode, buildRunExpectancy, DIST_MAX,
  type BaseCode, type ReTable, type RunValueGame,
} from './runExpectancy.ts'
import { REGULATION_INNINGS } from '../innings'
import { countsInStandings } from '../../league/season.ts'
import { stealRunners } from './baserunning.ts'
import type { WpblGame, WpblRunValuePlay } from '../types'

/**
 * Win probability, and what each play did to it, from this league's own plays.
 *
 * WHY THIS IS POSSIBLE WITH NO HISTORY. The usual way to get win probability is to look up
 * how often teams in this exact situation went on to win, across decades of games. That is
 * out of reach here by three orders of magnitude: the state space is inning x half x outs x
 * eight base states x score margin, about seven thousand cells, and the league has played
 * 1,820 plays in total. Any cell-by-cell estimate would be one game's worth of noise.
 *
 * So nothing here is looked up. Two DISTRIBUTIONS are measured, both of which the
 * run-expectancy walk already produces, and the rest is arithmetic:
 *
 *   1. how many runs a half-inning still produces from each base-out state (`ReCell.dist`)
 *   2. how many a whole one produces, which is the same thing from nobody on, nobody out
 *
 * Given those, win probability is exact. Work backwards from the last out, and at each
 * half-inning convolve the run distribution against the win probability of every score the
 * next half could start from. No simulation, no sampling noise, no seed: the same game state
 * always returns the same number, which matters for a chart somebody might screenshot.
 *
 * WHAT IT DOES NOT KNOW. It is team-neutral, like every published win-probability model: it
 * has no idea who is pitching, who is up, or that one team has outscored the league by fifty
 * runs. It is a statement about the situation, not about the two teams in it. And the
 * distributions behind it come from 263 half-innings, so the tail is thin, which is why the
 * runs axis is capped (see DIST_MAX) rather than pretending to know the shape of a nine-run
 * inning. Both of those belong on any surface that draws this.
 *
 * PURE. Arrays in, plain shapes out, no supabase and no React, like the rest of the derive
 * layer. The `.ts` on the import above is deliberate: see the note in CLAUDE.md.
 */

/** Score margins the table is built over, from the home team's side. A seven-inning league
 *  that scores fifteen a game does produce double-digit margins; past this the answer is 0 or
 *  1 to more decimal places than anyone needs. */
const MAX_MARGIN = 15
const MARGINS = MAX_MARGIN * 2 + 1

/** The state an extra inning starts from: this league places a runner on second. Both halves
 *  of every extra inning begin there, which is why extras need no distribution of their own. */
const EXTRA_START: BaseCode = 2

export interface WinProbModel {
  /** P(home team wins) before a play, by [inning-1][half][outs][bases][margin + MAX_MARGIN].
   *  Regulation innings only; extras are the fixed point below. */
  readonly reg: Float64Array
  /** The same for a generic extra inning, which is the same every time: [half][outs][bases][margin]. */
  readonly extra: Float64Array
  /** The table it was built from, so a surface can say how thin the sample is. */
  readonly table: ReTable
}

const HALVES = 2, OUTS = 3, BASES = 8
const regIndex = (inning: number, half: number, outs: number, bases: number, m: number) =>
  ((((inning - 1) * HALVES + half) * OUTS + outs) * BASES + bases) * MARGINS + m + MAX_MARGIN
const extraIndex = (half: number, outs: number, bases: number, m: number) =>
  (((half * OUTS) + outs) * BASES + bases) * MARGINS + m + MAX_MARGIN

const clampMargin = (m: number) => (m > MAX_MARGIN ? MAX_MARGIN : m < -MAX_MARGIN ? -MAX_MARGIN : m)

/** A cell's run distribution, or the whole-inning shape for a state never seen. The table already
 *  steadies a rare state's distribution with the rest of the innings (src/league/reModel.ts), so
 *  a state seen twice no longer needs replacing: until Dec 2026 anything under five was swapped for
 *  the leadoff shape, which priced "bases loaded, nobody out" like "nobody on". */
function probsOf(table: ReTable, outs: number, bases: number, fallback: number[]): number[] {
  return table.cells[outs][bases].probs ?? fallback
}

/**
 * Build the model.
 *
 * THE WALK-OFF NEEDS NO SPECIAL CASE, which is the one thing about this that looks wrong and
 * is not. A home team batting last stops the moment it goes ahead, so its inning is cut short
 * and the runs it "would have" scored never happen. That truncation cannot change WHO won:
 * runs only accumulate, so the home team ends an uninterrupted inning ahead exactly when it
 * would have gone ahead at some point during it. Since this model is only ever asked for the
 * probability of winning, the uninterrupted distribution is the right one to convolve, and
 * the score it implies is simply never rendered.
 */
export function buildWinProbModel(plays: WpblRunValuePlay[], games: RunValueGame[]): WinProbModel {
  const table = buildRunExpectancy(plays, games)
  const leadoff = table.cells[0][0]
  const wholeInning: number[] = leadoff.probs?.slice()
    ?? [1, ...new Array<number>(DIST_MAX).fill(0)]

  // Every state's run distribution, resolved once.
  const dist: number[][][] = Array.from({ length: OUTS }, (_, o) =>
    Array.from({ length: BASES }, (_, b) => probsOf(table, o, b, wholeInning)))

  const reg = new Float64Array(REGULATION_INNINGS * HALVES * OUTS * BASES * MARGINS)
  const extra = new Float64Array(HALVES * OUTS * BASES * MARGINS)

  // ── Extras first, because regulation ends by handing a tie to them ──────────────
  //
  // An extra inning looks exactly like the one before it, so its value is a fixed point:
  // the chance the home team wins from a tie at the top of one depends on the chance it wins
  // from a tie at the top of the NEXT one. Iterating converges geometrically, at the rate
  // both halves score the same number of runs, which is well under a half here. Fifty passes
  // is far past the point where it stops moving in double precision.
  let tieValue = 0.5
  for (let pass = 0; pass < 50; pass++) {
    // Bottom of an extra inning: the home team is done the moment it leads.
    for (let o = 0; o < OUTS; o++) {
      for (let b = 0; b < BASES; b++) {
        const d = dist[o][b]
        for (let m = -MAX_MARGIN; m <= MAX_MARGIN; m++) {
          let p = 0
          for (let r = 0; r <= DIST_MAX; r++) {
            if (!d[r]) continue
            const y = m + r
            p += d[r] * (y > 0 ? 1 : y < 0 ? 0 : tieValue)
          }
          extra[extraIndex(1, o, b, m)] = p
        }
      }
    }
    // Top of an extra inning: the away team bats, then the home team gets its half.
    for (let o = 0; o < OUTS; o++) {
      for (let b = 0; b < BASES; b++) {
        const d = dist[o][b]
        for (let m = -MAX_MARGIN; m <= MAX_MARGIN; m++) {
          let p = 0
          for (let r = 0; r <= DIST_MAX; r++) {
            if (!d[r]) continue
            p += d[r] * extra[extraIndex(1, 0, EXTRA_START, clampMargin(m - r))]
          }
          extra[extraIndex(0, o, b, m)] = p
        }
      }
    }
    const next = extra[extraIndex(0, 0, EXTRA_START, 0)]
    if (Math.abs(next - tieValue) < 1e-12) { tieValue = next; break }
    tieValue = next
  }

  // ── Regulation, backwards from the seventh ─────────────────────────────────────
  for (let inning = REGULATION_INNINGS; inning >= 1; inning--) {
    const last = inning === REGULATION_INNINGS
    // Bottom half.
    for (let o = 0; o < OUTS; o++) {
      for (let b = 0; b < BASES; b++) {
        const d = dist[o][b]
        for (let m = -MAX_MARGIN; m <= MAX_MARGIN; m++) {
          let p = 0
          for (let r = 0; r <= DIST_MAX; r++) {
            if (!d[r]) continue
            const y = clampMargin(m + r)
            p += d[r] * (last
              ? (y > 0 ? 1 : y < 0 ? 0 : tieValue)
              : reg[regIndex(inning + 1, 0, 0, 0, y)])
          }
          reg[regIndex(inning, 1, o, b, m)] = p
        }
      }
    }
    // Top half. A home team already ahead after it does not bat, which is the only place the
    // format shows up in the arithmetic.
    for (let o = 0; o < OUTS; o++) {
      for (let b = 0; b < BASES; b++) {
        const d = dist[o][b]
        for (let m = -MAX_MARGIN; m <= MAX_MARGIN; m++) {
          let p = 0
          for (let r = 0; r <= DIST_MAX; r++) {
            if (!d[r]) continue
            const y = clampMargin(m - r)
            p += d[r] * (last && y > 0 ? 1 : reg[regIndex(inning, 1, 0, 0, y)])
          }
          reg[regIndex(inning, 0, o, b, m)] = p
        }
      }
    }
  }

  return { reg, extra, table }
}

/** P(home wins) from a state, before the play. `margin` is home runs less away runs so far. */
export function winProbability(
  model: WinProbModel,
  inning: number,
  half: 'top' | 'bottom',
  outs: number,
  bases: BaseCode,
  margin: number,
): number {
  const h = half === 'bottom' ? 1 : 0
  const o = Math.min(Math.max(outs, 0), 2)
  const m = clampMargin(margin)
  return inning > REGULATION_INNINGS
    ? model.extra[extraIndex(h, o, bases, m)]
    : model.reg[regIndex(Math.max(inning, 1), h, o, bases, m)]
}

// ── One game, play by play ───────────────────────────────────────────────────────

export interface WinProbPoint {
  play: WpblRunValuePlay
  /** P(home wins) before the play, and after it. */
  before: number
  after: number
  /** after - before, from the HOME team's side. A play good for the away team is negative. */
  swing: number
  /** Runs the play put on the board, from `runsOnPlay`, never the feed's column. */
  runs: number
  /** Home runs less away runs, before the play. */
  margin: number
  /** The scoreboard AFTER the play, summed from `runsOnPlay` the same way the margin is.
   *  A play row does not carry the score, and a surface that shows one moment of a game
   *  wants it: 60% means something different at 1-0 than at 8-7. */
  homeScore: number
  awayScore: number
}

export interface GameWinProb {
  points: WinProbPoint[]
  /**
   * The play that did most to win it: the largest swing TOWARD the team that actually won.
   *
   * Not the largest swing full stop, which is `biggest` below and is a different question
   * with a worse answer. A game can be turned by a three-run homer and then lost anyway, and
   * "swing of the game" over a sentence about the losing team going from 70% to 30% reads as
   * a mistake. This is the play a broadcast would call the play of the game.
   *
   * Null until the game is final, because until then there is no winner to swing towards.
   */
  decisive: WinProbPoint | null
  /** The play that moved it furthest in either direction. The most VOLATILE moment, which in
   *  a one-run game is usually the last out. Kept for a live game, which has no winner yet. */
  biggest: WinProbPoint | null
  /** Every step added up, ignoring direction: how much this game moved in total. The
   *  season's tightest game and its 12-run walkover differ by a factor of five on this. */
  excitement: number
  /** Where it finished, or where it stands. */
  final: number
}

/** What the walk needs to know about the game itself, as opposed to its plays. */
export type GameForWinProb =
  Pick<WpblGame, 'home_team_id' | 'status' | 'home_score' | 'away_score'>

/**
 * Walk one game and price every play.
 *
 * THE SCORE IS RECONSTRUCTED, not read. A play row carries the state it began with but not the
 * scoreboard, so the margin comes from summing `runsOnPlay()` forward. That is the same
 * function the run-value board uses and the same reason: the feed's `runs_scored` does not
 * count the batter, so a solo home run reads as zero (see CLAUDE.md).
 *
 * A play's "after" is the next play's "before", exactly as in `playRunValues`, except at the
 * end of the game, where the result is known and the probability is 1 or 0 rather than a
 * model output. Anything else would leave a chart whose last point disagreed with the score.
 */
export function gameWinProb(
  model: WinProbModel,
  plays: WpblRunValuePlay[],
  game: GameForWinProb,
): GameWinProb {
  return gameWinProbFrom((p, outs, margin) =>
    winProbability(model, p.inning, p.half === 'bottom' ? 'bottom' : 'top', outs, baseCode(p), margin), plays, game)
}

/** The same walk with each play's chance given, so a stored game (`storedReplay.ts`) needs no model. */
export function gameWinProbFrom(
  chanceBefore: (play: WpblRunValuePlay, outs: number, margin: number) => number,
  plays: WpblRunValuePlay[],
  game: GameForWinProb,
): GameWinProb {
  const homeTeamId = game.home_team_id
  const isFinal = game.status === 'final'
  const ordered = [...plays].sort((a, b) => a.sequence - b.sequence)
  const points: WinProbPoint[] = []
  let home = 0, away = 0

  for (let i = 0; i < ordered.length; i++) {
    const p = ordered[i]
    const outs = p.outs
    if (outs == null || outs < 0 || outs > 2) continue
    const runs = runsOnPlay(p)
    const margin = home - away
    const before = chanceBefore(p, outs, margin)

    if (p.team_id === homeTeamId) home += runs
    else away += runs

    points.push({ play: p, before, after: before, swing: 0, runs, margin, homeScore: home, awayScore: away })
  }

  // Is the log the whole game? A final game whose last recorded play is in the seventh or
  // later is; one that stops earlier is a log the feed never finished. Both exist: on Aug 19
  // the 11-8 at San Francisco has 83 plays and ends in the bottom of the sixth.
  //
  // THAT DISTINCTION HAS TO BE MADE HERE, because the line is snapped to the result at the
  // end, and snapping a game that is missing its last inning does not tidy the chart, it
  // invents a play. San Francisco's last recorded out was a routine fly ball, and pinning the
  // result to it credits that fly ball with a 28-point swing and makes it, by a distance, the
  // biggest play of the game. A chart that stops where the evidence stops is the honest
  // ending; a fabricated cliff is not.
  const lastPlay = points[points.length - 1]
  const complete = isFinal && (lastPlay?.play.inning ?? 0) >= REGULATION_INNINGS
  const homeWon = (game.home_score ?? home) > (game.away_score ?? away)
  const tied = (game.home_score ?? home) === (game.away_score ?? away)

  // Second pass for `after`, so each play is valued by the state its successor actually
  // reached rather than by a guess at where the runners ended up.
  for (let i = 0; i < points.length; i++) {
    const next = points[i + 1]
    if (next) points[i].after = next.before
    else points[i].after = complete ? (tied ? 0.5 : homeWon ? 1 : 0) : points[i].before
    points[i].swing = points[i].after - points[i].before
  }

  let biggest: WinProbPoint | null = null
  let decisive: WinProbPoint | null = null
  let excitement = 0
  // Toward the winner: the home team's swing as it stands, or its negation when the visitors
  // won, so "best" is one comparison either way.
  const towardWinner = (pt: WinProbPoint) => (homeWon ? pt.swing : -pt.swing)
  for (const pt of points) {
    excitement += Math.abs(pt.swing)
    if (!biggest || Math.abs(pt.swing) > Math.abs(biggest.swing)) biggest = pt
    if (isFinal && !tied && towardWinner(pt) > 0
      && (!decisive || towardWinner(pt) > towardWinner(decisive))) decisive = pt
  }

  return {
    points,
    decisive,
    biggest,
    excitement,
    final: points.length > 0 ? points[points.length - 1].after : 0.5,
  }
}

// ─── The season's wildest games ───────────────────────────────────────────────

/** How often the lead changed hands. A tie in between does not end a lead change: 2-1, 2-2, 2-3
 *  is one change, not two, which is how a broadcast counts it. */
export function leadChanges(points: WinProbPoint[]): number {
  let leader = 0, changes = 0
  for (const pt of points) {
    const now = Math.sign(pt.homeScore - pt.awayScore)
    if (now === 0) continue
    if (leader !== 0 && now !== leader) changes++
    leader = now
  }
  return changes
}

/** How often a side drew level after trailing. The other half of "back and forth": the season's
 *  wildest game by this ranking (Aug 9, New York at Boston) never changed leader at all, it was
 *  caught at 5-5 and won in the eighth, and "no lead changes" alone says it was dull. */
export function tiesFromBehind(points: WinProbPoint[]): number {
  let ties = 0, prev = 0
  for (const pt of points) {
    const now = Math.sign(pt.homeScore - pt.awayScore)
    if (now === 0 && prev !== 0) ties++
    prev = now
  }
  return ties
}

export interface WildGame<G> {
  game: G
  wp: GameWinProb
  homeWon: boolean
  leadChanges: number
  ties: number
  /** The last inning played: past regulation means extra innings. */
  innings: number
}

/**
 * Finished games ranked by `excitement`, every swing in win probability added up. The season's
 * tightest game and its walkover differ by a factor of five on it, which is the whole case for it
 * as the ranking: a one-run final can still have been decided in the second inning, and this tells
 * the two apart where the score cannot.
 *
 * A GAME WHOSE PLAY LOG STOPS SHORT IS LEFT OUT, not ranked low. Its excitement is the sum over the
 * plays the feed recorded, so a game missing its last inning reads as quieter than it was, by
 * exactly the inning most likely to have been the loud one (the Aug 19 game at San Francisco ends
 * in the bottom of the sixth). So is a tie, which this league does not play to and the feed has
 * only ever produced as a game abandoned.
 */
export function wildestGames<G extends GameForWinProb & { id: string }>(
  model: WinProbModel,
  plays: WpblRunValuePlay[],
  games: G[],
): WildGame<G>[] {
  const byGame = new Map<string, WpblRunValuePlay[]>()
  for (const p of plays) {
    const arr = byGame.get(p.game_id)
    if (arr) arr.push(p); else byGame.set(p.game_id, [p])
  }
  const out: WildGame<G>[] = []
  for (const g of games) {
    if (g.status !== 'final' || g.home_score == null || g.away_score == null || g.home_score === g.away_score) continue
    const gp = byGame.get(g.id)
    if (!gp || gp.length === 0) continue
    const wp = gameWinProb(model, gp, g)
    const last = wp.points[wp.points.length - 1]
    if (!last || last.play.inning < REGULATION_INNINGS) continue
    out.push({
      game: g, wp, homeWon: g.home_score > g.away_score,
      leadChanges: leadChanges(wp.points), ties: tiesFromBehind(wp.points), innings: last.play.inning,
    })
  }
  return out.sort((a, b) => b.wp.excitement - a.wp.excitement)
}

// ─── Wins added, by player ────────────────────────────────────────────────────

export interface WpaLine<P> {
  player: P | null
  name: string
  /** The team they batted or pitched for in these games, off the play, never the roster row,
   *  which describes today and would put a traded player's July with the team they joined. */
  teamId: string | null
  pa: number
  /** Win probability added, summed: +1 is one win's worth of moving the game. */
  wpa: number
  /** The plays that moved the game their way, summed, and the ones that moved it against them
   *  (negative): FanGraphs' +WPA and -WPA, which add back to `wpa`. */
  plus: number
  minus: number
  /** Each play's wins divided by the leverage of the moment it came in: WPA/LI, the wins a player
   *  would have added had every moment been an average one. Zero unless the caller passes `liOf`. */
  wpaLi: number
}

/** The leverage of the moment a play came in, for WPA/LI (`leverageOfPoint` in leverage.ts, which
 *  imports this file and so is handed in rather than imported). */
export type LeverageOf = (pt: WinProbPoint) => number

/**
 * Win probability added over the season, the run-value board's question asked in wins.
 *
 * WHY THIS IS NOT THE RUN-VALUE BOARD AGAIN. Run value prices a play by the situation; this
 * prices it by the SCOREBOARD as well, so a two-run double in a 2-2 sixth counts for several
 * times a two-run double at 12-1. Over a season the two orders mostly agree, and where they part
 * is the player who did it when it mattered, which is the thing people argue about.
 *
 * THE SAME ACTORS AS `runValueLeaders` at the plate: a plate appearance belongs to its batter and
 * its pitcher. A steal row carries the batter standing at the plate, so it goes to the runner
 * its narrative names when the caller can resolve one (`runnerId`), and to nobody otherwise.
 * A wild pitch or a passed ball is nobody's.
 *
 * FINALS ONLY, AND REGULAR SEASON ONLY. A live game's last play has no "after" yet, and the
 * postseason is out of every season total on the section (CLAUDE.md). A final whose log stops
 * short still counts: `gameWinProb` leaves its last play unpriced rather than snapping it to the
 * result, so a missing inning loses its plays and invents none.
 */
export function wpaLeaders<P extends { id: string }>(
  model: WinProbModel,
  plays: WpblRunValuePlay[],
  games: RunValueGame[],
  players: P[],
  side: 'hitting' | 'pitching',
  /** Resolves a runner's name to an id (`runnerIds` in baserunning.ts). Pass it and a steal,
   *  a caught stealing or a pickoff is credited to the runner it names, split on a double
   *  steal; leave it out and those rows count for nobody, as they did before the runner could
   *  be read. Hitting only: a pitcher's total stays plate appearances, since the catcher's arm
   *  is half of every steal and this cannot tell the halves apart. */
  runnerId?: (gameId: string, teamId: string, name: string) => string | null,
  liOf?: LeverageOf,
): WpaLine<P>[] {
  return wpaRows(model, plays, games, players, side, runnerId, false, liOf)
}

export interface WpaGameLine<P> extends WpaLine<P> {
  gameId: string
  /** The other team in that game, off the schedule. */
  opponentId: string | null
}

/**
 * Wins added in ONE game: the same plays and the same credit as `wpaLeaders`, kept apart by game,
 * best first. A pitcher's best outing and a hitter's best day, priced by the scoreboard, which is
 * why it sits on the Run value board and not on Bests: Bests reads the box scores alone, and no
 * line in a box score can tell a three-run homer in a tie game from one in a rout.
 */
export function wpaGames<P extends { id: string }>(
  model: WinProbModel,
  plays: WpblRunValuePlay[],
  games: RunValueGame[],
  players: P[],
  side: 'hitting' | 'pitching',
  runnerId?: (gameId: string, teamId: string, name: string) => string | null,
): WpaGameLine<P>[] {
  return wpaRows(model, plays, games, players, side, runnerId, true) as WpaGameLine<P>[]
}

function wpaRows<P extends { id: string }>(
  model: WinProbModel,
  plays: WpblRunValuePlay[],
  games: RunValueGame[],
  players: P[],
  side: 'hitting' | 'pitching',
  runnerId: ((gameId: string, teamId: string, name: string) => string | null) | undefined,
  perGame: boolean,
  liOf?: LeverageOf,
): WpaLine<P>[] {
  let game: RunValueGame | null = null
  const byGame = new Map<string, WpblRunValuePlay[]>()
  for (const p of plays) {
    const arr = byGame.get(p.game_id)
    if (arr) arr.push(p); else byGame.set(p.game_id, [p])
  }
  const byId = new Map(players.map(p => [p.id, p]))
  const rows = new Map<string, WpaLine<P>>()
  const credit = (id: string | null, name: string, teamId: string | null, wpa: number, pa: boolean, li: number) => {
    const who = id ?? `name:${name.toLowerCase()}`
    const key = perGame && game ? `${game.id}|${who}` : who
    let row = rows.get(key)
    if (!row) {
      row = { player: id ? byId.get(id) ?? null : null, name, teamId, pa: 0, wpa: 0, plus: 0, minus: 0, wpaLi: 0 }
      if (perGame && game) {
        Object.assign(row, {
          gameId: game.id,
          opponentId: teamId === game.home_team_id ? game.away_team_id : game.home_team_id,
        })
      }
      rows.set(key, row)
    }
    if (pa) row.pa++
    row.wpa += wpa
    if (wpa > 0) row.plus += wpa; else row.minus += wpa
    // A leverage of zero is a moment nothing could move, and so a play that moved nothing.
    if (li > 0) row.wpaLi += wpa / li
  }

  for (const g of games) {
    if (g.status !== 'final' || !countsInStandings(g)) continue
    const gp = byGame.get(g.id)
    if (!gp || gp.length === 0) continue
    game = g
    for (const pt of gameWinProb(model, gp, g).points) {
      const p = pt.play
      // `swing` is from the home side; turn it to the batting side's, then to the pitcher's.
      const homeBatting = p.team_id === g.home_team_id
      const forBatter = homeBatting ? pt.swing : -pt.swing
      const li = liOf ? liOf(pt) : 0
      if (!p.pitch_sequence) {
        // The whole swing, error and all, unlike the run value the bases board prices: wins
        // added is what happened, and the throw that got away is part of what the steal did.
        if (side === 'hitting' && runnerId && p.team_id) {
          const names = stealRunners(p)
          for (const name of names) credit(runnerId(g.id, p.team_id, name), name, p.team_id, forBatter / names.length, false, li)
        }
        continue
      }
      const id = side === 'hitting' ? p.batter_id : p.pitcher_id
      const name = (side === 'hitting' ? p.batter_name : p.pitcher_name) ?? ''
      if (!name) continue
      const teamId = side === 'hitting' ? p.team_id : (homeBatting ? g.away_team_id : g.home_team_id)
      credit(id, name, teamId, side === 'hitting' ? forBatter : -forBatter, true, li)
    }
  }
  return [...rows.values()].sort((a, b) => b.wpa - a.wpa)
}

/** "34%": the only rounding anyone should see. A win model that prints a decimal place is
 *  claiming a precision 263 half-innings cannot support. */
export function fmtWinPct(p: number): string {
  return `${Math.round(p * 100)}%`
}

// ─── The one play, and who is allowed to call it that ────────────────────────

/** How far a play has to move the game before it counts as the swing of it. */
export const SWING_FLOOR = 0.12

/**
 * The model, built once per league play log for the whole session.
 *
 * Building it is a few hundred thousand multiply-adds, which is milliseconds and would be fine
 * to redo. What would not be fine is doing it inside a modal that opens and closes all evening
 * while the input never changes: the league's play log is one cached array for the session, so
 * its identity is the only cache key needed.
 *
 * IT LIVES HERE RATHER THAN IN THE CHART because it has two callers: the chart, and the
 * play-by-play's badge for the play the game turned on. Two caches would build the same model
 * twice on every game anybody opens.
 */
let cached: { plays: unknown; games: unknown; model: WinProbModel } | null = null
export function winProbModel(plays: WpblRunValuePlay[], games: WpblGame[]): WinProbModel {
  if (cached && cached.plays === plays && cached.games === games) return cached.model
  const model = buildWinProbModel(plays, games)
  cached = { plays, games, model }
  return model
}

/**
 * What a surface is allowed to CALL the play it is resting on.
 *
 * THE LABEL CARRIES THE HONESTY. "Swing of the game" is a claim, and in a rout it is a false
 * one: nothing decided the 17-3 on Aug 14, where the biggest play moved the game eight points
 * and was merely the largest of a hundred small ones. So the play always shows and the wording
 * tells the truth about it: the swing of the game where there was one, the biggest moment where
 * there was not, and "so far" while the game is still being played and nothing is decided.
 *
 * ONE FUNCTION BECAUSE TWO SURFACES SAY IT. The chart rests on this play and the play-by-play
 * badges the same row, and a list calling it the swing of the game beside a chart calling it the
 * biggest moment is the shape CLAUDE.md warns about: two definitions, neither of them wrong.
 */
export function swingLabel(swing: number, decided: boolean, status: string): string {
  return decided && Math.abs(swing) >= SWING_FLOOR ? 'Swing of the game'
    : status === 'final' ? 'Biggest moment'
    : 'Biggest moment so far'
}

/** The play a surface rests on, and whether it is the one that WON it. */
export interface SwingOfGame {
  point: WinProbPoint
  /** True when this is the play that won it, as opposed to merely the largest swing in it.
   *  False for a game still being played and for a tie, neither of which has a winner to have
   *  swung towards. */
  decided: boolean
  /** From `swingLabel`. */
  label: string
}

/**
 * The play of the game, picked the one way.
 *
 * `decisive` before `biggest` for the reason `gameWinProb` sets out: a game can be turned by a
 * three-run homer and lost anyway, and the largest swing full stop is then a sentence about the
 * losing team going from 70% to 30%, which reads as a mistake.
 */
export function swingOfGame(wp: GameWinProb, status: string): SwingOfGame | null {
  const point = wp.decisive ?? wp.biggest
  if (!point) return null
  const decided = point === wp.decisive
  return { point, decided, label: swingLabel(point.swing, decided, status) }
}
