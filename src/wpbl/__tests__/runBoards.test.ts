import { describe, it, expect } from 'vitest'
import { archivedSeasons, archiveTable, leagueTable } from './archive'
import type { WpblLogPlay } from '../api/plays'
import type { WpblPricedBallRow } from '../api/tracking'
import { ALL_COUNTS, countKey, countValues } from '../derive/countValue'
import { contactResult, EMPTY_XLINE, expectedStats, xRates, type XLine } from '../derive/expectedStats'
import { isPlateAppearance } from '../league'
import { wobaWeights } from '../derive/linearWeights'
import { fullCountSwing } from '../derive/pitchValue'
import { buildRunExpectancy, eventValues, playRunValues, runValueLeaders, stealEconomy, type RunValueGame } from '../derive/runExpectancy'
import { fitExpected } from '../derive/trackedSeason'
import { countBefore, strikeCosts } from '../derive/umpireCalls'
import { applyPlayCorrections, type WpblPlayCorrection } from '../playCorrections'
import { countsInStandings } from '../season'
import type { WpblBattingLine, WpblGame, WpblPlayer, WpblRunValuePlay } from '../types'

// The boards built on a season's run values: what each event is worth, whether stealing paid, what a
// missed strike call cost, and the expected line beside the real one. Each is a handful of sums, so
// each is held to the plays it was summed from.

const sum = (ns: number[]) => ns.reduce((n, x) => n + x, 0)

for (const season of archivedSeasons()) {
  const games = archiveTable<WpblGame>('wpbl_games', [season]).filter(g => g.status === 'final' && countsInStandings(g)) as RunValueGame[]
  const ids = new Set(games.map(g => g.id))
  const plays = applyPlayCorrections(
    archiveTable<WpblRunValuePlay>('wpbl_game_plays', [season]), archiveTable<WpblPlayCorrection>('wpbl_play_corrections', [season]),
  ).filter(p => ids.has(p.game_id)).sort((a, b) => (a.game_id < b.game_id ? -1 : a.game_id > b.game_id ? 1 : a.sequence - b.sequence))
  const values = playRunValues(plays, games, buildRunExpectancy(plays, games))

  describe(`what each event is worth, ${season}`, () => {
    it('averages the plays of each kind, most valuable first', () => {
      const rows = eventValues(values)
      expect(rows.length).toBeGreaterThan(8)
      for (const r of rows) {
        const own = values.filter(v => v.play.event_type === r.event)
        expect(r.n, r.event).toBe(own.length)
        expect(r.total, r.event).toBeCloseTo(sum(own.map(v => v.value)), 9)
        expect(r.per, r.event).toBeCloseTo(r.total / own.length, 9)
        expect(r.label.toLowerCase().replace(/[^a-z]/g, '').slice(0, 3)).toBe(r.event.replace(/_/g, '').slice(0, 3))
      }
      expect(rows.map(r => r.per)).toEqual(rows.map(r => r.per).sort((a, b) => b - a))
      // The order every run environment has: extra bases over singles over walks over outs.
      const per = (e: string) => rows.find(r => r.event === e)!.per
      expect(per('home_run')).toBeGreaterThan(per('double'))
      expect(per('double')).toBeGreaterThan(per('single'))
      expect(per('single')).toBeGreaterThan(per('walk'))
      expect(per('walk')).toBeGreaterThan(0)
      expect(per('strikeout')).toBeLessThan(0)
    })

    it('leaves out an event seen fewer times than the bar, and keeps one seen exactly that often', () => {
      const rarest = eventValues(values, 1).reduce((a, b) => (b.n < a.n ? b : a))
      expect(eventValues(values, rarest.n).some(r => r.event === rarest.event)).toBe(true)
      expect(eventValues(values, rarest.n + 1).some(r => r.event === rarest.event)).toBe(false)
    })

    it('breaks even on steals at the rate where the gains pay for the outs', () => {
      const s = stealEconomy(values), got = values.filter(v => v.play.event_type === 'stolen_base'), out = values.filter(v => v.play.event_type === 'caught_stealing')
      expect([s.steals, s.caught]).toEqual([got.length, out.length])
      expect(s.net).toBeCloseTo(sum([...got, ...out].map(v => v.value)), 9)
      expect(s.successRate).toBeCloseTo(got.length / (got.length + out.length), 9)
      expect(s.breakEven! * s.perSteal + (1 - s.breakEven!) * s.perCaught).toBeCloseTo(0, 9)
      // Running better than that gained runs, and worse lost them: the same fact said twice.
      expect(s.successRate! > s.breakEven!).toBe(s.net > 0)
      // Nobody caught, or nobody safe, is no break-even to report.
      for (const half of [got, out]) expect(stealEconomy(half).breakEven).toBeNull()
      expect(stealEconomy([])).toMatchObject({ steals: 0, caught: 0, net: 0, perSteal: 0, perCaught: 0, breakEven: null, successRate: null })
    })
  })

  describe(`the run value leaders, ${season}`, () => {
    const players = leagueTable<WpblPlayer>('wpbl_players')
    for (const side of ['hitting', 'pitching'] as const) {
      it(`adds up every ${side} line, best first, each with its biggest play`, () => {
        const sign = side === 'hitting' ? 1 : -1, rows = runValueLeaders(values, players, side)
        const idOf = (v: (typeof values)[number]) => (side === 'hitting' ? v.play.batter_id : v.play.pitcher_id)
        const box = archiveTable<WpblBattingLine>('wpbl_batting_lines', [season]).filter(l => ids.has(l.game_id))
        expect(rows.length).toBeGreaterThan(30)
        for (const r of rows) {
          expect(idOf(r.best!)).toBe(r.player!.id)
          const own = values.filter(v => idOf(v) === r.player!.id && isPlateAppearance(v.play))
          expect(r.pa, r.name).toBe(own.length)
          expect(r.value, r.name).toBeCloseTo(sign * sum(own.map(v => v.value)), 9)
          expect(Math.abs(r.best!.value), r.name).toBe(Math.max(...own.map(v => Math.abs(v.value))))
        }
        expect(rows.map(r => r.value)).toEqual(rows.map(r => r.value).sort((a, b) => b - a))
        const trips = sum(rows.map(r => r.pa)), boxed = sum(box.map(l => l.ab + l.bb + l.hbp + l.sf + l.sh))
        expect(Math.abs(trips / boxed - 1)).toBeLessThan(0.01)
      })
    }

    it('takes from the pitchers what it gives the hitters', () => {
      const total = (side: 'hitting' | 'pitching') => sum(runValueLeaders(values, players, side).map(r => r.value))
      expect(total('hitting') + total('pitching')).toBeCloseTo(0, 6)
    })
  })

  describe(`what a strike call cost, ${season}`, () => {
    it('is the ball-to-strike gap in every count, and always costs the batter', () => {
      const counts = countValues(values), costs = strikeCosts(values, counts)
      expect([...costs.keys()].sort()).toEqual(ALL_COUNTS.map(countKey).sort())
      for (const c of ALL_COUNTS) {
        expect(costs.get(countKey(c))).toBe(fullCountSwing(values, counts, c))
        expect(costs.get(countKey(c))!, countKey(c)).toBeGreaterThan(0)
      }
    })

    it('reads the count before each pitch of a sequence', () => {
      const before = (seq: string) => [...seq].map((_, i) => countKey(countBefore(seq, i + 1)))
      expect(before('BKFFBBBP')).toEqual(['0-0', '1-0', '1-1', '1-2', '1-2', '2-2', '3-2', '3-2'])
      expect(before('SKS')).toEqual(['0-0', '0-1', '0-2'])
    })
  })

  // The archive does not hold which reading belongs to which play, so each ball in play is given one:
  // steeper and softer for an out, harder for extra bases, missing for one in six. What is tested is
  // the adding up, which does not care whose reading it was.
  describe(`the expected line beside the real one, ${season}`, () => {
    const log = plays as unknown as WpblLogPlay[]
    const EXIT = { out: 62, single: 74, double: 80, triple: 82, hr: 90 }
    const balls = log.flatMap((p, i) => {
      const r = contactResult(p)
      return r && i % 6 ? [{ game_id: p.game_id, play_sequence: p.sequence, exit: EXIT[r] + ((i * 7) % 23) - 11, launch: ((i * 13) % 50) - 12 + (r === 'hr' ? 14 : 0) }] : []
    }) as unknown as WpblPricedBallRow[]
    const w = wobaWeights(values)!
    const fit = fitExpected(log, balls)!
    const x = expectedStats(log, fit.joined, fit.model, w, k => fit.index.get(k))
    const none = expectedStats(log, new Map(), fit.model, w)
    const KEYS = Object.keys(EMPTY_XLINE) as (keyof XLine)[]

    it('adds the batters up to the league, and the pitchers to the same', () => {
      for (const k of KEYS) {
        for (const side of [x.batting, x.pitching]) expect(sum([...side.values()].map(l => l[k])), k).toBeCloseTo(x.league[k], 6)
      }
      expect(x.league.bip).toBe(x.balls.length)
      expect(x.league.bip).toBeGreaterThan(800)
    })

    it('has the real half of the line as the box score has it', () => {
      const box = archiveTable<WpblBattingLine>('wpbl_batting_lines', [season]).filter(l => ids.has(l.game_id))
      let off = 0
      for (const [id, l] of x.batting) {
        const own = box.filter(b => b.player_id === id)
        // The log and the box score are a play apart here and there (`pairBoards.test.ts`).
        for (const d of [l.h - sum(own.map(b => b.h)), l.reach - sum(own.map(b => b.bb - (b.ibb ?? 0) + b.hbp))]) { expect(Math.abs(d), id).toBeLessThanOrEqual(1); off += Math.abs(d) }
        expect(Math.abs(l.tb - sum(own.map(b => b.tb))), id).toBeLessThanOrEqual(1)
      }
      expect(off).toBeLessThanOrEqual(3)
    })

    it('is each tracked ball\'s price plus what happened on the rest', () => {
      const priced = new Set(x.balls.map(b => `${b.game_id}:${b.sequence}`))
      const rest = log.filter(p => p.batter_id && contactResult(p) && !priced.has(`${p.game_id}:${p.sequence}`))
      const TB = { out: 0, single: 1, double: 2, triple: 3, hr: 4 }
      for (const [id, l] of x.batting) {
        const own = x.balls.filter(b => b.batter_id === id), left = rest.filter(p => p.batter_id === id).map(p => contactResult(p)!)
        expect(l.bip, id).toBe(own.length)
        expect(l.xh, id).toBeCloseTo(sum(own.map(b => b.xba)) + left.filter(r => r !== 'out').length, 6)
        expect(l.xtb, id).toBeCloseTo(sum(own.map(b => b.xslg)) + sum(left.map(r => TB[r])), 6)
      }
      for (const b of x.balls) {
        expect(b.xba).toBeGreaterThanOrEqual(0)
        expect(b.xba).toBeLessThanOrEqual(1)
        // A hit is one base at least and four at most, and its wOBA weighs them in between.
        expect(b.xslg).toBeGreaterThanOrEqual(b.xba - 1e-9)
        expect(b.xslg).toBeLessThanOrEqual(4 * b.xba + 1e-9)
        expect(b.xwoba).toBeGreaterThanOrEqual(w.single * x.scale * b.xba - 1e-9)
        expect(b.xwoba).toBeLessThanOrEqual(w.hr * x.scale * b.xba + 1e-9)
      }
    })

    it('prices a league of its own balls at close to what the league did', () => {
      const l = x.league
      expect(Math.abs(l.xh / l.h - 1)).toBeLessThan(0.05)
      expect(Math.abs(l.xtb / l.tb - 1)).toBeLessThan(0.06)
      const r = xRates(l, x.scale)
      // wOBA is stretched to read like the league's on-base rate.
      expect(r.woba!).toBeCloseTo((l.h + l.reach) / l.wDen, 2)
      expect([r.ba, r.slg, r.xba, r.xslg]).toEqual([l.h / l.ab, l.tb / l.ab, l.xh / l.ab, l.xtb / l.ab])
      expect(xRates(EMPTY_XLINE, 1)).toEqual({ ba: null, xba: null, slg: null, xslg: null, woba: null, xwoba: null })
    })

    it('expects exactly what happened where nothing was tracked', () => {
      for (const l of [none.league, ...none.batting.values()]) {
        expect([l.xh, l.xtb, l.bip]).toEqual([l.h, l.tb, 0])
        expect(l.xwNum).toBeCloseTo(l.wNum, 9)
      }
      expect(none.league.xhr).toBe(log.filter(p => contactResult(p) === 'hr').length)
    })
  })
}
