import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import DraftPage from '../DraftPage'
import { UnitsProvider } from '../../UnitsContext'
import { draftStarted, ROSTERS_2026 } from '../offseason2027'
import type { WpblPlayer, WpblRosterMove } from '../types'

const { live, refresh } = vi.hoisted(() => ({ live: vi.fn(), refresh: vi.fn() }))
const WHO = ROSTERS_2026.BOS[0]
vi.mock('../api', async orig => ({
  ...await orig<typeof import('../api')>(),
  fetchWpblTeams: () => Promise.resolve([]), fetchWpblAllPlayers: () => Promise.resolve([{ id: WHO, name: 'First Pick' }] as WpblPlayer[]),
  fetchWpblRosterMoves: () => Promise.resolve([]), refreshWpblRosterMoves: refresh, getCachedWpblRosterMoves: () => null,
  fetchWpblPlayerSeasons: () => Promise.resolve({ rows: [] }), fetchDraftLive: live,
}))
vi.mock('../../AuthContext', () => ({ useAuth: () => ({ user: null, openAuthDialog: () => {} }) }))
vi.mock('../api/draftTracked', () => ({ fetchDraftPoolTracked: () => Promise.resolve([]) }))
vi.mock('../api/news', () => ({ fetchNewsFeed: () => Promise.resolve([]) }))

const PICK = [{ id: 1, season: 2027, kind: 'drafted', player_id: WHO, player_name: null, team_id: 'BOS', draft_round: 1, draft_pick: 1, announced_on: '2027-03-01', source_url: 'https://example.com' }] as WpblRosterMove[]
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

beforeEach(() => { vi.useFakeTimers(); live.mockReset(); refresh.mockReset().mockResolvedValue(PICK) })
afterEach(() => { vi.useRealTimers() })

describe('the draft page on draft night', () => {
  it('starts on its own once the switch is on, and keeps going through a failed read', async () => {
    live.mockResolvedValue(false)
    render(<UnitsProvider><DraftPage path="/wpbl/draft" onNavigate={() => {}} /></UnitsProvider>)
    await tick(0)
    expect(screen.queryByText('Live')).toBeNull()
    expect(screen.getByRole('button', { name: 'Notify me when it starts' })).toBeInTheDocument()
    await tick(15_000)
    expect(refresh).not.toHaveBeenCalled()

    live.mockResolvedValue(true)
    await tick(45_000)
    expect(screen.getByText('Live')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Notify me when it starts' })).toBeNull()
    expect(screen.getByText(/^1 of 40 picks made · Next #2 NY/)).toBeInTheDocument()

    live.mockResolvedValue(null)
    await tick(15_000)
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Live')).toBeInTheDocument()

    live.mockResolvedValue(false)
    await tick(15_000)
    expect(refresh).toHaveBeenCalledTimes(3)   // the last pick may have landed since
    expect(screen.queryByText('Live')).toBeNull()
  }, 30_000)

  it('leads with the picks from the day the draft starts', () => {
    expect(draftStarted(5, null)).toBe(false)
    expect(draftStarted(5, 6)).toBe(false)
    expect(draftStarted(6, 6)).toBe(true)
  })
})
