import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { NewsStory } from '../api/news'

const setNewsStatus = vi.fn(async (..._: unknown[]) => ({ ok: true }) as { ok: boolean; error?: string })
vi.mock('../api/news', () => ({ setNewsStatus: (...a: unknown[]) => setNewsStatus(...a) }))
const { ReviewActions } = await import('../news/ReviewActions')

// What the page offers has to match what news_set_status takes (docs/NEWS_DESK.md, "The role").

const story = (status: NewsStory['status']) => ({ id: 's1', status, updated_at: '2026-12-26T00:00:00Z' }) as NewsStory
const button = (name: string) => screen.queryByRole('button', { name })

describe('the decisions on a post\'s page', () => {
  beforeEach(() => { setNewsStatus.mockClear() })

  it('never offers an author their own approval, but does offer Take down', () => {
    const own = render(<ReviewActions story={story('review')} isMine onDone={() => {}} />)
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    own.unmount()
    render(<ReviewActions story={story('published')} isMine onDone={() => {}} />)
    expect(button('Take down')).not.toBeNull()
  })

  it('approves the version on screen', async () => {
    const done = vi.fn()
    render(<ReviewActions story={story('review')} isMine={false} onDone={done} />)
    fireEvent.click(button('Approve')!)
    await waitFor(() => expect(done).toHaveBeenCalled())
    expect(setNewsStatus).toHaveBeenCalledWith('s1', 'published', null, '2026-12-26T00:00:00Z')
  })

  it('needs a note to send back and none to take down', () => {
    const back = render(<ReviewActions story={story('review')} isMine={false} onDone={() => {}} />)
    fireEvent.click(button('Send back')!)
    expect((button('Send back') as HTMLButtonElement).disabled).toBe(true)
    back.unmount()
    render(<ReviewActions story={story('published')} isMine={false} onDone={() => {}} />)
    fireEvent.click(button('Take down')!)
    fireEvent.click(button('Take down')!)
    expect(setNewsStatus).toHaveBeenCalledWith('s1', 'draft', null, '2026-12-26T00:00:00Z')
  })

  it('says why the database refused', async () => {
    setNewsStatus.mockResolvedValueOnce({ ok: false, error: 'Someone else changed this post. Reload to see it.' })
    render(<ReviewActions story={story('review')} isMine={false} onDone={() => {}} />)
    fireEvent.click(button('Approve')!)
    expect((await screen.findByRole('alert')).textContent).toContain('Someone else changed this post')
  })
})
