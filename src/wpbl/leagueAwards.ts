/**
 * The league's own awards for a season, as the league announced them.
 *
 * THE SCHEDULE HERE, THE WINNERS IN THE DATABASE. The feed carries no awards, and the league
 * announces them on Instagram, one a day. The awards, their titles and reveal days are the
 * league's published schedule and live in this file. Who won is in `wpbl_league_award_winners`,
 * written by the Instagram watch from the league's reveal post (scripts/watch-wpbl-instagram.mjs,
 * which matches captions against the titles here) or picked from /admin → Awards, and never before: the Home card draws a row
 * without a winner as the award and its date, so a guess entered early would publish as fact. The
 * winners were a constant here until Dec 8, 2026, which made each reveal a pull request.
 *
 * NOT THE FAN BALLOT. That is `awards.ts`, which asks readers and stores votes; this one records
 * a decision somebody else made. The two are kept apart on screen: their categories only roughly
 * match, so a fan share printed beside a league winner read as a verdict on it (removed Dec 7, 2026).
 *
 * PURE: no supabase, no React, and no clock unless a caller passes one in.
 */

import type { WpblLeagueAwardWinner } from './api/leagueAwards'

export interface WpblLeagueAward {
  /** Stable, for keys and analytics, and the winners table's `award_id`. */
  id: string
  title: string
  /** The day the league reveals it, 'YYYY-MM-DD' in the league's own posts. */
  revealOn: string
}

/** An award with its winner, once one is recorded. */
export interface LeagueAwardResult extends WpblLeagueAward {
  /** `wpbl_players.id`, once the league has named the winner. */
  winner: string | null
  /** The team the winner played the season for, which the roster's `team_id` may no longer be. */
  teamId: string | null
}

/** The season these are for. */
export const LEAGUE_AWARDS_SEASON = 2026

/** The results sheet's league section, as a `requestSectionScroll` part. */
export const LEAGUE_AWARDS_PART = 'league-awards'

/** The league's post announcing the five awards and their dates. */
export const LEAGUE_AWARDS_POST = 'https://www.instagram.com/p/DgnamVPiJlx/'

/** In the order the league reveals them, which ends on MVP. */
export const LEAGUE_AWARDS: readonly WpblLeagueAward[] = [
  { id: 'dpoy', title: 'Defensive Player of the Year', revealOn: '2026-12-07' },
  { id: 'poy', title: 'Pitcher of the Year', revealOn: '2026-12-08' },
  { id: 'legacy', title: 'Legacy Award', revealOn: '2026-12-09' },
  { id: 'opoy', title: 'Offensive Player of the Year', revealOn: '2026-12-10' },
  { id: 'mvp', title: 'Most Valuable Player', revealOn: '2026-12-11' },
]

/** The season's awards with whatever winners the table holds. A row for another season, or for an
 *  award id this file does not list, is ignored rather than drawn. */
export function leagueAwardResults(winners: readonly WpblLeagueAwardWinner[]): LeagueAwardResult[] {
  return LEAGUE_AWARDS.map(a => {
    const w = winners.find(x => x.season === LEAGUE_AWARDS_SEASON && x.award_id === a.id)
    return { ...a, winner: w?.player_id ?? null, teamId: w?.team_id ?? null }
  })
}

/**
 * Home carries the card from the announcement until the new year. The reveals are the week's news
 * in an offseason that has little else; past January the winners live on /wpbl/awards and on each
 * winner's player page, which do not expire.
 */
export const LEAGUE_AWARDS_HOME_FROM = '2026-12-06T00:00:00-06:00'
export const LEAGUE_AWARDS_HOME_UNTIL = '2027-01-01T00:00:00-06:00'

export const leagueAwardsOnHome = (now = Date.now()): boolean =>
  now >= Date.parse(LEAGUE_AWARDS_HOME_FROM) && now < Date.parse(LEAGUE_AWARDS_HOME_UNTIL)

/** Whether the results sheet has any league award to print yet. */
export const leagueAwardsAnnounced = (now = Date.now()): boolean =>
  now >= Date.parse(LEAGUE_AWARDS_HOME_FROM)

/** The league awards a player has won, in reveal order. */
export const leagueAwardsWon = (playerId: string, winners: readonly WpblLeagueAwardWinner[]): LeagueAwardResult[] =>
  leagueAwardResults(winners).filter(a => a.winner === playerId)

/** Whether the league has revealed this award by `today` ('YYYY-MM-DD'), so a winner is expected. */
export const leagueAwardRevealed = (a: WpblLeagueAward, today: string): boolean => a.revealOn <= today

/** "Mon, Dec 7" for a reveal date. Noon, so no zone can move it onto another day. */
export const revealLabel = (iso: string): string =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
