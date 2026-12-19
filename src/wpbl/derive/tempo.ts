// ─── Tempo: seconds between a pitcher's pitches to one batter ─────────────────────
//
// WHAT IS TIMED. TrackMan stamps each pitch at release to the millisecond (`occurred_at`), so the
// gap between two pitches in a row to the same batter is the pitcher's working time plus the
// ball's flight and the throw back. That is not the pitch clock's measure (receipt to the start of
// the delivery), so these figures sit a few seconds above anything quoted from MLB and must not be
// compared with it.
//
// WHAT IS LEFT OUT, each measured on 2026's 7,681 same-batter gaps (Dec 17, 2026):
//   - A gap after a foul. The batter resets and a new ball comes in: 23.1 s against 16.8 after a
//     called ball. A pitcher who draws fouls would read slow for it.
//   - Gaps over 60 s: mound visits, a trainer, a review. 44 of the season's, and one of them is
//     worth a dozen ordinary gaps in a mean (the figure is a median anyway).
//   - Intentional balls, lobbed without a windup (5 to 6 s apart), and pitches with no speed: the
//     few rows TrackMan stamped on a round second with no reading, which are not a timed pitch.
//   - A pitch the linker did not place (`playSequence` null), since the bases come from its play.
//
// TWO FIGURES, NOT ONE. Runners on adds 3.4 s at the median (15.6 against 19.0) and 59% of 2026's
// pitches came with someone on, so one blended number would rank a pitcher by the traffic behind
// them. Bases empty is the pitcher's own pace; runners on is stored beside it.
//
// It is a style stat. Measured against each pitcher's own pace, a quick pitch drew strikes and
// whiffs no more often than a slow one (58% and 62% strikes, 15% and 16% whiffs), so no surface
// may present a fast tempo as better pitching.
import type { ExplorerPitch } from './pitchExplorer'
import type { WpblRunValuePlay } from '../types'

/** Gaps longer than this are a stoppage, not tempo. */
export const TEMPO_MAX_GAP_S = 60

export type TempoPitch = Pick<ExplorerPitch,
  'game_id' | 'pitcherId' | 'batterId' | 'at' | 'call' | 'intentional' | 'speed' | 'playSequence'>
export type TempoPlay = Pick<WpblRunValuePlay, 'game_id' | 'sequence' | 'first_base' | 'second_base' | 'third_base'>

export interface PitcherTempo {
  /** Timed gaps in seconds, by the bases before the plate appearance's play. */
  empty: number[]
  on: number[]
}

const occupied = (p: TempoPlay) => !!(p.first_base?.trim() || p.second_base?.trim() || p.third_base?.trim())

/** One timed gap: the pitch that ended it, its length in seconds, and whether anyone was on. */
export interface TempoGap<P> { pitch: P; gap: number; on: boolean }

/** Every timed gap in one slice's pitches (cut and scoped), each kept with the pitch that ended it:
 *  Bests ranks single gaps, the season columns take medians of them (`pitcherTempo`). */
export function tempoGaps<P extends TempoPitch>(pitches: readonly P[], plays: readonly TempoPlay[]): TempoGap<P>[] {
  const runners = new Map<string, boolean>()
  for (const p of plays) runners.set(`${p.game_id}|${p.sequence}`, occupied(p))
  const byGame = new Map<string, { p: P; t: number }[]>()
  for (const p of pitches) {
    const t = p.at ? Date.parse(p.at) : NaN
    if (!Number.isFinite(t)) continue
    const list = byGame.get(p.game_id) ?? []
    list.push({ p, t })
    byGame.set(p.game_id, list)
  }
  const out: TempoGap<P>[] = []
  for (const list of byGame.values()) {
    list.sort((a, b) => a.t - b.t)
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1].p, cur = list[i].p
      if (!cur.pitcherId || cur.pitcherId !== prev.pitcherId || !cur.batterId || cur.batterId !== prev.batterId) continue
      // A foul resets the batter; an unknown call might be one, so it is not timed either.
      if (prev.call == null || prev.call === 'foul') continue
      if (prev.intentional || cur.intentional || cur.speed == null) continue
      if (cur.playSequence == null) continue
      const on = runners.get(`${cur.game_id}|${cur.playSequence}`)
      if (on === undefined) continue
      const gap = (list[i].t - list[i - 1].t) / 1000
      if (gap <= 0 || gap > TEMPO_MAX_GAP_S) continue
      out.push({ pitch: cur, gap, on })
    }
  }
  return out
}

/** Every pitcher's timed gaps, by pitcher id, or by `keyOf` (a team's rows key each gap by the team
 *  on the mound, while the gap itself still needs one pitcher on both ends). Hand it one slice's
 *  pitches (cut and scoped). */
export function pitcherTempo<P extends TempoPitch>(
  pitches: readonly P[], plays: readonly TempoPlay[], keyOf: (p: P) => string | null = p => p.pitcherId,
): Map<string, PitcherTempo> {
  const out = new Map<string, PitcherTempo>()
  for (const { pitch, gap, on } of tempoGaps(pitches, plays)) {
    const key = keyOf(pitch)
    if (!key) continue
    const rec = out.get(key) ?? { empty: [], on: [] }
    ;(on ? rec.on : rec.empty).push(gap)
    out.set(key, rec)
  }
  return out
}

/** The middle value; the mean of the two middle ones for an even count. Null for none. */
export function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

// THE GATES, measured by `npm run tracking-reliability` (Dec 17, 2026, 2026's regular season, 30
// tracked games): bases empty reaches 0.7 at 19 timed gaps and runners on at 34, about 0.6 and 1.1
// a game. Runners on is the noisier of the two (steal threats, throws over, the catcher's visits),
// so it asks for more. On a short slice the floor binds: the playoffs' 10 games hold bases empty at
// 0.57 and runners on at only 0.39, so a playoff runners-on figure is a description more than a rank.
const TEMPO_GAPS_PER_GAME = { empty: 0.7, on: 1.2 } as const
const TEMPO_MIN_FLOOR = 20
/** Timed gaps a pitcher needs, in one situation, to be ranked. */
export function tempoMinGaps(situation: keyof PitcherTempo, trackedGames: number): number {
  return Math.max(TEMPO_MIN_FLOOR, Math.round(TEMPO_GAPS_PER_GAME[situation] * trackedGames))
}
