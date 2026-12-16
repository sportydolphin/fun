import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { InternationalEvent } from '../../intl/wbsc/international'
import { regionalLabel } from '../../intl/wbsc/regional'

// A draft pool addition's regional national-team events: their own section beside the World Cup,
// drawn from the row the name pool already holds, so nothing is read (see player/WorldCup.tsx).

const reads = vi.hoisted(() => ({ calls: [] as string[] }))

vi.mock('../../lib/analytics', () => ({ EVENTS: { WPBL_WORLD_CUP_OPENED: 'wpbl_world_cup_opened' }, track: vi.fn() }))
vi.mock('../../intl/wpblWorldCups.json', () => ({ default: {} }))
vi.mock('../../lib/supabase', () => ({
  supabase: { from: (table: string) => { reads.calls.push(table); throw new Error('no read expected') } },
}))

const QUALIFIER: InternationalEvent = {
  event_key: '2026-serie-clasificatoria-de-beisbol-femenino-womens-baseball-qualifying-series-2026',
  event: "Serie clasificatoria de Beisbol Femenino - Women's Baseball Qualifying Series 2026", year: 2026, team_id: 'CAN',
  wbsc_name: 'Dana Quill', wbsc_id: 'wbsc:dana-quill', url: 'https://example.test/qualifier',
  batting: { g: 2, pa: 7, ab: 5, r: 7, h: 5, doubles: 1, triples: 1, hr: 0, rbi: 3, bb: 0, ibb: 0, so: 0, hbp: 2, sb: 0, cs: 0, sf: 0, sh: 0, gdp: 0, tb: 8 },
  pitching: null,
  games: [],
}

vi.mock('../api', () => ({
  getCachedWpblAllPlayers: () => [
    { id: 'pool1', name: 'Dana Quill', pool: { country: 'CAN', source_url: null, announced_on: '2026-12-15', world_cup: null, regional: [QUALIFIER] } },
    { id: 'pool2', name: 'Ana Ruiz', pool: { country: 'USA', source_url: null, announced_on: '2026-12-15', world_cup: null, regional: null } },
  ],
}))

const { NationalTeamSection, hasNationalTeam } = await import('../player/WorldCup')

const eventName = (label: string) => (_: string, el: Element | null) =>
  el?.textContent === label && el.firstElementChild?.textContent !== label

describe('National team section', () => {
  it('draws a pool player\'s regional events from the row, with nothing read', () => {
    render(<NationalTeamSection playerId="pool1" playerName="Dana Quill" accent="#036" />)
    expect(screen.getByText('National team')).toBeTruthy()
    expect(screen.getByText(eventName('2026 Qualifying Series'))).toBeTruthy()
    expect(screen.getAllByText('1.000')).toHaveLength(2) // 5 for 5, on base all 7 times
    expect(screen.queryByText('Pitching')).toBeNull()
    expect(screen.queryByText(/WBSC name/)).toBeNull()
    expect(reads.calls).toEqual([])
    expect(hasNationalTeam('pool1')).toBe(true)
  })

  it('draws nothing for a player with none', () => {
    const { container } = render(<NationalTeamSection playerId="pool2" playerName="Ana Ruiz" accent="#036" />)
    expect(container.textContent).toBe('')
    expect(hasNationalTeam('pool2')).toBe(false)
    expect(hasNationalTeam('someone-else')).toBe(false)
  })

  it('names each event as a stat table would', () => {
    const at = (event_key: string, year: number, event = '') => regionalLabel({ event_key, year, event })
    expect(at('2022-womens-baseball-americas-world-cup-qualifier', 2022)).toBe('2022 Pan American')
    expect(at('2025-v-panamericano-de-beisbol-femenino-pan-american-womens-baseball-championship', 2025)).toBe('2025 Pan American')
    expect(at('2025-womens-baseball-asian-cup-Qualifier', 2025)).toBe('2025 Asia Cup Qualifier')
    expect(at('2023-bfa-iii-womens-baseball-asian-cup', 2023)).toBe('2023 Asia Cup')
    expect(at('womenseurobaseball25', 2025)).toBe('2025 European Championship')
    expect(at('2027-something-new', 2027, 'Torneo Nuevo - New Women\'s Cup 2027')).toBe("2027 New Women's Cup")
  })
})
