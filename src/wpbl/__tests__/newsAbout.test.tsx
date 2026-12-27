import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { NewsStory } from '../api/news'

// The News section on a player or team page, and the pages' answer to a read that failed.
const api = vi.hoisted(() => ({
  fetchNewsAbout: vi.fn(), fetchNewsFeed: vi.fn(), fetchNewsStory: vi.fn(), fetchNewsStoryById: vi.fn(),
  fetchNewsTopics: vi.fn(async () => []), fetchNewsDeskPosts: vi.fn(async () => []),
}))
vi.mock('../api/news', () => api)
const access = vi.hoisted(() => ({ read: true, write: false, owner: false }))
vi.mock('../news/access', () => ({ useNewsAccess: () => access }))
vi.mock('../../AuthContext', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('../useRosterMoves', () => ({ useWpblRosterMoves: () => [] }))
vi.mock('../news/Comments', () => ({ Comments: () => null }))
vi.mock('../news/Reactions', () => ({ Reactions: () => null }))
vi.mock('../news/ui', async orig => ({ ...await orig<object>(), useNewsRoster: () => ({ players: [], teams: [] }) }))
const { NewsAboutSlot } = await import('../news/NewsAboutSlot')
const { default: NewsPage } = await import('../news/NewsPage')

const story = (over: Partial<NewsStory> = {}) => ({
  id: 's1', slug: 'a-story', kind: 'story', title: 'A story', dek: null, body: 'Text', cover_url: null, author_id: 'w', status: 'published',
  published_at: '2026-12-20T15:00:00Z', updated_at: '2026-12-20T15:00:00Z', sources: [], tags: [], author: null, ...over,
}) as unknown as NewsStory

beforeEach(() => {
  access.read = true
  for (const f of [api.fetchNewsAbout, api.fetchNewsFeed, api.fetchNewsStory]) f.mockReset()
  api.fetchNewsFeed.mockResolvedValue([])
})

describe('News on a player or team page', () => {
  it('lists the stories, each at its own path', async () => {
    api.fetchNewsAbout.mockResolvedValue([story()])
    render(<NewsAboutSlot kind="player" id="p1" />)
    const link = await screen.findByRole('link', { name: /A story/ })
    expect(link.getAttribute('href')).toBe('/wpbl/news/a-story')
    expect(screen.getByRole('link', { name: /All news/ }).getAttribute('href')).toBe('/wpbl/news?player=p1')
  })
  it('asks for nothing when the reader cannot read the news', async () => {
    access.read = false
    render(<NewsAboutSlot kind="team" id="BOS" />)
    await act(async () => {})
    expect(api.fetchNewsAbout).not.toHaveBeenCalled()
  })
})

describe('a story', () => {
  it('says a failed read failed, and tries again', async () => {
    api.fetchNewsStory.mockRejectedValueOnce(new Error('down')).mockResolvedValue(story())
    window.history.replaceState(null, '', '/wpbl/news/a-story')
    render(<NewsPage path="/wpbl/news/a-story" />)
    expect((await screen.findByRole('alert')).textContent).toContain('Story did not load')
    expect(screen.queryByText('No story here.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Text')).toBeTruthy()
  })
  it('says there is no story when there is none', async () => {
    api.fetchNewsStory.mockResolvedValue(null)
    render(<NewsPage path="/wpbl/news/gone" />)
    expect(await screen.findByText('No story here.')).toBeTruthy()
  })
  it('moves the address to match the status', async () => {
    api.fetchNewsStory.mockResolvedValue(story())
    window.history.replaceState(null, '', '/wpbl/news?story=a-story')
    const live = render(<NewsPage path="/wpbl/news" />)
    await waitFor(() => expect(window.location.pathname).toBe('/wpbl/news/a-story'))
    live.unmount()
    api.fetchNewsStory.mockResolvedValue(story({ status: 'draft' }))
    render(<NewsPage path="/wpbl/news/a-story" />)
    await waitFor(() => expect(window.location.pathname + window.location.search).toBe('/wpbl/news?story=a-story'))
  })
})

describe('the feed', () => {
  it('says a failed read failed', async () => {
    api.fetchNewsFeed.mockRejectedValue(new Error('down'))
    window.history.replaceState(null, '', '/wpbl/news')
    render(<NewsPage path="/wpbl/news" />)
    expect((await screen.findByRole('alert')).textContent).toContain('News did not load')
  })
})
