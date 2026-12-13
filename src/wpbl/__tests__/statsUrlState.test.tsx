import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { WpblTeam } from '../types'

// The sorted column in the address bar, so a refresh lands where the reader was.
//
// WHY THE QUERY AND NOT THE PATH: `urlFor` in WpblApp sets the section's rule, that the tab is
// the path because it is a page worth indexing and anything laid over it is a param. It also
// costs nothing in the three places a new route would: /wpbl/stats is already in _redirects,
// the sitemap is unchanged, and seo.ts canonicalizes the query away, so no permutation of these
// params can reach the index as a near-duplicate of the board.

vi.mock('@mui/material', async (importOriginal) => ({
  ...await importOriginal<typeof import('@mui/material')>(),
  useMediaQuery: () => false,
}))

vi.mock('../../AuthContext', () => ({
  useAuth: () => ({ user: null, openAuthDialog: () => {} }),
}))

vi.mock('../api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api')>(),
  fetchWpblAllPlayers: () => Promise.resolve([]),
  fetchWpblAllLines: () => Promise.resolve({ batting: [], pitching: [] }),
  fetchWpblTrackedGameCount: () => Promise.resolve(0),
  getCachedWpblAllPlayers: () => [],
  getCachedWpblAllLines: () => ({ batting: [], pitching: [] }),
  wpblStatsCacheAgeMs: () => 0,
  fetchWpblAllRunValuePlays: () => Promise.resolve([]),
  getCachedWpblAllRunValuePlays: () => null,
}))

const { default: StatsView } = await import('../stats/StatsView')
const { UnitsProvider } = await import('../../UnitsContext')
const { STATS_URL_PARAMS, carryStatsParams } = await import('../stats/address')

const TEAMS: WpblTeam[] = [{
  id: 'SF', city: 'SF', name: 'SF', abbr: 'SF', color: null, color_secondary: null,
  logo_url: null, sort_order: 0, api_id: null, created_at: '',
} as WpblTeam]

const at = (url: string) => window.history.replaceState({ wpbl: { view: 'stats' } }, '', url)
const draw = () => render(
  <UnitsProvider><StatsView teams={TEAMS} games={[]} focus={{ group: 'hitting', token: 0 }} onOpenPlayer={() => {}} /></UnitsProvider>
)
const url = () => window.location.pathname + window.location.search

beforeEach(() => { at('/wpbl/stats') })

describe('the stats view in the address bar', () => {
  it('leaves a default view with a clean url', async () => {
    draw()
    await screen.findByText('Hitting')
    expect(url()).toBe('/wpbl/stats')
  })

  it('writes the side the reader switched to', async () => {
    draw()
    fireEvent.click(await screen.findByText('Pitching'))
    expect(url()).toBe('/wpbl/stats?side=pitching')
  })

  // THE SNAPSHOT UNDERNEATH HAS TO SURVIVE. WpblApp keeps its navigation state on
  // history.state.wpbl, and a replaceState passing anything else, including the usual {}, wipes
  // it: Back would then render the wrong tab under this URL.
  it('does not wipe the navigation snapshot on the entry', async () => {
    draw()
    fireEvent.click(await screen.findByText('Pitching'))
    expect(window.history.state?.wpbl).toEqual({ view: 'stats' })
  })

  it('opens on the board and column a pasted link names', async () => {
    at('/wpbl/stats?side=pitching&sort=whip')
    draw()
    await screen.findByText('Hitting')
    // THE URL SURVIVING IS THE PROOF. The effect rewrites the query from the component's own
    // state on every change and strips anything that matches a default, so had the seed been
    // ignored it would have tidied these two away and left a bare /wpbl/stats. Both params still
    // standing means the state behind them is pitching, sorted by WHIP.
    //
    // AND `board=players` IS ADDED. A link from before Leaders opened the tab names a column and
    // no board, which can only mean the table; now that the table is not the default, the address
    // says so, or the next paste of it would open on Leaders.
    expect(url()).toBe('/wpbl/stats?side=pitching&sort=whip&board=players')
  })

  // THE FILTERS SURVIVE A RELOAD. They used to live only in component state, so a link to one
  // team's playoff board opened on the whole league's regular season.
  it('keeps a team filter a pasted link names, matched to the team', async () => {
    at('/wpbl/stats?board=players&team=sf')
    draw()
    await screen.findByText('Hitting')
    expect(url()).toBe('/wpbl/stats?board=players&team=sf')
  })

  it('drops a team filter that names no team', async () => {
    at('/wpbl/stats?board=players&team=zz')
    draw()
    await screen.findByText('Hitting')
    expect(url()).toBe('/wpbl/stats?board=players')
  })

  // Before the games load every season looks like one with no postseason; the link must not be
  // reset to the regular season on its way in.
  it('keeps a playoffs link while the games are still loading', async () => {
    at('/wpbl/stats?board=players&games=post')
    draw()
    await screen.findByText('Hitting')
    expect(url()).toBe('/wpbl/stats?board=players&games=post')
  })

  // A last-N link keeps its cut on the boards that take it, and a board that cannot take it does not
  // write it back: the address says what the board shows.
  it('keeps a last 5 games link on Players, and writes none on Teams', async () => {
    at('/wpbl/stats?board=players&games=last5')
    draw()
    await screen.findByText('Hitting')
    expect(url()).toBe('/wpbl/stats?board=players&games=last5')
  })

  it('writes no last-N cut on a board that cannot take it', async () => {
    at('/wpbl/stats?board=teams&games=last10')
    draw()
    await screen.findByText('Hitting')
    expect(url()).toBe('/wpbl/stats?board=teams')
  })

  it('opens on Leaders at a bare address', async () => {
    draw()
    // This harness has no games, so every card is empty, and only the Leaders board says this.
    expect((await screen.findAllByText('Nobody yet')).length).toBeGreaterThan(0)
    expect(url()).toBe('/wpbl/stats')
  })

  // The columns spliced in at render time (they need the league or the reader's basis) are not
  // in the static lists, and a link naming one used to be tidied away as if it were nonsense.
  it('opens on a column that is only built at render time', async () => {
    at('/wpbl/stats?sort=wrcPlus')
    draw()
    await screen.findByText('Hitting')
    // A link from before Overall named no side and meant Hitting, which is the default again.
    expect(url()).toBe('/wpbl/stats?sort=wrcPlus&board=players')
  })

  it('opens Players on Hitting when the address names no side and no column', async () => {
    at('/wpbl/stats?board=players')
    draw()
    await screen.findByText('Hitting')
    expect(screen.getByRole('button', { name: 'Hitting' })).toHaveAttribute('aria-pressed', 'true')
    expect(url()).toBe('/wpbl/stats?board=players')
  })

  it('keeps a lower-is-better render-time column ascending without saying so', async () => {
    at('/wpbl/stats?side=pitching&sort=fip')
    draw()
    await screen.findByText('Hitting')
    expect(url()).toBe('/wpbl/stats?side=pitching&sort=fip&board=players')
  })

  // wRC+ is only in Advanced. Leaving the board sorted by a column the reader can no longer see
  // would rank it by an invisible number, so Standard re-sorts on the headline stat instead.
  it('re-sorts when the view no longer has the sorted column', async () => {
    at('/wpbl/stats?sort=wrcPlus')
    draw()
    fireEvent.click(await screen.findByText('Standard'))
    // OPS is the default, so the sort tidies away, and the board stays said.
    expect(url()).toBe('/wpbl/stats?board=players')
  })

  // A hand-edited or stale link is the case that must not render a blank board. It names a sort,
  // so it is read as a table link, and the table's default column replaces the nonsense one.
  it('falls back to the default view on nonsense, and tidies the url', async () => {
    at('/wpbl/stats?board=nonsense&side=zzz&sort=notacolumn&dir=sideways')
    draw()
    await screen.findByText('Hitting')
    expect(url()).toBe('/wpbl/stats?board=players')
  })

  // The pager keeps every visited tab mounted, so an inactive board must not rewrite the URL
  // of the tab the reader is actually looking at.
  it('stays out of the address bar while it is not the tab on screen', async () => {
    at('/wpbl/schedule')
    render(
      <UnitsProvider><StatsView teams={TEAMS} games={[]} active={false}
        focus={{ group: 'pitching', token: 0 }} onOpenPlayer={() => {}} /></UnitsProvider>
    )
    await screen.findByText('Hitting')
    expect(url()).toBe('/wpbl/schedule')
  })

  // Matched on the empty state rather than on the board's own prose, because this harness
  // renders with no games: that message is BestsView's alone, so seeing it is proof the named
  // board is the one that opened, and the url surviving is proof the seed was not ignored.
  it('opens on the board a pasted link names', async () => {
    at('/wpbl/stats?board=bests')
    draw()
    expect(await screen.findByText('No games')).toBeTruthy()
    expect(url()).toBe('/wpbl/stats?board=bests')
  })
})

// ─── The cold load ────────────────────────────────────────────────────────────
//
// EVERY TEST ABOVE CAN PASS WITH THE COLD LOAD BROKEN. They render StatsView on its own and
// set the address bar themselves, so they measure the half inside this pane. The other half
// is one level up: `urlFor` in WpblApp builds a URL out of the navigation snapshot and nothing
// else, and the effect that stamps the section's first history entry calls it on mount, a beat
// before this pane renders. So unless WpblApp carries these params, a COLD LOAD of
// /wpbl/stats?board=runs has its query wiped before anything here can read it, and opens on
// Players with the address bar tidied to /wpbl/stats.
describe('the params a cold load arrives with', () => {
  it('copies the board params onto a url and touches nothing else', () => {
    const from = new URLSearchParams('board=bests&side=pitching&sort=so&dir=asc&utm_source=x')
    const to = new URLSearchParams('game=abc')
    carryStatsParams(from, to)
    expect(to.toString()).toBe('game=abc&board=bests&side=pitching&sort=so&dir=asc')
  })

  it('carries nothing when there is nothing of ours to carry', () => {
    const to = new URLSearchParams()
    carryStatsParams(new URLSearchParams('utm_source=x'), to)
    expect(to.toString()).toBe('')
  })

  // THE WRITER AND THE CARRIER HAVE TO KNOW THE SAME FOUR NAMES. When they do not, a param the
  // effect writes is dropped on the way back in: a fifth param added to the effect and not to
  // the list would be written to the address bar, copied by a reader, and silently lost.
  it('names every param the writer actually writes', async () => {
    at('/wpbl/stats')
    draw()
    fireEvent.click(await screen.findByText('Pitching'))
    fireEvent.click(await screen.findByText('Analysis'))
    fireEvent.click(await screen.findByText('Pitch by pitch'))
    const keys = [...new URLSearchParams(window.location.search).keys()]
    expect(keys.length).toBeGreaterThan(0)
    for (const k of keys) expect(STATS_URL_PARAMS).toContain(k)
  })

  // A SOURCE CHECK, DELIBERATELY. `wpblUrlFor` takes the roster, the schedule and the teams,
  // and building all three to assert one line of address bar would be a slow test of everything
  // else. The failure to catch is this call not existing at all, and that is a thing a file can
  // be asked.
  it('is wired into the url the section builds for this tab', () => {
    const src = readFileSync(join(process.cwd(), 'src/wpbl/app/snapshot.ts'), 'utf8')
    expect(src).toContain('carryStatsParams(')
  })
})
