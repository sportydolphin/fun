import { describe, expect, it } from 'vitest'
import { parsePitchCountText, parsePitchRateText, pitchCountRows, pitchRateRows, playerPitchTallies, teamNamed, teamPitchRateRows, teamPitchCountRows, teamPitchTallies, type PlayerTally } from '../searchPitchRates'
import { emptyPitchTally } from '../../league/inningLines'
import type { PitchBoard, PitchProfile } from '../derive/pitches'
import type { WpblGame, WpblPlayer, WpblTeam } from '../types'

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

// Dec 21, 2026: "highest whiff rate firebells" read the team as a player's name and offered nothing.
describe('a rate with a team', () => {
  it('reads a ranking word and a bare "team"', () => {
    expect(parsePitchRateText('highest whiff rate firebells')).toMatchObject({ who: 'firebells', ranked: true, team: false })
    expect(parsePitchRateText('firebells whiff rate')).toMatchObject({ who: 'firebells', ranked: false })
    expect(parsePitchRateText('firebells whiff rate leaders')).toMatchObject({ who: 'firebells', ranked: true })
    expect(parsePitchRateText('best team whiff rate')).toMatchObject({ who: null, team: true })
  })

  const teams = [{ id: 'SF', city: 'San Francisco', name: 'Firebells', abbr: 'SF', sort_order: 1 }, { id: 'LA', city: 'Los Angeles', name: 'Queens', abbr: 'LA', sort_order: 2 }] as unknown as WpblTeam[]
  const games = [{ id: 'g', game_date: '2026-08-10', home_team_id: 'SF', away_team_id: 'LA', status: 'final' }] as unknown as WpblGame[]
  const players = [{ id: 's', name: 'Ayami Sato' }, { id: 'l', name: 'Jaida Lee' }] as unknown as WpblPlayer[]
  // Sato, for the Firebells, gets a whiff on one of two swings; Lee, for the Queens, on none of two.
  const play = (team_id: string, pitcher_id: string, pitch_sequence: string) =>
    ({ game_id: 'g', team_id, batter_id: 'b', batter_name: 'B', pitcher_id, pitcher_name: '', pitch_sequence, event_type: 'single' })
  const plays = [play('LA', 's', 'SF'), play('SF', 'l', 'FF')] as unknown as Parameters<typeof teamPitchRateRows>[1]
  const rows = (text: string, only: WpblTeam | null) =>
    teamPitchRateRows(parsePitchRateText(text)!, plays, { games, players, teams }, { minPitcher: 0, minBatter: 0 }, 2026, only)

  it("answers with the team's leader, then the team's own rate and place", () => {
    const out = rows('highest whiff rate firebells', teams[0])
    expect(out).toHaveLength(2)
    expect(out[0]).toMatchObject({ title: 'Highest whiff rate, San Francisco Firebells pitchers', detail: 'Ayami Sato leads with 50.0% · 2026', href: '/wpbl/players/ayami-sato' })
    expect(out[1]).toMatchObject({ title: 'San Francisco Firebells whiff rate (pitchers)', detail: '50.0% · 2026 · 1st of 2 teams' })
  })
  it('gives the team alone when no ranking is asked, and the leading team for "team"', () => {
    expect(rows('queens whiff rate', teams[1])).toEqual([expect.objectContaining({ detail: '0.0% · 2026 · 2nd of 2 teams' })])
    expect(rows('best team whiff rate', null)).toEqual([expect.objectContaining({ detail: 'San Francisco Firebells lead with 50.0% · 2026' })])
  })
})

// Nov 29, 2026: fouls had only the plate-appearance record; "fouls" alone offered nothing.
describe('fouls over the season', () => {
  const player = (id: string, name: string) => ({ id, name } as WpblPlayer)
  const a = player('a', 'Kelsie Whitmore'), b = player('b', 'Ayami Sato')
  const prof = (p: WpblPlayer, fouls: number, pa: number): PlayerTally => ({ id: p.id, name: p.name, pa, tally: { ...emptyPitchTally(), fouls } })
  const board = { pitching: [prof(b, 70, 90)], hitting: [prof(a, 40, 50), prof(b, 55, 60)] }

  it('reads fouls bare, with a side, a year and a name', () => {
    expect(parsePitchCountText('fouls')).toMatchObject({ side: 'hitting', who: null, season: null })
    expect(parsePitchCountText('most foul balls 2026')).toMatchObject({ side: 'hitting', season: 2026 })
    expect(parsePitchCountText('fouls allowed')).toMatchObject({ side: 'pitching' })
    expect(parsePitchCountText('Whitmore fouls')).toMatchObject({ who: 'whitmore' })
  })

  it('reads a bare swinging or called strike as a count, the pitcher’s first', () => {
    expect(parsePitchCountText('most swinging strikes')).toMatchObject({ def: { id: 'swstr' }, side: 'pitching' })
    expect(parsePitchCountText('most whiffs')).toMatchObject({ def: { id: 'swstr' }, side: 'pitching' })
    expect(parsePitchCountText('most swinging strikes by a batter')).toMatchObject({ def: { id: 'swstr' }, side: 'hitting' })
    expect(parsePitchCountText('called strikes 2026')).toMatchObject({ def: { id: 'cstr' }, side: 'pitching', season: 2026 })
    expect(parsePitchCountText('Whitmore swings')).toMatchObject({ def: { id: 'swings' }, side: 'hitting', who: 'whitmore', most: false })
    // The season's most is Find's record; this file answers it only when no ranking word was typed.
    expect(parsePitchCountText('most called strikes')).toMatchObject({ most: true, who: null })
    for (const t of ['most swinging strikes', 'most whiffs', 'called strikes']) expect(parsePitchRateText(t), t).toBeNull()
    expect(parsePitchRateText('swinging strike rate')).toMatchObject({ def: { key: 'swStrPct' } })
    expect(parsePitchRateText('called strike %')).toMatchObject({ def: { key: 'calledPct' } })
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

// A team's season (Dec 2026), from each game's own two teams: a play names the batting team, and the
// team in the field is the game's other one, whoever a player plays for now.
describe('pitch counts by team', () => {
  const team = (id: string, city: string, name: string, sort_order: number) => ({ id, city, name, abbr: id, sort_order } as WpblTeam)
  const teams = [team('BOS', 'Boston', 'Hunters', 1), team('LA', 'Los Angeles', 'Queens', 2)]
  const games = [{ id: 'g1', home_team_id: 'LA', away_team_id: 'BOS' }] as WpblGame[]
  const plays = [
    { game_id: 'g1', team_id: 'BOS', pitch_sequence: 'SSS', event_type: 'strikeout' },
    { game_id: 'g1', team_id: 'BOS', pitch_sequence: 'KFP', event_type: 'single' },
    { game_id: 'g1', team_id: 'LA', pitch_sequence: 'SBP', event_type: 'groundout' },
  ]
  const counts = teamPitchTallies(plays, games)

  it('credits the batting team and the team in the field', () => {
    expect(counts.get('BOS')).toMatchObject({ hitting: { swstr: 3, cstr: 1, fouls: 1, kswing: 1 }, pitching: { swstr: 1 } })
    expect(counts.get('LA')).toMatchObject({ hitting: { swstr: 1 }, pitching: { swstr: 3, cstr: 1, kswing: 1 } })
  })

  it('reads a team word or a team name', () => {
    expect(parsePitchCountText('most swinging strikes by a team')).toMatchObject({ team: true, side: 'pitching', most: true })
    expect(parsePitchCountText('team swinging strikes by hitters')).toMatchObject({ team: true, side: 'hitting' })
    expect(parsePitchCountText('most fouls by a staff')).toMatchObject({ team: true, side: 'pitching' })
    expect(teamNamed(parsePitchCountText('Queens swinging strikes')!.who!, teams)?.id).toBe('LA')
    expect(teamNamed('los angeles queens', teams)?.id).toBe('LA')
    expect(teamNamed('whitmore', teams)).toBeNull()
  })

  it("names the season's most and a team's place", () => {
    expect(teamPitchCountRows(parsePitchCountText('most swinging strikes by a team')!, counts, teams, 2026, null)).toEqual([expect.objectContaining({
      title: 'Most swinging strikes by a team', detail: 'Los Angeles Queens lead with 3 · 2026',
    })])
    expect(teamPitchCountRows(parsePitchCountText('most swinging strikes by a team batting')!, counts, teams, 2026, null)[0])
      .toMatchObject({ title: 'Most swinging strikes by a team’s hitters', detail: 'Boston Hunters lead with 3 · 2026' })
    expect(teamPitchCountRows(parsePitchCountText('queens swings')!, counts, teams, 2026, teams[1])[0])
      .toMatchObject({ title: 'Los Angeles Queens swings', detail: '2 · 2026 · 2nd of 2 teams' })
  })
})

// How a strikeout ended and the counts an at-bat reached (Dec 2026), the same tally Find reads.
describe('strikeouts looking and counts reached', () => {
  const player = (id: string, name: string) => ({ id, name } as WpblPlayer)
  const players = [player('a', 'Kelsie Whitmore'), player('b', 'Ayami Sato')]
  const row = (batter: string, seq: string, event: string) =>
    ({ game_id: 'g1', sequence: 1, team_id: 'BOS', batter_id: batter, batter_name: null, pitcher_id: 'b', pitcher_name: null, pitch_sequence: seq, event_type: event })
  const tallies = playerPitchTallies([row('a', 'BBBKFFK', 'strikeout'), row('a', 'BBBSP', 'single'), row('a', 'KSFS', 'strikeout')], players)

  it('reads each phrase as its count', () => {
    const id = (t: string) => parsePitchCountText(t)?.def.id
    expect(id('most strikeouts looking')).toBe('klook')
    expect(id('backwards ks')).toBe('klook')
    expect(id('most strikeouts swinging')).toBe('kswing')
    expect(id('most full counts')).toBe('fullc')
    expect(id('most 3-0 counts')).toBe('c30')
    expect(id('Whitmore 0-2 counts')).toBe('c02')
    expect(id('swung 3-0')).toBe('sw30')
    expect(id('most two-strike fouls')).toBe('foul2')
    expect(id('first pitch swings')).toBe('fps')
    expect(id('first-pitch strikes')).toBe('fpk')
    expect(parsePitchRateText('first pitch strikes')).toBeNull()
    expect(parsePitchRateText('first pitch strike rate')).toMatchObject({ def: { key: 'firstStrikePct' } })
  })

  it("answers a player's season", () => {
    expect(tallies.hitting[0].tally).toMatchObject({ klook: 1, kswing: 1, fullc: 1, c30: 2, sw30: 1, foul2: 2, c02: 1, fps: 0, fpk: 1 })
    expect(pitchCountRows(parsePitchCountText('whitmore strikeouts looking')!, tallies, 2026, players)[0])
      .toMatchObject({ title: 'Kelsie Whitmore strikeouts looking', detail: '1 · 2026 · 1st of 1 hitters · 3 PA' })
    expect(pitchCountRows(parsePitchCountText('strikeouts looking')!, tallies, 2026, players)[0])
      .toMatchObject({ title: 'Most strikeouts looking', detail: 'Ayami Sato leads with 1 · 2026' })
  })
})
