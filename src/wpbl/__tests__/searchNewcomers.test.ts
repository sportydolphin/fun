import { describe, expect, it } from 'vitest'
import { matchNewcomers, newcomerSubtitle, newcomersFrom, rosterLinePart } from '../searchNewcomers'
import { moveKey } from '../offseason2027'
import type { WpblRosterMove } from '../types'

let id = 0
const move = (m: Partial<WpblRosterMove>): WpblRosterMove => ({
  id: ++id, season: 2027, kind: 'drafted', player_id: null, player_name: null, team_id: 'BOS',
  from_team_id: null, trade_id: null, pick_team_id: null, draft_round: null, draft_pick: null,
  announced_on: '2027-02-20', source_url: 'https://example.com/move', ...m,
})

const PLAYERS = [{ name: 'Kelsie Whitmore' }, { name: 'Ayami Sato' }]

describe('newcomersFrom', () => {
  it('lists a name-only pick with its team, standing and round', () => {
    const list = newcomersFrom([move({ player_name: 'Rowan Castellano', team_id: 'NY', draft_round: 2 })], PLAYERS)
    expect(list).toEqual([{ key: moveKey({ player_id: null, player_name: 'Rowan Castellano' }), name: 'Rowan Castellano', teamId: 'NY', standing: 'drafted', round: 2, pick: null, announced: '2027-02-20' }])
  })

  it('leaves out a move with a player row, and a name a player row already answers for', () => {
    const list = newcomersFrom([
      move({ kind: 're-signed', player_id: '00000000-0000-0000-0000-000000000001', team_id: 'SF' }),
      // Typed on the move before the move was pointed at the player's row: the row answers, once.
      move({ player_name: 'Kélsie  Whitmore', team_id: 'SF' }),
    ], PLAYERS)
    expect(list).toEqual([])
  })

  it('leaves out a traded pick, which names nobody', () => {
    expect(newcomersFrom([move({ kind: 'traded', team_id: 'NY', from_team_id: 'LA', pick_team_id: 'LA', trade_id: 't1', draft_round: 6 })], PLAYERS)).toEqual([])
  })

  it('follows a pick who then signs', () => {
    const list = newcomersFrom([
      move({ player_name: 'Rowan Castellano', team_id: 'NY', draft_round: 2, announced_on: '2027-02-20' }),
      move({ kind: 'signed', player_name: 'Rowan Castellano', team_id: 'NY', announced_on: '2027-03-01' }),
    ], PLAYERS)
    expect(list.map(n => n.standing)).toEqual(['signed'])
  })
})

describe('matchNewcomers', () => {
  const list = newcomersFrom([
    move({ player_name: 'Rowan Castellano', team_id: 'NY', draft_round: 2 }),
    move({ player_name: 'Castell Rowe', team_id: 'LA', draft_round: 5 }),
    move({ kind: 'signed', player_name: 'Inés Ramírez', team_id: 'BOS' }),
  ], PLAYERS)

  it('finds a name from the start of any word, accents folded', () => {
    expect(matchNewcomers('ines', list).map(n => n.name)).toEqual(['Inés Ramírez'])
    expect(matchNewcomers('ramir', list).map(n => n.name)).toEqual(['Inés Ramírez'])
  })

  it('puts the surname begun ahead of a first name begun', () => {
    expect(matchNewcomers('castel', list).map(n => n.name)).toEqual(['Rowan Castellano', 'Castell Rowe'])
  })

  it('needs every typed word, and more than one letter', () => {
    expect(matchNewcomers('rowan cas', list).map(n => n.name)).toEqual(['Rowan Castellano'])
    expect(matchNewcomers('rowan x', list)).toEqual([])
    expect(matchNewcomers('r', list)).toEqual([])
  })

  it('does not match inside a word', () => {
    expect(matchNewcomers('tell', list)).toEqual([])
  })
})

describe('the row', () => {
  it('says what the move was, the round and the team', () => {
    const n = { key: 'k', name: 'x', pick: null, announced: '2027-02-20' }
    expect(newcomerSubtitle({ ...n, teamId: 'NY', standing: 'drafted', round: 2 })).toBe('Drafted · Rd 2 · NY')
    expect(newcomerSubtitle({ ...n, teamId: 'BOS', standing: 'signed', round: null })).toBe('Signed · BOS')
  })

  it('names the line with letters, digits and dashes only', () => {
    expect(rosterLinePart('rowan castellano')).toBe('roster-rowan-castellano')
  })
})
