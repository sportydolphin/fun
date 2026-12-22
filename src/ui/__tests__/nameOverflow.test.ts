// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { overflows } from '../names'

afterEach(() => { document.body.replaceChildren() })

const measured = (clientWidth: number, scrollWidth: number) => {
  const el = document.body.appendChild(document.createElement('a'))
  Object.defineProperties(el, { clientWidth: { value: clientWidth }, scrollWidth: { value: scrollWidth } })
  return el
}

describe('overflows', () => {
  it('has no answer for an inline name, which Firefox reports as 0 wide beside its text', () => {
    expect(overflows(measured(0, 112))).toBe(false)
  })
  it('sees text wider than its box', () => {
    expect(overflows(measured(80, 112))).toBe(true)
  })
})
