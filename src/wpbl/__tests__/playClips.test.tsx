import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clipFor, type VideoMark } from '../derive/playClips'

/** YouTube's player, whose clock the test sets. */
const yt = { time: 0, seeks: [] as number[], paused: 0, made: 0, state: (_: number) => {} }
class FakePlayer {
  constructor(_: HTMLElement, o: { playerVars: { start: number }; events: { onReady: () => void; onStateChange: (e: { data: number }) => void } }) {
    yt.made++
    yt.time = o.playerVars.start
    yt.state = data => o.events.onStateChange({ data })
    setTimeout(() => { o.events.onReady(); yt.state(1) }, 0)
  }
  playVideo() { yt.state(1) }
  pauseVideo() { yt.paused++; yt.state(2) }
  seekTo(s: number) { yt.time = s; yt.seeks.push(s) }
  getCurrentTime() { return yt.time }
  getIframe() { return document.createElement('iframe') }
  destroy() {}
}
vi.mock('../watch/youtubeApi', async orig => ({ ...await orig<object>(), loadApi: () => Promise.resolve({ Player: FakePlayer }) }))
vi.mock('../../lib/admin', () => ({ useIsAdmin: () => true }))

const { PlayClipLightbox } = await import('../gameDetail/PlayClips')

const FIRST: VideoMark = { seq: 3, batter: 'a', pitches: 'BFP', at: [100, 120, 145], end: 153 }
const SECOND: VideoMark = { seq: 5, batter: 'b', pitches: 'KB', at: [null, 200], end: 206 }
const clips = { videoId: 'v', marks: new Map([[3, FIRST], [5, SECOND]]) }
const tick = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const button = (name: string | RegExp) => screen.getByRole('button', { name })

describe('clipFor', () => {
  it('cuts the result, the at-bat and one pitch', () => {
    expect(clipFor(FIRST, 'play')).toEqual({ start: 142.5, end: 153 })
    expect(clipFor(FIRST, 'atBat')).toEqual({ start: 97.5, end: 153 })
    expect(clipFor(FIRST, 1)).toEqual({ start: 97.5, end: 104 })
    expect(clipFor(FIRST, 3)).toEqual(clipFor(FIRST, 'play'))
  })
  it('has no clip of a pitch the radar did not time', () => {
    expect(clipFor(SECOND, 1)).toBeNull()
    expect(clipFor(SECOND, 'atBat')).toEqual({ start: 197.5, end: 206 })
  })
})

describe('a play on the broadcast', () => {
  beforeEach(() => { vi.useFakeTimers(); Object.assign(yt, { time: 0, seeks: [], paused: 0, made: 0 }) })
  const open = async (onSequence = vi.fn()) => {
    const at = (sequence: number) => <PlayClipLightbox clips={clips} sequence={sequence} heading="Leblanc homered" situation="Bottom 7th" onSequence={onSequence} onClose={() => {}} />
    const view = render(at(3))
    await tick(1)
    return { onSequence, show: (s: number) => { view.rerender(at(s)) } }
  }

  it('starts at the pitch, stops at the end, and starts over from its own play button', async () => {
    await open()
    expect(yt.time).toBe(142)
    yt.time = 152
    await tick(200)
    expect(yt.paused).toBe(0)
    yt.time = 153.1
    await tick(200)
    expect(yt.paused).toBe(1)
    act(() => yt.state(1))
    expect(yt.time).toBe(142.5)
  })

  it('leaves a reader who dragged past the end alone', async () => {
    await open()
    yt.time = 400
    await tick(300)
    expect(yt.paused).toBe(0)
  })

  it('goes to a pitch, the at-bat and the next play in the one player', async () => {
    const { onSequence, show } = await open()
    fireEvent.click(button('Pitch 2: Foul'))
    expect(yt.seeks[yt.seeks.length - 1]).toBe(117.5)
    fireEvent.click(button('At-bat'))
    expect(yt.seeks[yt.seeks.length - 1]).toBe(97.5)
    fireEvent.click(button('Next play'))
    expect(onSequence).toHaveBeenCalledWith(5)
    show(5)
    expect(yt.seeks[yt.seeks.length - 1]).toBe(197.5)
    expect((button('Pitch 1: Called strike') as HTMLButtonElement).disabled).toBe(true)
    expect((button('Next play') as HTMLButtonElement).disabled).toBe(true)
    expect(yt.made).toBe(1)
  })
})
