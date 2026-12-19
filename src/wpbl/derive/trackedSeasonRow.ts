// The stored shape of `wpbl_tracked_seasons`, apart from the code that computes it
// (trackedSeason.ts), so the player page can read the rows without loading the models.
import type { SeasonScope } from '../season'
import type { PitchGroup } from './stuff'
import type { TrackedZones } from './zoneMap'

// The version and the currency check live in trackedSeasonsVersion.ts, apart from the definitions:
// the data layer needs only those, and it is in the first load, where this list would cost every reader.
export { TRACKED_SEASONS_VERSION, trackedSeasonsCurrent } from './trackedSeasonsVersion'

export type TrackedRole = 'hitting' | 'pitching' | 'fielding'
/** A stored row's role: a player's, or a team's hitting or pitching (`trackedTeamRows`), whose
 *  `player_id` holds the team's id. Kept apart from the players' roles so no reader of players'
 *  rows can take a team for a player. */
export type TrackedTeamRole = 'team_hitting' | 'team_pitching'
export type TrackedRowRole = TrackedRole | TrackedTeamRole
export const TEAM_ROLE: Record<'hitting' | 'pitching', TrackedTeamRole> = { hitting: 'team_hitting', pitching: 'team_pitching' }

export interface TrackedStatDef {
  key: string
  role: TrackedRole
  label: string
  better: 'high' | 'low'
  /** Decimal places the figure prints at; ties are ranked at that precision, as percentiles.ts
   *  ranks them at their printed form. A share is stored from 0 to 1 and printed as a percent. */
  places: number
  percent?: boolean
  /** What `n` counts. */
  unit: string
  /** False for a figure that prints and sorts but ranks nobody: one whose season sample does not
   *  measure the player (the outfield's catch rates, derive/trackedFielding.ts). Stored with no rank,
   *  percentile or gate, so a reader shows it beside the side's own qualifying bar. */
  ranked?: false
  /** Stored per `ERA_BASIS_CANONICAL` innings, like `era`: a reader rescales it with `scaleToBasis`
   *  at display, and never ranks or sorts the rescaled figure differently (it is linear). */
  eraBasis?: true
  /** A run value: printed with its sign, since zero is average and the sign is the reading. */
  signed?: true
}

/** Every stored stat. Each ranked by the Tracked board's own gates; the player page's percentile
 *  panel picks and orders its own rows (`PANEL_SECTIONS` in player/Tracked.tsx). */
export const TRACKED_STATS: readonly TrackedStatDef[] = [
  { key: 'exit', role: 'hitting', label: 'Exit velocity', better: 'high', places: 1, unit: 'balls in play' },
  { key: 'hardHit', role: 'hitting', label: 'Hard-hit%', better: 'high', places: 1, percent: true, unit: 'balls in play' },
  { key: 'xwoba', role: 'hitting', label: 'xwOBA', better: 'high', places: 3, unit: 'balls in play' },
  // wOBA less xwOBA, both from the same plate appearances (`xRates`): what a hitter got beyond what
  // the contact earned. The Tracked board's "Above expected" list until Dec 2026, a column since.
  { key: 'wobaGap', role: 'hitting', label: 'wOBA − xwOBA', better: 'high', places: 3, unit: 'balls in play', signed: true },
  { key: 'chase', role: 'hitting', label: 'Chase%', better: 'low', places: 1, percent: true, unit: 'pitches out of the zone' },
  { key: 'zoneContact', role: 'hitting', label: 'Z-Contact%', better: 'high', places: 1, percent: true, unit: 'swings in the zone' },
  // A max is one ball, so it needs no sample of its own; it ranks on the average's gate so a
  // batter with three balls in play cannot top the column on one swing.
  { key: 'maxExit', role: 'hitting', label: 'Max exit velocity', better: 'high', places: 1, unit: 'balls in play' },
  // Expected stats share xwOBA's gate, so a hitter has all three or none.
  { key: 'xba', role: 'hitting', label: 'xBA', better: 'high', places: 3, unit: 'balls in play' },
  { key: 'xslg', role: 'hitting', label: 'xSLG', better: 'high', places: 3, unit: 'balls in play' },
  // The rest of the percentile panel's rows (docs/SAVANT_PLAN.md).
  // Barrel% ranks on the exit gate: 0.70 reliable at 26 balls (Dec 13, 2026).
  { key: 'barrel', role: 'hitting', label: 'Barrel%', better: 'high', places: 1, percent: true, unit: 'balls in play' },
  // Unranked: no spread between hitters beyond chance in 2026 (94 balls for 0.5; the most is 48).
  { key: 'sweetSpot', role: 'hitting', label: 'Sweet-spot%', better: 'high', places: 1, percent: true, unit: 'balls in play', ranked: false },
  { key: 'whiff', role: 'hitting', label: 'Whiff%', better: 'low', places: 1, percent: true, unit: 'swings' },
  { key: 'kPct', role: 'hitting', label: 'K%', better: 'low', places: 1, percent: true, unit: 'plate appearances' },
  { key: 'bbPct', role: 'hitting', label: 'BB%', better: 'high', places: 1, percent: true, unit: 'plate appearances', ranked: false },
  // The panel's Value rows are WAR's own parts (derive/war.ts), so they match the Overall board to
  // the run: batting runs are wRAA, linear weights against an average hitter, which is what Savant's
  // batting run value is. 0.50 reliable at 49 plate appearances (tracking.ts's OUTCOME_GATES).
  { key: 'batRuns', role: 'hitting', label: 'Batting run value', better: 'high', places: 1, unit: 'plate appearances', signed: true },
  // Unranked: no spread between runners beyond chance in 2026.
  { key: 'bsrRuns', role: 'hitting', label: 'Baserunning run value', better: 'high', places: 1, unit: 'plate appearances', signed: true, ranked: false },
  { key: 'fbVelo', role: 'pitching', label: 'Fastball velocity', better: 'high', places: 1, unit: 'fastballs' },
  { key: 'spin', role: 'pitching', label: 'Spin', better: 'high', places: 0, unit: 'pitches' },
  { key: 'xwoba', role: 'pitching', label: 'xwOBA against', better: 'low', places: 3, unit: 'balls in play' },
  { key: 'wobaGap', role: 'pitching', label: 'wOBA − xwOBA against', better: 'low', places: 3, unit: 'balls in play', signed: true },
  { key: 'zone', role: 'pitching', label: 'Zone%', better: 'high', places: 1, percent: true, unit: 'located pitches' },
  { key: 'chase', role: 'pitching', label: 'Chase%', better: 'high', places: 1, percent: true, unit: 'pitches out of the zone' },
  { key: 'xWhiff', role: 'pitching', label: 'xWhiff%', better: 'high', places: 1, percent: true, unit: 'graded pitches' },
  { key: 'maxVelo', role: 'pitching', label: 'Max velocity', better: 'high', places: 1, unit: 'pitches' },
  { key: 'xba', role: 'pitching', label: 'xBA against', better: 'low', places: 3, unit: 'balls in play' },
  { key: 'xslg', role: 'pitching', label: 'xSLG against', better: 'low', places: 3, unit: 'balls in play' },
  { key: 'whiff', role: 'pitching', label: 'Whiff%', better: 'high', places: 1, percent: true, unit: 'swings' },
  { key: 'kPct', role: 'pitching', label: 'K%', better: 'high', places: 1, percent: true, unit: 'batters faced' },
  { key: 'bbPct', role: 'pitching', label: 'BB%', better: 'low', places: 1, percent: true, unit: 'batters faced' },
  // Feet from the rubber at release; 0.99 reliable by a pitcher's second pitch, so the pitch gate.
  { key: 'extension', role: 'pitching', label: 'Extension', better: 'high', places: 1, unit: 'pitches' },
  // Expected runs per out on the ERA scale (`xEra`), off the same balls as xwOBA against, so its gate.
  { key: 'xera', role: 'pitching', label: 'xERA', better: 'low', places: 2, unit: 'balls in play', eraBasis: true },
  // Linear weights against an average pitcher over every batter faced, the mirror of batting run
  // value: Savant's pitching run value, not WAR's pitching runs, which are FIP's. Unranked: 209
  // batters faced for 0.5 in 2026, against a high of 133.
  { key: 'pitRuns', role: 'pitching', label: 'Pitching run value', better: 'high', places: 1, unit: 'batters faced', signed: true, ranked: false },
  // Median seconds between pitches to one batter, by the bases (derive/tempo.ts). Ranked fastest
  // first so a board can sort it, but `better` is only the sort here: tempo is a style, and a quick
  // pitch earned nothing a slow one did not in 2026. Not on the player page's percentile panel.
  { key: 'tempo', role: 'pitching', label: 'Tempo, bases empty', better: 'low', places: 1, unit: 'timed pitches' },
  { key: 'tempoOn', role: 'pitching', label: 'Tempo, runners on', better: 'low', places: 1, unit: 'timed pitches' },
  // Each pitch's run value off the count it moved (derive/pitchValue.ts), summed by group. Unranked:
  // one pitcher's one group needs about 1,260 pitches for 0.5 (Dec 13, 2026).
  { key: 'fbRuns', role: 'pitching', label: 'Fastball run value', better: 'high', places: 1, unit: 'fastballs', signed: true, ranked: false },
  { key: 'brRuns', role: 'pitching', label: 'Breaking run value', better: 'high', places: 1, unit: 'breaking balls', signed: true, ranked: false },
  { key: 'osRuns', role: 'pitching', label: 'Offspeed run value', better: 'high', places: 1, unit: 'offspeed pitches', signed: true, ranked: false },
  // The radar's fielding (derive/trackedFielding.ts). The outfield figures rank nobody: in 2026 a
  // player's odd-numbered chances said nothing about their even-numbered ones (split-half r -0.12 at
  // ten chances or more, 48 the most anyone had), so a percentile would be a ranking of luck. A
  // season of 40-odd games will not grow that much, so this is how they stay. Outs above average is
  // stored, since the Chances column reads its sample, but never shown: as a signed number it reads
  // as a verdict on the fielder, and a sortable column of it would crown whoever was luckiest.
  // Catch% and xCatch% print so a season's catches and their difficulty can be read.
  { key: 'oaa', role: 'fielding', label: 'Outs above average', better: 'high', places: 1, unit: 'outfield chances', ranked: false },
  { key: 'catchPct', role: 'fielding', label: 'Catch%', better: 'high', places: 1, percent: true, unit: 'outfield chances', ranked: false },
  { key: 'xCatchPct', role: 'fielding', label: 'xCatch%', better: 'high', places: 1, percent: true, unit: 'outfield chances', ranked: false },
  // WAR's fielding runs. Unranked for the outfield's reason above: its range part is the same chances.
  { key: 'fldRuns', role: 'fielding', label: 'Fielding run value', better: 'high', places: 1, unit: 'plate appearances', signed: true, ranked: false },
  // Pop time is a catcher's arm and feet, steady from throw to throw, so Savant's floor of five
  // throws to second ranks it.
  { key: 'pop', role: 'fielding', label: 'Pop time', better: 'low', places: 2, unit: 'throws to second' },
  { key: 'exchange', role: 'fielding', label: 'Exchange', better: 'low', places: 2, unit: 'throws to second' },
]

/** One stat for one player. `rank`, `of` and `pct` are null below the gate: a figure with its
 *  sample and no percentile, since there is no honest one (percentiles.ts says why). */
export interface TrackedStat {
  key: string
  value: number
  n: number
  gate: number
  rank: number | null
  of: number
  /** 0 = worst of the qualified, 1 = best; direction-aware, as percentiles.ts's. */
  pct: number | null
  /** Below the gate but at half of it or more: where the figure would sit among the qualified, on
   *  `pct`'s scale. The panel's hollow circle; not a rank, so no board reads it. */
  provisional?: number
}

/** One player's role in one slice of one season, or a team's (`TrackedTeamRole`). */
export interface TrackedSeasonRow {
  season: number
  scope: SeasonScope
  /** The player, or on a team row the team. */
  player_id: string
  role: TrackedRowRole
  stats: TrackedStat[]
  /** A hitter's season against each group of pitches. Unranked: a split is a description. */
  splits?: TrackedSplit[]
  /** A pitcher's pitch types, the Tracked board's pitch-type table (derive/pitchArsenal.ts) stored
   *  so a reader never reads every pitch for it: the search box's "Sato slider spin". */
  arsenal?: TrackedArsenalType[]
  /** A hitter's zone maps (derive/zoneMap.ts), for the player page's Strike zone chart. Only for
   *  hitters at a stat's floor; read by the player page alone. */
  zones?: TrackedZones
}

/** One pitch type of one pitcher's slice: feed types only, at the board's floor (`minTyped`) or more. */
export interface TrackedArsenalType {
  /** The feed's type as `pitchTypeKey` gives it ("Fastball", "ChangeUp"). */
  type: string
  pitches: number
  /** Share of the pitcher's feed-typed pitches. */
  usage: number
  velo: number | null
  spin: number | null
  /** Inches, signed as the feed gives it (toward third base), and total vertical break with gravity. */
  hbreak: number | null
  vbreak: number | null
  /** The stuff grade (derive/stuff.ts), and swings missed over swings by the scorer's calls. */
  xWhiff: number | null
  whiff: number | null
}

/** What a hitter did against one group of pitches. Counts only; a reader takes the rates. */
export interface TrackedSplit {
  group: PitchGroup
  pitches: number
  /** Pitches with the scorer's call: the denominator of Swing%. */
  called: number
  swings: number
  whiffs: number
  /** Plate appearances that ended on a pitch of this group. */
  ab: number
  h: number
  hr: number
  bb: number
  so: number
  tb: number
}
