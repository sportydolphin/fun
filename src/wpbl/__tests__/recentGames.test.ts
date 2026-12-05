import { describe, expect, it } from 'vitest'
import { parseRecent, recentGameIds, recentLines, recentQualifiers } from '../derive/recent'
import { inheritedRunners } from '../derive/inherited'
import type { WpblGame, WpblRunValuePlay } from '../types'

const game = (id: string, date: string, type = 'regular', start: string | null = null) =>
  ({ id, game_date: date, start_time: start, game_type: type, counts_in_standings: true, status: 'final' }) as unknown as WpblGame
const games = [
  game('g1', '2026-07-01'), game('g2', '2026-07-03'), game('g3', '2026-07-05'),
  // A doubleheader: the later first pitch is the later game, whatever the ids say.
  game('g5', '2026-07-07', 'regular', '13:00'), game('g4', '2026-07-07', 'regular', '17:00'),
  game('p1', '2026-07-20', 'postSeason'),
]
const line = (player_id: string, game_id: string) => ({ player_id, game_id })

describe('each player\'s last N games', () => {
  const lines = ['g1', 'g2', 'g3', 'g4', 'g5', 'p1'].map(g => line('a', g)).concat([line('b', 'g1')])

  it('are their own latest regular-season games, by date and then first pitch', () => {
    const keep = recentGameIds(lines, games, 2)
    expect([...keep.get('a')!].sort()).toEqual(['g4', 'g5'])
    expect([...recentGameIds(lines, games, 3).get('a')!].sort()).toEqual(['g3', 'g4', 'g5'])
    // A player who played once is measured on that game, not left out.
    expect([...keep.get('b')!]).toEqual(['g1'])
  })

  it('keep only those lines', () => {
    const keep = recentGameIds(lines, games, 2)
    expect(recentLines(lines, keep).map(l => `${l.player_id}${l.game_id}`).sort()).toEqual(['ag4', 'ag5', 'bg1'])
  })
})

describe('the games param', () => {
  it('reads last5 and last10 and nothing else', () => {
    expect(parseRecent('last5')).toBe(5)
    expect(parseRecent('last10')).toBe(10)
    for (const v of ['last7', 'post', 'all', '', null]) expect(parseRecent(v)).toBeNull()
  })
})

describe('the rate-title bar over N games', () => {
  it('scales the season bar, with its floors, and is always on', () => {
    expect(recentQualifiers(5)).toMatchObject({ active: true, minPa: 12, minOuts: 12 })
    expect(recentQualifiers(10)).toMatchObject({ active: true, minPa: 24, minOuts: 24 })
  })
})

describe('inherited runners over a cut', () => {
  // r1 relieves s1 with a runner on first in g1 and in g2; the runner scores in g2 only.
  const play = (game_id: string, sequence: number, pitcher_id: string, first: string | null, narrative: string) =>
    ({ game_id, sequence, inning: 3, half: 'top', pitcher_id, pitcher_name: pitcher_id, first_base: first, second_base: null, third_base: null, narrative }) as unknown as WpblRunValuePlay
  const plays = [
    play('g1', 1, 's1', null, 'X singled.'), play('g1', 2, 'r1', 'X', 'Y struck out.'),
    play('g2', 1, 's1', null, 'X singled.'), play('g2', 2, 'r1', 'X', 'Y doubled. X scored.'),
  ]

  it('counts only the games kept, while the walk still sees the change of pitcher', () => {
    expect(inheritedRunners(plays, games).get('r1')).toEqual({ ir: 2, is: 1 })
    expect(inheritedRunners(plays, games, 'regular', (_, g) => g === 'g1').get('r1')).toEqual({ ir: 1, is: 0 })
    expect(inheritedRunners(plays, games, 'regular', (_, g) => g === 'g2').get('r1')).toEqual({ ir: 1, is: 1 })
  })
})
