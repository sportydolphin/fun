import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { UnitsProvider } from '../../UnitsContext'
import { PitchByPitch, type PitchSide } from '../player/PitchByPitch'
import type { ExplorerPitch } from '../derive/pitchExplorer'
import type { WpblGame, WpblPlayer } from '../types'

const GAME = { id: 'g', game_date: '2026-08-13' } as WpblGame
const PITCHER = { id: 'p', name: 'Kelsie Whitmore' } as WpblPlayer
const BATTER = { id: 'b', name: 'Mo\'ne Davis' } as WpblPlayer
const pitch = (i: number, over: Partial<ExplorerPitch> = {}) => ({
  id: String(i), game_id: 'g', pitcherId: 'p', batterId: 'b', spin: 1900 + i, type: 'Fastball', call: 'inplay', final: true, event: 'single',
  narrative: 'singled', speed: 60 + i, exitSpeed: 90 - i, at: `2026-08-13T00:00:${String(i).padStart(2, '0')}Z`, ...over,
}) as ExplorerPitch

const show = (pitches: ExplorerPitch[] | null, onOpenGame = vi.fn(), side: PitchSide = 'batting') => {
  const view = render(
    <PitchByPitch side={side} pitches={pitches} games={new Map([['g', GAME]])} players={[PITCHER, BATTER]} accent="#123456" onOpenGame={onOpenGame} />,
    { wrapper: UnitsProvider })
  return { ...view, onOpenGame }
}
const cells = (row: number) => [...document.querySelectorAll('tbody tr')[row].children].map(c => c.textContent)

describe('PitchByPitch', () => {
  it('opens on balls in play with both speeds, and adds the rest under All pitches', () => {
    show([pitch(1), pitch(2, { call: 'ball', final: false, event: null, exitSpeed: null })])
    expect(document.querySelectorAll('tbody tr')).toHaveLength(1)
    expect(cells(0)).toEqual(['Aug 13', 'Kelsie Whitmore', '61.0', '89.0', 'Fastball', 'Single'])
    fireEvent.click(screen.getByRole('button', { name: 'All pitches' }))
    expect(cells(0)).toEqual(['Aug 13', 'Kelsie Whitmore', '62.0', '—', 'Fastball', 'Ball'])
  })

  it('sorts by exit velocity, fastest first, then the other way', () => {
    show([pitch(1), pitch(2), pitch(3)])
    fireEvent.click(screen.getByRole('button', { name: 'EV' }))
    expect(cells(0)[3]).toBe('89.0')
    fireEvent.click(screen.getByRole('button', { name: /^EV/ }))
    expect(cells(0)[3]).toBe('87.0')
  })

  it('shows ten rows until asked, and opens the game from its date', () => {
    const { onOpenGame } = show(Array.from({ length: 15 }, (_, i) => pitch(i)))
    expect(document.querySelectorAll('tbody tr')).toHaveLength(10)
    fireEvent.click(screen.getByRole('button', { name: 'Show 5 more pitches' }))
    expect(document.querySelectorAll('tbody tr')).toHaveLength(15)
    fireEvent.click(screen.getAllByRole('button', { name: 'Aug 13' })[0])
    expect(onOpenGame).toHaveBeenCalledWith(GAME)
  })

  it('opens a pitcher\'s on every pitch, with the batter, the spin and a pitch type filter', () => {
    show([pitch(1), pitch(2, { type: 'Curveball', call: 'ball', final: false, event: null, exitSpeed: null, spin: null })], undefined, 'pitching')
    expect([...document.querySelectorAll('th')].map(h => h.textContent)).toEqual(['Date ↓', 'Batter', 'Pitch', 'Velo', 'Spin', 'Result', 'EV'])
    expect(cells(0)).toEqual(['Aug 13', 'Mo\'ne Davis', 'Curveball', '62.0', '—', 'Ball', '—'])
    fireEvent.change(screen.getByRole('combobox', { name: 'Pitch type' }), { target: { value: 'Fastball' } })
    expect(document.querySelectorAll('tbody tr')).toHaveLength(1)
    expect(cells(0)).toEqual(['Aug 13', 'Mo\'ne Davis', 'Fastball', '61.0', '1,901', 'Single', '89.0'])
  })

  it('marks an estimated pitch type', () => {
    show([pitch(1, { estimated: true })], undefined, 'pitching')
    expect(cells(0)[2]).toBe('Fastball*')
  })

  it('is left out for a batter with no tracked pitch', () => {
    const { container } = show([])
    expect(container.textContent).toBe('')
  })
})
