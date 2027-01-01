import { describe, it, expect } from 'vitest'
import { computeStandings } from '../api'
import { clinchedSeeds, seedingRace } from '../derive/seeding'
import { breakTie } from '../derive/tiebreak'
import type { WpblGame, WpblTeam } from '../types'

const IDS = ['SF', 'LA', 'NY', 'BOS']
const team = (id: string, i: number): WpblTeam => ({
  id, city: id, name: id, abbr: id, color: null, color_secondary: null, logo_url: null, sort_order: i, api_id: null, created_at: '',
} as unknown as WpblTeam)
const shuffles = (ids: string[]): string[][] => ids.length < 2 ? [ids] : ids.flatMap(x => shuffles(ids.filter(y => y !== x)).map(r => [x, ...r]))

let seq = 0
const won = (w: string, l: string, n = 1, by = 1): WpblGame[] => Array.from({ length: n }, () => ({
  id: `g${seq++}`, game_date: '2026-08-01', start_time: '6:30 PM', home_team_id: w, away_team_id: l, venue: null, status: 'final',
  home_score: 1 + by, away_score: 1, innings: 7, notes: null, created_at: '', updated_at: '', game_type: 'regular', counts_in_standings: true,
}))
const toPlay = (h: string, a: string): WpblGame => ({ ...won(h, a)[0], status: 'scheduled', home_score: null, away_score: null })
const order = (games: WpblGame[], ids = IDS) => computeStandings(ids.map(team), games).map(r => r.team.id)

describe('teams level on percentage', () => {
  it('settles two on head to head, whatever the run differential', () => {
    // New York over Los Angeles for second in 2026: 8-7 each, the series 3-2.
    const games = [...won('NY', 'LA', 3), ...won('LA', 'NY', 2, 9), ...won('LA', 'BOS', 1, 9), ...won('SF', 'LA', 0)]
    expect(order(games, ['LA', 'NY']).indexOf('NY')).toBe(0)
  })

  // +4, -3 and -1: San Francisco first on that, then Los Angeles on beating New York.
  it('places the first of three in a circle on run differential, in any order the teams arrive', () => {
    const games = [...won('SF', 'LA', 1, 5), ...won('LA', 'NY', 1, 2), ...won('NY', 'SF', 1, 1)]
    for (const ids of shuffles(['SF', 'LA', 'NY'])) expect(order(games, ids)).toEqual(['SF', 'LA', 'NY'])
  })

  it('puts the best combined record first, then starts again with the rest', () => {
    // Among the three: SF 4-2, LA 3-3, NY 2-4. With SF placed, LA and NY go on their own series, 1-2.
    const wins: Record<string, number> = { 'SF|LA': 1, 'LA|SF': 2, 'SF|NY': 3, 'NY|SF': 0, 'LA|NY': 1, 'NY|LA': 2 }
    for (const ids of shuffles(['SF', 'LA', 'NY'])) expect(breakTie(ids, (w, l) => wins[`${w}|${l}`] ?? 0, () => 0)).toEqual(['SF', 'NY', 'LA'])
  })

  it('calls no seed clinched that a third team drawing level would move', () => {
    // SF and BOS are done and level, and SF lead BOS. If New York draw level too, the three go round in
    // a circle and run differential, which is Boston's, settles it.
    const games = [...won('SF', 'BOS', 2), ...won('BOS', 'SF'), ...won('BOS', 'NY', 2, 9), ...won('NY', 'SF', 2), ...won('NY', 'BOS'), ...won('SF', 'NY'), toPlay('LA', 'NY')]
    const seeds = seedingRace(computeStandings(IDS.map(team), games), games), claimed = clinchedSeeds(seeds, games)
    const ends = [order([...games.slice(0, -1), ...won('LA', 'NY')]), order([...games.slice(0, -1), ...won('NY', 'LA')])]
    for (const [id, seed] of claimed) for (const end of ends) expect(end.indexOf(id) + 1).toBe(seed)
  })
})
