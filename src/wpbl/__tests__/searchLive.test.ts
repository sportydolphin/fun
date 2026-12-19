import { describe, expect, it } from 'vitest'
import { playerDayAnswer, playerLiveNotes, playerTodayLines, slateGames } from '../searchLive'
import type { WpblBattingLine, WpblGame, WpblLiveState, WpblPitchingLine, WpblPlayer, WpblTeam } from '../types'

const team = (id: string, abbr: string) => ({ id, abbr, name: abbr, city: abbr }) as WpblTeam
const TEAMS = new Map([['sf', team('sf', 'SF')], ['ny', team('ny', 'NY')]])
const player = (id: string, name: string, team_id: string) => ({ id, name, team_id, active: true }) as WpblPlayer
const PLAYERS = [
  player('p1', 'Kelsie Whitmore', 'sf'), player('p2', 'Ayami Sato', 'sf'), player('p3', 'Val Perez', 'sf'),
  player('p4', 'Jaida Lee', 'ny'), player('p5', 'Remy Ortiz', 'ny'), player('p6', 'Bree Hall', 'ny'),
  player('p7', 'Nia Cole', 'ny'),
]

const state = (over: Partial<WpblLiveState> = {}): WpblLiveState => ({
  complete: false, inning: 6, half: 'bottom', batting_team_id: 'ny', outs: 1, balls: 1, strikes: 2,
  batter_name: 'Jaida Lee', pitcher_name: 'Ayami Sato', first_base: 'Bree Hall', second_base: '', third_base: '',
  bases_occupied: ['1'], bases_loaded: false, away_runs: 2, home_runs: 3, ...over,
})
const game = (over: Partial<WpblGame> = {}) => ({
  id: 'g1', game_date: '2027-06-01', start_time: '19:00', away_team_id: 'sf', home_team_id: 'ny', status: 'live',
  away_score: 2, home_score: 3, live_state: state(), away_line: [], home_line: [], ...over,
}) as WpblGame
const bat = (player_id: string, team_id: string, h: number, ab: number) => ({ game_id: 'g1', player_id, team_id, h, ab }) as WpblBattingLine
const pit = (player_id: string, team_id: string, pitches: number) => ({ game_id: 'g1', player_id, team_id, pitches, outs: 7, so: 3, er: 1 }) as WpblPitchingLine
const LINES = {
  batting: [bat('p1', 'sf', 1, 2), bat('p3', 'sf', 0, 0), bat('p4', 'ny', 2, 2), bat('p6', 'ny', 0, 2)],
  pitching: [pit('p2', 'sf', 74), pit('p5', 'ny', 51)],
}

describe('playerLiveNotes', () => {
  it('says where each player in a game under way is', () => {
    const notes = playerLiveNotes([game()], LINES, PLAYERS, TEAMS)
    expect(notes.get('p4')).toBe('At bat · Bottom 6, 1-2')
    expect(notes.get('p2')).toBe('Pitching · Bottom 6 · 74 pitches')
    expect(notes.get('p6')).toBe('On 1st · Bottom 6')
    expect(notes.get('p1')).toBe('Live · Bottom 6 · 1-for-2')
    expect(notes.get('p3')).toBe('Live · Bottom 6')
    expect(notes.get('p5')).toBe('Live · Bottom 6 · 51 pitches')
  })

  it('clamps a count that cannot exist, and names no batter between halves', () => {
    expect(playerLiveNotes([game({ live_state: state({ balls: 4, strikes: 3 }) })], LINES, PLAYERS, TEAMS).get('p4'))
      .toBe('At bat · Bottom 6, 3-2')
    // The feed's next half on the board with nothing in it: the sides are changing.
    const between = state({ half: 'top', inning: 7, batting_team_id: 'sf', outs: 0, balls: 0, strikes: 0, batter_name: 'Kelsie Whitmore', first_base: '', bases_occupied: [] })
    const notes = playerLiveNotes([game({ live_state: between })], LINES, PLAYERS, TEAMS)
    expect(notes.get('p1')).toMatch(/^Live · /)
    expect(notes.get('p5')).toMatch(/^Pitching · .* · 51 pitches$/)
  })

  it('has nothing to say about a game that is not under way', () => {
    expect(playerLiveNotes([game({ status: 'final', live_state: null })], LINES, PLAYERS, TEAMS).size).toBe(0)
  })
})

describe('playerDayAnswer', () => {
  const answer = (id: string, on: WpblGame[]) => playerDayAnswer(PLAYERS.find(p => p.id === id)!, on, LINES, TEAMS, 'today', () => '7:05 PM')
  it('reads the line from the box score, against the team on the line', () => {
    expect(answer('p1', [game()])).toBe('1-2 · at NY')
    expect(answer('p2', [game()])).toBe('2.1 IP, 3 K, 1 ER · at NY')
  })
  it('says when the game is, who did not play, and an off day', () => {
    expect(answer('p1', [game({ id: 'g2', status: 'scheduled', live_state: null })])).toBe('7:05 PM at NY')
    expect(answer('p7', [game({ status: 'final' })])).toBe('Did not play · vs SF')
    expect(answer('p1', [])).toBe('No game today')
  })
})

describe('playerTodayLines', () => {
  it('heads the card with the line so far, each side the player has one', () => {
    expect(playerTodayLines('p1', LINES).map(l => l.label)).toEqual(['Today hitting'])
    expect(playerTodayLines('p2', LINES)[0]).toMatchObject({ label: 'Today pitching', stats: expect.arrayContaining([{ label: 'IP', value: '2.1' }, { label: 'P', value: '74' }]) })
    expect(playerTodayLines('p7', LINES)).toEqual([])
  })
})

describe('slateGames', () => {
  // "last game" with no team found nothing in the winter (Dec 1, 2026): it is the latest day played.
  it('reads "last" as the latest day a game was played', () => {
    const season = [sched('2026-09-20', 'final'), sched('2026-09-22', 'final'), sched('2026-09-22', 'final'), sched('2027-05-29')]
    const out = slateGames(season, '2026-11-30', '2026-12-01', 'last')
    expect(out.games.map(g => g.game_date)).toEqual(['2026-09-22', '2026-09-22'])
    expect(out.note).toBeNull()
  })

  const sched = (date: string, status: WpblGame['status'] = 'final', start = '19:00') => game({ id: `${date}-${start}`, game_date: date, status, start_time: start, live_state: null })

  it('lists the day, a game under way first', () => {
    const out = slateGames([sched('2027-06-01', 'scheduled', '13:00'), sched('2027-06-01', 'live', '19:00'), sched('2027-06-02')], '2027-06-01', '2027-06-01', 'today')
    expect(out.note).toBeNull()
    expect(out.games.map(g => g.status)).toEqual(['live', 'scheduled'])
  })

  it('counts a game still under way past midnight as today\'s', () => {
    const late = slateGames([sched('2027-06-01', 'live')], '2027-06-02', '2027-06-02', 'today')
    expect(late.games).toHaveLength(1)
    expect(slateGames([sched('2027-06-01', 'live')], '2027-06-03', '2027-06-02', 'tomorrow').games).toHaveLength(0)
  })

  it('names the next games on an off day, and Opening Day before a new season', () => {
    const season = [sched('2027-06-01'), sched('2027-06-04', 'scheduled')]
    expect(slateGames(season, '2027-06-02', '2027-06-02', 'today').note).toEqual({ title: 'Next games', subtitle: 'Jun 4, 2027 · No games today' })
    const winter = [sched('2026-08-30'), sched('2027-05-29', 'scheduled')]
    expect(slateGames(winter, '2026-12-01', '2026-12-01', 'today').note).toEqual({ title: 'Opening Day', subtitle: 'May 29, 2027 · No games today' })
  })

  it('says the next season has no date yet when the schedule holds none', () => {
    expect(slateGames([sched('2026-08-30')], '2026-12-01', '2026-12-01', 'today').note)
      .toEqual({ title: 'Opening Day 2027', subtitle: 'Date not announced · No games today' })
    expect(slateGames([sched('2026-08-30')], '2026-11-30', '2026-12-01', 'yesterday').note)
      .toEqual({ title: 'No games', subtitle: 'Nov 30, 2026' })
  })

  it('names the game days either side of a typed date with none', () => {
    const season = [sched('2026-08-30'), sched('2026-09-02'), sched('2026-09-22')]
    expect(slateGames(season, '2026-08-30', '2026-12-01', 'date').games).toHaveLength(1)
    expect(slateGames(season, '2026-08-31', '2026-12-01', 'date').note)
      .toEqual({ title: 'No games', subtitle: 'Aug 31, 2026 · Previous Aug 30, 2026 · Next Sep 2, 2026' })
    expect(slateGames(season, '2026-12-01', '2026-12-05', 'date').note)
      .toEqual({ title: 'No games', subtitle: 'Dec 1, 2026 · Previous Sep 22, 2026' })
  })

  // "when does the season start" (Dec 6, 2026): the next season's first game, this season's while one
  // is under way, or the year with no date.
  it('answers when the season starts', () => {
    const opening = (games: WpblGame[], today: string) => slateGames(games, today, today, 'opening')
    expect(opening([sched('2026-08-30'), sched('2027-05-29', 'scheduled'), sched('2027-05-30', 'scheduled')], '2026-12-06').note)
      .toEqual({ title: 'Opening Day 2027', subtitle: 'May 29, 2027' })
    expect(opening([sched('2027-05-29'), sched('2027-06-04', 'scheduled')], '2027-06-01'))
      .toEqual({ games: [], note: { title: 'Opening Day 2027', subtitle: 'May 29, 2027' } })
    expect(opening([sched('2026-08-30')], '2026-12-06').note).toEqual({ title: 'Opening Day 2027', subtitle: 'Date not announced' })
  })
})
