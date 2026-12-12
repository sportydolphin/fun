import { describe, expect, it } from 'vitest'
import {
  explorerPitches, countBefore, batterSideOf, applyFilters, NO_FILTERS, zoneOf, summarize, resultKey,
  countMatches, chronological, pitchingTeamOf, battingTeamOf, mixByCount, type ExplorerRow, type ExplorerPlay, type ExplorerPlayer,
} from '../derive/pitchExplorer'

const row = (over: Partial<ExplorerRow> = {}): ExplorerRow => ({
  activity_id: 'a1', game_id: 'g1', pitcher_feed_id: 'fp', batter_feed_id: 'fb', pitch_type: 'Fastball',
  release_speed: 62, side: 0, height: 2.4, spin: 1800, hbreak: 5, vbreak: -40, extension: 5,
  exit_speed: null, launch_angle: null, play_sequence: 4, pitch_index: 1, ...over,
})

const play = (over: Partial<ExplorerPlay> = {}): ExplorerPlay => ({
  game_id: 'g1', sequence: 4, inning: 3, half: 'top', batter_id: 'bat', pitcher_id: 'pit', event_type: 'single',
  narrative: 'Smith singles to center (1-1)', pitch_sequence: 'BKP', ...over,
})

const players: ExplorerPlayer[] = [
  { id: 'pit', bats: 'R', throws: 'L', api_id: 'fp', api_ids: ['fp'] },
  { id: 'bat', bats: 'S', throws: 'R', api_id: 'fb', api_ids: ['fb'] },
  { id: 'other', bats: 'L', throws: 'R', api_id: 'fo', api_ids: ['fo'] },
]

describe('countBefore', () => {
  it('counts the letters before the pitch, a two-strike foul adding nothing', () => {
    expect(countBefore('BKFFFB', 1)).toEqual({ balls: 0, strikes: 0 })
    expect(countBefore('BKFFFB', 3)).toEqual({ balls: 1, strikes: 1 })
    expect(countBefore('BKFFFB', 6)).toEqual({ balls: 1, strikes: 2 })
  })
  it('reads a foul tip as a swinging strike', () => {
    expect(countBefore('TTB', 3)).toEqual({ balls: 0, strikes: 2 })
  })
})

describe('batterSideOf', () => {
  it('puts a switch hitter on the side away from the pitcher', () => {
    expect(batterSideOf('S', 'L')).toBe('R')
    expect(batterSideOf('S', 'R')).toBe('L')
    expect(batterSideOf('S', null)).toBeNull()
    expect(batterSideOf('L', 'L')).toBe('L')
  })
})

describe('explorerPitches', () => {
  it('reads the call, count and result from the linked play', () => {
    const rows = [
      row({ activity_id: 'a1', pitch_index: 1 }),
      row({ activity_id: 'a2', pitch_index: 2 }),
      row({ activity_id: 'a3', pitch_index: 3, exit_speed: 70 }),
    ]
    const [a, b, c] = explorerPitches(rows, [play()], players, { estimate: false })
    expect(a).toMatchObject({ call: 'ball', balls: 0, strikes: 0, final: false, pa: null })
    expect(b).toMatchObject({ call: 'called', balls: 1, strikes: 0, final: false })
    expect(c).toMatchObject({ call: 'inplay', balls: 1, strikes: 1, final: true, event: 'single' })
    expect(c.pa).toMatchObject({ ab: 1, h: 1 })
    expect(resultKey(c)).toBe('hit')
  })

  it("places the height against the batter's own zone", () => {
    const short = players.map(p => (p.id === 'bat' ? { ...p, height_in: 60 } : p))
    const [tall] = explorerPitches([row({ height: 3.0 })], [play()], players, { estimate: false })
    const [low] = explorerPitches([row({ height: 3.0 })], [play()], short, { estimate: false })
    expect(tall.plateHeight).toBe(3.0)
    expect(zoneOf(0, tall.height!)).toBeLessThan(10)
    expect(zoneOf(0, low.height!)).toBeGreaterThan(10)
  })

  it('takes the players from the play over the feed ids, and the hands from them', () => {
    const [p] = explorerPitches([row({ batter_feed_id: 'fo' })], [play()], players, { estimate: false })
    expect(p.batterId).toBe('bat')
    expect(p.pitcherId).toBe('pit')
    expect(p.pitcherHand).toBe('L')
    expect(p.batterSide).toBe('R')
  })

  it('leaves an unlinked pitch with no call, count or result, named through api_ids', () => {
    const [p] = explorerPitches([row({ play_sequence: null, pitch_index: null })], [play()], players, { estimate: false })
    expect(p).toMatchObject({ call: null, balls: null, strikes: null, final: false, pa: null, pitcherId: 'pit', batterId: 'bat' })
    expect(resultKey(p)).toBe('none')
  })

  it('files an unknown or missing type as Other', () => {
    const [a, b] = explorerPitches([row({ pitch_type: null }), row({ activity_id: 'x', pitch_type: 'Knuckleball' })], [], players, { estimate: false })
    expect(a.type).toBe('Other')
    expect(b.type).toBe('Other')
    expect(a.estimated).toBe(false)
  })
})

describe('filters', () => {
  const ps = explorerPitches([
    row({ activity_id: 'a1', pitch_index: 1, pitch_type: 'Fastball', release_speed: 64 }),
    row({ activity_id: 'a2', pitch_index: 2, pitch_type: 'Slider', release_speed: 55 }),
    row({ activity_id: 'a3', pitch_index: 3, pitch_type: 'Fastball', release_speed: 63 }),
    row({ activity_id: 'a4', play_sequence: null, pitch_index: null, release_speed: 60 }),
  ], [play()], players, { estimate: false })

  it('keeps everything with no filters, unlinked pitches included', () => {
    expect(applyFilters(ps, NO_FILTERS, 'pitcher')).toHaveLength(4)
  })
  it('drops unlinked pitches from any call or count filter', () => {
    expect(applyFilters(ps, { ...NO_FILTERS, result: 'take' }, 'pitcher').map(p => p.id)).toEqual(['a1', 'a2'])
    expect(applyFilters(ps, { ...NO_FILTERS, count: 'first' }, 'pitcher').map(p => p.id)).toEqual(['a1'])
  })
  it('filters on type, speed and the other player\'s hand', () => {
    expect(applyFilters(ps, { ...NO_FILTERS, types: new Set(['Slider']) }, 'pitcher').map(p => p.id)).toEqual(['a2'])
    expect(applyFilters(ps, { ...NO_FILTERS, speed: [62, 70] }, 'pitcher').map(p => p.id)).toEqual(['a1', 'a3'])
    // The switch hitter stands right-handed against this lefty.
    expect(applyFilters(ps, { ...NO_FILTERS, hand: 'R' }, 'pitcher')).toHaveLength(4)
    expect(applyFilters(ps, { ...NO_FILTERS, hand: 'L' }, 'batter')).toHaveLength(4)
    expect(applyFilters(ps, { ...NO_FILTERS, hand: 'R' }, 'batter')).toHaveLength(0)
  })
  it('reads hits and strikeouts off the pitch that ended the plate appearance', () => {
    expect(applyFilters(ps, { ...NO_FILTERS, result: 'hit' }, 'pitcher').map(p => p.id)).toEqual(['a3'])
    expect(applyFilters(ps, { ...NO_FILTERS, result: 'so' }, 'pitcher')).toHaveLength(0)
  })
  it('splits counts by who is ahead', () => {
    expect(countMatches({ balls: 0, strikes: 2 }, 'pitcher')).toBe(true)
    expect(countMatches({ balls: 3, strikes: 1 }, 'batter')).toBe(true)
    expect(countMatches({ balls: 0, strikes: 0 }, 'even')).toBe(true)
    expect(countMatches({ balls: 3, strikes: 2 }, 'full')).toBe(true)
    expect(countMatches({ balls: null, strikes: null }, 'even')).toBe(false)
  })
})

describe('zoneOf', () => {
  it('numbers the box like a page from the catcher\'s top left', () => {
    expect(zoneOf(-0.7, 3.0)).toBe(1)
    expect(zoneOf(0, 2.4)).toBe(5)
    expect(zoneOf(0.7, 1.5)).toBe(9)
  })
  it('puts everything outside in one of four corners', () => {
    expect(zoneOf(-1.5, 4)).toBe(11)
    expect(zoneOf(1.5, 4)).toBe(12)
    expect(zoneOf(-0.2, 0.5)).toBe(13)
    expect(zoneOf(2, 1)).toBe(14)
  })
})

describe('summarize', () => {
  it('counts swings, chases and the plate appearances the pitches ended', () => {
    const ps = explorerPitches([
      row({ activity_id: 'a1', pitch_index: 1, side: 1.6, height: 2.4 }),
      row({ activity_id: 'a2', pitch_index: 2, side: 0, height: 2.4 }),
      row({ activity_id: 'a3', pitch_index: 3, side: 1.5, height: 1, exit_speed: 70 }),
    ], [play()], players, { estimate: false })
    const s = summarize(ps)
    expect(s).toMatchObject({ pitches: 3, called: 3, located: 3, inZone: 1, outCalled: 2, swings: 1, chases: 1, calledStrikes: 1, pa: 1, ab: 1, h: 1, tb: 1, exits: 1 })
  })
})

describe('chronological, teams and the count mix', () => {
  it('orders by the clock, then by play and pitch where the clock is missing', () => {
    const ps = explorerPitches([
      row({ activity_id: 'c', pitch_index: 3, occurred_at: '2026-08-01T19:02:00Z' }),
      row({ activity_id: 'a', pitch_index: 1, occurred_at: '2026-08-01T19:00:00Z' }),
      row({ activity_id: 'b', pitch_index: 2, occurred_at: null }),
    ], [play()], players, { estimate: false })
    expect(chronological(ps.filter(p => p.at)).map(p => p.id)).toEqual(['a', 'c'])
    expect(chronological(ps.filter(p => p.id !== 'c')).map(p => p.id)).toEqual(['a', 'b'])
  })

  it('puts the home team on the mound in the top of an inning', () => {
    const games = new Map([['g1', { home_team_id: 'H', away_team_id: 'A' }]])
    expect(pitchingTeamOf({ game_id: 'g1', half: 'top' }, games)).toBe('H')
    expect(battingTeamOf({ game_id: 'g1', half: 'top' }, games)).toBe('A')
    expect(pitchingTeamOf({ game_id: 'g1', half: 'bottom' }, games)).toBe('A')
    expect(pitchingTeamOf({ game_id: 'g1', half: null }, games)).toBeNull()
    expect(pitchingTeamOf({ game_id: 'nope', half: 'top' }, games)).toBeNull()
  })

  it('takes the half from TrackMan for a pitch with no play', () => {
    const [p] = explorerPitches([row({ play_sequence: null, pitch_index: null, half: 'bottom' })], [], players, { estimate: false })
    expect(p.half).toBe('bottom')
  })

  it('counts each count\'s pitches by type, in broadcast order', () => {
    const ps = explorerPitches([
      row({ activity_id: 'a1', pitch_index: 1, pitch_type: 'Fastball' }),
      row({ activity_id: 'a2', pitch_index: 2, pitch_type: 'Slider' }),
      row({ activity_id: 'a3', pitch_index: 3, pitch_type: 'Slider' }),
    ], [play({ pitch_sequence: 'BBK' })], players, { estimate: false })
    const mix = mixByCount(ps)
    expect(mix.map(r => r.count)).toEqual(['0-0', '1-0', '2-0'])
    expect(mix[1].byType.get('Slider')).toBe(1)
  })

  it('counts hard-hit balls in play', () => {
    const ps = explorerPitches([
      row({ activity_id: 'a3', pitch_index: 3, exit_speed: 90 }),
    ], [play()], players, { estimate: false })
    expect(summarize(ps)).toMatchObject({ exits: 1, hard: 1 })
  })
})
