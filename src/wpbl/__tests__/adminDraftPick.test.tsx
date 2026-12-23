import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import AdminRosterMoveForm from '../AdminRosterMoveForm'
import type { WpblPlayer } from '../types'

// The form offered a pool addition and saved the addition's own id, which the table refuses.
const save = vi.hoisted(() => vi.fn((_: unknown) => Promise.resolve(true)))
vi.mock('../api', () => ({ saveWpblRosterMove: save, deleteWpblRosterMove: vi.fn() }))

const NEW = { id: 'pool-1', name: 'Zoé Newcomer', pool: { country: 'CAN' } } as WpblPlayer

async function choose(label: string, option: RegExp | string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }))
  fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: option }))
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
}

describe('recording a draft pick', () => {
  it('saves a pool addition by name', async () => {
    render(<AdminRosterMoveForm club="BOS" clubName="Boston Hunters" moves={[]} players={[NEW]} source="https://example.com/p" day="2027-03-01" />)
    await choose('Pick', 'Round 1, pick 1')
    await choose('Player', 'Zoé Newcomer')
    fireEvent.click(screen.getByRole('button', { name: 'Save move' }))
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    expect(save.mock.calls[0][0]).toMatchObject({ kind: 'drafted', player_id: null, player_name: 'Zoé Newcomer', draft_round: 1, draft_pick: 1 })
  }, 30_000)
})
