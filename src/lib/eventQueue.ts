// Analytics rows held for a moment and written as ONE insert, rather than one request per event.
//
// A page load fires a burst: six `events` inserts in the first 100ms of /wpbl, each its own
// request on the same Supabase connection as the reads the page is waiting on, and each a separate
// RLS-checked insert on the server. Held for a second, they go as one array insert.
//
// THE COST IS THE PAGE BEING LEFT INSIDE THAT SECOND, when an ordinary request is canceled with
// it. So a hidden page or a `pagehide` flushes at once through `sendOnExit`, which must be a
// request the browser lets outlive the page (a keepalive fetch, see analytics.ts). Kept free of
// the supabase client so the timing can be tested: `track` itself returns early under Vitest.

// AND NOTHING IS WRITTEN UNTIL THERE IS A SIGN OF A PERSON (`waitForReader`). Crawlers that render
// the page under an ordinary browser's name pass every name check, and keep no storage, so each page
// they open was a new reader: over the 30 days to Dec 26, 2026, 74 of the 87 "readers" of a video
// page loaded it, sent two events within two seconds and never came back. The rows are held until the
// caller says a person is there (`release`: a tap, a key, ten seconds open, see analytics.ts) or the
// page is left the way a browser leaves one, which a crawler killing its page never does.

export interface EventRow {
  event: string
  props: Record<string, unknown>
  path: string | null
  user_id: string | null
  session_id: string
}

export interface EventQueue {
  push(row: EventRow): void
  /** Write what is held now, as an ordinary request. */
  flush(): void
  /** Write what is held now, plus `extra`, as a request that survives the page. */
  flushOnExit(extra?: EventRow): void
  /** A person is here: write what was held for one, and hold nothing on that account again. */
  release(): void
  /** The page is about to reload itself. Rows still waiting for a person are dropped: the reloaded
   *  page reports the visit again, so writing them would count it twice, and a crawler once. */
  dropWaiting(): void
}

export function createEventQueue(
  send: (rows: EventRow[]) => void,
  sendOnExit: (rows: EventRow[]) => void,
  holdMs = 1000,
  waitForReader = false,
): EventQueue {
  let waiting = waitForReader
  let rows: EventRow[] = []
  let timer: ReturnType<typeof setTimeout> | null = null
  const take = (): EventRow[] => {
    if (timer) { clearTimeout(timer); timer = null }
    const out = rows
    rows = []
    return out
  }
  return {
    push(row) {
      rows.push(row)
      if (!timer && !waiting) timer = setTimeout(() => { const r = take(); if (r.length) send(r) }, holdMs)
    },
    flush() { if (waiting) return; const r = take(); if (r.length) send(r) },
    flushOnExit(extra) {
      const r = take()
      if (extra) r.push(extra)
      if (r.length) sendOnExit(r)
    },
    release() {
      if (!waiting) return
      waiting = false
      const r = take()
      if (r.length) send(r)
    },
    dropWaiting() { if (waiting) take() },
  }
}
