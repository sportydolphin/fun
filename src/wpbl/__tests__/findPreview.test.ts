import { describe, it, expect, vi } from 'vitest'
import type { WpblBattingLine, WpblGame, WpblPlayer, WpblTeam } from '../types'

// The search box's card for a Find row (Nov 30, 2026): the latest matches, newest first, past the
// board's own order by the stat, with who did it most, all off the same link as the row's count.

const lines: { batting: WpblBattingLine[]; pitching: never[] } = { batting: [], pitching: [] }
vi.mock('../api', () => ({
  fetchWpblAllLines: async () => lines,
  fetchWpblAllFielding: async () => [],
}))
vi.mock('../api/plays', () => ({ fetchWpblPlayLog: async () => [] }))

const { shortInning, wpblFindPreview } = await import('../findAnswer')

const A = { id: 'a', name: 'Jaida Lee', team_id: 'NY' } as WpblPlayer
const B = { id: 'b', name: 'Ayami Sato', team_id: 'LA' } as WpblPlayer
const teams = [{ id: 'NY', abbr: 'NY', name: 'Heights' }, { id: 'LA', abbr: 'LA', name: 'Queens' }] as WpblTeam[]
const game = (id: string, game_date: string): WpblGame => ({
  id, status: 'final', game_date, home_team_id: 'NY', away_team_id: 'LA', game_type: 'regular', counts_in_standings: true,
} as WpblGame)
const bat = (game_id: string, player_id: string, h: number): WpblBattingLine => ({
  id: `${game_id}-${player_id}`, game_id, player_id, team_id: player_id === 'a' ? 'NY' : 'LA',
  ab: 4, r: 0, h, doubles: 0, triples: 0, hr: 0, rbi: 0, bb: 0, so: 0, hbp: 0, sb: 0, cs: 0, sf: 0, sh: 0, ibb: 0, gdp: 0, tb: h, lob: 0,
} as WpblBattingLine)
const schedule = [game('g1', '2026-06-05'), game('g2', '2026-07-10'), game('g3', '2026-09-02')]
const ctx = { schedule, players: [A, B], teams, eraInnings: 7 }
const href = '/wpbl/stats?board=find&side=hitting&q=h.gte.3'

describe('the Find card', () => {
  it('lists the latest matches newest first, with the team faced, and who did it most', async () => {
    lines.batting = [bat('g1', 'a', 3), bat('g2', 'a', 4), bat('g3', 'b', 3), bat('g3', 'a', 1)]
    const card = (await wpblFindPreview(href, ctx))!
    expect(card.facts).toEqual([
      { label: 'Times', value: '3' }, { label: 'Last', value: 'Sep 2' }, { label: 'First', value: 'Jun 5' },
      { label: 'Most', value: 'Jaida Lee 2' },
    ])
    expect(card.table!.rows.map(r => [r.place, r.title, r.subtitle?.split(' · ')[0], r.value])).toEqual([
      ['Sep 2', 'Ayami Sato', 'at NY', '3'],
      ['Jul 10', 'Jaida Lee', 'vs LA', '4'],
      ['Jun 5', 'Jaida Lee', 'vs LA', '3'],
    ])
  })

  it('ranks a record by its figure, not by date, and names only the record', async () => {
    // "Most hits in a game" reaches Find as "H at least 1"; newest first, the card led with a 1-hit night.
    lines.batting = [bat('g1', 'a', 3), bat('g2', 'a', 4), bat('g3', 'b', 3), bat('g3', 'a', 1)]
    const card = (await wpblFindPreview('/wpbl/stats?board=find&side=hitting&q=h.gte.1', ctx))!
    expect(card.facts).toEqual([{ label: 'Record', value: '4' }])
    expect(card.table!.rows.map(r => [r.place, r.title, r.value])).toEqual([
      ['Jul 10', 'Jaida Lee', '4'], ['Sep 2', 'Ayami Sato', '3'], ['Jun 5', 'Jaida Lee', '3'], ['Sep 2', 'Jaida Lee', '1'],
    ])
  })

  it('names the game, not the player, on a question about one player', async () => {
    lines.batting = [bat('g1', 'a', 3), bat('g2', 'a', 4), bat('g3', 'b', 3)]
    const card = (await wpblFindPreview(`${href}&by=a`, ctx))!
    expect(card.table!.name).toBe('Game')
    expect(card.table!.rows.map(r => [r.place, r.title, r.avatar])).toEqual([['Jul 10', 'vs LA', undefined], ['Jun 5', 'vs LA', undefined]])
  })

  it('is no card for a question that never happened', async () => {
    lines.batting = [bat('g1', 'a', 1)]
    expect(await wpblFindPreview(href, ctx)).toBeNull()
  })
})

describe('an inning on the card', () => {
  it('is the half and its first two figures', () => {
    expect(shortInning('Bottom 4th: 7 R, 5 H, 2 BB, 5 with two out, from 2 down, took the lead')).toBe('Bottom 4th · 7 R, 5 H')
    expect(shortInning('Bottom 7th, 2 out, bases loaded, 3-2: HR, walk-off, 4 runs, 6 pitches')).toBe('Bottom 7th · HR, walk-off')
    expect(shortInning('3-for-4')).toBe('3-for-4')
  })
})
