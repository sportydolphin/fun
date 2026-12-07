import { countKey, ALL_COUNTS, type Count, type CountValue } from './countValue'
import { PITCH_CODES, type PitchKind } from './pitches'
import { fullCountSwing } from './pitchValue'
import type { PlayRunValue } from './runExpectancy'
import type { WpblGamePlay } from '../types'

// ─── Umpire scorecards: how big each plate umpire's zone played ──────────────────
//
// WHAT THIS CAN AND CANNOT SAY. Umpire Scorecards grades MLB umpires against each pitch's tracked
// location. This league has location for two games (TrackMan, closed since Sep 2026), so nothing
// here knows whether a call was RIGHT. What it can measure is how often a plate umpire called a
// taken pitch a strike, against how often the same pitches would have been called strikes by the
// league as a whole. That is the size of the zone as it played, and the board's words say that
// and nothing more: "Strikes above expected", never "missed calls" or "accuracy".
//
// THE COUNT FIRST. A take is called a strike 9% of the time at 0-2 and 56% at 3-0 (2026), so an
// umpire's raw rate is mostly which counts their games reached. Expected is built from the count,
// then nudged by the pitcher's and the batter's own rates, because a staff that lives on the edges
// or a hitter who takes everything close would otherwise be charged to whoever stood behind them.
//
// LEAVE ONE OUT. Every rate an umpire is measured against is computed WITHOUT that umpire's games.
// With nine umpires, one working eight games is a fifth of the league; measured against a baseline
// that includes their own calls, their gap would be pulled a fifth of the way back to zero.
//
// THE CODES ARE THE SCORER'S. `B` and `K` are what the scorer logged (RetroWPBL's video-checked
// letters where it has reviewed the play, the league's elsewhere). A scorer who logged some called
// strikes as swinging would read here as an umpire with a small zone. The board says whose codes
// they are; nothing in this module can tell the two apart.

/** The columns a take is read from. Every play log row carries them. */
export type UmpirePlay = Pick<WpblGamePlay, 'game_id' | 'pitch_sequence' | 'pitcher_id' | 'batter_id' | 'event_type'>

/** One pitch the batter did not offer at and the umpire had to call. */
export interface UmpireTake {
  umpire: string
  gameId: string
  /** The count it was thrown in. */
  count: Count
  called: boolean
  pitcherId: string | null
  batterId: string | null
}

/** A pitch the plate umpire called: a ball or a called strike. A hit batter is a take too, but the
 *  umpire's call there is not ball or strike, so it is not part of the zone. */
const isCall = (kind: PitchKind | undefined): kind is 'ball' | 'called' => kind === 'ball' || kind === 'called'

/**
 * Every called pitch in the log, with the count it came in and the game's plate umpire.
 *
 * A game with no plate umpire on record (RetroWPBL has not written it up yet) contributes nothing:
 * its pitches belong to someone, and charging them to nobody keeps the baseline honest.
 * The count walk is `paDecomposition`'s: a ball or a strike advances it, a foul advances it below
 * two strikes, an unknown letter is skipped rather than guessed at.
 */
export function umpireTakes(plays: readonly UmpirePlay[], plateUmpires: ReadonlyMap<string, string>): UmpireTake[] {
  const out: UmpireTake[] = []
  for (const p of plays) {
    const umpire = plateUmpires.get(p.game_id)
    const seq = p.pitch_sequence
    if (!umpire || !seq) continue
    let balls = 0, strikes = 0
    for (const ch of seq) {
      const kind = PITCH_CODES[ch] as PitchKind | undefined
      if (!kind) continue
      if (isCall(kind)) {
        out.push({
          umpire, gameId: p.game_id, count: { balls, strikes }, called: kind === 'called',
          pitcherId: p.pitcher_id ?? null, batterId: p.batter_id ?? null,
        })
      }
      if (kind === 'ball') { if (balls < 3) balls++ }
      else if (kind === 'called' || kind === 'swinging' || kind === 'foul') { if (strikes < 2) strikes++ }
      else break // in play or hit by pitch: the plate appearance is over
    }
  }
  return out
}

/** What a called strike instead of a ball costs the batting side in each count, in this league's
 *  runs. From the pitches themselves (`fullCountSwing`), so the counts where one side is a walk or
 *  a strikeout are priced at what those outcomes were worth. A count too rare to price is absent. */
export function strikeCosts(values: readonly PlayRunValue[], counts: readonly CountValue[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const c of ALL_COUNTS) {
    const swing = fullCountSwing(values, counts, c)
    if (swing != null) out.set(countKey(c), swing)
  }
  return out
}

export interface UmpireLine {
  umpire: string
  /** Games behind the plate. */
  games: number
  takes: number
  called: number
  /** Called strikes the league would have called on the same pitches. */
  expected: number
  /** `called - expected`. Positive is a bigger zone. */
  aboveExpected: number
  /** One standard error of `aboveExpected` if the umpire called exactly like the league. */
  se: number
  /** Runs the strikes above expected took from the batting side, priced by the count. Null when
   *  no cost table was given. */
  runImpact: number | null
  /** The plate appearances in their games, and how they ended. */
  pa: number
  strikeouts: number
  walks: number
  /** Runs scored in their games, both teams, when the schedule had the score. */
  runs: number
  /** Games whose score was known, the denominator for `runs`. */
  scoredGames: number
}

const logit = (p: number) => Math.log(p / (1 - p))
const expit = (x: number) => 1 / (1 + Math.exp(-x))
const clamp = (p: number) => Math.min(0.999, Math.max(0.001, p))

/** How many league-average takes a count's rate is shrunk toward the league with. A count at the
 *  edges (3-0 and 3-1) is reached a couple of hundred times a season. */
const COUNT_PRIOR = 20
/** The same for a pitcher's or a batter's own rate: about two games of takes. Most players have
 *  fewer than that against any one umpire's peers, and their nudge stays small. */
const PLAYER_PRIOR = 60

interface Rate { n: number; k: number }
interface PlayerRate { n: number; k: number; exp: number }

/** The expected chance of a called strike on each of `mine`, from every take in `rest`. */
function expectations(mine: readonly UmpireTake[], rest: readonly UmpireTake[]): number[] {
  if (!rest.length) return mine.map(() => NaN)
  const base = rest.reduce((a, t) => a + (t.called ? 1 : 0), 0) / rest.length

  const byCount = new Map<string, Rate>()
  for (const t of rest) {
    const k = countKey(t.count)
    const r = byCount.get(k) ?? { n: 0, k: 0 }
    r.n++; if (t.called) r.k++
    byCount.set(k, r)
  }
  const countRate = (c: Count) => {
    const r = byCount.get(countKey(c))
    return clamp(((r?.k ?? 0) + base * COUNT_PRIOR) / ((r?.n ?? 0) + COUNT_PRIOR))
  }

  // A player's nudge is measured against what the COUNT predicted for their own takes, not against
  // the league's flat rate: a pitcher who works from behind takes more 3-0 calls, which are strikes
  // more often, and that is the count's doing rather than theirs.
  const tally = (key: (t: UmpireTake) => string | null) => {
    const m = new Map<string, PlayerRate>()
    for (const t of rest) {
      const id = key(t)
      if (!id) continue
      const r = m.get(id) ?? { n: 0, k: 0, exp: 0 }
      r.n++; if (t.called) r.k++; r.exp += countRate(t.count)
      m.set(id, r)
    }
    return m
  }
  const nudge = (m: Map<string, PlayerRate>, id: string | null) => {
    const r = id ? m.get(id) : undefined
    if (!r) return 0
    const mean = clamp(r.exp / r.n)
    return logit(clamp((r.k + mean * PLAYER_PRIOR) / (r.n + PLAYER_PRIOR))) - logit(mean)
  }
  const pitchers = tally(t => t.pitcherId)
  const batters = tally(t => t.batterId)

  return mine.map(t => expit(logit(countRate(t.count)) + nudge(pitchers, t.pitcherId) + nudge(batters, t.batterId)))
}

/**
 * One line per plate umpire, biggest zone first.
 *
 * `runsByGame` is each game's total runs (both teams), for the runs-per-game column; a game it
 * lacks is left out of that average rather than read as a shutout. Postseason games are in, on
 * purpose: nothing here feeds the standings or a season total, and an umpire's zone in a playoff
 * game is the same zone.
 */
export function umpireLines(
  plays: readonly UmpirePlay[],
  plateUmpires: ReadonlyMap<string, string>,
  opts: { costs?: ReadonlyMap<string, number>; runsByGame?: ReadonlyMap<string, number> } = {},
): UmpireLine[] {
  const takes = umpireTakes(plays, plateUmpires)
  const umpires = [...new Set(plateUmpires.values())]

  const lines = umpires.map((umpire): UmpireLine => {
    const mine = takes.filter(t => t.umpire === umpire)
    const rest = takes.filter(t => t.umpire !== umpire)
    const exp = expectations(mine, rest)
    let called = 0, expected = 0, variance = 0, impact = 0, priced = 0
    mine.forEach((t, i) => {
      const e = exp[i]
      if (t.called) called++
      expected += e
      variance += e * (1 - e)
      const cost = opts.costs?.get(countKey(t.count))
      if (cost != null) { impact += ((t.called ? 1 : 0) - e) * cost; priced++ }
    })

    const gameIds = new Set<string>()
    for (const [g, u] of plateUmpires) if (u === umpire) gameIds.add(g)
    let pa = 0, strikeouts = 0, walks = 0
    for (const p of plays) {
      if (!p.pitch_sequence || !gameIds.has(p.game_id)) continue
      pa++
      if (p.event_type === 'strikeout') strikeouts++
      else if (p.event_type === 'walk' || p.event_type === 'intentional_walk') walks++
    }
    let runs = 0, scoredGames = 0
    for (const g of gameIds) {
      const r = opts.runsByGame?.get(g)
      if (r != null) { runs += r; scoredGames++ }
    }

    return {
      umpire, games: gameIds.size, takes: mine.length, called, expected,
      aboveExpected: called - expected, se: Math.sqrt(variance),
      runImpact: opts.costs && priced ? impact : null,
      pa, strikeouts, walks, runs, scoredGames,
    }
  })

  return lines
    .filter(l => l.takes > 0)
    .sort((a, b) => b.aboveExpected - a.aboveExpected || a.umpire.localeCompare(b.umpire))
}

/** The bar for the ranked list: two games behind the plate. One game is about 170 takes, which
 *  is a standard error of about 6 strikes on its own: one good or bad night, not a zone. */
export const UMPIRE_MIN_GAMES = 2

/** Each game's plate umpire, from the transcribed game details. Blank names are dropped. */
export function plateUmpireMap(details: readonly { game_id: string; ump_home: string | null }[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const d of details) {
    const name = d.ump_home?.trim()
    if (name) out.set(d.game_id, name)
  }
  return out
}
