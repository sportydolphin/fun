import { describe, it, expect } from 'vitest'
import { wpblClubPreview } from '../searchAnswers'
import type { WpblGame, WpblTeam } from '../types'

// The search box's team card reads `games`, which is every season's schedule: a record summed over
// all of it would mix seasons (CLAUDE.md, "Every bulk read is every season"), and a playoff game
// counts as the last result but never in the record.

const game = (over: Partial<WpblGame> = {}): WpblGame => ({
  id: Math.random().toString(36).slice(2),
  game_date: '2026-08-01', start_time: '6:30 PM',
  home_team_id: 'BOS', away_team_id: 'SF',
  venue: null, status: 'final',
  home_score: 5, away_score: 2, innings: 9, notes: null,
  created_at: '', updated_at: '',
  game_type: 'regular', counts_in_standings: true,
  ...over,
})
const team = (id: string, abbr: string) => ({ id, abbr, name: abbr, city: abbr }) as unknown as WpblTeam

describe('wpblClubPreview', () => {
  const teams = [team('BOS', 'BOS'), team('SF', 'SF')]

  it('reads the current season only, and names a playoff game as the last result', () => {
    const games = [
      game({ game_date: '2025-08-01' }),
      game({ game_date: '2026-08-01' }),
      game({ game_date: '2026-08-02', home_score: 1, away_score: 4 }),
      game({ game_date: '2026-09-12', game_type: 'semifinal', counts_in_standings: false, home_score: 7, away_score: 3 }),
      game({ game_date: '2026-09-14', status: 'scheduled', home_score: null, away_score: null, home_team_id: 'SF', away_team_id: 'BOS' }),
    ]
    const card = wpblClubPreview(teams[0], teams, games, id => id)!
    expect(card.kicker).toBe('1–1 · 1st')
    expect(card.facts).toEqual([
      { label: 'Last', value: 'Sep 12 · W 7–3 vs SF' },
      { label: 'Next', value: 'Sep 14 · at SF' },
    ])
  })
})
