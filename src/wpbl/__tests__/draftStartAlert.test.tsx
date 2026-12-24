import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { DraftStartAlert } from '../DraftStartAlert'
import AdminDraftAlert, { alertRun } from '../AdminDraftAlert'
import type { DraftAlert } from '../api'

const h = vi.hoisted(() => ({
  user: null as { id: string } | null, signIn: vi.fn(), setPref: vi.fn(), supported: true, status: vi.fn(), send: vi.fn(),
}))
vi.mock('../../AuthContext', () => ({ useAuth: () => ({ user: h.user, openAuthDialog: h.signIn }) }))
vi.mock('../../lib/push', () => ({ pushSupported: () => h.supported }))
vi.mock('../../lib/analytics', async orig => ({ ...await orig<typeof import('../../lib/analytics')>(), track: vi.fn() }))
vi.mock('../reminders', () => ({ getCachedDraftPref: () => false, fetchDraftPref: () => Promise.resolve(null), setDraftPref: h.setPref }))
vi.mock('../api', () => ({ fetchDraftAlert: h.status, sendDraftAlert: h.send }))

beforeEach(() => {
  h.user = { id: 'u1' }; h.supported = true
  h.signIn.mockReset(); h.setPref.mockReset().mockResolvedValue(null); h.send.mockReset().mockResolvedValue(true); h.status.mockReset()
})
const button = () => screen.getByRole('button', { name: 'Notify me when it starts' })

describe('the draft page button', () => {
  it('turns on and off', async () => {
    render(<DraftStartAlert />)
    fireEvent.click(button())
    await waitFor(() => expect(button()).toHaveAttribute('aria-pressed', 'true'))
    fireEvent.click(button())
    await waitFor(() => expect(button()).toHaveAttribute('aria-pressed', 'false'))
    expect(h.setPref.mock.calls).toEqual([['u1', true], ['u1', false]])
  })

  it('stays off and says why when it cannot be delivered', async () => {
    h.setPref.mockResolvedValue('Notifications are blocked.')
    render(<DraftStartAlert />)
    fireEvent.click(button())
    expect(await screen.findByRole('alert')).toHaveTextContent('Notifications are blocked.')
    expect(button()).toHaveAttribute('aria-pressed', 'false')
  })

  it('asks for sign-in, but not on a browser that could never deliver it', () => {
    h.user = null
    const { unmount } = render(<DraftStartAlert />)
    fireEvent.click(button())
    expect(h.signIn).toHaveBeenCalledTimes(1)
    unmount()
    h.supported = false
    render(<DraftStartAlert />)
    fireEvent.click(button())
    expect(h.signIn).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })
})

const row = (o: Partial<DraftAlert>): DraftAlert => ({
  requested_at: null, finished_at: null, announced_at: null, note: null, test_requested_at: null, test_finished_at: null, test_note: null, waiting: 14, ...o,
})

describe('the owner sending it', () => {
  it('says how many it reaches before it sends, and a test goes only to the owner', async () => {
    h.status.mockResolvedValue(row({}))
    render(<AdminDraftAlert />)
    await screen.findByText('14 readers to notify')
    fireEvent.click(screen.getByRole('button', { name: 'Notify readers' }))
    expect(h.send).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Send to 14 readers' }))
    await waitFor(() => expect(h.send).toHaveBeenLastCalledWith(false))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send to me' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Send to me' }))
    await waitFor(() => expect(h.send).toHaveBeenLastCalledWith(true))
  })

  it('cannot be sent twice, and can be retried after a failure', async () => {
    const at = '2027-03-01T00:00:00Z', later = '2027-03-01T00:01:00Z'
    h.status.mockResolvedValue(row({ requested_at: at, finished_at: later, announced_at: later, note: 'Sent to 14 readers' }))
    const { unmount } = render(<AdminDraftAlert />)
    await screen.findByText('Sent to 14 readers')
    expect(screen.getByRole('button', { name: 'Sent' })).toBeDisabled()
    unmount()
    h.status.mockResolvedValue(row({ requested_at: at, finished_at: later, note: 'Sent to 12 readers, 2 not reached' }))
    render(<AdminDraftAlert />)
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeEnabled()
  })

  it('reads a request the job never answered as lost after five minutes', () => {
    const at = '2027-03-01T00:00:00Z', t = Date.parse(at)
    expect(alertRun(null, null, t)).toBe('idle')
    expect(alertRun(at, null, t + 60_000)).toBe('sending')
    expect(alertRun(at, '2027-02-01T00:00:00Z', t + 6 * 60_000)).toBe('lost')
  })
})
