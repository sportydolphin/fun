import { describe, expect, it } from 'vitest'
import { answerDraftQuestion, draftQuestionLinks, parseDraftQuestion, type DraftAnswerContext } from '../draftQuestion'
import { ROSTERS_2026 } from '../offseason2027'
import type { WpblPlayer, WpblRosterMove } from '../types'

const TEAMS = [['BOS', 'Boston', 'Hunters'], ['SF', 'San Francisco', 'Firebells'], ['LA', 'Los Angeles', 'Queens'], ['NY', 'New York', 'Heights']]
  .map(([id, city, name]) => ({ id, names: [id, city, name, `${city} ${name}`] }))
const ask = (t: string) => parseDraftQuestion(t, TEAMS)

let moveId = 0
const move = (m: Partial<WpblRosterMove>): WpblRosterMove => ({
  id: ++moveId, season: 2027, player_id: null, player_name: null, team_id: 'BOS', kind: 're-signed',
  from_team_id: null, pick_team_id: null, trade_id: null, draft_round: null, draft_pick: null,
  announced_on: '2026-11-12', source_url: 'https://example.com', ...m,
})
const player = (id: string, name: string, team_id: string | null, more: Partial<WpblPlayer> = {}) =>
  ({ id, name, team_id, position: null, draft_round: null, draft_pick: null, active: true, ...more }) as WpblPlayer

const WHITMORE = '4e6a118d-d3ab-485c-bedf-20c6446d7aa6', ZETTLEMOYER = 'ff1f001e-32ac-442d-b3aa-6bde77fec86c'
const KIM = 'bede0e76-5f3b-481f-8970-27c87100cf92', SCHRODER = 'fcd8d5a1-1c4b-4b67-9ad9-c7ba7c55b767'
const GREENWOOD = 'f14902db-382c-4eb0-8c27-b85bcb30e083'
// San Francisco picked first in 2026; Zettlemoyer was New York's pick and is Boston's player now.
const PLAYERS = [
  player(WHITMORE, 'Kelsie Whitmore', 'SF', { draft_round: 1, draft_pick: 1 }),
  player(ZETTLEMOYER, 'Alyssa Zettlemoyer', 'BOS', { draft_round: 1, draft_pick: 3 }),
  player(KIM, 'Hyeonah Kim', 'BOS', { draft_round: 1, draft_pick: 4 }),
  player(SCHRODER, 'Alli Schroder', 'BOS', { draft_round: 2, draft_pick: 1 }),
  player(GREENWOOD, 'Beth Greenwood', 'LA'),
]
const MOVES = [
  move({ player_id: SCHRODER }),
  move({ player_id: WHITMORE, team_id: 'SF' }),
  move({ player_id: ZETTLEMOYER, team_id: 'NY', announced_on: '2026-11-10' }),
  move({ kind: 'traded', player_id: ZETTLEMOYER, team_id: 'BOS', from_team_id: 'NY', trade_id: 't1', announced_on: '2026-11-21' }),
  move({ kind: 'traded', team_id: 'NY', from_team_id: 'BOS', pick_team_id: 'BOS', draft_round: 6, trade_id: 't1', announced_on: '2026-11-21' }),
]
const ctx: DraftAnswerContext = { moves: MOVES, players: PLAYERS, now: Date.parse('2026-12-27T12:00:00Z'), offered: true }
const rows = (t: string, c = ctx) => { const q = ask(t); return q ? answerDraftQuestion(q, c)?.rows ?? [] : null }
const names = (t: string, c = ctx) => rows(t, c)?.map(r => r.name)

describe('reading a roster or draft question', () => {
  it('reads what a team did, and the verb on its way', () => {
    expect(ask('who did the hunters keep')).toEqual({ kind: 'moves', which: 'kept', teamId: 'BOS' })
    expect(ask('who did the hunters ke')).toEqual({ kind: 'moves', which: 'kept', teamId: 'BOS' })
    expect(ask('Who did the Queens re-sign?')).toEqual({ kind: 'moves', which: 're-signed', teamId: 'LA' })
    expect(ask('who got traded')).toEqual({ kind: 'moves', which: 'traded', teamId: null })
    expect(ask('hunters 2027 roster')).toEqual({ kind: 'moves', which: 'roster', teamId: 'BOS' })
  })

  it("reads a player's status", () => {
    for (const t of ['is whitmore re-signed', 'where is whitmore playing in 2027', 'has whitmore signed yet', 'does whitmore play in 2027', 'who signed whitmore']) {
      expect(ask(t), t).toMatchObject({ kind: 'status', name: 'whitmore', bare: false })
    }
    for (const t of ['is whit', 'is whitmore', 'is whitmore r', 'is whitmore re-s']) expect(names(t), t).toEqual(['Kelsie Whitmore'])
    for (const t of ['is whitmore good', 'did whitmore homer', 'was the hunters']) expect(names(t) ?? [], t).toEqual([])
    expect(ask('whitmore 2027')).toMatchObject({ kind: 'status', name: 'whitmore', bare: true })
  })

  it('reads a draft by round, pick, team and year', () => {
    expect(ask('round 1 picks')).toMatchObject({ kind: 'picks', round: 1, teamId: null, year: null })
    expect(ask('2nd round')).toMatchObject({ round: 2 })
    expect(ask('first pick 2026 draft')).toMatchObject({ overall: 1, year: 2026 })
    expect(ask('hunters 2026 draft picks')).toMatchObject({ teamId: 'BOS', year: 2026 })
    expect(ask('2026 draft')).toMatchObject({ kind: 'picks', year: 2026, round: null })
  })

  it('reads the pool by position, and a team\'s spots', () => {
    expect(ask('draft pool catchers')).toEqual({ kind: 'pool', position: 'C' })
    expect(ask('available left handed pitchers')).toEqual({ kind: 'pool', position: 'LHP' })
    expect(ask('hunters needs')).toEqual({ kind: 'spots', teamId: 'BOS' })
    expect(ask('hunters open spots')).toEqual({ kind: 'spots', teamId: 'BOS' })
  })

  // A word it has no use for belongs to another reader: each of these is answered elsewhere in the box.
  it('leaves every other question alone', () => {
    for (const t of ['whitmore', 'whitmore hr', 'whitmore 2026', 'hunters', 'hunters roster', 'hunters hr', 'most hr', 'pickoffs',
      'who has the most home runs', 'who won the draft', 'draft', 'draft pool', '2027 draft', 'when is the draft', 'where does whitmore play',
      'catchers', 'hunters catchers', 'lefties', 'third base', 'first hit', '2027 schedule', '2025 draft', 'runners left on base', 'most picks', 'who']) {
      expect(ask(t), t).toBeNull()
    }
  })
})

describe('answering it', () => {
  it('says where a player is, off the latest move', () => {
    expect(rows('is whitmore re-signed')).toMatchObject([{ name: 'Kelsie Whitmore', note: 'Re-signed Nov 12' }])
    expect(rows('where is zettlemoyer playing in 2027')![0].note).toBe('Traded to Boston for a 6th-round pick')
    expect(rows('is kim re-signed')![0].note).toBe('Draft eligible')
  })

  it('finds no one for a word that is not a name', () => {
    expect(rows('hits 2027')).toEqual([])
    expect(rows('tickets 2027')).toEqual([])
  })

  it('lists a team\'s moves without the player it traded for among those it kept', () => {
    expect(names('who did the hunters keep')).toEqual(['Alli Schroder'])
    expect(names('who got traded')).toEqual(['Alyssa Zettlemoyer'])
    expect(names('hunters 2027 roster')!.sort()).toEqual(['Alli Schroder', 'Alyssa Zettlemoyer'])
    expect(names('who did the hunters lose')).toContain('Hyeonah Kim')
    expect(ROSTERS_2026.BOS).toContain(KIM)
  })

  it('lists the pool at a position, less anyone a team holds', () => {
    expect(names('draft pool catchers')!.sort()).toEqual(['Beth Greenwood', 'Hyeonah Kim'])
    const drafted = { ...ctx, moves: [...MOVES, move({ kind: 'drafted', player_id: KIM, team_id: 'NY', draft_round: 1, draft_pick: 1 })] }
    expect(names('draft pool catchers', drafted)).toEqual(['Beth Greenwood'])
  })

  it('gives a 2026 pick to the team that made it', () => {
    expect(names('heights 2026 draft picks')).toContain('Alyssa Zettlemoyer')
    expect(names('hunters 2026 draft picks')).not.toContain('Alyssa Zettlemoyer')
    expect(rows('who drafted zettlemoyer')![0].note).toBe('Round 1, pick 3, New York')
  })

  it('leads with 2027 once a pick is in, and 2026 until then', () => {
    expect(answerDraftQuestion(ask('first overall pick')!, ctx)).toMatchObject({ heading: '2026 draft', leads: true, rows: [{ name: 'Kelsie Whitmore' }] })
    const drafted = { ...ctx, moves: [...MOVES, move({ kind: 'drafted', player_name: 'Ana Example', team_id: 'NY', draft_round: 1, draft_pick: 1 })] }
    expect(answerDraftQuestion(ask('first overall pick')!, drafted)).toMatchObject({ heading: '2027 draft', rows: [{ name: 'Ana Example', playerId: null, page: '/wpbl/draft' }] })
    expect(answerDraftQuestion(ask('first pick 2026 draft')!, drafted)).toMatchObject({ rows: [{ name: 'Kelsie Whitmore' }] })
  })

  it('answers nothing about 2027 rosters once 2027 has games, and the 2026 draft still', () => {
    const later = { ...ctx, offered: false }
    expect(rows('is whitmore re-signed', later)).toEqual([])
    expect(names('first pick 2026 draft', later)).toEqual(['Kelsie Whitmore'])
    expect(draftQuestionLinks(ask('hunters needs')!, later)).toEqual([])
  })

  it('counts a team\'s spots and opens the 2026 draft', () => {
    const [spots, needs] = draftQuestionLinks(ask('hunters open spots')!, ctx)
    expect(spots).toMatchObject({ title: 'Boston Hunters roster spots', detail: '18 open · 2 of 20 · 9 picks', href: '/wpbl/rosters' })
    expect(needs.title).toBe('Boston Hunters by position')
    expect(draftQuestionLinks(ask('2026 draft')!, ctx)).toMatchObject([{ title: '2026 draft', href: '/wpbl/draft/2026' }])
  })
})
