import { useEffect, useState } from 'react'
import {
  fetchWpblLeagueAwardWinners, getCachedWpblLeagueAwardWinners, getStoredWpblLeagueAwardWinners,
  LEAGUE_AWARDS_CHANGED_EVENT, type WpblLeagueAwardWinner,
} from './api/leagueAwards'

/**
 * The league's award winners: `read` is null until the first read lands, `shape` is the best guess
 * before then (this browser's last read), for a surface that must reserve room for what is coming.
 * Redraws after an owner write.
 */
export function useLeagueAwardWinners(enabled = true): { read: WpblLeagueAwardWinner[] | null; shape: WpblLeagueAwardWinner[] } {
  const [read, setRead] = useState<WpblLeagueAwardWinner[] | null>(() => getCachedWpblLeagueAwardWinners())
  const [stored] = useState(() => getStoredWpblLeagueAwardWinners())
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const load = () => { fetchWpblLeagueAwardWinners().then(w => { if (!cancelled) setRead(w) }) }
    load()
    window.addEventListener(LEAGUE_AWARDS_CHANGED_EVENT, load)
    return () => { cancelled = true; window.removeEventListener(LEAGUE_AWARDS_CHANGED_EVENT, load) }
  }, [enabled])
  return { read, shape: read ?? stored ?? [] }
}
