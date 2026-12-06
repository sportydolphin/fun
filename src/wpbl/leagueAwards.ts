/**
 * The league's own awards for a season, as the league announced them.
 *
 * HAND-KEPT, AND ONLY WHAT THE LEAGUE HAS POSTED. The feed carries no awards, and the league
 * announces them on Instagram, one a day. A winner goes in here the day it is revealed, with the
 * player's `wpbl_players.id` and the team they won it for, and never before: the Home card draws a
 * row without a winner as the award and its date, so a guess entered early would publish as fact.
 *
 * NOT THE FAN BALLOT. That is `awards.ts`, which asks readers and stores votes; this one records
 * a decision somebody else made. Where the two ask the same question (`fanAward`), the results
 * sheet prints the fans' share for the league's winner beside it.
 *
 * PURE: no supabase, no React, and no clock unless a caller passes one in.
 */

export interface WpblLeagueAward {
  /** Stable, for keys and analytics. */
  id: string
  title: string
  /** The day the league reveals it, 'YYYY-MM-DD' in the league's own posts. */
  revealOn: string
  /** `wpbl_players.id`, once the league has named the winner. */
  winner: string | null
  /** The team the winner played the season for, which the roster's `team_id` may no longer be. */
  teamId: string | null
  /** The fan ballot category that asked the same question (`WPBL_AWARDS` ids). */
  fanAward?: string
}

/** The season these are for. */
export const LEAGUE_AWARDS_SEASON = 2026

/** The results sheet's league section, as a `requestSectionScroll` part. */
export const LEAGUE_AWARDS_PART = 'league-awards'

/** The league's post announcing the five awards and their dates. */
export const LEAGUE_AWARDS_POST = 'https://www.instagram.com/p/DgnamVPiJlx/'

/** In the order the league reveals them, which ends on MVP. */
export const LEAGUE_AWARDS: readonly WpblLeagueAward[] = [
  { id: 'dpoy', title: 'Defensive Player of the Year', revealOn: '2026-12-07', winner: null, teamId: null, fanAward: 'glove' },
  { id: 'poy', title: 'Pitcher of the Year', revealOn: '2026-12-08', winner: null, teamId: null, fanAward: 'pitcher' },
  { id: 'legacy', title: 'Legacy Award', revealOn: '2026-12-09', winner: null, teamId: null },
  { id: 'opoy', title: 'Offensive Player of the Year', revealOn: '2026-12-10', winner: null, teamId: null },
  { id: 'mvp', title: 'Most Valuable Player', revealOn: '2026-12-11', winner: null, teamId: null, fanAward: 'mvp' },
]

/**
 * Home carries the card from the announcement until the new year. The reveals are the week's news
 * in an offseason that has little else; past January the winners live on /wpbl/awards and on each
 * winner's player page, which do not expire.
 */
export const LEAGUE_AWARDS_HOME_FROM = '2026-12-06T00:00:00-06:00'
export const LEAGUE_AWARDS_HOME_UNTIL = '2027-01-01T00:00:00-06:00'

export const leagueAwardsOnHome = (now = Date.now()): boolean =>
  now >= Date.parse(LEAGUE_AWARDS_HOME_FROM) && now < Date.parse(LEAGUE_AWARDS_HOME_UNTIL)

/**
 * Owner-only until the owner approves the card, the sheet section, the player chips and the search
 * answer on production. While this is true every surface draws exactly what it drew before, so a
 * reader sees no half-reviewed award. Set it to false to ship, and in the same change put back what
 * names the league awards to every reader and so waits with it: the awards page's title in `seo.ts`,
 * the palette's "Awards" entry, the search-score gold rows for "dpoy", "legacy award" and "gold
 * glove" (the score runs signed out), and the changelog entry.
 */
export const LEAGUE_AWARDS_OWNER_ONLY = true

/** Whether this reader sees the league awards at all. Cosmetic, as every owner gate is. */
export const leagueAwardsVisible = (isOwner: boolean): boolean => !LEAGUE_AWARDS_OWNER_ONLY || isOwner

/** Whether the results sheet has any league award to print yet. */
export const leagueAwardsAnnounced = (now = Date.now()): boolean =>
  now >= Date.parse(LEAGUE_AWARDS_HOME_FROM)

/** The league awards a player has won, in reveal order. */
export const leagueAwardsWon = (playerId: string): WpblLeagueAward[] =>
  LEAGUE_AWARDS.filter(a => a.winner === playerId)

/** "Mon, Dec 7" for a reveal date. Noon, so no zone can move it onto another day. */
export const revealLabel = (iso: string): string =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
