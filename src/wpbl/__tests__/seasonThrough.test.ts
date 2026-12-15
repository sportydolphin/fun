import { describe, expect, it } from 'vitest'
import { seasonThrough } from '../season'

const g = (game_date: string, status: 'final' | 'scheduled' | 'live') => ({ game_date, status })

describe('seasonThrough', () => {
  it('is the newest final while games are still to come', () => {
    expect(seasonThrough([g('2027-05-02', 'final'), g('2027-05-14', 'final'), g('2027-05-20', 'scheduled')], '2027-05-15')).toBe('2027-05-14')
  })

  it('counts a game being played as the season still going', () => {
    expect(seasonThrough([g('2027-05-14', 'final'), g('2027-05-15', 'live')], '2027-05-15')).toBe('2027-05-14')
  })

  it('is null once every game is final', () => {
    expect(seasonThrough([g('2026-08-30', 'final'), g('2026-09-06', 'final')], '2026-12-15')).toBeNull()
  })

  // A game left "scheduled" on a past date was never played and will not be (regularSeasonOver's reading).
  it('ignores a scheduled game left on a past date', () => {
    expect(seasonThrough([g('2026-09-06', 'final'), g('2026-09-01', 'scheduled')], '2026-12-15')).toBeNull()
  })

  it('is null before any game is final', () => {
    expect(seasonThrough([g('2027-05-20', 'scheduled')], '2027-05-01')).toBeNull()
  })
})
