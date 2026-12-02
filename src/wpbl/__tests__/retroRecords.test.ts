import { describe, it, expect } from 'vitest'
// The .mjs cron scripts themselves, not copies: see retroSync.test.ts.
import { splitCsv, parseRecords, matchPlayers, normPerson } from '../../../scripts/sync-wpbl-retro.mjs'
import { fetchPostseasonFiles } from '../../../scripts/check-wpbl-retro-stats.mjs'

// RetroWPBL became the final layer over the league feed on Dec 1, 2026, so its records are now
// stored whole and its player ids matched to ours. Each test pins a way that goes wrong quietly.

const GAME = `id,LAQ202609030
info,visteam,NYH
info,hometeam,LAQ
info,date,2026/09/03
start,naras201,"Suzu Narasaki",0,1,6
start,frana201,"Addie Frank",1,1,8
play,1,0,naras201,12,CB>S,SB2
play,1,0,naras201,22,CB>S.BX,63/G
com,"$Past the dive of Leblanc, off the glove"
sub,murpk201,"Katherine Murphy",0,1,11
play,1,1,frana201,00,X,S8/L
`

describe('splitCsv', () => {
  it('keeps a comma inside quotes in its cell', () => {
    // Splitting the transcriber's prose on its commas would put half a sentence in the team column.
    expect(splitCsv('com,"$Past the dive of Leblanc, off the glove"')).toEqual(['com', '$Past the dive of Leblanc, off the glove'])
  })
  it('reads a doubled quote as a literal one', () => {
    expect(splitCsv('com,"he said ""safe"""')).toEqual(['com', 'he said "safe"'])
  })
})

describe('parseRecords', () => {
  const [g] = parseRecords(GAME)

  it('keeps every record, in file order, from the id line', () => {
    // Order is the only identity a Retrosheet record has: the two plays for Narasaki are one
    // plate appearance with a steal in the middle.
    expect(g.id).toBe('LAQ202609030')
    expect(g.records.map((r: { kind: string }) => r.kind)).toEqual(['id', 'info', 'info', 'info', 'start', 'start', 'play', 'play', 'com', 'sub', 'play'])
    expect(g.records.map((r: { idx: number }) => r.idx)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  })

  it('splits a play into its fields and keeps the line verbatim', () => {
    const p = g.records[7]
    expect(p).toMatchObject({ inning: 1, side: 0, retroPlayerId: 'naras201', count: '22', pitches: 'CB>S.BX', event: '63/G' })
    expect(p.raw).toBe('play,1,0,naras201,22,CB>S.BX,63/G')
  })

  it('reads a start or sub as person, name and team', () => {
    expect(g.records[5]).toMatchObject({ retroPlayerId: 'frana201', name: 'Addie Frank', team: 1 })
    expect(g.records[9]).toMatchObject({ retroPlayerId: 'murpk201', name: 'Katherine Murphy', team: 0 })
  })

  it('collects the info block for matching the game', () => {
    expect(g.info).toMatchObject({ hometeam: 'LAQ', visteam: 'NYH', date: '2026/09/03' })
  })
})

describe('matchPlayers', () => {
  const game = (id: string, gameId: string) => ({ ...parseRecords(GAME.replace('LAQ202609030', id))[0], gameId, home: 'LA', away: 'NY' })
  const line = (game_id: string, team_id: string, player_id: string, name: string) => ({ game_id, team_id, player_id, name })
  const box = (g: string) => [
    line(g, 'NY', 'p-naras', 'Suzu Narasaki'), line(g, 'NY', 'p-murph', 'Katherine Murphy'),
    line(g, 'LA', 'p-frank', 'Adelaide Frank'), line(g, 'LA', 'p-kim', 'Hyeonah Kim'),
  ]

  it('matches the same name, and a nickname by its unique surname on that team', () => {
    const m = matchPlayers([game('A', 'g1')], box('g1'))
    expect(m.get('naras201')).toMatchObject({ playerId: 'p-naras', matchedBy: 'exact', games: 1 })
    // Addie Frank in their file is the league's Adelaide Frank.
    expect(m.get('frana201')).toMatchObject({ playerId: 'p-frank', matchedBy: 'surname' })
  })

  it('looks only at that team, so a surname on the other side cannot match', () => {
    const m = matchPlayers([game('A', 'g1')], [line('g1', 'LA', 'p-other', 'Suzu Narasaki')])
    expect(m.get('naras201')?.playerId).toBeNull()
  })

  it('gives no match when two games disagree about who an id is', () => {
    const lines = [...box('g1'), line('g2', 'NY', 'p-naras2', 'Suzu Narasaki')]
    const m = matchPlayers([game('A', 'g1'), game('B', 'g2')], lines)
    expect(m.get('naras201')).toMatchObject({ playerId: null, conflict: ['p-naras', 'p-naras2'] })
  })

  it('skips a game with nobody to match rather than counting it against the id', () => {
    const m = matchPlayers([game('A', 'g1'), game('B', 'g2')], box('g1'))
    expect(m.get('naras201')).toMatchObject({ playerId: 'p-naras', games: 1, conflict: null })
  })

  it('refuses an ambiguous surname', () => {
    const lines = [line('g1', 'LA', 'p-f1', 'Adelaide Frank'), line('g1', 'LA', 'p-f2', 'Zoe Frank')]
    expect(matchPlayers([game('A', 'g1')], lines).get('frana201')?.playerId).toBeNull()
  })

  it('folds accents and case', () => {
    expect(normPerson('Andréanne  LEBLANC')).toBe('andreanne leblanc')
  })
})

describe('fetchPostseasonFiles', () => {
  it('reads every round the folder lists, for every season so far, and nothing else', async () => {
    // Listed rather than named, because how many rounds a postseason has is the league's call.
    const list = async () => ['2026FIN.EVE', '2026SEM1.EVE', '2026SEM2.EVE', '2027QF.EVE', '2028FIN.EVE', 'README.md']
    const got: string[] = []
    const get = async (url: string) => { got.push(url); return url }
    const r = await fetchPostseasonFiles({ now: new Date('2027-10-01T00:00:00Z'), list, get })
    expect(r.names).toEqual(['2026FIN.EVE', '2026SEM1.EVE', '2026SEM2.EVE', '2027QF.EVE'])
    expect(got.every(u => u.includes('/alldata/postseason/'))).toBe(true)
  })

  it('fails the run when the listing fails', async () => {
    const list = async () => { throw Object.assign(new Error('listing → 403'), { status: 403 }) }
    await expect(fetchPostseasonFiles({ list, get: async () => '' })).rejects.toThrow('403')
  })
})
