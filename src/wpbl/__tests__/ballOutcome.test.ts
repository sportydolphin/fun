import { describe, expect, it } from 'vitest'
import { ballOutcome } from '../ballOutcome'

describe('ballOutcome', () => {
  it("names the play's result the way a box score does", () => {
    expect(ballOutcome({ event_type: 'home_run', narrative: null })).toBe('Home run')
    expect(ballOutcome({ event_type: 'flyout', narrative: null })).toBe('Flyout')
  })
  it('reads the feed\'s unknown rows that are plate appearances', () => {
    expect(ballOutcome({ event_type: 'unknown', narrative: 'Jo Lee reached first on an error by ss (1-1)' })).toBe('Reached on error')
    expect(ballOutcome({ event_type: 'unknown', narrative: 'Substitution' })).toBeNull()
  })
  it("names the feed's catch-all outs from the narrative", () => {
    expect(ballOutcome({ event_type: 'out', narrative: 'Jo Lee grounded into double play 2b to ss to 1b (2-2 BKBF); Al Poe out on the play.' })).toBe('Double play')
    expect(ballOutcome({ event_type: 'out', narrative: 'Jo Lee out at first 1b to p (1-1 BF).' })).toBe('Groundout')
    expect(ballOutcome({ event_type: 'out', narrative: 'Al Poe out at second c to ss, caught stealing.' })).toBeNull()
  })
})
