// The answer in the search box (Dec 3, 2026): a player's stat with its season as a line beside it,
// and the lit row's link to copy, by its button or Ctrl+C with nothing selected.

import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const track = vi.fn()
vi.mock('../lib/analytics', async importOriginal => {
  const actual = await importOriginal<typeof import('../lib/analytics')>()
  return { ...actual, track: (...a: unknown[]) => track(...a) }
})

import CommandPalette from '../CommandPalette'
import type { SearchBridgeState, SearchResultRow } from '../mlb/state/SearchBridgeContext'

const row = (key: string, title: string): SearchResultRow =>
  ({ key, title, subtitle: 'CF · SF', href: '/wpbl/players/p1', avatar: { fallbackText: title[0] }, onSelect: vi.fn() } as SearchResultRow)

function Host({ resolvePlayerStat, resolvePlayerSeries }: {
  resolvePlayerStat: SearchBridgeState['resolvePlayerStat']; resolvePlayerSeries?: SearchBridgeState['resolvePlayerSeries']
}) {
  return <CommandPalette open onClose={() => {}} section="wpbl" results={[row('player-p1', 'Kelsie Whitmore')]} idle={[]} searching={false}
    resolvePlayerStat={resolvePlayerStat} resolvePlayerSeries={resolvePlayerSeries} />
}

describe('the answer in the box', () => {
  afterEach(() => { cleanup(); localStorage.clear(); track.mockClear() })

  it('draws the season as a line after the figure, asked once the figure is in', async () => {
    const user = userEvent.setup()
    const resolvePlayerSeries = vi.fn(async () => [1, 3, 3, 4])
    render(<Host resolvePlayerStat={async () => '4 HR · 2026 · T-1st of 72'} resolvePlayerSeries={resolvePlayerSeries} />)
    await user.type(screen.getByRole('combobox'), 'whitmore hr')
    const option = await screen.findByRole('option', { name: /Kelsie Whitmore/ })
    await waitFor(() => expect(within(option).getByTestId('cmdk-spark')).toBeInTheDocument())
    expect(option).toHaveTextContent('4 HR · 2026 · T-1st of 72')
    expect(resolvePlayerSeries).toHaveBeenCalledWith('player-p1', expect.objectContaining({ columns: { hitting: 'hr', pitching: 'hr' }, lean: 'hitting' }))
  })

  it('draws none for a name alone, whose answer is the season line', async () => {
    const user = userEvent.setup()
    const resolvePlayerSeries = vi.fn(async () => [1, 2, 3])
    render(<Host resolvePlayerStat={async () => '.429 AVG · 2 HR · 2026'} resolvePlayerSeries={resolvePlayerSeries} />)
    await user.type(screen.getByRole('combobox'), 'whitmore')
    await waitFor(() => expect(screen.getByRole('option', { name: /Kelsie Whitmore/ })).toHaveTextContent('.429 AVG'))
    expect(resolvePlayerSeries).not.toHaveBeenCalled()
    expect(screen.queryByTestId('cmdk-spark')).toBeNull()
  })

  it('copies the lit row’s link with Ctrl+C when nothing is selected, and says so', async () => {
    const user = userEvent.setup()
    render(<Host resolvePlayerStat={async () => '4 HR · 2026'} />)
    await user.type(screen.getByRole('combobox'), 'whitmore hr')
    await screen.findByRole('option', { name: /Kelsie Whitmore/ })
    await user.keyboard('{Control>}c{/Control}')
    await waitFor(async () => expect(await navigator.clipboard.readText()).toBe(`${location.origin}/wpbl/players/p1`))
    expect(screen.getByTestId('cmdk-said')).toHaveTextContent('Link copied')
    expect(track).toHaveBeenCalledWith('command_palette_link_copied', { section: 'wpbl', kind: 'result' })
  })
})
