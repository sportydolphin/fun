// Bundle budgets, checked by `npm run size` after `npm run build` (ci.yml, the `check` job).
//
// WHY BUDGETS AT ALL. Three quarters of the traffic is a phone, and nothing else in CI notices a
// bundle growing: a new import of a big library into a shared module lands in every visitor's
// first load and every test still passes. Each limit sits about 8% over what main measured on
// Nov 7, 2026, so ordinary work fits and a step change fails. Raising one is fine when the growth
// is wanted; say why in the pull request.
//
// "First load on /wpbl" is what index.html makes a browser fetch before the page can draw: the
// entry script plus every LIVE modulepreload. The MLB links inside <template> blocks are inert
// until the /mlb Pages Function unwraps them (scripts/vite-plugin-wpbl-preload.mjs), so they are
// cut out before counting, or the budget would charge every WPBL reader for MLB.
import { existsSync, readFileSync } from 'node:fs'

const html = existsSync('dist/index.html')
  ? readFileSync('dist/index.html', 'utf8').replace(/<template[\s\S]*?<\/template>/g, '')
  : ''
const firstLoad = [...new Set([...html.matchAll(/(?:href|src)="\/(assets\/[^"]+\.js)"/g)].map(m => `dist/${m[1]}`))]
if (firstLoad.length === 0) throw new Error('size-limit: no dist/index.html scripts found; run `npm run build` first')
// FILES, NOT ONLY BYTES. Google gives up on a page that makes about 250 requests, and until Dec 27,
// 2026 the first load alone was 137 files of a WPBL page's 212 (scripts/chunk-groups.mjs, which made
// it 8). Nothing else in CI sees that number: the pages work and the byte budgets hold.
const MAX_FILES = 20
if (firstLoad.length > MAX_FILES) throw new Error(`size-limit: the first load on /wpbl is ${firstLoad.length} files, over ${MAX_FILES}. See scripts/chunk-groups.mjs.`)

export default [
  // Brotli, size-limit's default and what Cloudflare serves. Nov 7: 396 kB, 110 kB, 1.05 MB.
  //
  // THE FIRST LOAD IS HELD CLOSER, about 4% over the 372 kB measured on Nov 18, 2026, once the auth
  // client stopped loading for signed-out readers (src/lib/supabase.ts). At 8% it
  // had 32 kB of room, and the search parser (league/finderParse.ts and league/finder.ts, about
  // 30 kB brotlied) sat in that room for weeks without failing anything, loaded by every reader for
  // a search few of them typed. `npm run analyze` lists what is in this load, largest first.
  // Lowered from 387 kB on Dec 1, 2026, to about 4% over the 366.7 kB measured once the search hook
  // and MLB's constants table left the first load (docs/LOADING.md), so the 17 kB they freed is not
  // quietly spent by the next import. Lowered to 375 kB on Dec 2, 2026, about 4% over the 360.6 kB
  // measured once Popper (MUI's Tooltip, now src/ui/lazyTooltip.ts) and the player card's tables
  // (src/ui/cardBase.tsx) left it, for the same reason. Raised to 377 kB on Dec 8, 2026, when Home's
  // league awards card began reading its winners from the database (wpbl_league_award_winners) and
  // took it 280 B over in CI (a Windows build reads about 0.8 kB more): main had grown back to the
  // limit since Dec 2, and a reveal that needs no pull request is worth the read. Moving that read
  // behind a dynamic import cost more in chunk glue than it saved. Raised to 380 kB on Dec 9, 2026
  // for the steadied run-expectancy table (src/league/reModel.ts, about 2 kB brotlied), which rides
  // in because Home's MVP race builds the table for the ballot's shortlists. If this needs room
  // again, that race can load on demand, but its slot then needs a pending state of its own or the
  // compare card jumps when it lands.
  // Raised to 381 kB on Dec 10, 2026, when warming the lit search row's sheet before Enter (#502) took
  // it about 130 B over, spread across the entry and a dozen chunks: main had under 100 B left. The
  // warming itself loads on demand (src/wpbl/warmSheet.ts); what stays is the bridge's field and prop.
  // Raised to 382 kB on Dec 11, 2026: main had 30 B left, less than one changelog entry costs, so
  // the Tracking board's label release (v1.346.1) went 60 B over while removing code.
  // Raised to 383 kB on Dec 11, 2026, when each batter's own strike zone (v1.353.0) went 6 B over in
  // CI: its changelog entry, which the entry chunk carries, is most of it.
  // Raised to 384 kB on Dec 12, 2026 for the Players table's Tracked view (v1.360.0), which took it
  // 832 B over in CI with main about 400 B under. The column builder moved out of statColumns.ts into
  // the Stats page's own chunk (stats/trackedColumns.ts), which saved 0.4 kB; what is left is the
  // view's switch option and sort keys in axes.ts, which a link needs on first load, and the changelog entry.
  // Raised to 386 kB on Dec 13, 2026, when the phone's filter chips (v1.364.0) went 1.5 kB over in CI: the
  // Stats skeleton on first load reserves their row with a real chip, and two changelog entries landed
  // the same day. The chip moved into src/ui/filterChipBase.tsx, away from FilterChip's tooltip, which
  // saved 0.3 kB of that.
  // Raised to 387 kB on Dec 15, 2026 for the percentiles share image (v1.376.0), 0.8 kB over main on
  // Windows (386.93 against 386.14). None of the image's code is in it: the player chunk now shares the
  // capture helpers in awardShareCard.tsx with Home, so Rollup splits that module out of Home's chunk
  // into one of its own, and a chunk costs its glue. Loading the sheet lazily cost 5 kB more on first
  // load, not less, because it split the shared modules into more chunks still.
  // Raised to 387.5 kB on Dec 15, 2026 for the scouting hub's Japan source (v1.381.0): main measured
  // 387.19 on Windows, and nameStages in src/ui/names.ts, on every first load, gained a 30 B check
  // that keeps kanji and kana names whole.
  // Raised to 388.5 kB on Dec 16, 2026 for national team stats on WPBL player pages (v1.386.0): main
  // already measured 387.93 on Windows (387.34 in CI), and the player chunk, which a cold /wpbl
  // preloads, gains 0.12 kB, the section's read and its bundled list of who has rows (kept to two
  // numbers a player, no names, for this).
  // Raised to 390 kB on Dec 16, 2026 for MLB moving into WPBL's More menu and the rainbow tab
  // indicator (v1.389.0), 1.02 kB over on Windows: ToolbarNav measuring the lit tab for the sliding
  // stripe, the bottom bar's ring, the wordmark's phone rules and the changelog entry, all in the
  // shell that every page draws. The prefetch of MLB's chunk that WPBL pages no longer start is
  // not counted here, but it was larger than all of this for a reader who stayed a few seconds.
  // Raised to 391 kB on Dec 18, 2026 for a picked player opening as one motion (v1.395.0), 0.14 kB
  // over in CI (390.14 against main's 389.81): the rise marker and the band and meta parts in
  // pickMorph.tsx, which ModalShell imports, and the band's pick target in playerCard.tsx, which the
  // player chunk a cold /wpbl preloads carries.
  // Raised to 392 kB on Dec 18, 2026 for a pick keeping the box's dim until the sheet takes it
  // (v1.395.1): 390.91 kB on Windows, 0.09 kB under, with the scrim's hand-off in pickMorph.tsx and
  // the changelog entry both in the shell.
  // Raised to 393 kB on Dec 20, 2026 for Home's Search card (v1.406.0), 0.19 kB over on Windows
  // (392.19) once its file path and types moved to askPreviews.ts: the card itself, in the Home chunk a
  // cold /wpbl loads. Importing them from ask.ts had put that module and the question parser on the
  // first load too, 1.31 kB over.
  // Raised to 394 kB on Dec 21, 2026 with no code added to it: main stood at 392.9 kB in CI, and a change
  // in /admin alone moved this 0.3 kB, because the file-name hashes inside these chunks compress a
  // little differently in every build. A budget closer than that fails at random.
  // Raised to 398 kB on Dec 27, 2026, when the first load's 137 files became 8 (chunk-groups.mjs): the
  // same modules, 396.36 kB on Windows against 394.71 before, while index.html lost 2.6 kB of preload links.
  { name: 'First load on /wpbl (entry plus live preloads)', path: firstLoad, limit: '398 kB' },
  // The page itself, which since Nov 18, 2026 also carries the entry stylesheet (inlined, so the
  // first paint waits on nothing else) and the static toolbar and titles. Every byte of it arrives
  // before anything can draw, and the URLs of the reads it starts for Home (src/lib/earlyReads.ts).
  // 10.8 kB that day.
  // Raised to 11.7 kB on Dec 11, 2026: main sat 10 B under 11.6, and the asset hashes in the
  // preload links alone move the brotli size by 20 B, so a change that added nothing to the page
  // (results by pitch type, v1.347.0) failed on new file names.
  // Raised to 12.1 kB on Dec 16, 2026 (v1.389.0), 0.33 kB over: the static bar now draws the
  // wordmark on phones, the rainbow stripe in both themes and pins it to the row as the real one
  // does, so a cold load does not change color or move as React takes over.
  // Raised to 12.2 kB on Dec 21, 2026 with nothing added to the page: main stood at 12.06 kB, and a
  // change in /admin alone moved it 54 B through the file-name hashes.
  // Lowered to 9.9 kB on Dec 27, 2026: 9.54 kB once 8 files needed preload links rather than 137.
  { name: 'index.html', path: 'dist/index.html', limit: '9.9 kB' },
  // The shell's own code, every section's. It was the entry chunk until Dec 27, 2026, when
  // chunk-groups.mjs left that file with nothing but the imports.
  { name: 'Shell chunk', path: 'dist/assets/app-*.js', limit: '83 kB' },
  // Raised from 1130 kB on Nov 13, when /admin's live notes console took it 379 B over: a lazy
  // chunk only the owner downloads, so no reader's load moved. Main had grown to the old limit since
  // Nov 7 in ordinary work, which the 8% was for. Raised again to 1200 kB on Nov 20, when /admin's
  // projections tab took it 470 B over: the same kind of owner-only lazy chunk, readers unchanged.
  // Raised to 1240 kB on Nov 30, when the search box's page group took it 775 B over, after three
  // search releases that day had used the rest: the palette's lazy chunk and each section's, so the
  // first load stayed at 377 kB of its 387. Raised to 1280 kB on Dec 2, when the Stats boards' batted-ball
  // columns took it 237 B over: the Stats tab's and the search box's lazy chunks, first load 368 kB of 381.
  // Taking Tooltip out of the first load the same day added about 7 kB of its own: no new code, but the
  // MUI internals Tooltip shares with lazy components (Transition, useSlot, useTimeout) left the shared
  // chunk for small ones of their own, which compress worse and carry import glue. Readers fetch them
  // only on the paths that use them, and the first load fell 6.8 kB.
  // Raised to 1320 kB on Dec 5, 2026, when v1.319.0's search finishes took it 254 B over: the search
  // box's lazy chunk and the changelog's, after a week of search releases, first load 368.6 kB of 375.
  // Raised to 1340 kB on Dec 6, 2026, when /admin's Visuals tab (AdminVisuals.tsx, its controls and
  // tables) took it 93 B over: an owner-only lazy chunk, first load unchanged at 374 kB.
  // Raised to 1350 kB on Dec 8, 2026, when /admin's Awards tab and the league awards read took it
  // 404 B over: mostly an owner-only lazy chunk, first load 375.3 kB of 377.
  // Raised to 1380 kB on Dec 8, 2026, when the answer pages' indexed set and descriptions took it 71 B
  // over (about 270 B in AskPage's and the search box's lazy chunks); first load 376.7 kB of 377, up 39 B.
  // Raised to 1400 kB on Dec 11, 2026, when the pitch explorer (/wpbl/pitches) took it 16.4 kB over:
  // its own lazy chunk (14.4 kB, most of it MUI's Slider, which nothing else used) and the zone
  // drawing split out of the player card's chunk to be shared (4.1 kB). Owner only for now, and lazy
  // when it opens; first load unchanged.
  // Raised to 1410 kB on Dec 11, 2026, when the explorer's league figures, team view, step-through and
  // count mix left it 30 B under here: all in the explorer's owner-only lazy chunk; first load unchanged.
  // Everything but the chart maker's runtime, which has its own line below: an owner-only chunk the
  // size of everything a reader downloads would otherwise use this budget up in one step and hide
  // the next real growth behind a raised limit.
  // Raised to 1413 kB on Dec 12, 2026 for the Players table's Tracked view (v1.360.0), 1.4 kB over in CI:
  // its columns, read and Qualified rule, mostly in the Stats page's lazy chunk.
  // Raised to 1417 kB on Dec 13, 2026 for TrackMan in the search box and the Teams Tracked view
  // (v1.366.0), 2.9 kB over in CI: searchTracking.ts, its own lazy chunk loaded on the first search,
  // and the team join in the Stats page's lazy chunk. First load 385.1 kB of 386, unchanged.
  // Raised to 1420 kB on Dec 13, 2026 for xBA on the play-by-play, the recap's tracked outs and the
  // longest home run in search (v1.367.0), 1.35 kB over on Windows: api/trackedBalls.ts and
  // gameDetail/TrackedOuts.tsx, both off the first load on purpose (the game sheet's and the search
  // box's lazy chunks). First load 385.70 kB against main's 385.74 kB, unchanged.
  // Raised to 1423 kB on Dec 14, 2026 for every tracked stat in search (v1.372.0), 847 B over in CI:
  // the word list and the figures' printing in searchTracking.ts's lazy chunk, loaded on the first
  // search. First load 384.83 kB of 386, unchanged.
  // Raised to 1426 kB on Dec 15, 2026 for pitch types and the pitcher's side in search (v1.373.0,
  // v1.374.0), 650 B over on Windows: searchPitchTypes.ts and api/trackedArsenals.ts, both in the
  // search's lazy chunk, and the arsenal in the tracked-seasons code. First load 385.56 kB of 386.
  // Raised to 1430 kB on Dec 15, 2026 for the percentiles share image (v1.376.0), 3.1 kB over main on
  // Windows: the share sheet and its card, in the player page's lazy chunk. html2canvas still loads only
  // when a reader presses Share.
  // Raised to 1437 kB on Dec 15, 2026 for the scouting hub (v1.377.0), 6.39 kB over in CI: the
  // /scouting page's own lazy chunk and the Scouting tab in /admin's. First load 386.36 kB of 387.
  // Raised to 1438 kB on Dec 15, 2026 for the scouting hub's WBSC events (v1.380.0), 95 B over in CI:
  // the changelog entry, nine country names and the hub's age-from-a-year. First load unchanged.
  // Raised to 1440 kB on Dec 15, 2026 for the hub's Japan source (v1.381.0): main already measured
  // 1438.32 kB on Windows, and the branch adds 0.12 kB (the changelog entry and the kanji check below).
  // Raised to 1442 kB on Dec 15, 2026 for the hub's matcher (v1.382.0), 1.8 kB: the Matches view in
  // the /scouting chunk and the Matcher switch in /admin's. Imported statically into the page: behind
  // its own lazy() it cost 0.9 kB of first load, as Rolldown re-split shared MUI helpers into more chunks.
  // Raised to 1443 kB on Dec 15, 2026 for national team stats on draft pool pages (v1.385.0), 32 B
  // over in CI: the National team section, its event names and the /admin picker. First load unchanged.
  // Raised to 1444 kB on Dec 16, 2026 for national team stats on WPBL player pages (v1.386.0), about
  // 0.2 kB over on Windows: the read and its bundled list of who has rows (wpblNationalTeams.json).
  // Raised to 1449 kB on Dec 16, 2026 for the 2027 draft page (v1.387.0), 4.54 kB over in CI: the
  // /wpbl/draft page's own lazy chunk (the board, the phone list and the pool). First load 388.06 kB
  // of 388.5, unchanged: the page loads only when opened.
  // Raised to 1451 kB on Dec 16, 2026 for the 2026 draft page (v1.388.0), 0.84 kB over v1.387.0 on
  // Windows (which reads about 1 kB above CI): the finished draft's list and its order, in the same
  // /wpbl/draft chunk. First load up 0.09 kB, the draft years in routes.ts.
  // Raised to 1452.5 kB on Dec 16, 2026 for v1.389.0, 336 B over: the same shell code counted in the
  // first load above, nothing in a lazy chunk.
  // Raised to 1456 kB on Dec 17, 2026 for the scouting hub's Sources tab and layout (v1.391.0), 3.19 kB
  // over in CI: the Sources view and its list of publishers, terms and events, in the /scouting chunk.
  // The made-up players behind the dev preview are not in it: that import sits behind
  // import.meta.env.DEV and drops out of a build. First load unchanged.
  // Raised to 1458 kB on Dec 17, 2026 for tracked Leaders cards and Find stats (v1.394.0), 1.55 kB
  // over in CI: the stored fields in the finder engine, the Leaders view tabs and finderStored.ts.
  // First load 389.14 kB of 390.
  // Raised to 1459 kB on Dec 18, 2026 for a search pick laid out before it grows (v1.394.1), 459 B over
  // in CI: usePickReveal and the transition it starts by hand, in the shell's own pickMorph.tsx, since
  // every panel and sheet imports it. First load 389.84 kB of 390.
  // Raised to 1460 kB on Dec 18, 2026 for a picked player opening as one motion (v1.395.0), about 0.2 kB
  // over main: the band and meta parts and the rise marker in pickMorph.tsx, and the ghost's band and
  // meta copies in pickStart.ts, which loads with the search box. About 0.33 kB of it is on the first
  // load (see that budget's note).
  // Raised to 1461 kB on Dec 18, 2026 for a pick keeping the box's dim until the sheet takes it
  // (v1.395.1), 267 B over locally: the scrim and its hand-off in pickMorph.tsx and `takeScrim` in
  // pickStart.ts. First load 390.91 kB of 391.
  // Raised to 1463 kB on Dec 19, 2026 for Bests' Pitch and Batted ball grains (v1.396.0), 99 B over in
  // CI: BestsTracked.tsx and PitchTypesCard.tsx, both lazy, less the retired Tracked board and its
  // expected-stats cards. First load unchanged.
  // Raised to 1469 kB on Dec 19, 2026 for the player page's Strike zone chart (v1.401.0), about 5 kB
  // over locally: player/ZoneMap.tsx in the player chunk and derive/zoneMap.ts, which the
  // tracked-seasons module carries. First load unchanged.
  // Raised to 1471 kB on Dec 19, 2026 for the Watch page's Next card and game standouts (v1.405.0),
  // 1.08 kB over in CI: NextCard, StandoutLine and watch/standouts.ts in the Watch video chunk.
  // First load unchanged.
  // Raised to 1473 kB on Dec 20, 2026 for Home's Search card (v1.406.0), 1.28 kB over locally: the
  // card, askPreviews.ts and the search-open request's query. First load 392.19 kB, raised above.
  // Raised to 1477 kB on Dec 20, 2026 for WPBL NOW's editing in place, 3.05 kB over in CI: the
  // attach panel, the transaction picker, the video embed and the draft stash, all in the tester-only
  // news chunks. First load unchanged.
  // Raised to 1479 kB on Dec 20, 2026 for WPBL NOW's reactions, one-listing feed and story videos
  // (#604), 21 B over in CI after StoryRow left news/ui.tsx so Home's card stopped carrying it: the
  // reaction buttons, StoryRow and the thumbnail, in the tester-only news chunks. First load down
  // 0.9 kB from the PR's first build, back under its limit.
  // Raised to 1482 kB on Dec 21, 2026 for the projections' TrackMan blend, draft pool, replacement
  // center and team strength (#606), 51 B over in CI before the last two and 2.03 kB over on Windows
  // after them: derive/projections.ts and the /admin Projections tab, both in /admin's lazy chunk.
  // First load unchanged.
  // Raised to 1483 kB on Dec 21, 2026 for the projections' draft board and projected standings (#607),
  // 474 B over on Windows: the two cards and `seasonOdds`, in /admin's lazy chunk. First load unchanged.
  // Raised to 1502 kB on Dec 21, 2026 for the game replay (#610), 16.92 kB over in CI: 14.2 kB of it
  // is its own lazy chunk (the screen, the field timeline and the frames), which only /admin's Replay
  // tab loads. First load 392.92 kB of 393.
  // Raised to 1507 kB on Dec 21, 2026 for WPBL NOW's story page, 4.08 kB over on Windows: the player
  // card, the related stories and the page's loading state, in the tester-only news chunk. First load
  // unchanged.
  // Raised to 1510 kB on Dec 21, 2026 for the replay's broadcast, 1.8 kB over on Windows: the timing and
  // the video player, in the same /admin chunk. First load unchanged.
  // Raised to 1514 kB on Dec 22, 2026 for the replay's throws, 2.02 kB over on Windows: who fielded and
  // threw (playFielding.ts), the drawing of it (fieldMotion.ts) and the ball's whole path, in the same
  // /admin chunk. First load unchanged.
  // Raised to 1516 kB on Dec 22, 2026 for what happens between the replay's pitches, 489 B over on Windows:
  // the pickoff throws, the steals on their pitch and the runner going, in the same /admin chunk.
  // Raised to 1525 kB on Dec 22, 2026 for the draft page's order, rosters and pool tables, 7.1 kB over on
  // Windows with main 765 B under: 4.2 kB is the pool's columns, filter and sorting in the draft page's
  // own chunk, the rest the rosters table it shares with the Rosters page. First load unchanged.
  // Raised to 1527 kB on Dec 23, 2026 for the draft console (v1.413.0), 427 B over in CI: the console in
  // /admin's lazy chunk, and the draft page's poll in its own. First load within its limit.
  // Raised to 1530 kB on Dec 24, 2026 for the Scores filters, 1.8 kB over on Windows with main at the
  // limit: the filters and one more chunk's glue, since the Scores skeleton left the tab's module. That
  // split took about 3 kB off the first load. Raised to 1532 kB the same day for a finished game's pitch
  // locations (gameDetail/AtBatPitches.tsx), 180 B over, in the game page's lazy chunk.
  // Raised to 1534 kB the same day for the draft start alert (v1.418.0), 71 B over: the draft page's
  // button, its Settings switch, and the owner's send in /admin's lazy chunk. First load within its limit.
  // Raised to 1540 kB the same day for the replay on a phone, 4.1 kB over on Windows: its own layout, full
  // screen and the odds behind the slider, all in the /admin chunk. First load within its limit.
  // Raised to 1543 kB the same day for the replay's public page, 597 B over on Windows: the page, one game's
  // odds, and the replay's screen in a chunk of its own now that two pages load it. First load within its limit.
  // Raised to 1545 kB on Dec 25, 2026 for the draft rehearsal's fixes (v1.420.0), 645 B over on Windows with
  // main at the limit: the console's retry in /admin's lazy chunk and the draft page's order in its own.
  // First load within its limit.
  // Raised to 1548 kB on Dec 26, 2026 for WPBL NOW comments, 1.4 kB over on Windows with main 0.6 kB under:
  // the thread, its form and its actions, in the news page's lazy chunk. First load within its limit.
  // Raised to 1552 kB the same day for WPBL NOW's public pages, 2.3 kB over on Windows: News on player and
  // team pages in a chunk of its own, and the split that needed. First load within its limit.
  // Raised to 1555 kB the same day for player links and Bio (v1.421.0): the review on /admin and the player
  // page's section, both in lazy chunks. First load within its limit.
  { name: 'All JavaScript', path: ['dist/assets/*.js', '!dist/assets/vegaRuntime-*.js'], limit: '1555 kB' },
  // Vega and Vega-Lite, loaded by /admin's Visuals tab (src/wpbl/visuals/vegaRuntime.ts) and by
  // nothing else. Its own line so a reader-facing import of it shows up as the first load failing,
  // and an upgrade that doubles it shows up here. About 5% over the 227 kB measured on Dec 6, 2026.
  { name: 'Chart maker runtime (admin only)', path: 'dist/assets/vegaRuntime-*.js', limit: '240 kB' },
]
