import { describe, expect, it } from 'vitest'
import { cueFor, frameAtSecond, frameClocks, motionRate } from '../derive/broadcastSync'
import type { ReplayFrame } from '../derive/gameReplay'
import { motionMs } from '../derive/replayPlayer'

const ZERO = '2026-08-30T23:00:00Z'
const at = (s: number) => new Date(Date.parse(ZERO) + s * 1000).toISOString()
const pitch = (s: number, more: Partial<ReplayFrame> = {}) => ({ at: at(s), pitch: {}, ball: null, hitTo: null, moves: [], ...more } as unknown as ReplayFrame)
const other = () => ({ at: null, pitch: null, ball: null, hitTo: null, moves: [] } as unknown as ReplayFrame)
const inPlay = (s: number, hang: number) => pitch(s, { ball: { x: 0, y: 300, hang } as unknown as ReplayFrame['ball'] })

describe('a replay on the broadcast', () => {
  it('puts a pitch at its own second and its result after it', () => {
    const [ball, slam] = frameClocks([pitch(100), inPlay(120, 5)], ZERO)
    expect(ball).toEqual({ start: 100, settled: 101 })
    expect(slam).toEqual({ start: 120, settled: 128 })
  })

  it('puts a frame with no time just before the next pitch, never sooner', () => {
    const c = frameClocks([pitch(100), other(), other(), pitch(160)], ZERO)
    expect(c.map(x => x.start)).toEqual([100, 156, 158, 160])
  })

  it('squeezes them where the next pitch is close', () => {
    const c = frameClocks([pitch(100), other(), other(), pitch(103)], ZERO)
    expect(c.map(x => x.start)).toEqual([100, 101, 102, 103])
  })

  it('follows the last pitch with what is left', () => {
    expect(frameClocks([pitch(100), other()], ZERO)[1].start).toBe(101)
  })

  it('ends a play when the next pitch is thrown, and never runs backward', () => {
    const c = frameClocks([inPlay(100, 4), pitch(103), pitch(102)], ZERO)
    expect(c[0].settled).toBe(103)
    expect(c[2].start).toBe(103)
  })

  it('reads a second back as a frame and how far it has got', () => {
    const frames = [pitch(100), inPlay(120, 4)], c = frameClocks(frames, ZERO)
    expect(frameAtSecond(c, frames, 50)).toEqual({ frame: 0, stage: 0 })
    expect(frameAtSecond(c, frames, 110)).toEqual({ frame: 0, stage: 2 })
    expect(frameAtSecond(c, frames, 120.2)).toEqual({ frame: 1, stage: 0 })
    expect(frameAtSecond(c, frames, 123)).toEqual({ frame: 1, stage: 1 })
    expect(frameAtSecond(c, frames, 5000)).toEqual({ frame: 1, stage: 2 })
  })

  it('cues ahead of a pitch and moves the field at the picture\'s pace', () => {
    const frames = [pitch(100), inPlay(120, 4)], c = frameClocks(frames, ZERO)
    expect(cueFor(c, 1)).toBe(117.5)
    expect(motionMs(frames[1]) / motionRate(frames[1], c[1])).toBeCloseTo(7000)
  })
})
