import { describe, it, expect } from 'vitest'
import { runEnvironmentCurrent, regularFinals, sameRunEnvironment, type WpblRunEnvironment } from '../derive/runEnvironment'
import { RE_METHOD } from '../derive/runExpectancy'

type G = { id: string; status: 'scheduled' | 'live' | 'final'; game_type: string | null; counts_in_standings: boolean | null }
const g = (id: string, status: G['status'], game_type: string | null = 'regular'): G => ({ id, status, game_type, counts_in_standings: null })
const env = (final_games: number): WpblRunEnvironment =>
  ({ scope: 'regular', woba_weights: null, fip_weights: null, final_games, plays: 0, method: RE_METHOD })

describe('the priced run environment', () => {
  // A postseason final must not count, or a playoff night would read as the row being behind.
  it('counts regular-season finals only', () => {
    expect(regularFinals([g('a', 'final'), g('b', 'final', 'Postseason'), g('c', 'scheduled')])).toBe(1)
  })

  it('is trusted only when it priced the finals this reader holds', () => {
    const games = [g('a', 'final'), g('b', 'final'), g('c', 'scheduled')]
    expect(runEnvironmentCurrent(env(2), games)).toBe(true)
    expect(runEnvironmentCurrent(env(1), games)).toBe(false)
    expect(runEnvironmentCurrent(null, games)).toBe(false)
    expect(runEnvironmentCurrent(env(0), [])).toBe(false)
  })

  // The browser's own pricing includes a live game's plays, which the stored row cannot.
  it('is not trusted while a regular-season game is live', () => {
    expect(runEnvironmentCurrent(env(1), [g('a', 'final'), g('b', 'live')])).toBe(false)
    expect(runEnvironmentCurrent(env(1), [g('a', 'final'), g('b', 'live', 'Postseason')])).toBe(true)
  })

  // The table's method changed in Dec 2026 with no new game to move the count, so the count alone
  // would have kept serving the old weights all offseason.
  it('does not trust a row priced by another method', () => {
    const games = [g('a', 'final')]
    expect(runEnvironmentCurrent(env(1), games)).toBe(true)
    expect(runEnvironmentCurrent({ ...env(1), method: RE_METHOD - 1 }, games)).toBe(false)
  })
})

// The job writes only when this is false, because every write moves the Tracked marker and a
// rewrite of the same weights blanked the Tracked view each hour.
describe('an unchanged run environment', () => {
  const priced = { ...env(4), plays: 900, woba_weights: { bb: 0.7, hr: 2.1 } } as unknown as WpblRunEnvironment
  it('is the same whatever the time it was priced and the key order jsonb returns', () => {
    const stored = { ...env(4), plays: 900, woba_weights: { hr: 2.1, bb: 0.7 }, computed_at: '2026-12-13T06:00:00Z' } as unknown as WpblRunEnvironment
    expect(sameRunEnvironment(stored, priced)).toBe(true)
  })
  it('differs on any figure, and with nothing stored', () => {
    expect(sameRunEnvironment({ ...priced, plays: 901 }, priced)).toBe(false)
    expect(sameRunEnvironment({ ...priced, woba_weights: { bb: 0.71, hr: 2.1 } } as unknown as WpblRunEnvironment, priced)).toBe(false)
    expect(sameRunEnvironment(null, priced)).toBe(false)
  })
})
