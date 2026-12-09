import { describe, expect, it } from 'vitest'
import { inView, orderForView, parseView, viewFor, viewsFor } from '../stats/axes'
import { HIT_COLS, PIT_COLS } from '../statColumns'

describe('the season table views', () => {
  it('gives Pitching Relief and Situational, Hitting Situational, both Win Prob, and Fielding one view', () => {
    expect(viewsFor('pitching')).toEqual(['standard', 'advanced', 'relief', 'situational', 'winprob'])
    expect(viewsFor('hitting')).toEqual(['standard', 'advanced', 'situational', 'winprob'])
    expect(viewsFor('fielding')).toEqual(['standard'])
  })

  it('keeps Win Prob off the Teams board, where wins added is the record', () => {
    expect(viewsFor('hitting', 'teams')).toEqual(['standard', 'advanced', 'situational'])
    expect(viewsFor('pitching', 'teams')).not.toContain('winprob')
  })

  it('names every Win Prob column in that view, in FanGraphs’ order', () => {
    expect(orderForView('hitting', 'winprob', HIT_COLS).map(c => c.key)).toEqual(
      ['pa', 're24', 'rew', 'wpa', 'wpaMinus', 'wpaPlus', 'pli', 'wpaLi', 'clutch'])
    expect(viewFor('hitting', 'clutch', 'standard')).toBe('winprob')
    expect(inView('pitching', 'standard', 're24')).toBe(false)
  })

  it('opens the view that holds the sort, keeping the current one when it does', () => {
    expect(viewFor('pitching', 'hld', 'standard')).toBe('relief')
    expect(viewFor('pitching', 'loOnPct', 'advanced')).toBe('situational')
    expect(viewFor('pitching', 'era', 'relief')).toBe('relief')
    // A side without the view falls back rather than drawing an empty table.
    expect(viewFor('hitting', 'avg', 'relief')).toBe('standard')
    expect(viewFor('hitting', 'r3Pct', 'standard')).toBe('situational')
  })

  it('names every new pitching column in a view, so none is appended to Standard', () => {
    for (const key of ['hld', 'bs', 'sd', 'md', 'inn123', 'cleanPct', 'loOnPct', 'fStrikePct', 'putAwayPct', 'threeBallPct', 'sbA', 'csA', 'sbPctA', 'pko', 'po']) {
      expect(PIT_COLS.some(c => c.key === key)).toBe(true)
      expect(inView('pitching', 'standard', key)).toBe(false)
    }
    expect(orderForView('pitching', 'relief', PIT_COLS).map(c => c.key)).toEqual(
      ['g', 'gs', 'ip', 'sv', 'hld', 'bs', 'sd', 'md', 'ir', 'irsPct', 'era', 'whip'])
  })

  it('reads a view back from the address', () => {
    expect(parseView('relief')).toBe('relief')
    expect(parseView('nonsense')).toBe('standard')
    expect(parseView(null)).toBe('standard')
  })
})
