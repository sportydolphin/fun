import { describe, expect, it } from 'vitest'
import { holdUnits } from '../gameLine'

const NBSP = ' '

describe('holdUnits', () => {
  it('keeps each count with its unit, so a phone wraps between items', () => {
    expect(holdUnits('3-for-4, 3 HR, 6 RBI')).toBe(`3-for-4, 3${NBSP}HR, 6${NBSP}RBI`)
    expect(holdUnits('4-for-5, 2 HR, 1 2B, 6 RBI')).toBe(`4-for-5, 2${NBSP}HR, 1${NBSP}2B, 6${NBSP}RBI`)
    expect(holdUnits('6.0 IP, 3 H, 1 BB')).toBe(`6.0${NBSP}IP, 3${NBSP}H, 1${NBSP}BB`)
  })

  it('leaves the spaces between items alone', () => {
    expect(holdUnits('2 hits, 1 walk')).toBe(`2${NBSP}hits, 1${NBSP}walk`)
    expect(holdUnits('4-for-5, caught 1')).toBe('4-for-5, caught 1')
  })
})
