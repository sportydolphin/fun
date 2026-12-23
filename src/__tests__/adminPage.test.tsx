import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  EMPTY_OVERVIEW, EMPTY_GROWTH, EMPTY_STATS_BOARDS, EMPTY_ENTRY_POINTS, EMPTY_PAGE_USAGE, EMPTY_WEB_VITALS, EMPTY_MLB_USAGE,
  EMPTY_AUDIENCE, EMPTY_TRAFFIC_SOURCES, EMPTY_BRIEFING,
  type AnalyticsBundle, type Briefing, type TrafficSources,
} from '../lib/analyticsAdmin'

// /admin is behind an owner gate, so it is the one page that cannot be checked by opening a
// browser. This is the substitute: the three groups exist, they show what belongs to each of
// them and nothing that belongs to another, and the range filter is only offered where it
// actually applies.

const bundle = (over: Partial<AnalyticsBundle> = {}): AnalyticsBundle => ({
  overview: EMPTY_OVERVIEW,
  events: [],
  tabs: [],
  statsBoards: EMPTY_STATS_BOARDS,
  entryPoints: EMPTY_ENTRY_POINTS,
  players: [],
  growth: EMPTY_GROWTH,
  pages: EMPTY_PAGE_USAGE,
  vitals: EMPTY_WEB_VITALS,
  mlb: EMPTY_MLB_USAGE,
  audience: EMPTY_AUDIENCE,
  sources: EMPTY_TRAFFIC_SOURCES,
  funnels: [],
  ...over,
})

const fetchAnalytics = vi.fn(async () => bundle())
const fetchBriefing = vi.fn(async (): Promise<Briefing> => EMPTY_BRIEFING)
let openFeedback: number | null = 0
let overviewSources: TrafficSources = EMPTY_TRAFFIC_SOURCES

vi.mock('../lib/analyticsAdmin', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/analyticsAdmin')>()
  return {
    ...actual,
    fetchAnalytics: (...a: unknown[]) => fetchAnalytics(...(a as [])),
    fetchBriefing: () => fetchBriefing(),
    fetchDailyTrend: async () => [],
    fetchOverview: async () => ({ ...EMPTY_OVERVIEW, series: [
      { date: '2026-11-08', events: 90, browsers: 40, users: 0 }, { date: '2026-11-09', events: 50, browsers: 21, users: 0 },
      { date: '2026-11-10', events: 60, browsers: 30, users: 0 },
    ] }),
    fetchTrafficSources: async () => overviewSources,
    fetchTopPlayers: async () => [],
    fetchEventCounts: async () => [],
  }
})

// The operational half reads tables directly rather than through an RPC wrapper, so the
// health hook is stubbed at the module boundary instead of mocking supabase's query builder.
vi.mock('../AdminPanel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../AdminPanel')>()
  return {
    ...actual,
    useOpsHealth: () => ({
      payroll: null,
      ingest: { ran_at: new Date().toISOString(), ok: true, mode: 'active', games: 3, boxscores: 6, error_count: 0 },
      validation: null,
      tracking: null,
      predictions: 1234,
      heartbeats: [],
      loading: false,
      reload: () => {},
    }),
    AdminTools: () => <div data-testid="admin-tools">tools</div>,
    useOpenFeedback: () => openFeedback,
  }
})

const { default: AdminPage } = await import('../AdminPage')

const renderPage = () => render(<AdminPage />)

// The group and range live in the address. Most of these are about Audience, so each test starts
// there; the Overview ones start from a bare /admin.
beforeEach(() => { localStorage.clear(); overviewSources = EMPTY_TRAFFIC_SOURCES; window.history.replaceState(null, '', '/admin?tab=audience'); fetchAnalytics.mockClear(); fetchBriefing.mockReset(); fetchBriefing.mockResolvedValue(EMPTY_BRIEFING); openFeedback = 0 })

describe('AdminPage groups', () => {
  it('keeps the range filter to Audience, the one tab it applies to', async () => {
    renderPage()
    expect(await screen.findByText('Activity')).toBeInTheDocument()
    expect(screen.getByText('30d')).toBeInTheDocument()
    expect(screen.queryByText('WPBL ingest')).not.toBeInTheDocument()
    expect(screen.queryByTestId('admin-tools')).not.toBeInTheDocument()
  })

  it('shows pipeline health from the Audience group, so trouble needs no scrolling', async () => {
    renderPage()
    await screen.findByText('Activity')
    // One line: what needs a look by name, the rest as counts. Here nothing does.
    expect(screen.getByRole('button', { name: /Pipelines: all fine/ })).toBeInTheDocument()
    expect(screen.getByText(/1 fresh/)).toBeInTheDocument()
  })

  it('keeps the open group and range in the address, so a refresh lands in the same place', async () => {
    window.history.replaceState(null, '', '/admin?tab=tools')
    renderPage()
    expect(await screen.findByTestId('admin-tools')).toBeInTheDocument()
    await userEvent.click(screen.getByText('Audience'))
    await userEvent.click(await screen.findByText('7d'))
    expect(window.location.search).toBe('?tab=audience&range=7')
  })

  it('swaps to Health, where the strip stands down and the detail takes over', async () => {
    renderPage()
    await screen.findByText('Activity')
    await userEvent.click(screen.getByText('Health'))

    expect(screen.getByText('Pipelines')).toBeInTheDocument()
    // Healthy, so it is behind the count until asked for.
    expect(screen.queryByText('WPBL ingest')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /running normally/ }))
    expect(screen.getByText('WPBL ingest')).toBeInTheDocument()
    // The strip is the same four states; showing it above its own detail would be noise.
    expect(screen.queryByRole('button', { name: /Open Health/ })).not.toBeInTheDocument()
    // The range chips belong to the audience numbers and mean nothing here.
    expect(screen.queryByText('30d')).not.toBeInTheDocument()
    expect(screen.queryByText('Activity')).not.toBeInTheDocument()
  })

  it('swaps to Manage without re-fetching the analytics bundle', async () => {
    renderPage()
    await screen.findByText('Activity')
    const before = fetchAnalytics.mock.calls.length

    await userEvent.click(screen.getByText('Manage'))
    expect(screen.getByTestId('admin-tools')).toBeInTheDocument()
    expect(screen.queryByText('Activity')).not.toBeInTheDocument()
    expect(fetchAnalytics.mock.calls.length).toBe(before)
  })

  // The photo notification and older links name the page inside Manage, never Manage itself.
  it('opens a page inside Manage from its own address, with its row of pages', () => {
    window.history.replaceState(null, '', '/admin?tab=tools')
    renderPage()
    expect(screen.getByTestId('admin-tools')).toBeInTheDocument()
    expect(screen.getByText('Manage')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('Feedback and users')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('Rosters')).toBeInTheDocument()
  })

  it('shows a league only the cards that count it', async () => {
    renderPage()
    await screen.findByText('Activity')
    expect(screen.getByText('MLB: what gets used')).toBeInTheDocument()
    await userEvent.click(screen.getByText('MLB'))
    expect(screen.queryByText('Stats: which board')).not.toBeInTheDocument()
    expect(screen.queryByText('Navigation')).not.toBeInTheDocument()
    expect(screen.getByText('MLB: what gets used')).toBeInTheDocument()
    await userEvent.click(screen.getByText('WPBL'))
    expect(screen.getByText('Stats: which board')).toBeInTheDocument()
    expect(screen.queryByText('MLB: what gets used')).not.toBeInTheDocument()
    // Whole-site numbers stay, and say so.
    expect(screen.getByRole('button', { name: /Page speed.*WPBL and MLB/ })).toBeInTheDocument()
  })
})

describe('AdminPage events list', () => {
  const manyEvents = Array.from({ length: 20 }, (_, i) => ({
    event: `event_${i}`, events: 100 - i, browsers: 5, users: 1, prev_events: 0, prev_browsers: 0,
  }))

  // The raw list lives in the closed "All events" card at the foot of the page; the cards above
  // it read the same rows through the catalog. Scoped to that card, since an unlabeled name also
  // appears under "Other" in What people do.
  it('keeps the raw list folded, with a head of the long tail and the rest one tap away', async () => {
    fetchAnalytics.mockResolvedValueOnce(bundle({ events: manyEvents }))
    renderPage()

    const header = await screen.findByRole('button', { name: /All events/ })
    expect(header).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(header)
    const card = header.parentElement!
    expect(within(card).getByText('Event 0')).toBeInTheDocument()
    expect(within(card).queryByText('Event 15')).not.toBeInTheDocument()

    await userEvent.click(within(card).getByText('Show all 20'))
    expect(within(card).getByText('Event 15')).toBeInTheDocument()
    expect(within(card).getByText('Show fewer')).toBeInTheDocument()
  })
})

describe('AdminPage readable cards', () => {
  const ev = (event: string, events: number, browsers: number) =>
    ({ event, events, browsers, users: 0, prev_events: 0, prev_browsers: 0 })

  // Before the first read lands the cards held the empty bundle and said so: "0 browsers", "No
  // activity in this range" (Nov 12, 2026). They say Loading instead.
  it('says Loading, not zero, before the range has been read', async () => {
    fetchAnalytics.mockImplementationOnce(() => new Promise<AnalyticsBundle>(() => {}))
    renderPage()
    const header = await screen.findByRole('button', { name: /Activity/ })
    expect(within(header).getByText('Loading')).toBeInTheDocument()
    expect(screen.queryByText(/visitors, .* events/)).not.toBeInTheDocument()
  })

  it('reads a Home impression against the action that says its card worked', async () => {
    fetchAnalytics.mockResolvedValueOnce(bundle({ funnels: [
      { seen: 'wpbl_league_card_shown', seen_browsers: 800, used_browsers: 26 },
    ] }))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Home cards/ }))
    expect(screen.getByText('League card')).toBeInTheDocument()
    expect(screen.getByText('26 of 800 visitors who saw it opened it')).toBeInTheDocument()
    expect(screen.getByText('3.3%')).toBeInTheDocument()
  })

  it('lists what people did in plain words, without impressions or retired names', async () => {
    fetchAnalytics.mockResolvedValueOnce(bundle({ events: [
      ev('wpbl_player_opened', 700, 140), ev('wpbl_bracket_shown', 3000, 820), ev('wpbl_mvp_shown', 7, 3),
    ] }))
    renderPage()
    const header = await screen.findByRole('button', { name: /What people do/ })
    fireEvent.click(header)
    const card = header.parentElement!
    expect(within(card).getByText('Opened a player')).toBeInTheDocument()
    expect(within(card).queryByText('Bracket shown')).not.toBeInTheDocument()
    expect(within(card).queryByText('MVP race shown')).not.toBeInTheDocument()
  })

  // Real readers' page loads, graded the way Search Console grades them. Phones lead, since that is
  // where the site is slow when it is slow.
  it('leads Page speed with the phone, graded on Google’s lines', async () => {
    const row = (device: string | null, lcp: number, loads: number) => ({
      device, section: null, loads, lcp_p75: lcp, inp_p75: 120, cls_p75: 0.02, fcp_p75: 1500, ttfb_p75: 300,
      lcp_good: 0.6, inp_good: 0.9, cls_good: 1, fcp_good: 0.8, ttfb_good: 1,
    })
    fetchAnalytics.mockResolvedValueOnce(bundle({ vitals: { rows: [
      row(null, 3100, 50), row('desktop', 1900, 20), row('phone', 4400, 30),
    ] } }))
    renderPage()
    const head = await screen.findByRole('button', { name: /Page speed/ })
    expect(head.textContent).toContain('Phones: largest paint 4.4s (poor), 30 loads')
  })

  // A poor CLS score is only actionable with the element behind it, so the card names it, in the
  // heading's words first and the selector under it, on the route where it moved.
  it('names the largest layout shifts under Page speed', async () => {
    const row = { device: null, section: null, loads: 40, lcp_p75: 2000, inp_p75: 120, cls_p75: 0.27,
      fcp_p75: 1500, ttfb_p75: 300, lcp_good: 0.8, inp_good: 0.9, cls_good: 0.6, fcp_good: 0.8, ttfb_good: 1 }
    fetchAnalytics.mockResolvedValueOnce(bundle({ vitals: { rows: [row], shifts: { over: 12, named: 9, rows: [
      { section: 'mlb', device: 'desktop', route: '/mlb/standings', target: 'div.MuiCard-root>div',
        label: 'Standings', loads: 5, shift_p50: 0.18, after_load: 0.8 },
    ] } } }))
    renderPage()
    const head = await screen.findByRole('button', { name: /Page speed/ })
    fireEvent.click(head)
    const card = head.parentElement!
    expect(within(card).getByText('12 loads over CLS 0.1; 9 name the element that moved most.')).toBeInTheDocument()
    expect(within(card).getByText('Standings · Desktop, /mlb/standings')).toBeInTheDocument()
    expect(within(card).getByText('div.MuiCard-root>div')).toBeInTheDocument()
  })

  it('says Page speed has nothing yet rather than drawing empty numbers', async () => {
    renderPage()
    const head = await screen.findByRole('button', { name: /Page speed/ })
    expect(head.textContent).toContain('No reports yet')
  })

  it('shows the offseason pages by page, in their own words', async () => {
    fetchAnalytics.mockResolvedValueOnce(bundle({ pages: {
      sections: [{ page: 'season', section: 'Final standings', events: 40, browsers: 30 }],
      opens: [{ page: 'season', section: 'batting_leaders', kind: 'player', events: 9, browsers: 7 }],
      controls: [{ page: 'photos', control: 'category', events: 5, browsers: 4 }],
    } }))
    renderPage()
    const head = await screen.findByRole('button', { name: /Offseason pages/ })
    fireEvent.click(head)
    const card = head.parentElement!
    expect(await within(card).findByText('Season recap')).toBeInTheDocument()
    expect(within(card).getByText('Final standings')).toBeInTheDocument()
    expect(within(card).getByText('Batting leaders → player')).toBeInTheDocument()
    expect(within(card).getByText('Photos')).toBeInTheDocument()
    expect(within(card).getByText('Category')).toBeInTheDocument()
  })
  // The MLB card is read to decide what the section keeps, so it leads with the card most USED,
  // not the one most seen, and names cards in words rather than their ids.
  it('ranks MLB Home cards by use, in their own words', async () => {
    fetchAnalytics.mockResolvedValueOnce(bundle({ mlb: {
      cards: [
        { card: 'scoreboard', seen: 40, used: 5 },
        { card: 'milestones', seen: 20, used: 9 },
        { card: 'report_lowest_payroll', seen: 10, used: 1 },
      ],
      tabs: [{ view: 'stats', via: 'pill', events: 7, browsers: 5 }],
      opens: [{ kind: 'player', from: 'home', events: 12, browsers: 8 }],
    } }))
    renderPage()
    const head = await screen.findByRole('button', { name: /MLB: what gets used/ })
    await waitFor(() => expect(head.textContent).toContain('Milestone watch is the most used card, 9 visitors'))
    fireEvent.click(head)
    const card = head.parentElement!
    expect(within(card).getByText('Report: Lowest payroll')).toBeInTheDocument()
    expect(within(card).getByText('45% of those who saw it')).toBeInTheDocument()
    expect(within(card).getByText('Player from home')).toBeInTheDocument()
  })
})

describe('AdminPage range filter', () => {
  // A window with a real previous window to compare against, so the delta chips have
  // something to draw and their ABSENCE on the Today range is a real assertion.
  const busy = bundle({
    overview: {
      ...EMPTY_OVERVIEW,
      tz: 'UTC',
      series: [
        { date: '2026-08-23', events: 900, browsers: 90, users: 6 },
        { date: '2026-08-24', events: 800, browsers: 80, users: 5 },
      ],
      totals: { events: 1700, browsers: 170, users: 12, signed_in_browsers: 34 },
      prev:   { events: 1000, browsers: 100, users: 10, signed_in_browsers: 20 },
      active: { today: 41, week: 300, month: 900 },
    },
    events: [{ event: 'wpbl_searched', events: 50, browsers: 9, users: 2, prev_events: 25, prev_browsers: 5 }],
  })

  it('offers Today alongside the longer ranges, and asks the RPCs for one day', async () => {
    fetchAnalytics.mockResolvedValue(busy)
    renderPage()
    await screen.findByText('Activity')

    await userEvent.click(screen.getByRole('button', { name: 'Today' }))
    // days_back is the first argument of fetchAnalytics(days, league, tz).
    // The mock is declared with no parameters (it only ever returns a bundle), so its
    // recorded calls type as empty tuples. The arguments are real; the cast says so.
    const calls = fetchAnalytics.mock.calls as unknown as unknown[][]
    expect(calls[calls.length - 1][0]).toBe(1)
  })

  it('hides the change arrows on Today, because the window is a partial day', async () => {
    fetchAnalytics.mockResolvedValue(busy)
    renderPage()
    await screen.findByText('Activity')

    // 170 browsers against 100 is +70%, drawn on the tile and again on the event row.
    expect(screen.getAllByText('+70%').length).toBeGreaterThan(0)

    await userEvent.click(screen.getByRole('button', { name: 'Today' }))
    // Today-so-far against all of yesterday would read negative every morning, so the whole
    // comparison stands down rather than showing a red arrow that means nothing.
    expect(screen.queryByText('+70%')).not.toBeInTheDocument()
    expect(screen.getByText(/partial day/)).toBeInTheDocument()
  })

  it('replaces the day chart with the day itself when there is only one day to plot', async () => {
    fetchAnalytics.mockResolvedValue(bundle({
      overview: {
        ...EMPTY_OVERVIEW,
        series: [{ date: '2026-08-25', events: 640, browsers: 88, users: 4 }],
        totals: { events: 640, browsers: 88, users: 3, signed_in_browsers: 9 },
      },
    }))
    renderPage()
    // One full-height bar with the same date at both ends of the axis says less than the count.
    expect(await screen.findByText('88 visitors so far today')).toBeInTheDocument()
    expect(screen.queryByText(/Busiest day/)).not.toBeInTheDocument()
  })
})

describe('AdminPage retired cards', () => {
  it('no longer carries the Discord funnel, whose numbers froze on Aug 19, 2026', async () => {
    fetchAnalytics.mockResolvedValue(bundle())
    renderPage()
    await screen.findByText('Activity')

    expect(screen.queryByText(/Discord invite/)).not.toBeInTheDocument()
    // And the page must not be paying for the RPC behind it either.
    expect(screen.queryByText(/Sessions that saw the card/)).not.toBeInTheDocument()
  })
})

describe('AdminPage Overview', () => {
  const now: Briefing = {
    ...EMPTY_BRIEFING,
    date: '2026-11-10', browsers: 106, new: 91, engaged: 19, events: 1240,
    week: { from: '2026-11-03', to: '2026-11-09', browsers: 230, prev: 322 },
    pace: { median: 15, days: [48, 29, 15, 10, 14, 9, 15] },
  }
  beforeEach(() => { window.history.replaceState(null, '', '/admin') })

  it('is what a bare /admin opens on, and does not read the Audience reports', async () => {
    fetchBriefing.mockResolvedValue(now)
    renderPage()
    expect(await screen.findByText('230')).toBeInTheDocument()
    expect(screen.getByText('−29%')).toBeInTheDocument()
    expect(screen.getByText('322 the 7 days before')).toBeInTheDocument()
    expect(screen.getByText('usually 15 by now')).toBeInTheDocument()
    expect(screen.getByText('91 new, 15 returning')).toBeInTheDocument()
    expect(screen.getByText(/Busiest day: Nov 8/)).toBeInTheDocument()
    expect(fetchAnalytics).not.toHaveBeenCalled()
    expect(window.location.search).toBe('')
  })

  it('still opens Audience for a link from before Overview, which named a range and no tab', async () => {
    window.history.replaceState(null, '', '/admin?range=7')
    renderPage()
    expect(await screen.findByText('Activity')).toBeInTheDocument()
  })

  it('says Nothing when nothing needs the owner', async () => {
    fetchBriefing.mockResolvedValue(now)
    renderPage()
    expect(await screen.findByText('Nothing')).toBeInTheDocument()
  })

  it('names error screens and feedback, and opens the tab that handles them', async () => {
    fetchBriefing.mockResolvedValue({
      ...now, errors: { today: 2, today_browsers: 1, last_message: 'x is undefined', build: 'index-abc', on_build: 3 },
    })
    openFeedback = 2
    renderPage()
    expect(await screen.findByText(/2 today, 1 visitor · 3 since the last deploy/)).toBeInTheDocument()
    expect(screen.queryByText('Nothing')).not.toBeInTheDocument()
    await userEvent.click(screen.getByText('2 new'))
    expect(screen.getByTestId('admin-tools')).toBeInTheDocument()
  })

  it('names sources by site, without the loads that came from this one', async () => {
    const src = (ref: string | null, browsers: number) => ({ ref, utm: null, app: false, loads: browsers, browsers, new: 0, engaged: 0 })
    overviewSources = { since: '2026-11-11', routes: [], sources: [src('self', 50), src('google.com', 30), src('google.ca', 4), src(null, 12)] }
    renderPage()
    expect(await screen.findByText('Google')).toBeInTheDocument()
    expect(screen.getByText('34')).toBeInTheDocument()
    expect(screen.queryByText('This site')).not.toBeInTheDocument()
  })

  it('leaves the owner out until told otherwise, and remembers', async () => {
    renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Audience' }))
    await screen.findByText('Activity')
    const sent = () => (fetchAnalytics.mock.calls[fetchAnalytics.mock.calls.length - 1] as unknown[] | undefined)?.[3]
    expect(sent()).toMatchObject({ exclude_me: true })
    await userEvent.click(screen.getByRole('button', { name: 'Exclude me' }))
    await waitFor(() => expect(sent()).toMatchObject({ exclude_me: false }))
    expect(localStorage.getItem('sdAdminSearchExcludeMe')).toBe('0')
  })
})

describe('AdminPage audience', () => {
  it('splits the range into returning and engaged browsers, against the window before', async () => {
    fetchAnalytics.mockResolvedValue(bundle({
      overview: { ...EMPTY_OVERVIEW, totals: { events: 900, browsers: 200, users: 3, signed_in_browsers: 4 } },
      audience: {
        ...EMPTY_AUDIENCE,
        history_from: '2026-01-01',
        totals: { browsers: 200, new: 150, engaged: 60 },
        prev: { browsers: 100, new: 75, engaged: 30 },
        cohorts: [{ week: '2026-10-26', new: 220, back: 2, engaged: 48 }],
      },
    }))
    renderPage()
    expect(await screen.findByText('Returning')).toBeInTheDocument()
    expect(screen.getByText('150 new')).toBeInTheDocument()
    expect(screen.getByText('30% of visitors')).toBeInTheDocument()
    // 50 returning against 25, and 60 engaged against 30.
    expect(screen.getAllByText('+100%').length).toBe(2)
    expect(screen.getByText(/0.9% back within 7 days/)).toBeInTheDocument()
  })

  it('ranks sources by name, merging the hosts of one site', async () => {
    fetchAnalytics.mockResolvedValue(bundle({
      sources: {
        since: '2026-11-11',
        sources: [
          { ref: 'l.instagram.com', utm: null, app: false, loads: 9, browsers: 8, new: 7, engaged: 4 },
          { ref: null, utm: 'instagram', app: false, loads: 3, browsers: 3, new: 3, engaged: 1 },
          { ref: 'bing.com', utm: null, app: false, loads: 2, browsers: 2, new: 2, engaged: 0 },
        ],
        routes: [{ route: '/wpbl/watch/:id', loads: 10, browsers: 9, engaged: 2 }],
      },
    }))
    renderPage()
    expect(await screen.findByText('Instagram: 11 visitors, 45% did something')).toBeInTheDocument()
  })
})
