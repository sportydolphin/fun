// Dev only: WPBL NOW without signing in. Signed out, the preview gate hides the pages and the
// database returns no stories (RLS, news_can_read()), so a local server shows "Not available".
// With this on, the client gate opens and the news reads return sample stories built from real
// roster moves and Watch videos (devNewsSamples.ts), so the feed, a story and the editor can be
// looked at in a plain local session. Writes still go to the database and are refused there.
//
// A module of its own, import-free, for the reason devFanPhotos.ts gives: the dev menu imports it
// eagerly. Every caller wraps it in `import.meta.env.DEV`, so production drops it.

const STORE_KEY = 'sd:dev-news'

function readPersisted(): boolean {
  try { return sessionStorage.getItem(STORE_KEY) === '1' } catch { return false }
}

let on: boolean = import.meta.env.DEV ? readPersisted() : false

export function devNewsOn(): boolean { return on }

/** Turn the sample feed on or off. Callers reload, since every news read has to be made again. */
export function setDevNews(next: boolean): void {
  on = next
  try { sessionStorage.setItem(STORE_KEY, next ? '1' : '0') } catch { /* non-fatal */ }
}
