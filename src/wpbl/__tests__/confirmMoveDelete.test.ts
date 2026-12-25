// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WpblRosterMove } from '../types'
import { confirmMoveDelete } from '../news/confirmMoveDelete'

const { read } = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('../api/news', () => ({ fetchPostsOnTransaction: read }))

const m = (id: number, trade_id: string | null = null) => ({ id, trade_id }) as WpblRosterMove
const ask = vi.fn((_?: string) => false)
beforeEach(() => { read.mockReset(); ask.mockClear(); window.confirm = ask })

describe('deleting a transaction', () => {
  it('goes ahead without asking when nothing hangs on it', async () => {
    read.mockResolvedValue([])
    expect(await confirmMoveDelete(1, [m(1)])).toBe(true)
    expect(ask).not.toHaveBeenCalled()
  })

  it('names the stories it would leave loose, and takes no for an answer', async () => {
    read.mockResolvedValue(['Benites is back'])
    expect(await confirmMoveDelete(1, [m(1)])).toBe(false)
    expect(ask.mock.calls[0][0]).toContain('"Benites is back"')
  })

  it('asks when it could not check', async () => {
    read.mockResolvedValue(null)
    await confirmMoveDelete(1, [m(1)])
    expect(ask).toHaveBeenCalled()
  })

  it('counts a trade\'s stories only for its last row', async () => {
    read.mockResolvedValue([])
    await confirmMoveDelete(1, [m(1, 't'), m(2, 't')])
    expect(read).toHaveBeenLastCalledWith({ move: 1, trade: null })
    await confirmMoveDelete(1, [m(1, 't')])
    expect(read).toHaveBeenLastCalledWith({ move: 1, trade: 't' })
  })
})
