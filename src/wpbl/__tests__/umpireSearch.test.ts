import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { WpblGame, WpblGameDetails, WpblPlayer, WpblRunValuePlay, WpblTeam } from '../types'

// The search box's umpire answers (Dec 7, 2026): the board's figures for "biggest strike zone", and
// an umpire typed by name. A name has no words of its own, so the reader must not fetch anything
// for text that cannot be one, nor for a player's whole name.

let n = 0
const play = (game: string, seq: string, team: string): WpblRunValuePlay => ({
  game_id: game, sequence: n++, inning: 1, half: team === 'LA' ? 'top' : 'bottom', team_id: team,
  batter_id: `b${n % 5}`, batter_name: null, pitcher_id: team === 'LA' ? 'pNY' : 'pLA', pitcher_name: null,
  outs: 0, first_base: null, second_base: null, third_base: null, event_type: 'field_out', runs_scored: 0,
  narrative: '', pitch_sequence: seq,
} as WpblRunValuePlay)
const ids = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6']
const games = ids.map((id, i) => ({
  id, game_date: `2026-07-0${i + 1}`, status: 'final', home_team_id: 'NY', away_team_id: 'LA', home_score: 3, away_score: 2,
  game_type: 'R', counts_in_standings: true,
})) as unknown as WpblGame[]
// Bea Wide calls the first take a strike; the other two call it a ball.
const plays = ids.flatMap(g => Array.from({ length: 40 }, (_, i) => play(g, g === 'g1' || g === 'g2' ? 'KBX' : 'BKX', i % 2 ? 'LA' : 'NY')))
const crew = (game_id: string, home: string): WpblGameDetails => ({
  game_id, ump_home: home, ump_first: 'Dee Base', ump_second: null, ump_third: null, umpire_crew: [home, 'Dee Base'],
} as unknown as WpblGameDetails)
const details = [crew('g1', 'Bea Wide'), crew('g2', 'Bea Wide'), crew('g3', 'Ann Even'), crew('g4', 'Ann Even'), crew('g5', 'Cal Tight'), crew('g6', 'Cal Tight')]

// Located calls: Bea Wide calls two strikes a foot and a half off the plate in each game; the rest
// call every pitch right. Each is the first pitch of one of the game's plays, for the batting team.
const called = ids.flatMap(g => Array.from({ length: 10 }, (_, i) => ({
  game_id: g, batter_id: 'b1', code: i < 5 ? 'K' : 'B',
  side: i < 5 ? ((g === 'g1' || g === 'g2') && i < 2 ? 1.5 : 0) : 2.5, height: 2.5,
  play_sequence: plays.filter(p => p.game_id === g)[i].sequence, pitch_index: 1,
})))

const reads = { details: 0 }
vi.mock('../api', () => ({
  fetchWpblAllGameDetails: async () => { reads.details++; return details },
  fetchWpblAllRunValuePlays: async () => plays,
  fetchWpblAllLines: async () => ({ batting: [], pitching: [] }),
  fetchWpblVideos: async () => [],
  fetchWpblVideoTags: async () => new Map(),
  fetchWpblCalledPitches: async () => called,
  fetchWpblAllPlayers: async () => [],
}))
vi.mock('../api/plays', () => ({ fetchWpblPlayLog: async () => plays }))

const { umpireNameRows, wpblMoreAnswers } = await import('../searchMoreAnswers')
const teams = [{ id: 'NY', abbr: 'NY', name: 'Heights' }, { id: 'LA', abbr: 'LA', name: 'Queens' }] as WpblTeam[]
const players = [{ id: 'p1', name: 'Kelsie Whitmore' }] as WpblPlayer[]
const ctx = { games, players, teams }

beforeEach(() => { reads.details = 0 })

describe('an umpire typed by name', () => {
  it('answers the whole name with the season line', async () => {
    const rows = await umpireNameRows('Bea Wide', ctx)
    expect(rows).toHaveLength(1)
    expect(rows[0].title).toBe('Bea Wide')
    expect(rows[0].detail).toMatch(/^80\.0% correct · \+\d+\.\d strikes above expected · 2 G · 2026 · 2 games worked$/)
    expect(rows[0].href).toBe('/wpbl/stats?board=umpires')
  })

  it('takes a surname beside the word umpire, and finds a base umpire with no plate line', async () => {
    expect((await umpireNameRows('umpire tight', ctx)).map(r => r.title)).toEqual(['Cal Tight'])
    const base = await umpireNameRows('Dee Base', ctx)
    expect(base[0].detail).toBe('6 games worked')
  })

  it('reads nothing for a surname alone, a player, or text that is not a name', async () => {
    expect(await umpireNameRows('Tight', ctx)).toEqual([])
    expect(await umpireNameRows('Kelsie Whitmore', ctx)).toEqual([])
    expect(await umpireNameRows('hr leaders 2026', ctx)).toEqual([])
    expect(reads.details).toBe(0)
  })
})

describe('the zone questions', () => {
  it('ranks the biggest and smallest zones off the board', async () => {
    const big = (await wpblMoreAnswers('biggest strike zone', ctx)).find(g => g.label === 'Umpires')!
    expect(big.rows[0].title).toBe('Bea Wide')
    const small = (await wpblMoreAnswers('smallest strike zone', ctx)).find(g => g.label === 'Umpires')!
    expect(small.rows[0].title).not.toBe('Bea Wide')
    const both = (await wpblMoreAnswers('umpire scorecards', ctx)).find(g => g.label === 'Umpires')!
    expect(both.rows.map(r => r.title)).toEqual(['Biggest strike zone, 2026', 'Smallest strike zone, 2026'])
    expect(both.rows[0].detail).toMatch(/^Bea Wide · \+/)
  })

  it('gives a team the season net of the league', async () => {
    const team = (await wpblMoreAnswers('Queens strike zone', ctx)).find(g => g.label === 'Umpires')
    expect(team?.rows[0].title).toBe('Queens strike zone, 2026')
    expect(team?.rows[0].detail).toMatch(/^Net runs /)
  })
})

describe('graded calls', () => {
  it('names the most and fewest correct, from the located calls', async () => {
    const groups = await wpblMoreAnswers('most accurate umpire', ctx)
    const rows = groups.find(g => g.label === 'Umpires')?.rows ?? []
    expect(rows.map(r => r.title)).toEqual(['Ann Even', 'Cal Tight', 'Bea Wide'])
    expect(rows[2].detail).toBe('80.0% correct · 4 strikes outside · 0 balls inside · 2 G · 2026')
    const both = (await wpblMoreAnswers('missed calls', ctx)).find(g => g.label === 'Umpires')?.rows ?? []
    expect(both.map(r => r.title)).toEqual(['Most correct calls, 2026', 'Fewest correct calls, 2026'])
  })
})
