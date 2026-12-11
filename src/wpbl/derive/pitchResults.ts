import { PITCH_CODES } from '../league'
import { classifyPa } from './matchups'
import type { WpblGamePlay } from '../types'

// What each of a pitcher's pitch types did: swings, misses, and the plate appearances it ended.
//
// THE CALL IS THE SCORER'S LETTER, NOT TRACKMAN'S. A tracked pitch reaches its play through
// `wpbl_pitch_links`, which names the pitch's place in the play's `pitch_sequence`; the letter there
// is the call. TrackMan leaves the call out on 775 of 2026's linked pitches, and the scorer never
// does, so reading the letter fills those in rather than dropping them from the swing counts.
//
// A pitch with no link counts toward the type's pitches only: without its play there is no call
// and no result, and guessing either would put a miss or a hit on the wrong pitch.

/** One tracked pitch as this reads it: its type (already estimated where the feed left none) and
 *  its place in the play log. */
export interface ResultPitch {
  game_id: string
  pitch_type: string
  play_sequence: number | null
  pitch_index: number | null
}

export type ResultPlay = Pick<WpblGamePlay, 'game_id' | 'sequence' | 'event_type' | 'narrative' | 'pitch_sequence'>

export interface PitchTypeResult {
  type: string
  pitches: number
  /** Pitches placed on a play, so with a call. */
  linked: number
  swings: number
  whiffs: number
  /** Plate appearances the pitch ended, and what came of them. */
  pa: number
  ab: number
  h: number
  tb: number
  so: number
}

const BASES: Record<string, number> = { single: 1, double: 2, triple: 3, home_run: 4 }

/** Per pitch type, in the order the types first appear in `order` (then any others). */
export function resultsByPitchType(
  pitches: readonly ResultPitch[], plays: readonly ResultPlay[], order: readonly string[] = [],
): PitchTypeResult[] {
  const playAt = new Map<string, ResultPlay>()
  for (const p of plays) playAt.set(`${p.game_id}:${p.sequence}`, p)
  const out = new Map<string, PitchTypeResult>()
  for (const t of pitches) {
    const r = out.get(t.pitch_type) ?? { type: t.pitch_type, pitches: 0, linked: 0, swings: 0, whiffs: 0, pa: 0, ab: 0, h: 0, tb: 0, so: 0 }
    out.set(t.pitch_type, r)
    r.pitches++
    if (t.play_sequence == null || t.pitch_index == null) continue
    const play = playAt.get(`${t.game_id}:${t.play_sequence}`)
    const seq = play?.pitch_sequence ?? ''
    const kind = PITCH_CODES[seq[t.pitch_index - 1] ?? '']
    if (!play || !kind) continue
    r.linked++
    if (kind === 'swinging' || kind === 'foul' || kind === 'inplay') r.swings++
    if (kind === 'swinging') r.whiffs++
    // The last pitch of the sequence ended the plate appearance, when the play is one.
    if (t.pitch_index !== seq.length) continue
    const pa = classifyPa(play)
    if (!pa) continue
    r.pa++
    r.ab += pa.ab
    r.h += pa.h
    r.so += pa.so
    r.tb += pa.h ? BASES[play.event_type ?? ''] ?? 1 : 0
  }
  const rank = (t: string) => { const i = order.indexOf(t); return i < 0 ? order.length : i }
  return [...out.values()].sort((a, b) => rank(a.type) - rank(b.type) || b.pitches - a.pitches)
}
