import { describe, expect, it } from 'vitest'
import { formatHeight } from '../height'

describe('formatHeight', () => {
  it('prints feet and inches the way StatsAPI does', () => {
    expect(formatHeight(66)).toBe(`5' 6"`)
    expect(formatHeight(72)).toBe(`6' 0"`)
    expect(formatHeight(62)).toBe(`5' 2"`)
  })
  it('prints nothing for no height or an impossible one', () => {
    expect(formatHeight(null)).toBeNull()
    expect(formatHeight(undefined)).toBeNull()
    expect(formatHeight(0)).toBeNull()
    expect(formatHeight(300)).toBeNull()
  })
})
