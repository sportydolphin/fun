import type { ReplayFrame } from './gameReplay'
import { PITCH_MS, isFarThrow, motionMs, runSeconds } from './replayPlayer'

/**
 * A replay run by the league's broadcast instead of a timer: TrackMan stamps every pitch, so one wall
 * clock time, the video's second zero, puts every pitch on the video.
 *
 * ONE ZERO HOLDS ONLY UNTIL THE STREAM DROPS FOOTAGE. From there the picture runs ahead of the clock by
 * what was lost, so each loss is a `drop`: the last pitch before it and its seconds. Nothing announces
 * one (Aug 13's and Sep 3's are in no RetroWPBL comment, Aug 20's add up to minutes by the 7th), so a
 * game is listed here only once pitches from its first inning to its last have been watched against it.
 */
export interface Drop { after: string; seconds: number }
export interface Broadcast { videoId: string; zero: string; drops?: readonly Drop[] }

export const BROADCASTS: Readonly<Record<string, Broadcast>> = {
  // Aug 13, 2026, BOS at NY. Eighteen pitches from the 1st to the last watched on Dec 21, 2026. The stream
  // lost 17 seconds between Kim's double and Padgham's first pitch in the top of the 5th, a pitching change.
  'c1f9d46f-15aa-4f13-9635-d198008da25d': {
    videoId: 'NpTym9nsz9g', zero: '2026-08-13T23:29:05Z',
    drops: [{ after: '2026-08-14T01:15:39.643Z', seconds: 17.4 }],
  },
  // Aug 30, 2026, NY at SF. Ten pitches from the 1st to the last watched on Dec 21, 2026, each at its
  // release within about half a second.
  '42a5249c-0307-46e4-8783-214a67988e14': { videoId: 'YRwE1iA0Bx8', zero: '2026-08-30T23:29:56.9Z' },
  // Sep 3, 2026, NY at LA. Fifteen pitches from the 1st to the last watched on Dec 21, 2026. The stream lost
  // six seconds between Foxx's walk and Baird's first pitch in the bottom of the 7th.
  'eb72bb20-20ca-41f1-91cf-07e2a54f99ff': {
    videoId: 'iXd2c9-Ll7k', zero: '2026-09-03T23:29:59.2Z',
    drops: [{ after: '2026-09-04T02:43:13.907Z', seconds: 6 }],
  },
}

/** Where a frame falls on the video, in seconds: when its pitch is thrown, and when what came of it
 *  may be shown. */
export interface FrameClock { start: number; settled: number }

/** The umpire's call, after the release. */
const CALL_S = 1
/** A ball in play or a runner: long enough that the score never beats the picture to it. */
const PLAY_S = 6
/** The field's own ms in a second of a play with a throw in from the outfield: on Aug 13, 2026 a runner
 *  was tagged at home, right fielder to first to catcher, 9.7 seconds after the pitch was let go. */
const FAR_MS_A_SECOND = 350
/** A frame no pitch was thrown on (a substitution, a steal). */
const UNTIMED_S = 2
/** A runner who went on the pitch, from the call: at the base about 3.5 seconds after the release, rounded up. */
const STEAL_S = 4
/** Video before a pitch when the reader jumps to it. */
const LEAD_S = 2.5

const lasts = (f: ReplayFrame): number => {
  if (!f.pitch) return motionMs(f) / 1000
  if (motionMs(f) <= PITCH_MS) return CALL_S
  const hit = f.ball != null || f.hitTo != null || f.path != null
  return Math.max(PLAY_S, (f.ball?.hang ?? 0) + 3, ...(hit ? f.moves.map(m => runSeconds(m, f)) : []),
    hit && isFarThrow(f) ? motionMs(f) / FAR_MS_A_SECOND : 0)
}

/**
 * Every frame's place on the video.
 *
 * A FRAME WITH NO TIME OF ITS OWN goes just before the next pitch, the latest it can have happened:
 * shown late it is behind the picture, and shown early it would give the play away. The one exception is a
 * play on a pitch a runner was going on, which happened on that pitch.
 */
export function frameClocks(frames: readonly ReplayFrame[], { zero, drops = [] }: Pick<Broadcast, 'zero' | 'drops'>): FrameClock[] {
  const t0 = Date.parse(zero)
  const second = (at: string) => {
    const t = Date.parse(at)
    return (t - t0) / 1000 - drops.reduce((lost, d) => (t > Date.parse(d.after) ? lost + d.seconds : lost), 0)
  }
  const out: FrameClock[] = []
  for (let i = 0; i < frames.length;) {
    const prev = out[i - 1]
    let j = i
    while (j < frames.length && frames[j].at == null) j++
    const next = j < frames.length ? Math.max(prev?.start ?? 0, second(frames[j].at!)) : null
    if (prev && i < j && frames[i].moves.length && frames[i - 1].going && !frames[i - 1].source?.done) {
      out.push({ start: prev.settled, settled: Math.min(prev.settled + STEAL_S, next ?? Infinity) })
      i++
      continue
    }
    const n = j - i
    // Squeezed where the next pitch leaves them less than their two seconds each.
    const from = next == null ? prev?.settled ?? 0 : Math.max(Math.min(prev?.settled ?? 0, next), next - n * UNTIMED_S)
    const each = next == null ? UNTIMED_S : n ? (next - from) / n : 0
    for (let k = 0; k < n; k++) {
      const start = from + k * each
      out.push({ start, settled: start + Math.min(each, lasts(frames[i + k])) })
    }
    if (next != null) out.push({ start: next, settled: next + lasts(frames[j]) })
    i = j + 1
  }
  // A frame is over by the time the next begins, whatever it was given.
  return out.map((c, i) => (out[i + 1] ? { ...c, settled: Math.min(c.settled, Math.max(c.start, out[i + 1].start)) } : c))
}

/** What the replay shows at a second of the video. */
export function frameAtSecond(clocks: readonly FrameClock[], frames: readonly ReplayFrame[], second: number): { frame: number; stage: 0 | 1 | 2 } {
  let lo = 0, hi = clocks.length - 1
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (clocks[mid].start <= second) lo = mid
    else hi = mid - 1
  }
  const c = clocks[lo]
  if (!c) return { frame: 0, stage: 2 }
  if (second >= c.settled) return { frame: lo, stage: 2 }
  // The pitch takes the share of the motion it has on the field's own clock (ReplayField).
  const motion = motionMs(frames[lo])
  const thrown = frames[lo].pitch && motion ? (c.settled - c.start) * PITCH_MS / motion : 0
  return { frame: lo, stage: second >= c.start + thrown ? 1 : 0 }
}

/** Where to start the video to see a frame happen. The first has nothing before it to show. */
export const cueFor = (clocks: readonly FrameClock[], frame: number): number =>
  Math.max(0, (clocks[frame]?.start ?? 0) - (frame > 0 ? LEAD_S : 0))

/** How much faster than its timed pace the field must move to end with the picture. */
export function motionRate(f: ReplayFrame | undefined, c: FrameClock | undefined): number {
  const seconds = c ? c.settled - c.start : 0
  return f && seconds > 0 && motionMs(f) > 0 ? motionMs(f) / 1000 / seconds : 1
}
