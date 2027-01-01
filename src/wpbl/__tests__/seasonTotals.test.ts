import { describe, it, expect } from 'vitest'
import { archivedSeasons, archiveTable, leagueTable } from './archive'
import {
  addBattedBalls, addInherited, addMound, addPitchMix, addSitu, aggregateFielding, aggregatePitching, catcherSteals,
  caughtStealingPct, computeWpblTeamStats, fmtPct, fmtSigned, gamesAppeared, isBattingGame, scaleToBasis, sumBatting,
  sumFielding, sumPitching, ERA_BASIS_CANONICAL, NO_MOUND, NO_SITU, type PitchMix,
} from '../stats'
import { countsInStandings, isPostseasonGame } from '../../league/season'
import type { WpblBattingLine, WpblFieldingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblTeam } from '../types'

// The season totals nothing checked (Jan 1, 2027): the fielding board's rows, the matchup preview's
// team numbers, and the small functions under them. On the archived season wherever a second record of
// the same thing exists to check against, and never against a typed-in figure.

const players = leagueTable<WpblPlayer>('wpbl_players')
const teams = leagueTable<WpblTeam>('wpbl_teams')

for (const season of archivedSeasons()) {
  const games = archiveTable<WpblGame>('wpbl_games', [season])
  const batting = archiveTable<WpblBattingLine>('wpbl_batting_lines', [season])
  const pitching = archiveTable<WpblPitchingLine>('wpbl_pitching_lines', [season])
  const fielding = archiveTable<WpblFieldingLine>('wpbl_fielding_lines', [season])

  describe(`fielding totals, ${season}`, () => {
    for (const scope of ['regular', 'postseason', 'all'] as const) {
      const rows = aggregateFielding(players, fielding, batting, pitching, games, scope)
      const inScope = new Set(games.filter(g => scope === 'all' || (scope === 'regular' ? countsInStandings(g) : isPostseasonGame(g))).map(g => g.id))

      it(`gives every rostered fielder one row, ${scope}`, () => {
        const rostered = new Set(players.map(p => p.id))
        const want = new Set(fielding.filter(l => inScope.has(l.game_id) && rostered.has(l.player_id)).map(l => l.player_id))
        expect(want.size).toBeGreaterThan(0)
        expect(rows.map(r => r.player.id).sort()).toEqual([...want].sort())
      })

      it(`sums each one's own lines, ${scope}`, () => {
        for (const { player, totals: t } of rows) {
          const mine = fielding.filter(l => l.player_id === player.id && inScope.has(l.game_id))
          for (const k of ['po', 'a', 'e', 'pb', 'sba', 'dp'] as const) {
            expect(t[k], `${player.name} ${k}`).toBe(mine.reduce((n, l) => n + l[k], 0))
          }
          expect(t.tc, player.name).toBe(t.po + t.a + t.e)
          expect(t.fpct, player.name).toBe(t.tc > 0 ? (t.po + t.a) / t.tc : null)
        }
      })

      // The feed writes a fielding line only where something was recorded, so a count of lines reads
      // a quiet night as a game not played (`gamesAppeared`).
      it(`counts the games played, not the games with a chance, ${scope}`, () => {
        let quiet = 0
        for (const { player, totals: t } of rows) {
          const played = new Set([...batting, ...pitching, ...fielding]
            .filter(l => l.player_id === player.id && inScope.has(l.game_id)).map(l => l.game_id))
          expect(t.g, player.name).toBe(played.size)
          quiet += t.g - fielding.filter(l => l.player_id === player.id && inScope.has(l.game_id)).length
        }
        expect(quiet, 'nobody had a quiet night, so this cannot tell the two counts apart').toBeGreaterThan(0)
      })
    }

    it('files a steal allowed under the team as well as its catchers', () => {
      const { byPlayer, byTeam } = catcherSteals(fielding, batting, games)
      const sum = (m: Map<string, number>) => [...m.values()].reduce((n, v) => n + v, 0)
      expect(byTeam.size).toBeGreaterThan(1)
      expect(sum(byPlayer)).toBeGreaterThan(0)
      expect(sum(byTeam)).toBe(sum(byPlayer))
    })
  })

  describe(`team numbers in a matchup preview, ${season}`, () => {
    for (const scope of ['regular', 'postseason'] as const) {
      const inScope = (g: WpblGame) => g.status === 'final' && (scope === 'regular' ? countsInStandings(g) : isPostseasonGame(g))
      const stats = computeWpblTeamStats(teams, games, batting, pitching, ERA_BASIS_CANONICAL, scope)
      const playing = teams.filter(t => games.some(g => inScope(g) && (g.home_team_id === t.id || g.away_team_id === t.id)))

      it(`has every team that played and no other, ${scope}`, () => {
        expect(playing.length).toBeGreaterThan(1)
        expect([...stats.keys()].sort()).toEqual(playing.map(t => t.id).sort())
      })

      // R/G off the final scores, a different record from the batting lines it is summed from.
      it(`prints each team's own figures, ${scope}`, () => {
        for (const t of playing) {
          const s = stats.get(t.id)!
          const own = games.filter(g => inScope(g) && (g.home_team_id === t.id || g.away_team_id === t.id))
          const runs = own.reduce((n, g) => n + (g.home_team_id === t.id ? g.home_score! : g.away_score!), 0)
          expect(s.rpg!.display, t.name).toBe((runs / own.length).toFixed(1))
          const b = sumBatting(batting.filter(l => l.team_id === t.id), games, scope)
          const p = sumPitching(pitching.filter(l => l.team_id === t.id), games, scope)
          expect(s.hr!.display, t.name).toBe(String(b.hr))
          for (const k of ['avg', 'obp', 'slg', 'ops'] as const) expect(Number(s[k]!.display), `${t.name} ${k}`).toBeCloseTo(b[k]!, 2)
          expect(Number(s.whip!.display), t.name).toBeCloseTo(p.whip!, 1)
          expect(s.whip!.display).toMatch(/^\d\.\d\d$/)
          expect(Number(s.era!.display), t.name).toBeCloseTo(scaleToBasis(p.era, ERA_BASIS_CANONICAL)!, 1)
          expect(s.k9!.display, t.name).toBe(scaleToBasis(p.k9, ERA_BASIS_CANONICAL)!.toFixed(1))
        }
      })

      it(`ranks the best first, whichever way is better, ${scope}`, () => {
        for (const [k, better] of [['ops', 1], ['rpg', 1], ['hr', 1], ['k9', 1], ['era', -1], ['whip', -1]] as const) {
          const ranked = [...stats.values()].map(s => s[k]!).sort((a, b) => a.rank - b.rank)
          expect(ranked[0].rank, k).toBe(1)
          for (let i = 1; i < ranked.length; i++) {
            expect(better * (Number(ranked[i - 1].display) - Number(ranked[i].display)), k).toBeGreaterThanOrEqual(0)
          }
        }
      })
    }

    it('leaves out a team with nothing recorded yet, rather than printing zeros', () => {
      const extra = { ...teams[0], id: 'new-team' }
      expect(computeWpblTeamStats([...teams, extra], games, batting, pitching).has('new-team')).toBe(false)
    })
  })

  it(`counts a game once for a player with several lines in it, ${season}`, () => {
    const twoWay = aggregatePitching(players, pitching, games).map(s => s.player.id)
      .find(id => batting.some(l => l.player_id === id))!
    expect(twoWay).toBeTruthy()
    const mine = <T extends { player_id: string }>(ls: T[]) => ls.filter(l => l.player_id === twoWay)
    const once = gamesAppeared([mine(batting)], games).get(twoWay)
    expect(gamesAppeared([mine(batting), mine(batting), mine(batting)], games).get(twoWay)).toEqual(once)
  })
}

describe('counts from two slices', () => {
  const mix = (n: number): PitchMix => ({ pa: n, n, swing: n, whiff: n, called: n, fps: n, two: n, twoK: n, three: n })
  const bip = (n: number) => ({ gb: n, ld: n + 1, fb: n + 2, pu: n + 3 })

  // A player with no postseason row has one side missing, and keeps the other whole.
  it('adds the two, and keeps whichever one there is', () => {
    const cases: [(a: never, b: never) => unknown, unknown, unknown, unknown][] = [
      [addBattedBalls, bip(1), bip(10), { gb: 11, ld: 13, fb: 15, pu: 17 }],
      [addInherited, { ir: 3, is: 1 }, { ir: 2, is: 2 }, { ir: 5, is: 3 }],
      [addPitchMix, mix(1), mix(2), mix(3)],
      [addMound, { ...NO_MOUND, inn: 2, hld: 1 }, { ...NO_MOUND, inn: 3 }, { ...NO_MOUND, inn: 5, hld: 1 }],
      [addSitu, { ...NO_SITU, rpa: 2, rh: 1 }, { ...NO_SITU, rpa: 3 }, { ...NO_SITU, rpa: 5, rh: 1 }],
    ]
    for (const [add, a, b, both] of cases) {
      const f = add as (a: unknown, b: unknown) => unknown
      expect(f(a, b), add.name).toEqual(both)
      expect(f(a, undefined), add.name).toEqual(a)
      expect(f(undefined, b), add.name).toEqual(b)
      expect(f(undefined, undefined), add.name).toBeUndefined()
    }
  })
})

describe('small figures', () => {
  it('signs a run differential with a true plus and minus', () => {
    expect([26, 1, 0, -1, -17].map(fmtSigned)).toEqual(['+26', '+1', '0', '\u22121', '\u221217'])
  })

  it('prints a share to one place, and a dash for none', () => {
    expect([0.256, 0, 1, -0.031, null].map(fmtPct)).toEqual(['25.6%', '0.0%', '100.0%', '\u22123.1%', '\u2014'])
  })

  it('has a caught-stealing rate only once a runner has gone', () => {
    expect(caughtStealingPct({ sba: 3, cs: 1 })).toBe(0.25)
    // As many caught as not: a difference of zero is not zero attempts.
    expect(caughtStealingPct({ sba: 2, cs: 2 })).toBe(0.5)
    expect(caughtStealingPct({ sba: 0, cs: 0 })).toBeNull()
    expect(caughtStealingPct({ sba: 4, cs: null })).toBeNull()
  })

  it('has no fielding percentage without a chance', () => {
    expect(sumFielding([], []).fpct).toBeNull()
  })

  it('counts a batting game for a plate appearance or a position, never for pitching alone', () => {
    const line = (position: string | null, over = {}) => ({ ab: 0, bb: 0, hbp: 0, sf: 0, sh: 0, position, ...over })
    expect(isBattingGame(line('p'))).toBe(false)
    expect(isBattingGame(line('p', { bb: 1 }))).toBe(true)
    expect(isBattingGame(line('ss'))).toBe(true)
    expect(isBattingGame(line(' P / RF '))).toBe(true)
    expect(isBattingGame(line(' p '))).toBe(false)
    expect(isBattingGame(line(null))).toBe(false)
    expect(isBattingGame(line(' / '))).toBe(false)
  })
})
