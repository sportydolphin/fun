import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { commentCard, type CommentCard } from '../../../shared/newsComments.js'
import { answerNewsComment, isNewsComment } from '../discordNewsComments'
import { isNewsReview } from '../discordNewsReview'
import type { NewsComment, NewsThread } from '../api/newsComments'

const auth = { user: { id: 'u1' } as { id: string } | null, openAuthDialog: vi.fn() }
vi.mock('../../AuthContext', () => ({ useAuth: () => auth }))
const api = {
  fetchNewsComments: vi.fn(), addNewsComment: vi.fn(), deleteNewsComment: vi.fn(),
  reportNewsComment: vi.fn(), moderateNewsComment: vi.fn(), switchNewsComments: vi.fn(),
}
vi.mock('../api/newsComments', () => api)
const { Comments } = await import('../news/Comments')

const comment = (id: string, over: Partial<NewsComment> = {}): NewsComment => ({
  id, parent_id: null, created_at: '2026-12-26T12:00:00Z', status: 'visible', body: `words ${id}`, username: `user_${id}`,
  mine: false, reported: false, author_blocked: false, ...over,
})
const thread = (over: Partial<NewsThread> = {}): NewsThread =>
  ({ open: true, site_on: true, staff: false, username: 'me', blocked: false, comments: [], ...over })
const show = async (t: NewsThread | null | undefined) => {
  api.fetchNewsComments.mockResolvedValue(t)
  render(<Comments postId="p1" />)
  await waitFor(() => expect(screen.queryByText('Loading')).toBeNull())
}
const buttons = (scope: HTMLElement = document.body) => within(scope).queryAllByRole('button').map(b => b.textContent)

describe('a story\'s comments', () => {
  beforeEach(() => { vi.clearAllMocks(); auth.user = { id: 'u1' }; vi.spyOn(window, 'confirm').mockReturnValue(true) })

  it('offers a reader Reply and Report, and Delete only on their own', async () => {
    await show(thread({ comments: [comment('a'), comment('b', { mine: true })] }))
    const [a, b] = screen.getAllByRole('listitem')
    expect(buttons(a)).toEqual(['Reply', 'Report'])
    expect(buttons(b)).toEqual(['Reply', 'Delete'])
  })

  it('offers the role Remove and Block, and Keep on one readers hid', async () => {
    await show(thread({ staff: true, comments: [comment('a'), comment('b', { status: 'held' }), comment('c', { status: 'removed', author_blocked: true })] }))
    const [a, b, c] = screen.getAllByRole('listitem')
    expect(buttons(a)).toEqual(['Reply', 'Remove', 'Block'])
    expect(buttons(b)).toEqual(['Keep', 'Remove', 'Block'])
    expect(buttons(c)).toEqual(['Restore', 'Unblock'])
  })

  it('shows a held reply whose deleted parent was not sent, with its buttons', async () => {
    await show(thread({ staff: true, comments: [comment('b', { parent_id: 'gone', status: 'held' })] }))
    expect(screen.queryByText('No comments')).toBeNull()
    expect(buttons(screen.getByRole('listitem'))).toEqual(['Keep', 'Remove', 'Block'])
  })

  it('keeps what was typed when the database refuses it, and says why', async () => {
    await show(thread())
    api.addNewsComment.mockResolvedValue({ ok: false, error: 'Links are not allowed in comments' })
    const box = screen.getByLabelText('Comment') as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: 'see foo.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Post' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Links are not allowed in comments')
    expect(box.value).toBe('see foo.com')
  })

  it('sends a reply under the comment it answers', async () => {
    await show(thread({ comments: [comment('a')] }))
    api.addNewsComment.mockResolvedValue({ ok: true })
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }))
    fireEvent.change(screen.getByLabelText('Reply to user_a'), { target: { value: 'hello' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Post' })[1])
    await waitFor(() => expect(api.addNewsComment).toHaveBeenCalledWith('p1', 'a', 'hello'))
  })

  it('has no form when comments are off, the reader is blocked or has no username', async () => {
    for (const [t, text] of [
      [thread({ open: false, comments: [comment('a')] }), 'Comments are off'],
      [thread({ blocked: true }), 'This account cannot comment'],
      [thread({ username: null }), 'Set a username in Settings to comment'],
    ] as const) {
      api.fetchNewsComments.mockResolvedValue(t)
      const { unmount } = render(<Comments postId="p1" />)
      expect(await screen.findByText(text)).toBeTruthy()
      expect(screen.queryByLabelText('Comment')).toBeNull()
      expect(screen.queryByRole('button', { name: 'Reply' })).toBeNull()
      unmount()
    }
  })

  it('says a failed read failed rather than that there are none', async () => {
    await show(undefined)
    expect(screen.getByText(/did not load/)).toBeTruthy()
    expect(screen.queryByText('No comments')).toBeNull()
  })
})

const card = (over: Partial<CommentCard> = {}): CommentCard => ({
  id: 'c1', status: 'visible', reports: 0, body: 'words', created_at: '2026-12-26T12:00:00Z', username: 'reader',
  title: 'Story', slug: 'story', reply_to: null, blocked: false, by: null, ...over,
})
const labels = (c: ReturnType<typeof commentCard>) =>
  (c.components as { components: { label: string }[] }[]).flatMap(r => r.components.map(b => b.label))

describe('a comment in Discord', () => {
  it('offers what can be done with it now', () => {
    expect(labels(commentCard(card()))).toEqual(['Remove', 'Block', 'Open story'])
    expect(labels(commentCard(card({ reports: 1 })))).toEqual(['Keep', 'Remove', 'Block', 'Open story'])
    expect(labels(commentCard(card({ status: 'removed', blocked: true, by: 'Sam' })))).toEqual(['Restore', 'Unblock', 'Open story'])
  })

  it('drops the words of one its author deleted', () => {
    expect(JSON.stringify(commentCard(card({ status: 'deleted', body: '' })))).not.toContain('reader')
    // Left out, Discord would keep the old embed, words and all.
    expect(commentCard(card({ status: 'deleted' })).embeds).toEqual([])
  })

  it('answers a tap with the database\'s card, and keeps its buttons apart from a story\'s', async () => {
    expect(isNewsReview('newsc:remove:c1')).toBe(false)
    expect(isNewsComment('news:approve:p1:1')).toBe(false)
    const http = vi.fn(async (..._: unknown[]) => new Response(JSON.stringify({ ok: true, card: card({ status: 'removed', by: 'Sam' }) })))
    const tap = { data: { custom_id: 'newsc:remove:c1' }, member: { user: { id: '42' } } }
    const env = { url: 'https://db.test', serviceKey: 'k' }
    const out = await answerNewsComment(tap, env, http as unknown as typeof fetch) as { type: number; data: { content: string } }
    expect(out.type).toBe(7)
    expect(out.data.content).toContain('Removed by Sam')
    expect(JSON.parse((http.mock.calls[0][1] as RequestInit).body as string)).toEqual({ p_id: 'c1', p_discord_user: '42', p_action: 'remove' })
    // Refused or unreachable: told privately, and the message in the channel is left as it was.
    for (const res of [new Response(JSON.stringify({ ok: false, reason: 'not_approver' })), new Response('', { status: 500 })]) {
      const no = await answerNewsComment(tap, env, (async () => res) as unknown as typeof fetch) as { type: number }
      expect(no.type).toBe(4)
    }
  })
})
