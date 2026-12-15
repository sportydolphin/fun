import { describe, expect, it, vi } from 'vitest'

// The two clients, told apart by which one a read was handed. Neither touches the network.
const cached = vi.fn()
const uncached = vi.fn()
vi.mock('../../lib/supabase', () => ({ supabase: { from: cached, fromUncached: uncached } }))

const { readCurrent } = await import('../api/core')

type Read = { rows: number[]; current: boolean }
const settled = (r: Read) => r.current || r.rows.length === 0

describe('readCurrent', () => {
  it('keeps a current answer from the edge and asks nothing more', async () => {
    const read = vi.fn(async (_from: unknown): Promise<Read> => ({ rows: [1], current: true }))
    expect(await readCurrent(read, settled)).toEqual({ rows: [1], current: true })
    expect(read.mock.calls.map(c => c[0])).toEqual([cached])
  })

  it('asks the database itself when the edge hands rows older than the marker (Dec 15, 2026)', async () => {
    const read = vi.fn(async (from: unknown): Promise<Read> =>
      from === cached ? { rows: [1], current: false } : { rows: [2], current: true })
    expect(await readCurrent(read, settled)).toEqual({ rows: [2], current: true })
    expect(read.mock.calls.map(c => c[0])).toEqual([cached, uncached])
  })

  it('lets a second disagreement stand: the job has not run yet', async () => {
    const read = vi.fn(async (): Promise<Read> => ({ rows: [1], current: false }))
    expect((await readCurrent(read, settled)).current).toBe(false)
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('does not ask again for a player the job never stored', async () => {
    const read = vi.fn(async (): Promise<Read> => ({ rows: [], current: false }))
    await readCurrent(read, settled)
    expect(read).toHaveBeenCalledTimes(1)
  })
})
