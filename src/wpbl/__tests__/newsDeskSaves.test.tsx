import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { NewsWriteResult } from '../api/news'
import { readStash } from '../news/draftStore'

// What a writer keeps when a save is slow or a read fails: the words typed meanwhile, the reason a
// review did not go, and their own bio.

const user = { id: 'u1' }
vi.mock('../../AuthContext', () => ({ useAuth: () => ({ user, loading: false, openAuthDialog: () => {} }) }))
vi.mock('../news/access', async o => ({ ...await o<object>(), useNewsAccess: () => ({ read: true, write: true, owner: false }) }))
vi.mock('../useRosterMoves', async o => ({ ...await o<object>(), useWpblRosterMoves: () => [] }))
vi.mock('../news/ui', async o => ({ ...await o<object>(), useNewsRoster: () => ({ players: [], teams: [] }), PreviewBanner: () => null }))
const api = vi.hoisted(() => ({
  fetchMyNewsAuthor: vi.fn(), saveNewsPost: vi.fn(), setNewsStatus: vi.fn(), fetchNewsVersion: vi.fn(),
  fetchNewsDeskPosts: vi.fn(), fetchNewsTopics: vi.fn(),
}))
vi.mock('../api/news', async o => ({ ...await o<object>(), ...api }))
vi.mock('../api/newsComments', async o => ({ ...await o<object>(), fetchCommentsOn: async () => true }))
const { default: NewsDesk } = await import('../news/NewsDesk')

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } })
const newStory = async () => {
  render(<NewsDesk />)
  fireEvent.click(await screen.findByRole('button', { name: 'New' }))
  type('Headline', 'one')
}

describe('the desk while the network is slow or failing', () => {
  beforeEach(() => {
    vi.clearAllMocks(); localStorage.clear()
    api.fetchMyNewsAuthor.mockResolvedValue({ user_id: 'u1', display_name: 'Sam', bio: 'Covers Boston.', photo_url: null })
    api.saveNewsPost.mockResolvedValue({ ok: true, id: 'p1' })
    api.setNewsStatus.mockResolvedValue({ ok: true })
    api.fetchNewsVersion.mockResolvedValue('v2')
    api.fetchNewsDeskPosts.mockResolvedValue([])
    api.fetchNewsTopics.mockResolvedValue([])
  })

  it('keeps what is typed while a save is out, as unsaved', async () => {
    let answer: (r: NewsWriteResult) => void = () => {}
    api.saveNewsPost.mockReturnValue(new Promise<NewsWriteResult>(r => { answer = r }))
    await newStory()
    const box = field('Headline')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    type('Headline', 'one two')
    await act(async () => { answer({ ok: true, id: 'p1' }) })
    await screen.findByText('Saved')
    // The same field, not a remounted one: the caret and an open keyboard stay.
    expect(field('Headline')).toBe(box)
    expect(box.value).toBe('one two')
    expect(screen.getByText('Draft · Unsaved changes')).toBeDefined()
    await waitFor(() => expect(readStash('p1')?.title).toBe('one two'), { timeout: 2000 })
  })

  it('says why a new story did not go to review, and lets it be edited again', async () => {
    let answer: (r: NewsWriteResult) => void = () => {}
    api.setNewsStatus.mockReturnValue(new Promise<NewsWriteResult>(r => { answer = r }))
    await newStory()
    fireEvent.click(screen.getByRole('button', { name: 'Send for review' }))
    await waitFor(() => expect(api.setNewsStatus).toHaveBeenCalled())
    // Closed on success, so nothing may be typed that would not be sent.
    expect(field('Headline').closest('[inert]')).not.toBeNull()
    await act(async () => { answer({ ok: false, error: 'No connection' }) })
    expect((await screen.findByRole('alert')).textContent).toBe('No connection')
    expect(field('Headline').closest('[inert]')).toBeNull()
  })

  it('does not take a failed byline read for no byline', async () => {
    api.fetchMyNewsAuthor.mockRejectedValueOnce(new Error('down'))
    render(<NewsDesk />)
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect((await screen.findByLabelText('Bio') as HTMLTextAreaElement).value).toBe('Covers Boston.')
  })
})
