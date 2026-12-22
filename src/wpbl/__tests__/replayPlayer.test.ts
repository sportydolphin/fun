import { describe, expect, it } from 'vitest'
import type { Half } from '../../league/liveField'
import type { LiveNote } from '../../league/liveNotes'
import type { ReplayFrame, ReplayNote } from '../derive/gameReplay'
import {
  battingText, frameAtMoment, frameMs, goingFrom, halfStart, inningsOffered, linesBefore, momentOf, motionMs, pitchesSoFar, pitchingText,
  runnerAt, stepPlay, topNoteStops,
} from '../derive/replayPlayer'

const BAT = { pa: 0, ab: 0, h: 0, doubles: 0, triples: 0, hr: 0, rbi: 0, bb: 0, so: 0, hbp: 0 }
const ARM = { outs: 0, h: 0, hr: 0, bb: 0, so: 0, hbp: 0, pitches: 0 }
/** A frame with only what these functions read. */
const frame = (inning: number, half: Half, done: boolean, more: Partial<ReplayFrame> = {}) => ({
  inning, half, source: { row: 0, pitch: 1, done }, atBat: 0, moves: [], ball: null, hitTo: null, pitch: {}, batting: BAT, pitching: ARM, ...more,
} as unknown as ReplayFrame)

// Two pitches and a play in the top of the 1st, one and one in the bottom, one in the top of the 2nd.
const frames = [
  frame(1, 'top', false), frame(1, 'top', false), frame(1, 'top', true),
  frame(1, 'bottom', false, { atBat: 1 }), frame(1, 'bottom', true, { atBat: 1 }),
  frame(2, 'top', true, { atBat: 2 }),
]

describe('moving through a replay', () => {
  it('steps to finished plays and stops at the ends', () => {
    expect([0, 2, 4, 5].map(i => stepPlay(frames, i, 1))).toEqual([2, 4, 5, 5])
    expect([5, 4, 3, 2].map(i => stepPlay(frames, i, -1))).toEqual([4, 2, 2, 0])
  })

  it('goes to the start of a half, or the end when it was not played', () => {
    expect(halfStart(frames, 1, 'bottom')).toBe(3)
    expect(halfStart(frames, 7, 'bottom')).toBe(5)
  })

  it('stops once on each frame a top note lands on, and never for one that is not shown', () => {
    const note = (from: number, until: number | null, feed: boolean): ReplayNote => ({ note: { feed } as LiveNote, from, until })
    expect(topNoteStops({ notes: [note(4, null, true), note(2, null, true), note(2, 4, true), note(3, null, false), note(5, 5, true)] })).toEqual([2, 4])
  })

  it('offers an extra inning only once the game is in it', () => {
    expect(inningsOffered(3)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(inningsOffered(8)).toHaveLength(8)
  })
})

describe('the address of a moment', () => {
  it('comes back to every frame', () => {
    expect(frames.map((_, i) => momentOf(frames, i))).toEqual(['t1', 't1.2', 't1.3', 'b1', 'b1.2', 't2'])
    frames.forEach((_, i) => expect(frameAtMoment(frames, momentOf(frames, i))).toBe(i))
  })

  it('stays inside its half, and starts the game over on anything else', () => {
    expect(frameAtMoment(frames, 'b1.99')).toBe(4)
    expect(['', null, 'x7', 'b', 'b1.x'].map(m => frameAtMoment(frames, m))).toEqual([0, 0, 0, 0, 0])
  })
})

describe('pace', () => {
  it('is two seconds a pitch, longer for a play and longer again for a note', () => {
    const pitch = frames[0], play = frame(1, 'top', true, { hitTo: 'CF' })
    expect(frameMs(pitch, false)).toBe(2000)
    expect(frameMs(play, false)).toBeGreaterThan(motionMs(play))
    expect(frameMs(play, true)).toBeGreaterThan(frameMs(play, false))
  })
})

describe('the at-bat', () => {
  it('has only the pitches thrown so far', () => {
    expect(pitchesSoFar(frames, 1)).toEqual(frames.slice(0, 2))
    expect(pitchesSoFar(frames, 3)).toEqual([frames[3]])
  })

  it('has none of the last batter\'s for a runner put out before the first pitch', () => {
    const f = [
      frame(1, 'top', true, { atBat: 4, batter: 'a', result: 'single' }),
      frame(1, 'top', true, { atBat: 4, batter: 'b', pitch: null, result: null }),
    ]
    expect(pitchesSoFar(f, 0)).toEqual([f[0]])
    expect(pitchesSoFar(f, 1)).toEqual([])
  })

  it('holds the lines from before a play that is still in the air', () => {
    const f = [
      frame(1, 'top', true, { batter: 'a', pitcher: 'p', batting: { ...BAT, h: 1 }, pitching: { ...ARM, pitches: 1 } }),
      frame(1, 'top', true, { batter: 'b', pitcher: 'p', pitching: { ...ARM, pitches: 2 } }),
    ]
    expect(linesBefore(f, 1)).toEqual({ batting: null, pitching: { ...ARM, pitches: 1 } })
  })

  it('writes the lines', () => {
    expect(battingText({ ...BAT, h: 2, ab: 4, hr: 1, rbi: 5, so: 2 })).toBe('2-4, HR, 5 RBI, 2 K')
    expect(battingText(null)).toBe('0-0')
    expect(pitchingText({ ...ARM, outs: 7, h: 3, bb: 1, so: 4, pitches: 38 })).toBe('2.1 IP, 3 H, 1 BB, 4 K, 38 pitches')
  })
})

describe('the base paths', () => {
  it('goes by way of second, not across the infield', () => {
    const second = runnerAt({ from: 1, to: 3 }, 0.5)
    expect([Math.round(second.x), Math.round(second.y)]).toEqual([0, 127])
    expect(runnerAt({ from: 0, to: 4 }, 1)).toEqual({ x: 0, y: 0 })
  })
})

describe('a runner going on the pitch', () => {
  it('is named only when there is one runner it can be', () => {
    expect(goingFrom({ going: true }, { 1: 'r', 2: null, 3: null })).toEqual({ runner: 'r', from: 1 })
    expect(goingFrom({ going: true }, { 1: 'r', 2: null, 3: 's' })).toBeNull()
    expect(goingFrom({}, { 1: 'r', 2: null, 3: null })).toBeNull()
  })

  it('goes on from where they had got to', () => {
    expect(runnerAt({ from: 1, to: 2 }, 0, 0.5)).toEqual(runnerAt({ from: 1, to: 2 }, 0.5))
    expect(runnerAt({ from: 1, to: 2 }, 1, 0.5)).toEqual(runnerAt({ from: 1, to: 2 }, 1))
  })
})
