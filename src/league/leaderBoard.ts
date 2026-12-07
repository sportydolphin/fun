// WHAT EACH SECTION'S STATS TABLE RANKS, AND WHAT A RANKING IS CALLED, with no imports that touch
// a Vite asset. The search's readers (src/finderSearch.ts) and the answer pages' reader
// (src/wpbl/ask.ts) both need these, and the second runs in a Pages Function too, which cannot
// load the team logos src/finderSearch.ts reaches through wpbl/constants.ts. Moved out of
// finderSearch.ts on Dec 7, 2026 for that reason; it re-exports them, so nothing else changed.

import { finderFields } from './finder'
import { rankField, rankLowerBetter, type ParsedLeader, type RankSide } from './finderParse'

export type FinderSection = 'wpbl' | 'mlb'

// The finder's field keys as each section's stats table names its columns. Only where they differ;
// a field neither table has a column for (times on base, and holds on MLB) is left out, and offers no row.
const SAME = (keys: string) => Object.fromEntries(keys.split(' ').map(k => [k, k]))
// The season figures (OPS+, wRC+, FIP...) have the same column key in both tables. WAR is WPBL's
// alone: the site computes it from the league's own plays, and has no MLB WAR to rank.
const HIT_ADVANCED = 'opsPlus wrcPlus woba iso babip kPct bbPct'
// RetroWPBL's batted-ball shares, which only WPBL's tables have.
export const BATTED_SHARES = 'gbPct ldPct fbPct puPct'
const PIT_ADVANCED = 'eraPlus fip kbb kPct bbPct babip'
const BOARD_COLUMNS: Record<FinderSection, Record<RankSide, Record<string, string>>> = {
  wpbl: {
    hitting: SAME(`avg obp slg ops hr rbi r h sb cs 2b 3b tb bb so hbp gdp pa ab g xbh ibb sf sh sbPct r3Pct pPerPa ${HIT_ADVANCED} ${BATTED_SHARES}`),
    pitching: { ...SAME(`era whip w l sv so ip h r er bb hr hbp wp bk bf gs g kbbPct strikePct cswPct pPerBf pPerIp k9 hr9 lobPct hld bs sd md cleanPct loOnPct threeBallPct sbPctA ${PIT_ADVANCED} ${BATTED_SHARES}`), pitches: 'p' },
    // Every Overall column: WAR, its parts, and the leverage and inherited-runner figures beside it.
    overall: SAME('war wpa pli gmli ir irsPct bsr fld batWar pitWar bat pit pos rng err dp ofArm cArm cBlk gdp lgAdj rep'),
  },
  mlb: {
    hitting: { ...SAME(`g pa ab r h 2b 3b hr rbi sb cs bb avg obp slg ops tb gdp hbp ${HIT_ADVANCED}`), so: 'k' },
    pitching: { ...SAME(`era g gs sv ip h r er hr bb hbp bk wp bf whip ${PIT_ADVANCED}`), so: 'k', pitches: 'p', w: 'wl' },
    overall: {},
  },
}

/** The section's stats-table column for a finder field, or null where the table has none. */
export function boardColumn(section: FinderSection, side: RankSide, field: string): string | null {
  return BOARD_COLUMNS[section][side][field] ?? null
}

/** Every finder field the section's table ranks on one side, in the table's order: a ranking's
 *  stat chip offers these and nothing else, since any other field would be a ranking with no row. */
export function boardFields(section: FinderSection, side: RankSide): string[] {
  return Object.keys(BOARD_COLUMNS[section][side])
}

const RATES = new Set(['avg', 'obp', 'slg', 'ops', 'era', 'whip'])

/** "Most home runs", "Lowest ERA", "Highest wRC+": a ranking's name, as the search row and the answer page give it. */
export function leaderTitle(p: ParsedLeader): string {
  const desc = p.dir ? p.dir === 'desc' : !rankLowerBetter(p.side, p.field)
  // A season figure keeps its own spelling: "Highest wRC+", "Most WAR".
  const own = rankField(p.field, p.side)
  if (own) return `${own.rate ? (desc ? 'Highest' : 'Lowest') : (desc ? 'Most' : 'Fewest')} ${own.label}`
  const side = p.side === 'overall' ? 'hitting' : p.side
  const label = finderFields(side, 'season').find(f => f.key === p.field)?.label ?? p.field
  const word = RATES.has(p.field) ? (desc ? 'Highest' : 'Lowest') : (desc ? 'Most' : 'Fewest')
  // "Most home runs", but "Lowest ERA": an initialism keeps its capitals, inside a label too ("Most
  // grounded into DP", which read "dp" until Dec 1, 2026).
  return `${word} ${label.split(' ').map(w => (/[A-Z]/.test(w) && w === w.toUpperCase() ? w : w.toLowerCase())).join(' ')}`
}
