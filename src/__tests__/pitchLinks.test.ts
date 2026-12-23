import { describe, it, expect } from 'vitest'
// The .mjs job imported rather than reimplemented, as trackingFill.test.ts does: the alignment IS
// the job, and a copy here would keep passing while the script drifted.
import { planLinks, summarize, trackmanLetter, sameCall } from '../../scripts/link-wpbl-pitches.mjs'
import { alignPitches, atBats } from '../../scripts/fill-wpbl-tracking-gaps.mjs'

const play = (sequence: number, inning: number, half: string, batter: string, pitch_sequence: string | null) => ({
  game_id: 'g', sequence, inning, half, batter_id: `id-${batter}`, pitcher_id: 'id-Pat Arm',
  event_type: pitch_sequence ? 'single' : 'stolen_base', pitch_sequence,
})
const playerOf = (feedId: string) => feedId.replace(/^f-/, 'id-')

type Spec = { s: number; call?: string | null; batter?: string; ev?: number; inning?: number; half?: string }
/** TrackMan rows from seconds after the first pitch, the call, and the batter the league named. */
const rows = (spec: Spec[]) => spec.map((r, i) => ({
  activity_id: `a${i}`, sequence: i + 1, occurred_at: new Date(Date.UTC(2026, 7, 27, 23) + r.s * 1000).toISOString(),
  exit_speed: r.ev ?? null, distance: null, decision: r.call ?? null,
  own_batter: r.batter ? `f-${r.batter}` : null, inning: r.inning ?? null, half: r.half ?? null,
}))
const at = (links: { activity_id: string; play_sequence: number; pitch_index: number; match: string }[]) =>
  Object.fromEntries(links.map(l => [l.activity_id, [l.play_sequence, l.pitch_index, l.match]]))

const plays = [
  play(1, 1, 'top', 'Ana Bell', 'BKP'),
  play(2, 1, 'top', 'Cy Dunn', null), // a steal: no pitches, no link
  play(3, 1, 'top', 'Cy Dunn', 'SFP'),
]

describe('TrackMan calls as play-log letters', () => {
  it('reads every call TrackMan sent in 2026', () => {
    expect(['BallCalled', 'BallinDirt', 'BallIntentional', 'StrikeCalled', 'StrikeSwinging',
      'FoulBallNotFieldable', 'FoulBallFieldable', 'InPlay', 'HitByPitch'].map(trackmanLetter).join('')).toBe('BBBKSFFPH')
    expect(trackmanLetter(null)).toBe(null)
    expect(trackmanLetter('SomethingNew')).toBe(null)
  })

  it('takes a foul tip for the swinging strike the radar calls it', () => {
    expect(sameCall('S', 'T')).toBe(true)
    expect(sameCall('K', 'T')).toBe(false)
  })
})

describe('linking pitches to the play log', () => {
  it('puts each pitch on its place in its at-bat', () => {
    const r = rows([
      { s: 0, call: 'BallCalled', batter: 'Ana Bell' }, { s: 18, call: 'StrikeCalled', batter: 'Ana Bell' },
      { s: 36, call: 'InPlay', batter: 'Ana Bell', ev: 80 },
      { s: 80, call: 'StrikeSwinging', batter: 'Cy Dunn' }, { s: 96, call: 'FoulBallNotFieldable', batter: 'Cy Dunn', ev: 60 },
      { s: 112, call: 'InPlay', batter: 'Cy Dunn', ev: 70 },
    ])
    const plan = planLinks({ rows: r, plays, playerOf })
    expect(at(plan.links)).toEqual({
      a0: [1, 1, 'exact'], a1: [1, 2, 'exact'], a2: [1, 3, 'exact'],
      a3: [3, 1, 'exact'], a4: [3, 2, 'exact'], a5: [3, 3, 'exact'],
    })
    expect(summarize(plan)).toEqual({ rows: 6, logged: 6, linked: 6, exact: 6, nocall: 0, conflict: 0 })
  })

  it('leaves out a pitch the scorer never logged instead of shifting the rest', () => {
    // A ball the radar caught between the strike and the ball in play (a pitchout the scorer
    // folded away). Counting from the start would put the ball in play on nothing.
    const r = rows([
      { s: 0, call: 'BallCalled', batter: 'Ana Bell' }, { s: 18, call: 'StrikeCalled', batter: 'Ana Bell' },
      { s: 30, call: 'BallCalled', batter: 'Ana Bell' }, { s: 44, call: 'InPlay', batter: 'Ana Bell', ev: 80 },
    ])
    const links = at(planLinks({ rows: r, plays: plays.slice(0, 1), playerOf }).links)
    expect(links.a2).toBeUndefined()
    expect(links.a3).toEqual([1, 3, 'exact'])
  })

  it('steps over a logged pitch TrackMan missed', () => {
    const r = rows([
      { s: 0, call: 'BallCalled', batter: 'Ana Bell' }, { s: 36, call: 'InPlay', batter: 'Ana Bell', ev: 80 },
    ])
    expect(at(planLinks({ rows: r, plays: plays.slice(0, 1), playerOf }).links)).toEqual({ a0: [1, 1, 'exact'], a1: [1, 3, 'exact'] })
  })

  it('keeps a link whose call or batter disagrees, and says so', () => {
    const r = rows([
      { s: 0, call: 'BallCalled', batter: 'Ana Bell' }, { s: 18, call: 'StrikeSwinging', batter: 'Ana Bell' },
      { s: 36, call: 'InPlay', batter: 'Ana Bell', ev: 80 },
      // The radar's lineup a slot behind: Ana Bell again where the scorer has Cy Dunn.
      { s: 80, call: 'StrikeSwinging', batter: 'Ana Bell' }, { s: 96, call: 'FoulBallNotFieldable', batter: 'Ana Bell', ev: 60 },
      { s: 112, call: 'InPlay', batter: 'Ana Bell', ev: 70 },
    ])
    const links = at(planLinks({ rows: r, plays, playerOf }).links)
    expect(links.a1).toEqual([1, 2, 'conflict'])
    expect([links.a3, links.a4, links.a5]).toEqual([[3, 1, 'conflict'], [3, 2, 'conflict'], [3, 3, 'conflict']])
  })

  it('places pitches TrackMan sent with no call on timing and contact', () => {
    const r = rows([{ s: 0 }, { s: 18 }, { s: 36, ev: 80 }, { s: 80 }, { s: 96, ev: 60 }, { s: 112, ev: 70 }])
    const links = planLinks({ rows: r, plays, playerOf }).links
    expect(links.map(l => [l.play_sequence, l.pitch_index, l.code, l.match]))
      .toEqual([[1, 1, 'B', 'nocall'], [1, 2, 'K', 'nocall'], [1, 3, 'P', 'nocall'], [3, 1, 'S', 'nocall'], [3, 2, 'F', 'nocall'], [3, 3, 'P', 'nocall']])
  })

  it('never takes a warmup toss for a pitch in a game the league named', () => {
    // Aug 2, top 3rd: a reliever's unnamed tosses, then the half's last at-bat. With the next half
    // up next, the named pitches were the ones skipped cheaply as warmups.
    const r = rows([
      { s: 0, call: 'BallCalled', batter: 'Ana Bell' }, { s: 18, call: 'StrikeCalled', batter: 'Ana Bell' },
      { s: 36, call: 'InPlay', batter: 'Ana Bell', ev: 80 },
      { s: 130 }, { s: 139 }, { s: 148 },
      { s: 195, call: 'StrikeSwinging', batter: 'Cy Dunn' }, { s: 211, call: 'BallCalled', batter: 'Cy Dunn' },
      { s: 227, call: 'InPlay', batter: 'Cy Dunn', ev: 70 },
      { s: 400, call: 'InPlay', batter: 'Ana Bell', ev: 80 },
    ])
    const half = [play(1, 1, 'top', 'Ana Bell', 'BKP'), play(3, 1, 'top', 'Cy Dunn', 'SBP'), play(4, 1, 'bottom', 'Ana Bell', 'P')]
    const links = at(planLinks({ rows: r, plays: half, playerOf }).links)
    expect([links.a3, links.a4, links.a5]).toEqual([undefined, undefined, undefined])
    expect([links.a6, links.a7, links.a8]).toEqual([[3, 1, 'exact'], [3, 2, 'exact'], [3, 3, 'exact']])
  })

  it('leaves the fill job alone: no extra cost reads exactly as before', () => {
    const r = rows([{ s: 0 }, { s: 18 }, { s: 36, ev: 80 }, { s: 80 }, { s: 96, ev: 60 }, { s: 112, ev: 70 }])
    expect(alignPitches(r, atBats(plays))).toEqual([0, 0, 0, 1, 1, 1])
  })
})
