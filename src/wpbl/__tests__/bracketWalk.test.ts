import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { computeStandings } from '../api'
import {
  aliveContenders, buildBracket, championResult, championshipGames, postseasonGames, seriesDateLine, winsNeeded,
  POSTSEASON_SCHEDULE, POSTSEASON_SCHEDULE_SEASON, type BracketSeries,
} from '../derive/bracket'
import { seriesContext, seriesContexts } from '../derive/series'
import { matchupProb, postseasonOdds, pythagenpat, regularH2H } from '../derive/seriesOdds'
import type { WpblGame, WpblTeam } from '../types'

// A POSTSEASON PLAYED OUT, GAME BY GAME, a different way each time, with the bracket read after every
// game. The score of each series, who is still in it, whose season the next game can end and each
// team's title odds are all kept a second time here, the long way, and must match at every step: a
// fixture stops at the states somebody thought to write down.

const IDS = ['SF', 'LA', 'NY', 'BOS']
const TEAMS = IDS.map((id, i) => ({
  id, city: id, name: id, abbr: id, color: null, color_secondary: null,
  logo_url: null, sort_order: i, api_id: null, created_at: '',
})) as unknown as WpblTeam[]

let seq = 0
const game = (winner: string, loser: string, winnerHome: boolean, over: Partial<WpblGame> = {}): WpblGame => ({
  id: `g${seq++}`, game_date: '2026-08-01', start_time: '6:30 PM',
  home_team_id: winnerHome ? winner : loser, away_team_id: winnerHome ? loser : winner,
  venue: null, status: 'final', home_score: winnerHome ? 7 : 3, away_score: winnerHome ? 3 : 7, innings: 7, notes: null,
  created_at: '', updated_at: '', game_type: 'regular', counts_in_standings: true, ...over,
})
// Each team beats every team below it, two games to one over the next one down: seeds 1 to 4 in order.
const REGULAR: WpblGame[] = IDS.flatMap((w, i) => IDS.slice(i + 1).flatMap(l => [
  game(w, l, true), game(w, l, false), ...(IDS.indexOf(l) === i + 1 ? [game(l, w, true)] : []),
]))

interface State { semis: [string, string][]; wins: Map<string, number>[]; final: Map<string, number> }
const wonSeries = (wins: Map<string, number>, need: number) => [...wins].find(([, n]) => n >= need)?.[0] ?? null
const SEMI = winsNeeded('semifinal'), FINAL = winsNeeded('championship')

/** One team's chance of the title, by playing every game left to both of its ends. */
function titleChance(team: string, s: State, p: (a: string, b: string) => number): number {
  for (const i of [0, 1]) {
    const [a, b] = s.semis[i], w = s.wins[i]
    if (wonSeries(w, SEMI)) continue
    const next = (winner: string) => titleChance(team, { ...s, wins: s.wins.map((m, k) => (k === i ? new Map(m).set(winner, (m.get(winner) ?? 0) + 1) : m)) }, p)
    return p(a, b) * next(a) + (1 - p(a, b)) * next(b)
  }
  const champ = wonSeries(s.final, FINAL)
  if (champ) return champ === team ? 1 : 0
  const [a, b] = [0, 1].map(i => wonSeries(s.wins[i], SEMI)!)
  const next = (winner: string) => titleChance(team, { ...s, final: new Map(s.final).set(winner, (s.final.get(winner) ?? 0) + 1) }, p)
  return p(a, b) * next(a) + (1 - p(a, b)) * next(b)
}

/** What the site says about a series after its latest game, and what it says is at stake in the next,
 *  read back as facts: who leads, by what, and whose win ends it. */
function checkWords(games: WpblGame[], [a, b]: [string, string], wins: Map<string, number>, need: number, title: boolean) {
  const byId = new Map(TEAMS.map(t => [t.id, t])), last = games[games.length - 1]
  const won = (t: string) => wins.get(t) ?? 0
  const [lead, trail] = won(a) >= won(b) ? [a, b] : [b, a], over = won(lead) === need
  const ctx = seriesContext(last, games, byId)!
  expect(ctx).toEqual(seriesContexts(games, byId).get(last.id))
  expect([ctx.round, ctx.gameNumber, ctx.bestOf]).toEqual([title ? 'championship' : 'semifinal', won(a) + won(b), need * 2 - 1])
  expect([ctx.homeWins, ctx.awayWins]).toEqual([won(last.home_team_id), won(last.away_team_id)])
  expect([ctx.clinched, ctx.seriesWinner?.id ?? null]).toEqual([over, over ? lead : null])
  expect(ctx.stakes, 'a game already played').toBeNull()
  const score = won(a) === won(b) ? `tied ${won(a)}–${won(b)}` : `${won(lead)}–${won(trail)}`
  for (const words of [ctx.line!, ctx.sentence!]) {
    expect(words).toContain(score)
    expect(IDS.filter(t => new RegExp(`\\b${t}\\b`).test(words)), words).toEqual(won(a) === won(b) ? [] : [lead])
    if (won(a) !== won(b)) expect(/\blead\b/.test(words), words).toBe(!over)
  }
  expect(/are WPBL champions/.test(ctx.sentence!)).toBe(over && title)
  if (over) return
  const next = { ...last, id: 'next', game_date: '2026-10-30', status: 'scheduled', home_score: null, away_score: null } as WpblGame
  const due = seriesContext(next, [...games, next], byId)!
  const canEnd = [a, b].filter(t => won(t) === need - 1)
  if (canEnd.length === 2) expect(due.stakes).toBe(title ? 'Winner takes the championship' : 'Winner takes the series')
  else expect(due.stakes).toBe(canEnd.length ? `${canEnd[0]} can clinch` : null)
}

describe('a postseason, one game at a time', () => {
  const rows = computeStandings(TEAMS, REGULAR)
  const rating = (t: WpblTeam) => { const r = rows.find(x => x.team.id === t.id)!; return pythagenpat(r.runsFor, r.runsAgainst, r.wins + r.losses) }
  const h2h = regularH2H(REGULAR)
  const team = (id: string) => TEAMS.find(t => t.id === id)!
  const p = (a: string, b: string) => matchupProb(team(a), team(b), rating, h2h)

  // REGULAR by hand: each team two and none, or two and one over the next one down.
  it('gives each team the games it won, and the better record the better odds', () => {
    IDS.forEach((w, i) => IDS.slice(i + 1).forEach((l, j) => {
      const [, won] = [...h2h].find(([pair]) => pair.includes(w) && pair.includes(l))!
      expect([won.get(w) ?? 0, won.get(l) ?? 0], `${w}-${l}`).toEqual([2, j === 0 ? 1 : 0])
      expect(p(w, l), `${w}-${l}`).toBeGreaterThan(0.5)
      expect(p(w, l) + p(l, w)).toBeCloseTo(1, 9)
    }))
  })

  it('seeds the four teams as the season left them', () => {
    expect(rows.map(r => r.team.id)).toEqual(IDS)
  })

  it('prices a game the same from either dugout', () => {
    for (const a of IDS) for (const b of IDS) if (a !== b) expect(p(a, b) + p(b, a)).toBeCloseTo(1, 9)
  })

  it('keeps the score, the survivors and the odds at every step', () => {
    // At most 3 + 3 + 5 games: which series plays next, who wins it, and who is at home.
    const turns = fc.array(fc.record({ series: fc.boolean(), first: fc.boolean(), home: fc.boolean() }), { minLength: 40, maxLength: 40 })
    let crowned = 0
    fc.assert(fc.property(turns, script => {
      const s: State = { semis: [['SF', 'BOS'], ['LA', 'NY']], wins: [new Map(), new Map()], final: new Map() }
      const games = [...REGULAR]
      const check = () => {
        const b = buildBracket(rows, games)!
        const odds = postseasonOdds(b, rows, games)!
        const score = (x: BracketSeries, wins: Map<string, number>) => {
          for (const side of [x.home, x.away]) if (side.team) expect(side.wins, side.team.id).toBe(wins.get(side.team.id) ?? 0)
          const [h, a] = [x.home.wins, x.away.wins], lead = (h > a ? x.home : x.away).team?.name
          if (x.winner) expect(x.summary).toBe(`${lead} win ${Math.max(h, a)}–${Math.min(h, a)}`)
          else if (h + a > 0) expect(x.summary).toBe(h === a ? `Tied ${h}–${a}` : `${lead} lead ${Math.max(h, a)}–${Math.min(h, a)}`)
        }
        const out = s.semis.map((_, i) => wonSeries(s.wins[i], SEMI)), champ = wonSeries(s.final, FINAL)
        b.semifinals.forEach((x, i) => {
          score(x, s.wins[i])
          expect(x.winner?.id ?? null).toBe(out[i])
          // One win from through: the next game can end the other team's season, and both can be.
          const [h, a] = s.semis[i], won = (t: string) => s.wins[i].get(t) ?? 0
          const brink = (t: string, rival: string) => (!out[i] && won(rival) === SEMI - 1 ? t : null)
          const o = odds.semifinals[i]
          expect([brink(h, a), brink(a, h)]).toContain(o.eliminationFor?.id ?? null)
          expect(!!o.eliminationFor).toBe(!!(brink(h, a) || brink(a, h)))
          expect([brink(a, h) && h, brink(h, a) && a]).toContain(o.clinchFor?.id ?? null)
          expect(!!o.clinchFor).toBe(!!o.eliminationFor)
          expect(o.homeWinP + o.awayWinP).toBeCloseTo(1, 9)
          if (out[i]) expect(o.homeWinP).toBe(out[i] === h ? 1 : 0)
        })
        score(b.championship, s.final)
        expect([b.championship.home.team?.id ?? null, b.championship.away.team?.id ?? null].sort()).toEqual([...out].sort())
        expect(b.champion?.id ?? null).toBe(champ)
        const alive = champ ? [champ] : s.semis.flatMap((pair, i) => (out[i] ? [out[i]!] : pair))
        expect(aliveContenders(b).map(t => t.id).sort()).toEqual([...alive].sort())

        expect(odds.title.map(t => t.team.id).sort()).toEqual([...IDS].sort())
        for (const t of odds.title) expect(t.p, `${t.team.id} title odds`).toBeCloseTo(titleChance(t.team.id, s, p), 9)
        for (let i = 1; i < odds.title.length; i++) expect(odds.title[i].p).toBeLessThanOrEqual(odds.title[i - 1].p)

        const result = championResult(b)
        expect(result?.champion.id ?? null).toBe(champ)
        if (result) {
          expect(result.runnerUp!.id).toBe(out.find(t => t !== champ))
          expect([result.champWins, result.rivalWins]).toEqual([FINAL, s.final.get(result.runnerUp!.id) ?? 0])
          const title = championshipGames([...games].reverse(), champ!, result.runnerUp!.id)
          expect(title.length).toBe(result.champWins + result.rivalWins)
          expect(title.map(g => g.game_date)).toEqual(title.map(g => g.game_date).sort())
          expect(title.every(g => g.game_type === 'championship')).toBe(true)
        }
      }
      check()
      let n = 0
      for (const turn of script) {
        const open = [0, 1].filter(i => !wonSeries(s.wins[i], SEMI))
        const post = (winner: string, loser: string, type: string) =>
          game(winner, loser, turn.home, { game_date: `2026-09-${String(9 + n++).padStart(2, '0')}`, game_type: type, counts_in_standings: false })
        if (open.length) {
          const i = open[turn.series && open.length > 1 ? 1 : 0], [w, l] = turn.first ? s.semis[i] : [...s.semis[i]].reverse()
          s.wins[i].set(w, (s.wins[i].get(w) ?? 0) + 1); games.push(post(w, l, 'semifinal'))
          checkWords(games, s.semis[i], s.wins[i], SEMI, false)
        } else {
          if (wonSeries(s.final, FINAL)) { crowned++; break }
          const pair = [0, 1].map(i => wonSeries(s.wins[i], SEMI)!), [w, l] = turn.first ? pair : [...pair].reverse()
          s.final.set(w, (s.final.get(w) ?? 0) + 1); games.push(post(w, l, 'championship'))
          checkWords(games, [w, l], s.final, FINAL, true)
        }
        check()
      }
    }), { numRuns: 60, seed: 2026 })
    expect(crowned).toBe(60)
  })
})

describe('the published dates', () => {
  it('prints a series in one line, its month once, and an if-necessary game starred', () => {
    for (const [round, key] of [['semifinal', 'A'], ['semifinal', 'B'], ['championship', null]] as const) {
      const games = POSTSEASON_SCHEDULE[key ? `${round}:${key}` : round]
      const line = seriesDateLine(round, key)!
      expect(line.match(/[A-Z][a-z]{2}/g)).toHaveLength(new Set(games.map(g => g.date.slice(0, 7))).size)
      const parts = line.split(', ')
      expect(parts.map(x => Number(x.match(/\d+/)![0]))).toEqual(games.map(g => Number(g.date.slice(8))))
      expect(parts.map(x => x.endsWith('*'))).toEqual(games.map(g => !!g.ifNecessary))
      const first = new Date(`${games[0].date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })
      expect(line.startsWith(`${first} `), line).toBe(true)
    }
  })

  // Last year's calendar under this year's teams.
  it('has none for another year, or a series it does not know', () => {
    expect(postseasonGames('championship', null, POSTSEASON_SCHEDULE_SEASON)).toHaveLength(5)
    expect(postseasonGames('championship', null, POSTSEASON_SCHEDULE_SEASON + 1)).toEqual([])
    expect(seriesDateLine('championship', null, POSTSEASON_SCHEDULE_SEASON + 1)).toBeNull()
    expect(seriesDateLine('semifinal', 'C')).toBeNull()
  })
})
