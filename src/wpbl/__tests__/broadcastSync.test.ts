import { describe, expect, it } from 'vitest'
import { BROADCASTS, cueFor, frameAtSecond, frameClocks, motionRate } from '../derive/broadcastSync'
import type { ReplayFrame } from '../derive/gameReplay'
import { motionMs } from '../derive/replayPlayer'
import { WPBL_REPLAYS } from '../routes'

const ZERO = '2026-08-30T23:00:00Z'
const at = (s: number) => new Date(Date.parse(ZERO) + s * 1000).toISOString()
const pitch = (s: number, more: Partial<ReplayFrame> = {}) => ({ at: at(s), pitch: {}, ball: null, hitTo: null, moves: [], ...more } as unknown as ReplayFrame)
const other = () => ({ at: null, pitch: null, ball: null, hitTo: null, moves: [] } as unknown as ReplayFrame)
const inPlay = (s: number, hang: number) => pitch(s, { ball: { x: 0, y: 300, hang } as unknown as ReplayFrame['ball'] })

describe('a replay on the broadcast', () => {
  // The league has not said the site may show the games it blocks in the US.
  it('runs no public replay off a video file', () => {
    for (const { gameId } of Object.values(WPBL_REPLAYS)) expect(BROADCASTS[gameId].source).toHaveProperty('videoId')
  })

  it('puts a pitch at its own second and its result after it', () => {
    const [ball, slam] = frameClocks([pitch(100), inPlay(120, 5)], { zero: ZERO })
    expect(ball).toEqual({ start: 100, settled: 101 })
    expect(slam).toEqual({ start: 120, settled: 128 })
  })

  it('puts a frame with no time just before the next pitch, never sooner', () => {
    const c = frameClocks([pitch(100), other(), other(), pitch(160)], { zero: ZERO })
    expect(c.map(x => x.start)).toEqual([100, 156, 158, 160])
  })

  it('gives a pitch stamped hours late no time of its own', () => {
    const c = frameClocks([pitch(100), pitch(21600), pitch(43200), pitch(160), pitch(180)], { zero: ZERO })
    expect(c.map(x => x.start)).toEqual([100, 156, 158, 160, 180])
  })

  it('keeps a pitch lost in a hole off the pitch before it', () => {
    const c = frameClocks([pitch(100), pitch(120), pitch(140)], { zero: ZERO, drops: [{ after: at(100), seconds: 25 }], skip: [at(120)] })
    expect(c.map(x => x.start)).toEqual([100, 113, 115])
  })

  it('squeezes them where the next pitch is close', () => {
    const c = frameClocks([pitch(100), other(), other(), pitch(103)], { zero: ZERO })
    expect(c.map(x => x.start)).toEqual([100, 101, 102, 103])
  })

  it('follows the last pitch with what is left', () => {
    expect(frameClocks([pitch(100), other()], { zero: ZERO })[1].start).toBe(101)
  })

  it('ends a play when the next pitch is thrown, and never runs backward', () => {
    const c = frameClocks([inPlay(100, 4), pitch(103), pitch(102)], { zero: ZERO })
    expect(c[0].settled).toBe(103)
    expect(c[2].start).toBe(103)
  })

  it('moves every pitch after a drop up by what the stream lost', () => {
    const drops = [{ after: at(100), seconds: 6 }, { after: at(200), seconds: 2 }]
    const c = frameClocks([pitch(50), pitch(100), pitch(130), pitch(200), pitch(230)], { zero: ZERO, drops })
    expect(c.map(x => x.start)).toEqual([50, 100, 124, 194, 222])
  })

  it('reads a second back as a frame and how far it has got', () => {
    const frames = [pitch(100), inPlay(120, 4)], c = frameClocks(frames, { zero: ZERO })
    expect(frameAtSecond(c, frames, 50)).toEqual({ frame: 0, stage: 0 })
    expect(frameAtSecond(c, frames, 110)).toEqual({ frame: 0, stage: 2 })
    expect(frameAtSecond(c, frames, 120.2)).toEqual({ frame: 1, stage: 0 })
    expect(frameAtSecond(c, frames, 123)).toEqual({ frame: 1, stage: 1 })
    expect(frameAtSecond(c, frames, 5000)).toEqual({ frame: 1, stage: 2 })
  })

  it('cues ahead of a pitch and moves the field at the picture\'s pace', () => {
    const frames = [pitch(100), inPlay(120, 4)], c = frameClocks(frames, { zero: ZERO })
    expect(cueFor(c, 1)).toBe(117.5)
    expect(motionMs(frames[1]) / motionRate(frames[1], c[1])).toBeCloseTo(7000)
  })

  // Each against the second it happened on the broadcast of Aug 13, 2026, counted from the release.
  it('settles a play no sooner than the picture does', () => {
    const run = (from: number, to: number | null) => ({ runner: `r${from}`, from, to, out: to == null, outAt: null, cause: null })
    const ends = (hang: number, moves: object[], play: object | null = null) => {
      const [c] = frameClocks([pitch(0, { ball: { x: 0, y: 200, hang } as unknown as ReplayFrame['ball'], moves: moves as ReplayFrame['moves'], play: play as ReplayFrame['play'] })], { zero: ZERO })
      return c.settled
    }
    const leg = (by: string, taker: string) => ({ by, taker, from: { x: 0, y: 0 }, to: { x: 0, y: 0 } })
    // Dumais from second on a single; the runner from first on a double; Lee home after a catch.
    expect(ends(2.7, [run(0, 1), run(2, 4)])).toBeGreaterThanOrEqual(7)
    expect(ends(3.2, [run(0, 2), run(1, 4)])).toBeGreaterThanOrEqual(10.5)
    expect(ends(4.4, [run(0, null), run(3, 4)], { fielder: 'LF', ball: null, legs: [], outs: {} })).toBeGreaterThanOrEqual(9)
    // Benites tagged at home, right fielder to first to catcher.
    expect(ends(3, [run(0, 1), run(2, null)], { fielder: 'RF', ball: null, legs: [leg('RF', '1B'), leg('1B', 'C')], outs: {} })).toBeGreaterThanOrEqual(9.7)
    // A home run is over when it lands, and an infield out keeps its six seconds.
    expect(ends(5, [run(0, 4), run(1, 4)])).toBe(8)
    expect(ends(0.8, [run(0, null)], { fielder: 'SS', ball: null, legs: [leg('SS', '1B')], outs: {} })).toBe(6)
  })
})
