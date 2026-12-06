import { useIsAdmin } from '../lib/admin'
import { leagueAwardsVisible } from './leagueAwards'

/**
 * Whether this reader sees the league awards (`LEAGUE_AWARDS_OWNER_ONLY`). A hook of its own so
 * Home and the fan-vote files, which routes.test.ts keeps free of any owner check because the
 * ballot must never be gated, can hide the league card without naming one. It gates the league
 * awards only; the ballot and its results draw for everyone exactly as before.
 */
export function useLeagueAwardsVisible(): boolean {
  return leagueAwardsVisible(useIsAdmin())
}
