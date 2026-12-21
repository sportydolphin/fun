import type { WpblGamePitch } from '../types'
import { pitchTypeKey, pitchTypeLabel } from '../trackingReadings'

// A game's tracked pitches, laid on the play log by `wpbl_pitch_links`
// (scripts/link-wpbl-pitches.mjs). The link is the only way from a TrackMan row to its play:
// `play_id` names nothing of ours, and counting from the start of an at-bat goes wrong at the
// first pitch the radar caught and the scorer did not (11% of 2026's at-bats).

/** One logged pitch's TrackMan reading. `index` is its 1-based place in the play's
 *  `pitch_sequence`, so the scorer's letter there is always the call. */
export interface LinkedPitch {
  index: number
  /** The feed's type as a reader writes it ("Changeup"), or null for none, Undefined or Other. */
  type: string | null
  speed: number | null
  side: number | null
  height: number | null
  exit: number | null
  launch: number | null
  distance: number | null
  /** When the radar saw it, which is what a video can be lined up with. */
  at: string | null
}

/** Each play's tracked pitches by `sequence`, in pitch order. A play with no linked pitch is absent. */
export function pitchesByPlay(tracking: readonly WpblGamePitch[]): Map<number, LinkedPitch[]> {
  const out = new Map<number, LinkedPitch[]>()
  for (const t of tracking) {
    // `?? null`: a game read into the cache before the link was in the select has no key at all.
    const link = t.link ?? null
    if (!link) continue
    const key = pitchTypeKey(t.pitch_type)
    const list = out.get(link.play_sequence) ?? []
    list.push({
      index: link.pitch_index,
      type: key ? pitchTypeLabel(key) : null,
      speed: t.release_speed ?? null,
      side: t.side ?? null,
      height: t.height ?? null,
      exit: t.exit_speed ?? null,
      launch: t.launch_angle ?? null,
      distance: t.distance ?? null,
      at: t.occurred_at ?? null,
    })
    out.set(link.play_sequence, list)
  }
  for (const list of out.values()) list.sort((a, b) => a.index - b.index)
  return out
}

/** The pitch a play's ball in play came off, when the radar measured the ball: the last letter of
 *  the sequence is `P` and its tracked pitch carries an exit speed or a distance. A foul's reading
 *  never counts, since the play's result is the fair ball. */
export function ballInPlay(seq: string | null | undefined, pitches: readonly LinkedPitch[] | undefined): LinkedPitch | null {
  if (!seq || !pitches?.length || seq[seq.length - 1] !== 'P') return null
  const last = pitches.find(p => p.index === seq.length)
  return last && (last.exit != null || last.distance != null) ? last : null
}
