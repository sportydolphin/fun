import { describe, expect, it } from 'vitest'
import { ageIn, battingOf, era, ERA_INNINGS, lineSummary, obp, pitchingOf, rate3, slg, summarize, toCsv, type ScoutLine, type ScoutPerson } from '../lines'
import { worldCupRows } from '../worldCupLoad'
import { filterRows, sortRows, HITTER_COLUMNS, PITCHER_COLUMNS } from '../table'
import { deviceOf } from '../device'
import { ERA_BASIS_CANONICAL } from '../../wpbl/stats'

const person = (id: string, name: string, extra: Partial<ScoutPerson> = {}): ScoutPerson => ({
  id, name, country: 'CAN', wpbl_player_id: null, bats: null, throws: null, position: null, birth_date: null, birth_year: null, rostered: false, ...extra,
})
const line = (person_id: string, season: number, source: string, batting: ScoutLine['batting'], pitching: ScoutLine['pitching'] = null): ScoutLine => ({
  person_id, source, event_key: `${source}-${season}`, season, event: 'E', team: 'CAN', level: 'National team', batting, pitching, url: null,
})

describe('battingOf', () => {
  it('counts plate appearances when the source leaves them out, as the WPBL seasons do', () => {
    const b = battingOf({ batting: { ab: 10, h: 4, bb: 2, hbp: 1, sf: 1, sh: 1, doubles: 1 } })!
    expect(b.pa).toBe(15)
    expect(b.d).toBe(1)
  })
  it('keeps the source plate appearances when it gives them', () => {
    expect(battingOf({ batting: { pa: 20, ab: 10 } })!.pa).toBe(20)
  })
  it('counts the parts when the source gives fewer plate appearances than they add up to', () => {
    // WBSC's 2018 World Cup has a line of 2 PA and 3 AB.
    expect(battingOf({ batting: { pa: 2, ab: 3 } })!.pa).toBe(3)
  })
  it('is null for a line with no plate appearance: a pitcher who never batted is not a hitter', () => {
    expect(battingOf({ batting: { g: 3, ab: 0 } })).toBeNull()
    expect(battingOf({ batting: null })).toBeNull()
  })
  it('reads only numbers, so a nested object in the source never lands in a sum', () => {
    expect(battingOf({ batting: { ab: 4, h: 'x', mix: { n: 9 } } })!.h).toBe(0)
  })
})

describe('rates', () => {
  it('OBP leaves sacrifice bunts out of the denominator, SLG counts bases', () => {
    const b = battingOf({ batting: { ab: 78, h: 32, doubles: 10, triples: 8, hr: 2, bb: 13, hbp: 1, sf: 0, sh: 3 } })!
    expect(rate3(slg(b))).toBe('.821')
    expect(rate3(obp(b))).toBe('.500')
  })
  it("ERA is on the WPBL's basis, never a literal of its own", () => {
    expect(ERA_INNINGS).toBe(ERA_BASIS_CANONICAL)
  })
  it('ERA is per 7 innings whatever the source printed', () => {
    // 16 earned runs in 44 innings: 3.27 per 9 on the source's page, 2.55 per 7 here.
    expect(era(pitchingOf({ pitching: { outs: 132, er: 16 } })!)!.toFixed(2)).toBe('2.55')
  })
  it('prints rates over 1 with their leading digit', () => {
    expect(rate3(1.1049)).toBe('1.105')
    expect(rate3(null)).toBe('—')
  })
})

describe('ageIn', () => {
  it('is the age on June 1 of the season', () => {
    expect(ageIn('2006-10-16', 2027)).toBe(20)
    expect(ageIn('2006-06-01', 2027)).toBe(21)
    expect(ageIn('2006-06-02', 2027)).toBe(20)
    expect(ageIn(null, 2027)).toBeNull()
  })
})

describe('summarize', () => {
  it('adds every line in every source and keeps the span of years', () => {
    const [s] = summarize([person('wpbl:a', 'A')], [
      line('wpbl:a', 2018, 'wbsc', { pa: 10, ab: 8, h: 3 }),
      line('wpbl:a', 2026, 'wpbl', { ab: 20, h: 8, bb: 2 }),
    ])
    expect(s.batting!.pa).toBe(32)
    expect(s.batting!.h).toBe(11)
    expect([s.first, s.last]).toEqual([2018, 2026])
    expect(s.sources).toEqual(['wbsc', 'wpbl'])
  })
  it('leaves out a person with no lines at all', () => {
    expect(summarize([person('wbsc:x', 'X')], [])).toEqual([])
  })
})

describe('lineSummary', () => {
  it('sums every line into one batting and one pitching line, and leaves out a side with no time', () => {
    const lines = [
      line('a', 2025, 'japan', { pa: 4, ab: 4, h: 2 }),
      line('a', 2026, 'japan', { pa: 6, ab: 4, h: 1, bb: 2 }, { outs: 7, er: 1 }),
    ]
    expect(lineSummary(lines)).toEqual({ bat: '10 PA, .375/.500/.375', pit: '2.1 IP, 3.00 ERA' })
    expect(lineSummary([line('b', 2026, 'japan', null, { outs: 3, er: 0 })])).toEqual({ bat: null, pit: '1.0 IP, 0.00 ERA' })
  })
})

describe('worldCupRows', () => {
  const ev = (event_key: string, year: number, team_id = 'USA') => ({ event_key, event: event_key, year, team_id, batting: { pa: 4 }, pitching: null })
  it('keys a WPBL player by their WPBL id, so league and World Cup lines hang from one person', () => {
    const { people, lines } = worldCupRows(
      [{ slug: 'jo-doe', name: 'Jo Doe', country: 'AUS', events: [ev('2024', 2024, 'AUS')] }],
      { 'u-1': { wpbl_name: 'Kim Lee', events: [ev('2018', 2018, 'CAN'), ev('2024', 2024, 'USA')] } },
    )
    expect(people).toEqual([
      { id: 'wbsc:jo-doe', name: 'Jo Doe', country: 'AUS', wpbl_player_id: null },
      { id: 'wpbl:u-1', name: 'Kim Lee', country: 'USA', wpbl_player_id: 'u-1' },
    ])
    expect(lines.map(l => [l.person_id, l.event_key, l.level])).toEqual([
      ['wbsc:jo-doe', '2024', 'National team'], ['wpbl:u-1', '2018', 'National team'], ['wpbl:u-1', '2024', 'National team'],
    ])
  })
  it('refuses two lines for one event rather than dropping one', () => {
    expect(() => worldCupRows([{ slug: 'a', name: 'A', country: null, events: [ev('2024', 2024), ev('2024', 2024)] }], {})).toThrow(/two lines/)
  })
})

describe('the prospects table', () => {
  const rows = summarize(
    [person('wbsc:a', 'Ana Ruiz', { country: 'MEX' }), person('wbsc:b', 'Bea Söderberg'), person('wbsc:c', 'Cy Old')],
    [
      line('wbsc:a', 2026, 'wbsc', { pa: 20, ab: 18, h: 9 }),
      line('wbsc:b', 2024, 'wbsc', { pa: 30, ab: 25, h: 5 }, { outs: 30, er: 2, bf: 40, so: 10 }),
      line('wbsc:c', 2008, 'wbsc', { pa: 40, ab: 40, h: 20 }),
    ],
  )
  const base = { role: 'hitters' as const, query: '', source: 'all', since: 2004, min: 0 }
  it('filters by year, sample and role', () => {
    expect(filterRows(rows, { ...base, since: 2023 }).map(s => s.person.id)).toEqual(['wbsc:a', 'wbsc:b'])
    expect(filterRows(rows, { ...base, min: 25 }).map(s => s.person.id)).toEqual(['wbsc:b', 'wbsc:c'])
    expect(filterRows(rows, { ...base, role: 'pitchers' }).map(s => s.person.id)).toEqual(['wbsc:b'])
  })
  it('searches names without accents, and countries by name', () => {
    expect(filterRows(rows, { ...base, query: 'soder' }).map(s => s.person.id)).toEqual(['wbsc:b'])
    expect(filterRows(rows, { ...base, query: 'mexico' }).map(s => s.person.id)).toEqual(['wbsc:a'])
  })
  it('sorts best first, and an ascending stat lowest first', () => {
    const ops = HITTER_COLUMNS.find(c => c.key === 'ops')!
    expect(sortRows(rows, ops, false).map(s => s.person.id)).toEqual(['wbsc:a', 'wbsc:c', 'wbsc:b'])
    const eraCol = PITCHER_COLUMNS.find(c => c.key === 'era')!
    expect(eraCol.asc).toBe(true)
  })
})

describe('toCsv', () => {
  it('quotes every field, so commas and quotes in a name survive', () => {
    expect(toCsv([['O\'Sullivan, "Claire"', 3, null]])).toBe('"O\'Sullivan, ""Claire""","3",""')
  })
})

describe('deviceOf', () => {
  it('names the browser and the system', () => {
    expect(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')).toBe('Safari on iPhone')
    expect(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('Edge on Windows')
    expect(deviceOf('curl/7.78.0')).toBe('curl')
    expect(deviceOf(null)).toBe('—')
  })
})

describe('the table layout', () => {
  it('draws country, sources and years under the name, and keeps them in the CSV', async () => {
    const { tableColumnsFor, columnsFor, metaLine } = await import('../table')
    const keys = tableColumnsFor('hitters').map(c => c.key)
    expect(keys).not.toContain('country')
    expect(keys[0]).toBe('age')
    expect(columnsFor('hitters').map(c => c.key)).toEqual(expect.arrayContaining(['country', 'sources', 'years']))
    const [s] = summarize([person('wbsc:a', 'A', { country: 'MEX' })], [
      line('wbsc:a', 2018, 'wbsc', { pa: 10, ab: 8, h: 3 }), line('wbsc:a', 2024, 'wbsc-americas', { pa: 5, ab: 5, h: 1 }),
    ])
    expect(metaLine(s)).toBe('Mexico · World Cup, Americas (WBSC) · 2018–2024')
  })

  it('names only the filters away from their defaults', async () => {
    const { activeFilters } = await import('../table')
    expect(activeFilters({ role: 'hitters', query: '', source: 'all', since: 2023, min: 20 }, false)).toEqual([])
    expect(activeFilters({ role: 'pitchers', query: ' ana ', source: 'japan', since: 2016, min: 5 }, true))
      .toEqual(['"ana"', 'Japan', 'Since 2016', 'Min 5 IP', '2027 rosters'])
  })
})
