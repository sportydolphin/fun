// RetroWPBL's details on the play log (wpbl_play_details, written by scripts/resolve-wpbl-retro.mjs):
// what the video-checked transcription records and the feed has no column for. How each ball left
// the bat, throws to a base, a runner going, balls and strikes called without a pitch, and the
// defense behind the pitcher. One row per plate appearance, keyed on the row that ends it, so it
// joins the log on (game_id, sequence) like the corrections.
//
// No runtime imports: the browser's play log read (api/plays.ts) and the job that stores every
// player's season (scripts/compute-wpbl-player-seasons.ts) both lay the rows on with this, so a
// stored GB% and one built in the browser come from the same join.
import type { PlayDetails, PlayFielders } from '../league/types'

export const DETAIL_SELECT = 'game_id,sequence,batted_ball,pickoffs_1b,pickoffs_2b,pickoffs_3b,runner_going,auto_balls,auto_strikes'
/**
 * The same, with RetroWPBL's defense on each plate appearance, for the season job alone.
 *
 * NOT IN THE BROWSER'S PLAY LOG. Eight player ids a plate appearance came to about 1 MB of JSON a
 * season, a third again on top of the log, on every page that reads it (Dec 4, 2026: the search
 * box's speed check in WebKit went over on three tries running). Only WAR's fielding and Inn read
 * it, and the boards take both from the stored rows; a page that computes them itself, before the
 * job has run, falls back to the feed's replay (`defenseIndex`), which agrees on 99.4%.
 */
export const DETAIL_SELECT_WITH_FIELDERS = `${DETAIL_SELECT},fielders`
export type DetailRow = { game_id: string; sequence: number; batted_ball: PlayDetails['battedBall'];
  pickoffs_1b: number; pickoffs_2b: number; pickoffs_3b: number; runner_going: number; auto_balls: number; auto_strikes: number
  fielders?: PlayFielders | null }

/** Each play with its details, where RetroWPBL has the plate appearance; the rest unchanged. A
 *  failed read leaves every play without them, which reads as "none", never as a wrong count. */
export function withDetails<P extends { game_id: string; sequence: number }>(plays: P[], rows: DetailRow[]): (P & { details?: PlayDetails })[] {
  if (rows.length === 0) return plays
  const byKey = new Map(rows.map(r => [`${r.game_id}|${r.sequence}`, r]))
  return plays.map(p => {
    const r = byKey.get(`${p.game_id}|${p.sequence}`)
    if (!r) return p
    return { ...p, details: {
      battedBall: r.batted_ball,
      // The pitcher's throws only: a catcher's throw behind a runner is no pitcher's pickoff move.
      pickoffThrows: r.pickoffs_1b + r.pickoffs_2b + r.pickoffs_3b,
      runnerGoing: r.runner_going, autoBalls: r.auto_balls, autoStrikes: r.auto_strikes,
      ...(r.fielders ? { fielders: r.fielders } : {}),
    } }
  })
}
