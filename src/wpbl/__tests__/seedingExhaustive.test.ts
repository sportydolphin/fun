import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { computeStandings } from '../api'
import { bestReachableSeed, bracketIsSet, clinchedSeeds, finishesAhead, seedingRace, type WpblSeedRow } from '../derive/seeding'
import type { WpblGame, WpblTeam } from '../types'

// "Clinched" checked the long way: a small season with a few games left is finished in every way it
// can be, the standings are read off each finish, and no claim the seeding code made beforehand may
// be wrong in any of them. A hand-picked race only tests the races somebody thought of.

const IDS = ['SF', 'LA', 'NY', 'BOS'] as const
const TEAMS = IDS.map((id, i) => ({
  id, city: id, name: id, abbr: id, color: null, color_secondary: null,
  logo_url: null, sort_order: i, api_id: null, created_at: '',
})) as unknown as WpblTeam[]

let seq = 0
const game = (home: string, away: string, hs: number | null, as: number | null): WpblGame => ({
  id: `g${seq++}`, game_date: '2026-08-01', start_time: '6:30 PM', home_team_id: home, away_team_id: away,
  venue: null, status: hs == null ? 'scheduled' : 'final', home_score: hs, away_score: as, innings: 7, notes: null,
  created_at: '', updated_at: '', game_type: 'regular', counts_in_standings: true,
})

// The league's shape: every team plays every round, so every team plays the same number of games.
const ROUNDS = [[['SF', 'LA'], ['NY', 'BOS']], [['SF', 'NY'], ['LA', 'BOS']], [['SF', 'BOS'], ['LA', 'NY']]] as const
const season = fc.record({
  rounds: fc.array(fc.nat(2), { minLength: 2, maxLength: 8 }),
  results: fc.array(fc.tuple(fc.boolean(), fc.constantFrom(1, 6)), { minLength: 16, maxLength: 16 }),
  /** Games still to play, off the end of the schedule. */
  toPlay: fc.integer({ min: 0, max: 4 }),
}).map(({ rounds, results, toPlay }) => {
  const all = rounds.flatMap(r => ROUNDS[r] as readonly (readonly [string, string])[])
  const cut = Math.max(0, all.length - toPlay)
  return {
    done: all.slice(0, cut).map(([h, a], i) => { const [home, by] = results[i]; return game(h, a, home ? 2 + by : 2, home ? 2 : 2 + by) }),
    left: all.slice(cut),
  }
})

/** Every way the games left can go: either side winning, by a run or by a rout. */
function* finishes(done: WpblGame[], left: (readonly [string, string])[]): Generator<WpblGame[]> {
  for (let n = 0; n < 4 ** left.length; n++) {
    yield [...done, ...left.map(([h, a], i) => {
      const way = Math.floor(n / 4 ** i) % 4, by = way & 1 ? 9 : 1
      return way & 2 ? game(h, a, 1, 1 + by) : game(h, a, 1 + by, 1)
    })]
  }
}

// One fixed draw, so an unrelated pull request never fails on it. 6,000 more held (Jan 1, 2027).
const RUNS = { numRuns: 300, seed: 2026 }

const race = (done: WpblGame[], left: (readonly [string, string])[]) => {
  const games = [...done, ...left.map(([h, a]) => game(h, a, null, null))]
  return { games, seeds: seedingRace(computeStandings(TEAMS, games), games) }
}
/** The final order, or null where three or more teams finish level. The standings break a tie two
 *  teams at a time, so three level can beat each other in a circle and have no one order to check a
 *  claim against: a hole in the standings themselves (Jan 1, 2027), not in the claims. */
const order = (games: WpblGame[]) => {
  const rows = computeStandings(TEAMS, games)
  return rows.some(r => rows.filter(o => o.pct === r.pct).length > 2) ? null : rows.map(r => r.team.id)
}

describe('the seeding claims, against every way the season can finish', () => {
  it('never puts a team outside the range of seeds it was given', () => {
    fc.assert(fc.property(season, ({ done, left }) => {
      const { seeds, games } = race(done, left)
      for (const end of finishes(done, left)) {
        const final = order(end)
        if (!final) continue
        for (const s of seeds) {
          const at = final.indexOf(s.team.id) + 1
          expect(at).toBeLessThanOrEqual(s.worstPossible)
          expect(at).toBeGreaterThanOrEqual(bestReachableSeed(seeds, games, s.team.id))
        }
      }
    }), RUNS)
  })

  it('never calls one team ahead of another that can still pass it', () => {
    fc.assert(fc.property(season, ({ done, left }) => {
      const { seeds, games } = race(done, left)
      const sure: [WpblSeedRow, WpblSeedRow][] = []
      for (const a of seeds) for (const b of seeds) if (a !== b && finishesAhead(a, b, games)) sure.push([a, b])
      for (const end of finishes(done, left)) {
        const final = order(end)
        if (!final) continue
        for (const [a, b] of sure) expect(final.indexOf(a.team.id)).toBeLessThan(final.indexOf(b.team.id))
      }
    }), RUNS)
  })

  it('never clinches a seed that can still move, and settles the bracket only when nothing can', () => {
    fc.assert(fc.property(season, ({ done, left }) => {
      const { seeds, games } = race(done, left)
      const clinched = clinchedSeeds(seeds, games), set = bracketIsSet(seeds)
      for (const end of finishes(done, left)) {
        const final = order(end)
        if (!final) continue
        for (const [id, seed] of clinched) expect(final.indexOf(id) + 1).toBe(seed)
        if (set) expect(final).toEqual(seeds.map(s => s.team.id))
      }
    }), RUNS)
  })
})
