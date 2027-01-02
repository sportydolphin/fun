import { describe, it, expect } from 'vitest'
import { archivedSeasons, archiveTable, leagueTable } from './archive'
import { addValueTotals, playerValueSeasons, type WpblValueTotals } from '../derive/playerValue'
import { buildRunExpectancy, playRunValues, runValueLeaders, type RunValueGame } from '../derive/runExpectancy'
import { baserunningEvents, runnerIds } from '../derive/baserunning'
import { catcherArmLeaders, catcherIndex } from '../derive/catching'
import { defenseIndex, fieldingLedger } from '../derive/fielding'
import { leverageLines, leverageModel, leverageOfPoint } from '../derive/leverage'
import { winProbModel, wpaLeaders } from '../derive/winProbability'
import { inheritedRunners } from '../derive/inherited'
import { applyPlayCorrections, type WpblPlayCorrection } from '../playCorrections'
import { isPlateAppearance } from '../league'
import { countsInStandings, type SeasonScope } from '../../league/season'
import { aggregatePitching, sumPitching } from '../stats'
import type { WpblBattingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblRunValuePlay } from '../types'

// The value row's columns that no identity in deriveProperties.test.ts reaches: how the playoffs join
// the season, and the counts a row copies from another engine. Breaking any of them on purpose failed
// nothing before this file (Jan 1, 2027). Like the properties, these assert relations, never a figure,
// so a correction to the archive cannot fail them.

const players = leagueTable<WpblPlayer>('wpbl_players')

/** Every key of a row that is one number, `fieldOuts` being a map. */
const numbers = (t: WpblValueTotals) =>
  Object.entries(t).filter((e): e is [string, number] => typeof e[1] === 'number')

describe('no plays', () => {
  it('has no rows and no league to measure them against', () => {
    expect(playerValueSeasons([], [], [], { batting: [], pitching: [] })).toEqual({ seasons: [], context: null })
  })
})

for (const season of archivedSeasons()) {
  describe(`player value, ${season}`, () => {
    const games = archiveTable<WpblGame>('wpbl_games', [season])
    const batting = archiveTable<WpblBattingLine>('wpbl_batting_lines', [season])
    const pitching = archiveTable<WpblPitchingLine>('wpbl_pitching_lines', [season])
    const plays = applyPlayCorrections(
      archiveTable<WpblRunValuePlay>('wpbl_game_plays', [season]),
      archiveTable<WpblPlayCorrection>('wpbl_play_corrections', [season]),
    ).sort((a, b) => (a.game_id < b.game_id ? -1 : a.game_id > b.game_id ? 1 : a.sequence - b.sequence))
    const post = new Set(games.filter(g => !countsInStandings(g)).map(g => g.id))

    const at = (scope: SeasonScope) => {
      const r = playerValueSeasons(plays, games, players, { batting, pitching }, scope)
      return { ...r, by: new Map(r.seasons.map(s => [s.player.id, s.totals])) }
    }
    const regular = at('regular'), playoffs = at('postseason'), both = at('all')
    const league = (m: Map<string, WpblValueTotals>, f: (t: WpblValueTotals) => number) =>
      [...m.values()].reduce((n, t) => n + f(t), 0)

    describe('the playoffs', () => {
      it('has both slices to measure', () => {
        expect(regular.by.size).toBeGreaterThan(0)
        expect(playoffs.by.size).toBeGreaterThan(0)
        expect(playoffs.by.size, 'a playoff slice reading every game').toBeLessThan(regular.by.size)
      })

      it('makes "All" the two slices added, column by column, for everyone in either', () => {
        expect([...both.by.keys()].sort()).toEqual([...new Set([...regular.by.keys(), ...playoffs.by.keys()])].sort())
        for (const [id, t] of both.by) {
          const r = regular.by.get(id), p = playoffs.by.get(id)
          for (const [k, v] of numbers(t)) {
            const part = (x?: WpblValueTotals) => (x?.[k as keyof WpblValueTotals] as number | undefined) ?? 0
            expect(v, `${id} ${k}`).toBeCloseTo(part(r) + part(p), 9)
          }
          const spots = new Set([...Object.keys(r?.fieldOuts ?? {}), ...Object.keys(p?.fieldOuts ?? {})])
          expect(new Set(Object.keys(t.fieldOuts ?? {})), id).toEqual(spots)
          for (const pos of spots as Set<keyof NonNullable<WpblValueTotals['fieldOuts']>>) {
            expect(t.fieldOuts![pos], `${id} ${pos}`).toBe((r?.fieldOuts?.[pos] ?? 0) + (p?.fieldOuts?.[pos] ?? 0))
          }
        }
      })

      // Averages re-fit to a handful of playoff games would put the two halves in different units.
      it('prices a playoff game at the regular season\'s rates', () => {
        expect(playoffs.rates).toEqual(regular.rates)
        expect(both.context).toEqual(regular.context)
      })

      // Each side of the cut counted from the plays themselves.
      // Baserunning runs are summed event by event, so a slice that read the other slice's games would
      // still add up; a player with no playoff game must simply not be there.
      it('has a playoff row only for someone in a playoff game', () => {
        const there = new Set([...batting, ...pitching].filter(l => post.has(l.game_id)).map(l => l.player_id))
        for (const id of playoffs.by.keys()) expect(there.has(id), id).toBe(true)
        for (const [id, t] of playoffs.by) expect(t.pa, id).toBe(
          batting.filter(l => l.player_id === id && post.has(l.game_id)).reduce((n, l) => n + l.ab + l.bb + l.hbp + l.sf + l.sh, 0))
      })

      it('counts playoff plate appearances and outs in the playoffs and nowhere else', () => {
        const final = new Set(games.filter(g => g.status === 'final').map(g => g.id))
        const pas = (inPost: boolean) => plays.filter(p =>
          isPlateAppearance(p) && p.batter_id && final.has(p.game_id) && post.has(p.game_id) === inPost).length
        expect(league(regular.by, t => t.liPaBat)).toBe(pas(false))
        expect(league(playoffs.by, t => t.liPaBat)).toBe(pas(true))
        expect(league(playoffs.by, t => t.outs)).toBe(sumPitching(pitching, games, 'postseason').outs)
        expect(league(regular.by, t => t.outs)).toBe(sumPitching(pitching, games, 'regular').outs)
      })
    })

    describe('the counts a row copies', () => {
      const rvGames = games as RunValueGame[]
      const table = buildRunExpectancy(plays, rvGames)
      const values = playRunValues(plays, rvGames, table)
      const runners = baserunningEvents(plays, rvGames, table, runnerIds(plays, players))

      // Checked against the boards themselves, name by name: the identities in deriveProperties.test.ts
      // (two halves make a whole) hold just as well on a row of zeros.
      const model = winProbModel(plays, games)
      const lev = leverageModel(model, plays, rvGames)
      it('carries each side\'s wins added, with and without leverage', () => {
        const idOf = runnerIds(plays, players)
        for (const [side, sfx] of [['hitting', 'Bat'], ['pitching', 'Pit']] as const) {
          const board = wpaLeaders(model, plays, rvGames, players, side, side === 'hitting' ? idOf : undefined, pt => leverageOfPoint(lev, pt))
          expect(board.filter(l => l.player && l.wpa !== 0).length, side).toBeGreaterThan(10)
          for (const l of board) {
            if (!l.player) continue
            const t = regular.by.get(l.player.id)!
            expect([t[`wpa${sfx}`], t[`wpaPlus${sfx}`], t[`wpaMinus${sfx}`], t[`wpaLi${sfx}`]], l.player.name).toEqual([l.wpa, l.plus, l.minus, l.wpaLi])
          }
        }
      })

      it('carries each side\'s leverage, and a reliever\'s on coming in', () => {
        for (const [side, sfx] of [['hitting', 'Bat'], ['pitching', 'Pit']] as const) {
          const board = leverageLines(lev, plays, rvGames, side)
          expect(board.size, side).toBeGreaterThan(10)
          for (const [id, l] of board) {
            const t = regular.by.get(id)
            if (!t) continue
            expect(t[`liPa${sfx}`], id).toBe(l.pa)
            expect(t[`liSum${sfx}`] / l.pa, id).toBeCloseTo(l.pli, 9)
            if (l.gmli != null) expect(t.gmliSum / t.reliefApps, id).toBeCloseTo(l.gmli, 9)
          }
        }
        for (const t of regular.by.values()) expect(t.liSum).toBeCloseTo(t.liSumBat + t.liSumPit, 9)
      })

      // Runs over the situation, in each slice off that slice's plays alone and no others.
      it('carries each side\'s run value, and the same in wins', () => {
        const every = playRunValues(plays, games.map(g => ({ ...g, counts_in_standings: true, game_type: 'regular' })) as RunValueGame[], table)
        for (const [slice, inPost] of [[regular, false], [playoffs, true]] as const) {
          for (const [side, sfx] of [['hitting', 'Bat'], ['pitching', 'Pit']] as const) {
            const board = runValueLeaders(every.filter(v => post.has(v.play.game_id) === inPost), players, side)
            expect(board.filter(l => l.player).length, side).toBeGreaterThan(5)
            for (const l of board) {
              if (!l.player) continue
              const t = slice.by.get(l.player.id)!
              expect(t[`re24${sfx}`], l.player.name).toBeCloseTo(l.value, 9)
              expect(t[`rew${sfx}`] * regular.context!.runsPerWin, l.player.name).toBeCloseTo(l.value, 9)
            }
          }
        }
      })

      it('carries each catcher\'s steal attempts and runners thrown out', () => {
        const arm = catcherArmLeaders(runners, games, catcherIndex(batting, plays, players), players)
        expect(arm.some(a => a.cs > 0)).toBe(true)
        for (const a of arm) {
          const t = regular.by.get(a.playerId)
          if (t) expect([t.armAtt, t.armCs], a.playerId).toEqual([a.attempts, a.cs])
        }
        expect(league(regular.by, t => t.armAtt)).toBe(arm.reduce((n, a) => n + a.attempts, 0))
      })

      it('carries each player\'s outs at each position, and no position they never stood at', () => {
        const { cells } = fieldingLedger(values, table, defenseIndex(batting, plays, players), runners)
        for (const c of cells) {
          const outs = regular.by.get(c.playerId)?.fieldOuts?.[c.pos]
          expect(outs, `${c.playerId} ${c.pos}`).toBe(c.outs > 0 ? c.outs : undefined)
        }
      })

      it('carries inherited runners and how many scored, in the slice they were inherited in', () => {
        for (const [slice, scope] of [[regular, 'regular'], [playoffs, 'postseason']] as const) {
          const lines = inheritedRunners(plays, games, scope)
          expect([...lines.values()].some(l => l.ir > 0), scope).toBe(true)
          for (const [id, l] of lines) {
            const t = slice.by.get(id)
            if (t) expect([t.ir, t.irs], id).toEqual([l.ir, l.is])
          }
        }
      })

      it('counts a relief entry only for a pitcher who had one', () => {
        const lines = new Map(aggregatePitching(players, pitching, games, 'regular').map(s => [s.player.id, s.totals]))
        let entries = 0
        for (const [id, t] of regular.by) {
          const p = lines.get(id)
          expect(t.reliefApps, id).toBe(p ? p.g - p.gs : 0)
          entries += t.reliefApps
          // Zero with an entry is real: one 2026 reliever's only game was already 17–3.
          if (t.reliefApps === 0) expect(t.gmliSum, id).toBe(0)
          expect(t.gmliSum, id).toBeGreaterThanOrEqual(0)
        }
        expect(entries).toBeGreaterThan(0)
        expect(league(regular.by, t => t.gmliSum)).toBeGreaterThan(0)
      })
    })

    // Two records of the same runs, kept by different hands: the play log's, filed under whoever was
    // catching, and the box score's, filed under whoever was pitching. They differ by a few runs a
    // season (491 to 485 in 2026), so this allows a tenth and would still catch runs filed under the
    // batting side, a postseason counted in, or an unearned run added instead of taken away.
    describe('earned runs behind the plate', () => {
      const teamOf = new Map(batting.map(l => [l.player_id, l.team_id]))
      const caughtFor = (by: Map<string, WpblValueTotals>, team: string) =>
        [...by].filter(([id]) => teamOf.get(id) === team).reduce((n, [, t]) => n + (t.cEr ?? 0), 0)

      it('agrees with the earned runs the same team\'s pitchers allowed', () => {
        const teams = [...new Set(pitching.map(l => l.team_id!))].filter(Boolean)
        expect(teams.length).toBeGreaterThan(1)
        for (const [slice, scope] of [[regular, 'regular'], [playoffs, 'postseason']] as const) {
          const box = sumPitching(pitching, games, scope).er
          const log = league(slice.by, t => t.cEr ?? 0)
          expect(Math.abs(log - box), `${scope}: ${log} caught, ${box} pitched`).toBeLessThanOrEqual(0.1 * box)
        }
        for (const team of teams) {
          const box = sumPitching(pitching.filter(l => l.team_id === team), games, 'regular').er
          expect(Math.abs(caughtFor(regular.by, team) - box), `${team}: ${caughtFor(regular.by, team)} caught, ${box} pitched`).toBeLessThanOrEqual(0.1 * box)
        }
      })

      it('belongs only to someone who caught', () => {
        for (const [id, t] of regular.by) if (t.cEr) expect(t.fieldOuts?.c ?? 0, id).toBeGreaterThan(0)
      })
    })
  })
}

describe('two slices as one', () => {
  const row = (t: Partial<WpblValueTotals>) => t as WpblValueTotals

  it('adds a position played in both, and keeps one played in either', () => {
    const t = addValueTotals(row({ war: 1, fieldOuts: { ss: 30, c: 3 } }), row({ war: 0.5, fieldOuts: { ss: 9, cf: 6 } }))
    expect(t.fieldOuts).toEqual({ ss: 39, c: 3, cf: 6 })
    expect(t.war).toBe(1.5)
  })

  it('leaves the map off when neither slice took the field, and changes neither input', () => {
    expect(addValueTotals(row({}), row({})).fieldOuts).toBeUndefined()
    const a = row({ fieldOuts: { ss: 30 } })
    addValueTotals(a, row({ fieldOuts: { ss: 9 } }))
    expect(a.fieldOuts).toEqual({ ss: 30 })
  })
})
