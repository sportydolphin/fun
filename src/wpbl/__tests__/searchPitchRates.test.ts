import { describe, expect, it } from 'vitest'
import { parsePitchCountText, parsePitchRateText, pitchCountRows, pitchRateRows } from '../searchPitchRates'
import type { PitchBoard, PitchProfile } from '../derive/pitches'
import type { WpblPlayer } from '../types'

// The Nov 20, 2026 request: "best whiff rate" and the Pitches board's other rates reached nothing.
describe('parsePitchRateText', () => {
  const read = (t: string) => { const a = parsePitchRateText(t); return a && { key: a.def.key, side: a.side, end: a.end, who: a.who, season: a.season } }
  it('reads each rate, the side it leans to and the end asked for', () => {
    expect(read('best whiff rate')).toEqual({ key: 'whiffPct', side: 'pitching', end: 'good', who: null, season: null })
    expect(read('lowest whiff rate hitters')).toEqual({ key: 'whiffPct', side: 'hitting', end: 'low', who: null, season: null })
    expect(read('contact rate leaders 2026')).toEqual({ key: 'contactPct', side: 'hitting', end: 'good', who: null, season: 2026 })
    expect(read('swstr%')).toMatchObject({ key: 'swStrPct' })
    expect(read('first pitch strike rate')).toMatchObject({ key: 'firstStrikePct', side: 'pitching' })
    expect(read('p/pa')).toMatchObject({ key: 'pitchesPerPa', side: 'hitting' })
  })
  it("reads a player's name beside it", () => {
    expect(read("Whitmore's whiff rate")).toMatchObject({ key: 'whiffPct', who: 'whitmore' })
    expect(read('where does Sato rank in putaway rate')).toMatchObject({ key: 'putawayPct', who: 'sato' })
  })
  // "highest contact" led with Send feedback (search scorecard, Dec 1, 2026); "contact" alone is that action's.
  it('reads contact without "rate" beside another word', () => {
    expect(read('highest contact')).toMatchObject({ key: 'contactPct', side: 'hitting', end: 'high' })
    expect(read('whitmore contact')).toMatchObject({ key: 'contactPct', who: 'whitmore' })
  })
  it('leaves other questions alone', () => {
    for (const t of ['strike rate', 'strikeout rate', 'whitmore', 'most hr', 'contact']) expect(parsePitchRateText(t), t).toBeNull()
  })
})

describe('pitchRateRows', () => {
  const player = (id: string, name: string) => ({ id, name } as WpblPlayer)
  const prof = (p: WpblPlayer | null, whiffPct: number, pitches: number, swings: number): PitchProfile =>
    ({ player: p, name: p?.name ?? 'League', teamId: null, pitches, pa: 10, swings, whiffPct, swStrPct: whiffPct / 2 } as unknown as PitchProfile)
  const a = player('a', 'Kelsie Whitmore'), b = player('b', 'Ayami Sato'), c = player('c', 'Short Sample')
  const board = {
    gameCount: 1, pitches: 300, pa: 80, league: prof(null, 0.15, 300, 100),
    pitchers: [prof(a, 0.20, 100, 40), prof(b, 0.30, 120, 45), prof(c, 0.50, 5, 2)], batters: [],
  } as unknown as PitchBoard
  const mins = { minPitcher: 50, minBatter: 50 }
  it('names the leader of the board, the short sample left out as the board leaves it', () => {
    expect(pitchRateRows(parsePitchRateText('best whiff rate')!, board, mins, 2026, [a, b, c])).toEqual([expect.objectContaining({
      title: 'Highest whiff rate', detail: 'Ayami Sato leads with 30.0% · 2026 · league 15.0%', href: '/wpbl/stats?board=pitches&side=pitching&season=2026',
    })])
  })
  it("gives a player's rate and place", () => {
    expect(pitchRateRows(parsePitchRateText('whitmore whiff rate')!, board, mins, 2026, [a, b, c])[0])
      .toMatchObject({ title: 'Kelsie Whitmore whiff rate', detail: '20.0% · 2026 · 2nd of 2 pitchers · league 15.0%' })
  })
})

// Nov 29, 2026: fouls had only the plate-appearance record; "fouls" alone offered nothing.
describe('fouls over the season', () => {
  const player = (id: string, name: string) => ({ id, name } as WpblPlayer)
  const a = player('a', 'Kelsie Whitmore'), b = player('b', 'Ayami Sato')
  const prof = (p: WpblPlayer, foul: number, pa: number) => ({ player: p, name: p.name, teamId: null, pa, counts: { foul } } as unknown as PitchProfile)
  const board = { gameCount: 1, pitches: 300, pa: 80, league: {}, pitchers: [prof(b, 70, 90)], batters: [prof(a, 40, 50), prof(b, 55, 60)] } as unknown as PitchBoard

  it('reads fouls bare, with a side, a year and a name', () => {
    expect(parsePitchCountText('fouls')).toMatchObject({ side: 'hitting', who: null, season: null })
    expect(parsePitchCountText('most foul balls 2026')).toMatchObject({ side: 'hitting', season: 2026 })
    expect(parsePitchCountText('fouls allowed')).toMatchObject({ side: 'pitching' })
    expect(parsePitchCountText('Whitmore fouls')).toMatchObject({ who: 'whitmore' })
  })

  it("leaves a plate appearance's and a game's fouls to their own records", () => {
    for (const t of ['most fouls in a pa', 'most fouls in an at bat', 'most fouls in a game', 'fewest fouls', 'whiff rate'])
      expect(parsePitchCountText(t), t).toBeNull()
  })

  it("names the season's most and a player's place", () => {
    expect(pitchCountRows(parsePitchCountText('fouls')!, board, 2026, [a, b])).toEqual([expect.objectContaining({
      title: 'Most fouls', detail: 'Ayami Sato leads with 55 · 2026',
    })])
    expect(pitchCountRows(parsePitchCountText('fouls allowed')!, board, 2026, [a, b])[0].title).toBe('Most fouls allowed')
    expect(pitchCountRows(parsePitchCountText('whitmore fouls')!, board, 2026, [a, b])).toEqual([expect.objectContaining({
      title: 'Kelsie Whitmore fouls', detail: '40 · 2026 · 2nd of 2 hitters · 50 PA',
    })])
  })
})
