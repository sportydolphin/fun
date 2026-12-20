// The answer pages' published top three: where the file is and its shape, in a module that imports
// nothing (Dec 20, 2026). Home's Search card reads the file, and taking these from ask.ts put that
// module and the question parser behind it on every /wpbl first load, over the size budget.
// ask.ts re-exports both, so the edge, the Discord bot and the build script are unchanged.
//
// An unfurl and a search result show the top three without running the page. The edge cannot
// build a board (the engine reads through the browser's client and is too much work for a request),
// so `npm run ask-previews` builds each indexed page's top three with the page's own code
// (`wpblLeaderTop`) and publishes them as one small file that the edge reads from the build.

/** Where the previews are published, and read by functions/wpbl/index.ts and Home's Search card. */
export const WPBL_ASK_PREVIEWS_PATH = '/wpbl-ask.json'

export interface AskPreviewRow { place: string; name: string; value: string; path: string | null }
export interface AskPreviews {
  season: number
  /** By canonical slug: the page's title, the column's label and the top three as the page ranks
   *  them. The title is here for the Discord bot's /ask suggestions, which would otherwise have to
   *  run askIndexedPages, about a hundred parses and over a Pages Function's CPU budget cold. */
  pages: Record<string, { title: string; column: string; top: AskPreviewRow[] }>
}
