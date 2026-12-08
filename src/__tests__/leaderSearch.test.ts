import { describe, expect, it } from 'vitest'
import { MLB_CAREER_RANKABLE, clubPageSuggestions, finderSuggestions, leaderSuggestions, matchupSuggestions, recordSuggestions } from '../finderSearch'
import { CAREER_SORTS } from '../mlb/api'
import { gameRow } from '../lib/gameRow'

describe('leaderSuggestions', () => {
  it('links a WPBL ranking to the Players table sorted on that column', () => {
    const [r] = leaderSuggestions('wpbl', 'most hr 2026')
    expect(r.title).toBe('Most home runs')
    expect(r.href).toBe('/wpbl/stats?board=players&side=hitting&sort=hr&dir=desc&season=2026')
  })

  it('uses the MLB table\'s own column names', () => {
    const [r] = leaderSuggestions('mlb', 'strikeout leaders')
    // The batters' strikeouts rank too, so the title says whose these are.
    expect(r.title).toBe('Most strikeouts by a pitcher')
    expect(r.href).toBe('/mlb/stats?lb=pitching&sort=k')
  })

  it('keeps an initialism in capitals', () => {
    expect(leaderSuggestions('wpbl', 'lowest era')[0].title).toBe('Lowest ERA')
  })

  it("ranks the Pitching table's Relief and Situational columns", () => {
    expect(leaderSuggestions('wpbl', 'most holds')[0].href).toBe('/wpbl/stats?board=players&side=pitching&sort=hld&dir=desc')
    expect(leaderSuggestions('wpbl', 'most blown saves')[0].href).toContain('sort=bs&dir=desc')
    expect(leaderSuggestions('wpbl', 'leadoff obp')[0].title).toBe('Lowest leadoff OBP')
    expect(leaderSuggestions('wpbl', 'most shutdowns')[0].title).toBe('Most shutdowns')
  })

  it('offers no row for a stat the table has no column for', () => {
    expect(leaderSuggestions('mlb', 'most holds')).toEqual([])
  })
})

describe('all-time rankings', () => {
  it('links MLB to the all-time board', () => {
    const [r] = leaderSuggestions('mlb', 'most hr all time')
    expect(r.href).toBe('/mlb/stats?season=all&sort=hr&dir=desc')
    expect(r.subtitle).toBe('Hitting · All time')
    expect(leaderSuggestions('mlb', 'career era leaders')[0].href).toBe('/mlb/stats?lb=pitching&season=all&sort=era')
  })

  it('offers MLB nothing the all-time board cannot rank honestly', () => {
    // It holds the top 100 on each career sort, so the bottom of a counting stat is not on it.
    expect(leaderSuggestions('mlb', 'fewest hr all time')).toEqual([])
    expect(leaderSuggestions('mlb', 'most hit by pitch all time')).toEqual([])
    // A rate is fetched from both ends.
    expect(leaderSuggestions('mlb', 'worst era all time')).toHaveLength(1)
  })

  it('every MLB all-time row is a sort the board actually fetches', () => {
    for (const side of ['hitting', 'pitching'] as const) {
      for (const [field, { stat, orders }] of Object.entries(MLB_CAREER_RANKABLE[side])) {
        for (const order of orders) {
          expect(CAREER_SORTS[side].some(s => s.field === stat && s.order === order), `${side} ${field} ${order}`).toBe(true)
        }
      }
    }
  })

  it('answers WPBL with its one table while the league has one season', () => {
    const [r] = leaderSuggestions('wpbl', 'most hr all time', { seasonCount: 1 })
    expect(r.href).toBe('/wpbl/stats?board=players&side=hitting&sort=hr&dir=desc')
    expect(r.subtitle).toBe('Hitting · All time, one season so far')
    expect(leaderSuggestions('wpbl', 'most hr all time')).toEqual([])
  })

  // Dec 3, 2026: from the second season, the table's "All seasons".
  it('opens WPBL\'s All seasons table from the second season', () => {
    const [r] = leaderSuggestions('wpbl', 'most hr all time', { seasonCount: 2 })
    expect(r.href).toBe('/wpbl/stats?board=players&side=hitting&sort=hr&dir=desc&season=all')
    expect(r.subtitle).toBe('Hitting · All time')
    expect(leaderSuggestions('wpbl', 'career era leaders', { seasonCount: 2 })[0].href)
      .toBe('/wpbl/stats?board=players&side=pitching&sort=era&season=all')
    expect(leaderSuggestions('wpbl', 'highest ops+ ever', { seasonCount: 2 })[0].href)
      .toBe('/wpbl/stats?board=players&side=hitting&sort=opsPlus&dir=desc&season=all')
  })

  it('offers no row for what All seasons dashes: Overall and the play log\'s columns', () => {
    for (const q of ['most war all time', 'highest wrc+ all time', 'career woba leaders', 'lowest fip ever', 'highest ground ball rate all time']) {
      expect(leaderSuggestions('wpbl', q, { seasonCount: 2 }), q).toEqual([])
    }
    // The same questions for one season still answer.
    expect(leaderSuggestions('wpbl', 'highest wrc+', { seasonCount: 2 })).toHaveLength(1)
  })
})

// Dec 3, 2026: "most hr in a game ever" answered only by ignoring "ever".
describe('a record ever', () => {
  const rows = (q: string, section: 'wpbl' | 'mlb' = 'wpbl') => recordSuggestions(section, q).map(r => [r.title, r.href])

  it('asks Find over every season, each game its own row', () => {
    expect(rows('most hr in a game ever')).toEqual([
      ['Most home runs in a game ever', '/wpbl/stats?board=find&side=hitting&q=hr.gte.1&season=all'],
      ['Most home runs allowed in a game ever', '/wpbl/stats?board=find&side=pitching&q=hr.gte.1&season=all'],
    ])
    expect(rows('most strikeouts in a game all time')[0][1]).toBe('/wpbl/stats?board=find&side=pitching&q=so.gte.1&season=all')
    expect(rows('most hits in any game')[0][1]).toBe('/wpbl/stats?board=find&side=hitting&q=h.gte.1&season=all')
    expect(rows('most hr in an inning ever')[0][1]).toBe('/wpbl/stats?board=find&side=hitting&q=inning~hr.gte.1&season=all')
  })

  it('reads the best season ever as a record, and "ever" alone as the career', () => {
    for (const q of ['most hr in a season ever', 'most hr in any season']) {
      expect(rows(q), q).toEqual([['Most home runs in a season ever', '/wpbl/stats?board=find&side=hitting&q=season~hr.gte.1&season=all']])
      expect(leaderSuggestions('wpbl', q, { seasonCount: 2 }), q).toEqual([])
    }
    expect(rows('most hr ever')).toEqual([])
    expect(leaderSuggestions('wpbl', 'most hr ever', { seasonCount: 2 })[0].href).toContain('season=all')
  })

  it('lets a year typed beside it win, and offers MLB nothing', () => {
    expect(rows('most walks in a game 2026 ever')[0][1]).toBe('/wpbl/stats?board=find&side=hitting&q=bb.gte.1&season=2026')
    expect(rows('most hr in a game ever', 'mlb')).toEqual([])
    expect(rows('most hr in a game', 'mlb')).toHaveLength(1)
  })
})

describe('a year on a Find link', () => {
  it('carries the season to the board', () => {
    expect(finderSuggestions('wpbl', '3 hits 2026')[0].href).toContain('season=2026')
  })
})

describe('clubPageSuggestions', () => {
  it('opens a WPBL team page at the part asked for, and standings on its tab', () => {
    expect(clubPageSuggestions('wpbl', 'Firebells roster')).toEqual([{
      key: 'club-SF-roster', title: 'San Francisco Firebells roster', href: '/wpbl/teams/firebells', scrollTo: 'roster',
    }])
    expect(clubPageSuggestions('wpbl', 'SF standings')[0]).toMatchObject({ href: '/wpbl/standings', scrollTo: null })
  })

  it("sends MLB stats to the team page's leaders, its nearest part", () => {
    expect(clubPageSuggestions('mlb', 'Dodgers stats')[0]).toMatchObject({
      title: 'Los Angeles Dodgers team leaders', href: '/mlb/teams/dodgers', scrollTo: 'leaders',
    })
  })
})

describe('matchupSuggestions', () => {
  it('links two WPBL teams to their season series page, one URL whichever order', () => {
    expect(matchupSuggestions('wpbl', 'Hunters vs Firebells')).toEqual([
      { key: 'matchup-/wpbl/series/firebells-vs-hunters', title: 'Hunters vs Firebells', href: '/wpbl/series/firebells-vs-hunters' },
    ])
  })

  it('offers none for a single game, or on MLB, which has no such page', () => {
    expect(matchupSuggestions('wpbl', 'Hunters vs Firebells sep 9')).toEqual([])
    expect(matchupSuggestions('mlb', 'Cubs vs Cardinals')).toEqual([])
  })
})

describe('gameRow', () => {
  it('reads a played game with its score and an unplayed one without', () => {
    expect(gameRow({ away: 'SF', home: 'NY', awayScore: 6, homeScore: 4, state: 'final', date: '2026-09-09', href: '/g' }))
      .toEqual({ title: 'SF 6 at NY 4', subtitle: 'Final · Sep 9, 2026', href: '/g' })
    expect(gameRow({ away: 'SF', home: 'NY', awayScore: null, homeScore: null, state: 'scheduled', date: '2027-05-01', href: '/g' }).title)
      .toBe('SF at NY')
  })
})
