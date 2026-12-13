import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import type { WpblGame, WpblTeam, WpblBattingLine, WpblPitchingLine, WpblFieldingLine, WpblPlayer } from '../types'

// The Fielding side: the season tables over the fielding lines. The trap it pins: the feed writes a fielding line only
// for a game in which the player recorded something, so a fielder's G counted off fielding lines
// reads short by every quiet night, and the games bar for a fielding title would quietly drop
// regulars who simply had nothing hit to them.

vi.mock('@mui/material', async (importOriginal) => ({
  ...await importOriginal<typeof import('@mui/material')>(),
  useMediaQuery: () => false,
}))

vi.mock('../../AuthContext', () => ({
  useAuth: () => ({ user: null, openAuthDialog: () => {} }),
}))

vi.mock('../api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api')>(),
  fetchWpblAllPlayers: () => Promise.resolve(PLAYERS),
  fetchWpblAllLines: () => Promise.resolve({ batting: BATTING, pitching: PITCHING }),
  fetchWpblAllFielding: () => Promise.resolve(FIELDING),
  fetchWpblTrackedGameCount: () => Promise.resolve(0),
  getCachedWpblAllPlayers: () => PLAYERS,
  getCachedWpblAllLines: () => ({ batting: BATTING, pitching: PITCHING }),
  getCachedWpblAllFielding: () => FIELDING,
  wpblStatsCacheAgeMs: () => 0,
  fetchWpblAllRunValuePlays: () => Promise.resolve([]),
  getCachedWpblAllRunValuePlays: () => null,
}))

const { default: StatsView } = await import('../stats/StatsView')
const { UnitsProvider } = await import('../../UnitsContext')

const TEAMS: WpblTeam[] = (['SF', 'BOS'] as const).map((id, i) => ({
  id, city: id, name: id, abbr: id, color: null, color_secondary: null,
  logo_url: null, sort_order: i, api_id: null, created_at: '',
} as WpblTeam))

const game = (id: string): WpblGame => ({
  id, game_date: '2026-08-01', start_time: '6:30 PM',
  home_team_id: 'SF', away_team_id: 'BOS', venue: null, status: 'final',
  home_score: 5, away_score: 2, innings: 7, notes: null, created_at: '', updated_at: '',
  game_type: 'regular', counts_in_standings: true,
} as WpblGame)

const player = (id: string, name: string, team: string): WpblPlayer =>
  ({ id, name, team_id: team, position: 'SS' } as WpblPlayer)

const bat = (gameId: string, pid: string, team: string): WpblBattingLine => ({
  id: `b-${gameId}-${pid}`, game_id: gameId, player_id: pid, team_id: team,
  batting_order: 1, position: 'SS', ab: 4, r: 0, h: 1, doubles: 0, triples: 0, hr: 0,
  rbi: 0, bb: 0, so: 0, hbp: 0, sb: 0, cs: 0, sf: 0, sh: 0, ibb: 0, gdp: 0, tb: 1, lob: 0,
} as WpblBattingLine)

const fld = (gameId: string, pid: string, team: string, o: Partial<WpblFieldingLine>): WpblFieldingLine => ({
  id: `f-${gameId}-${pid}`, game_id: gameId, player_id: pid, team_id: team,
  po: 0, a: 0, e: 0, pb: 0, sba: 0, ci: 0, dp: 0, created_at: '', ...o,
})

// Three games puts the fielding bar at 2 G (two thirds of the team's games).
//   Alex: in the lineup all three nights, a chance in only two of them. G 3, TC 6, .833.
//   Bea:  a chance every night. G 3, TC 6, 1.000.
//   Cam:  one start on the mound, one assist. G 1, under the bar.
const GAMES = ['g1', 'g2', 'g3'].map(game)
const PLAYERS = [player('a', 'Alex Able', 'SF'), player('b', 'Bea Baker', 'BOS'), player('c', 'Cam Cole', 'SF')]
const BATTING = GAMES.flatMap(g => [bat(g.id, 'a', 'SF'), bat(g.id, 'b', 'BOS')])
const PITCHING = [{ id: 'p-g1-c', game_id: 'g1', player_id: 'c', team_id: 'SF' } as WpblPitchingLine]
const FIELDING = [
  fld('g1', 'a', 'SF', { po: 3, e: 1 }),
  fld('g2', 'a', 'SF', { po: 2 }),
  ...GAMES.map(g => fld(g.id, 'b', 'BOS', { po: 2 })),
  fld('g1', 'c', 'SF', { a: 1 }),
]

/** Players, then Fielding: the table the first three tests read. */
const openFielding = async () => {
  fireEvent.click(await screen.findByText('Players'))
  fireEvent.click(screen.getByText('Fielding'))
}
const draw = () => render(
  <UnitsProvider><StatsView teams={TEAMS} games={GAMES} focus={{ group: 'hitting', token: 0 }} onOpenPlayer={() => {}} /></UnitsProvider>
)
const bodyRows = () => Array.from(document.querySelectorAll('tbody tr'))
const headers = () => Array.from(document.querySelectorAll('thead th')).map(h => h.textContent ?? '')
/** A row's cell under a heading, read by position so the test does not care about column order. */
const cell = (row: Element, label: string) => {
  const i = headers().findIndex(h => h.startsWith(label))
  return row.children[i]?.textContent
}

describe('the Fielding side', () => {
  it('opens on fielding percentage, best first, with no Standard/Advanced switch', async () => {
    draw()
    await openFielding()
    expect(document.querySelector('th[data-active="true"]')?.textContent).toMatch(/^FPCT/)
    expect(bodyRows().map(r => r.querySelector('th')?.textContent)).toEqual([
      expect.stringContaining('Baker'), expect.stringContaining('Able'),
    ])
    expect(screen.queryByText('Advanced')).toBeNull()
  })

  it('counts games played off every line, not games with a chance in them', async () => {
    draw()
    await openFielding()
    const alex = bodyRows().find(r => r.textContent?.includes('Able'))!
    expect(cell(alex, 'G')).toBe('3')
    expect(cell(alex, 'TC')).toBe('6')
    expect(cell(alex, 'FPCT')).toBe('.833')
  })

  it('fades a fielder under the games bar and says what the bar is', async () => {
    draw()
    await openFielding()
    expect(bodyRows()).toHaveLength(2)
    fireEvent.click(screen.getByText('✓ Qualified'))
    const faded = bodyRows().filter(r => r.hasAttribute('data-faded'))
    expect(faded).toHaveLength(1)
    expect(faded[0].textContent).toContain('Cam Cole')
    expect(document.querySelector('[data-board-foot]')?.textContent).toContain('faded: under 2 G')
  })

  // One switch for every side, on every board. Moving to a board with no fielding answer while on
  // Fielding drops back to the side the reader last had, so the board is never asked a question it
  // cannot answer. There, Fielding and Overall are drawn disabled and pressing them does nothing:
  // they used to open Leaders, which read as the tab switching on its own (Nov 2026).
  it('is one switch with Hitting and Pitching, and a side a board cannot answer stays on the board', async () => {
    draw()
    fireEvent.click(await screen.findByText('Pitching'))
    await openFielding()
    expect(screen.getByText('Hitting')).toBeTruthy()
    expect(screen.getByText('Fielding').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByText('Bests'))
    expect(screen.getByText('Pitching').getAttribute('aria-pressed')).toBe('true')
    for (const side of ['Fielding', 'Overall']) {
      expect(screen.getByText(side).getAttribute('aria-disabled')).toBe('true')
      fireEvent.click(screen.getByText(side))
      expect(screen.getByText('Pitching').getAttribute('aria-pressed')).toBe('true')
      expect(screen.getByText('Bests').closest('[aria-current]')?.getAttribute('aria-current')).toBe('page')
    }
  })

  // The switch keeps the side the reader chose, not the one a board had to drop to: Teams has no
  // Overall, and on the way back the switch read Hitting as if the reader had changed it.
  it('returns to the side the reader chose once a board answers it again', async () => {
    draw()
    fireEvent.click(await screen.findByText('Players'))
    fireEvent.click(screen.getByText('Overall'))
    expect(screen.getByText('Overall').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByText('Teams'))
    expect(screen.getByText('Hitting').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByText('Players'))
    expect(screen.getByText('Overall').getAttribute('aria-pressed')).toBe('true')
    // And Fielding, through a board with no fielding.
    fireEvent.click(screen.getByText('Fielding'))
    fireEvent.click(screen.getByText('Bests'))
    expect(screen.getByText('Hitting').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByText('Players'))
    expect(screen.getByText('Fielding').getAttribute('aria-pressed')).toBe('true')
  })

  it('stays on Fielding from Players to Teams, and sums each team', async () => {
    draw()
    await openFielding()
    fireEvent.click(screen.getByText('Teams'))
    expect(screen.getByText('Fielding').getAttribute('aria-pressed')).toBe('true')
    // SF: Alex's 5 PO and 1 E plus Cam's assist, over the three games SF batted in.
    const sf = bodyRows().find(r => r.textContent?.includes('SF'))!
    expect(cell(sf, 'G')).toBe('3')
    expect(cell(sf, 'TC')).toBe('7')
    expect(cell(sf, 'FPCT')).toBe('.857')
  })

  // The feed charges a steal to the catcher and the pitcher both, and a double play to every fielder
  // on it, so a team's line cannot be its players' added up.
  it('counts a catcher’s steals and dashes the rest, and does not double a team’s', async () => {
    const was = { batting: [...BATTING], fielding: [...FIELDING] }
    BATTING.push(bat('g1', 'k', 'BOS'), bat('g2', 'k', 'BOS'))
    BATTING.slice(-2).forEach(l => { l.position = 'c' })
    FIELDING.push(
      fld('g1', 'k', 'BOS', { sba: 3, po: 1 }), fld('g2', 'k', 'BOS', { po: 1 }),
      fld('g1', 'b', 'BOS', { sba: 3 }),
    )
    PLAYERS.push(player('k', 'Kit Keane', 'BOS'))
    try {
      draw()
      await openFielding()
      expect(cell(bodyRows().find(r => r.textContent?.includes('Keane'))!, 'SBA')).toBe('3')
      expect(cell(bodyRows().find(r => r.textContent?.includes('Baker'))!, 'SBA')).toBe('—')
      fireEvent.click(screen.getByText('Teams'))
      expect(cell(bodyRows().find(r => r.textContent?.includes('BOS'))!, 'SBA')).toBe('3')
      expect(headers().some(h => h.startsWith('CS'))).toBe(false)
    } finally {
      BATTING.length = 0; BATTING.push(...was.batting)
      FIELDING.length = 0; FIELDING.push(...was.fielding)
      PLAYERS.pop()
    }
  })

  it('is a side in the address bar, and the old board link still opens it', async () => {
    window.history.replaceState(null, '', '/wpbl/stats')
    draw()
    await openFielding()
    expect(window.location.search).toBe('?board=players&side=fielding')
    window.history.replaceState(null, '', '/')
  })

  // The league switch moves an already-mounted tab to a new address; it has to obey it.
  it('moves to the board and side an address it is moved to names', async () => {
    window.history.replaceState(null, '', '/wpbl/stats')
    draw()
    expect((await screen.findByText('Leaders')).getAttribute('aria-current')).toBe('page')
    window.history.pushState(null, '', '/wpbl/stats?board=teams&side=fielding')
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')) })
    expect(screen.getByText('Teams').getAttribute('aria-current')).toBe('page')
    expect(screen.getByText('Fielding').getAttribute('aria-pressed')).toBe('true')
    window.history.replaceState(null, '', '/')
  })

  // A search opened while Stats is up moves it by address; the team on the address goes with it, and
  // none means every team. Until Dec 8, 2026 the board kept the team it had: "queens whip leaders"
  // drew another team's pitchers.
  it("takes the team an address it is moved to names, and drops one it doesn't", async () => {
    window.history.replaceState(null, '', '/wpbl/stats?board=players&side=hitting&team=sf')
    draw()
    const names = () => bodyRows().map(r => r.textContent ?? '')
    await screen.findByText('Alex Able')
    expect(names().some(t => t.includes('Baker'))).toBe(false)
    window.history.pushState(null, '', '/wpbl/stats?board=players&side=hitting&team=bos')
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')) })
    await screen.findByText('Bea Baker')
    expect(names().some(t => t.includes('Able'))).toBe(false)
    window.history.pushState(null, '', '/wpbl/stats?board=players&side=hitting&sort=avg')
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')) })
    await screen.findByText('Alex Able')
    expect(names().some(t => t.includes('Baker'))).toBe(true)
    window.history.replaceState(null, '', '/')
  })

  it('opens a link written when Fielding was a board', async () => {
    window.history.replaceState(null, '', '/wpbl/stats?board=fielding')
    draw()
    expect((await screen.findByText('Fielding')).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('Players').getAttribute('aria-current')).toBe('page')
    window.history.replaceState(null, '', '/')
  })
})
