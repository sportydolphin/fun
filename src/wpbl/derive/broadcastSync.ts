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
 * alone would put on the seconds beside the hole.
 */
export interface Drop { after: string; seconds: number }
export interface Broadcast {
  /** YouTube's id, or the address of a video file for a game YouTube blocks in the US. */
  source: { videoId: string } | { file: string }
  zero: string; drops?: readonly Drop[]; skip?: readonly string[]
}

/**
 * The 29 games blocked in the US, from archive.org's copy of the season. Each file is as long as YouTube's to
 * the second, so a time found on one holds on the other. Sep 14 is the exception: YouTube's was cut by 29 minutes.
 *
 * TIMED ON DEC 28, 2026 from the picture itself: every tracked pitch against the pitcher's delivery on the
 * video, which puts nearly all of a game within a tenth of a second and shows each loss as a step. Then the count
 * on the screen was read against the log across each game and on both sides of each loss.
 *
 * FOR THE OWNER ONLY. The league has not said the site may show them, so no public replay may use one
 * (broadcastSync.test.ts).
 */
const archived = (name: string) => ({ file: `https://archive.org/download/WPBL-2026-season/${encodeURIComponent(name)}.mp4` })

export const BROADCASTS: Readonly<Record<string, Broadcast>> = {
  // Aug 1, 2026, LA at NY, archive.org's file. Eight losses from 15 to 45 seconds, with one pitch in the 4th
  // and one in the 7th gone.
  '280e43eb-0038-4150-9e5d-a22ce4f42653': {
    source: archived('[2026.08.01] Los Angeles Queens @ New York Heights'), zero: '2026-08-01T23:11:15.1Z',
    drops: [
      { after: '2026-08-01T23:54:17.318Z', seconds: 31 },
      { after: '2026-08-02T00:03:39.619Z', seconds: 45.4 },
      { after: '2026-08-02T00:33:11.758Z', seconds: 15.6 },
      { after: '2026-08-02T00:53:44.806Z', seconds: 15.8 },
      { after: '2026-08-02T00:57:24.808Z', seconds: 16.1 },
      { after: '2026-08-02T01:40:07.317Z', seconds: 16.3 },
      { after: '2026-08-02T02:02:31.999Z', seconds: 15.5 },
      { after: '2026-08-02T02:13:10.443Z', seconds: 16 },
    ],
    skip: ['2026-08-02T00:57:42.047Z', '2026-08-02T02:03:01.263Z'],
  },
  // Aug 2, 2026, SF at BOS. About seventy pitches from the 1st to the last watched on Dec 23, 2026. Four
  // losses: 1.7 seconds before Kaplan's double and 29.5 after it in the top of the 2nd, 16.4 between the
  // halves of the 3rd, and 16 in the bottom of the 6th, which took Robinson's groundout with it (RetroWPBL: "Play missing from video").
  '314779fa-bb88-4dec-be6c-3ebc70be977f': {
    source: { videoId: 'Ui6CDW94U5w' }, zero: '2026-08-02T23:29:59.3Z',
    drops: [
      { after: '2026-08-03T00:06:44.346Z', seconds: 1.7 },
      { after: '2026-08-03T00:07:16.583Z', seconds: 29.5 },
      { after: '2026-08-03T00:51:59.728Z', seconds: 16.4 },
      { after: '2026-08-03T02:02:33.288Z', seconds: 16 },
    ],
    skip: ['2026-08-03T02:02:52.673Z'], // Robinson's groundout, in the loss.
  },
  // Aug 5, 2026, BOS at LA, archive.org's file. One loss, after Davis's single in the bottom of the 3rd, with
  // Hondras's hit in it. The radar's times wander this night: about one pitch in four is more than a second off
  // the picture.
  'e385b272-ccdf-4e61-8a12-8169d9888e67': {
    source: archived('[2026.08.05] Boston Hunters @ Los Angeles Queens'), zero: '2026-08-05T23:30:00.2Z',
    drops: [{ after: '2026-08-06T00:34:38.486Z', seconds: 15.1 }],
    skip: ['2026-08-06T00:35:18.875Z'],
  },
  // Aug 6, 2026, NY at SF. About twenty pitches from the 1st to the last watched on Dec 23, 2026. Two losses
  // in the top of the 6th: 18.8 seconds after Yonetani was hit, and 16 after the first pitch to Benites, just
  // before the home run.
  'c71418d4-d90a-486c-846f-6ab11b889034': {
    source: { videoId: 'CtYX0oX0Mfc' }, zero: '2026-08-06T23:30:01.8Z',
    drops: [
      { after: '2026-08-07T01:55:14.247Z', seconds: 18.8 },
      { after: '2026-08-07T01:55:49.982Z', seconds: 16 },
    ],
  },
  // Aug 7, 2026, SF at LA, archive.org's file. Sixteen pitches from the 1st to the last watched on Dec 28, 2026,
  // each let go at the same moment: nothing lost.
  '034d04aa-77de-4eda-9218-80be303b14a6': {
    source: archived('[2026.08.07] San Francisco Firebells @ Los Angeles Queens'), zero: '2026-08-07T23:29:59.5Z',
  },
  // Aug 8, 2026, BOS at NY, archive.org's file. Nothing lost, but half a second of drift from the first pitch
  // to the last, split here. The skipped pitches had no picture.
  '5fbbf550-789c-46bb-88ea-c5fc9fa306b3': {
    source: archived('[2026.08.08] Boston Hunters @ New York Heights'), zero: '2026-08-08T18:00:01.5Z',
    skip: [
      '2026-08-08T18:32:45.869Z', '2026-08-08T18:35:25.907Z', '2026-08-08T18:35:46.777Z', '2026-08-08T18:46:04.869Z',
      '2026-08-08T19:01:48.955Z', '2026-08-08T19:02:09.475Z', '2026-08-08T19:37:30.852Z', '2026-08-08T19:50:17.371Z',
      '2026-08-08T21:01:26.693Z',
    ],
  },
  // Aug 8, 2026, LA at SF, archive.org's file. Nothing lost.
  'dd18f46e-9a39-4b98-ac2d-c7a0c383cf4b': {
    source: archived('[2026.08.08] Los Angeles Queens @ San Francisco Firebells'), zero: '2026-08-08T23:29:59.9Z',
  },
  // Aug 9, 2026, NY at BOS. About fifteen pitches from the 1st to the last watched on Dec 23, 2026. The stream
  // lost 10 seconds in the top of the 5th with Studer's fly ball in them; only the replay of it was shown.
  'ff507468-927d-4616-858b-48a2326eb722': {
    source: { videoId: 'phHRzd2uw4w' }, zero: '2026-08-09T23:30:00.8Z',
    drops: [{ after: '2026-08-10T01:06:50.487Z', seconds: 10.2 }],
    skip: ['2026-08-10T01:07:03.521Z'],
  },
  // Aug 12, 2026, LA at SF, archive.org's file. Nothing lost.
  '5e444ff7-7b3c-4573-8f57-ed8ba3051ba9': {
    source: archived('[2026.08.12] Los Angeles Queens @ San Francisco Firebells'), zero: '2026-08-12T23:30:28.3Z',
  },
  // Aug 13, 2026, BOS at NY. Eighteen pitches from the 1st to the last watched on Dec 21, 2026. The stream
  // lost 17 seconds between Kim's double and Padgham's first pitch in the top of the 5th, a pitching change.
  'c1f9d46f-15aa-4f13-9635-d198008da25d': {
    source: { videoId: 'NpTym9nsz9g' }, zero: '2026-08-13T23:29:05Z',
    drops: [{ after: '2026-08-14T01:15:39.642Z', seconds: 17.4 }],
  },
  // Aug 14, 2026, LA at SF, archive.org's file. Nothing lost.
  '2e6ccacd-0d51-4c22-90f4-aaaa21854e22': {
    source: archived('[2026.08.14] Los Angeles Queens @ San Francisco Firebells'), zero: '2026-08-14T23:30:02.9Z',
  },
  // Aug 15, 2026, SF at NY, archive.org's file. Nothing lost.
  '411d2f37-a42c-401e-afae-a083b77f9c4f': {
    source: archived('[2026.08.15] San Francisco Firebells @ New York Heights'), zero: '2026-08-15T17:59:57.3Z',
  },
  // Aug 15, 2026, LA at BOS, archive.org's file. Nothing lost.
  '8ba15acc-7874-4da5-b0db-b219e93e5b11': {
    source: archived('[2026.08.15] Los Angeles Queens @ Boston Hunters'), zero: '2026-08-15T23:30:00.2Z',
  },
  // Aug 16, 2026, BOS at NY. About a dozen pitches from the 1st to the last watched on Dec 23, 2026. The stream
  // lost 20.5 seconds after the first pitch to De Leija in the top of the 3rd, in a five-minute stoppage.
  '6b29774b-77a2-4eb2-9783-8ac6597392f3': {
    source: { videoId: 'st6RrAHIFOw' }, zero: '2026-08-16T23:30:01Z',
    drops: [{ after: '2026-08-17T00:25:20.339Z', seconds: 20.5 }],
  },
  // Aug 19, 2026, NY at SF, archive.org's file. Nothing lost.
  '8f58026f-ef9c-4005-80b8-d4ade395350e': {
    source: archived('[2026.08.19] New York Heights @ San Francisco Firebells'), zero: '2026-08-19T23:30:01.2Z',
  },
  // Aug 20, 2026, NY at BOS. Eighty pitches from the 1st to the last watched on Dec 23, 2026, all on one zero:
  // the video is shorter than its published times, but nothing was lost between the first pitch and the last.
  '5e8d6ef8-0bcc-4976-82b0-7e1ee303348d': { source: { videoId: 'YazUJQbyaH4' }, zero: '2026-08-20T23:30:01.6Z' },
  // Aug 21, 2026, SF at LA, archive.org's file. Nothing lost.
  '0df01cc1-068e-413f-a2a1-bb19cede722c': {
    source: archived('[2026.08.21] San Francisco Firebells @ Los Angeles Queens'), zero: '2026-08-21T23:30:00.8Z',
  },
  // Aug 22, 2026, SF at BOS, archive.org's file. Two losses in Geldenhuis's at-bat in the bottom of the 4th,
  // with two strikes in the first.
  '1d30dbba-d3e3-453c-81cf-71f0ca1feed9': {
    source: archived('[2026.08.22] San Francisco Firebells @ Boston Hunters'), zero: '2026-08-22T18:00:00.3Z',
    drops: [
      { after: '2026-08-22T19:35:50.348Z', seconds: 27.5 },
      { after: '2026-08-22T19:36:43.692Z', seconds: 15.8 },
    ],
    skip: ['2026-08-22T19:36:10.037Z', '2026-08-22T19:36:27.078Z'],
  },
  // Aug 22, 2026, NY at LA, archive.org's file. Nothing lost.
  '87110038-cdd1-4afc-a837-b2b12559dd27': {
    source: archived('[2026.08.22] New York Heights @ Los Angeles Queens'), zero: '2026-08-22T23:29:59.8Z',
  },
  // Aug 23, 2026, LA at BOS. Seven pitches from the 1st to the last watched on Dec 23, 2026, nothing lost.
  '8d40b5fb-1db6-4db8-8b29-26c1299565f0': { source: { videoId: 'jsxdrJ7l1D4' }, zero: '2026-08-23T23:29:59.2Z' },
  // Aug 26, 2026, BOS at LA, archive.org's file. Nothing lost.
  'cb25e7d5-e72e-4182-9a5f-840ef8b2f47f': {
    source: archived('[2026.08.26] Boston Hunters @ Los Angeles Queens'), zero: '2026-08-26T23:30:00.0Z',
  },
  // Aug 27, 2026, LA at NY. Six pitches from the 1st to the last watched on Dec 23, 2026, nothing lost.
  '0158d1a6-1af9-41b5-8ea0-4400dbaaa928': { source: { videoId: 'q17FjOuHtGU' }, zero: '2026-08-27T23:30:00.2Z' },
  // Aug 28, 2026, BOS at SF, archive.org's file. Two losses: Leguizamon's strikeout in the bottom of the 1st,
  // and the first pitch to Day-Bedard in the 6th.
  'c599bbdd-877f-4664-b2f5-924f484b88ec': {
    source: archived('[2026.08.28] Boston Hunters @ San Francisco Firebells'), zero: '2026-08-28T23:29:58.6Z',
    drops: [
      { after: '2026-08-28T23:51:34.354Z', seconds: 9.9 },
      { after: '2026-08-29T01:50:02.267Z', seconds: 29 },
    ],
    skip: ['2026-08-28T23:51:54.403Z', '2026-08-29T01:50:29.821Z'],
  },
  // Aug 29, 2026, NY at LA, archive.org's file. Nothing lost.
  '6094cbe8-23fc-406b-ada8-5ad3df6ea1a4': {
    source: archived('[2026.08.29] New York Heights @ Los Angeles Queens'), zero: '2026-08-29T23:29:59.1Z',
  },
  // Aug 30, 2026, NY at SF. Ten pitches from the 1st to the last watched on Dec 21, 2026, each at its
  // release within about half a second.
  '42a5249c-0307-46e4-8783-214a67988e14': { source: { videoId: 'YRwE1iA0Bx8' }, zero: '2026-08-30T23:29:56.9Z' },
  // Sep 2, 2026, SF at BOS, archive.org's file. Nothing lost.
  '3a001ce1-f39a-47c7-8a9d-5955988cfc0c': {
    source: archived('[2026.09.02] San Francisco Firebells @ Boston Hunters'), zero: '2026-09-02T23:29:59.7Z',
  },
  // Sep 3, 2026, NY at LA. Fifteen pitches from the 1st to the last watched on Dec 21, 2026. The stream lost
  // six seconds between Foxx's walk and Baird's first pitch in the bottom of the 7th.
  'eb72bb20-20ca-41f1-91cf-07e2a54f99ff': {
    source: { videoId: 'iXd2c9-Ll7k' }, zero: '2026-09-03T23:29:59.2Z',
    drops: [{ after: '2026-09-04T02:43:13.907Z', seconds: 6 }],
  },
  // Sep 4, 2026, SF at NY, archive.org's file. Two losses, neither with a pitch in it: a break in the bottom of
  // the 5th, and between two batters in the 6th.
  '1116d89a-879b-4e8e-8a8b-413f626afd9f': {
    source: archived('[2026.09.04] San Francisco Firebells @ New York Heights'), zero: '2026-09-04T23:30:00.5Z',
    drops: [
      { after: '2026-09-05T01:14:47.572Z', seconds: 6.9 },
      { after: '2026-09-05T01:33:49.436Z', seconds: 6.7 },
    ],
  },
  // Sep 5, 2026, LA at BOS, archive.org's file. Nothing lost.
  '471f23ed-1e89-4a40-8d34-ed07851d9bb5': {
    source: archived('[2026.09.05] Los Angeles Queens @ Boston Hunters'), zero: '2026-09-05T23:29:59.5Z',
  },
  // Sep 6, 2026, BOS at SF. Five pitches from the 1st to the last watched on Dec 23, 2026, nothing lost.
  '0df90dc7-bbaa-401e-85c2-47d84b187db7': { source: { videoId: 'by2DdglHfYk' }, zero: '2026-09-06T23:29:59.8Z' },
  // Sep 9, 2026, BOS at SF, archive.org's file. Nothing lost.
  '0f6e6bda-93fc-47c4-bf6c-6edc3beb8e7d': {
    source: archived('[2026.09.09] Semifinal A - Game 1 \u2014 Boston Hunters @ San Francisco Firebells'), zero: '2026-09-09T22:59:58.4Z',
  },
  // Sep 10, 2026, LA at NY, archive.org's file. The stream began 15 minutes past midnight UTC. One loss, in
  // O'Sullivan's at-bat in the bottom of the 3rd, with a strike in it.
  '16bafb0d-63fa-49e7-b96f-1f0d5f7fa794': {
    source: archived('[2026.09.10] Semifinal B - Game 1 \u2014 Los Angeles Queens @ New York Heights'), zero: '2026-09-11T00:15:05.5Z',
    drops: [{ after: '2026-09-11T01:14:02.631Z', seconds: 19.9 }],
    skip: ['2026-09-11T01:14:22.101Z'],
  },
  // Sep 11, 2026, SF at BOS, archive.org's file. One loss, between two batters in the top of the 5th.
  'e87bc9a5-6e45-468a-8f2f-efff04fe85c7': {
    source: archived('[2026.09.11] Semifinal A - Game 2 \u2014 San Francisco Firebells @ Boston Hunters'), zero: '2026-09-11T22:00:00.0Z',
    drops: [{ after: '2026-09-11T23:38:34.610Z', seconds: 16.3 }],
  },
  // Sep 12, 2026, NY at LA, archive.org's file. Nothing lost.
  '8c87a5aa-6010-4952-a61f-3f86270e03b2': {
    source: archived('[2026.09.12] Semifinal B - Game 2 \u2014 New York Heights @ Los Angeles Queens'), zero: '2026-09-12T22:59:59.1Z',
  },
  // Sep 14, 2026, LA at NY, archive.org's file. The picture failed over and over and five of the failures lost
  // time. The skipped pitches were behind a NO SIGNAL card, color bars or a black screen.
  '422046e3-b520-4513-90a5-bd07dfd7e493': {
    source: archived('[2026.09.14] Semifinal B - Game 3 \u2014 Los Angeles Queens @ New York Heights'), zero: '2026-09-14T22:59:59.7Z',
    drops: [
      { after: '2026-09-14T23:35:11.380Z', seconds: 15.5 },
      { after: '2026-09-14T23:53:35.704Z', seconds: 5 },
      { after: '2026-09-15T00:09:13.042Z', seconds: 1.2 },
      { after: '2026-09-15T00:40:13.944Z', seconds: 0.7 },
      { after: '2026-09-15T01:16:59.924Z', seconds: 2 },
    ],
    skip: [
      '2026-09-14T23:18:42.108Z', '2026-09-14T23:19:04.533Z', '2026-09-14T23:29:10.457Z', '2026-09-14T23:29:21.625Z',
      '2026-09-14T23:30:44.385Z', '2026-09-14T23:30:57.046Z', '2026-09-14T23:31:13.070Z', '2026-09-14T23:31:43.271Z',
      '2026-09-14T23:31:55.035Z', '2026-09-14T23:32:09.474Z', '2026-09-14T23:32:20.681Z', '2026-09-14T23:32:36.758Z',
      '2026-09-14T23:32:52.450Z', '2026-09-14T23:33:31.500Z', '2026-09-14T23:44:59.994Z', '2026-09-14T23:45:14.742Z',
      '2026-09-14T23:45:25.256Z', '2026-09-14T23:45:40.924Z', '2026-09-14T23:46:14.123Z', '2026-09-14T23:50:27.644Z',
      '2026-09-14T23:50:42.115Z', '2026-09-14T23:57:32.069Z', '2026-09-14T23:57:44.518Z', '2026-09-15T00:05:03.626Z',
      '2026-09-15T00:05:19.213Z', '2026-09-15T00:39:03.482Z', '2026-09-15T00:39:21.312Z', '2026-09-15T00:51:20.678Z',
      '2026-09-15T00:51:36.948Z', '2026-09-15T00:54:44.258Z', '2026-09-15T00:55:02.774Z', '2026-09-15T01:00:58.248Z',
      '2026-09-15T01:06:03.311Z', '2026-09-15T01:06:10.875Z', '2026-09-15T01:06:18.779Z', '2026-09-15T01:07:53.813Z',
      '2026-09-15T01:08:07.062Z', '2026-09-15T01:11:25.637Z', '2026-09-15T01:11:52.928Z', '2026-09-15T01:12:56.084Z',
      '2026-09-15T01:13:10.188Z', '2026-09-15T01:13:35.501Z', '2026-09-15T01:13:56.870Z', '2026-09-15T01:18:10.809Z',
      '2026-09-15T01:20:15.527Z', '2026-09-15T01:22:10.469Z', '2026-09-15T01:29:54.620Z', '2026-09-15T01:30:06.526Z',
    ],
  },
  // Sep 16, 2026, LA at SF, archive.org's file. Nothing lost.
  '87820e9a-a448-4f4b-8795-e56c6a19fa76': {
    source: archived('[2026.09.16] Championship - Game 1 \u2014 Los Angeles Queens @ San Francisco Firebells'), zero: '2026-09-16T23:00:01.1Z',
  },
  // Sep 17, 2026, LA at SF, archive.org's file. Nothing lost.
  '5abd9508-b4b1-4f59-b810-4ae78b475696': {
    source: archived('[2026.09.17] Championship - Game 2 \u2014 Los Angeles Queens @ San Francisco Firebells'), zero: '2026-09-17T23:00:00.1Z',
  },
  // Sep 19, 2026, SF at LA, archive.org's file. Four losses, in the bottom of the 3rd twice, the 4th and the
  // 6th, with seven pitches in them.
  'e3f53a0d-6362-4c4c-9ee6-ce3d5d82cdb1': {
    source: archived('[2026.09.19] Championship - Game 3 \u2014 San Francisco Firebells @ Los Angeles Queens'), zero: '2026-09-19T23:00:01.2Z',
    drops: [
      { after: '2026-09-20T00:05:42.341Z', seconds: 34.5 },
      { after: '2026-09-20T00:08:11.590Z', seconds: 35.3 },
      { after: '2026-09-20T00:23:32.046Z', seconds: 11.1 },
      { after: '2026-09-20T00:55:38.955Z', seconds: 13.1 },
    ],
    skip: [
      '2026-09-20T00:06:43.830Z', '2026-09-20T00:06:56.250Z', '2026-09-20T00:08:23.384Z', '2026-09-20T00:08:37.432Z',
      '2026-09-20T00:08:51.845Z', '2026-09-20T00:23:48.525Z', '2026-09-20T00:56:11.701Z',
    ],
  },
  // Sep 20, 2026, SF at LA, archive.org's file. Nothing lost.
  '82d95e53-d73f-43ec-bae0-62e0351ec3b5': {
    source: archived('[2026.09.20] Championship - Game 4 \u2014 San Francisco Firebells @ Los Angeles Queens'), zero: '2026-09-20T18:59:12.6Z',
  },
  // Sep 22, 2026, LA at SF, archive.org's file. One loss, before Kaplan's first pitch in the bottom of the 1st.
  'cfa6c463-ce48-46d3-b46e-f20b0ce5fbef': {
    source: archived('[2026.09.22] Championship - Game 5 \u2014 Los Angeles Queens @ San Francisco Firebells'), zero: '2026-09-22T23:00:29.1Z',
    drops: [{ after: '2026-09-22T23:17:18.385Z', seconds: 10.5 }],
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
/** A pitch stamped this long after a later one was never timed. Three balls of Whitmore's intentional walk on
 *  Sep 19, 2026 carry the next day's hours, and taken as times they held the rest of the game at 6 AM. */
const MISTIMED_S = 3600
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
export function frameClocks(frames: readonly ReplayFrame[], { zero, drops = [], skip = [] }: Pick<Broadcast, 'zero' | 'drops' | 'skip'>): FrameClock[] {
  const t0 = Date.parse(zero)
  const second = (at: string) => {
    const t = Date.parse(at)
    return (t - t0) / 1000 - drops.reduce((lost, d) => (t > Date.parse(d.after) ? lost + d.seconds : lost), 0)
  }
  const times = frames.map(f => (f.at == null ? null : second(f.at)))
  let after = Infinity
  for (let i = times.length - 1; i >= 0; i--) {
    const t = times[i]
    if (t == null) continue
    if (t > after + MISTIMED_S) times[i] = null
    else after = Math.min(after, t)
  }
  // A pitch lost in a hole longer than the wait for it would land on the pitch before the hole and give that
  // one away, so it has no time either.
  const skipped = new Set(skip.map(t => Date.parse(t)))
  let shown = -Infinity
  frames.forEach((f, i) => {
    const t = times[i]
    if (t == null) return
    if (t <= shown && skipped.has(Date.parse(f.at!))) times[i] = null
    else shown = Math.max(shown, t)
  })
  const out: FrameClock[] = []
  for (let i = 0; i < frames.length;) {
    const prev = out[i - 1]
    let j = i
    while (j < frames.length && times[j] == null) j++
    const next = j < frames.length ? Math.max(prev?.start ?? 0, times[j]!) : null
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
