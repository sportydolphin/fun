// @vitest-environment jsdom
import { afterEach, describe, it, expect } from 'vitest'
import { wpblUrlFor, type WpblSnap } from '../app/snapshot'

// The shell rewrites the address as the section mounts, before Scores draws, so a shared link's
// filters survive only if wpblUrlFor carries them, and only onto the tab that owns them.
const url = (view: WpblSnap['view']) =>
  wpblUrlFor({ view, team: null, game: null, player: null }, { players: [], games: [], teams: [], pickedSeason: null })

afterEach(() => { window.history.replaceState(null, '', '/') })

describe('Scores filters in the address', () => {
  it('stay on a cold load', () => {
    window.history.replaceState(null, '', '/wpbl/schedule?team=bos&games=postseason&x=1')
    expect(url('schedule')).toBe('/wpbl/schedule?team=bos&games=postseason')
  })
  it('do not follow the reader to Stats, nor a Stats team to Scores', () => {
    window.history.replaceState(null, '', '/wpbl/schedule?team=bos')
    expect(url('stats')).toBe('/wpbl/stats')
    window.history.replaceState(null, '', '/wpbl/stats?team=BOS')
    expect(url('schedule')).toBe('/wpbl/schedule')
    expect(url('stats')).toBe('/wpbl/stats?team=BOS')
  })
})
