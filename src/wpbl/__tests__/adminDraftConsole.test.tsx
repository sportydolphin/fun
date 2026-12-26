import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import AdminDraftConsole from '../AdminDraftConsole'
import { DRAFT_POOL_RETURNING } from '../offseason2027'
import type { WpblPlayer, WpblRosterMove } from '../types'

const { save, remove, setLive, state } = vi.hoisted(() => ({
  save: vi.fn((_: unknown) => Promise.resolve(true)), remove: vi.fn((_: number) => Promise.resolve(true)),
  setLive: vi.fn((_: boolean) => Promise.resolve(true)), state: { moves: [] as WpblRosterMove[] | null, after: null as WpblRosterMove[] | null },
}))
const RETURNING = DRAFT_POOL_RETURNING[0].id
const PLAYERS = [
  { id: RETURNING, name: 'Paloma Benach' }, { id: 'pool-1', name: 'Zoé Newcomer', pool: { country: 'CAN' } },
] as WpblPlayer[]
vi.mock('../api', () => ({
  fetchWpblAllPlayers: () => Promise.resolve(PLAYERS), fetchDraftLive: () => Promise.resolve(false),
  saveDraftLive: setLive, readWpblRosterMoves: () => Promise.resolve(state.after), ROSTER_MOVES_CHANGED_EVENT: 'moves', saveWpblRosterMove: save, deleteWpblRosterMove: remove,
}))
vi.mock('../news/confirmMoveDelete', () => ({ confirmMoveDelete: () => Promise.resolve(true) }))
vi.mock('../AdminDraftAlert', () => ({ default: () => null }))
vi.mock('../useRosterMoves', () => ({ useRecordedMoves: () => state.moves }))

const drafted = (pick: number, o: Partial<WpblRosterMove>) => ({
  id: pick, season: 2027, kind: 'drafted', team_id: 'BOS', player_id: null, player_name: null, from_team_id: null, trade_id: null,
  pick_team_id: null, draft_round: 1, draft_pick: pick, announced_on: '2027-03-01', source_url: 'https://example.com/draft', ...o,
}) as WpblRosterMove

const type = async (name: string) => {
  const box = screen.getByRole('combobox', { name: 'Player' })
  fireEvent.change(box, { target: { value: name } })
  return box
}
beforeEach(() => { state.moves = [drafted(1, { player_id: RETURNING })]; save.mockClear(); remove.mockClear(); setLive.mockClear() })

describe('the draft console', () => {
  it('records the next pick for its holder, with the last link, by name for a new player', async () => {
    // New York's first pick went to Los Angeles.
    state.moves = [...state.moves!, drafted(0, { id: 9, kind: 'traded', team_id: 'LA', from_team_id: 'NY', pick_team_id: 'NY', trade_id: 't', draft_pick: null })]
    render(<AdminDraftConsole />)
    await screen.findByText(/Paloma Benach/)
    const box = await type('newc')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(box).toHaveValue('Zoé Newcomer')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Record pick' })).toBeEnabled())
    fireEvent.submit(box.closest('form')!)
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    expect(save.mock.calls[0][0]).toMatchObject({
      kind: 'drafted', team_id: 'LA', draft_round: 1, draft_pick: 2, player_id: null, player_name: 'Zoé Newcomer', source_url: 'https://example.com/draft',
    })
  }, 30_000)

  it('records an unknown name from its button, never from Enter', async () => {
    render(<AdminDraftConsole />)
    const box = await type('Zoe Newcomr')
    const button = await screen.findByRole('button', { name: 'Record new name' })
    await waitFor(() => expect(button).toBeEnabled())
    fireEvent.submit(box.closest('form')!)
    expect(save).not.toHaveBeenCalled()
    fireEvent.click(button)
    await waitFor(() => expect(save.mock.calls[0][0]).toMatchObject({ player_id: null, player_name: 'Zoe Newcomr', draft_pick: 2 }))
  }, 30_000)

  it('says when a refused pick was already recorded elsewhere', async () => {
    save.mockResolvedValueOnce(false)
    state.after = [...state.moves!, drafted(2, { player_name: 'Someone Else' })]
    render(<AdminDraftConsole />)
    await type('Zoe Newcomr')
    const button = await screen.findByRole('button', { name: 'Record new name' })
    await waitFor(() => expect(button).toBeEnabled())
    fireEvent.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent('#2 is already recorded')
  }, 30_000)

  it('refuses a player already picked, and removes a pick', async () => {
    render(<AdminDraftConsole />)
    await screen.findByText(/Paloma Benach/)
    await type('Paloma Benach')
    expect(await screen.findByText('Already on a roster')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Record pick' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Paloma Benach' }))
    await waitFor(() => expect(remove).toHaveBeenCalledWith(1))
  }, 30_000)

  it('offers nothing to record before the moves are in, and turns the draft on', async () => {
    state.moves = null
    render(<AdminDraftConsole />)
    expect(screen.getByText(/— of 40 picks/)).toBeInTheDocument()
    await type('Zoé Newcomer')
    expect(screen.getByRole('button', { name: 'Record pick' })).toBeDisabled()
    const live = screen.getByRole('switch', { name: 'Live' })
    await waitFor(() => expect(live).toBeEnabled())
    fireEvent.click(live)
    await waitFor(() => expect(setLive).toHaveBeenCalledWith(true))
  }, 30_000)
})
