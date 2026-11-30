// Nov 30, 2026: the columns a phone-width table gives up are measured once and dropped together.
// One a render took a card through a render for every column it lost, each time its data landed,
// and ran the layout sweep's player pages past its wait on CI.
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { useRef } from 'react'
import { useFitColumns } from '../ui/fitColumns'

const HEADERS = ['G', 'PA', 'R', 'H', '2B', '3B', 'HR', 'RBI', 'BB', 'SO', 'SB', 'CS', 'AVG', 'OBP', 'SLG', 'OPS', 'HBP', 'SH']
const COL = 50

let renders = 0
function Table({ box }: { box: number }) {
  renders++
  const ref = useRef<HTMLDivElement | null>(null)
  const fit = useFitColumns(ref, HEADERS, 'loaded')
  const shown = HEADERS.filter((_, i) => fit.keep[i])
  return (
    <div ref={el => {
      ref.current = el
      if (!el) return
      // jsdom has no layout: the table is its columns' widths, the box is `box`.
      Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => box })
      Object.defineProperty(el, 'scrollWidth', { configurable: true, get: () => el.querySelectorAll('th').length * COL })
    }}>
      <table><thead><tr>{shown.map(h => <th key={h} ref={th => {
        if (th) th.getBoundingClientRect = () => ({ width: COL } as DOMRect)
      }}>{h}</th>)}</tr></thead></table>
    </div>
  )
}

describe('useFitColumns', () => {
  it('drops every column that has to go in one pass, and the table then fits', () => {
    renders = 0
    const { container } = render(<Table box={10 * COL} />)
    expect(container.querySelectorAll('th')).toHaveLength(10)
    // The first render, the one that drops them all, and the check that it fits: never one per column.
    expect(renders).toBeLessThanOrEqual(3)
    expect([...container.querySelectorAll('th')].map(th => th.textContent)).toEqual(
      expect.arrayContaining(['PA', 'HR', 'AVG', 'OBP', 'SLG', 'OPS']))
  })

  it('drops nothing from a table that fits', () => {
    const { container } = render(<Table box={HEADERS.length * COL} />)
    expect(container.querySelectorAll('th')).toHaveLength(HEADERS.length)
  })
})
