import { describe, it, expect } from 'vitest'
import { personWorldCups } from '../personWorldCups'
import type { Person } from '../../people'
import type { InternationalEventInput } from '../international'

const game = (id: string, date: string) => ({ id, wbsc_game_id: Number(id.slice(-1)), game_date: date, home_team_id: 'USA', away_team_id: 'CAN' })
const event = (key: string, year: number, playerId: string, gameId: string): InternationalEventInput => ({
  key, name: key, year, source: `https://www.wbsc.org/en/events/${key}/schedule-and-results`,
  games: [game(gameId, `${year}-08-01`)] as unknown as InternationalEventInput['games'],
  players: new Map([[playerId, 'Olivia Pichardo']]),
  batting: [{ player_id: playerId, game_id: gameId, team_id: 'USA', ab: 3, h: 1, r: 0, doubles: 0, triples: 0, hr: 0, rbi: 0, bb: 0, so: 1, hbp: 0, sb: 0, cs: 0, sf: 0, sh: 0 }] as unknown as InternationalEventInput['batting'],
  pitching: [],
})

describe('personWorldCups', () => {
  it('sums one person across their World Cups, under every name they were registered by', () => {
    const person: Person = {
      id: 'person:wbsc:1:1', name: 'Olivia Pichardo', country: 'USA', wpbl_id: null,
      wbsc: [
        { event_key: '2023-a', wbsc_id: 'wbsc:p:1:1', name: 'Olivia Pichardo', team_id: 'USA' },
        { event_key: '2024-f', wbsc_id: 'wbsc:p:2:2', name: 'Olivia Pichardo', team_id: 'USA' },
      ],
    }
    const { rows, errors } = personWorldCups([person],
      [event('2023-a', 2023, 'wbsc:p:1:1', 'wbsc:g:1'), event('2024-f', 2024, 'wbsc:p:2:2', 'wbsc:g:2')],
      new Map([['wbsc:p:1:1', 'Olivia Whitney Pichardo']]))
    expect(errors).toEqual([])
    expect(rows).toHaveLength(1)
    expect(rows[0].names).toEqual(['Olivia Pichardo', 'Olivia Whitney Pichardo'])
    expect(rows[0].events.map(e => e.event_key)).toEqual(['2023-a', '2024-f'])
  })

  it('leaves WPBL players to wbsc_world_cup_lines', () => {
    const person: Person = { id: 'person:wpbl:x', name: 'A', country: 'USA', wpbl_id: 'x', wbsc: [{ event_key: '2023-a', wbsc_id: 'wbsc:p:1:1', name: 'A', team_id: 'USA' }] }
    expect(personWorldCups([person], [event('2023-a', 2023, 'wbsc:p:1:1', 'wbsc:g:1')], new Map()).rows).toEqual([])
  })
})
