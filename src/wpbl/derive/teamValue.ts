// A team's season as one line of value: its record against its runs (Pythagenpat), how often its
// defense turned a ball in play into an out (DER), and its players' WAR added up.
//
// ONE DEFINITION FOR THE TEAMS BOARD AND THE TEAM PAGE. The board (stats/rows.ts) and the page's
// Team stats card read the same functions, so a team's DER or expected record cannot disagree
// between the two places a reader checks it.
//
// No runtime imports beyond pure modules: the stored-seasons job bundles this.
import { scopedLines, type SeasonScope } from '../../league/season'
import { decidedFinals, scopedGames } from '../season'
import { plateAppearances, type WpblPitchingTotals } from '../stats'
import type { WpblBattingLine, WpblGame, WpblPitchingLine } from '../types'
import type { WpblValueTotals } from './playerValue'

/** A team's decided games in a slice: wins, losses, runs scored and allowed. */
export interface TeamRecord { w: number; l: number; rs: number; ra: number }

/** Every team's record over `scope`, by the standings' rule for what a result is (`decidedFinals`). */
export function teamRecords(games: WpblGame[], scope: SeasonScope = 'regular'): Map<string, TeamRecord> {
  const out = new Map<string, TeamRecord>()
  for (const g of decidedFinals(scopedGames(games, scope))) {
    for (const [id, us, them] of [[g.home_team_id, g.home_score!, g.away_score!], [g.away_team_id, g.away_score!, g.home_score!]] as const) {
      const r = out.get(id) ?? { w: 0, l: 0, rs: 0, ra: 0 }
      if (us > them) r.w++
      else r.l++
      r.rs += us; r.ra += them
      out.set(id, r)
    }
  }
  return out
}

/** Defensive efficiency: the share of balls in play the defense turned into outs. Balls in play come
 *  from the team's pitching lines; the errors from its fielding lines, since a pitching line does not
 *  say who misplayed the ball. Null before a ball in play. */
export function teamDer(pit: Pick<WpblPitchingTotals, 'bf' | 'bb' | 'so' | 'hbp' | 'hr' | 'h'>, errors: number): number | null {
  const bip = pit.bf - pit.bb - pit.so - pit.hbp - pit.hr
  return bip > 0 ? 1 - (pit.h - pit.hr + errors) / bip : null
}

/** A team's WAR, as a hitting half and a pitching half. */
export interface TeamWar { bat: number; pit: number }

/**
 * Every team's WAR over `scope`: each player's WAR filed under the teams they played for.
 *
 * A TRADED PLAYER'S SEASON IS SPLIT BY PLAYING TIME. The WAR engine credits a player, not a
 * player's stint, so a player who changed teams mid-season (2026 had two, New York and Los Angeles
 * on Aug 20) has one season's WAR. Their batting WAR goes to each team by its share of their plate
 * appearances, and their pitching WAR by its share of their outs. Filing the whole season under
 * one team instead moved about a month of a regular's value onto the wrong side. Exact stints
 * would need the engine to credit (player, team) pairs through every part of WAR; for everyone
 * who stayed put, which is all but two players, this is exact already.
 *
 * `seasons` is the stored or computed value over the same scope; `batting` and `pitching` may be
 * every line, cut here by `scope`.
 */
export function teamWar(
  seasons: readonly { player: { id: string }; totals: Pick<WpblValueTotals, 'batWar' | 'pitWar'> }[],
  lines: { batting: WpblBattingLine[]; pitching: WpblPitchingLine[] },
  games: WpblGame[],
  scope: SeasonScope = 'regular',
): Map<string, TeamWar> {
  // Each player's playing time per team. A defensive sub with no plate appearance still played,
  // so a line counts for something when a whole stint has none.
  const shares = <L extends { player_id: string; team_id: string | null }>(ls: L[], weight: (l: L) => number) => {
    const by = new Map<string, Map<string, { w: number; n: number }>>()
    for (const l of ls) {
      if (!l.team_id) continue
      const teams = by.get(l.player_id) ?? new Map<string, { w: number; n: number }>()
      const t = teams.get(l.team_id) ?? { w: 0, n: 0 }
      t.w += weight(l); t.n++
      teams.set(l.team_id, t)
      by.set(l.player_id, teams)
    }
    return (id: string): [string, number][] => {
      const teams = [...(by.get(id) ?? [])]
      const total = teams.reduce((s, [, t]) => s + t.w, 0)
      const lines = teams.reduce((s, [, t]) => s + t.n, 0)
      return teams.map(([team, t]) => [team, total > 0 ? t.w / total : t.n / lines])
    }
  }
  const batShare = shares<WpblBattingLine>(scopedLines(lines.batting, games, scope), plateAppearances)
  const pitShare = shares<WpblPitchingLine>(scopedLines(lines.pitching, games, scope), l => l.outs ?? 0)

  const out = new Map<string, TeamWar>()
  const add = (team: string, key: keyof TeamWar, v: number) => {
    const t = out.get(team) ?? { bat: 0, pit: 0 }
    t[key] += v
    out.set(team, t)
  }
  for (const s of seasons) {
    const { batWar, pitWar } = s.totals
    if (batWar) for (const [team, f] of batShare(s.player.id)) add(team, 'bat', batWar * f)
    // A pitcher's WAR with no pitching line in the slice has nowhere to go but the batting side's
    // team, which never happens for a real pitcher; it would mean the lines and the value disagree.
    if (pitWar) {
      const teams = pitShare(s.player.id)
      for (const [team, f] of teams.length ? teams : batShare(s.player.id)) add(team, 'pit', pitWar * f)
    }
  }
  return out
}
