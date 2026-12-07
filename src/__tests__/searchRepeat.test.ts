import { describe, expect, it } from 'vitest'
import { unrepeated } from '../searchRepeat'

describe('a question typed twice', () => {
  it('drops the repeat readers typed (Dec 2026 misses)', () => {
    expect(unrepeated('whitmorewhitmore')).toBe('whitmore')
    expect(unrepeated('alexia jorge alexia jorge')).toBe('alexia jorge')
    expect(unrepeated('most double plays grounded into double p')).toBe('most double plays grounded into')
    expect(unrepeated('Sato vs Hunters Sato vs Hunters')).toBe('Sato vs Hunters')
  })

  it('leaves alone what only looks like a repeat', () => {
    for (const t of ['home runs at home', 'hrhr', 'sato vs whitmore', 'kelsie whitmore', 'hits', '2 hr games', 'most hr vs hunters at home']) {
      expect(unrepeated(t)).toBe(t)
    }
  })
})
