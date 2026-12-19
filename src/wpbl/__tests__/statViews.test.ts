import { describe, expect, it } from 'vitest'
import { TRACKED_SORTS, defaultSort, inView, orderForView, parseView, phoneOrder, trackedOffHint, viewFor, viewOptions, viewsFor } from '../stats/axes'
import { HIT_COLS, PIT_COLS } from '../statColumns'
import { trackedColumns, type TrackedOn } from '../stats/trackedColumns'
import type { TrackedStat } from '../derive/trackedSeasonRow'

describe('the season table views', () => {
  it('gives Pitching Relief and Situational, Hitting Situational, Win Prob and Tracked on both, and Fielding Tracked', () => {
    expect(viewsFor('pitching')).toEqual(['standard', 'advanced', 'relief', 'situational', 'winprob', 'tracked'])
    expect(viewsFor('hitting')).toEqual(['standard', 'advanced', 'situational', 'winprob', 'tracked'])
    expect(viewsFor('fielding')).toEqual(['standard', 'tracked'])
    expect(viewsFor('fielding', 'teams')).toEqual(['standard'])
  })

  it('keeps Win Prob off the Teams board, where wins added is the record, and gives it Tracked on Hitting and Pitching', () => {
    expect(viewsFor('hitting', 'teams')).toEqual(['standard', 'advanced', 'situational', 'tracked'])
    expect(viewsFor('pitching', 'teams')).not.toContain('winprob')
    expect(viewsFor('pitching', 'teams')).toContain('tracked')
  })

  it('names every Win Prob column in that view, in FanGraphs’ order', () => {
    expect(orderForView('hitting', 'winprob', HIT_COLS).map(c => c.key)).toEqual(
      ['pa', 're24', 'rew', 'wpa', 'wpaMinus', 'wpaPlus', 'pli', 'wpaLi', 'clutch'])
    expect(viewFor('hitting', 'clutch', 'standard')).toBe('winprob')
    expect(inView('pitching', 'standard', 're24')).toBe(false)
  })

  it('moves G and AB to the end of Hitting Standard on a phone, and nothing else anywhere', () => {
    const standard = orderForView('hitting', 'standard', HIT_COLS)
    const phone = phoneOrder('hitting', 'standard', standard).map(c => c.key)
    expect(phone.slice(0, 3)).toEqual(['pa', 'r', 'h'])
    expect(phone.slice(-2)).toEqual(['g', 'ab'])
    expect(phone.length).toBe(standard.length)
    const advanced = orderForView('hitting', 'advanced', HIT_COLS)
    expect(phoneOrder('hitting', 'advanced', advanced)).toEqual(advanced)
    const pitching = orderForView('pitching', 'standard', PIT_COLS)
    expect(phoneOrder('pitching', 'standard', pitching)).toEqual(pitching)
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

describe('the Tracked view', () => {
  const stat = (key: string, value: number, n: number, gate: number): TrackedStat =>
    ({ key, value, n, gate, rank: n >= gate ? 1 : null, of: 1, pct: n >= gate ? 1 : null })
  const hitter = (stats: TrackedStat[]): TrackedOn => ({ tracked: new Map(stats.map(s => [s.key, s])) })

  it('keeps Fielding a player view, in the order the plan gives', () => {
    expect(viewsFor('fielding', 'teams')).not.toContain('tracked')
    const cols = trackedColumns<TrackedOn>('hitting', 'imperial')
    expect(orderForView('hitting', 'tracked', [...HIT_COLS, ...cols] as { key: string }[]).map(c => c.key)).toEqual(
      ['pa', 'bip', 'ev', 'maxEv', 'hardHitPct', 'xba', 'xslg', 'xwoba', 'wobaGap', 'chasePct', 'zContactPct'])
    expect(orderForView('pitching', 'tracked', [...PIT_COLS, ...trackedColumns<TrackedOn>('pitching', 'imperial')] as { key: string }[]).map(c => c.key)).toEqual(
      ['ip', 'tPitches', 'fbVelo', 'maxVelo', 'spin', 'xWhiffPct', 'zonePct', 'chasePct', 'xba', 'xslg', 'xwoba', 'wobaGap', 'tempo', 'tempoOn'])
    // Never appended to Standard, and a link can sort by one.
    expect(inView('hitting', 'standard', 'ev')).toBe(false)
    expect(defaultSort('pitching', 'xwoba')).toEqual({ key: 'xwoba', asc: true })
    expect(viewFor('hitting', 'ev', 'standard')).toBe('tracked')
  })

  it('gives every column a direction a link can use, and no direction to a column that is not there', () => {
    for (const side of ['hitting', 'pitching'] as const) {
      const keys = trackedColumns<TrackedOn>(side, 'imperial').map(c => c.key)
      expect(Object.keys(TRACKED_SORTS[side]).sort()).toEqual([...keys].sort())
    }
  })

  it('draws the view disabled on every season at once and on a last-games cut', () => {
    expect(trackedOffHint(false, false)).toBeNull()
    const off = trackedOffHint(true, false)
    expect(viewOptions('hitting', 'players', off).find(o => o.value === 'tracked')).toMatchObject({ disabled: true, hint: off })
    expect(viewOptions('hitting', 'players', null).find(o => o.value === 'tracked')).not.toHaveProperty('disabled')
  })

  it('prints a figure below its gate but qualifies only past it, and dashes a player with no row', () => {
    const cols = trackedColumns<TrackedOn>('hitting', 'imperial')
    const ev = cols.find(c => c.key === 'ev')!
    const thin = hitter([stat('exit', 81.24, 6, 30)])
    const full = hitter([stat('exit', 79.9, 41, 30), stat('hardHit', 0.25, 41, 30)])
    expect(ev.display!(thin)).toBe('81.2')
    expect(ev.qualifies!(thin)).toBe(false)
    expect(ev.qualifies!(full)).toBe(true)
    expect(cols.find(c => c.key === 'hardHitPct')!.display!(full)).toBe('25.0%')
    expect(cols.find(c => c.key === 'bip')!.display!(full)).toBe('41')
    expect(ev.display!({ tracked: null })).toBe('—')
    expect(cols.find(c => c.key === 'bip')!.display!({ tracked: null })).toBe('—')
    // Speeds print in the reader's units.
    expect(trackedColumns<TrackedOn>('hitting', 'metric').find(c => c.key === 'ev')!.display!(full)).toBe('128.6')
  })
})
