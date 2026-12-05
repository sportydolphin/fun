// A pitcher's counts that only the play log can give, by inning and by appearance (`Mound` in
// stats.ts): how the innings they began went, the running game while they were on the mound, and
// the relief roles. One pass per game, laid on with the other play-log counts in playCounts.ts so
// the season job, the boards and search read the same integers.
//
// INNINGS. A pitcher "began" an inning when they faced its first batter. A 1-2-3 inning is one they
// began in which three batters came up, none reached, nobody was ever on base and no run scored.
// Leadoff reached is the first batter of an inning the pitcher faced reaching by a hit, a walk or a
// hit batter: OBP's reasons, so an error or a fielder's choice is not the pitcher's leadoff "on".
//
// THE RUNNING GAME. Steals, caught stealings and pickoffs are credited to the pitcher on the play,
// read clause by clause off the narrative the way the box score counts them: "picked off, caught
// stealing" is a CS and a pickoff both, as the feed scores it. Pickoff throws are RetroWPBL's
// (`details.pickoffThrows`) and exist only on the rows that end a plate appearance.
//
// RELIEF ROLES, by MLB's rules where a 7-inning league changes nothing:
// - A save situation is a lead of three or fewer, or the tying run on base, at bat or on deck,
//   when the reliever comes in. (The three-innings clause needs no case: no reliever here entered
//   ahead by more than three and finished three innings in 2026.)
// - A blown save: entered in one and the lead was gone (tied or behind) at any point while they
//   pitched, whoever's runners scored, as MLB charges it.
// - A hold: entered in one, got an out, left with the lead intact, and did not finish the game.
// - A shutdown and a meltdown are FanGraphs': a relief appearance worth +0.06 wins or more, or
//   -0.06 or less, on the same per-play win probability `wpaLeaders` prices.
// The starter is each team's first pitcher of the game; everyone after is in relief.
//
// No runtime imports beyond pure modules, for the job's bundle.
import { NO_MOUND, type Mound } from '../stats'
import { scopedGames, type SeasonScope } from '../../league/season'
import { gameWinProb, winProbModel } from './winProbability'
import { runsOnPlay } from './playByPlay'
import { classifyPa } from './matchups'
import type { WpblGame, WpblRunValuePlay } from '../types'

/** FanGraphs' line for a shutdown or a meltdown, in wins. */
export const SHUTDOWN_WPA = 0.06

const STOLE = /\bstole (second|third|home)\b/g
const CAUGHT = /\bcaught stealing\b/g
const PICKED = /\bpicked off\b/g
const REACHED_ON_ERROR = /reached\b.*\b(error|fielder'?s choice)\b/i

const count = (re: RegExp, s: string) => (s.match(re) ?? []).length

/** On by a hit, a walk or a hit batter: the leadoff "on" a pitcher answers for. */
function onBase(p: WpblRunValuePlay): boolean {
  const e = p.event_type ?? ''
  return e === 'single' || e === 'double' || e === 'triple' || e === 'home_run' || e === 'walk' || e === 'hit_by_pitch'
}

/** Reached at all, an error or a fielder's choice included: what spoils a 1-2-3 inning. */
function reached(p: WpblRunValuePlay): boolean {
  const e = p.event_type ?? ''
  return onBase(p) || e === 'fielders_choice' || (e === 'unknown' && REACHED_ON_ERROR.test(p.narrative ?? ''))
}

const anyoneOn = (p: WpblRunValuePlay) => !!(p.first_base?.trim() || p.second_base?.trim() || p.third_base?.trim())
const runnersOn = (p: WpblRunValuePlay) => [p.first_base, p.second_base, p.third_base].filter(n => n?.trim()).length

export function moundCounts(
  plays: readonly WpblRunValuePlay[],
  games: WpblGame[],
  scope: SeasonScope = 'regular',
  /** Count a pitcher only in the games this keeps (the boards' last N). Every game is still walked,
   *  since an appearance is read against the rest of its game. */
  keep?: (pitcherId: string, gameId: string) => boolean,
): { pitching: Map<string, Mound>; league: Mound } {
  const scoped = scopedGames([...games], scope).filter(g => g.status === 'final')
  const byGame = new Map<string, WpblRunValuePlay[]>()
  const inScope = new Set(scoped.map(g => g.id))
  for (const p of plays) {
    if (!inScope.has(p.game_id)) continue
    let a = byGame.get(p.game_id)
    if (!a) byGame.set(p.game_id, a = [])
    a.push(p)
  }
  const out = new Map<string, Mound>()
  const league = { ...NO_MOUND }
  const of = (id: string, gameId: string): Mound | null => {
    if (keep && !keep(id, gameId)) return null
    let m = out.get(id)
    if (!m) out.set(id, m = { ...NO_MOUND })
    return m
  }
  const bump = (id: string | null, gameId: string, k: keyof Mound, n = 1) => {
    if (!id || n === 0) return
    const m = of(id, gameId)
    if (!m) return
    m[k] += n
    league[k] += n
  }
  // The model is built from every play handed in, as everywhere else on the site; it is cached on
  // the array's identity, so the boards and this share one build.
  const model = winProbModel(plays as WpblRunValuePlay[], games)

  for (const g of scoped) {
    const gp = byGame.get(g.id)
    if (!gp?.length) continue
    gp.sort((a, b) => a.sequence - b.sequence)

    // ── Innings and the running game ──────────────────────────────────────────
    const halves = new Map<string, WpblRunValuePlay[]>()
    for (const p of gp) {
      const text = p.narrative ?? ''
      bump(p.pitcher_id, g.id, 'sb', count(STOLE, text))
      bump(p.pitcher_id, g.id, 'cs', count(CAUGHT, text))
      bump(p.pitcher_id, g.id, 'po', count(PICKED, text))
      bump(p.pitcher_id, g.id, 'pko', p.details?.pickoffThrows ?? 0)
      const key = `${p.inning}|${p.half}`
      let h = halves.get(key)
      if (!h) halves.set(key, h = [])
      h.push(p)
    }
    for (const h of halves.values()) {
      const pas = h.filter(p => classifyPa(p))
      if (!pas.length) continue
      const lead = pas[0]
      const starter = lead.pitcher_id
      if (!starter) continue
      bump(starter, g.id, 'inn')
      bump(starter, g.id, 'lo')
      if (onBase(lead)) bump(starter, g.id, 'loOn')
      const clean = pas.length === 3
        && pas.every(p => p.pitcher_id === starter && !reached(p))
        && h.every(p => !anyoneOn(p) && runsOnPlay(p) === 0)
      if (clean) bump(starter, g.id, 'clean')
    }

    // ── Relief roles ──────────────────────────────────────────────────────────
    const points = gameWinProb(model, gp, g).points
    if (!points.length) continue
    // Each team's first pitcher is its starter; the batting team is the one NOT pitching.
    const starterOf = new Map<string, string>()
    type App = { id: string; homeSide: boolean; first: number; last: number; wpa: number; outs: boolean; lost: boolean }
    const apps = new Map<string, App>()
    const lastIdxOfSide = { home: -1, away: -1 }
    for (let i = 0; i < points.length; i++) {
      const pt = points[i], p = pt.play
      const id = p.pitcher_id
      if (!id) continue
      const homeSide = p.team_id !== g.home_team_id
      const side = homeSide ? 'home' : 'away'
      if (!starterOf.has(side)) starterOf.set(side, id)
      lastIdxOfSide[side] = i
      let a = apps.get(id)
      if (!a) apps.set(id, a = { id, homeSide, first: i, last: i, wpa: 0, outs: false, lost: false })
      a.last = i
      // The pitcher's share, as `wpaLeaders` prices it: plays with a pitch, the batting side's swing reversed.
      if (p.pitch_sequence) a.wpa += homeSide ? pt.swing : -pt.swing
      const next = points[i + 1]
      const sameHalf = next && next.play.inning === p.inning && next.play.half === p.half
      // An out was made on this play if the next row in the half has more, or the half ended here.
      if ((sameHalf && (next.play.outs ?? 0) > (p.outs ?? 0)) || (!sameHalf && next)) a.outs = true
      const leadAfter = (pt.homeScore - pt.awayScore) * (homeSide ? 1 : -1)
      if (leadAfter <= 0) a.lost = true
    }
    for (const a of apps.values()) {
      const side = a.homeSide ? 'home' : 'away'
      if (starterOf.get(side) === a.id) continue
      if (a.wpa >= SHUTDOWN_WPA) bump(a.id, g.id, 'sd')
      else if (a.wpa <= -SHUTDOWN_WPA) bump(a.id, g.id, 'md')
      const entry = points[a.first]
      const leadIn = entry.margin * (a.homeSide ? 1 : -1)
      const saveSpot = leadIn > 0 && (leadIn <= 3 || leadIn <= runnersOn(entry.play) + 2)
      if (!saveSpot) continue
      if (a.lost) { bump(a.id, g.id, 'bs'); continue }
      const exit = points[a.last]
      const leadOut = (exit.homeScore - exit.awayScore) * (a.homeSide ? 1 : -1)
      const finished = lastIdxOfSide[side] === a.last
      if (a.outs && leadOut > 0 && !finished) bump(a.id, g.id, 'hld')
    }
  }
  return { pitching: out, league }
}
