import { describe, it, expect } from 'vitest'
import { classifyPool, plannedPool, poolMessage, playerIndex, toRows, ACCOUNTS } from '../../scripts/watch-wpbl-instagram.mjs'

// The league's draft pool posts, Dec 15, 2026, shortened. A wrong addition is a public player page
// for someone the league never named, so the classifier holds to the post's own sentence.

const index = playerIndex([
  { id: '00000000-0000-0000-0000-000000000001', name: 'Ashton Lansdell' },
  { id: '00000000-0000-0000-0000-000000000002', name: 'Denae Benites' },
])

const PICHARDO = 'Olivia Pichardo has joined the 2027 WPBL Player Draft pool. 👏 \n\nPichardo made history in 2023 when she became the first woman to earn a spot on an NCAA Division I varsity baseball roster.'
const VALCKE = "An experienced member of Canada's Women's National Baseball Team, Mia Valcke is eligible for selection in the 2027 WPBL Player Draft.\n\nA member of Team Canada since 2016, she's earned three Women's Baseball World Cup medals."

const shelf = [
  { person_id: 'person:wbsc:1666:310721', name: 'Olivia Pichardo', names: ['Olivia Pichardo', 'Olivia Whitney Pichardo'], country: 'USA' },
  { person_id: 'person:wbsc:5:12804', name: 'Mia Valcke', names: ['Mia Valcke', 'Mia Chantale Marie Valcke'], country: 'CAN' },
  { person_id: 'person:wbsc:1:1', name: 'Ana Ruiz', names: ['Ana Ruiz'], country: 'MEX' },
  { person_id: 'person:wbsc:2:2', name: 'Ana Ruiz', names: ['Ana Ruiz'], country: 'VEN' },
]

const post = (caption: string, name: string) => ({
  media_id: '1', account: 'wpbl_official', team_id: null, permalink: `https://www.instagram.com/p/${name.replace(/\s/g, '')}/`,
  caption, posted_at: '2026-12-15T19:53:32+0000', kind: 'pool', player_ids: [], player_names: [name],
})

describe('classifyPool', () => {
  it('reads both of the first two posts', () => {
    expect(classifyPool(PICHARDO, index)?.player_names).toEqual(['Olivia Pichardo'])
    expect(classifyPool(VALCKE, index)?.player_names).toEqual(['Mia Valcke'])
  })

  it('starts the name after a possessive', () => {
    expect(classifyPool("Team USA's Olivia Pichardo has joined the 2027 WPBL Player Draft pool.", index)?.player_names)
      .toEqual(['Olivia Pichardo'])
  })

  it('refuses the post that names nobody, and a returning player', () => {
    expect(classifyPool('The 2027 WPBL Draft Pool is beginning to shape up! 31 players will re-enter the draft pool.', index)).toBeNull()
    expect(classifyPool('Denae Benites has joined the 2027 WPBL Player Draft pool.', index)).toBeNull()
  })

  it('refuses a name with no pool wording', () => {
    expect(classifyPool('Olivia Pichardo has joined us for the watch party.', index)).toBeNull()
  })

  it('is read from the league account only', () => {
    const [league] = toRows(ACCOUNTS[0], [{ id: 'a', caption: PICHARDO, permalink: 'p', timestamp: '2026-12-15T00:00:00Z' }], index)
    const [team] = toRows(ACCOUNTS[1], [{ id: 'b', caption: PICHARDO, permalink: 'p', timestamp: '2026-12-15T00:00:00Z' }], index)
    expect(league.kind).toBe('pool')
    expect(team.kind).toBe('other')
  })
})

describe('plannedPool', () => {
  it('links the one World Cup person with the name', () => {
    const plan = plannedPool(post(VALCKE, 'Mia Valcke'), shelf, [])
    expect(plan.addition).toMatchObject({ name: 'Mia Valcke', wbsc_person_id: 'person:wbsc:5:12804', country: 'CAN', announced_on: '2026-12-15' })
    expect(poolMessage(post(VALCKE, 'Mia Valcke'), plan)).toContain('Page added, with their World Cups.')
  })

  it('adds a name with no World Cup, and one two people share without a link', () => {
    expect(plannedPool(post('', 'Rowan Castell'), shelf, []).addition).toMatchObject({ wbsc_person_id: null })
    const shared = plannedPool(post('', 'Ana Ruiz'), shelf, [])
    expect(shared.addition?.wbsc_person_id).toBeNull()
    expect(poolMessage(post('', 'Ana Ruiz'), shared)).toContain('2 World Cup players share the name')
  })

  it('adds a player once', () => {
    expect(plannedPool(post(PICHARDO, 'Olivia Pichardo'), shelf, [{ name: 'olivia pichardo', source_url: null }])).toEqual({ already: true })
  })
})
