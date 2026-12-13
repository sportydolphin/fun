// A recap's two tracked outs: the out hit hardest and the out most likely to have been a hit
// (highest xBA), from one game's stored balls (`wpbl_tracked_balls`).
//
// STORED, NOT PRICED HERE. xBA needs the league's every tracked ball and the whole play log; the
// tracked-seasons job prices each ball once and a game reads its few rows. No runtime imports, so the
// Deno side (announce-final) can read it too, and a module of its own rather than part of recap.ts,
// which rides in Home's first load for the last-game card that never shows these.

/** One tracked ball of this game, from `wpbl_tracked_balls`, as much of one as the recap reads.
 *  Stored rather than priced here: xBA needs the league's every tracked ball and the whole play
 *  log, and neither is at hand here or in Deno. */
export interface RecapBall {
  play_sequence: number
  batter_id: string | null
  team_id: string | null
  exit: number | null
  xba: number | null
  /** The batter was put out: a ball booted for an error, or a fielder's choice, is not an out here. */
  batter_out: boolean
}

export interface RecapOut { sequence: number; playerId: string; name: string; teamId: string | null; exit: number | null; xba: number | null }
export interface RecapOuts { hardest: RecapOut | null; unluckiest: RecapOut | null }

/** The hardest-hit out and the highest-xBA out. A tie goes to the earlier play, so the pick never
 *  turns on the order the rows arrived in. */
export function recapOuts(balls: readonly RecapBall[], nameOf: (playerId: string) => string): RecapOuts | null {
  const outs = balls.filter(b => b.batter_out && b.batter_id)
  const best = (value: (b: RecapBall) => number | null): RecapOut | null => {
    let top: RecapBall | null = null
    for (const b of outs) {
      const v = value(b)
      if (v == null) continue
      const t = top ? value(top)! : -Infinity
      if (v > t || (v === t && top && b.play_sequence < top.play_sequence)) top = b
    }
    return top ? { sequence: top.play_sequence, playerId: top.batter_id!, name: nameOf(top.batter_id!), teamId: top.team_id, exit: top.exit, xba: top.xba } : null
  }
  const hardest = best(b => b.exit), unluckiest = best(b => b.xba)
  return hardest || unluckiest ? { hardest, unluckiest } : null
}
