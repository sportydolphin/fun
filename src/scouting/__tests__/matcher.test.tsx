import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import type { MatchData } from '../api'

// The matcher is the only place a reader changes what the hub shows, so what is pinned here is the
// wiring: open questions come first and same-birthday ones lead, a Match sends that candidate,
// None of these sends 'none', Undo reopens, and a refusal from the database is shown, not swallowed.
// Made-up players throughout.

const data = (): MatchData => ({
  questions: [
    {
      source: 'japan', hub_id: 'wbsc:jpn-hana-aoki', hub_name: 'Hana Aoki', hub_birth: '2001', answer: null, answered_by: null, answered_at: null,
      candidates: [{ omyu_id: 'omyu:20010909-石井月', omyu_name: '石井 月', birth_date: '2001-09-09', teams: ['Test Team B'], same_day: false }],
    },
    {
      source: 'japan', hub_id: 'wpbl:x', hub_name: 'Mika Sato', hub_birth: '2001-02-03', answer: null, answered_by: null, answered_at: null,
      candidates: [{ omyu_id: 'omyu:20010203-青木花', omyu_name: '青木 花', birth_date: '2001-02-03', teams: ['Test Team A'], same_day: true }],
    },
  ],
  people: [{ id: 'omyu:20010203-青木花', name: '青木 花', country: 'JPN', wpbl_player_id: null, bats: 'R', throws: 'R', position: 'SS', birth_date: '2001-02-03', birth_year: null, rostered: false }],
  lines: [
    { person_id: 'omyu:20010203-青木花', source: 'japan', event_key: 'omyu-1', season: 2026, event: 'Test Cup 2026', team: 'Test Team A', level: 'Adult', batting: { pa: 10, ab: 8, h: 4, bb: 2 }, pitching: null, url: null },
    { person_id: 'wpbl:x', source: 'wpbl', event_key: 'wpbl-2026-regular', season: 2026, event: 'WPBL 2026', team: 'SF', level: 'Pro', batting: { ab: 20, h: 5 }, pitching: null, url: null },
  ],
})

const answerMatch = vi.fn(async (..._a: unknown[]): Promise<string | null> => null)
vi.mock('../api', () => ({
  fetchMatches: vi.fn(async () => data()),
  answerMatch: (...a: unknown[]) => answerMatch(...a),
}))

const { default: Matcher } = await import('../Matcher')

beforeEach(() => answerMatch.mockClear())

describe('Matcher', () => {
  it('leads with the same-birthday question and shows each side\'s numbers', async () => {
    render(<Matcher me="Owner" onOpenPlayer={() => {}} />)
    const sections = await screen.findAllByRole('region')
    expect(sections.map(s => s.getAttribute('aria-label'))).toEqual(['Mika Sato', 'Hana Aoki'])
    expect(within(sections[0]).getByText('Same birthday')).toBeTruthy()
    expect(within(sections[0]).getByText('10 PA, .500/.600/.500')).toBeTruthy()
    expect(within(sections[0]).getByText(/WPBL 2026 · 20 PA, \.250/)).toBeTruthy()
    expect(screen.getByText('2 open of 2')).toBeTruthy()
  })

  it('sends a match, then Undo reopens it', async () => {
    render(<Matcher me="Owner" onOpenPlayer={() => {}} />)
    const first = (await screen.findAllByRole('region'))[0]
    fireEvent.click(within(first).getByRole('button', { name: 'Match' }))
    await waitFor(() => expect(answerMatch).toHaveBeenCalledWith('japan', 'wpbl:x', 'omyu:20010203-青木花'))
    await waitFor(() => expect(within(first).getByText(/^Matched, Owner/)).toBeTruthy())
    fireEvent.click(within(first).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(answerMatch).toHaveBeenLastCalledWith('japan', 'wpbl:x', null))
  })

  it('sends "none" and shows a refusal', async () => {
    render(<Matcher me="Owner" onOpenPlayer={() => {}} />)
    const second = (await screen.findAllByRole('region'))[1]
    answerMatch.mockResolvedValueOnce('Already matched to Mika Sato.')
    fireEvent.click(within(second).getByRole('button', { name: 'None of these' }))
    await waitFor(() => expect(answerMatch).toHaveBeenCalledWith('japan', 'wbsc:jpn-hana-aoki', 'none'))
    expect((await within(second).findByRole('alert')).textContent).toBe('Already matched to Mika Sato.')
  })
})
