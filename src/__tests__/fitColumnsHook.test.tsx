// Nov 30, 2026: the columns a phone-width table gives up are measured once and dropped together.
// One a render took a card through a render for every column it lost, each time its data landed,
// and ran the layout sweep's player pages past its wait on CI.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { useRef } from 'react'
import { useFitColumns } from '../ui/fitColumns'

const HEADERS = ['G', 'PA', 'R', 'H', '2B', '3B', 'HR', 'RBI', 'BB', 'SO', 'SB', 'CS', 'AVG', 'OBP', 'SLG', 'OPS', 'HBP', 'SH']
const COL = 50

let renders = 0
let boxWidth = 0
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
      Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => boxWidth || box })
      Object.defineProperty(el, 'scrollWidth', { configurable: true, get: () => el.querySelectorAll('th').length * COL })
    }}>
      <table ref={t => { if (t) t.getBoundingClientRect = () => ({ width: t.querySelectorAll('th').length * COL } as DOMRect) }}><thead><tr>{shown.map(h => <th key={h} ref={th => {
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

// Dec 18, 2026: an observer reports once as it starts. That report used to set state on every table,
// which re-rendered and re-measured each one in the first frames of a search pick's morph.
describe('useFitColumns under a ResizeObserver', () => {
  const observers: { cb: ResizeObserverCallback; els: Element[] }[] = []
  class FakeObserver {
    rec: { cb: ResizeObserverCallback; els: Element[] }
    constructor(cb: ResizeObserverCallback) { this.rec = { cb, els: [] }; observers.push(this.rec) }
    observe(el: Element) { this.rec.els.push(el) }
    unobserve() {}
    disconnect() { this.rec.els = [] }
  }
  /** Every observer reports every element it watches, at its current size, as a browser does. */
  const report = () => act(() => {
    for (const o of observers) {
      o.cb(o.els.map(el => ({ target: el, borderBoxSize: [{ inlineSize: el.getBoundingClientRect().width, blockSize: 0 }] } as unknown as ResizeObserverEntry)), {} as ResizeObserver)
    }
  })
  afterEach(() => { vi.unstubAllGlobals(); observers.length = 0; boxWidth = 0 })

  it('renders nothing again for the report an observer makes as it starts', () => {
    vi.stubGlobal('ResizeObserver', FakeObserver)
    const { container } = render(<Table box={10 * COL} />)
    expect(container.querySelectorAll('th')).toHaveLength(10)
    renders = 0
    report()
    expect(renders).toBe(0)
  })

  it('measures again when the box really changes', () => {
    vi.stubGlobal('ResizeObserver', FakeObserver)
    const { container } = render(<Table box={10 * COL} />)
    boxWidth = 14 * COL
    report()
    expect(container.querySelectorAll('th')).toHaveLength(14)
  })
})
