/**
 * The order of teams level on winning percentage.
 *
 * WHAT THE LEAGUE HAS SAID, WHICH IS LITTLE. In the last week of 2026 it had announced no rule, and
 * then seeded New York over Los Angeles at 8-7 on their 3-2 season series. Nothing covers three teams
 * level (looked for on Jan 1, 2027). So two teams go on head to head, and three or more on the rule
 * baseball uses: the best combined record in the games among them goes first, and the teams left
 * start again, so the last two are always settled by their own series. Then run differential.
 *
 * NEVER A PAIRWISE SORT. Three teams that each beat the next go round in a circle, so "better head to
 * head" has no first team, and a sort on it returned whatever order the teams were fetched in.
 */
export function breakTie(ids: readonly string[], beat: (winner: string, loser: string) => number, runDiff: (id: string) => number): string[] {
  const left = [...ids], out: string[] = []
  while (left.length > 1) {
    let level = left
    for (;;) {
      const among = level.map(a => {
        const won = level.reduce((n, b) => n + (a === b ? 0 : beat(a, b)), 0), lost = level.reduce((n, b) => n + (a === b ? 0 : beat(b, a)), 0)
        // No games among them says nothing either way.
        return won + lost ? won / (won + lost) : 0.5
      })
      const best = Math.max(...among), top = level.filter((_, i) => among[i] === best)
      if (top.length === level.length) break
      level = top
    }
    const first = level.reduce((a, b) => (runDiff(b) > runDiff(a) ? b : a))
    out.push(first)
    left.splice(left.indexOf(first), 1)
  }
  return [...out, ...left]
}
