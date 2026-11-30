import { supabase } from '../lib/supabase'

/** How many players the empty search box lists under "Most searched". */
export const MOST_SEARCHED = 3

/**
 * The players other readers picked from search results over the last 30 days, most browsers first
 * (`wpbl_most_searched`, migration 20261130021742). The function leaves out the owner's browsers and
 * any player only one browser picked, so the list says nothing about one reader.
 *
 * Asked once per page load: the box opens a few times a visit, and the answer moves over weeks.
 * A failure is an empty list, and the box falls back to the WAR leaders.
 */
let asked: Promise<string[]> | null = null
export function fetchWpblMostSearched(): Promise<string[]> {
  // Called inside the promise, so a client that throws as it is called (a test's stand-in without
  // `rpc`) is a failed read like any other rather than an error that takes the search down with it.
  asked ??= Promise.resolve()
    .then(() => supabase.rpc('wpbl_most_searched', { days_back: 30, lim: MOST_SEARCHED }))
    .then(({ data, error }) => {
      if (error) throw error
      return ((data ?? []) as { player_id: string }[]).map(r => r.player_id)
    })
    .catch((e: unknown) => {
      console.warn('[wpbl] fetchWpblMostSearched failed:', e instanceof Error ? e.message : e)
      asked = null
      return []
    })
  return asked
}
