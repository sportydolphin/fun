import { describe, expect, it } from 'vitest'
import { buildRows } from '../stats/rows'
import { FLD_TEAM_COLS } from '../stats/columns'
import { wpblQualifiers } from '../stats'
import type { WpblFieldingLine, WpblPitchingLine, WpblTeam } from '../types'

describe('DER on the Teams board', () => {
  it('is the share of balls in play turned into outs, errors charged', () => {
    const games = [{ id: 'g1', status: 'final', game_type: 'regular', home_team_id: 'NY', away_team_id: 'LA', home_score: 3, away_score: 2 }]
    // 30 batters: 5 walks, 6 strikeouts, 1 hit batter, 2 home runs, so 16 balls in play; 6 hits, 2 of them homers.
    const pitching = [{ id: 1, game_id: 'g1', player_id: 'p', team_id: 'NY', outs: 21, bf: 30, h: 6, hr: 2, bb: 5, so: 6, hbp: 1, r: 2, er: 2 }] as unknown as WpblPitchingLine[]
    const fielding = [{ game_id: 'g1', player_id: 'f', team_id: 'NY', po: 21, a: 8, e: 2, pb: 0, sba: 0, dp: 0 }] as unknown as WpblFieldingLine[]
    const team = { id: 'NY', name: 'Heights', city: 'New York', abbr: 'NY' } as unknown as WpblTeam
    const rows = buildRows({
      mode: 'teams', side: 'fielding', players: [], lines: { batting: [], pitching }, fielding, valueSeasons: null,
      batSeasons: [], pitSeasons: [], teams: [team], teamById: new Map([['NY', team]]), teamId: null,
      qualified: false, qual: wpblQualifiers([], games as never), activeCol: FLD_TEAM_COLS[0] as never, sortAsc: false,
      onOpenPlayer: () => {}, playerLink: (() => ({})) as never, lobByGameTeam: new Map(), games: games as never, scope: 'regular',
      positionIndex: new Map(), pos: null, teamDp: null, armCs: null,
    })
    // 1 - (6 - 2 + 2) / 16
    expect((rows[0].totals as { der: number }).der).toBeCloseTo(1 - 6 / 16, 10)
  })
})
