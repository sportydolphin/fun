/**
 * The MLB values the site shell itself draws with: the accent, the team ids, abbreviations and
 * colors, and the headshot URL. WHY A FILE OF ITS OWN: App.tsx, SiteFooter and StandaloneBottomNav
 * run on every page, /wpbl included, and while they imported these from constants.ts the bundler
 * put that whole file (stat definitions, logo variants, icon styles, payrolls: 24 KB) in the entry
 * chunk every WPBL reader downloads. Import from here in the shell; MLB code keeps importing
 * constants.ts, which re-exports all of it. Nothing here may import from constants.ts.
 */

// ─── Design token ─────────────────────────────────────────────────────────────

export const ACCENT = '#60a5fa'
/** ACCENT for TEXT. ACCENT itself is blue-400, which is 6.8:1 on the dark page and about 2.5:1 on
 *  the light one, so a sorted column or a leader's number printed in it all but vanished in light
 *  mode. This token is the same blue in dark and a darker one in light (styles.css). Borders,
 *  tints and dots stay on ACCENT, where they are decoration rather than something to read. */
export const ACCENT_TEXT = 'var(--wpbl-accent-fg)'

// MLB StatsAPI numeric team IDs, named for readability. Mirrors TEAM_ABBR below.
// Plain constants (not an enum) so call sites can write the bare name, e.g.
// `[BOS]: ...` as a computed object key.
/** @public on all six lines: knip does not see a use inside a multi-name export, and TEAM_ABBR
 *  and the maps below key on every one of these. */
export const LAA = 108, ARI = 109, BAL = 110, BOS = 111, CHC = 112
/** @public */
export const CIN = 113, CLE = 114, COL = 115, DET = 116, HOU = 117
/** @public */
export const KC  = 118, LAD = 119, WSH = 120, NYM = 121, OAK = 133
/** @public */
export const PIT = 134, SD  = 135, SEA = 136, SF  = 137, STL = 138
/** @public */
export const TB  = 139, TEX = 140, TOR = 141, MIN = 142, PHI = 143
/** @public */
export const ATL = 144, CWS = 145, MIA = 146, NYY = 147, MIL = 158

export const HEADSHOT = (id: number) =>
  `https://img.mlbstatic.com/mlb-photos/image/upload/d_people:generic:headshot:67:current.png/w_426,q_auto:best/v1/people/${id}/headshot/67/current`
/** Half the width, for a face drawn about 32px across in a list of a hundred. */
export const HEADSHOT_THUMB = (id: number) =>
  `https://img.mlbstatic.com/mlb-photos/image/upload/d_people:generic:headshot:67:current.png/w_213,q_auto:best/v1/people/${id}/headshot/67/current`

/** The same photo framed square by MLB, with room above the cap. HEADSHOT is 2:3 and its head
 *  fills the whole width, so any square crop of it clips the cap or the chin. */
export const HEADSHOT_SQUARE = (id: number) =>
  `https://img.mlbstatic.com/mlb-photos/image/upload/d_people:generic:headshot:silo:current.png/w_426,q_auto:best/v1/people/${id}/headshot/silo/current`

// The Athletics are ATH, as the feed has published them since they left Oakland in 2025. The OAK
// here outlived the move, so a board built from these (streaks, milestones, odds) said OAK beside
// a team picker reading ATH off the feed. The `OAK` id constant keeps its name.
export const TEAM_ABBR: Record<number, string> = {
  [LAA]: 'LAA', [ARI]: 'ARI', [BAL]: 'BAL', [BOS]: 'BOS', [CHC]: 'CHC',
  [CIN]: 'CIN', [CLE]: 'CLE', [COL]: 'COL', [DET]: 'DET', [HOU]: 'HOU',
  [KC]:  'KC',  [LAD]: 'LAD', [WSH]: 'WSH', [NYM]: 'NYM', [OAK]: 'ATH',
  [PIT]: 'PIT', [SD]:  'SD',  [SEA]: 'SEA', [SF]:  'SF',  [STL]: 'STL',
  [TB]:  'TB',  [TEX]: 'TEX', [TOR]: 'TOR', [MIN]: 'MIN', [PHI]: 'PHI',
  [ATL]: 'ATL', [CWS]: 'CWS', [MIA]: 'MIA', [NYY]: 'NYY', [MIL]: 'MIL',
}

// ─── Palette ─────────────────────────────────────────────────────────────────

export const TEAM_BG: Record<number, string> = {
  [LAA]: '#BA0021',
  [ARI]: '#A71930',
  [BAL]: '#DF4601',
  [BOS]: '#BD3039',
  [CHC]: '#0E3386',
  [CIN]: '#C6011F',
  [CLE]: '#00385D',
  [COL]: '#33006F',
  [DET]: '#0C2340',
  [HOU]: '#002D62',
  [KC]:  '#004687',
  [LAD]: '#005A9C',
  [WSH]: '#AB0003',
  [NYM]: '#002D72',
  [OAK]: '#003831',
  [PIT]: '#27251F',
  [SD]:  '#2F241D',
  [SEA]: '#005C5C',
  [SF]:  '#27251F',
  [STL]: '#C41E3A',
  [TB]:  '#092C5C',
  [TEX]: '#003278',
  [TOR]: '#134A8E',
  [MIN]: '#002B5C',
  [PHI]: '#E81828',
  [ATL]: '#CE1141',
  [CWS]: '#27251F',
  [MIA]: '#272525',
  [NYY]: '#132448',
  [MIL]: '#12284B',
}
