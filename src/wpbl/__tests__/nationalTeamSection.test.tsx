import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import type { InternationalEvent } from '../../intl/wbsc/international'
import { regionalLabel } from '../../intl/wbsc/regional'

// Regional national-team events on a player page, their own section beside the World Cup: a draft
// pool addition's ride on their row (no read), a WPBL player's are read from wbsc_regional_lines
// only when the bundle's shapes list them, drawn empty at that shape until the read lands
// (see player/WorldCup.tsx).

const reads = vi.hoisted(() => ({ calls: [] as string[], rows: [] as { events: InternationalEvent[] }[], hold: false }))

vi.mock('../../lib/analytics', () => ({ EVENTS: { WPBL_WORLD_CUP_OPENED: 'wpbl_world_cup_opened' }, track: vi.fn() }))
vi.mock('../../intl/wpblWorldCups.json', () => ({ default: {} }))
vi.mock('../../intl/wpblNationalTeams.json', () => ({
  default: { w1: [1, 0] },
}))
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        eq: (_col: string, id: string) => {
          reads.calls.push(`${table}:${id}`)
          return reads.hold ? new Promise(() => {}) : Promise.resolve({ data: reads.rows, error: null })
        },
      }),
    }),
  },
}))

const QUALIFIER: InternationalEvent = {
  event_key: '2026-serie-clasificatoria-de-beisbol-femenino-womens-baseball-qualifying-series-2026',
  event: "Serie clasificatoria de Beisbol Femenino - Women's Baseball Qualifying Series 2026", year: 2026, team_id: 'CAN',
  wbsc_name: 'Dana Quill', wbsc_id: 'wbsc:dana-quill', url: 'https://example.test/qualifier',
  batting: { g: 2, pa: 7, ab: 5, r: 7, h: 5, doubles: 1, triples: 1, hr: 0, rbi: 3, bb: 0, ibb: 0, so: 0, hbp: 2, sb: 0, cs: 0, sf: 0, sh: 0, gdp: 0, tb: 8 },
  pitching: null,
  games: [],
}
const PAN_AM: InternationalEvent = {
  ...QUALIFIER, event_key: '2025-v-panamericano-de-beisbol-femenino-pan-american-womens-baseball-championship', year: 2025,
  team_id: 'MEX', wbsc_name: 'Rosa Quill', wbsc_id: 'wpbl:w1',
  batting: { ...QUALIFIER.batting!, h: 2, ab: 8, pa: 9, hbp: 1, doubles: 0, triples: 0, tb: 2 },
}

vi.mock('../api', () => ({
  getCachedWpblAllPlayers: () => [
    { id: 'pool1', name: 'Dana Quill', pool: { country: 'CAN', source_url: null, announced_on: '2026-12-15', world_cup: null, regional: [QUALIFIER] } },
    { id: 'pool2', name: 'Ana Ruiz', pool: { country: 'USA', source_url: null, announced_on: '2026-12-15', world_cup: null, regional: null } },
  ],
}))

const { NationalTeamSection, hasNationalTeam, useNationalTeamEvents } = await import('../player/WorldCup')

/** As PlayerDetail wires it: the page reads the rows, the section draws them. */
function Card({ id, name }: { id: string; name: string }) {
  return <NationalTeamSection events={useNationalTeamEvents(id)} playerId={id} playerName={name} accent="#036" />
}

const eventName = (label: string) => (_: string, el: Element | null) =>
  el?.textContent === label && el.firstElementChild?.textContent !== label

beforeEach(() => { reads.calls = []; reads.rows = []; reads.hold = false })

describe('National team section', () => {
  it('draws a pool player\'s regional events from the row, with nothing read', () => {
    render(<Card id="pool1" name="Dana Quill" />)
    expect(screen.getByText('National team')).toBeTruthy()
    expect(screen.getByText(eventName('2026 Qualifying Series'))).toBeTruthy()
    expect(screen.getAllByText('1.000')).toHaveLength(2) // 5 for 5, on base all 7 times
    expect(screen.queryByText('Pitching')).toBeNull()
    expect(screen.queryByText(/WBSC name/)).toBeNull()
    expect(reads.calls).toEqual([])
    expect(hasNationalTeam('pool1')).toBe(true)
  })

  it('reads a WPBL player\'s from wbsc_regional_lines', async () => {
    reads.rows = [{ events: [PAN_AM] }]
    render(<Card id="w1" name="Rosa Quill" />)
    await waitFor(() => expect(screen.getByText(eventName('2025 Pan American'))).toBeTruthy())
    expect(reads.calls).toEqual(['wbsc_regional_lines:w1'])
    expect(screen.getAllByText('.250')).toHaveLength(2) // 2 for 8, all singles: AVG and SLG
    expect(hasNationalTeam('w1')).toBe(true)
  })

  it('draws the table empty, at its shape, while the read is out', () => {
    reads.hold = true
    const { container } = render(<Card id="w1" name="Rosa Quill" />)
    expect(screen.getByText('National team')).toBeTruthy()
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy()
    expect(screen.getByText('Batting')).toBeTruthy()
    expect(screen.queryByText('Pitching')).toBeNull()
  })

  it('draws nothing, and asks nothing, for a player with none', async () => {
    const { container } = render(<Card id="pool2" name="Ana Ruiz" />)
    const other = render(<Card id="someone-else" name="Lee Park" />)
    await new Promise(r => setTimeout(r, 0))
    expect(container.textContent).toBe('')
    expect(other.container.textContent).toBe('')
    expect(reads.calls).toEqual([])
    expect(hasNationalTeam('pool2')).toBe(false)
    expect(hasNationalTeam('someone-else')).toBe(false)
  })

  it('draws nothing once the table answers empty (a takedown after this build)', async () => {
    const { container } = render(<Card id="w1" name="Rosa Quill" />)
    await waitFor(() => expect(reads.calls).toEqual(['wbsc_regional_lines:w1']))
    await waitFor(() => expect(container.textContent).toBe(''))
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
