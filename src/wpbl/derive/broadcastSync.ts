import type { ReplayFrame } from './gameReplay'
import { PITCH_MS, isFarThrow, motionMs, runSeconds } from './replayPlayer'

/**
 * A replay run by the league's broadcast instead of a timer: TrackMan stamps every pitch, so one wall
 * clock time, the video's second zero, puts every pitch on the video.
 *
 * ONE ZERO HOLDS ONLY UNTIL THE STREAM DROPS FOOTAGE. From there the picture runs ahead of the clock by
 * what was lost, so each loss is a `drop`: the last pitch before it and its seconds. Nothing announces
 * one (most are in no RetroWPBL comment), so a game is listed here only once pitches from its first inning
 * to its last have been watched against it.
 *
 * A THROW WHOSE CLIP WOULD SHOW SOMETHING ELSE is in `skip`, by its time: a pitch inside a loss, which a drop
 * alone would put on the seconds beside the hole, or a warmup the pitch links take for a pitch.
 */
export interface Drop { after: string; seconds: number }
export interface Broadcast { videoId: string; zero: string; drops?: readonly Drop[]; skip?: readonly string[] }

export const BROADCASTS: Readonly<Record<string, Broadcast>> = {
  // Aug 2, 2026, SF at BOS. About seventy pitches from the 1st to the last watched on Dec 23, 2026. Four
  // losses: 1.7 seconds before Kaplan's double and 29.5 after it in the top of the 2nd, 16.4 between the
  // halves of the 3rd, and 16 in the bottom of the 6th, which took Robinson's groundout with it (RetroWPBL: "Play missing from video").
  '314779fa-bb88-4dec-be6c-3ebc70be977f': {
    videoId: 'Ui6CDW94U5w', zero: '2026-08-02T23:29:59.3Z',
    drops: [
      { after: '2026-08-03T00:06:44.346Z', seconds: 1.7 },
      { after: '2026-08-03T00:07:16.583Z', seconds: 29.5 },
      { after: '2026-08-03T00:51:59.728Z', seconds: 16.4 },
      { after: '2026-08-03T02:02:33.288Z', seconds: 16 },
    ],
    skip: [
      '2026-08-03T02:02:52.673Z', // Robinson's groundout, in the loss.
      // Dumais's warmups, which link-wpbl-pitches pairs with Jorge's and Kaplan's at-bats two minutes later, and
      // three more throws it takes for logged pitches.
      '2026-08-03T00:46:32.503Z', '2026-08-03T00:46:41.346Z', '2026-08-03T00:46:50.488Z', '2026-08-03T00:47:00.419Z',
      '2026-08-03T00:47:09.060Z', '2026-08-03T00:47:17.869Z', '2026-08-03T00:47:28.756Z', '2026-08-03T00:47:39.109Z',
      '2026-08-03T00:47:49.802Z', '2026-08-03T00:17:50.848Z', '2026-08-03T01:15:57.228Z', '2026-08-03T01:20:35.366Z',
    ],
  },
  // Aug 6, 2026, NY at SF. About twenty pitches from the 1st to the last watched on Dec 23, 2026. Two losses
  // in the top of the 6th: 18.8 seconds after Yonetani was hit, and 16 after the first pitch to Benites, just
  // before the home run.
  'c71418d4-d90a-486c-846f-6ab11b889034': {
    videoId: 'CtYX0oX0Mfc', zero: '2026-08-06T23:30:01.8Z',
    drops: [
      { after: '2026-08-07T01:55:14.247Z', seconds: 18.8 },
      { after: '2026-08-07T01:55:49.982Z', seconds: 16 },
    ],
  },
  // Aug 9, 2026, NY at BOS. About fifteen pitches from the 1st to the last watched on Dec 23, 2026. The stream
  // lost 10 seconds in the top of the 5th with Studer's fly ball in them; only the replay of it was shown.
  'ff507468-927d-4616-858b-48a2326eb722': {
    videoId: 'phHRzd2uw4w', zero: '2026-08-09T23:30:00.8Z',
    drops: [{ after: '2026-08-10T01:06:50.487Z', seconds: 10.2 }],
    skip: ['2026-08-10T01:07:03.521Z'],
  },
  // Aug 13, 2026, BOS at NY. Eighteen pitches from the 1st to the last watched on Dec 21, 2026. The stream
  // lost 17 seconds between Kim's double and Padgham's first pitch in the top of the 5th, a pitching change.
  'c1f9d46f-15aa-4f13-9635-d198008da25d': {
    videoId: 'NpTym9nsz9g', zero: '2026-08-13T23:29:05Z',
    drops: [{ after: '2026-08-14T01:15:39.642Z', seconds: 17.4 }],
  },
  // Aug 16, 2026, BOS at NY. About a dozen pitches from the 1st to the last watched on Dec 23, 2026. The stream
  // lost 20.5 seconds after the first pitch to De Leija in the top of the 3rd, in a five-minute stoppage.
  '6b29774b-77a2-4eb2-9783-8ac6597392f3': {
    videoId: 'st6RrAHIFOw', zero: '2026-08-16T23:30:01Z',
    drops: [{ after: '2026-08-17T00:25:20.339Z', seconds: 20.5 }],
  },
  // Aug 20, 2026, NY at BOS. Eighty pitches from the 1st to the last watched on Dec 23, 2026, all on one zero:
  // the video is shorter than its published times, but nothing was lost between the first pitch and the last.
  '5e8d6ef8-0bcc-4976-82b0-7e1ee303348d': { videoId: 'YazUJQbyaH4', zero: '2026-08-20T23:30:01.6Z' },
  // Aug 23, 2026, LA at BOS. Seven pitches from the 1st to the last watched on Dec 23, 2026, nothing lost.
  '8d40b5fb-1db6-4db8-8b29-26c1299565f0': { videoId: 'jsxdrJ7l1D4', zero: '2026-08-23T23:29:59.2Z' },
  // Aug 27, 2026, LA at NY. Six pitches from the 1st to the last watched on Dec 23, 2026, nothing lost.
  '0158d1a6-1af9-41b5-8ea0-4400dbaaa928': { videoId: 'q17FjOuHtGU', zero: '2026-08-27T23:30:00.2Z' },
  // Aug 30, 2026, NY at SF. Ten pitches from the 1st to the last watched on Dec 21, 2026, each at its
  // release within about half a second.
  '42a5249c-0307-46e4-8783-214a67988e14': { videoId: 'YRwE1iA0Bx8', zero: '2026-08-30T23:29:56.9Z' },
  // Sep 3, 2026, NY at LA. Fifteen pitches from the 1st to the last watched on Dec 21, 2026. The stream lost
  // six seconds between Foxx's walk and Baird's first pitch in the bottom of the 7th.
  'eb72bb20-20ca-41f1-91cf-07e2a54f99ff': {
    videoId: 'iXd2c9-Ll7k', zero: '2026-09-03T23:29:59.2Z',
    drops: [{ after: '2026-09-04T02:43:13.907Z', seconds: 6 }],
  },
  // Sep 6, 2026, BOS at SF. Five pitches from the 1st to the last watched on Dec 23, 2026, nothing lost.
  '0df90dc7-bbaa-401e-85c2-47d84b187db7': { videoId: 'by2DdglHfYk', zero: '2026-09-06T23:29:59.8Z' },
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
