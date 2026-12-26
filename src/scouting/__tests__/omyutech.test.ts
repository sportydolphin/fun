import { describe, expect, it } from 'vitest'
import {
  heldOf, isoBirthday, japanJoinQuestions, japanPeople, japanRows, kanjiKey, levelOf, teamPlayers,
  type HubPerson, type JapanCup, type JapanPlayer, type OmyuStatRow, type OmyuTeam,
} from '../omyutech'

// Made-up players only.

const CUP: JapanCup = { cupId: '1', event: 'Test Championship 2026', season: 2026 }
const LEAGUE: JapanCup = { cupId: '2', event: 'Test League 2025', season: 2025, league: true }

const bat = (playerId: number, playerName: string, s: Record<string, number>): OmyuStatRow => ({ playerId, playerName, ...s })
const pit = (playerId: number, playerName: string, inning: number, fraction: number, s: Record<string, number> = {}): OmyuStatRow =>
  ({ playerId, playerName, pitchInning: inning, pitchInningfraction: fraction, ...s })

function team(cup: JapanCup, batStats: OmyuStatRow[], pitchStats: OmyuStatRow[], persons: OmyuTeam['persons']['players'] = []): OmyuTeam {
  return { cup, teamId: '9', teamName: 'テスト', category: '高校硬式・女子・東京', stats: { batStats, pitchStats }, persons: { players: persons } }
}

describe('teamPlayers', () => {
  it('reads doubles from dobNum and hit by pitch from dbNum, and checks the team row', () => {
    const t = team(CUP, [
      bat(1, '青木 花', { gameNum: 2, paNum: 6, atbatNum: 4, hitsNum: 2, dobNum: 1, dbNum: 1, bbNum: 1, tbNum: 3 }),
      bat(-1, 'チーム', { paNum: 6, atbatNum: 4, hitsNum: 2, dobNum: 1, dbNum: 1, bbNum: 1 }),
    ], [], [{ id: 1, name: '青木 花', birthday: '2008年05月04日', defensePosition: 'Catcher', bHand: 'L', pHand: 'R' }])
    const { players, problems } = teamPlayers(t)
    expect(problems).toEqual([])
    expect(players[0].batting).toMatchObject({ g: 2, pa: 6, ab: 4, h: 2, doubles: 1, hbp: 1, bb: 1 })
    expect(players[0].bio).toEqual({ position: 'C', bats: 'L', throws: 'R', birth_date: '2008-05-04' })
    expect(players[0].level).toBe('High school')
  })

  it('takes a pitcher\'s first row as the total, checks their games against it, and gives a pitcher\'s at-bats too', () => {
    const t = team(CUP,
      [bat(2, '石井 月', { paNum: 2, atbatNum: 2 }), bat(-1, 'チーム', { paNum: 2, atbatNum: 2 })],
      [pit(2, '石井 月', 4, 1, { batterNum: 18, earnedRuns: 2 }), pit(2, '10/10 vs A', 3, 0, { batterNum: 12 }), pit(2, '10/11 vs B', 1, 1, { batterNum: 6 }),
        pit(-1, 'チーム', 4, 1, { batterNum: 18, earnedRuns: 2 })])
    const { players, problems } = teamPlayers(t)
    expect(problems).toEqual([])
    expect(players).toHaveLength(1)
    expect(players[0].pitching).toMatchObject({ outs: 13, bf: 18, er: 2 })
    expect(players[0].batting).toMatchObject({ pa: 2 })
  })

  it('reports what does not add up rather than hiding it', () => {
    const t = team(CUP, [bat(1, '青木 花', { paNum: 5, atbatNum: 3, tbNum: 0 }), bat(-1, 'チーム', { paNum: 6, atbatNum: 3 })], [])
    expect(teamPlayers(t).problems).toEqual([
      '1 テスト: 青木 花 has 5 plate appearances and 3 in parts',
      '1 テスト: batting pa adds to 5, the team row says 6',
    ])
  })
})

describe('helpers', () => {
  it('reads birthdays, levels and spacing', () => {
    expect(isoBirthday('2008年5月4日')).toBe('2008-05-04')
    expect(isoBirthday('')).toBeNull()
    expect(levelOf('大学硬式・女子・大阪')).toBe('University')
    expect(levelOf('社会人硬式・女子・東京')).toBe('Adult')
    expect(kanjiKey('青木 花')).toBe(kanjiKey('青木花'))
  })
})

const player = (cup: JapanCup, playerId: number, name: string, birth: string | null, extra: Partial<JapanPlayer['bio']> = {}): JapanPlayer => ({
  cup, playerId, name, team: 'テスト', level: 'Adult', bio: { position: 'P', bats: 'R', throws: 'R', birth_date: birth, ...extra },
  batting: { pa: 3, ab: 3 }, pitching: null,
})

describe('japanPeople', () => {
  it('is one person per kanji name and birthday across cups', () => {
    const ps = japanPeople([player(CUP, 1, '青木 花', '2001-02-03'), player(LEAGUE, 7, '青木花', '2001-02-03'), player(LEAGUE, 8, '青木 花', '1995-01-01')])
    expect(ps.map(p => [p.id, p.players.length])).toEqual([['omyu:19950101-青木花', 1], ['omyu:20010203-青木花', 2]])
  })
  it('lets a player with no birthday join the only person of the name, and stops when there are two', () => {
    expect(japanPeople([player(CUP, 1, '青木 花', '2001-02-03'), player(LEAGUE, 7, '青木 花', null)])).toHaveLength(1)
    expect(() => japanPeople([player(CUP, 1, '青木 花', '2001-02-03'), player(CUP, 2, '青木 花', '1995-01-01'), player(LEAGUE, 7, '青木 花', null)])).toThrow(/no birthday/)
  })
})

const hub = (id: string, birth: string | null, year: number | null, extra: Partial<HubPerson> = {}): HubPerson =>
  ({ id, name: 'Hana Aoki', wpbl_player_id: id.startsWith('wpbl:') ? id.slice(5) : null, birth_year: year, birth_date: birth, bats: null, throws: null, ...extra })

describe('joins', () => {
  const people = japanPeople([player(CUP, 1, '青木 花', '2001-02-03'), player(CUP, 2, '石井 月', '2001-09-09', { throws: 'L' })])

  it('asks about a WPBL player only for the same birthday, and anyone else by year and hands', () => {
    const qs = japanJoinQuestions(people, [hub('wpbl:x', '2001-02-03', 2001), hub('wbsc:jpn-a', null, 2001, { throws: 'R' })], [])
    expect(qs.map(q => [q.hub_id, q.candidates.map(c => c.omyu_id)])).toEqual([
      ['wpbl:x', ['omyu:20010203-青木花']],
      ['wbsc:jpn-a', ['omyu:20010203-青木花']],
    ])
    expect(qs[0].candidates[0].same_day).toBe(true)
  })

  it('holds a same-birthday WPBL candidate until answered, and keeps the answer while it is a candidate', () => {
    const qs = japanJoinQuestions(people, [hub('wpbl:x', '2001-02-03', 2001)], [])
    expect([...heldOf(qs)]).toEqual(['omyu:20010203-青木花'])
    const answered = japanJoinQuestions(people, [hub('wpbl:x', '2001-02-03', 2001)], [{ ...qs[0], answer: 'omyu:20010203-青木花' }])
    expect(answered[0].answer).toBe('omyu:20010203-青木花')
    expect(heldOf(answered).size).toBe(0)
  })

  it('loads every person under their own id, matched or not', () => {
    const rows = japanRows(people)
    expect(rows.people.map(p => p.id)).toEqual(people.map(p => p.id))
    expect(new Set(rows.lines.map(l => l.person_id))).toEqual(new Set(people.map(p => p.id)))
  })

  it('joins every spelling of a known player from abroad to the person the hub holds', () => {
    const joins = [{ names: ['annaohara', 'oharaanna'], birth_date: '1995-01-02', hub_id: 'wpbl:x', name: "Anna O'Hara", country: 'AUS' }]
    const abroad = japanPeople([
      player(CUP, 1, 'Anna O Hara', '1995-01-02'),
      player(LEAGUE, 2, 'O＇Hara Anna', null),
      player({ ...CUP, cupId: '3' }, 3, 'O’Hara Anna', '1999-09-09'),
    ])
    const rows = japanRows(abroad, joins)
    expect(rows.known).toEqual([{ id: 'wpbl:x', name: "Anna O'Hara", country: 'AUS', wpbl_player_id: 'x' }])
    expect(rows.lines.filter(l => l.person_id === 'wpbl:x')).toHaveLength(2)
    // Another birthday is another player, and their country is unknown rather than Japan.
    expect(rows.people).toEqual([expect.objectContaining({ name: 'O’Hara Anna', country: null })])
    expect(rows.bios).toHaveLength(1)
    // A WBSC person takes the birthday; a WPBL player's bio is the league's own.
    const wbsc = japanRows(abroad, [{ ...joins[0], hub_id: 'wbsc:x' }])
    expect(wbsc.known).toEqual([expect.objectContaining({ id: 'wbsc:x', wpbl_player_id: null })])
    expect(wbsc.bios).toContainEqual(expect.objectContaining({ id: 'wbsc:x', birth_date: '1995-01-02' }))
    expect(() => japanRows(japanPeople([player(CUP, 1, 'Anna O Hara', '1995-01-02'), player(CUP, 2, 'O＇Hara Anna', '1995-01-02')]), joins)).toThrow(/two players/)
  })

  it('never offers a player from abroad as a player from Japan', () => {
    const abroad = japanPeople([player(CUP, 1, 'Anna O Hara', '2001-02-03')])
    expect(japanJoinQuestions(abroad, [hub('wbsc:jpn-a', null, 2001)], [])).toEqual([])
  })

  it('asks again after "none" only when someone new turns up', () => {
    const first = japanJoinQuestions(people.slice(0, 1), [hub('wbsc:jpn-a', null, 2001)], [])
    const none = [{ ...first[0], answer: 'none' }]
    expect(japanJoinQuestions(people.slice(0, 1), [hub('wbsc:jpn-a', null, 2001)], none)[0].answer).toBe('none')
    expect(japanJoinQuestions(people, [hub('wbsc:jpn-a', null, 2001)], none)[0].answer).toBeNull()
  })

  it('labels a league line with the team\'s level', () => {
    const rows = japanRows(japanPeople([player(LEAGUE, 1, '青木 花', '2001-02-03')]))
    expect(rows.lines[0]).toMatchObject({ source: 'japan', event_key: 'omyu-2', level: 'League (adult)', event: 'Test League 2025' })
  })
})
