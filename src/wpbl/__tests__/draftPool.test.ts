import { describe, it, expect } from 'vitest'
import { poolAsPlayers, type WpblPoolAdditionRow } from '../api/pool'
import { poolOffRoster } from '../shareEdge'
import type { WpblPlayer } from '../types'

const addition = (name: string, world_cup: WpblPoolAdditionRow['world_cup'] = null): WpblPoolAdditionRow => ({
  id: `id-${name}`, name, country: 'USA', position: null, wbsc_person_id: null, world_cup,
  scout_person_id: null, regional: null,
  source_url: 'https://www.instagram.com/p/x/', announced_on: '2026-12-15', created_at: '2026-12-15T00:00:00Z',
})
const rostered = { id: 'r1', name: 'Rowan Castellano' } as WpblPlayer

describe('the draft pool as players', () => {
  it('gives each addition a page with no team and their World Cups', () => {
    const [p] = poolAsPlayers([addition('Olivia Pichardo')], [rostered])
    expect(p).toMatchObject({ id: 'id-Olivia Pichardo', name: 'Olivia Pichardo', team_id: null, api_ids: [] })
    expect(p.pool).toEqual({ country: 'USA', source_url: 'https://www.instagram.com/p/x/', announced_on: '2026-12-15', world_cup: null, regional: null })
  })

  // A pick the feed has since given a roster row: two players of one name would make both slugs
  // ambiguous and the canonical page a 404, so the feed's row is the page.
  it('leaves out an addition the roster names, through accents and case', () => {
    expect(poolOffRoster([addition('rowan castellano'), addition('Ana Ruiz')], [rostered]).map(p => p.name)).toEqual(['Ana Ruiz'])
    expect(poolOffRoster([addition('Maïka Dumais')], [{ name: 'Maika Dumais' }])).toEqual([])
  })
})
