// ─── The search box on its own: its rows, and every event it sends ───────────
//
// The palette is the site's only search (App.tsx opens it from the field, the icon, "/" and
// Ctrl+K), and /admin's "Search box" card is built on three promises its events make: every open
// ends in exactly one `picked` that left the box or one `dismissed`; an example row is a pick that
// does NOT leave; and a pick says what kind of row it was and where it sat. Each is pinned here,
// because a wrong one keeps the card rendering and makes it lie (docs/ADMIN_ANALYTICS.md).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'

const track = vi.fn()
vi.mock('../lib/analytics', async importOriginal => {
  const actual = await importOriginal<typeof import('../lib/analytics')>()
  return { ...actual, track: (...a: unknown[]) => track(...a) }
})

import CommandPalette, { type PaletteIdleGroup } from '../CommandPalette'
import { useSearchBridge, type PaletteContext, type SearchBridgeState, type SearchResultRow } from '../mlb/state/SearchBridgeContext'
import { pendingSectionScroll } from '../lib/sectionScroll'

const row = (key: string, title: string, onSelect = vi.fn()): SearchResultRow =>
  ({ key, title, subtitle: 'sub', avatar: { fallbackText: title[0] }, onSelect })

function Host({ idle = [], results = [], resolveCompare, resolveGames, resolveMore, noteSettled, context = null }: {
  idle?: PaletteIdleGroup[]; results?: SearchResultRow[]; resolveCompare?: SearchBridgeState['resolveCompare']
  resolveGames?: SearchBridgeState['resolveGames']; resolveMore?: SearchBridgeState['resolveMore']
  noteSettled?: SearchBridgeState['noteSettled']; context?: PaletteContext | null
}) {
  const [open, setOpen] = useState(true)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>reopen</button>
      <CommandPalette open={open} onClose={() => setOpen(false)} section="wpbl"
        results={results} idle={idle} context={context} searching={false} resolveCompare={resolveCompare} resolveGames={resolveGames}
        resolveMore={resolveMore} noteSettled={noteSettled} />
    </>
  )
}

const named = (name: string) => track.mock.calls.filter(c => c[0] === name).map(c => c[1])
const input = () => screen.getByRole('combobox')

describe('the search box', () => {
  beforeEach(() => { track.mockClear(); localStorage.clear(); window.history.replaceState({}, '', '/wpbl') })
  afterEach(() => { cleanup() })

  it('shows the recents first when nothing is typed, and a recent pick says so', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    render(<Host idle={[{ label: 'Recent', kind: 'recent', rows: [row('p1', 'Kelsie Whitmore', onSelect)] }]} />)

    const options = screen.getAllByRole('option')
    expect(options[0]).toHaveTextContent('Kelsie Whitmore')
    expect(options[0]).toHaveAttribute('aria-selected', 'true')

    await user.keyboard('{Enter}')
    expect(onSelect).toHaveBeenCalledOnce()
    expect(named('command_palette_picked')).toEqual([{ section: 'wpbl', kind: 'recent', rank: 0, typed: 0, top: true, title: 'Kelsie Whitmore' }])
    await waitFor(() => expect(screen.queryByRole('combobox')).not.toBeInTheDocument())
    // A pick is the open's outcome, so there is no dismissal behind it.
    expect(named('command_palette_dismissed')).toEqual([])
  })

  // Nov 30, 2026: readers search for players, so the empty box leads with Most searched under Recent,
  // and a pick from it is a 'suggestion', never the reader's own 'recent'.
  it('shows Most searched under Recent, and a pick from it is a suggestion', async () => {
    const user = userEvent.setup()
    render(<Host idle={[
      { label: 'Recent', kind: 'recent', rows: [row('p1', 'Kelsie Whitmore')] },
      { label: 'Most searched', kind: 'suggestion', rows: [row('p2', 'Alyssa Zettlemoyer')] },
    ]} />)
    const options = screen.getAllByRole('option')
    expect(options[0]).toHaveTextContent('Kelsie Whitmore')
    expect(options[1]).toHaveTextContent('Alyssa Zettlemoyer')
    expect(screen.getByText('Most searched')).toBeInTheDocument()
    await user.click(screen.getByRole('option', { name: /Alyssa Zettlemoyer/ }))
    expect(named('command_palette_picked')).toEqual([expect.objectContaining({ kind: 'suggestion', rank: 1 })])
  })

  it('shows the headline examples when empty, and "?" opens all of them', async () => {
    const user = userEvent.setup()
    render(<Host />)
    const shown = within(screen.getByRole('group', { name: 'Suggestions' })).getAllByRole('option')
    expect(shown).toHaveLength(9)
    expect(shown[shown.length - 1]).toHaveTextContent('All examples')
    await user.click(shown[shown.length - 1])
    expect(input()).toHaveValue('?')
    expect(within(screen.getByRole('listbox')).getAllByRole('option').length).toBeGreaterThan(20)
  })

  // Nov 30, 2026: the page the box was opened on leads the empty box.
  const page: PaletteContext = {
    label: 'Kelsie Whitmore',
    rows: [
      { key: 'compare', title: 'Compare with…', icon: 'compare', fill: 'Whitmore vs ' },
      { key: 'part-log', title: 'Game log', icon: 'part', scrollTo: 'player-log' },
    ],
  }

  it('leads with the page in view, above Recent, and a part of it is a context pick that scrolls', async () => {
    const user = userEvent.setup()
    render(<Host context={page} idle={[{ label: 'Recent', kind: 'recent', rows: [row('p2', 'Diana Ibarra')] }]} />)
    const options = screen.getAllByRole('option')
    expect(options.slice(0, 3).map(o => o.textContent)).toEqual(['Compare with…', 'Game log', expect.stringContaining('Diana Ibarra')])
    expect(screen.getByText('Kelsie Whitmore')).toBeInTheDocument()
    await user.click(screen.getByRole('option', { name: /Game log/ }))
    expect(named('command_palette_picked')).toEqual([expect.objectContaining({ kind: 'context', rank: 1, title: 'Game log' })])
    expect(pendingSectionScroll()).toBe('section-player-log')
    await waitFor(() => expect(screen.queryByRole('combobox')).not.toBeInTheDocument())
  })

  // Nov 30, 2026: a highlight kept from the last open walked down to its old row, under the page
  // group, so Enter on a team's page opened a Recent question.
  it('lights the top row on every open, whatever was lit the last time', async () => {
    const user = userEvent.setup()
    render(<Host context={page} idle={[{ label: 'Recent', kind: 'recent', rows: [row('p2', 'Diana Ibarra')] }]} />)
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(screen.getAllByRole('option')[2]).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('combobox')).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'reopen' }))
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true')
  })

  it('starts a comparison from "Compare with…" and keeps the box open for the second name', async () => {
    const user = userEvent.setup()
    render(<Host context={page} />)
    await user.click(screen.getByRole('option', { name: /Compare with/ }))
    expect(input()).toHaveValue('Whitmore vs ')
    expect(named('command_palette_picked')).toEqual([expect.objectContaining({ kind: 'example', title: 'Compare with…' })])
  })

  it('clears the recents through the group, and reports that it did', async () => {
    const user = userEvent.setup()
    const onClear = vi.fn()
    render(<Host idle={[{ label: 'Recent', kind: 'recent', rows: [row('p1', 'Kelsie Whitmore')], onClear }]} />)
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(onClear).toHaveBeenCalledOnce()
    expect(named('command_palette_recents_cleared')).toEqual([{ section: 'wpbl' }])
  })

  it('reports a close with no pick, and keeps the text only when nothing was on offer for it', async () => {
    const user = userEvent.setup()
    render(<Host />)
    await user.type(input(), 'zzyzx')
    // The miss message waits for the text to settle (MISS_SETTLE_MS), so it is read before the close.
    expect(await screen.findByText(/^No match$/)).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(named('command_palette_dismissed')).toEqual([{ section: 'wpbl', typed: 5, shown: 0, q: 'zzyzx' }]))
    expect(named('command_palette_picked')).toEqual([])
  })

  it('tells the section a settled text once, and that nothing answered it', async () => {
    const user = userEvent.setup()
    const noteSettled = vi.fn()
    render(<Host noteSettled={noteSettled} />)
    await user.type(input(), 'zzyzx')
    await waitFor(() => expect(noteSettled).toHaveBeenCalledWith('zzyzx', false), { timeout: 3000 })
    expect(noteSettled).toHaveBeenCalledTimes(1)
  })

  // Dec 21, 2026: TrackMan, records and the rest answer through `resolveMore`, which the section's own
  // count of a miss never saw.
  it('tells the section an answer read late is an answer, never a miss first', async () => {
    const user = userEvent.setup()
    const noteSettled = vi.fn()
    const resolveMore: SearchBridgeState['resolveMore'] = text => new Promise(done => setTimeout(() => done(text === 'zzyzx'
      ? [{ label: 'Exit velocity', icon: 'tracked', rows: [{ key: 'a', title: 'Denae Benites', detail: '88 mph', href: '/wpbl/stats', open: () => {} }] }] : []), 1200))
    render(<Host noteSettled={noteSettled} resolveMore={resolveMore} />)
    await user.type(input(), 'zzyzx')
    await waitFor(() => expect(noteSettled).toHaveBeenCalled(), { timeout: 4000 })
    expect(noteSettled.mock.calls).toEqual([['zzyzx', true]])
  })

  it('counts an example as a pick that keeps the box open, so a second pick can follow', async () => {
    const user = userEvent.setup()
    render(<Host />)
    await user.click(screen.getByRole('option', { name: /5 strikeouts no walks/ }))

    expect(input()).toHaveValue('5 strikeouts no walks')
    expect(named('command_palette_picked')).toEqual([expect.objectContaining({ kind: 'example', typed: 0 })])

    // The example's question, now answered: a Find row, then a pick that leaves.
    const find = await screen.findAllByRole('option', { name: /5[+] strikeouts/ })
    await user.click(find[1])
    expect(window.location.search).toContain('side=hitting')
    const picks = named('command_palette_picked')
    expect(picks[1]).toEqual({ section: 'wpbl', kind: 'finder', rank: 1, typed: 21, top: false, title: '5+ strikeouts and 0 walks' })
    expect(named('search_finder_picked')).toEqual([{
      section: 'wpbl', side: 'hitting', conditions: 2, clubs: 0, venue: 'any', ignored: 0, from: 'palette',
    }])
    await waitFor(() => expect(screen.queryByRole('combobox')).not.toBeInTheDocument())
    expect(named('command_palette_dismissed')).toEqual([])
  })

  it('reports what a stat question named: teams, venue, and the words it dropped', async () => {
    const user = userEvent.setup()
    render(<Host />)
    await user.type(input(), 'Whitmore 3 hits vs SF at home')
    await user.keyboard('{Enter}')
    expect(named('search_finder_picked')).toEqual([{
      section: 'wpbl', side: 'hitting', conditions: 1, clubs: 1, venue: 'home', ignored: 1, from: 'palette',
    }])
  })

  it('ranks a typed result by its place in the whole list', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    render(<Host results={[row('a', 'Alpha'), row('b', 'Bravo', onSelect)]} />)
    await user.type(input(), 'xx')
    const list = screen.getByRole('listbox')
    await user.click(within(list).getByRole('option', { name: /Bravo/ }))
    expect(onSelect).toHaveBeenCalledOnce()
    expect(named('command_palette_picked')).toEqual([{ section: 'wpbl', kind: 'result', rank: 1, typed: 2, top: false, title: 'Bravo' }])
  })

  it('finds a page by name, and a page pick is a page', async () => {
    const user = userEvent.setup()
    render(<Host />)
    await user.type(input(), 'stand')
    await user.keyboard('{Enter}')
    expect(window.location.pathname).toBe('/wpbl/standings')
    expect(named('command_palette_picked')).toEqual([{ section: 'wpbl', kind: 'page', rank: 0, typed: 5, top: true, title: 'Standings' }])
  })

  it('has a close button for a reader with no Escape key, and closing with it is a dismissal', async () => {
    const user = userEvent.setup()
    render(<Host />)
    await user.click(screen.getByRole('button', { name: 'Close search' }))
    await waitFor(() => expect(named('command_palette_dismissed')).toEqual([{ section: 'wpbl', typed: 0, shown: 9 }]))
  })

  it('offers the compare page for "A vs B" once the section finds both, and counts the pick', async () => {
    const user = userEvent.setup()
    const resolveCompare = vi.fn(async (a: string, b: string, season: number | null) =>
      ({ title: `${a} vs ${b}`, subtitle: String(season), href: '/wpbl/compare/x-vs-y?season=2026' }))
    render(<Host resolveCompare={resolveCompare} />)
    await user.keyboard('Whitmore vs Ibarra 2026')

    const option = await screen.findByRole('option', { name: /whitmore vs ibarra/ })
    expect(resolveCompare).toHaveBeenLastCalledWith('whitmore', 'ibarra', 2026)
    expect(option).toHaveAttribute('href', '/wpbl/compare/x-vs-y?season=2026')
    await user.keyboard('{Enter}')
    expect(named('command_palette_picked')[0]).toMatchObject({ kind: 'compare', rank: 0 })
  })

  it('searches names for the name alone and hands the typed year on beside it', async () => {
    const user = userEvent.setup()
    const Probe = () => { const b = useSearchBridge(); return <output data-testid="bridge">{`${b.query}|${b.querySeason}`}</output> }
    render(<><Host /><Probe /></>)
    await user.keyboard('Ohtani 2023')
    expect(screen.getByTestId('bridge')).toHaveTextContent('ohtani|2023')
  })

  it('hands on a part of the card beside the name', async () => {
    const user = userEvent.setup()
    const Probe = () => { const b = useSearchBridge(); return <output data-testid="bridge">{`${b.query}|${b.queryPart}`}</output> }
    render(<><Host /><Probe /></>)
    await user.keyboard('Ohtani splits')
    expect(screen.getByTestId('bridge')).toHaveTextContent('ohtani|splits')
  })

  it('puts a term asked in words first, and opens the glossary at it', async () => {
    const user = userEvent.setup()
    render(<Host />)
    await user.keyboard('what is fip')
    const options = await screen.findAllByRole('option')
    expect(options[0]).toHaveAccessibleName(/FIP: Fielding Independent Pitching/i)
    expect(options[0]).toHaveAttribute('href', '/wpbl/glossary')
    await user.keyboard('{Enter}')
    expect(pendingSectionScroll()).toBe('section-term-FIP')
    expect(named('command_palette_picked')[0]).toMatchObject({ kind: 'definition', rank: 0 })
  })

  it('brings a question back under Recent, above an older player, and clears both together', async () => {
    const user = userEvent.setup()
    const recent = { label: 'Recent', kind: 'recent' as const, rows: [row('player-1', 'Kelsie Whitmore')], onClear: vi.fn() }
    render(<Host idle={[recent]} />)
    await user.keyboard('most hr 2026')
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('button', { name: 'reopen' }))

    const group = await screen.findByRole('listbox')
    const options = within(group).getAllByRole('option')
    expect(options[0]).toHaveAccessibleName(/Most home runs/)
    expect(options[0]).toHaveAttribute('href', '/wpbl/stats?board=players&side=hitting&sort=hr&dir=desc&season=2026')
    expect(options[1]).toHaveAccessibleName(/Kelsie Whitmore/)

    await user.click(screen.getByText('Clear'))
    expect(recent.onClear).toHaveBeenCalled()
    expect(screen.queryByRole('option', { name: /Most home runs/ })).toBeNull()
  })

  it('says on the pick when the row was found only by the typo fallback', async () => {
    const user = userEvent.setup()
    render(<Host results={[{ ...row('player-1', 'Kelsie Whitmore'), forgiving: true }]} />)
    await user.keyboard('whitmor')
    await user.keyboard('{Enter}')
    expect(named('command_palette_picked')[0]).toMatchObject({ kind: 'result', forgiving: true })
  })

  it('hands on a career word as the span, so the player opens on the career', async () => {
    const user = userEvent.setup()
    const Probe = () => { const b = useSearchBridge(); return <output data-testid="bridge">{`${b.query}|${b.querySeason}`}</output> }
    render(<><Host /><Probe /></>)
    await user.keyboard('Ohtani career')
    expect(screen.getByTestId('bridge')).toHaveTextContent('ohtani|career')
  })

  it('asks the section for the games and offers each, with no compare lookup for the two teams', async () => {
    const user = userEvent.setup()
    const resolveGames = vi.fn(async () => [{ title: 'SF 6 at NY 4', subtitle: 'Final · Sep 9, 2026', href: '/wpbl/games/x' }])
    const resolveCompare = vi.fn(async () => null)
    render(<Host resolveGames={resolveGames} resolveCompare={resolveCompare} />)
    await user.keyboard('SF vs NY sep 9')

    const option = await screen.findByRole('option', { name: /SF 6 at NY 4/ })
    expect(option).toHaveAttribute('href', '/wpbl/games/x')
    expect(resolveCompare).not.toHaveBeenCalled()
    await user.keyboard('{Enter}')
    expect(named('command_palette_picked')[0]).toMatchObject({ kind: 'game', rank: 0 })
  })
})

// The three misses on /admin's "Offered nothing for" list in Oct and Nov 2026, each answered now.
describe('a search that finds nothing', () => {
  beforeEach(() => { track.mockClear(); localStorage.clear(); window.history.replaceState({}, '', '/wpbl') })
  afterEach(() => { cleanup() })

  it('falls back to the examples, and Enter keeps what was typed', async () => {
    const user = userEvent.setup()
    render(<Host />)
    await user.type(input(), 'zzyzx')
    expect(await screen.findByText(/^No match$/)).toBeInTheDocument()
    // The empty box's headline nine, not every example.
    expect(within(screen.getByRole('group', { name: 'Suggestions' })).getAllByRole('option')).toHaveLength(9)
    await user.keyboard('{Enter}')
    await user.keyboard('{Tab}')
    expect(input()).toHaveValue('zzyzx')
    expect(named('command_palette_picked')).toEqual([])
  })

  it('finds WPBL fielding, a side of Leaders', async () => {
    const user = userEvent.setup()
    render(<Host />)
    await user.type(input(), 'fielding')
    expect(screen.getByRole('option', { name: /Fielding/ })).toHaveAttribute('href', '/wpbl/stats?board=leaders&side=fielding')
  })

  it('offers the other section’s page by name when this one has none', async () => {
    const user = userEvent.setup()
    render(<CommandPalette open onClose={() => {}} section="mlb" results={[]} idle={[]} searching={false} />)
    await user.type(input(), 'scorigami')
    const opt = screen.getByRole('option', { name: /Scorigami/ })
    expect(opt).toHaveAttribute('href', '/wpbl/scorigami')
    expect(opt).toHaveTextContent('WPBL')
    expect(screen.queryByText(/^No match$/)).not.toBeInTheDocument()
  })
})
