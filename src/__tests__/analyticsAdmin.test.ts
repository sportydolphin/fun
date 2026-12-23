import { describe, it, expect } from 'vitest'
import {
  groupActions, buildFunnels, HOME_FUNNELS, eventInfo, EVENT_INFO,
  deltaPct, formatDelta, formatCount, formatShare,
  trimLeadingEmpty, prettyEvent, seriesPoints, shortDate,
} from '../lib/analyticsAdmin'

describe('deltaPct', () => {
  it('measures the change against the previous window', () => {
    expect(deltaPct(150, 100)).toBe(50)
    expect(deltaPct(50, 100)).toBe(-50)
    expect(deltaPct(100, 100)).toBe(0)
  })

  it('is null when there is no previous window to compare against', () => {
    // Not 0 (which would claim "flat") and not Infinity (which would render as "+∞%").
    // The events table is 12 days old, so most 30-day comparisons hit this.
    expect(deltaPct(500, 0)).toBeNull()
    expect(deltaPct(0, 0)).toBeNull()
  })
})

describe('formatDelta', () => {
  it('signs the number and marks an unknown baseline', () => {
    expect(formatDelta(12.4)).toBe('+12%')
    expect(formatDelta(-4.6)).toBe('−5%')
    expect(formatDelta(null)).toBe('—')
  })

  it('reads sub-half-percent movement as flat rather than signing noise', () => {
    expect(formatDelta(0.3)).toBe('0%')
    expect(formatDelta(-0.2)).toBe('0%')
  })

  it('switches a near-zero-baseline blowup to a multiple instead of a five-digit percent', () => {
    // 15207% is the bracket card the day the fan-awards ballot was shared: prev was tiny, so
    // the percent is noise. cur/prev ≈ 153x reads as "brand new", which is the truth.
    expect(formatDelta(15207)).toBe('×153')
    expect(formatDelta(900)).toBe('+900%') // still a percent just under the switch
    expect(formatDelta(1000)).toBe('×11')  // the switch itself
  })
})

describe('formatCount', () => {
  it('keeps small counts exact and abbreviates above a thousand', () => {
    expect(formatCount(0)).toBe('0')
    expect(formatCount(999)).toBe('999')
    expect(formatCount(1200)).toBe('1.2k')
    expect(formatCount(2000)).toBe('2k')
    expect(formatCount(10_973)).toBe('11k')
  })
})

describe('formatShare', () => {
  it('keeps a decimal on the small rates the dashboard actually watches', () => {
    // Discord joins land near 8% and signed-in share near 4%; whole percent would hide
    // exactly the movement these tiles exist to show.
    expect(formatShare(102, 1227)).toBe('8.3%')
    expect(formatShare(54, 1271)).toBe('4.2%')
  })

  it('rounds once the rate is big enough not to need the decimal', () => {
    expect(formatShare(1, 2)).toBe('50%')
  })

  it('does not divide by zero', () => {
    expect(formatShare(0, 0)).toBe('—')
  })
})

describe('trimLeadingEmpty', () => {
  const d = (date: string, events: number) => ({ date, events })

  it('drops the blank stretch before the data starts', () => {
    expect(trimLeadingEmpty([d('a', 0), d('b', 0), d('c', 5), d('d', 7)]))
      .toEqual([d('c', 5), d('d', 7)])
  })

  it('keeps a zero day inside the data: a quiet day is a real reading', () => {
    expect(trimLeadingEmpty([d('a', 5), d('b', 0), d('c', 7)]))
      .toEqual([d('a', 5), d('b', 0), d('c', 7)])
  })

  it('leaves an all-empty series alone rather than returning nothing to draw', () => {
    const all = [d('a', 0), d('b', 0)]
    expect(trimLeadingEmpty(all)).toEqual(all)
    expect(trimLeadingEmpty([])).toEqual([])
  })
})

describe('prettyEvent', () => {
  it('turns a snake_case event name into a label', () => {
    expect(prettyEvent('wpbl_player_opened')).toBe('Wpbl player opened')
    expect(prettyEvent('login')).toBe('Login')
  })
})

describe('shortDate', () => {
  it('reads the date as written, with no timezone shift', () => {
    // Parsing '2026-08-05' via `new Date(iso)` treats it as UTC midnight, which renders as
    // Aug 4 anywhere west of Greenwich: the off-by-one that makes a chart axis lie.
    expect(shortDate('2026-08-05')).toBe('Aug 5')
    expect(shortDate('2026-12-31T00:00:00Z')).toBe('Dec 31')
  })
})

describe('seriesPoints', () => {
  it('scales the peak to the top of the box and the floor to the bottom', () => {
    const { points, max } = seriesPoints([0, 5, 10], 100, 50)
    expect(max).toBe(10)
    expect(points).toBe('0.0,50.0 50.0,25.0 100.0,0.0')
  })

  it('pins a flat series to the floor instead of dividing by its zero range', () => {
    const { points, max } = seriesPoints([0, 0, 0], 100, 50)
    expect(max).toBe(0)
    expect(points).toBe('0.0,50.0 50.0,50.0 100.0,50.0')
    expect(points).not.toContain('NaN')
  })

  it('centers a single point rather than collapsing it onto the y-axis', () => {
    expect(seriesPoints([4], 100, 50).points).toBe('50.0,0.0')
  })

  it('has nothing to draw for an empty series', () => {
    expect(seriesPoints([], 100, 50)).toEqual({ points: '', max: 0 })
  })

  it('insets by the padding so a peak stroke is not clipped at the edge', () => {
    const { points } = seriesPoints([0, 10], 100, 50, 4)
    expect(points).toBe('0.0,46.0 100.0,4.0')
  })
})

describe('the event catalog', () => {
  const ev = (event: string, events: number, browsers: number) =>
    ({ event, events, browsers, users: 0, prev_events: 0, prev_browsers: 0 })

  it('labels every name the client can send', async () => {
    // A name added to EVENTS and not to the catalog still shows (under Other), so this is a
    // nudge rather than a guard: it fails the day someone forgets, while the page keeps working.
    const { EVENTS } = await import('../lib/analytics')
    const missing = Object.values(EVENTS).filter(n => !(n in EVENT_INFO))
    expect(missing).toEqual([])
  })

  it('groups actions by area, busiest first, leaving out impressions, retired names and zeros', () => {
    const groups = groupActions([
      ev('wpbl_team_opened', 300, 80), ev('wpbl_player_opened', 700, 140),
      ev('wpbl_bracket_shown', 3000, 820), ev('wpbl_mvp_shown', 7, 3), ev('wpbl_searched', 0, 0),
      ev('something_new', 4, 2),
    ])
    expect(groups.map(g => g.group)).toEqual(['Players & teams', 'Other'])
    expect(groups[0].rows.map(r => r.event)).toEqual(['wpbl_player_opened', 'wpbl_team_opened'])
    expect(groups[1].rows[0].label).toBe(eventInfo('something_new').label)
  })

  it('reads each Home card as browsers that saw it against browsers that used it', () => {
    const rows = buildFunnels([
      { seen: 'wpbl_bracket_shown', seen_browsers: 820, used_browsers: 41 },
      { seen: 'discord_shown', seen_browsers: 0, used_browsers: 0 },
    ])
    // A card nobody saw in the range is left out rather than drawn at 0 of 0.
    expect(rows).toEqual([{ label: 'Bracket', verb: 'opened a series or team', seen: 820, used: 41 }])
  })

  it('counts the Compare card only from Home', () => {
    // The card read 220% while opens from a player page counted as the card working (Nov 12, 2026).
    expect(HOME_FUNNELS.find(f => f.label === 'Compare card')?.from).toEqual(['home'])
  })
})

describe('engaged and sources', () => {
  it('counts nothing as engagement that a page does by loading', async () => {
    const { PASSIVE_EVENTS, ARRIVALS, EVENT_INFO: info } = await import('../lib/analyticsAdmin')
    for (const a of ARRIVALS) expect(PASSIVE_EVENTS).toContain(a)
    expect(PASSIVE_EVENTS).toContain('landed')
    expect(PASSIVE_EVENTS).toContain('web_vitals')
    expect(PASSIVE_EVENTS).not.toContain('wpbl_player_opened')
    // An arrival names an event the catalog knows, or the value it carries.
    for (const a of ARRIVALS) expect(a.split(':')[0] in info).toBe(true)
  })

  it('names a source by site, with a tagged link first and no referrer as direct or the app', async () => {
    const { sourceLabel } = await import('../lib/analyticsAdmin')
    expect(sourceLabel('google.co.uk', null, false)).toBe('Google')
    expect(sourceLabel('com.google.android.googlequicksearchbox', null, false)).toBe('Google')
    expect(sourceLabel('com.google.android.gm', null, false)).toBe('Gmail')
    expect(sourceLabel('l.instagram.com', null, false)).toBe('Instagram')
    expect(sourceLabel('t.co', null, false)).toBe('X')
    expect(sourceLabel('example.org', null, false)).toBe('example.org')
    expect(sourceLabel('t.co', 'bluesky', false)).toBe('Bluesky')
    expect(sourceLabel(null, 'newsletter', false)).toBe('newsletter')
    expect(sourceLabel(null, 'short', false)).toBe('Short links')
    expect(sourceLabel('self', null, false)).toBe('This site')
    expect(sourceLabel(null, null, true)).toBe('Installed app')
    expect(sourceLabel(null, null, false)).toBe('Direct')
  })

  it('merges hosts under one name, busiest first', async () => {
    const { groupSources } = await import('../lib/analyticsAdmin')
    const g = groupSources([
      { ref: 'google.com', utm: null, app: false, browsers: 5, loads: 6, new: 4, engaged: 2 },
      { ref: 'bing.com', utm: null, app: false, browsers: 7, loads: 7, new: 7, engaged: 1 },
      { ref: 'google.ca', utm: null, app: false, browsers: 3, loads: 3, new: 3, engaged: 3 },
    ])
    expect(g.map(x => [x.label, x.browsers, x.engaged])).toEqual([['Google', 8, 5], ['Bing', 7, 1]])
  })

  it('compares a range only when the window before it is wholly recorded', async () => {
    const { previousRecorded } = await import('../lib/analyticsAdmin')
    const now = new Date(2026, 11, 22, 18)
    expect(previousRecorded('2026-09-22', 30, now)).toBe(true)
    // 45 days back twice starts on Sep 24, 46 on Sep 22, the partial first day itself.
    expect(previousRecorded('2026-09-22', 45, now)).toBe(true)
    expect(previousRecorded('2026-09-22', 46, now)).toBe(false)
    expect(previousRecorded('2026-09-22', 90, now)).toBe(false)
  })

  it('ranks actions by visitors, without arrivals or the site\'s own housekeeping', async () => {
    const { topActions } = await import('../lib/analyticsAdmin')
    const row = (event: string, browsers: number) => ({ event, events: browsers * 2, browsers, users: 0, prev_events: 0, prev_browsers: 0 })
    expect(topActions([
      row('wpbl_player_opened', 37), row('app_updated', 377), row('wpbl_stats_board', 260),
      row('wpbl_home_players_shown', 633), row('game_center_opened', 70),
    ], 5).map(a => a.event)).toEqual(['game_center_opened', 'wpbl_player_opened'])
  })

  it('sends this browser\'s id only when the owner is left out', async () => {
    const { meFilter } = await import('../lib/analyticsAdmin')
    expect(meFilter(false)).toEqual({ exclude_me: false, me_sessions: [] })
    expect(meFilter(true).exclude_me).toBe(true)
    expect(meFilter(true).me_sessions).toHaveLength(1)
  })

  it('averages a trailing week, and draws nothing before there is one', async () => {
    const { rollingMean } = await import('../lib/analyticsAdmin')
    expect(rollingMean([7, 7, 7, 7, 7, 7, 7, 14])).toEqual([null, null, null, null, null, null, 7, 8])
  })
})
