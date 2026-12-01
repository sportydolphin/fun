import { describe, expect, it } from 'vitest'
import { digestWeek, missMatchers, missShape, weekLabel, type MissDigestData, type WeekMiss } from '../lib/searchMissDigest'
import { readsNow } from '../searchMissReads'

const VOCAB = { players: ['Kelsie Whitmore', 'Ayami Sato', 'José Ramírez'], teams: ['Boston', 'Hunters', 'BOS', 'New York', 'Heights', 'NY'] }
const M = missMatchers(VOCAB)

const miss = (q: string, week: string, over: Partial<WeekMiss> = {}): WeekMiss => ({
  week, section: 'wpbl', q, events: 1, browsers: 1, last_at: `${week}T12:00:00Z`, first_at: `${week}T12:00:00Z`, ...over,
})

describe('missShape', () => {
  it('slots names, surnames, teams, years and numbers, and keeps the rest as typed', () => {
    expect(missShape('Whitmore first hr', M)).toBe('[player] first hr')
    expect(missShape('kelsie whitmore first hr', M)).toBe('[player] first hr')
    expect(missShape("Sato's first hr", M)).toBe('[player] first hr')
    expect(missShape('jose ramirez 2026', M)).toBe('[player] [year]')
    expect(missShape('new york runs per game', M)).toBe('[team] runs per game')
    expect(missShape('hunters 3rd inning runs', M)).toBe('[team] [number] inning runs')
    expect(missShape('PA/IP leaders', M)).toBe('pa/ip leaders')
  })

  it('never takes a stat word for a surname', () => {
    const m = missMatchers({ players: ['Jane Hit', 'Ann Most'], teams: [] })
    expect(missShape('most hit games', m)).toBe('most hit games')
  })
})

describe('digestWeek', () => {
  const data: MissDigestData = {
    excluded_browsers: 0,
    weeks: ['2026-11-30', '2026-11-23'],
    misses: [
      miss('whitmore first hr', '2026-11-30', { browsers: 2 }),
      miss('sato first hr', '2026-11-30'),
      miss('triple play', '2026-11-30'),
      miss('inside the park home run', '2026-11-30', { first_at: '2026-10-14T12:00:00Z' }),
      miss('sato first hr', '2026-11-23'),
    ],
  }

  it('groups phrasings by shape, biggest first, with the phrasings behind each', () => {
    const g = digestWeek(data, '2026-11-30', VOCAB)
    expect(g.map(x => [x.shape, x.browsers])).toEqual([
      ['[player] first hr', 3], ['inside the park home run', 1], ['triple play', 1],
    ])
    expect(g[0].phrasings.map(p => p.q)).toEqual(['whitmore first hr', 'sato first hr'])
  })

  it('marks a shape new only when no earlier week, in or before the window, missed it', () => {
    const g = new Map(digestWeek(data, '2026-11-30', VOCAB).map(x => [x.shape, x.isNew]))
    expect(g.get('[player] first hr')).toBe(false)
    expect(g.get('inside the park home run')).toBe(false)
    expect(g.get('triple play')).toBe(true)
  })
})

it('folds text still being typed into the phrasing it became', () => {
  const week = '2026-11-23'
  const g = digestWeek({ excluded_browsers: 0, weeks: [week], misses: [miss('can', week), miss('cana', week), miss('canada', week), miss('cat', week)] }, week, VOCAB)
  expect(g.map(x => [x.shape, x.browsers, x.phrasings.length])).toEqual([['canada', 3, 3], ['cat', 1, 1]])
})

describe('weekLabel', () => {
  it('names the week, across a month too', () => {
    expect(weekLabel('2026-11-23')).toBe('Nov 23–29')
    expect(weekLabel('2026-11-30')).toBe('Nov 30–Dec 6')
  })
})

describe('readsNow', () => {
  it('knows a question the readers answer from one they do not', () => {
    expect(readsNow('wpbl', 'most walks in a game', [])).toBe(true)
    expect(readsNow('wpbl', 'qwerty zxcv', [])).toBe(false)
  })
})
