// Two players on one stat, and a list of players past a figure (Dec 3, 2026): read by the parser,
// answered from the stats board's own pool and columns.

import { describe, expect, it } from 'vitest'
import { parseListAsk, parseStatCompare } from '../league/finderParse'
import { listSuggestions, playerQuestionRows } from '../finderSearch'
import { WPBL_FINDER_CLUBS } from '../wpbl/finderLink'
import { buildWpblBoard, wpblCompareAnswer, wpblComparePeers, wpblListAnswer, type WpblLines } from '../wpbl/searchAnswers'
import type { WpblBattingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblTeam } from '../wpbl/types'

describe('two players and a stat', () => {
  it('reads "or", or a word that compares, as a comparison', () => {
    expect(parseStatCompare('whitmore or sato more hr')).toMatchObject({ a: 'whitmore', b: 'sato', stat: { hitting: 'hr' }, order: 'more' })
    expect(parseStatCompare('who has more hr whitmore or sato')).toMatchObject({ a: 'whitmore', b: 'sato', order: 'more' })
    expect(parseStatCompare('benites or whitmore higher ops 2026')).toMatchObject({ season: 2026, stat: { hitting: 'ops' } })
    expect(parseStatCompare('sato or whitmore fewer walks')).toMatchObject({ order: 'fewer' })
  })

  it('leaves a batter against a pitcher, two names alone and two stats to their own readings', () => {
    expect(parseStatCompare('whitmore vs schroder hr')).toBeNull()
    expect(parseStatCompare('whitmore or sato')).toBeNull()
    expect(parseStatCompare('whitmore or sato hr rbi')).toBeNull()
  })

  it('still reads "vs" with a stat as the matchup', () => {
    const roster = [{ id: 'kw', name: 'Kelsie Whitmore', hits: true, pitches: true, lean: 'pitching' as const },
      { id: 'sc', name: 'Alli Schroder', hits: false, pitches: true }]
    expect(playerQuestionRows('wpbl', 'whitmore vs schroder hr', roster, id => id).some(r => r.matchup)).toBe(true)
  })
})

describe('players past a figure', () => {
  it('reads a team or a word for the players, the comparison, and the stat', () => {
    expect(parseListAsk('hunters players over .300', WPBL_FINDER_CLUBS)).toEqual({ teamId: 'BOS', side: 'hitting', field: 'avg', op: 'gt', value: '.300', noun: 'players', season: null })
    expect(parseListAsk('pitchers under 3.00 era', WPBL_FINDER_CLUBS)).toMatchObject({ teamId: null, side: 'pitching', field: 'era', op: 'lt' })
    expect(parseListAsk('queens hitters with 10+ hr', WPBL_FINDER_CLUBS)).toMatchObject({ teamId: 'LA', field: 'hr', op: 'gte', value: '10' })
    expect(parseListAsk('la queens players over .900 ops', WPBL_FINDER_CLUBS)).toMatchObject({ teamId: 'LA', field: 'ops' })
    expect(parseListAsk('firebells pitchers with at least 20 strikeouts', WPBL_FINDER_CLUBS)).toMatchObject({ side: 'pitching', field: 'so', op: 'gte' })
  })

  it('reads nothing without a team or players, with a name, or with no stat a bare figure can mean', () => {
    expect(parseListAsk('over .300', WPBL_FINDER_CLUBS)).toBeNull()
    expect(parseListAsk('whitmore over .300', WPBL_FINDER_CLUBS)).toBeNull()
    expect(parseListAsk('hunters players over 10', WPBL_FINDER_CLUBS)).toBeNull()
  })

  it('opens the board for the team, the passing rows first, and titles it as a label', () => {
    expect(listSuggestions('wpbl', 'hunters players over .300')[0]).toMatchObject({
      title: 'Hunters players, AVG > .300', href: '/wpbl/stats?board=players&side=hitting&sort=avg&dir=desc&team=bos',
    })
    expect(listSuggestions('wpbl', 'pitchers under 3.00 era')[0].href).toBe('/wpbl/stats?board=players&side=pitching&sort=era&dir=asc')
    expect(listSuggestions('mlb', 'hunters players over .300')).toEqual([])
  })
})

// ─── Answered from the board ────────────────────────────────────────────────

const teams = [{ id: 'BOS' }, { id: 'LA' }] as WpblTeam[]
const game = (id: string, game_date: string): WpblGame =>
  ({ id, game_date, status: 'final', home_team_id: 'BOS', away_team_id: 'LA', home_score: 1, away_score: 0, game_type: 'regular', counts_in_standings: true } as WpblGame)
const games = [game('g1', '2026-06-01'), game('g2', '2026-06-02')]
const player = (id: string, name: string, team_id: string) => ({ id, name, team_id } as WpblPlayer)
const players = [player('a', 'Ana Hunter', 'BOS'), player('b', 'Bea Hunter', 'BOS'), player('c', 'Cy Queen', 'LA'), player('d', 'Dee Bench', 'BOS')]
const bat = (player_id: string, game_id: string, o: Partial<WpblBattingLine>): WpblBattingLine => ({
  game_id, player_id, team_id: 'BOS', ab: 0, r: 0, h: 0, doubles: 0, triples: 0, hr: 0, rbi: 0, bb: 0, so: 0,
  hbp: 0, sb: 0, cs: 0, sf: 0, sh: 0, ibb: 0, gdp: 0, ...o,
} as WpblBattingLine)
const pit = (player_id: string, game_id: string, o: Partial<WpblPitchingLine>): WpblPitchingLine => ({
  game_id, player_id, team_id: 'BOS', outs: 0, h: 0, r: 0, er: 0, bb: 0, so: 0, hr: 0, ...o,
} as WpblPitchingLine)
const lines: WpblLines = {
  batting: [
    bat('a', 'g1', { ab: 4, h: 2, hr: 1 }), bat('a', 'g2', { ab: 4, h: 2, hr: 1 }),   // .500, 2 HR
    bat('b', 'g1', { ab: 4, h: 1 }), bat('b', 'g2', { ab: 4, h: 1 }),                   // .250
    // Her lines carry her own team: a team's ranking reads the team off the lines, as the board does.
    bat('c', 'g1', { ab: 4, h: 3, team_id: 'LA' }), bat('c', 'g2', { ab: 4, h: 2, team_id: 'LA' }), // .625, the other team
    bat('d', 'g1', { ab: 1, h: 1 }),                                                     // 1.000 under the bar
  ],
  pitching: [pit('b', 'g1', { outs: 9, hr: 3 })],
}
const fmtEra = (v: number | null) => (v == null ? '—' : v.toFixed(2))
const board = buildWpblBoard({ season: 2026, schedule: games, players, teams, lines, env: null, plays: null, fmtEra, eraBasis: 7 })

describe('the answers', () => {
  it('counts the team’s qualified pool past the figure, as the board prints it, and names who leads', () => {
    const ask = { side: 'hitting' as const, sort: 'avg', op: 'gt' as const, value: '.300', teamId: 'BOS', noun: 'players' }
    expect(wpblListAnswer(ask, players, board)).toBe('1 of 2 players · Ana Hunter leads with .500')
    expect(wpblListAnswer({ ...ask, value: '.600' }, players, board)).toBe('None of 2 players')
    expect(wpblListAnswer({ ...ask, teamId: null }, players, board)).toBe('2 of 3 players · Cy Queen leads with .625')
    expect(wpblListAnswer({ ...ask, op: 'lt' }, players, board)).toBe('1 of 2 players · Bea Hunter leads with .250')
  })

  it('compares two players on one side, never hits beside home runs allowed', () => {
    const hr = { columns: { hitting: 'hr', pitching: 'hr' }, lean: 'hitting' as const, season: null }
    expect(wpblCompareAnswer(players[1], players[0], hr, board, 'more')).toBe('Ana Hunter 2 HR · Bea Hunter 0 HR · 2026')
    expect(wpblCompareAnswer(players[0], players[1], hr, board, 'fewer')).toBe('Bea Hunter 0 HR · Ana Hunter 2 HR · 2026')
  })

  it('says in words a player with no line on the side, rather than a 0', () => {
    const era = { columns: { pitching: 'era' }, lean: 'pitching' as const, season: null }
    expect(wpblCompareAnswer(players[0], players[1], era, board)).toBe('Bea Hunter 0.00 ERA · Ana Hunter: no pitching line · 2026')
  })
})

// "Benites vs" (Dec 8, 2026): the players worth setting beside one name, not whoever the letters find.
describe('the players to compare with', () => {
  it('offers the qualified players nearest on the main figure, nearest first', () => {
    const got = wpblComparePeers(players[0], players, board)
    expect(got).toMatchObject({ side: 'hitting', self: '1.750 OPS' })
    expect(got!.peers.map(p => `${p.player.name} ${p.shown}`)).toEqual(['Cy Queen 1.250 OPS', 'Bea Hunter .500 OPS'])
  })

  it('matches a player on the side they played most, and leaves out the bar’s misses', () => {
    // Bea faced 9 batters and came up 8 times: a pitcher here, and the only qualified one.
    expect(wpblComparePeers(players[1], players, board)).toMatchObject({ side: 'pitching', peers: [] })
    // Dee is under the bar: never offered to anyone, though a name under it is still matched.
    expect(wpblComparePeers(players[0], players, board)!.peers.some(p => p.player.id === 'd')).toBe(false)
    expect(wpblComparePeers(players[3], players, board)!.peers.map(p => p.player.id)).toEqual(['a', 'c', 'b'])
  })
})
