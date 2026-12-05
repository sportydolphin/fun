import { describe, expect, it } from 'vitest'
import { inView, orderForView, parseView, viewFor, viewsFor } from '../stats/axes'
import { PIT_COLS } from '../statColumns'

describe('the season table views', () => {
  it('gives Pitching Relief and Situational, Hitting Situational, and Fielding one view', () => {
    expect(viewsFor('pitching')).toEqual(['standard', 'advanced', 'relief', 'situational'])
    expect(viewsFor('hitting')).toEqual(['standard', 'advanced', 'situational'])
    expect(viewsFor('fielding')).toEqual(['standard'])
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
