// Each team's place in the league on a team stat, for both sections' Teams cards. One copy: the two
// sections had this loop twice, and a fix to ties or to the bar scale in one would have left the
// other drawing the old answer beside it.

/** One team on one stat. */
export interface RankedTeamStat {
  display: string
  /** 1 = best in the league; ties share the better rank. */
  rank: number
  /** Where the value sits in the league's range, 0 = worst, 1 = best. Already direction-aware, so a
   *  long bar always means "good", ERA and the other lower-is-better stats included. */
  pct: number
}

/** Rank every team on every stat in `defs`, from `raw` (stat → team → value). A stat with no values
 *  is left out of every team's entry. */
export function rankTeamStats<Key extends string, Id>(
  raw: Map<Key, Map<Id, number>>,
  defs: readonly { key: Key; better: 'high' | 'low' }[],
  fmt: Record<Key, (n: number) => string>,
): Map<Id, Partial<Record<Key, RankedTeamStat>>> {
  const out = new Map<Id, Partial<Record<Key, RankedTeamStat>>>()
  for (const def of defs) {
    const values = raw.get(def.key)
    if (!values || values.size === 0) continue
    // Best first, then walk assigning ranks; equal values share a rank.
    const sorted = [...values].sort((a, b) => def.better === 'high' ? b[1] - a[1] : a[1] - b[1])
    // The league's range for the bar scale: best and worst are the sorted ends.
    const best = sorted[0][1]
    const worst = sorted[sorted.length - 1][1]
    const span = Math.abs(best - worst)
    let rank = 0
    let prev: number | null = null
    sorted.forEach(([teamId, value], i) => {
      if (prev === null || value !== prev) rank = i + 1
      prev = value
      const entry: Partial<Record<Key, RankedTeamStat>> = out.get(teamId) ?? {}
      entry[def.key] = { display: fmt[def.key](value), rank, pct: span === 0 ? 1 : Math.abs(value - worst) / span }
      out.set(teamId, entry)
    })
  }
  return out
}
