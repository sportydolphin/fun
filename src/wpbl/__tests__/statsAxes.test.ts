import { describe, it, expect } from 'vitest'
import { sideOn, defaultSide, BOARD_CONTROLS, controlsOn, sideHint, SLICE_LABEL } from '../stats/axes'

describe('which boards answer Overall', () => {
  it('takes Run value, as both ways, where the inner switch used to be', () => {
    expect(sideOn('overall', 'runs')).toBe(true)
    expect(sideOn('overall', 'bests')).toBe(false)
    expect(sideOn('overall', 'season', 'teams')).toBe(false)
  })

  it('opens every board on Hitting, which every board with a side answers', () => {
    expect(defaultSide('runs')).toBe('hitting')
    expect(defaultSide('leaders')).toBe('hitting')
    expect(defaultSide('season')).toBe('hitting')
  })
})

// The one table every control on the Stats bar reads (Dec 7, 2026). A change here moves a control on
// a board, so it is pinned whole: change the table and this test together, on purpose.
describe('BOARD_CONTROLS', () => {
  it('is pinned board by board', () => {
    const row = (k: keyof typeof BOARD_CONTROLS) => {
      const c = BOARD_CONTROLS[k]
      return [c.sides.join(' '), c.sideSwitch, c.slice, c.allSeasons, c.recent, c.filters]
    }
    expect(Object.fromEntries((Object.keys(BOARD_CONTROLS) as (keyof typeof BOARD_CONTROLS)[]).map(k => [k, row(k)]))).toEqual({
      leaders: ['overall hitting pitching fielding', 'bar', 'pick', true, true, false],
      players: ['overall hitting pitching fielding', 'bar', 'pick', true, true, true],
      teams: ['hitting pitching fielding', 'bar', 'pick', true, false, false],
      bests: ['hitting pitching', 'bar', 'pick', true, false, false],
      find: ['hitting pitching fielding', 'board', 'pick', true, false, false],
      runs: ['overall hitting pitching', 'bar', 'regular', false, false, false],
      charts: ['hitting pitching', 'bar', 'pick', true, false, false],
      pitches: ['hitting pitching', 'bar', 'pick', false, false, false],
      draft: ['hitting pitching', 'bar', 'regular', false, false, false],
      umpires: ['', 'bar', 'pick', false, false, false],
      tracked: ['hitting pitching', 'bar', 'regular', false, false, false],
    })
  })

  it('holds Overall to one season, with no cut and no qualifying bar, and offers the playoffs', () => {
    const c = controlsOn('season', 'players', 'overall')
    expect([c.slice, c.allSeasons, c.recent, c.filters, c.qualified]).toEqual(['pick', false, false, true, false])
    expect(controlsOn('leaders', 'players', 'overall').slice).toBe('pick')
    // Run value's own engines stay on the regular season.
    expect(controlsOn('runs', 'players', 'overall').slice).toBe('regular')
  })

  it('takes the last-N cut on Hitting and Pitching only', () => {
    expect(controlsOn('season', 'players', 'pitching').recent).toBe(true)
    expect(controlsOn('season', 'players', 'fielding').recent).toBe(false)
    expect(controlsOn('season', 'teams', 'hitting').recent).toBe(false)
  })

  it('draws the side switch in the bar only where the board answers a side there', () => {
    expect(controlsOn('umpires', 'players', 'hitting').switchInBar).toBe(false)
    expect(controlsOn('find', 'players', 'hitting').switchInBar).toBe(false)
    expect(controlsOn('runs', 'players', 'hitting').switchInBar).toBe(true)
  })

  it('names the boards that answer a side, from the table', () => {
    expect(sideHint('overall')).toBe('Leaders, Players and Run value only')
    expect(sideHint('fielding')).toBe('Leaders, Players, Teams and Find only')
  })

  it('labels a fixed slice in words', () => {
    expect(SLICE_LABEL).toEqual({ regular: 'Regular season', all: 'Regular season and playoffs' })
  })
})
