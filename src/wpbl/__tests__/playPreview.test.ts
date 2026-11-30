import { describe, it, expect, vi } from 'vitest'
import type { WpblGame, WpblTeam } from '../types'
import type { WpblLogPlay } from '../api/plays'

// The search box's card for a row that opens one play (Nov 30, 2026): the play's own line, and the
// score once it was over, which counts the batter on a home run (`runsOnPlay`; the feed's
// runs_scored leaves the batter out, src/wpbl/CLAUDE.md).

const play = (o: Partial<WpblLogPlay>): WpblLogPlay => ({
  game_id: 'g1', sequence: 1, inning: 1, half: 'top', team_id: 'LA', batter_id: null, batter_name: 'Ayami Sato',
  pitcher_id: null, pitcher_name: 'Jaida Lee', outs: 0, first_base: null, second_base: null, third_base: null,
  event_type: 'single', runs_scored: 0, narrative: '', pitch_sequence: null, is_hit: true, ...o,
})
const log: WpblLogPlay[] = [
  play({ sequence: 1, narrative: 'Ayami Sato singled.', first_base: null }),
  play({ sequence: 2, event_type: 'home_run', runs_scored: 1, first_base: 'x', outs: 1, batter_name: 'Kelsie Whitmore', narrative: 'Kelsie Whitmore homered to left field, 2 RBI (2-2 KBFB).', pitch_sequence: 'KBFBP' }),
  play({ sequence: 3, half: 'bottom', team_id: 'NY', event_type: 'single', runs_scored: 1, narrative: 'A run scores.' }),
]
vi.mock('../api', () => ({
  fetchWpblAllLines: async () => ({ batting: [], pitching: [] }),
  fetchWpblVideos: async () => [{ video_id: 'abcDEF12345', title: 'Whitmore goes deep' }],
  fetchWpblVideoTags: async () => new Map([['abcDEF12345', { video_id: 'abcDEF12345', game_id: 'g1', play_sequence: 2 }]]),
}))
vi.mock('../api/plays', () => ({ fetchWpblPlayLog: async () => log }))

const { wpblPlayPreview } = await import('../searchMoreAnswers')

const games = [{ id: 'g1', game_date: '2026-08-01', status: 'final', home_team_id: 'NY', away_team_id: 'LA' }] as WpblGame[]
const teams = [{ id: 'NY', abbr: 'NY' }, { id: 'LA', abbr: 'LA' }] as WpblTeam[]

describe('the play card', () => {
  it('reads the play, its moment and the score after it, the batter counted on a home run', async () => {
    const card = (await wpblPlayPreview('g1', 2, { games, teams }))!
    expect(card.quote).toBe('Kelsie Whitmore homered to left field, 2 RBI.')
    expect(card.image).toEqual({ src: 'https://i.ytimg.com/vi/abcDEF12345/hqdefault.jpg', label: 'Whitmore goes deep' })
    expect(card.facts).toEqual([
      { label: 'Game', value: 'LA at NY · Aug 1, 2026' },
      { label: 'Inning', value: 'Top 1st, 1 out' },
      { label: 'On base', value: '1st' },
      // The pitch the ball was put in play on counts: four letters in the line, five pitches.
      { label: 'Count', value: '2-2, 5 pitches' },
      { label: 'Score', value: 'LA 2, NY 0' },
      { label: 'Batter', value: 'Kelsie Whitmore' },
      { label: 'Pitcher', value: 'Jaida Lee' },
    ])
  })

  it('is no card for a play the log does not have', async () => {
    expect(await wpblPlayPreview('g1', 99, { games, teams })).toBeNull()
  })
})

describe('the play line on the card', () => {
  it('drops the feed count and pitch letters, every group of them', async () => {
    const { stripPitchCodes } = await import('../searchMoreAnswers')
    expect(stripPitchCodes('Ayuri Shimano struck out looking (3-2 KFBBFFFFBFK).')).toBe('Ayuri Shimano struck out looking.')
    expect(stripPitchCodes('Denae Benites homered to right center, 3 RBI (0-1 K); Claire Eccles scored.')).toBe('Denae Benites homered to right center, 3 RBI; Claire Eccles scored.')
    expect(stripPitchCodes('Lexi Hastings walked (3-0).')).toBe('Lexi Hastings walked.')
  })
})
