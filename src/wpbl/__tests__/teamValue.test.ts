import { describe, expect, it } from 'vitest'
import { teamDer, teamRecords, teamWar } from '../derive/teamValue'
import type { WpblBattingLine, WpblGame, WpblPitchingLine } from '../types'

const game = (id: string, home: string, away: string, hs: number, as: number, extra: Partial<WpblGame> = {}) =>
  ({ id, home_team_id: home, away_team_id: away, home_score: hs, away_score: as, status: 'final', game_date: `2026-08-0${id}`, start_time: null, game_type: 'regular', counts_in_standings: true, ...extra }) as unknown as WpblGame
const bat = (player: string, team: string, gameId: string, pa: number) =>
  ({ player_id: player, team_id: team, game_id: gameId, ab: pa, bb: 0, hbp: 0, sf: 0, sh: 0 }) as unknown as WpblBattingLine
const pit = (player: string, team: string, gameId: string, outs: number) =>
  ({ player_id: player, team_id: team, game_id: gameId, outs }) as unknown as WpblPitchingLine

const games = [game('1', 'NY', 'LA', 5, 3), game('2', 'LA', 'NY', 9, 2), game('3', 'NY', 'LA', 4, 4)]

describe('teamRecords', () => {
  it('counts decided finals only, with the runs of each', () => {
    const r = teamRecords(games)
    expect(r.get('NY')).toEqual({ w: 1, l: 1, rs: 7, ra: 12 })
    expect(r.get('LA')).toEqual({ w: 1, l: 1, rs: 12, ra: 7 })
  })
})

describe('teamDer', () => {
  it('is the share of balls in play turned into outs, errors charged', () => {
    // 40 batters faced, 10 walks or strikeouts, 2 home runs: 28 balls in play, 8 non-homer hits, 2 errors.
    expect(teamDer({ bf: 40, bb: 4, so: 6, hbp: 0, hr: 2, h: 10 }, 2)).toBeCloseTo(1 - 10 / 28, 9)
  })
  it('is null before a ball in play', () => {
    expect(teamDer({ bf: 3, bb: 0, so: 3, hbp: 0, hr: 0, h: 0 }, 0)).toBeNull()
  })
})

describe('teamWar', () => {
  it('splits a traded player by plate appearances and outs', () => {
    const lines = {
      batting: [bat('a', 'NY', '1', 4), bat('a', 'LA', '2', 12), bat('b', 'NY', '1', 4)],
      pitching: [pit('c', 'LA', '1', 9), pit('c', 'NY', '2', 18)],
    }
    const war = teamWar([
      { player: { id: 'a' }, totals: { batWar: 2, pitWar: 0 } },
      { player: { id: 'b' }, totals: { batWar: -0.5, pitWar: 0 } },
      { player: { id: 'c' }, totals: { batWar: 0, pitWar: 3 } },
    ], lines, games)
    expect(war.get('NY')!.bat).toBeCloseTo(0.5 - 0.5, 9)
    expect(war.get('LA')!.bat).toBeCloseTo(1.5, 9)
    expect(war.get('LA')!.pit).toBeCloseTo(1, 9)
    expect(war.get('NY')!.pit).toBeCloseTo(2, 9)
  })
  it('counts only the slice\'s games', () => {
    const post = game('4', 'NY', 'LA', 1, 0, { game_type: 'semifinal', counts_in_standings: false } as Partial<WpblGame>)
    const lines = { batting: [bat('a', 'NY', '1', 4), bat('a', 'LA', '4', 4)], pitching: [] }
    const war = teamWar([{ player: { id: 'a' }, totals: { batWar: 1, pitWar: 0 } }], lines, [...games, post])
    expect(war.get('NY')!.bat).toBeCloseTo(1, 9)
    expect(war.has('LA')).toBe(false)
  })
})
