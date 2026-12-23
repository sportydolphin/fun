import { describe, it, expect } from 'vitest'
import { joinMoves, moveSubject } from '../rosterMoveNames'
import { moveChoices } from '../rosterMoveChoices'
import { rosterFact } from '../useRosterMoves'
import { poolAsPlayers } from '../api/pool'
import type { WpblPlayer, WpblRosterMove } from '../types'

const POOL = poolAsPlayers([{
  id: 'pool-1', name: 'Zoé Newcomer', country: 'CAN', position: 'SS', wbsc_person_id: null, world_cup: null,
  scout_person_id: null, regional: null, source_url: null, announced_on: '2026-12-15', created_at: '',
}], [])
const ROW = { id: 'row-1', name: 'Zoe Newcomer' } as WpblPlayer
const pick = (over: Partial<WpblRosterMove> = {}): WpblRosterMove => ({
  id: 1, season: 2027, kind: 'drafted', player_id: null, player_name: 'Zoé Newcomer', team_id: 'NY', from_team_id: null,
  trade_id: null, pick_team_id: null, draft_round: 2, draft_pick: 2, announced_on: '2027-03-01', source_url: 'https://x', ...over,
})
const NOW = Date.parse('2027-03-02T12:00:00Z')

describe('a pick of a player with no roster row', () => {
  // The foreign key refused a pool addition's id, so no pick of a new player could be saved.
  it('is stored by name, and a roster player by id', () => {
    expect(moveSubject('pool-1', 'Zoé Newcomer', POOL)).toEqual({ player_id: null, player_name: 'Zoé Newcomer' })
    expect(moveSubject('row-1', 'Zoe Newcomer', [ROW])).toEqual({ player_id: 'row-1', player_name: null })
    expect(moveSubject(null, ' Ana Typed ', POOL)).toEqual({ player_id: null, player_name: 'Ana Typed' })
  })

  it('takes the player off the list for the next pick', () => {
    expect(moveChoices('drafted', 'BOS', [], POOL)).toHaveLength(1)
    expect(moveChoices('drafted', 'BOS', joinMoves([pick()], POOL), POOL)).toEqual([])
  })

  it('says who drafted them on their page', () => {
    expect(rosterFact('pool-1', joinMoves([pick()], POOL), NOW)?.value).toBe('Drafted by New York, round 2, pick 2')
  })

  it('follows them to the row the feed gives them in the spring', () => {
    expect(rosterFact('row-1', joinMoves([pick()], [ROW]), NOW)?.value).toBe('Drafted by New York, round 2, pick 2')
    // A later move recorded by id is the same player's.
    const signed = pick({ id: 2, kind: 'signed', player_id: 'row-1', player_name: null, draft_round: null, draft_pick: null, announced_on: '2027-03-02' })
    expect(rosterFact('row-1', joinMoves([pick(), signed], [ROW]), NOW)?.value).toBe('Signed with New York')
  })

  it('leaves a name two players share alone', () => {
    expect(joinMoves([pick()], [ROW, { ...ROW, id: 'row-2' }])[0].player_id).toBeNull()
  })
})
