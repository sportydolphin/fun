import { describe, expect, it } from 'vitest'
import {
  countryOfHometown, eventPlayers, eventRows, ipOuts, looseMatch, nameKey, rowName, splitByBirthYear, titleCase,
  type BoxRow, type Candidate, type EventFile, type EventPlayer, type EventSpec, type StatsRow,
} from '../wbscEvents'
import { ageOf } from '../lines'

// Made-up players only: the repository is public and WBSC has not cleared its data for it.

const SPEC: EventSpec = { host: 'example.org', key: 'cup-2025', source: 'wbsc-asia', level: 'National team' }
const VEN: EventSpec = { host: 'example.org', key: 'nac-2025', source: 'venezuela', level: 'National championship' }

const row = (playerid: number, teamid: number, first: string, last: string, stats: Record<string, unknown> = {}, dob = '2001'): BoxRow => ({
  playerid, teamid, firstname: first, lastname: last, spot: 1,
  player: { position: 'OF', dob, bats: 'R', throws: 'R' }, ...stats,
})

/** A game whose totals line is the rows' own sum, unless `totals` says otherwise. */
function game(id: number, home: [number, string], away: [number, string], rows: BoxRow[], totals?: Record<string, Record<string, unknown>>) {
  const box: Record<string, unknown> = {}
  const sums: Record<string, Record<string, unknown>> = {}
  for (const r of rows) {
    const t = String(r.teamid)
    const spots = (box[t] ??= {}) as Record<string, BoxRow[]>
    ;(spots[String(Object.keys(spots).length + 1)] ??= []).push(r)
    const s = (sums[t] ??= { ab: 0, h: 0, pitch_ip: '0.0' })
    s.ab = (s.ab as number) + ((r.ab as number) ?? 0)
    s.h = (s.h as number) + ((r.h as number) ?? 0)
    const outs = ipOuts(s.pitch_ip) + ipOuts(r.pitch_ip)
    s.pitch_ip = `${Math.floor(outs / 3)}.${outs % 3}`
  }
  box.totals = totals ?? sums
  return {
    gameData: { id, homeid: home[0], homelabel: home[1], homeioc: home[1].slice(0, 3).toUpperCase(), awayid: away[0], awaylabel: away[1], awayioc: away[1].slice(0, 3).toUpperCase() },
    boxScore: box,
  }
}

const file = (spec: EventSpec, games: EventFile['games'], stats: EventFile['stats'] = { batting: [], pitching: [] }): EventFile =>
  ({ spec, name: 'Test Cup', year: 2025, games, stats })

const statsRow = (team: number, id: number, s: Record<string, unknown>): StatsRow =>
  ({ link: `https://example.org/events/x/teams/${team}/players/${id}`, ...s })

describe('names', () => {
  it('reads WBSC\'s capitalized surnames as names', () => {
    expect(titleCase('DE LA CRUZ')).toBe('De La Cruz')
    expect(titleCase("O'NEIL-SMITH")).toBe("O'Neil-Smith")
    expect(rowName({ firstname: ' Aiko ', lastname: 'TANABE' })).toBe('Aiko Tanabe')
  })
  it('keys a name by its folded tokens in any order', () => {
    expect(nameKey('Aiko Tanabe')).toBe(nameKey('TANABE Aiko'))
    expect(nameKey('Lucía Peña')).toBe(nameKey('Lucia Pena'))
  })
  it('joins a shortened name only on the same first name and every other name in the longer', () => {
    expect(looseMatch('Lucia Pena', 'Lucia Andrea Pena Rojas')).toBe(true)
    expect(looseMatch('Lucia C Pena Rojas', 'Lucia Pena Rojas')).toBe(true)
    expect(looseMatch('Lucia Pena', 'Lucia Rojas')).toBe(false)
    expect(looseMatch('Lucia Pena', 'Andrea Pena')).toBe(false)
    expect(looseMatch('Lucia', 'Lucia Pena')).toBe(false)
  })
})

describe('eventPlayers', () => {
  it('sums each player over the event and counts innings as outs', () => {
    const f = file(SPEC, [
      game(1, [10, 'Alpha'], [20, 'Beta'], [
        row(100, 10, 'Aiko', 'TANABE', { pa: 4, ab: 3, h: 2, double: 1, bb: 1 }),
        row(200, 20, 'Mina', 'SOL', { pa: 0, spot: 0, pitch_ip: '4.2', pitch_bf: 20, pitch_er: 2, pitch_so: 5, pitch_gs: 1 }),
      ]),
      game(2, [10, 'Alpha'], [20, 'Beta'], [
        row(100, 10, 'Aiko', 'TANABE', { pa: 3, ab: 3, h: 1 }),
        row(200, 20, 'Mina', 'SOL', { pa: 0, spot: 0, pitch_ip: '2.1', pitch_bf: 9 }),
      ]),
    ])
    const { players, problems } = eventPlayers(f)
    expect(problems).toEqual([])
    const aiko = players.find(p => p.name === 'Aiko Tanabe')!
    expect(aiko.batting).toMatchObject({ g: 2, pa: 7, ab: 6, h: 3, doubles: 1, bb: 1 })
    expect(aiko.country).toBe('ALP')
    expect(aiko.bio).toEqual({ position: 'OF', bats: 'R', throws: 'R', birth_year: 2001 })
    const mina = players.find(p => p.name === 'Mina Sol')!
    expect(mina.batting).toBeNull()
    expect(mina.pitching).toMatchObject({ g: 2, gs: 1, outs: 21, bf: 29, er: 2, so: 5 })
  })

  it('refuses a box score whose rows do not add up to its totals line', () => {
    const f = file(SPEC, [game(1, [10, 'Alpha'], [20, 'Beta'], [row(100, 10, 'Aiko', 'TANABE', { ab: 3, h: 1 }), row(200, 20, 'Mina', 'SOL', { ab: 2 })],
      { 10: { ab: 4, h: 1 }, 20: { ab: 2 } })])
    expect(eventPlayers(f).problems).toEqual(['cup-2025 game 1 Alpha: ab adds to 3, totals say 4'])
  })

  it('refuses an event whose summed lines differ from WBSC\'s own totals', () => {
    const f = file(SPEC, [game(1, [10, 'Alpha'], [20, 'Beta'], [row(100, 10, 'Aiko', 'TANABE', { ab: 3, h: 1 }), row(200, 20, 'Mina', 'SOL', { ab: 2 })])],
      { batting: [statsRow(10, 100, { ab: 3, h: 2 }), statsRow(20, 999, { ab: 1 })], pitching: [] })
    expect(eventPlayers(f).problems).toEqual([
      'cup-2025 Aiko Tanabe: h 1, WBSC 2',
      'cup-2025: WBSC has batting for player 999, the box scores do not',
    ])
  })

  it('takes lines from WBSC\'s totals for an event flagged so, adding players only they hold', () => {
    const f = file({ ...SPEC, linesFromTotals: true }, [game(1, [10, 'Alpha'], [20, 'Beta'], [row(100, 10, 'Aiko', 'TANABE', { ab: 3, h: 1 }), row(200, 20, 'Mina', 'SOL', { ab: 2 })])],
      { batting: [statsRow(10, 100, { g: 2, ab: 7, h: 4, bb: 1 }), statsRow(30, 300, { g: 1, ab: 2, h: 1, teamcode: 'GAM', name: '<span class="lastname">RIVA</span><br><span class="firstname">Noa</span>' })], pitching: [] })
    const { players } = eventPlayers(f)
    expect(players.find(p => p.playerid === 100)!.batting).toMatchObject({ g: 2, ab: 7, h: 4, pa: 8 })
    expect(players.find(p => p.playerid === 100)!.bio.birth_year).toBe(2001)
    expect(players.find(p => p.playerid === 300)).toMatchObject({ name: 'Noa Riva', country: 'GAM', team: 'GAM' })
  })

  it('makes a domestic event\'s country the federation\'s and its team the state', () => {
    const f = file(VEN, [game(1, [10, 'Lara'], [20, 'Zulia'], [row(100, 10, 'Ana', 'MORA', { ab: 3 }), row(200, 20, 'Eva', 'LUZ', { ab: 3 })])])
    expect(eventPlayers(f).players.map(p => [p.country, p.team])).toEqual([['VEN', 'Lara'], ['VEN', 'Zulia']])
  })
})

const player = (name: string, key: string, year: number, birth: number | null, country = 'VEN', bat: Record<string, number> = { g: 1, pa: 3, ab: 3 }): EventPlayer => ({
  spec: { ...VEN, key }, event: key, year, playerid: Math.round(Math.random() * 1e6), name, country, team: 'Lara',
  bio: { position: 'C', bats: null, throws: 'R', birth_year: birth }, batting: bat, pitching: null,
})
const cand = (id: string, name: string, country = 'VEN', birth_year: number | null = null): Candidate => ({ id, name, country, wpbl_player_id: id.startsWith('wpbl:') ? id.slice(5) : null, birth_year })

describe('splitByBirthYear', () => {
  it('makes years more than two apart two people, and a nearer year a typo', () => {
    expect(splitByBirthYear([player('Ana Mora', 'a', 2022, 1982), player('Ana Mora', 'a', 2022, 2003)])).toHaveLength(2)
    expect(splitByBirthYear([player('Ana Mora', 'a', 2022, 2001), player('Ana Mora', 'b', 2023, 2000)])).toHaveLength(1)
  })
  it('stops when a player with no year could be either', () => {
    expect(() => splitByBirthYear([player('Ana Mora', 'a', 2022, 1982), player('Ana Mora', 'b', 2022, 2003), player('Ana Mora', 'c', 2023, null)])).toThrow(/no birth year/)
  })
})

describe('eventRows', () => {
  it('joins the same player across events and to a hub person, keeping the hub\'s id and name', () => {
    const rows = eventRows(
      [player('Ana Mora', 'a', 2023, 2001), player('ANA MORA', 'b', 2025, 2001), player('Eva Luz', 'a', 2023, 2004)],
      [cand('wbsc:ana-mora', 'Ana Mora')], new Set(['wbsc:ana-mora']),
    )
    expect(rows.matched).toEqual(['wbsc:ana-mora'])
    expect(rows.added).toEqual(['wbsc:ven-eva-luz'])
    expect(rows.lines.filter(l => l.person_id === 'wbsc:ana-mora').map(l => l.event_key)).toEqual(['b', 'a'])
    expect(rows.people.find(p => p.id === 'wbsc:ana-mora')!.name).toBe('Ana Mora')
    expect(rows.bios.find(b => b.id === 'wbsc:ven-eva-luz')).toEqual({ id: 'wbsc:ven-eva-luz', position: 'C', bats: null, throws: 'R', birth_year: 2004 })
  })

  it('never joins across countries, or to a hub person born years apart', () => {
    const rows = eventRows(
      [player('Ana Mora', 'a', 2023, 2001, 'CUB'), player('Eva Luz', 'a', 2023, 2004)],
      [cand('wbsc:ana-mora', 'Ana Mora', 'VEN'), cand('wpbl:1', 'Eva Luz', 'VEN', 1990)], new Set(),
    )
    expect(rows.matched).toEqual([])
    expect(rows.added.sort()).toEqual(['wbsc:cub-ana-mora', 'wbsc:ven-eva-luz'])
  })

  it('joins a shortened name to the one person it fits, and to nobody when it fits two', () => {
    const rows = eventRows(
      [player('Lucia Pena', 'a', 2022, 2002), player('Lucia Andrea Pena Rojas', 'b', 2025, 2002), player('Rosa Diaz', 'a', 2022, 1999)],
      [cand('wbsc:rosa-diaz-lima', 'Rosa Diaz Lima'), cand('wbsc:rosa-diaz-paz', 'Rosa Maria Diaz Paz')], new Set(),
    )
    expect(rows.loose).toEqual([{ name: 'Lucia Pena', to: 'Lucia Andrea Pena Rojas', id: 'wbsc:ven-lucia-andrea-pena-rojas' }])
    expect(rows.people.map(p => p.id).sort()).toEqual(['wbsc:ven-lucia-andrea-pena-rojas', 'wbsc:ven-rosa-diaz'])
    expect(rows.ambiguous).toHaveLength(1)
  })

  it('gives two people of one name their birth years in their ids', () => {
    const rows = eventRows([player('Ana Mora', 'a', 2022, 1982), player('Ana Mora', 'a', 2022, 2003)], [], new Set())
    expect(rows.added.sort()).toEqual(['wbsc:ven-ana-mora-1982', 'wbsc:ven-ana-mora-2003'])
  })

  it('never reuses an id the hub holds', () => {
    expect(eventRows([player('Ana Mora', 'a', 2022, 2001)], [], new Set(['wbsc:ven-ana-mora'])).added).toEqual(['wbsc:ven-ana-mora-2'])
  })
})

describe('countryOfHometown', () => {
  it('reads the country a WPBL hometown names, and the USA from a state', () => {
    expect(countryOfHometown('Barquisimeto, Venezuela')).toBe('VEN')
    expect(countryOfHometown('Hadong, South Korea')).toBe('KOR')
    expect(countryOfHometown('Oakville, Ontario, Canada')).toBe('CAN')
    expect(countryOfHometown('Austin, TX')).toBe('USA')
    expect(countryOfHometown('Portland, Oregon')).toBe('USA')
    expect(countryOfHometown('Somewhere')).toBeNull()
    expect(countryOfHometown(null)).toBeNull()
  })
})

describe('ageOf', () => {
  it('uses the birth date, and the year alone when that is all there is', () => {
    expect(ageOf({ birth_date: '2006-10-16', birth_year: null }, 2027)).toBe(20)
    expect(ageOf({ birth_date: null, birth_year: 2003 }, 2027)).toBe(24)
    expect(ageOf({ birth_date: null, birth_year: null }, 2027)).toBeNull()
  })
})
