import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StatSummary, type StatRow } from '../playerCard'
import { requestSectionScroll } from '../../lib/sectionScroll'
import { playerPartAnchor, playerPartKey } from '../../lib/playerParts'

const row = (...labels: string[]): StatRow => ({ lead: '2026', cols: labels.map(label => ({ label, value: 0 })) })
const card = (key: string) => (
  <StatSummary cardKey={key} accent="#1565c0" summary={row('G', 'AVG')} standard={row('G', 'AB')} fielding={row('FPCT', 'E')} />
)
const fieldingShown = () => document.getElementById(playerPartAnchor('fielding')) != null

afterEach(() => { cleanup(); localStorage.clear() })

// "Bryant fielding" asked for a table kept under All stats, and the scroll waited for a heading that
// was never drawn: the card opened at the top for every reader who had not opened All stats.
describe('StatSummary and a search for a part under All stats', () => {
  it('stays folded with no request', () => {
    render(card('a'))
    expect(fieldingShown()).toBe(false)
  })

  it('opens for the request, stays open once it is used up, and leaves the reader setting alone', () => {
    const { rerender } = render(card('a'))
    act(() => requestSectionScroll(playerPartKey('fielding')))
    expect(fieldingShown()).toBe(true)
    rerender(card('a'))
    expect(fieldingShown()).toBe(true)
    expect(localStorage.getItem('sd.playerCard.allStats')).toBeNull()
  })

  it('folds again when the reader folds it, and for the next player', () => {
    const { rerender } = render(card('b'))
    act(() => requestSectionScroll(playerPartKey('fielding')))
    fireEvent.click(screen.getByText('Fewer stats'))
    expect(fieldingShown()).toBe(false)
    act(() => requestSectionScroll(playerPartKey('fielding')))
    rerender(card('c'))
    expect(fieldingShown()).toBe(true)
  })
})
