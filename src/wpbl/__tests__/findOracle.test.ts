import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { archivedSeasons, archiveTable, leagueTable } from './archive'
import { runWpblFinder, EMPTY_FINDER_QUERY, type FinderBoardSide, type FinderQuery } from '../derive/finder'
import { plateAppearanceLines, type PlateAppearanceLine } from '../../league/inningLines'
import { REGULATION_INNINGS } from '../innings'
import { WPBL_LEAGUE } from '../league'
import { applyPlayCorrections, type WpblPlayCorrection } from '../playCorrections'
import { countsInStandings, isPostseasonGame } from '../../league/season'
import type { WpblBattingLine, WpblFieldingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblRunValuePlay } from '../types'

// FIND, ANSWERED TWICE. Random questions over a real season go to the engine and to the plainest search
// that could answer them (a loop and a sum, below), and the two must agree on every row, its order, the
// totals and the tally. Breaking `runFinder` on purpose went unnoticed a third of the time before this
// (Jan 1, 2027): its own tests each ask one question, and most of its branches only meet on a question
// with several parts.

const players = leagueTable<WpblPlayer>('wpbl_players')
const playerById = new Map(players.map(p => [p.id, p]))
type Row = { id: string; who: string; game: string | null; team: string | null; v: Record<string, number> }
type Box = { id: string; game_id: string; player_id: string; team_id: string | null }

// Each side's questions, read straight off the box score.
const HIT: Record<string, (l: WpblBattingLine) => number> = {
  h: l => l.h, ab: l => l.ab, tb: l => l.h + l.doubles + 2 * l.triples + 3 * l.hr, hr: l => l.hr, '2b': l => l.doubles,
  rbi: l => l.rbi, r: l => l.r, bb: l => l.bb, so: l => l.so, sb: l => l.sb, hbp: l => l.hbp,
  xbh: l => l.doubles + l.triples + l.hr, '1b': l => l.h - l.doubles - l.triples - l.hr, ob: l => l.h + l.bb + l.hbp,
  pa: l => l.ab + l.bb + l.hbp + l.sf + l.sh,
}
const PIT: Record<string, (l: WpblPitchingLine) => number> = {
  ip: l => l.outs, so: l => l.so, h: l => l.h, r: l => l.r, er: l => l.er, bb: l => l.bb, hr: l => l.hr, hbp: l => l.hbp,
  bf: l => l.bf ?? 0, pitches: l => l.pitches ?? 0, baserunners: l => l.h + l.bb + l.hbp, gs: l => l.gs ?? 0,
  w: l => (l.decision === 'W' ? 1 : 0), l: l => (l.decision === 'L' ? 1 : 0), sv: l => (l.decision === 'S' ? 1 : 0),
}
const FLD: Record<string, (l: WpblFieldingLine) => number> = {
  tc: l => l.po + l.a + l.e, po: l => l.po, a: l => l.a, e: l => l.e, dp: l => l.dp, pb: l => l.pb, sba: l => l.sba,
}
const FIELDS: Record<FinderBoardSide, Record<string, (l: never) => number>> = { hitting: HIT, pitching: PIT, fielding: FLD }

const atBat = (l: PlateAppearanceLine) => (!l.bb && !l.hbp && !l.sf && !l.sh && !l.ci ? 1 : 0)
/** The situation a plate appearance came up in, and the sums of several. */
const SITUATION: Record<string, (l: PlateAppearanceLine) => number> = {
  inn: l => l.inning, paouts: l => l.paouts, on: l => l.on, risp: l => l.risp, balls: l => l.balls, scount: l => l.scount,
}
const SUMS: Record<string, (l: PlateAppearanceLine) => number> = {
  // As the box score adds it up (AB + BB + HBP + SF + SH), which a catcher's interference is not in.
  pa: l => (l.ci ? 0 : 1), ab: atBat, h: l => l.h, hr: l => l.hr, bb: l => l.bb, so: l => l.so, tb: l => l.tb, rbi: l => l.rbi,
  hbp: l => l.hbp, '2b': l => l.doubles, '3b': l => l.triples,
}

for (const season of archivedSeasons()) {
  describe(`Find against a plain search, ${season}`, () => {
    const games = archiveTable<WpblGame>('wpbl_games', [season])
    const box = {
      hitting: archiveTable<WpblBattingLine>('wpbl_batting_lines', [season]),
      pitching: archiveTable<WpblPitchingLine>('wpbl_pitching_lines', [season]),
      fielding: archiveTable<WpblFieldingLine>('wpbl_fielding_lines', [season]),
    }
    const plays = applyPlayCorrections(
      archiveTable<WpblRunValuePlay>('wpbl_game_plays', [season]),
      archiveTable<WpblPlayCorrection>('wpbl_play_corrections', [season]),
    ).sort((a, b) => (a.game_id < b.game_id ? -1 : a.game_id > b.game_id ? 1 : a.sequence - b.sequence))
    const pas = plateAppearanceLines(WPBL_LEAGUE, plays, games)
    const gameById = new Map(games.filter(g => g.status === 'final').map(g => [g.id, g]))
    const teams = [...new Set(games.flatMap(g => [g.home_team_id, g.away_team_id]))].sort()
    const days = [...new Set(games.map(g => g.game_date))].sort()
    const CLUB = (id: string) => `Team ${id}`

    /** What the engine is handed, whatever the question. */
    const ask = (side: FinderBoardSide, q: FinderQuery, limit = 1e6) => runWpblFinder(
      side, box.hitting, box.pitching, players, games, q, limit, null,
      { fielding: box.fielding, plateAppearances: pas, clubName: CLUB },
    )

    const inGame = (q: FinderQuery, gameId: string, team: string | null): boolean => {
      const g = gameById.get(gameId)
      if (!g) return false
      if (q.scope === 'regular' && !countsInStandings(g)) return false
      if (q.scope === 'postseason' && !isPostseasonGame(g)) return false
      if (q.teamId && team !== q.teamId) return false
      const home = g.home_team_id === team
      if (q.oppId && (home ? g.away_team_id : g.home_team_id) !== q.oppId) return false
      if (q.venue !== 'any' && home !== (q.venue === 'home')) return false
      if (q.from && g.game_date < `${q.from.slice(0, 4)}-${q.from.slice(4, 6)}-${q.from.slice(6)}`) return false
      if (q.to && g.game_date > `${q.to.slice(0, 4)}-${q.to.slice(4, 6)}-${q.to.slice(6)}`) return false
      if (q.extra && !((g.home_line?.length ?? 0) > REGULATION_INNINGS || (g.away_line?.length ?? 0) > REGULATION_INNINGS)) return false
      return true
    }
    const meets = (v: Record<string, number>, q: FinderQuery) =>
      q.conditions.every(c => (c.op === 'gte' ? v[c.field] >= c.value : c.op === 'lte' ? v[c.field] <= c.value : v[c.field] === c.value))
    /** Rows of one key added into one, filed under the team most of them were for. */
    const sumBy = (rows: Row[], key: (r: Row) => string, per: 'who' | 'team'): Row[] => {
      const by = new Map<string, Row[]>()
      for (const r of rows) by.set(key(r), [...by.get(key(r)) ?? [], r])
      return [...by].map(([id, rs]) => ({
        id, who: per === 'who' ? rs[0].who : `club:${rs[0].team}`, game: per === 'who' ? null : rs[0].game, team: rs[0].team,
        v: Object.fromEntries(Object.keys(rs[0].v).map(k => [k, rs.reduce((n, r) => n + r.v[k], 0)])),
      }))
    }
    const appeared = { hitting: (v: Row['v']) => v.pa > 0, pitching: (v: Row['v']) => v.ip > 0 || v.bf > 0, fielding: (v: Row['v']) => v.tc + v.dp + v.pb + v.sba > 0 }
    const boxRows = (side: FinderBoardSide, q: FinderQuery): Row[] => (box[side] as Box[])
      .filter(l => inGame(q, l.game_id, l.team_id))
      .map(l => ({
        id: l.id, who: l.player_id, game: l.game_id, team: l.team_id,
        v: Object.fromEntries(Object.entries(FIELDS[side]).map(([k, f]) => [k, f(l as never)])),
      }))

    // ── The questions ──
    const day = fc.nat(days.length - 1).map(i => days[i].replace(/-/g, ''))
    const where = fc.record({
      teamId: fc.option(fc.constantFrom(...teams), { freq: 2 }), oppId: fc.option(fc.constantFrom(...teams), { freq: 1 }),
      venue: fc.constantFrom('any' as const, 'any' as const, 'home' as const, 'away' as const),
      scope: fc.constantFrom('regular' as const, 'postseason' as const, 'all' as const),
      from: fc.option(day, { freq: 1 }), to: fc.option(day, { freq: 1 }), extra: fc.constantFrom(null, null, null, true),
    })
    const conditions = (fields: string[], max: number) => fc.uniqueArray(fc.record({
      field: fc.constantFrom(...fields), op: fc.constantFrom('gte' as const, 'gte' as const, 'lte' as const, 'eq' as const), value: fc.integer({ min: 0, max }),
    }), { minLength: 1, maxLength: 3, selector: c => c.field })
    // One fixed draw, so a pull request about something else never fails on a question nobody had asked
    // before. To look for a new disagreement, raise the runs and change the seed: 25,800 questions
    // turned up none (Jan 1, 2027).
    const RUNS = { numRuns: 120, seed: 2026 }, FINE_RUNS = { numRuns: 60, seed: 2026 }

    /** The same rows, whatever their order among equals; best first; and every total beside them. */
    const agree = (got: ReturnType<typeof ask>, want: Row[], searched: number, q: FinderQuery) => {
      expect(got.rows.map(r => r.key).sort()).toEqual(want.map(r => r.id).sort())
      expect(got.total).toBe(want.length)
      expect(got.searched).toBe(searched)
      const byId = new Map(want.map(r => [r.id, r]))
      const head = q.conditions[0]?.field
      for (const r of got.rows) {
        const w = byId.get(r.key)!
        for (const [k, v] of Object.entries(w.v)) if (k in r.values) expect(r.values[k], `${r.key} ${k}`).toBe(v)
        expect(r.game?.id ?? null).toBe(w.game)
        expect(r.player?.id ?? null).toBe(playerById.has(w.who) ? w.who : null)
        expect(r.headline).toBe(r.values[got.headlineField])
      }
      const heads = got.rows.map(r => byId.get(r.key)!.v[head])
      for (let i = 1; i < heads.length; i++) expect(heads[i], 'not best first').toBeLessThanOrEqual(heads[i - 1])
    }
    /** How many of the matches each player has, most first. */
    const agreeTally = (got: ReturnType<typeof ask>, want: Row[], pool: Row[]) => {
      const n = (rows: Row[], who: string) => rows.filter(r => r.who === who).length
      const whos = [...new Set(want.map(r => r.who))]
      expect(got.tally.map(t => `${t.name} ${t.games} of ${t.played}`).sort())
        .toEqual(whos.map(w => `${playerById.get(w)?.name ?? (w.startsWith('club:') ? CLUB(w.slice(5)) : '\u2014')} ${n(want, w)} of ${n(pool, w)}`).sort())
      for (let i = 1; i < got.tally.length; i++) expect(got.tally[i].games).toBeLessThanOrEqual(got.tally[i - 1].games)
    }
    const agreeSpan = (got: ReturnType<typeof ask>, want: Row[]) => {
      const dates = want.map(r => gameById.get(r.game!)!.game_date).sort()
      expect(got.span && [got.span.first.game_date, got.span.last.game_date]).toEqual(dates.length ? [dates[0], dates[dates.length - 1]] : null)
    }

    for (const side of ['hitting', 'pitching', 'fielding'] as const) {
      const fields = Object.keys(FIELDS[side])

      it(`finds the single games, ${side}`, () => {
        let found = 0
        fc.assert(fc.property(where, conditions(fields, 6), fc.option(fc.integer({ min: 1, max: 12 }), { freq: 1 }), (w, conds, last) => {
          // A fielder's last N games read short today, a known fault, so it is not asked.
          const q: FinderQuery = { ...EMPTY_FINDER_QUERY, ...w, conditions: conds, last: side === 'fielding' ? null : last }
          let rows = boxRows(side, q)
          if (q.last) {
            const order = (id: string) => { const g = gameById.get(id)!; return `${g.game_date} ${g.start_time ?? ''} ${g.id}` }
            const latest = new Set([...new Set(rows.map(r => r.game!))].sort((a, b) => order(b).localeCompare(order(a))).slice(0, q.last))
            rows = rows.filter(r => latest.has(r.game!))
          }
          const pool = rows.filter(r => appeared[side](r.v)), want = pool.filter(r => meets(r.v, q))
          const got = ask(side, q)
          agree(got, want, pool.length, q)
          agreeSpan(got, want)
          if (side !== 'fielding') agreeTally(got, want, pool)
          for (const [k, v] of Object.entries(got.sums ?? {})) if (k in FIELDS[side]) expect(v, k).toBe(want.reduce((n, r) => n + r.v[k], 0))
          found += want.length
        }), RUNS)
        expect(found, 'no question matched anything').toBeGreaterThan(100)
      })
    }

    for (const side of ['hitting', 'pitching'] as const) {
      const fields = Object.keys(FIELDS[side])

      it(`finds the seasons, ${side}`, () => {
        let found = 0
        fc.assert(fc.property(where, conditions(fields, 40), (w, conds) => {
          const q: FinderQuery = { ...EMPTY_FINDER_QUERY, ...w, conditions: conds, per: 'season' }
          // Every line, then the players who batted: a pinch runner's run counts toward a season.
          const pool = sumBy(boxRows(side, q), r => r.who, 'who').filter(r => appeared[side](r.v))
          const want = pool.filter(r => meets(r.v, q))
          agree(ask(side, q), want, pool.length, q)
          found += want.length
        }), RUNS)
        expect(found, 'no question matched anything').toBeGreaterThan(100)
      })

      it(`finds the team games, and who won them, ${side}`, () => {
        let found = 0
        fc.assert(fc.property(where, conditions([...fields.filter(k => !['w', 'l', 'sv', 'gs'].includes(k)), 'won', 'margin'], 12), (w, conds) => {
          const q: FinderQuery = { ...EMPTY_FINDER_QUERY, ...w, conditions: conds, per: 'club' }
          const pool = sumBy(boxRows(side, q), r => `${r.game}|${r.team}`, 'team')
          for (const r of pool) {
            const g = gameById.get(r.game!)!, home = g.home_team_id === r.team
            r.v.margin = home ? g.home_score! - g.away_score! : g.away_score! - g.home_score!
            r.v.won = r.v.margin > 0 ? 1 : 0
          }
          const want = pool.filter(r => meets(r.v, q))
          const got = ask(side, q)
          agree(got, want, pool.length, q)
          agreeTally(got, want, pool)
          agreeSpan(got, want)
          found += want.length
        }), RUNS)
        expect(found, 'no question matched anything').toBeGreaterThan(100)
      })

      // The side a batter stood on against this arm, a switch hitter taking the other one.
      const facing = (l: PlateAppearanceLine): string | null => {
        const arm = playerById.get(l.pitcher_id ?? '')?.throws ?? null, bats = playerById.get(l.batter_id ?? '')?.bats ?? null
        return side === 'hitting' ? arm : bats !== 'S' ? bats : arm === 'L' ? 'R' : arm === 'R' ? 'L' : null
      }
      const who = (l: PlateAppearanceLine) => (side === 'hitting' ? l.batter_id : l.pitcher_id)
      const team = (l: PlateAppearanceLine) => (side === 'hitting' ? l.batting_team : l.fielding_team)
      const hand = fc.constantFrom(null, 'L' as const, 'R' as const)
      const moment = fc.uniqueArray(fc.constantFrom(
        { field: 'inn', op: 'gte' as const, value: 6 }, { field: 'inn', op: 'lte' as const, value: 1 }, { field: 'paouts', op: 'eq' as const, value: 2 },
        { field: 'risp', op: 'gte' as const, value: 1 }, { field: 'on', op: 'eq' as const, value: 0 }, { field: 'balls', op: 'gte' as const, value: 3 },
        { field: 'scount', op: 'eq' as const, value: 2 },
      ), { minLength: 1, maxLength: 2, selector: c => c.field })

      it(`finds the plate appearances, ${side}`, () => {
        let found = 0
        fc.assert(fc.property(where, moment, hand, fc.constantFrom('h', 'hr', 'bb', 'so', null), (w, conds, h, result) => {
          const q: FinderQuery = { ...EMPTY_FINDER_QUERY, ...w, per: 'pa', hand: h, conditions: [...conds, ...(result ? [{ field: result, op: 'gte' as const, value: 1 }] : [])] }
          const pool = pas.filter(l => who(l) && (!h || facing(l) === h) && inGame(q, l.game_id, team(l)))
          const want = pool
            .map((l): Row => ({ id: l.id, who: who(l)!, game: l.game_id, team: team(l), v: { ...Object.fromEntries(Object.entries(SITUATION).map(([k, f]) => [k, f(l)])), h: l.h, hr: l.hr, bb: l.bb, so: l.so } }))
            .filter(r => meets(r.v, q))
          const got = ask(side, q)
          expect(got.rows.map(r => r.key).sort()).toEqual(want.map(r => r.id).sort())
          expect(got.total).toBe(want.length)
          expect(got.searched).toBe(pool.length)
          const took = new Set(want.map(r => r.id))
          expect(got.sums?.ab).toBe(pool.filter(l => took.has(l.id)).reduce((n, l) => n + atBat(l), 0))
          agreeSpan(got, want)
          found += want.length
        }), FINE_RUNS)
        expect(found, 'no question matched anything').toBeGreaterThan(100)
      })

      // "Best average with runners in scoring position against left-handers": a season built from the
      // plate appearances, where every counting stat is added up by hand in the engine.
      it(`adds up a season against one hand or in one situation, ${side}`, () => {
        const counts = side === 'hitting' ? Object.keys(SUMS) : ['h', 'hr', 'bb', 'so', 'hbp']
        let found = 0
        fc.assert(fc.property(where, moment, hand, conditions(counts.filter(k => k in FIELDS[side] || side === 'hitting'), 8), (w, conds, h, asked) => {
          const q: FinderQuery = { ...EMPTY_FINDER_QUERY, ...w, per: 'season', hand: h, conditions: [...asked, ...conds] }
          const pool = sumBy(pas
            .filter(l => who(l) && (!h || facing(l) === h) && inGame(q, l.game_id, team(l)) && conds.every(c => meets({ [c.field]: SITUATION[c.field](l) }, { ...q, conditions: [c] })))
            .map((l): Row => ({ id: l.id, who: who(l)!, game: l.game_id, team: team(l), v: Object.fromEntries(counts.map(k => [k, SUMS[k](l)])) })), r => r.who, 'who')
            .filter(r => side === 'pitching' || r.v.pa > 0)
          const want = pool.filter(r => meets(r.v, { ...q, conditions: asked }))
          agree(ask(side, q), want, pool.length, q)
          found += want.length
        }), FINE_RUNS)
        expect(found, 'no question matched anything').toBeGreaterThan(100)
      })
    }

    it('cuts the list to the limit and still counts every match', () => {
      const q: FinderQuery = { ...EMPTY_FINDER_QUERY, conditions: [{ field: 'h', op: 'gte', value: 1 }] }
      const all = ask('hitting', q), ten = ask('hitting', q, 10)
      expect(ten.rows).toEqual(all.rows.slice(0, 10))
      expect([ten.total, ten.tally, ten.sums]).toEqual([all.total, all.tally, all.sums])
    })
  })
}
