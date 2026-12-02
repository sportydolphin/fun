// The question's chips in the real search box: they say the lit row's reading, a pick from one
// rewrites the words in the field and the box answers them, and the pick that follows reports how
// many changes it took (src/searchChips.ts, src/ui/searchChipsBar.tsx).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const track = vi.fn()
vi.mock('../lib/analytics', async importOriginal => {
  const actual = await importOriginal<typeof import('../lib/analytics')>()
  return { ...actual, track: (...a: unknown[]) => track(...a) }
})

import CommandPalette from '../CommandPalette'

const Host = () => (
  <CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false} seasonCount={1} seasons={[2026]} />
)
const chips = async () => within(await screen.findByRole('toolbar', { name: 'Question' })).getAllByRole('button')

describe('the question as chips', () => {
  beforeEach(() => { track.mockClear(); localStorage.clear(); window.history.replaceState({}, '', '/wpbl') })
  afterEach(() => { cleanup() })

  it('says a ranking piece by piece, and swaps its stat from the menu', async () => {
    const user = userEvent.setup()
    render(<Host />)
    await user.keyboard('most hr')
    await waitFor(async () => expect((await chips()).map(c => c.textContent)).toEqual(['Most home runs', 'Highest first']))
    await user.click(screen.getByRole('button', { name: 'Stat: Most home runs' }))
    await user.click(await screen.findByRole('button', { name: 'Hits' }))
    expect(screen.getByRole('combobox')).toHaveValue('most hits')
    expect(screen.getByRole('combobox')).toHaveFocus()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stat: Most hits' })).toBeInTheDocument())

    await user.keyboard('{Enter}')
    expect(track.mock.calls.find(c => c[0] === 'command_palette_picked')?.[1]).toMatchObject({ kind: 'leader', title: 'Most hits', chips: 1 })
  })

  it('adds a piece from the plus, and drops one from its own menu', async () => {
    const user = userEvent.setup()
    render(<Host />)
    await user.keyboard('3 hits at home')
    await user.click(await screen.findByRole('button', { name: 'Add to the question' }))
    await user.click(await screen.findByRole('button', { name: 'vs Hunters' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Opponent: vs Hunters' })).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Where: At home' }))
    await user.click(await screen.findByText('Remove'))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Where: At home' })).toBeNull())
    expect(screen.getByRole('button', { name: 'Opponent: vs Hunters' })).toBeInTheDocument()
    expect(screen.getByRole('combobox')).toHaveValue('3 hits vs Hunters')
  })

  it('Tab from a question asked in full goes to its chips', async () => {
    const user = userEvent.setup()
    render(<Host />)
    await user.keyboard('3 hits at home')
    const [first] = await chips()
    await user.keyboard('{Tab}')
    expect(first).toHaveFocus()
    expect(screen.getByRole('combobox')).toHaveValue('3 hits at home')
  })

  it('shows none for a name', async () => {
    const user = userEvent.setup()
    render(<Host />)
    await user.keyboard('standings')
    await screen.findAllByRole('option')
    expect(screen.queryByRole('toolbar', { name: 'Question' })).toBeNull()
  })
})
