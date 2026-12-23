import { describe, it, expect } from 'vitest'
import { teamNeeds, fewestAt, groupsOf, listedGroups, PLAYED_2026 } from '../draftNeeds'
import { ROSTERS_2026, DRAFT_POOL_RETURNING } from '../offseason2027'
import type { WpblPlayer, WpblRosterMove } from '../types'

let id = 0
const move = (m: Partial<WpblRosterMove>): WpblRosterMove => ({
  id: ++id, season: 2027, player_id: null, player_name: null, team_id: 'BOS', kind: 're-signed',
  from_team_id: null, pick_team_id: null, trade_id: null, draft_round: null, draft_pick: null,
  announced_on: '2026-11-12', source_url: 'https://example.com', ...m,
} as WpblRosterMove)
const player = (pid: string, name: string, position: string | null) => ({ id: pid, name, position }) as WpblPlayer

const MACKAY = '4939d32c-ba47-4586-b224-e658c5ac2309', WHITMORE = '4e6a118d-d3ab-485c-bedf-20c6446d7aa6'
const ZETTLEMOYER = 'ff1f001e-32ac-442d-b3aa-6bde77fec86c'

describe('the positions a player counts at', () => {
  it('is every one they fill, played or listed', () => {
    expect(groupsOf(player(MACKAY, 'Jamie Mackay', 'C'))).toEqual(['P', 'C', 'OF'])
    expect(groupsOf(player(WHITMORE, 'Kelsie Whitmore', 'RHP'))).toEqual(['P', 'OF'])
    // Listed as a catcher, played third all season.
    expect(groupsOf(player(ZETTLEMOYER, 'Alyssa Zettlemoyer', 'C'))).toEqual(['C', 'IF'])
  })

  it("is the league's draft listing for a pool player, whatever they played in 2026", () => {
    const dumais = DRAFT_POOL_RETURNING.find(r => r.pos === 'RHP/OF')!
    expect(groupsOf(player(dumais.id, 'Maïka Dumais', 'RHP'))).toEqual(['P', 'OF'])
  })

  it('guesses at nothing', () => {
    expect(listedGroups('UTL')).toEqual([])
    expect(listedGroups('')).toEqual([])
    expect(listedGroups('RHP, UTL')).toEqual(['P'])
  })

  it('pins only 2026 roster players the draft pool leaves out', () => {
    const rostered = new Set(Object.values(ROSTERS_2026).flat()), pool = new Set(DRAFT_POOL_RETURNING.map(r => r.id))
    expect(Object.keys(PLAYED_2026).filter(p => !rostered.has(p) || pool.has(p))).toEqual([])
  })
})

describe('team needs', () => {
  const players = [player(MACKAY, 'Jamie Mackay', 'C'), player(WHITMORE, 'Kelsie Whitmore', 'RHP'), player('new-1', 'Ana Ruiz', 'SS')]
  const of = (moves: WpblRosterMove[], team: string) => teamNeeds(moves, players).find(t => t.teamId === team)!

  it('is an empty roster and ten picks before any move', () => {
    expect(of([], 'SF')).toMatchObject({ roster: 0, open: 20, picks: 10 })
  })

  it('moves a traded pick from one count to the other', () => {
    const trade = [move({ kind: 'traded', team_id: 'NY', from_team_id: 'BOS', pick_team_id: 'BOS', draft_round: 6, trade_id: 't' })]
    expect(of(trade, 'BOS')).toMatchObject({ picks: 9 })
    expect(of(trade, 'NY')).toMatchObject({ picks: 11 })
    // Boston's slot used by New York: ten left, and Boston still has nine.
    const used = [...trade, move({ kind: 'drafted', player_name: 'Ana Ruiz', team_id: 'NY', draft_round: 6, draft_pick: 1, announced_on: '2027-02-20' })]
    expect(of(used, 'NY')).toMatchObject({ picks: 10 })
    expect(of(used, 'BOS')).toMatchObject({ picks: 9 })
  })

  it('marks the fewest at a position, and nobody when all four are level', () => {
    const needs = teamNeeds([move({ player_id: WHITMORE, team_id: 'SF' })], players)
    expect([...fewestAt(needs, 'P')].sort()).toEqual(['BOS', 'LA', 'NY'])
    expect(fewestAt(needs, 'C').size).toBe(0)
  })

  it('moves a drafted new player, known only by name, onto the roster and uses the pick', () => {
    const t = of([
      move({ player_id: WHITMORE, team_id: 'SF' }),
      move({ kind: 'drafted', player_name: 'ana ruiz', team_id: 'SF', draft_round: 1, draft_pick: 3, announced_on: '2027-02-20' }),
    ], 'SF')
    expect(t).toMatchObject({ roster: 2, kept: 1, open: 18, picks: 9 })
    expect(t.groups.IF.map(p => p.short)).toEqual(['Ruiz'])
    expect(t.groups.P.map(p => p.short)).toEqual(['Whitmore'])
  })
})
