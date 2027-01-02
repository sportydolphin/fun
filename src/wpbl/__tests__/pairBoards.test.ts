import { describe, it, expect } from 'vitest'
import { archivedSeasons, archiveTable, leagueTable } from './archive'
import { batterPitcherMatchups, headToHead, matchupLeagueAvg, playerMatchups, type WpblMatchupPlay } from '../derive/matchups'
import { battedHalves, leagueExtremes, perHalf, REGULATION_INNINGS, runsByInning } from '../derive/runsByInning'
import { seasonSeries, seriesLeaders, seriesQualifiers } from '../derive/seasonSeries'
import { applyPlayCorrections, type WpblPlayCorrection } from '../playCorrections'
import { countsInStandings } from '../season'
import type { WpblBattingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblTeam } from '../types'

// The boards that cut a season by who was on the other side (batter against pitcher, team against
// team, inning by inning), each put back together and held to the box scores it was cut from.

const players = leagueTable<WpblPlayer>('wpbl_players')
const teams = leagueTable<WpblTeam>('wpbl_teams')
const sum = (ns: number[]) => ns.reduce((n, x) => n + x, 0)

for (const season of archivedSeasons()) {
  const games = archiveTable<WpblGame>('wpbl_games', [season])
  const bat = archiveTable<WpblBattingLine>('wpbl_batting_lines', [season])
  const pit = archiveTable<WpblPitchingLine>('wpbl_pitching_lines', [season])
  const finals = games.filter(g => g.status === 'final' && g.home_score !== g.away_score)
  const regular = finals.filter(countsInStandings), playoffs = finals.filter(g => !countsInStandings(g))
  const ids = { regular: new Set(regular.map(g => g.id)), postseason: new Set(playoffs.map(g => g.id)) }
  const clubs = [...new Set(finals.flatMap(g => [g.home_team_id, g.away_team_id]))]
  const pairs = clubs.flatMap(a => clubs.filter(b => b !== a).map(b => [a, b] as const))
  const met = (gs: WpblGame[], a: string, b: string) => gs.filter(g => [g.home_team_id, g.away_team_id].sort().join() === [a, b].sort().join())
  const runsOf = (g: WpblGame, t: string) => (g.home_team_id === t ? g.home_score! : g.away_score!)

  describe(`batter against pitcher, ${season}`, () => {
    const plays = applyPlayCorrections(
      archiveTable<WpblMatchupPlay & { sequence: number }>('wpbl_game_plays', [season]),
      archiveTable<WpblPlayCorrection>('wpbl_play_corrections', [season]),
    )

    for (const scope of ['regular', 'postseason'] as const) {
      it(`adds every batter's ${scope} pairs back up to their box scores`, () => {
        const lines = batterPitcherMatchups(plays, games, { minPa: 1, scope })
        expect(lines.length).toBeGreaterThan(scope === 'regular' ? 300 : 50)
        // The league's play log and its box score differ by one here and there, so each player is held to
        // within one and the league to nearly none. At-bats get two: a play filed `unknown` is read off
        // its wording, which can miss one.
        let off = 0
        for (const id of new Set(lines.map(l => l.batterId))) {
          const own = lines.filter(l => l.batterId === id), box = bat.filter(l => l.player_id === id && ids[scope].has(l.game_id))
          const gap = (got: (l: (typeof lines)[number]) => number, want: (l: WpblBattingLine) => number, most: number, what: string) => {
            const d = Math.abs(sum(own.map(got)) - sum(box.map(want)))
            expect(d, `${own[0].batterName} ${what}`).toBeLessThanOrEqual(most)
            return d
          }
          gap(l => l.ab, l => l.ab, 2, 'ab')
          for (const k of ['h', 'hr', 'bb', 'so'] as const) off += gap(l => l[k], l => l[k], 1, k)
          off += gap(l => l.xbh, l => l.doubles + l.triples + l.hr, 1, 'xbh')
        }
        expect(off).toBeLessThanOrEqual(3)
        for (const l of lines) {
          expect(l.avg).toBe(l.ab ? l.h / l.ab : null)
          expect(l.pa).toBeGreaterThanOrEqual(l.ab + l.bb)
          expect(l.batterTeamIds.some(t => l.pitcherTeamIds.includes(t)), `${l.batterName} faced a teammate`).toBe(false)
        }
        // Every at-bat's hits, not only the pairs that met often (`minPa` is 1 here).
        expect(matchupLeagueAvg(plays, games, scope)).toBeCloseTo(sum(lines.map(l => l.h)) / sum(lines.map(l => l.ab)), 9)
        expect(lines.map(l => l.score)).toEqual(lines.map(l => l.score).sort((a, b) => b - a))
      })
    }

    it('gives a player the same pairs the whole board has, most-faced first', () => {
      const board = batterPitcherMatchups(plays, games, { minPa: 1 })
      let both = 0
      for (const id of new Set(board.flatMap(l => [l.batterId, l.pitcherId]))) {
        const { vsPitchers, vsBatters } = playerMatchups(new Set([id]), plays, games)
        const key = (l: (typeof board)[number]) => `${l.batterId}|${l.pitcherId}|${l.pa}|${l.h}`
        expect(vsPitchers.map(key).sort()).toEqual(board.filter(l => l.batterId === id).map(key).sort())
        expect(vsBatters.map(key).sort()).toEqual(board.filter(l => l.pitcherId === id).map(key).sort())
        for (const ls of [vsPitchers, vsBatters]) {
          ls.slice(1).forEach((l, i) => {
            const p = ls[i]
            expect(p.pa > l.pa || (p.pa === l.pa && (p.h > l.h || (p.h === l.h && p.hr >= l.hr))), `${p.batterName}-${p.pitcherName}`).toBe(true)
          })
        }
        if (vsPitchers.length && vsBatters.length) both++
      }
      expect(both, 'no two-way player to split').toBeGreaterThan(0)
    })
  })

  describe(`team against team, ${season}`, () => {
    it('keeps the regular-season and postseason records of every pair', () => {
      const grid = headToHead(games)
      let postseasons = 0
      for (const [a, b] of pairs) {
        const s = seasonSeries(games, a, b)
        for (const [rec, gs] of [[s.regular, met(regular, a, b)], [s.postseason, met(playoffs, a, b)]] as const) {
          if (!rec) { expect(gs).toEqual([]); continue }
          const aWins = gs.filter(g => runsOf(g, a) > runsOf(g, b)).length
          expect(rec).toEqual({ aWins, bWins: gs.length - aWins, aRuns: sum(gs.map(g => runsOf(g, a))), bRuns: sum(gs.map(g => runsOf(g, b))) })
        }
        if (s.postseason) postseasons++
        const cell = grid.get(a, b)
        expect([cell?.wins ?? 0, cell?.losses ?? 0, cell?.runsFor ?? 0, cell?.runsAgainst ?? 0])
          .toEqual([s.regular.aWins, s.regular.bWins, s.regular.aRuns, s.regular.bRuns])
        const dates = s.meetings.map(m => m.game.game_date)
        expect(dates).toEqual([...dates].sort())
      }
      expect(postseasons).toBeGreaterThan(0)
    })

    it('leads a series with the best of those who played enough of it, on their lines from it alone', () => {
      for (const [a, b] of pairs) {
        for (const scope of ['regular', 'postseason', 'all'] as const) {
          const gs = met(scope === 'all' ? finals : scope === 'regular' ? regular : playoffs, a, b), own = new Set(gs.map(g => g.id))
          const { batters, pitchers, gamesPlayed } = seriesLeaders(players, bat, pit, games, a, b, scope)
          expect(gamesPlayed).toBe(gs.length)
          if (gs.length === 0) { expect([...batters, ...pitchers]).toEqual([]); continue }
          const bar = seriesQualifiers(gamesPlayed)
          const pa = (l: WpblBattingLine) => l.ab + l.bb + l.hbp + l.sf + l.sh
          const by = <T extends { player_id: string }>(ls: T[], n: (l: T) => number) => {
            const m = new Map<string, number>()
            for (const l of ls) m.set(l.player_id, (m.get(l.player_id) ?? 0) + n(l))
            return m
          }
          const inThem = { bat: bat.filter(l => own.has(l.game_id)), pit: pit.filter(l => own.has(l.game_id)) }
          const pas = by(inThem.bat, pa), outs = by(inThem.pit, l => l.outs), ers = by(inThem.pit, l => l.er), hits = by(inThem.bat, l => l.h)
          expect(batters.map(x => x.season.player.id).sort()).toEqual([...pas].filter(([, n]) => n >= bar.minPa).map(([id]) => id).sort())
          expect(pitchers.map(x => x.season.player.id).sort()).toEqual([...outs].filter(([, n]) => n >= bar.minOuts).map(([id]) => id).sort())
          for (const x of batters) { expect(x.pa).toBe(pas.get(x.season.player.id)); expect(x.season.totals.h).toBe(hits.get(x.season.player.id)); expect([a, b]).toContain(x.teamId) }
          for (const x of pitchers) { expect(x.season.totals.er).toBe(ers.get(x.season.player.id)); expect([a, b]).toContain(x.teamId) }
          batters.slice(1).forEach((x, i) => {
            const d = batters[i].season.totals.ops! - x.season.totals.ops!
            expect(d > 0 || (d === 0 && batters[i].pa >= x.pa)).toBe(true)
          })
          pitchers.slice(1).forEach((x, i) => {
            const p = pitchers[i].season.totals, d = x.season.totals.era! - p.era!
            expect(d > 0 || (d === 0 && p.outs >= x.season.totals.outs)).toBe(true)
          })
        }
      }
    })
  })

  // Regulation only: what counts as a batted extra half is the line score's own question.
  describe(`runs by inning, ${season}`, () => {
    for (const scope of ['regular', 'postseason', 'all'] as const) {
      it(`puts every ${scope} run in its inning, scored by one team and allowed by the other`, () => {
        const grid = runsByInning(games, teams, scope)
        const gs = (scope === 'all' ? finals : scope === 'regular' ? regular : playoffs).filter(g => battedHalves(g))
        expect(grid.games).toBe(gs.length)
        expect(grid.league.games).toBe(gs.length)
        const at = (g: WpblGame, t: string, i: number) => (g.home_team_id === t ? g.home_line : g.away_line)!.find(e => e.inning === i)?.runs ?? 0
        const other = (g: WpblGame, t: string) => (g.home_team_id === t ? g.away_team_id : g.home_team_id)
        expect(grid.clubs.map(c => c.teamId).sort()).toEqual([...new Set(gs.flatMap(g => [g.home_team_id, g.away_team_id]))].sort())
        const rates: number[] = []
        for (let i = 1; i <= REGULATION_INNINGS; i++) {
          for (const c of grid.clubs) {
            const own = gs.filter(g => [g.home_team_id, g.away_team_id].includes(c.teamId!))
            expect(c.games).toBe(own.length)
            expect(c.scored[i - 1].runs, `${c.teamId} inning ${i}`).toBe(sum(own.map(g => at(g, c.teamId!, i))))
            expect(c.allowed[i - 1].runs, `${c.teamId} inning ${i}`).toBe(sum(own.map(g => at(g, other(g, c.teamId!), i))))
            rates.push(perHalf(c.scored[i - 1])!, perHalf(c.allowed[i - 1])!)
          }
          // Every half is batted until the last inning, where a home side in front sits down. A game
          // called early has no seventh at all.
          const reached = gs.filter(g => g.away_line!.length >= i).length
          const skipped = gs.filter(g => i === 7 && g.home_line!.length <= 7 && sum(g.home_line!.filter(e => e.inning < 7).map(e => e.runs)) > sum(g.away_line!.map(e => e.runs))).length
          expect(grid.league.scored[i - 1].halves, `inning ${i}`).toBe(reached * 2 - skipped)
          expect(grid.league.allowed[i - 1]).toEqual(grid.league.scored[i - 1])
          expect(sum(grid.clubs.map(c => c.scored[i - 1].halves))).toBe(grid.league.scored[i - 1].halves)
        }
        const cells = grid.league.scored.slice(0, REGULATION_INNINGS)
        expect(grid.mean).toBeCloseTo(sum(cells.map(c => c.runs)) / sum(cells.map(c => c.halves)), 9)
        expect(grid.spread).toBeCloseTo(Math.max(...rates.map(r => Math.abs(r - grid.mean))), 9)
        const ex = leagueExtremes(grid)!, league = cells.map(c => c.runs / c.halves)
        expect(ex.high.inning).toBe(league.indexOf(Math.max(...league)) + 1)
        expect(perHalf(ex.low)).toBe(Math.min(...league))
      })
    }
  })
}
