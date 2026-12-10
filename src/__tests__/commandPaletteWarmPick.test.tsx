// The lit row's sheet is warmed before Enter (`warmPick`, Dec 10, 2026): its link goes to the
// section once the row has stayed lit a moment, so the pick opens a sheet whose reads and code are
// already in hand. Rows passed over on the way are not warmed, since each warm starts real reads.

import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CommandPalette from '../CommandPalette'
import type { SearchResultRow } from '../mlb/state/SearchBridgeContext'

vi.mock('../lib/analytics', async importOriginal => ({ ...await importOriginal<typeof import('../lib/analytics')>(), track: vi.fn() }))

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const row = (key: string, title: string, href: string): SearchResultRow =>
  ({ key, title, subtitle: 'sub', avatar: { fallbackText: title[0] }, onSelect: vi.fn(), href })
const ROWS = [
  row('player-1', 'Kelsie Whitmore', '/wpbl/players/kelsie-whitmore'),
  row('player-2', 'Kelsie Whitfield', '/wpbl/players/kelsie-whitfield'),
]

describe('warming the lit row', () => {
  afterEach(() => cleanup())

  it("hands the section the lit row's link once it has stayed lit", async () => {
    const user = userEvent.setup()
    const warmPick = vi.fn()
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={ROWS} idle={[]} searching={false} warmPick={warmPick} />)
    await user.type(screen.getByRole('combobox'), 'kelsie')
    await waitFor(() => expect(warmPick).toHaveBeenCalledWith('/wpbl/players/kelsie-whitmore'))
    await user.keyboard('{ArrowDown}')
    await waitFor(() => expect(warmPick).toHaveBeenLastCalledWith('/wpbl/players/kelsie-whitfield'))
  })

  it('skips a row the arrows only pass over', async () => {
    const user = userEvent.setup()
    const warmPick = vi.fn()
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={ROWS} idle={[]} searching={false} warmPick={warmPick} />)
    await user.type(screen.getByRole('combobox'), 'kelsie')
    await waitFor(() => expect(warmPick).toHaveBeenCalledTimes(1))
    await user.keyboard('{ArrowDown}{ArrowUp}')
    await sleep(700)
    expect(warmPick).not.toHaveBeenCalledWith('/wpbl/players/kelsie-whitfield')
  })

  it('warms nothing while the box is closed', async () => {
    const warmPick = vi.fn()
    render(<CommandPalette open={false} onClose={() => {}} section="wpbl" results={ROWS} idle={[]} searching={false} warmPick={warmPick} />)
    await sleep(700)
    expect(warmPick).not.toHaveBeenCalled()
  })
})
