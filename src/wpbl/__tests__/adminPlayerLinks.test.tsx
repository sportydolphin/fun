import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import type { PlayerLinkRow } from '../derive/playerLinkSync'

const base = { player_id: 'p1', manual: false, reviewed_url: null, problem: null }
const rows: PlayerLinkRow[] = [
  { ...base, network: 'instagram', url: null, proposed_url: 'https://www.instagram.com/ada/' },
  { ...base, network: 'x', url: 'https://x.com/ada', proposed_url: 'https://x.com/ada', reviewed_url: 'https://x.com/ada' },
  { ...base, network: 'youtube', url: null, proposed_url: null, problem: 'a single video' },
]
const api = vi.hoisted(() => ({
  readPlayerLinkRows: vi.fn(), approvePlayerLinks: vi.fn(), refusePlayerLink: vi.fn(), setPlayerLink: vi.fn(),
}))
vi.mock('../api/playerLinks', () => api)
vi.mock('../api', () => ({ fetchWpblAllPlayers: () => Promise.resolve([{ id: 'p1', name: 'Ada Reyes' }]) }))
import AdminPlayerLinks from '../AdminPlayerLinks'

describe('AdminPlayerLinks', () => {
  beforeEach(() => {
    api.readPlayerLinkRows.mockResolvedValue(rows)
    for (const f of [api.approvePlayerLinks, api.refusePlayerLink, api.setPlayerLink]) f.mockReset().mockResolvedValue(true)
  })
  it('approves only what is waiting, and lists what is not an account', async () => {
    render(<AdminPlayerLinks />)
    fireEvent.click(await screen.findByRole('button', { name: 'Approve all (1)' }))
    await waitFor(() => expect(api.approvePlayerLinks).toHaveBeenCalledWith([rows[0]]))
    expect(screen.getByText('a single video')).toBeTruthy()
  })
  it('says so when a write fails', async () => {
    api.refusePlayerLink.mockResolvedValue(false)
    render(<AdminPlayerLinks />)
    fireEvent.click(await screen.findByRole('button', { name: 'Refuse Ada Reyes, Instagram' }))
    expect(await screen.findByText(/Not saved/)).toBeTruthy()
  })
})
