import { describe, expect, it } from 'vitest'
import { REACTIONS, tallyFor, toggled } from '../news/reactionTally'

// WPBL NOW reactions: the database returns rows only for kinds someone gave, so a kind missing from
// the answer must read as zero, and a tap must flip the reader's own without going below zero.

describe('tallyFor', () => {
  it('gives every kind a count, zero when the database sent no row', () => {
    const t = tallyFor([{ post_id: 'a', kind: 'fire', n: 3, mine: true }], 'a')
    expect(Object.keys(t)).toEqual(REACTIONS.map(r => r.kind))
    expect(t.fire).toEqual({ n: 3, mine: true })
    expect(t.like).toEqual({ n: 0, mine: false })
  })

  it('ignores other posts and kinds it does not know', () => {
    const t = tallyFor([
      { post_id: 'b', kind: 'like', n: 9, mine: false },
      { post_id: 'a', kind: 'shrug', n: 2, mine: false },
    ], 'a')
    expect(Object.values(t).every(x => x.n === 0)).toBe(true)
  })
})

describe('toggled', () => {
  it('adds the reader and takes them back', () => {
    const start = tallyFor([{ post_id: 'a', kind: 'love', n: 2, mine: false }], 'a')
    const on = toggled(start, 'love')
    expect(on.love).toEqual({ n: 3, mine: true })
    expect(toggled(on, 'love').love).toEqual({ n: 2, mine: false })
    expect(on.like).toEqual(start.like)
  })

  it('never shows a negative count', () => {
    expect(toggled(tallyFor([], 'a'), 'clap').clap.n).toBe(1)
    expect(toggled({ ...tallyFor([], 'a'), clap: { n: 0, mine: true } }, 'clap').clap.n).toBe(0)
  })
})
