import { describe, it, expect } from 'vitest'
// The .mjs job imported rather than reimplemented, as playGapFill.test.ts does: the alignment IS
// the job, and a copy here would keep passing while the script drifted.
import { atBats, alignPitches, planFills, feedName, correctedPlays } from '../../scripts/fill-wpbl-tracking-gaps.mjs'

type Play = { game_id: string; sequence: number; inning: number; half: string; batter_id: string | null;
  batter_name: string; pitcher_id: string | null; pitcher_name: string; event_type: string; pitch_sequence: string | null }
const play = (sequence: number, inning: number, half: string, batter: string, pitch_sequence: string | null, pitcher = 'Pat Arm'): Play => ({
  game_id: 'g', sequence, inning, half, batter_id: `id-${batter}`, batter_name: batter,
  pitcher_id: `id-${pitcher}`, pitcher_name: pitcher, event_type: pitch_sequence ? 'single' : 'stolen_base', pitch_sequence,
})

/** TrackMan rows from (seconds after the first pitch, exit speed or null). */
const rows = (spec: [number, number | null][]) => spec.map(([s, ev], i) => ({
  activity_id: `a${i}`, sequence: i + 1, occurred_at: new Date(Date.UTC(2026, 8, 16, 23) + s * 1000).toISOString(),
  exit_speed: ev, distance: null,
}))

describe('the play log as at-bats', () => {
  it('leaves out plays with no pitches and marks where each half-inning starts', () => {
    const bats = atBats([
      play(1, 1, 'top', 'Ana Bell', 'BP'),
      play(2, 1, 'top', 'Cy Dunn', null),
      play(3, 1, 'top', 'Cy Dunn', 'KS'),
      play(4, 1, 'bottom', 'Eve Fox', 'P'),
    ])
    expect(bats.map(b => [b.play.sequence, b.codes, b.halfStart])).toEqual([
      [1, 'BP', true], [3, 'KS', false], [4, 'P', true],
    ])
  })
})

describe('lining pitches up with at-bats', () => {
  const plays = [
    play(1, 1, 'top', 'Ana Bell', 'BKP'),
    play(2, 1, 'top', 'Cy Dunn', 'BBP'),
    play(3, 1, 'bottom', 'Eve Fox', 'KP', 'Lou Mitt'),
  ]

  it('pairs each pitch with its at-bat in order', () => {
    const r = rows([[0, null], [18, null], [36, 80], [80, null], [96, null], [112, 70], [400, null], [418, 65]])
    expect(alignPitches(r, atBats(plays))).toEqual([0, 0, 0, 1, 1, 1, 2, 2])
  })

  it('leaves warmup tosses before a half-inning unpaired', () => {
    // Bottom of the first: a pause, five quick tosses with no contact, then the two real pitches.
    const r = rows([[0, null], [18, null], [36, 80], [80, null], [96, null], [112, 70],
      [300, null], [310, null], [320, null], [330, null], [340, null], [380, null], [398, 65]])
    const at = alignPitches(r, atBats(plays))
    expect(at.slice(0, 6)).toEqual([0, 0, 0, 1, 1, 1])
    expect(at.slice(6, 11)).toEqual([null, null, null, null, null])
    expect(at.slice(11)).toEqual([2, 2])
  })

  it('keeps going past a pitch TrackMan missed', () => {
    // Ana Bell's strike was never tracked: the ball in play still lands on her, not on Cy Dunn.
    const r = rows([[0, null], [36, 80], [80, null], [96, null], [112, 70], [400, null], [418, 65]])
    expect(alignPitches(r, atBats(plays))).toEqual([0, 0, 1, 1, 1, 2, 2])
  })
})

describe('the fills', () => {
  it('carry the at-bat in the feed\'s own shape', () => {
    const plays = [play(1, 1, 'top', 'Ela Day-Bedard', 'BP', 'Kelsie Whitmore')]
    const { fills } = planFills({ rows: rows([[0, null], [18, 75]]), plays, feedIdOf: (id: string | null) => (id ? `feed-${id}` : null) })
    expect(fills[1]).toEqual({
      activity_id: 'a1', play_sequence: 1, inning: 1, half: 'top',
      batter_id: 'feed-id-Ela Day-Bedard', batter_name: 'Day-Bedard, Ela',
      pitcher_id: 'feed-id-Kelsie Whitmore', pitcher_name: 'Whitmore, Kelsie',
    })
  })

  it('write names as the feed does, surname first', () => {
    expect(feedName('Alexia Marie Jorge')).toBe('Jorge, Alexia Marie')
    expect(feedName("Mo'ne Davis")).toBe("Davis, Mo'ne")
    expect(feedName('')).toBe(null)
  })

  it('read the play log with its corrections laid over, as the app does', () => {
    const plays = [play(1, 1, 'top', 'Ana Bell', 'BBBKB')]
    const fixed = correctedPlays(plays, [{ game_id: 'g', sequence: 1, field: 'pitch_sequence', new_value: 'BKBBB' }])
    expect(fixed[0].pitch_sequence).toBe('BKBBB')
    expect(plays[0].pitch_sequence).toBe('BBBKB')
  })
})
