import { describe, it, expect } from 'vitest'
import { draftBoard, pastDraft } from '../draftBoard'
import type { WpblPlayer, WpblRosterMove } from '../types'

let id = 1
const move = (m: Partial<WpblRosterMove>): WpblRosterMove => ({
  id: id++, season: 2027, kind: 'drafted', player_id: null, player_name: null, team_id: 'BOS', from_team_id: null,
  trade_id: null, pick_team_id: null, draft_round: null, draft_pick: null, announced_on: '2027-03-01', source_url: '', ...m,
})
const players = [{ id: 'p1', name: 'Paloma Benach' }, { id: 'p2', name: 'Olivia Bricker' }] as WpblPlayer[]

describe('the draft board', () => {
  it('numbers every pick through the whole draft', () => {
    const b = draftBoard([], players)
    expect(b.cells).toHaveLength(40)
    expect(b.cells.map(c => c.overall)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1))
    expect(b.cells[6]).toMatchObject({ round: 2, pick: 3, overall: 7, original: 'SF', holder: 'SF' })
  })

  it('puts the first open pick on the clock, even when a later one was announced first', () => {
    const b = draftBoard([
      move({ player_id: 'p1', draft_round: 1, draft_pick: 1 }),
      move({ player_id: 'p2', team_id: 'SF', draft_round: 1, draft_pick: 3 }),
    ], players)
    expect(b.next).toMatchObject({ overall: 2, holder: 'NY' })
    expect(b.pickOf.get('p2')).toEqual({ round: 1, pick: 3, teamId: 'SF' })
  })

  it('keeps a traded pick in its slot with its new holder', () => {
    const b = draftBoard([
      move({ kind: 'traded', team_id: 'NY', from_team_id: 'BOS', pick_team_id: 'BOS', draft_round: 6, trade_id: 't1' }),
    ], players)
    expect(b.cells.find(c => c.overall === 21)).toMatchObject({ original: 'BOS', holder: 'NY' })
  })

  it('has no next pick once all 40 are made', () => {
    const all = Array.from({ length: 40 }, (_, i) => move({ player_name: `Player ${i}`, draft_round: Math.floor(i / 4) + 1, draft_pick: i % 4 + 1 }))
    expect(draftBoard(all, players).next).toBeNull()
  })
})

describe('the 2026 draft', () => {
  const p = (name: string, draft_round: number, draft_pick: number, team_id: string) =>
    ({ id: name, name, draft_round, draft_pick, team_id }) as WpblPlayer
  it('gives each pick to the team the snake order gave it, wherever the player went', () => {
    const board = pastDraft([p('Kelsie Whitmore', 1, 1, 'SF'), p('Emi Saiki', 2, 6, 'NY')])
    expect(board).toHaveLength(120)
    expect(board.slice(0, 8).map(c => c.teamId)).toEqual(['SF', 'LA', 'NY', 'BOS', 'BOS', 'NY', 'LA', 'SF'])
    // Round 2 carries the snake on: the 20th pick was Boston's, so the 21st is too.
    expect(board[20]).toMatchObject({ round: 2, pick: 1, teamId: 'BOS' })
    expect(board[25]).toMatchObject({ overall: 26, teamId: 'LA', player: { name: 'Emi Saiki' } })
    expect(board[1].player).toBeNull()
  })

  it('names the three picks no player row records, on the teams the order gives them', () => {
    const board = pastDraft([])
    expect(board[12]).toMatchObject({ teamId: 'BOS', player: null, named: { name: 'Zoe Hicks', pos: '3B' } })
    expect(board[57]).toMatchObject({ round: 3, pick: 18, teamId: 'LA', named: { name: 'Autumn Mills' } })
    expect(board[72]).toMatchObject({ round: 4, pick: 13, teamId: 'SF', named: { name: 'Hanna Miura' } })
  })
})
