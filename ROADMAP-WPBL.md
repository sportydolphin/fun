# WPBL Roadmap

> Living document: a menu of ideas, not a contract. Reorder/drop freely.
> **The order across every roadmap is [ROADMAP-PRIORITIES.md](ROADMAP-PRIORITIES.md)** (Oct 16, 2026).
> This file is the detail and the reasoning behind its items.
> Companion doc: **[ROADMAP.md](ROADMAP.md)**: the MLB section, which runs on its own
> calendar and its own priorities. Nothing here blocks anything there.
> Tags: 🎯 casual · 🔬 serious fan · 🎮 fun/game · ⚙️ infra
> Last updated: **Oct 10, 2026**, with the audit (CI, crons, dependencies, the database and two
> weeks of `events`): a site-wide ops list, and three items added to the winter order.
> Last reviewed for handoff: **Oct 2, 2026** (doc accuracy only; priorities unchanged since Sep 27).
> Last checked against production: **Sep 24, 2026**. The season is over (40 finals, the last on
> Sep 22), the feed has gone quiet, and every surface below is in its offseason shape.
> Last realigned: **Sep 24, 2026**, for the offseason (see the realignment log). The experiments
> flag now hides exactly one thing, the steal card on Run value; the mobile bottom nav shipped to
> every phone on Sep 14, so the flag notes that follow are history.
> Before that **Sep 1, 2026**, when the desktop rebuild (#0) finished and shipped as v1.58.0,
> which empties the top of the list five days before the regular season ends. Before that
> **Aug 20, 2026**, against traffic data for the first time (see "What the traffic says"), revised
> again later the same day when 1b turned out not to be blocked (see its entry). The bracket and
> the seeding race are both out from behind the experiments flag now and live for everyone (the
> race came off on Sep 1, v1.59.0), which leaves the flag holding two things: the steal card on
> Run value, and the mobile bottom nav (the Findings board was folded into Run value on Sep 10,
> v1.80.0, and the steal card went with it).
> Before that Aug 17, 2026. Teams tab, Settings and an accessibility pass shipped
> as v1.45.0 (see the shipped log); favorite-team + theming remains built and parked (see
> "Parked, with reasons"); before that, split out of `ROADMAP.md` and reprioritized around
> the season clock (see the realignment log at the end).

---

## The clock: read this before prioritizing anything

**The 2026 season is over.** The regular season ended Sep 6, the final on Sep 22, and the league's
feed has nothing new until spring 2027 (no date announced). The ingest has dropped to its
off-season cadence and turns itself back on as a published 2027 schedule approaches
(`wpbl_ingest_due()`), so nobody has to remember to reschedule it. The whole season is exported
to the archive in git as of the final game (40 finals, 6,983 rows).

That changes how every item is graded. The September test was **season-locked vs durable**;
season-locked work has now missed its window and waits for 2027, and it should be built in the
spring against the new feed rather than now against a guess of it. **Everything built this winter
is durable or it is nothing**: the question for each item is whether it is a reason to open
`/wpbl` in November.

Dated things left (the league's own offseason dates, applications through free agency, are in
[ROADMAP-PRIORITIES.md](ROADMAP-PRIORITIES.md), "The 2027 offseason calendar"):

- ~~**Oct 1, 2026**: the fan-award results come off Home and the season card goes full width.~~ ✅
  *Happens on its own at `AWARDS_RESULTS_UNTIL` in `awards.ts`; nothing to do.*
- **Spring 2027, before the first game: rethink the Bluesky integrations.** What runs today is
  two posters (a recap with a box-score image for every final, a "starting soon" reminder before
  each first pitch) and the mention watcher's search, which since Sep 27, 2026 reports only posts
  naming sportydolphin (`LEAGUE_LEADS` in `scripts/watch-wpbl-mentions.mjs`). Decide what the
  account is for before the posters wake up with the season: whether league talk should come
  back into the watcher, and what beyond recaps and reminders is worth posting (the offseason
  visuals, player share cards, milestone posts, a custom feed of WPBL posts, replying by hand to
  what the watcher finds). Nothing measures the account yet, so start by reading what the season's
  posts actually drew.
- **Spring 2027, before the first game**: re-verify every feed assumption in CLAUDE.md's Traps
  before trusting a season total. The league minted new team and player ids for the postseason,
  changed the ERA basis mid-season and caps `/games` silently; any of those can change again over
  a winter. ✅ `wpbl-postseason-check` fails on missing secrets the way the archive and sitemap
  jobs do (Nov 6).

*(The September clock, which counted down to Sep 6 and Sep 22 and graded the list through the
season, is retired; it is in git history.)*

---

## Where the section stands

**Live surfaces, in their offseason shape (Sep 24, 2026):** Home (the champion banner, the season
card, fan-award results until Oct 1, a fan-photo gallery card, the latest post from either writer,
the bracket without its odds, leaders, standings) · Schedule · Standings · Stats, one row of board
tabs (Leaders, Players, Teams, Bests, Find, Analysis, the last holding Run value, Pitch by pitch,
Draft and Tracked) over one Hitting / Pitching / Fielding switch · Teams and team pages · Game
Center (recap with a win probability graph, box score, play-by-play with the situation after every
play with a Clip button on the plays the league filmed, pitch data, story and recap links from
outside writers, the game's videos and clips) · Player pages at
`/wpbl/players/<slug>` with a regular / playoffs / both scope, a fan-photo strip and the player's
clips, opening as an
overlay over whatever page they were tapped on · standalone pages off the More menu and the footer
(one list, [`morePages.ts`](src/wpbl/morePages.ts)): `/wpbl/season` (the recap: final standings,
the standings race, runs by inning, the postseason and its best performances, a Watch card),
`/wpbl/reading` (both writers' posts, see [docs/READING.md](docs/READING.md)), `/wpbl/watch`
(a front page, every game's highlights, condensed game and broadcast, the league's Shorts split into
plays and clips, the podcast, best games and biggest plays ranked by win probability, each player's clips, and a page
for each video at `/wpbl/watch/<id>` with Up next and resume),
`/wpbl/photos`
(fans' photos and the Commons archive), `/wpbl/league` (the primer only), Scorigami, Compare, the
players index, the glossary, and Data sources · search · short share links (`/p`, `/g`) · push
reminders · a fan Discord integration (board, final-score box scores, highlight reels and Shorts,
`/player` with postseason stats) · Bluesky recaps and game-start posts.

**Data:** the `wpbl-ingest` edge function mirrors the league's public feed
(`stats.womensprobaseballleague.com/v1`) into Supabase on a 2-minute cron: games,
box-score lines, play-by-play, TrackMan pitch tracking, ingest-health rows. Public-read
RLS, service-role writes. Birth dates come from a community sheet
(`scripts/ingest-wpbl-birthdays.mjs`), not the feed. The league's scoring has errors in it and
the league is not reachable to fix them at source, so a nightly job checks the play-by-play
against the rules of baseball and our own corrections are applied as a read-time overlay
(`wpbl_play_corrections`), never written into the mirror.

**What it does NOT have:** baserunning or wins added on the player card (both are on Run value
since Oct 11, and the MVP race deliberately still prices only the plate and the mound), and a
reason to come back more than once a month
between now and spring. Reading and the photo gallery are the only surfaces that still change in
the offseason, and both change only when somebody else publishes.

---

## What the traffic says (Aug 20, 2026)

Read from `events` over the 14 days to Aug 19, which is the first time this list has been
prioritized against measurement rather than judgment. Counting rules in
[`docs/ADMIN_ANALYTICS.md`](docs/ADMIN_ANALYTICS.md): "browsers" are localStorage ids, not people.

- **The section is the site.** 18,213 WPBL events across 2,036 browsers, against 768 MLB
  events across 33. Whatever the next three weeks are spent on, it is not `/mlb`.
- **Growth is real and accelerating.** Aug 19 was the biggest day on record at 548 browsers,
  against 55 to 76 a day in the first week of measurement.
- **Opening a player page is the retention event.** Return rate by what a browser did on
  its first day: neither Game Center nor a player page, 7.8% (n=1,354) · Game Center only,
  35.7% (n=476) · **both, 76.5% (n=162)**. Correlation, not proof of cause, but a tenfold
  gradient is not noise, and nothing on the list was aimed at it.
- **Home is where they are lost.** 670 of 2,037 browsers fired exactly one event, and for
  554 of them that event was the Discord card's own impression. They landed, the card
  rendered, they left. Note the card was retired on Aug 19, so that bounce is now
  **unmeasured**: anything new on Home should carry its own impression event.
- **Retention is falling as reach grows.** Aug 5-9 cohorts returned at 41-54%; Aug 13-18
  cohorts at 12-20%. Acquisition is outrunning conversion, which is what strangers off a
  search result look like.
- **They come for the numbers.** First tab a session opens: stats 206, schedule 196,
  standings 122, teams 62. Stats is the most-used surface in the section.
- **Swipe earned its keep.** 3,020 pill taps to 1,141 swipes: 27% of all tab changes.
- **Teams landed.** 703 browsers saw the "new" dot, 139 tapped it, a 20% click-through, and
  the tab now runs 588 views from a standing start.
- **Discord is the durable channel; push is not.** 137 of 1,780 browsers who saw the invite
  joined (7.7%). Against that: 12 push subscriptions across 11 users, and one per-game
  reminder row in the whole table.
- **The media shelf is seen and not used.** 575 browsers saw Reading, 39 clicked through, 3
  opened a photo. Whatever it is, it is not the retention lever.

**What this reorders.** Daily standouts (#5) and the seeding race (#1c) move up, not because
they are cheap but because they are the only two items that put a player-page entry point on
the screen where the audience is currently lost. Anything that makes a name tappable is worth
more than it looks. *(#5 was dropped on Sep 1 as a card the section already has. The reasoning
in this paragraph survived it and became #5b, which is the same aim at a fraction of the cost:
Home's one player name currently opens a box score.)* The primer (#4) and SEO (#3) hold, aimed at a cold audience returning at
12 to 20%.

---

## The Oct 10, 2026 audit ⚙️

Read from CI, the cron runs, `npm outdated`, the database and the `events` table over the 14 days to
Oct 10. The ops list is site-wide: it lives here because neither roadmap owns the shell, and
[ROADMAP.md](ROADMAP.md) points here rather than copying it.

**Traffic.** WPBL sessions a week: 1,544 (week of Sep 7), 1,408, 973, 508, **350** (week of
Oct 5). MLB rose to 178 in the week of Sep 28 on its own postseason, then 71. WPBL pages by
sessions over the 14 days: Home 650, Stats 179, players 155, games 104, **Compare 76**, Teams 57,
Schedule 43, the season recap 38. Compare at fifth, with no work since it shipped, is the one
surprise; it is item 6 of the winter order now. Every figure here carries the dev-server rows
item 2 describes, which is why that item comes first.

**Ops, in order:**

1. ✅ **RetroWPBL moved its data, and three jobs went red together** (fixed Oct 10). On Oct 9 the
   repo took Retrosheet's download layout and put every folder under `alldata/`, so
   `events/2026SFF.EVW` answered 404 and `wpbl-retro-sync`, `wpbl-play-gap-fill` and
   `wpbl-retro-stats-check` failed every run after. `RAW` in `check-wpbl-retro-stats.mjs` (which
   the gap fill imports) and the sync's own copy now point at `alldata/`; all three pass locally,
   and the stats check is clean against its baseline.
2. ✅ **Keep the dev server out of `events`** (the gate and the build tag shipped Oct 10; the
   triage below is open). `track()` refused a test run but not `npm run dev`,
   which talks to the production project, so every local session writes real rows. 234 of the 286
   `app_error` rows in the 14 days were HMR crashes against `localhost:5173` (`useShellZ is not
   defined`, "doesn't provide an export named"), which buries Site health on `/admin` and inflates
   every session count. Now `silenced()` in `analytics.ts` refuses a DEV build (opt back in with
   `localStorage.sdDevTrack = '1'`), and `app_error` carries `build`, the entry script's name.
   **Open:** triage what is left once a week of tagged rows has landed (a row with a `build` is a
   reader's), which looks real but could not be told from dev before:
   "Rendered more hooks than during the previous render" (`where: app`, a conditional hook), a
   lazy import resolving to `undefined` (`$._result is undefined`, 8 rows), `seasonStat.volume.toFixed
   is not a function`, `onPage is not a function`, and a temporal-dead-zone read of `desktopNow`.
   **Triaged Oct 20:** a week of tagged rows held 5 reader crashes in 5 sessions, every one the lazy
   import resolving to `undefined`, and the other four suspects never appeared (they were dev). It
   was our own `vite:preloadError` listener: canceling the event makes Vite resolve the import
   with `undefined`, so `lazy()` threw in the second before the reload landed (each session then
   logged a clean `chunk_reload`). The boundary now asks `reloadUnderway()` and shows "Loading the
   latest version" instead of reporting a crash.
3. ✅ **Field layout shift is poor on MLB desktop and middling everywhere else** (the attribution
   shipped Oct 11; the fixes are open). `web_vitals` p75 over the 14 days (production builds only,
   so this one is not polluted): WPBL 0.149 on a phone and 0.154 on a desktop, MLB 0.182 and
   **0.270**, where Google's lines are 0.1 good and 0.25 poor. The sweep's baseline is empty because
   it measures the load; the field metric is the worst burst across the whole visit, so these
   shifts come after first paint: a tab switch, a sheet opening, a card arriving late. Every report
   now names its largest shift (the element, the heading of its box, and the route the reader was
   on when it moved), and Page speed on `/admin` ranks them. **Open:** read that list once a week
   of reports has landed and fix the top few. 70 loads in the 14 days were over 0.1, so a week is
   about 35 named ones.
4. ✅ **Database headroom** (Oct 11). 332 MB by then, not 254: `mlb_batting_lines` had reached
   100 MB and `mlb_pitching_lines` 37 MB. `events` now keeps 90 days of raw rows, each UTC day rolled
   into `events_daily` first (the first delete is due Nov 3), and pg_cron forgets runs older than a
   week, which took `cron.job_run_details` from 112k rows to 15k and, after one VACUUM FULL by hand,
   from 49 MB to 4.5 MB (the database to 305 MB). Both on pg_cron, in
   `20261011034522_events_rollup_and_retention.sql`. The limit is the Pro plan's 8 GB disk under the
   spend cap (checked Nov 1, 2026), with the MLB line tables still the biggest thing on it before the plays
   mirror, not analytics. `events_test` (9 MB) is the test-run quarantine and stays.
5. ✅ **Actions off Node 20** (Oct 11). `checkout`, `setup-node` and `upload-artifact` moved from
   v4 to v7, their Node 24 majors, in all 38 workflows. `daily-bots.yml` also ran its own scripts on
   Node 20, past end of life since April; it is on 22 with everything else. The deploy-key pushes
   (sitemap, archive, feature requests) are the part CI cannot exercise: watch their next runs.
6. **Dependencies.** ✅ **Done Oct 13.** Patch and minor as one pull request (#75), then every major
   one commit at a time: React 19, MUI 9, Vite 8 with plugin-react 6 and esbuild 0.28, ESLint 10
   with react-hooks 7 and globals 17, TypeScript 7, jsdom 29, jest-dom 7, web-vitals 6. Three
   things were left as decisions rather than finished:
   - **Two TypeScripts.** The typecheck runs 7 (2s against 13); `typescript` stays at 6.0 because
     typescript-eslint parses through the JS API that 7 does not have. See docs/CI.md.
   - **An npm override for jsx-a11y**, whose peer range stops at ESLint 9. Drop it when a release
     declares 10.
   - **react-hooks 7 reports 314 findings under its recommended set**, almost all React Compiler
     readiness (138 refs read during render, 117 setState in an effect). Only the two rules the
     lint already named are on. The one real defect among them (components declared inside a
     parent, remounting every render) is fixed. Turning the rest on is its own sweep, and only
     worth it if the React Compiler is adopted.
   Vite 8 also splits the entry into about 60 preloaded chunks where Rollup made one, about 5%
   more initial JavaScript; left at the default, since hand-written chunk groups once blanked the
   page.
7. ✅ **Rehearse the spring.** *Built Nov 6, 2026 as `npm run rehearse` (scripts/rehearse-wpbl-feed.ts):
   no scratch schema, because the archive holds our tables rather than the raw feed. It runs the live
   feed through `transform.ts`, the ingest's rules with the database taken out, and diffs every row
   with `archive/`. The 2026 baseline matches row for row except TrackMan, whose `/activity`
   endpoint now answers `401 missing api key`.* The plan as written: Replay the archived 2026 feed through `wpbl-ingest` into a scratch
   schema and diff it against the mirror, so the feed re-verification on the clock above is a run
   rather than a reading of CLAUDE.md. (`wpbl-postseason-check` failing on missing secrets, once part
   of this item, is ✅ done Nov 6.)
8. **Open data, and something to embed** 🎯. A `/wpbl/data` page offering the 2026 season as CSV
   (and Retrosheet-style event files where RetroWPBL's permission covers it), credited, and an
   embeddable standings and box-score widget for the two writers. Links are the brake on search
   (#3), and a dataset and a widget are the two things other sites link to without being asked.
   The JSON is published since Nov 7, 2026 at `/data/wpbl/index.json`; the page and the CSV since
   Nov 8 (`/wpbl/data`). The widget is left.
9. **Google Play.** A signed build works on a device; what is left is Play's own process
   ([docs/ANDROID.md](docs/ANDROID.md)).

---

## Priorities (set Oct 12, 2026)

*Superseded Oct 16, 2026 by [ROADMAP-PRIORITIES.md](ROADMAP-PRIORITIES.md), which merges this
list with MLB, the World Cup, the UI overhaul and photo tagging. Kept for the reasoning.*

Site-wide, both sections. ROADMAP.md points here. Everything in P0 to P2 lands well before the 2027
WPBL season.

**The live order is on `/admin` → Roadmap** (the `roadmap_items` table, owner only), from Oct 13,
2026: add, reprioritize, reorder, mark done and delete there, without a commit. It was seeded with
this section as it stood that day plus the engineering backlog below. This section is the snapshot
and the reasoning; where the two disagree, `/admin` is the order.

**Engineering backlog (added Oct 13, 2026).** Tiered on `/admin`; the reasons in brief:
- *P2, spring readiness.* ~~A feed contract in `wpbl-ingest` (valibot or zod), so a renamed
  `game_type`, a missing `completed_at` or a short `/games` list throws instead of logging
  `ok: true`. `summary.errors` meaning failure, plus a freshness alarm that DMs the owner on
  Discord for a scheduled game past first pitch with no live row (`admin-health-alert` already
  pushes on both, so this is the second channel). A column-partition test from
  `supabase gen types` asserting `LIVE_GAME_COLUMNS` and the immutable list cover exactly
  `wpbl_games`, and the same for the line column lists, which turns that trap into a CI failure.~~
  ✅ **done Oct 17, 2026**, three ways different from the plan. The contract (`feed-contract.ts`)
  reports a break into `summary.errors` and keeps ingesting rather than throwing, because a renamed
  `game_type` breaks every row and throwing would stop the mirror; only a list with no `count`
  stops the pass. The Discord channel is the ops webhook (`DISCORD_ALERTS_WEBHOOK_URL`), not a DM,
  since no owner DM plumbing exists; it carries every health page, the never-started alarm
  included. The partition test replays the migrations rather than `supabase gen types`, so CI needs
  no database; it found `tracking_checked_at` in neither list (ingest-only, now named as such).
  Deployed Oct 20, 2026; the first run under it was clean (`ok: true`, 40 games, no errors).
- ✅ *P2, Nov 7, 2026.* Past seasons frozen as static JSON: the weekly `archive/` in git, now
  published at `/data/wpbl/` (`index.json` first) as the open-data download. The site keeps
  reading Supabase behind Cloudflare's cache; switching it to the files would touch every bulk
  read to save little on a season this small. A `size-limit` bundle budget in CI
  ([docs/CI.md](docs/CI.md#bundle-budgets)). `knip` was already in.
- *P3.* Prefetch on link hover or visibility. ~~Archive old MLB line tables to R2~~ (done Nov 8,
  2026: [docs/MLB_LINES_ARCHIVE.md](docs/MLB_LINES_ARCHIVE.md)). Replace `html2canvas` (unmaintained) with `modern-screenshot` or
  `html-to-image`. `@tanstack/react-virtual` for the stats table and Watch once two seasons double
  the rows. ~~`fast-check` property tests for `derive/`~~ (done Nov 23, 2026:
  `deriveProperties.test.ts`, with `rankAgreement.test.ts` holding the card's ranks to the boards,
  both over every archived season). A DuckDB-WASM SQL sandbox on the open-data page, over the frozen season files.

**P0**
- **Multiple seasons** (✅ built Oct 13; the spring leftovers are below). Every WPBL surface assumes one season: year menus, career totals,
  standings, the boards, slugs, the archive. 2027 breaks all of them on its first game. Build it
  this winter with the spring rehearsal (ops item 7) as its test.
  **Built Oct 13** (see the trap in CLAUDE.md): the season on screen (`SeasonContext.tsx`, the
  newest year with a final), `?season=` and a year menu on Standings, Stats, Teams, team pages and
  the series pages, every board and page cut to one year, Home and previews pinned to the current
  season, a Career option on the player card, one recap per year at `/wpbl/season/2026` (the bare
  URL is the latest finished one), year-aware titles and canonicals, the share and Discord cards
  and the run-environment job on the current season, and a dev switch that clones 2026 into a
  fake 2027. **Finished the same day:** the archive writes one `archive/wpbl-<year>/` per season
  (rows filed by their game's year) and `archive/wpbl/` for the teams, players and links; Compare
  has the year menu, on the address like the series pages; the Home gallery card is "Gallery",
  since it samples every year; and the offseason skeleton ends on the next Opening Day, which the
  loaded Home remembers from the schedule (`offseasonCalendar.ts`), rather than running until
  `POSTSEASON_SCHEDULE` is replaced. **Left for spring:** `POSTSEASON_SCHEDULE`, `PICKEM_SEASON`
  and the award constants are 2026's and wait for the league's 2027 calendar (a first visit before
  then still guesses the offseason frame for one load); the rehearsal (ops item 7) is the real test.

**P1**
- **The worst layout shifts** (ops item 3). Started Oct 12 from the field reports, by path: the
  WPBL desktop panel, `/wpbl/stats` on a desktop, the WPBL to MLB switch on a phone, and MLB Home
  on a desktop. Reproduced with Playwright at 4x CPU throttle, clicking and scrolling, which is
  what the sweep does not do. **Fixed Oct 12:** a cold WPBL player or game address drew Home's
  skeleton, then the page at another width (now the page's own frame from the first frame); the
  photo, clip and reading blocks under a player landed before the stats and were pushed off the
  screen; the honors row grew the band late; the season line dropped its rank row between two
  reads; the win probability chart had a `null` fallback; MLB's bracket skeleton held four series
  in the LCS. Cold player pages went from 0.10 to 0.23 down to about 0.02, game pages 0.09 to
  0.01, the phone switch to MLB 0.11 to 0.03. **Read Oct 20** (a quiet week: 32 reports): WPBL's
  p75 is 0.013 on a phone and on a desktop, and no WPBL load passed 0.1, so `/wpbl/stats` needs
  nothing. The one offender was the MLB player page: a cold address drew the empty search view,
  then a spinner the contract and links drew under, then the card landed above them (0.39 on a
  phone, 0.31 on a desktop). **Fixed Oct 20:** the card draws from the address's id at once, its
  loading state is the card drawn empty, and the player pages are in the sweep (about 0.03 now).
- **Google Play release** (ops item 9). Close; only Play's process is left.
- ~~Wins added and baserunning on the player card and Compare (item 8 below)~~ ✅ done Oct 15, v1.165.0.
- ~~Dependencies (ops item 6)~~ ✅ done Oct 13, patch, minor and every major.
- Crash triage (ops item 2), once a week of tagged rows is in.

**P2**
- **iOS** ([docs/IOS.md](docs/IOS.md)): a much bigger build than Play, done before the season.
- Spring readiness: the Traps re-verified (run `npm run rehearse` when the feed wakes), the Bluesky
  rethink. The rehearsal and `wpbl-postseason-check` failing on missing secrets are ✅ done Nov 6.

**P3**
- `/wpbl/data` and the embeddable widget (ops item 8).
- MLB plays and pitches. **None are stored yet** (checked Oct 12): the mirror is box-score lines
  only, 2000 to 2026, about 196 MB of a 344 MB database. Mirror 2026 and measure before any backfill.
- MLB Draft board, the Visuals list, the data-mining list, portrait rights.

**Parked:** Call the Play, pick'em (2027 Opening Day), favorite-team theming, "This day in the
inaugural season" (Aug 2027), rolling form, WPBL streaks and milestones.

## Next: in priority order

**The winter order below is finished (Oct 16, 2026).** Items 2, 3, 6, 7 and 8 shipped by Oct 15;
Call the Play is parked. What comes next is in [ROADMAP-PRIORITIES.md](ROADMAP-PRIORITIES.md). The crash triage (ops item 2) and the
layout-shift fixes (ops item 3) wait for about a week of reports, around Oct 18.

**The winter order, set Sep 27, 2026.** Every season-locked item below has shipped or missed its
window. The one problem left is the one "Where the section stands" names: nothing gives a reader a
reason to come back more than once a month until spring. So the order is by that, and by cost:

1. ⏸ **Call the Play: deferred to much later (Oct 11).** The owner does not rate it as it stands;
   the build is parked in `git stash` ("Call the Play (daily play predictor), parked 2026-09-28").
   Do not pick it up from this list without asking. The original case for it, kept for the record:
   **Call the Play, on the site** (data-mining list). The engine, [`derive/trivia.ts`](src/wpbl/derive/trivia.ts),
   is written, pure and tested, and nothing calls it: not the site, and not Discord either, despite
   what its header says. A date-seeded daily question with a shareable result is the only item on
   this page that gives a reason to come back TOMORROW, and about 980 usable plate appearances is
   years of them. Aimed straight at the gap. Post the day's question to the fan Discord as well
   (Oct 10): that server is the one channel the traffic says is durable, and a post there costs a
   reader nothing to answer.
2. ✅ **The wildest games of 2026** (shipped Oct 11 as a section of `/wpbl/season`: the six games
   whose win probability moved most, each with its line from the winner's side, its lead changes,
   ties and extra innings, and a link into Game Center. Postseason included, since it ranks games
   rather than totaling a season; a game whose play log stops before the seventh is left out
   rather than ranked low. `wildestGames` in `derive/winProbability.ts`. The top game, Aug 9 at
   Boston, never changed leader, which is why ties are counted beside lead changes.) The original
   item: **The wildest games of 2026** (#6's open half, and the Game quilt under Visuals). `excitement`
   is computed on every game and read only by the awards shortlist. A ranked list, or the quilt, on
   `/wpbl/season`, every entry a link into Game Center, which is the other half of the retention
   gradient. Cheap, and it doubles as an Offseason Visual.
3. ✅ **The six season-series pages** (shipped Oct 11, v1.156.0, see the log). The original item: (data-mining list). Indexable pages from data already held, for
   a section whose constraint is search. Who owns whom shipped Sep 28 as `/wpbl/matchups` (see the
   log).
4. ~~**Decide Road to Springfield.**~~ ❌ *Dropped Sep 30: an AI-made hometown map and share
   videos is work that belongs to a visual artist or motion designer, and the site should not be
   standing in for one. Do not rebuild it.*
5. ~~**Fielding columns in the Stats tab** (#7).~~ ✅ *Shipped Oct 9 as a Fielding board (v1.130.0,
   see the log).*
6. ✅ **A Compare pair that unfurls as itself** (shipped Oct 11). A shared pair now carries both
   names, a season line for each by the player card's role rule (`wpblCompareCard` in
   `ogCard.ts`), the alphabetical canonical as og:url, and team-pair art. The art is per pair of
   TEAMS, not players: composing two faces per request needs image work the edge cannot do (the
   zone's Cloudflare transforms are off, and a free Worker's CPU budget would not cover it), and
   drawing all 6,903 player pairs ahead of time is about 250 MB. So 16 files,
   `cards/compare-<a>-<b>.webp` in the link's order, drawn by `make-wpbl-share-cards.py pairs`.
   Faces per pair would need either of those two things. The original item:
   **A Compare pair that unfurls as itself** (added Oct 10). Compare is the fifth most-visited
   page in the section over the two weeks to Oct 10 (76 sessions, ahead of Teams, Schedule and the
   season recap) and has had no work since it shipped. A shared `/wpbl/compare/<a>-vs-<b>` link
   unfurls as the generic site card: [`functions/wpbl/index.ts`](functions/wpbl/index.ts) resolves
   the pair for its 404 and then calls `next()` without rewriting a tag. Give it the player
   pages' treatment through `src/lib/ogTags.ts`: both names, both headline lines, and a 1200x630
   image (two share cards side by side, or drawn by the same Python as the player cards). The
   pair is the thing people argue about, which is the thing people share.
7. ✅ **A season WPA leaderboard, and credit for baserunning** (shipped Oct 11 as two cards on
   Run value, "Most wins added" and "Best on the bases"; see the log). The player card and Compare are item 8; the MVP race stays as it is (see the log
   for why). The original item:
   **A season WPA leaderboard, and credit for baserunning** (added Oct 10, both from "What it does
   NOT have"). The win model is live and per play, so WPA per player is a sum over plays already
   held; it belongs on Run value beside RE24, where the reader will already be. Baserunning is the
   larger half: the MVP race prices the plate and the mound, and a steal or an extra base is
   neither. Start with stolen bases and caught stealing at run-expectancy values: the per-play run
   values that `stealEconomy` (in `src/league/runExpectancy.ts`, behind the steal card) sums for
   the league already price each attempt, so this is crediting them to the runner.
8. ✅ **Wins added and baserunning on the player card and Compare** (shipped Oct 15 as v1.165.0; see the log). The original item:
   (decided Oct 11). Item 7 put both
   numbers on Run value only; a reader looking at one player, or arguing about two, should meet
   them there too. Neither surface reads the league play log today, which is what both numbers
   are summed from (`wpaLeaders` in `derive/winProbability.ts`, `baserunningEvents` and
   `runnerIds` in `derive/baserunning.ts`). Things to settle while building it:
   - **The read.** `fetchWpblAllRunValuePlays` is cached for the session and already paid by Run
     value, Home and the recap, but a cold player link would pay it for two numbers. Either take
     it after the card has drawn (the card must not wait on it, and its box is reserved from the
     first paint, per the loading rule), or add a per-player read. A player's own plays are not
     enough for baserunning: a runner's extra bases are on OTHER batters' plays, and the
     average-runner baseline needs the whole league.
   - **Compare** takes `plays` already, for the head-to-head, but as `WpblMatchupPlay`, which
     carries the narrative but not the bases, the outs or the sequence. Widen it to `WpblRunValuePlay` or pass the league log alongside.
   - **Rank, not just the number,** the way the season line shows league ranks, from the same
     leaderboard Run value draws, so the card and the board can never disagree.
   - A pitcher's card gets wins added only; the bases are a hitting number.
   - New reads mean `npm run sweep:record` and the new fixture in the same pull request.

**Not this winter, on purpose.** "This day in the inaugural season" has nothing to replay from
October to July, since every game was played Aug 1 to Sep 22: park it until August 2027. Rolling
form ("Hot Hands", stashed) answers "who is hot right now", which has no answer without games.
The pick'em is parked for 2027 Opening Day (see Parked). **Spring work** is on the clock above:
the feed re-verification and the Bluesky rethink.

The September ordering is kept below as the record of how the season was worked.

**Read this first, Sep 1.** #0 shipped, which empties the top of the list with five regular-season
days left. The numbers below are stable references and are not renumbered; the order to work them
in now is:

1. ~~**#1c, today or not at all.**~~ ✅ *Done Sep 1: the flag came off and the card was audited
   against a real browser on the way out, which found four scale bugs the desktop rebuild's sweep
   could not have found, because a flagged card never renders. See the log.*
2. ~~**#1b's open half, before Sep 9.**~~ ✅ *Done Sep 1: series records on the schedule and in
   Game Center, and series-aware recap, Discord and Bluesky wording. See the log.*
3. ~~**The postseason arrival check** (#1, and the note in the clock).~~ ✅ *Done Sep 1, as a job
   rather than as a diary note: `wpbl-postseason-check` compares the published calendar against
   the feed's own marking four times a day through the postseason and fails loudly on a
   disagreement. The answer to what the feed actually sends still arrives on Sep 9; what changed
   is that it now arrives as an email rather than as somebody remembering to look.*
4. ~~**#5 daily standouts.**~~ ❌ *Dropped Sep 1: this league plays one game a day, so the day's
   standouts and that game's stars are the same three players, and `LastGameCard` already draws
   them. See the entry. What it was really reaching for became **#5b**.*
5. ~~**#5b: Home's one player name should open the player.**~~ ✅ *Done Sep 1.*
6. **#2 the archive**, scoped Sep 1 and smaller than it looked: the mirror is already complete
   against the feed, so there is no capture pass to write and the whole build can wait for the
   winter. Its one dated half, a verified export of the season, ~~cannot wait~~ ✅ *shipped
   Sep 1*. See the scope under #2.
7. **#4 the primer**, cheap, durable, and aimed at an audience that is entirely first-time
   visitors.
8. **#2a the season recap page**, added Sep 8 and wanted soon. The regular season is final, so
   the whole thing is buildable today and only gains a postseason section on Sep 22. It is the
   one item on this list with an audience in November.

### 5b. Home's star name opens the game, not the player 🎯: ✅ **shipped Sep 1, 2026** (`abbb9b6`; the star is now a player link)

Split out of #5 when that was dropped, because it is the half of it that was right.
`LastGameCard` renders one star and passes `onClick={() => onOpenGame(game)}`, so the single
player name on `/wpbl` opens a box score. `GameRecapView` two hundred lines up does it correctly,
passing `onOpenPlayer(p)`, so the wiring and the lookup from a `RecapStar` back to a
`WpblPlayer` both already exist. Worth checking at the same time whether the card should show
all three stars rather than one: it shows one because of a layout constraint (it shares a
stretched row with Leaders), which is a real reason and may still be the right answer.

### 0. The desktop rebuild: Home, and the 1.4x zoom that shaped it 🎯⚙️: ✅ **shipped Aug 31, 2026 as v1.58.0** (see the log)

Started and finished Aug 31, in five phases plus the shell. Kept in full rather than cut down to a
log entry, because the three kinds of fixed length it establishes (rem for boxes holding type,
`chromePx()` for structure, raw px for ornament) now bind everything new in the section, and the
reasoning for which is which is here rather than in the diff. `/mlb` still runs the 1.4 zoom on
its own subtree and takes its turn separately; that is the deliberate price recorded below.

What it was. A Home redesign and the retirement of the desktop `zoom` are one job rather
than two, because the zoom is what forced most of Home's layout decisions in the first place:
`HOME_WIDE_W` exists only to break back out of a column the zoom had already shrunk, and the
scoreboard's placement, its edge fades and the bracket's connector have each been wrong at
least once for the same underlying reason.

**What the zoom is.** `zoom: 1.4` on the app root at `md` and up, covering `/mlb` and `/wpbl`
together (`DESKTOP_ZOOM` in `mlb/constants.ts`). It was a one-line answer to a real problem:
a 720px mobile-first column reads tiny and lost on a 1440 monitor. It is not a browser
compatibility problem, and `zoom` has been standard since Firefox 126. This is a
maintainability job with an accessibility payoff attached.

**What it costs.** It splits the app into two pixel units that nothing in the type system tells
apart. CSS lengths, `scrollLeft` and `offsetHeight` are layout pixels; `getBoundingClientRect`,
viewport units and media queries are visual pixels, 1.4x larger. Every line crossing between
them has to divide by `--app-zoom`, and forgetting is silent: no error, no failing test. As of
Aug 31 that is 14 lines across 6 files that exist only to divide it back out (7 in WPBL, 5 in
the shared shell, 2 in MLB), sitting on top of 51 rect and scroll call sites in 8 WPBL files
that live in the same hazard. It has produced at least five shipped bugs: `--app-header-h`
twice in opposite directions, the scoreboard anchor, the scoreboard fade, and `PlayerDetail`
having to write `lg` where it means `md`. Two more artefacts: the page pops 40% larger in one
step when a window crosses 900px, and the zoom multiplies with the reader's own browser zoom,
so someone already at 125% because they need it lands at 175%.

**THE SHELL DECISION, TAKEN Aug 31: the wrapper moves DOWN onto the MLB view, it does not move
away.** The header, search, bell and account menu are inside the same wrapper and shared with
`/mlb`, so nothing can happen to the zoom on one section without happening to them on both.
Un-zooming the shell only on `/wpbl` is a one-liner and is worse than the bug it fixes: the
header would change size when you toggle MLB and WPBL, on a control that lives in the header.
Doing both sections at once is the only fully coherent end state and roughly doubles the work.
So the shell is retuned once at real scale and serves both, MLB keeps its 1.4x on its own
subtree, and `/mlb` reads slightly top-light until it takes its turn. That last part is the
price, and it is deliberate.

**WHAT A TYPE RAMP DOES AND DOES NOT COST, MEASURED Aug 31 RATHER THAN ASSUMED.** The obvious
replacement is to drop the zoom and raise the root font size instead, which scales the 454 `rem`
font sizes in `src/wpbl` for free. The first version of this entry said a blanket px-to-rem
conversion of all 156 fixed sizes was therefore "the job", on the strength of the note in
`AccessibilityContext.tsx` calling 1.125 the largest step the dense tables hold. Both halves of
that were wrong, and the correction is what shaped phase 2.

**Wrong the first way: a blanket conversion would break the Large text setting rather than
free it.** That setting exists precisely to scale TYPE and leave layout alone; its own note
rejects browser zoom because zoom reflows the wide grids into something other than what the
reader had. Put every dimension in `rem` and the setting becomes browser zoom. So the fixed
sizes are not one pile. They are three, and only the first belongs in `rem`:

- **Boxes reserving room for a string or a number.** A rank column, a team-name column, a
  scoreboard chip. These MUST grow with the type or they clip, and growing them is not
  "scaling the layout", it is the box doing its job.
- **Art and tap targets.** Badges, avatars, the dashed placeholder circle, a 24px close
  control, the `minHeight: 48` touch minimum. These are not holding type and must not follow
  it. A tap target that grows with the text size is a worse tap target.
- **Layout constants.** The scoreboard's 24px edge fades, its 40px hover zones, the sheet
  grabber. Nothing to do with type at any scale.

**Wrong the second way: the 1.125 ceiling is a caution, not a measurement.** Scanning every
leaf element on the Stats board at 1024px wide for overflow: **nothing clips at 1.125, and
nothing clips at 1.25.** The first thing in the whole section to overflow its box is the
`width: 18` rank column, and it goes at **1.375**, needing 20px for a two-digit rank. Three
call sites (`StatsView` twice, `ui.tsx` once). With those three in `rem` the scan is clean
through 1.625, which is as far as it was taken.

So the accessibility payoff is real but far smaller and far more targeted than first written:
it is a handful of narrow numeric columns, not 156 values. What actually justifies the phase is
the first bullet above, because a type-only desktop ramp in phase 3 only works if the boxes
holding type follow it.

**The phases.** Each leaves the site working; none is a long-lived branch.

1. **Move the wrapper, retune the shell.** `zoom` comes off the app root and goes onto the MLB
   view. Retune the toolbar at real scale: logo, the `BRAND_WORDMARK_MIN` raw-px threshold
   (tuned against the zoomed toolbar), the three `70vh` menu caps, and the `--app-header-h`
   publisher. Five compensation sites become dead and get deleted. Visible on `/mlb`, not on
   `/wpbl`.
2. **Put the text-sized boxes in rem, and only those.** Not 156 values: the subset that
   reserves room for a string or a number, judged per site against the three kinds above. Do it
   with the zoom STILL ON, so every file can be checked against a rendering that must not move
   at the default text size, and land it grouped by file rather than as one sweep. The check
   that matters is the overflow scan at 1, 1.25 and 1.375, not eyeballing.
   *Done Aug 31, 47 sites across 14 files.* `Home`, `PlayoffBracket`, `StatsView`, `ui`,
   `TeamPage`, `GameDetail`, `PlayerDetail`, `GamePreview`, `WpblApp`, `TeamsGrid`, `RecapCard`,
   `DraftValue`. Three kinds of site the first pass would have missed, all found by sweeping the
   rendered page rather than by reading the source: **glyph boxes** whose font was already in rem
   while the box was in px (the winner caret, the recap medal, which was the first thing on Home
   to overflow); **`tableLayout: 'fixed'` columns** in the standings, where a cell wider than its
   column does not push it out, it spills; and **budgets measured against type**, like the player
   band's `maxWidth: 200` form strip, which is sized against the bio line beside it and so has to
   scale with it.

   Sweep result, every leaf element checked for overflow at 1024 and 1440: Home, Schedule,
   Standings, Stats and the player page are clean through **150%**. Teams still truncates two
   team names at 137.5%, and that one is correct: they are `flex` + `ellipsis` with no fixed
   width, so the container is the constraint and the ellipsis is the designed backstop.

   What stayed in px, deliberately: every dot, badge, avatar and icon square; the `minHeight: 48`
   touch minimum; the scoreboard's 24px fades and 40px hover zones; the sheet grabber; the page
   column caps, which are phase 3's business.
3. **Set the desktop ramp, move the caps, flip the zoom off.** ✅ *Done Aug 31, settled at 1.25.*

   **TWO SCALES, NOT ONE, AND THEY CARRY DIFFERENT DEPENDENCIES.** `--app-type` is spent on the
   root font size, so it moves every `rem`: the type, and the boxes phase 2 taught to follow it.
   It multiplies with `--sd-text-scale`, because a reader who wants larger text on a desktop
   wants it larger than desktop already is. `--app-chrome` is spent on everything measured in px
   that is not type: MUI's whole spacing scale (one `spacing` function in the theme, since
   nothing reads `theme.spacing()` in JS), badges and portraits (one calc each in `TeamBadge`
   and `PlayerPortrait`, covering all 43 call sites), and the toolbar logo. It deliberately
   excludes `--sd-text-scale`: Large text scales type and leaves structure alone, and a tap
   target that grows with the text size is a worse tap target.

   Both are set at md+ on `:root[data-app-scale='wpbl']`, an attribute App.tsx sets per route.
   **MLB must stay out of it**: it still runs the zoom, and a root font-size ramp on top of a
   1.4 zoom compounds. Exactly one section is mounted at a time, so the two never overlap.

   `AccessibilityContext` had to stop setting `font-size` directly and publish its factor
   instead, because an inline style beats the stylesheet: left as it was, a reader on Large text
   would have got the MOBILE type size on a desktop. It also turned out `--sd-text-scale` was
   already being published for "the fixed-width numeric columns that have to grow with their
   contents", with a comment pointing at usages that never existed. Phase 2 did that job with
   rem instead.

   Caps re-derived, all stopping their `/ var(--app-zoom)`: `HOME_WIDE_W` 900 to **1260**,
   `FULL_BLEED_W` 1100 to **1540**, `BAR_W` to match, the section column 720 to **1008**. Each
   is the old layout number times the 1.4 it was rendered at, so every column is the same width
   on screen it has always been.

   **The ramp is at 1.4, which reproduces today's rendering exactly, and that was the point of
   landing it there**: it makes the flip verifiable rather than a matter of taste. Verified at
   1728: no `zoom` anywhere, root font size 22.4px, Home column 1260, scoreboard chip 190.4px,
   toolbar logo 44.8px, all identical to the zoomed rendering. Sticky offsets meet exactly
   (header bottom 56.98, control bar top 56.98). Zero overflow on Home, Schedule, Standings,
   Teams and Stats at both text scales, including the new combined maximum of 1.4 x 1.125.
   The wordmark threshold needed a second value (960 unscaled, 1350 scaled) because the same
   lockup is 1.4x wider in viewport pixels on a scaled route.

   **Settled at 1.25**, after landing at 1.4 to prove the flip and then moving it. 1.4 was
   never a desktop decision: it was the number that stopped a phone column looking lost, and it
   magnified everything equally, margins included. With the column caps now set independently
   the scale only has to size the CONTENT inside them, and 1.25 puts body copy at 16px. At 1728
   that is seven scoreboard games instead of six and two more cards above the fold, in the same
   pixels. Lower starts to read as small on a page where a lot of the type is 0.6-0.8rem by
   design.

   **Two kinds of column, and the difference is what the content can do with width.** The
   section column (Schedule, Standings, Teams) is a READING column: it tracks the scale via
   `chromePx(720)`, because what a text column is measured against is its own type. Pinning it
   at a fixed screen width, which it was for one commit, made every row 12% wider than the
   words in it: a team name on the left of a Teams card with its record marooned at the right,
   a schedule row with a gulf between the matchup and the time. Home and the stats table BREAK
   OUT of that column and keep fixed widths (1260 and 1540) on purpose, because they have
   somewhere to put the extra room: another scoreboard chip, more stat columns.

   The number lives in one place, `WPBL_DESKTOP_SCALE` in App.tsx, published as
   `--app-scale-desktop`. CSS keeps the breakpoint, because a media query is the one thing JS
   should not be deciding. The toolbar's second wordmark threshold is DERIVED from it rather
   than written down, since a hardcoded pair would drift the first time the scale moved and the
   symptom would be a wordmark ellipsizing into the search box in one narrow band of widths
   nobody thinks to check.

3b. **The shared toolbar, scaled on both sections.** ✅ *Done Aug 31.* Until this, switching
   WPBL to MLB shrank the whole bar 25%, because only WPBL's root carried the scale. A third
   variable, `--app-shell`, scales the `AppBar` on its own and only where the root is not
   already doing it. It spends it as `zoom`, which is the right tool for a chrome bar and the
   wrong one for a section: see the CLAUDE.md entry. Two raw px in the bar had to become
   structure for the two paths to agree, the `Toolbar` minHeight and the search box width.
   Measured on both routes: bar 61px, logo 40px, search box 325px, wordmark within 1.7%. The
   only residual is MUI's own hardcoded 5px `IconButton` padding, worth 2.5px on a 40px control,
   left alone rather than chased with a global theme override.

4. **Delete the compensations.** ✅ *Done Aug 31.* Every `--app-zoom` division in the section is
   gone: the scoreboard's anchor placement is plain subtraction again, the nav-height publisher
   hands over its rect, `PINNED_CHROME` spends the sum as it arrives. `PlayerDetail` drops back
   from `lg` to `md`, which it only used because `md` meant 900px of screen but 643px of layout
   inside the zoom. CLAUDE.md's trap is rewritten rather than patched: the old one described two
   pixel units, which is no longer the hazard.

   **The regression this phase caught.** Phase 3 re-derived the page columns and missed every
   structural length INSIDE them: a `maxWidth: 840` that used to render at 1176 rendered at 840
   against type that was still larger. The player dialog wrapped a name onto two lines. Found by
   opening the page, which is the only thing that finds it. `chromePx()` in `ui.tsx` now carries
   that kind, and the three kinds are written up in CLAUDE.md.
**Verification, because nothing in the suite can catch this.** All 1,009 tests pass at 1.4 or
at 1: jsdom has no layout engine and none of them measure anything. Every zoom bug so far was
found by a person looking at the page, so that has to be the plan rather than the accident.
A screenshot pass over the five tabs plus the four detail screens, at 640, 1024 and 1440, in
both themes. Plus three measured invariants checked in a real browser, all three being known
regressions: the header and nav sticky offsets meeting with no crack, the scoreboard anchor
landing on a chip boundary at max scroll, and the bracket connector's stubs hitting the box
centers.

**On the timing.** This was scoped for after Sep 22, when the feed stops and the data freezes,
because phase 2's whole safety net is "the rendering did not change" and that net is weaker
while the scoreboard updates every two minutes. Brought forward deliberately on Aug 31 and
folded into the Home redesign. What that costs: the before-and-after screenshots are being
taken against moving data, so phase 2 needs more care per file than it would have in October,
and phase 3 lands during the run-up to the postseason. Worth knowing if something looks off in
mid-September.

### 1. Postseason data hygiene ⚙️: ✅ **shipped Aug 20, 2026** (see the log). Kept here until the first postseason game confirms what the feed sends

**Dates published Aug 24** and now carried on the bracket card AND the schedule tab
(`POSTSEASON_SCHEDULE` in `derive/bracket.ts`): Semifinal A Sep 9, 11, 13* · Semifinal B
Sep 10, 12, 14* · Championship Sep 16, 17, 19, 20*, 22*. They are a constant rather than rows,
because a game row needs two teams and the seeds are not set until Sep 6. The schedule prints
them through `postseasonScheduleRows` (Sep 3, see the log), naming a seed until that seed is
locked and standing down the day the feed publishes a real game on the date. **Home’s Scoreboard
strip reads the same list** (Sep 5), so the section does not run out of season on Sep 7.

**Format** (confirmed Aug 16): all four teams qualify · semifinals **best-of-3** ·
finals **best-of-5**. So **7–11 postseason games** land on top of a 30-game regular season,
and a team that reaches the finals plays up to **8 more games on top of its 15, a 53%
increase on its season**.

**Not a bracket feature.** A clinch tracker or playoff-odds board is pointless when four of
four qualify, and that idea stays parked. This item is about the numbers those 7–11 games
will silently corrupt.

**The aggregation layer cannot exclude them.** In [`stats.ts`](src/wpbl/stats.ts):

```
sumBatting(lines)                  // lines only
sumPitching(lines)                 // lines only
aggregateBatting(players, lines)   // no games argument at all
aggregatePitching(players, lines)  // no games argument at all
```

No game context reaches these functions, so there is no parameter through which a
postseason line could be filtered. Every line in the DB gets summed. The first semifinal
box score silently changes every season number on the site.

**Uneven is worse than inflated.** A finalist's hitter gains up to 8 extra games of
counting stats; a team swept in the semis gains 2. HR / RBI / strikeout leaderboards would
reorder by how far a team went rather than how a player performed. `wpblQualifiers` scales
its thresholds off games played, so the qualified filter drifts too.

**Standings have the same hole, one layer up.** `game_type` and `counts_in_standings` are
both ingested and stored
([`wpbl-ingest/index.ts:652`](supabase/functions/wpbl-ingest/index.ts)) but **no consumer
reads either**. `computeStandings` ([`api/games.ts`](src/wpbl/api/games.ts)) filters on
`status === 'final'` alone.

**Blast radius**: everything reading those four functions. Stats tab, home leaders, team
pages, player pages, the Draft tab's draft-value analysis, the Discord `/player` command,
and the OG cards on shared links. **The season archive (#2) is built on these numbers**, so
leaving this unfixed makes the permanent record of the inaugural season wrong.

**Scope** (done): thread game context into the four aggregation functions and their 23 call
sites; audit every `status === 'final'` filter for whether it means "counts toward the
season record" or "has been played"; confirm what the feed actually puts in `game_type` for
a postseason game (unknown until the first one lands, and the semis start right after
Sep 6).

**The last of those is now watched rather than remembered** (Sep 1, see the log).
`scripts/check-wpbl-postseason.ts` reads the league's published dates out of
`POSTSEASON_SCHEDULE` and the feed's marking through `countsInStandings`, and fails when they
disagree in either direction. It runs four times a day through September and October and is the
one job in the repo that is MEANT to go red. What it must never become is a filter: a
regular-season game postponed into the Sep 7-8 gap would vanish from the standings, which is why
the date raises an alarm a person reads and never decides what counts.

### 1b. Series state 🎯: ✅ **the bracket shipped Aug 20, 2026 and is now live for everyone** (see the log). The rest is open

Postseason baseball is series-shaped and **almost nothing in the section models a series**.
The schedule, recaps and the Discord poster are all single-game shaped. "SF leads 2–1" is the
unit fans track, and as it stands a best-of-5 clincher gets recapped as "the Firebells won
4–2" with no notion that a championship was just won.

**THIS ITEM WAS FILED AS BLOCKED AND WAS NOT.** The entry used to end "depends on knowing how
the feed represents a series (game number? series id?), which is unknown until the first
postseason game lands." That premise was wrong, and it had parked the whole item behind a date
we do not control. A series needs no id: the postseason is the only part of the schedule
`countsInStandings` rejects, and **within it an unordered pair of team ids identifies a series
uniquely**, because the semifinals are 1v4 and 2v3, the championship is the two winners, and
no two of those three pairings can be the same two teams. Grouping postseason games by their
team pair reconstructs every series record with no new field, whatever the feed calls them.

**Done**: `derive/bracket.ts` (pairings from the standings order, series records from grouped
postseason games, championship slot, champion) and the Home card that draws it. Before Sep 6
it is a projection that moves with the standings; from Sep 9 the same boxes carry real series.
**The flag came off**, and what took it off was the odds rather than a decision to be braver: a
bare projected bracket is a third view of the standings, and the same boxes carrying a price on
each series are the section's one forward-looking surface. The hedge moved into the card's own
footnote, which is what a bracket-shaped guess needs and what a switch almost nobody flips never
was. Reasoning is in the header comment of `PlayoffBracket.tsx`.

**Odds, added Aug 24** (see the log): the bracket card now prices each series and the title from
season run differential, with an elimination flag, which is the "something new" the postseason
needed rather than a third view of the standings. `derive/seriesOdds.ts`.

**The rest shipped Sep 1** (see the log). `derive/series.ts` answers the question every surface
other than the bracket has, which is the opposite way round from `buildBracket`: given ONE game,
what series is it, which game of it, and what is the record. The schedule carries "Semifinal ·
Game 2 · Firebells lead 1-0", Game Center adds what a win would settle, and the recap engine
takes the series as an optional argument so the site card, the Discord embed and the Bluesky post
all say a championship was won on the night one is.

**Still open**: nothing on this item that is not waiting on Sep 9. The clinched/eliminated state
is carried by the bracket's flag and by Game Center's "Winner takes the series"; a team knocked
OUT is not named as such anywhere, which is a wording gap rather than a missing derive.

**The one real dependency**, now isolated: the feed must mark postseason games at all, through
`game_type` or `counts_in_standings`. If it marks neither, those games read as regular season,
the bracket stays empty and every season total is wrong, which is the exposure #1 already
carries (see `season.ts`) rather than a new one. Confirm it the day the first semifinal lands.

### 1c. The seeding race 🎯: ✅ shipped Aug 20, 2026 · ❌ **removed Sep 8, 2026**

Built to answer what the last games were FOR, since all four teams qualify and the seed order
was the entire stake of them. That is a card with an expiry date written into its purpose, and
the date was Sep 6: with the order settled it answers a question nobody has, and left alone it
would have gone on answering it until spring. Taken off Standings, which is a table and a footer
now, and `SeedingRace.tsx` is deleted with it rather than left as 346 lines that render nowhere.

`derive/seeding.ts` STAYS and is load-bearing: `derive/bracket.ts` builds the whole bracket out
of `seedingRace`, and `seeding.test.ts` still covers it. Only the card is gone.

All four teams qualify, so a clinch tracker is pointless and stays parked. **Seeding is not
pointless**: the standings order sets the semifinals 1v4 and 2v3, and it is the only thing
the remaining games decide. Nothing on the section said so, and Standings presented itself
as a race for a title already conceded to everyone. Shipped as a card under the table: seed
number, the cushion over the seed below, a magic number to lock a seed, and the semifinal
each seed would draw. All derived from `computeStandings`, so it needed no new data and no
new request. **Opt-in from Settings**: it is the first thing on the section to make a
forward-looking claim rather than report a result, and a number like "8 to lock 1st" is worth
being wrong in front of a handful of volunteers first.

**THE FLAG CAME OFF ON SEP 1, with five games left to live** (v1.59.0, see the log). The argument
was the expiry: the bracket (1b) is durable through Sep 22 and beyond, and a card whose whole
subject is what the remaining REGULAR-season games decide is worth nothing after Sep 6. An
experiment nobody can see is not being tested, it is just unread. The magic numbers were checked
against the live table before the switch and the arithmetic holds: SF need 2 to lock first, LA
and NY 2 apiece for second and third, BOS 5 to climb to third, which is every game both teams
have left.

### 2. The inaugural-season archive 🔬🎯: *the only durable item on this list*

On Sep 7 this section becomes a static site with no reason to visit. The one asset worth
building is **the definitive record of the WPBL's inaugural season**: frozen final
leaderboards, single-season and single-game records, the complete game log, the Hall of
Firsts promoted from a home-page card to a permanent artifact, and a season-in-review page
with each team's arc.

Two reasons to start now rather than in September:

- Some of it needs **capture during the season**: anything derived from live state, or
  from feed fields that may not persist, has to be snapshotted while the games are running.
- It is the natural home for the multi-season support that has been deferred since Phase 3
  (see Parked). Building the archive is what makes 2027 a second season rather than a reset.

#### Scoped Sep 1, 2026, and the first bullet above is mostly wrong

The item has been carrying a deadline it does not have. Audited against the live feed and the
live mirror, field by field:

**THE MIRROR IS ALREADY COMPLETE AGAINST THE FEED.** Every field the feed publishes on a game,
a box-score line or a play has a column in `wpbl_games` / `wpbl_batting_lines` /
`wpbl_pitching_lines` / `wpbl_fielding_lines` / `wpbl_game_plays`, down to `pitch_sequence`,
`pitch_events`, `fouls`, `balls`, `strikes`, `home_lob`, `sf`, `sh`, `ibb`, `gdp`, `tb`. Today
that is 30 games, 610 batting lines, 142 pitching lines, 469 fielding lines and 2,358 plays. The
ingest has been snapshotting continuously since August; there is no separate capture pass to
write. Three things in the feed are NOT mirrored and none is worth a column: the venue's postal
address (one venue, all season), each team's and player's `profile_url` on the league's own site
(which dies with the site either way), and the `wins/losses/record/streak` fields on `/teams`,
which the league publishes empty and we compute ourselves anyway.

**SO EVERY HEADLINE FEATURE OF THIS ITEM IS RECOMPUTABLE FOREVER**, and none of it has to be
built before Sep 22. Frozen leaderboards, single-season and single-game records, the complete
game log, the Hall of Firsts, run expectancy, win probability, the MVP race, `excitement`, each
team's arc: all of it derives from stored plays and stored box lines. Nothing reads live state
that is not also written to the play log. The archive is a build-whenever job.

**WHAT IS ACTUALLY AT RISK, in order.** Not the feed's own data. The things AROUND it, all of
them partial and all of them owned by somebody else:

- **TrackMan: every 2026 final, since Dec 10, 2026.** 10,849 pitch rows across all 40 (30 regular season, 10 playoff), published
  by the league on Dec 8-10 after two games in August; `wpbl-tracking-watch` runs daily
  **year-round**. Checked Dec 10: steps 1-4 below are done (the tracking-phase0 branch), and the
  validator's `trackingCoverage` lists 6 games more than 5 pitches off their box score, 4 over and
  2 short. On Sep 9 the box score matches the play log pitch for pitch and TrackMan holds 33 more,
  so the extra rows are TrackMan's, not the scorer's. In the validator's baseline since Dec 11, 2026,
  with the 2 games holding more than 5 unlinked pitches and the 10 plate appearances where TrackMan
  names another batter, so a new gap is the only thing the nightly run reports. When the league
  publishes a season's tracking, it lands on its own: the nightly drift check re-ingests every final whose `/activity` or `/hits` ids we do
  not all hold, at any age, the ingest's TrackMan reads wait out the league's throttle, and the
  contract and the validator's `trackingCoverage` check say whether what arrived is whole. Then:
  1. `npm run tracking-watch -- --status` and the drift run's `tracking_repaired` list: every final
     tracked; a game still behind is retried the next night. To catch up the same day, run
     `node --env-file=.env scripts/check-wpbl-drift.mjs --repair`.
  2. `npm run validate-pbp`: `trackingCoverage` lists any game more than 5 pitches off its box score.
  3. Re-export `archive/wpbl-2026` (`npm run archive`), or the next `npm run rehearse` reports every
     new row as a difference.
  4. The prose that says "two games" goes stale: `derive/countValue.ts`, `derive/umpires.ts`,
     `derive/spray.ts`, the TrackMan lines in ARCHITECTURE, and the records item below that waits
     for "more than two games".
  5. ✅ **The link from a tracked pitch to its play** (Dec 11, 2026). `wpbl_pitch_links`, written
     nightly by `scripts/link-wpbl-pitches.mjs`: a whole-game alignment on the corrected play log
     (the fill job's timing and contact costs, plus each pitch's call, batter and inning). 10,539 of
     10,849 tracked pitches linked, 98.9% of the 10,654 logged: 9,641 with the same call, 775 with
     no call from TrackMan, 123 where the call or batter disagrees. With the calls and batters
     hidden, 99.1% still land on the same pitch, so the three unnamed playoff games link as well as
     the rest. `validate-pbp` gained `pitchLinks` and `pitchLinkBatters`; the second found 10
     plate appearances where TrackMan names another batter, three of them Sep 22's seventh, a slot
     apart. Next on it, in order: ✅ the play-by-play (Phase 3, v1.346.0), ✅ results by pitch type
     (v1.347.0, Dec 11, 2026: whiff rate, AB, AVG/SLG against and strikeouts per type on a pitcher's
     page, `derive/pitchResults.ts`, the call read from the scorer's letter so TrackMan's missing
     calls are filled), pitch mix by count, pop times (item 6), the umpires' zone (item 7), then ✅ records and
     search answers (v1.366.0, Dec 13, 2026: `src/wpbl/searchTracking.ts`, fastest pitch, hardest-hit
     and longest ball from the board's lists, and EV, hard-hit, fastball velocity and spin from the
     stored seasons; with a Tracked view on the Teams table from team rows in `wpbl_tracked_seasons`).
     ✅ "Longest home run" (v1.367.0, Dec 13, 2026), from `wpbl_tracked_balls`: each tracked ball tied
     to its play and its batter's team on the box-score line, written by the tracked-seasons job; the
     same rows put each ball's xBA on the play-by-play and the hardest-hit and unluckiest outs on a
     game's recap.
  6. ✅ **Catcher pop times** (v1.365.0, Dec 13, 2026): the Players table's Fielding Tracked view,
     with throws on steals of second alone (`stealThrows` in `derive/trackedFielding.ts`), each
     credited to the catcher at that play. 36 of 2026's throws qualify; ranked from 5 throws, which
     3 catchers reach. Outfield catch probability shipped with it, unranked (docs/TRACKED_PLAN.md
     step 5).
  7. **The umpires' wide zone.** Half of 2026's taken pitches at mid-height were called strikes out
     to 1.4 feet from center, where the rulebook zone ends at 0.83. The radar's scale checks out
     (hit batters at 1.9 feet, 90% of balls in play within 1.0, both about MLB's), so it is the
     calls. It belongs on the Umpires board, per umpire, not in the pitch-location chart's box.
  8. **Phase 2, the player pages (Dec 11, 2026, v1.345.0).** A batter's page has quality of contact
     (exit velocity, hard-hit, launch angle and its four bands against the league, and a spray
     chart of the radar's own direction and distance); a pitcher's has a movement chart, with
     gravity's drop estimated out of the radar's total vertical break (`pitchEstimate.ts`, which
     says why its figures sit a few inches above MLB's). The 1,793 untyped pitches, 1,588 of them
     six whole games, take the type of the pitcher's own nearest typed pitches on the pitcher's page only,
     marked as estimated (81% agreement with the radar on held-out games). The board gained
     hard-hit rate and a league pitch-type table. **Fouls were counted as balls in play** on the
     board until this phase: 1,018 of 2,908 exit speeds, `play_result` 'Undefined' in /hits.
     Hard-hit is 85 mph (`WPBL_HARD_HIT_MPH`), about the top quarter of fair balls; MLB's 95 is
     reached by almost none. **Next, Phase 3**: speed and location on every pitch in the play-by-play,
     which needs item 5's pitch-to-play alignment; whiff rate by pitch type and catcher pop times
     (item 6) both wait on the same alignment. **Then Phase 4**: each umpire's zone on the Umpires
     board (item 7, needs no alignment, so it can come earlier) and search answers on tracking.
- **RetroWPBL: 20 of 25 finals**, a stranger's hand transcription, incomplete, and **no license,
  so all rights reserved by default**. `wpbl-retro-sync` is also year-round. The license is the
  problem, not the clock: it can be read to check our own rows and cannot be republished, which
  bars it from an archive that is meant to be the public record. Asking the author is the only
  path and it is not a September job.
- **YouTube: 20 of 25 finals have a linked video**, plus 112 unlinked clips. We hold ids and
  titles, never the video, and rehosting is neither possible nor right. Channel deletion is the
  rot and it cannot be mitigated. What CAN be checked is whether the metadata we keep reads as a
  record on its own once the embed is dead.
- **Five finals have no video and no Retro detail at all.** The box score is the whole record of
  those games. Worth knowing before someone promises "the definitive record".
- **One of 119 players has no bundled portrait**, and 118 do. Team logos are bundled too, so the
  art does not depend on anyone else's server.

**AND THE ONE REAL DEADLINE, WHICH WAS NOT ON THIS LIST AT ALL** (built Sep 1, see the log). Everything above says the
inaugural season survives as long as the mirror does. The mirror is one Supabase project. When
the feed goes quiet on Sep 22 there is no longer a source to re-ingest from, so from that date
the database stops being a cache of someone else's data and becomes **the only copy of the
WPBL's first season that we control**, and a dropped table or a lapsed project takes it with no
recovery path. A verified export is worth more than every feature in this entry and is a fraction of the
work. **That was the September job, and it is done**: `npm run archive` writes the season to
`archive/wpbl-2026/` and a weekly job commits it when it moved. Everything else here can wait
for the winter, which is also when it has an audience.

Worth noting as evidence of demand: `github.com/exu6jh/RetroWPBL` is a stranger
hand-transcribing WPBL play-by-play into Retrosheet format, game by game, from the same
public feed we already mirror in far more depth. People want the historical record.

**Partly answered as of Aug 19**, from the other end: the Commons archive gallery (see the
shipped log) is durable content that needed no season capture at all. It does not replace this
item, which is about *this* season's record. It does mean `/wpbl` is no longer completely empty
of reasons to visit in November, so the deadline pressure here is about the snapshotting, not
about having something to show.

### 2a. The season recap page 🎯🔬: ✅ **shipped Sep 13, 2026 as `/wpbl/season`** (see the log). The diamond, the baserunning read and a postseason section are the open remainder; ✅ **the best-game lines shipped the same day as the Bests board** (see the log), which answers them in more depth than this page wanted and which `/wpbl/season` should link to rather than duplicate

#2 above is the RECORD. This is the READ of it: one page that says what the first season of
professional women's baseball was actually like, for somebody who did not watch it. #2 lists "a
season-in-review page with each team's arc" as one bullet among a dozen; this is that bullet,
scoped on its own, because it is the one the section wants first and it is the only thing on
either list that gives `/wpbl` a reason to exist in November.

**RATE STATS ARE FIRST-CLASS HERE, AND THE REASON IS NOT THE OBVIOUS ONE.** The instinct with a
15-game season is to treat every rate as noise and lead with counting stats and absolutes
instead. That instinct is imported from a 162-game league and it is wrong here. **If 15 games is
the length of every WPBL season, then a season rate line is the league's native scale**: .450 in
2026 and .450 in 2027 are the same achievement measured the same way, comparable forever, and
apologizing for the sample would mean this league never gets to have batting champions. Build
the standard leaders and give them the standard billing. `wpblQualifiers` already sets the bar
in plate appearances (2.4 per team game, floor 6, so 36 PA at 15 games); it needs nothing.

**WHAT GOES ON IT**, in the order it was asked for:

- **Standard leaders.** The full slash line plus HR, RBI, SB, R, H; W, ERA, SO, WHIP, IP, saves.
  Qualified, using the bar above.
- **Best at each position, drawn on a diamond.** Nine positions laid out as a field rather than
  as a table, each one carrying the player who owned it, and each one a tap through to her page.
  `position` is on every batting line, so the pick is derivable; the diamond is the part that has
  to be drawn. This is the page's centerpiece and the thing most likely to be shared.
- **Performance of the season, batting and pitching.** The single best game line of each kind,
  named, with a route into that game's box score.
- **The most improbable win.** Lowest win probability a team held at any point in a game it went
  on to win. `derive/winProbability.ts` computes this per play already and `excitement` is
  computed on every game and drawn nowhere (see "What it does NOT have"), so this is a read of
  something that exists rather than a new model.
- **Baserunning.** *The per-runner half is built (Oct 11, `derive/baserunning.ts`, on Run value); this
  page can read it.* 96 steals against 16 caught, 85.7%, and what that was worth against the
  league's own run expectancy table. The MVP race explicitly prices the plate and not the bases,
  so this is also the season's answer to a gap that entry names.
- **The mess: errors, balks, wild pitches, passed balls, hit batters.** 22 balks and 71 wild
  pitches in 30 games is not a footnote in this league, it is a characteristic.
- **No triples. Included, and NOT the headline.** It is a good line and it should be on the page,
  but it is a curiosity and the page should not be built around a curiosity.

**THE SEASON'S OWN NUMBERS, measured against the mirror on Sep 8** and recorded here so nobody
has to re-derive them: 30 regular-season games, 15.83 combined runs per game, a league batting
average of **.339**, 277 walks against 269 strikeouts (more walks than strikeouts, league-wide),
a 58.7% strike rate, 96 steals for 112 attempts, 75 hit batters, 71 wild pitches, 22 balks, 10
sacrifice bunts, 57 home runs, 102 doubles, and **zero triples**. The home side went **14-16**,
which is worth a line of its own: one hub venue means no travel and no park, so this is a
cleaner read on whether batting last is worth anything than a real league can produce, and the
answer is that it was not.

**THE ZERO IS REAL, CHECKED THREE WAYS** before it goes on a page: no play carries a `triple`
event type, no narrative in 2,835 plays contains the word, and the `triples` column sums to zero
on both the batting lines and the pitching lines (triples allowed). Note the consequence for the
Hall of Firsts, which has a `first_triple` slot: it is an empty case, and it stays empty until
somebody hits one in 2027.

**WHAT IT BUILDS ON, all of it already here**: `stats.ts` for the aggregates and the qualifier,
`derive/runExpectancy.ts` for anything priced in runs, `derive/winProbability.ts` for the
improbable win, `derive/mvpRace.ts` for the value leaders, `firsts.ts`, `tracking.ts` for the
radar extremes, `hometowns.ts` for where the players came from. The page is mostly composition.

**ONE THING TO CHECK BEFORE BUILDING ANYTHING PLAY-DERIVED.** 552 of the 2,835 stored plays
carry `event_type: 'unknown'`, which is 19% of them. Steals, wild pitches, caught stealing and
passed balls are all separately typed, so the bucket is probably substitutions and pickoffs and
harmless, but a season board built on event types without confirming that would be quietly wrong
by a fifth. Confirm first.

**TIMING.** The regular season is final as of Sep 6, so every number above is already frozen and
the page can be built and published now against the regular season alone. The postseason ends
Sep 22 and the page gains a section then. Do not wait for Sep 22 to start: a recap that lands in
October has missed the only week anybody was looking.

### 3. SEO follow-through ⚙️: *the code half is done; links are the brake*

**Search Console is verified** (it was recorded as open here and in `CLAUDE.md` until Aug 21,
2026, and both were wrong). The plumbing is all built and shipped: robots, a sitemap on a daily
cron, per-route meta and JSON-LD, real `<a href>` links, one path per tab, a page per player,
and real 404s for everything else (see the Aug 21 entries in the log). **Pre-rendering was
canceled rather than built**: URL Inspection confirmed Googlebot renders the JS completely, so
it would have bought nothing.

**What is actually left is not code.** As of Aug 21 the site had 3 indexed pages against ~128
submitted, and near-zero inbound links, which is the one input we cannot ship our way out of.
[`docs/BACKLINKS.md`](docs/BACKLINKS.md) is the list of who to approach and the drafts to send;
working that list is the item. Also open and cheap: `www.sportydolphin.fun` is NXDOMAIN.
Indexing lag is measured in weeks and search volume for "WPBL standings / stats / roster"
collapses after Sep 22, so the send-the-emails half is the part with a deadline.

### 4. League primer + stat glossary 🎯: ✅ **both halves shipped**

✅ *the primer as `/wpbl/league` on Aug 27, 2026 (v1.52.1) and the glossary as
`/wpbl/glossary` on Sep 4, 2026 (v1.64.0): see the log for each. Nothing is left in this item;
it stays here because #3 was written to feed off it.*

A short "what is the WPBL" explainer (four teams, one hub venue at Robin Roberts Stadium
in Springfield IL, inaugural Aug–Sep 2026, seven-inning games, link to the official site)
plus a glossary of the stat abbreviations. Every visitor to a brand-new league is a
first-time visitor. Doubles as indexable prose, which the section currently has almost
none of.

**They shipped as two sibling pages rather than one, which was not the plan here.** One URL
cannot rank for both "where the WPBL players came from" and "WPBL rules", and burying the rules
under the primer's title spends the only thing the rules page has going for it: it is the one
page on this site answering a question with no other answer anywhere on the web, because the
league does not publish how a pitcher earns a win or why an inning ended the way it did.

### 5. Daily standouts: Home card 🎯: ❌ **dropped Sep 1, 2026. It is a card the section already has**

A "top performers" card for the latest game day, built from box lines Home already fetches,
mirroring the MLB TopPerformers/Spotlight pattern. Cheap, durable past Sep 6, and it kept moving
up this list on the strength of the retention gradient.

**The premise was imported from MLB and does not survive contact with this schedule.** A daily
standouts card is worth building where a game day holds fifteen games and nobody can watch them
all, so a digest of the day beats any one box score. This league plays **one game a day**: 24 of
the 27 game days to Sep 1 had exactly one, all five remaining regular-season days have one, and
every postseason date has one by construction, since the bracket never runs two series on the
same night. So "the standouts of the day" and "the stars of that game" are the same three
players, computed from the same box lines, and `LastGameCard` on Home is already drawing them
from `buildRecap`. It would have been a second card restating the first, and the MLB pattern it
mirrors is the reason that was not obvious.

**What was actually right about it, and is now its own job.** The reason it kept climbing was the
traffic finding above: a browser that opens a player page returns at 76.5%, against 7.8% for one
that opens neither a player page nor Game Center, and Home is where most of them are lost. The
card was a means to putting a tappable player name in front of them. Home HAS one and it does not
go to the player: `LastGameCard` renders `recap.stars[0]` alone, and its name and portrait are
wired to `onOpenGame`, so the one player name on the section's landing page opens a box score
instead of the page the gradient is about. That is a two-line fix and a much better use of the
same reasoning than a new card, so it is filed as its own item rather than lost with this one.

### 6. Win probability in Game Center 🔬

✅ *built Aug 23, 2026, readable play by play by holding a finger on it, and live for everyone
from the same day: see the log.*

The fiddly part was supposed to be a credible model for a seven-inning league with no
history, and it turned out the run-value work had already paid for it. An empirical
win-probability table is out of reach by three orders of magnitude (about 7,000 cells against
1,820 plays), but nothing has to be looked up: the run-expectancy walk already measures how
many runs follow each base-out state, and keeping that as a histogram instead of a mean gives
the two distributions a win model needs. From there it is exact dynamic programming backwards
from the last out, no simulation and no sampling noise.

Built on it since: ranking games by how much they moved (Oct 11, "The wildest games" on
`/wpbl/season`) and a season WPA leaderboard (Oct 11, "Most wins added" on Run value).

### 7. Incremental depth 🔬

~~Fielding columns in the Stats tab~~ ✅ *shipped Oct 9, 2026 as the Fielding board (see the log)* ·
player-page splits vs each opponent as the sample grows · ~~WPBL recents
in the empty-query search dropdown~~ ✅ *shipped Aug 24, 2026 (see the log)*.

### 8. Cross-cutting leftover ⚙️

Settings accent-color picker (the last open item from the Aug 6 "Sprint C"; shared with the
MLB section).

### 9. Desktop detail views: the side panel and the full page 🎯⚙️: ✅ **shipped in both sections by Oct 7, 2026** (MLB as v1.128.0)

**Why.** On a desktop a player or a game opened as a centered dialog over a dimmed page. It was
about as wide as the 900px section column, so the gutters either side sat dimmed and unused, the
list the reader came from was covered, and Game Center kept its phone tabs on a screen with room
for every board at once. MLB opened players as a full page, so the two sections disagreed too.

**What was decided, and on what** (researched Oct 5: Material's side sheets and canonical
layouts, NN/g on modal and nonmodal dialogs and on tabs, Notion's side peek and full page):

- **Peek, then page.** A nonmodal side panel for opening things from a list, where the reader is
  working down rows and needs the list beside them; a full page for reading one game in depth. A
  modal blocks exactly the context such a reader is checking against.
- **The panel is the phone layout** in a phone-width column (`chromePx(420)`, 525px on screen).
  It reuses the most-tested layout, so each card still has two layouts, not three.
- **No tabs on the full page.** Tabs fail when the reader needs two panels at once, and a recap
  read against its box score is that case.
- **The dimmed centered dialog stays for short pickers** (Sort, Filter): a quick choice to make
  before carrying on, which is the job it suits.

**The plan and where it stands.**

1. ✅ **The player as the side panel** (Oct 5). No scrim, no scroll lock, no focus trap: focus
   moves in on open and back to the last row clicked on close, and Escape closes it. Clicking
   another row swaps it in place and REPLACES the history entry, so Back closes the panel in one
   step however many rows were looked at. It opens over any dialog it is reached from (the series
   view, Game Center, the ballot): its z-index is measured against what is open each time it
   opens or swaps. On the standalone pages the game overlay stays mounted under a player opened
   from it.
2. ✅ **Game Center as the side panel** (Oct 5). A player opened from it is a second panel drawn
   exactly over it, with a "‹ Game" back control, so the two read as one panel that navigated.
   Swapping games remounts Game Center (it seeds its tabs and data once); the panel tells a swap
   from an opening and does not slide in again. Every layout question in Game Center now asks
   `usePhoneLayout()`, and so does `useWpblName`.
3. ✅ **The full-page Game Center** (Oct 5, `GameCenterPage` in [GameCenterPage.tsx](src/wpbl/gameDetail/GameCenterPage.tsx)).
   Two columns from `lg`: the narrative on the left (Recap, or Live during a game, then the
   play-by-play), the numbers on the right (both box scores stacked, then pitch data). One column
   in reading order between `md` and `lg`, with the two box scores side by side once they fit
   (about 1045px; see Open). A pinned
   bar under the toolbar carries the score and jump links in place of the tabs. Reached by a game
   URL arrived at from outside the section (a cold load, a shared link, a link from a standalone
   page) and by "⤢ Expand" in the panel, which replaces the entry rather than pushing. Same URL
   as the panel: which one renders is `gamePage` on WpblApp's history snapshot. A player opens
   beside the page as the panel. Phones are unchanged throughout. The player's full page followed
   on Oct 6 on the same terms (see Open).
4. ✅ **MLB**: the same for `/mlb` (Oct 7). See Handoff item 11 in [ROADMAP.md](ROADMAP.md).

**Open.**

- ✅ **The full page during a live game and before one** (Oct 5). Live was checked on a real game
  through the dev live simulator, and that found the situation card going three-across in the
  page's 690px column with each name clipped to 6px; it now keys that layout on its own width (a
  container query, `WIDE_CARD` in LiveGameView), which fixes the 650px dialog the same way. An
  unplayed game now lays the preview's Matchup, Leaders and Rosters out as three boards rather than
  behind a toggle, checked with a future game injected into the schedule from the console. Both
  are pinned in `__tests__/gameCenterPage.test.tsx`.
- ✅ **The panel header's name switch** (Oct 6), checked with screenshots forcing frames in the
  hidden preview pane. The suspected flash was real and was on the phone sheet too: the band was
  measured against the viewport, so a card still sliding in read as scrolled out and the header
  named the player for 220ms. Each band is now measured against its own scroller.
- ✅ **The page moves aside for the panel** (Oct 5). The column slides left as far as it needs to
  and never further than its own left gutter allows, with no change of width, so nothing reflows
  (`panelShiftSx` in ModalShell, which also publishes whether a panel is open, so a page that does
  not own the panel hears about it). WpblApp reads each surface's real width from
  [`layoutWidths.ts`](src/wpbl/layoutWidths.ts), so the wide ones (Home 1260, Stats 1540, the full
  Game Center 1260) move a little or not at all instead of off the left edge. Schedule at 1440px:
  the panel covered 260px of every row and now covers 13px; from 1536px it clears completely. The
  standalone pages (season recap, scorigami, the league page and the rest) do the same through
  `WpblPage`, by their own column width: the season recap moves 137px at 1440.
- ✅ **Expand keeps the board** (Oct 5): from Box Score in the panel, the page opens scrolled to
  the box score with `?tab=box`. A `?tab=` link holds its jump while the recap's videos load
  above it, which had pushed a box score 560px below where it landed.
- ✅ **A game link followed from the full page adds a history entry** (Oct 5), as a page should;
  only the panel swaps in place.
- **Box scores on the full page sit side by side from about a 1045px window**, not from `md`: the
  widest table is 23.6rem and an auto-layout table cannot shrink below its capped name column, so
  any lower floor scrolls one of them. Below that they stack, capped at 30rem.
- ✅ **A player's full page** (Oct 6): `layout="page"` on PlayerDetailModal, the desktop layout
  (every role in full) at the 1100px the desktop dialog was measured at, under the same
  `DetailPageBar` as the full Game Center. Reached by the panel's Expand and by a player link
  arrived at; a link naming a game too (`?game=`) keeps the game as the page and the player as the
  panel. Its log opens games as pages, pushed, so Back walks page to page. `playerPage` on the
  history snapshot, on `gamePage`'s terms.
- ✅ **Where a click came from decides the history** (Oct 6). A row clicked on the PAGE while a
  panel is open swaps the panel, whatever it held; a link followed INSIDE a card stacks, so Back
  returns to the card. The cards get their own openers (`openPlayerFromGame`,
  `openGameFromPlayer`; `fromCard` in App.tsx for the standalone pages). Before this, a player
  clicked on the page with a game panel open landed over the game behind a "‹ Game" control.
- ✅ **The ballot's ✕ and backdrop close the ballot** (Oct 6) with a player panel from it still
  open, instead of closing the panel (Back would). Not checkable in the browser until the ballot
  returns: it comes off Home after Oct 1, which also leaves `/wpbl/awards` opening onto a Home
  with no ballot on it.

---

## Answer pages (Dec 7, 2026) 🎯⚙️

A search answer as a page of its own, at `/wpbl/ask/<the question in words>`, so an answer can be
linked, shared and found by a search engine instead of vanishing when the box closes. Decided with
the owner on Dec 7, 2026:

- **One address per question.** The slug is written from the parser's reading, never the typed
  words: "most hr", "home run leaders" and "who leads in homers" are all `most-home-runs-2026`
  (`askSlugFor` in `src/wpbl/ask.ts`, which keeps the first phrasing the parser reads back).
- **The season is always in the address**, so a page never changes meaning when a season turns.
- **Only a curated set is indexed**, about 100 to 200 pages: each leader stat for the current
  season, the most-picked ranking rows (`command_palette_picked`), and the gold set's rankings.
  Everything else works and shares, but is `noindex`.
- **WPBL only.** MLB waits until people use it.

1. ✅ **The page, for rankings** (v1.326.0): a league's or a team's ranking of one stat in a
   season or its playoffs. The top ten, the qualifying bar and the last final, from the
   same `wpblLeaderTop` the search box reads. `functions/wpbl/index.ts` answers a
   real 404 for a slug that asks nothing or names a season with no final. Copy link on a ranking
   row copies the page. Every page is `noindex`. 808 of the 840 rankings get an address; the
   parser cannot read back K-BB%, SB% against, IRS% or Overall's GDP runs, so those keep their
   Stats link. A team's ranking now reads each player's team that season (`clubs` on the board),
   which also fixed search's team leaders after an offseason move.
2. ✅ **The curated sitemap and previews at the edge** (v1.338.0, Dec 8): 101 pages, the current
   season's league ranking of each stat in its own order, leave `noindex` and go in the sitemap
   (`askIndexed`). The edge fills each page's tags and first-pass HTML, and for those 101 the top
   three, read from `public/wpbl-ask.json`, which the daily sitemap job writes with the page's own
   code (the board cannot be built at the edge). The most-picked search rows were left out: they
   live in the owner's analytics, which that job cannot read.
2a. **Find questions and a player's stat in a split**, the other kinds in the first version.
3. Pre-drawn share images for the indexed set, then records, team rankings and league answers.
   Every-season rankings ("most home runs all time") wait for a second season; with one, the page
   would copy 2026's. The chips and related questions under the answer.

## Search: the best on any stats site (Dec 1, 2026) 🎯⚙️

The owner's bar: by a distance the most powerful, in-depth, smooth and good-looking search of any
stats site. "Basically complete" was measured against our own list; this measures it against what a
reader types, one key at a time. Decided: **no LLM reads or answers a question**, not even as a
fallback the site's own engine then computes; every answer comes from the site's parsers.

**Phase 0: the tools.**

1. ✅ **The scorecard** (Dec 1). `npm run search-score` (docs/CI.md, "Search scorecard") types 572
   questions into the real box on a real build, a key at a time, and reads the list once it is final
   (the listbox's new `aria-busy` and `data-state`). First baseline: answered 99.3%, right row first
   96.2%, top three 97.6%, **63.5% of each question typed before its row leads, and 10.4% of
   prefixes showing No match**. Those last two are the smoothness gap: "who has the most " and "Lee o"
   go blank, "whitmore f" drops Whitmore, "longest hitting stre" offers nothing.
2. **Generated questions.** Begun (Dec 1): 149 fan phrasings (`scripts/search-score/phrasings.mjs`:
   slang, possessives, "who leads", abbreviations, typos), reviewed before they joined. They led at
   86.5% on their first run, where the hand set was at 100%, and at 100% once their gaps were fixed
   (item 8). A second batch of 31 (Dec 1) found the gaps in item 6. Next: a few hundred more, the MLB
   section, and every reader miss from `events` each week.
3. ✅ **Speed in Firefox and WebKit** (Dec 2). `--search-speed --browser firefox | webkit`, two steps
   of CI's extras slice: input to paint per key from Event Timing (or the frame after a keydown where
   a WebKit has none), work and long tasks dashed, since only Chrome reports them. Firefox locally:
   every key within 32ms, both picks ready in under 0.5s.
4. ✅ **Field data** (Dec 2). Each visit that used the box reports its slowest interaction in it
   (`box_inp`, Event Timing from the first moment) and the page INP names its element
   (`inp_target`, "search box"), in `webVitals.ts`; `/admin`'s Page speed card shows them by device
   (migration 20261202183559). Times and counts only.
5. ✅ **Snapshots and announcements** (Dec 2). `--search-states` puts the box in its five states at
   both widths and in both themes, checks each as a page is and keeps the pictures (CI artifact
   `search-box-states`). The result count is said to a screen reader once the list settles ("12
   results", "No results"); the lit row already was, through the combobox's active descendant.

**Phase 1: never a blank box.** Ordered by the scorecard.

6. **Every prefix answers.** Mostly done (Dec 1). The words so far keep their answer while new words
   form (`data-state="carried"`: "whitmore f" keeps Whitmore, Enter opens it, the close still logs a
   miss), and the phrases the box answers whole finish from their first letters (`NAMED_QUESTIONS`:
   "imm", "most con", "highes", "back-t"), and a ranking word and a space offers the stats asked
   with it ("most" is home runs, hits, strikeouts), and a miss carries the answer of the longest
   answered text it goes on from, not only the last ("hr off w" keeps "hr"). Dead keys 10.4% to 2.6%
   on the 703 questions, 3.3% on 734 with the second batch.
   ✅ The openings before a stat (Dec 1, v1.298.0): "who", "who has the", "who leads the le", "top"
   finish to the rankings asked most with them (`OPENERS` in finderParse.ts); "golden som" finishes,
   and a month alone ("august") offers its leaders. All 738 questions lead; dead keys 1.8%.
   ✅ Clauses still forming (Dec 1, v1.300.0): "drove in", "walked 5", "relievers with", "100",
   "4-for" finish to the Find question they lead to (`CLAUSES` in finderParse.ts, a count in range
   only, so "2026" is never pitches); "comeb", "two-o", "road a", "hr since augu", "younges",
   "switch h", "austr", "inside the p" finish; a space after an answered text keeps the answer.
   Dead keys 1.9% to 0.9%.
   ✅ A name or team after "off", "vs" or "facing" finishes from the players and teams the name search
   found ("hr off whit" is home runs off Whitmore), and a slip in a word still being typed is
   forgiven ("mcul", "stanid", "scheu", "glosa") (Dec 1, v1.300.1).
   **Next:** the weekly reader misses into the scorecard, then MLB questions.
   ✅ **The Stats and Find audit** (Dec 1, v1.300.2). Every Stats column asked by its glossary name
   and the way a reader types it: 84 of 87 ranked the right column, and the five gaps are fixed
   ("on-base plus slugging", "extra-base hits", "at-bats", "double plays grounded into", and "most
   gdp" titled as the WAR runs of the same key). A test now holds every column to a phrasing
   (searchPhrasings.test.ts). Every Find field at every grain: the misses were situations asked as
   counts, plus "most complete games", "hr with 2 strikes", "batted around", "10 batters in an
   inning" and "catcher's interference", all fixed; 12 audit questions joined the scorecard.
   **Open:** games at one position over a season ("most games at catcher"), which Find has no
   field for, since position is an inning's.
   ✅ **RetroWPBL's fields in Find and search** (Dec 2, v1.301.0). The play log reads
   `wpbl_play_details`, which covers every ball in play in 2026 but a handful: Find asks the batted
   ball (ground ball, line drive, fly ball, pop-up), foul tips, pitches with a runner going and
   automatic balls and strikes at the plate appearance, and a batter's or pitcher's season and game
   totals of each, with a pitcher's pickoff throws. Search ranks them ("most ground balls", "most
   pickoff attempts") and reads them on an event ("line drive home runs"); 10 questions joined the
   scorecard, and "pitchers with the most" now finishes as it is typed. Checked against the
   database: the Find boards match its regular-season counts. The play corrections read is paged
   now (769 rows, against PostgREST's silent 1000).
   ✅ **GB%, LD%, FB% and PU% on the Stats boards** (Dec 2, v1.302.0). The Advanced view on Hitting
   and Pitching, over the balls RetroWPBL classified, and ranked by search ("highest ground ball
   rate", "gb%"). The stored season rows carry each player's batted balls (PLAYER_SEASONS_VERSION 7,
   counted in `derive/battedBalls.ts`), the lines path counts the same plays the same way, and
   playerSeasons.test.ts holds every cell of both to one figure. The season stamp now covers
   `wpbl_play_details` (migration 20261202151609).
   ✅ **Direction** (Dec 2, v1.303.0). Measured first: the play text places 100% of line drives,
   99.6% of fly balls, 99.4% of pop-ups and 98.7% of ground balls, so every kind is answered.
   Find asks pulled, up the middle and opposite field at the plate appearance and counts them over
   a game or season (`withDirections` in derive/spray.ts, the spray chart's own zones and sides,
   which agree with it: 34 balls pulled for Benites on both). Switch hitters are left out: the
   roster says only "S", and RetroWPBL's per-PA side for them is Chadwick's guess from the pitcher's
   hand. RetroWPBL's own locations (6% of plays) are not used yet.
   ✅ **Readers' misses in every scorecard run** (Dec 2). `scripts/search-score/misses.mjs` reads
   the last twelve weeks of `admin_search_misses` live, as the owner, and the run types each one
   that is not already a reviewed question. Never committed: the repository is public and the text
   is readers'. Scored apart from the figures and the baseline, as answered or not, until a row is
   reviewed into `gold.mjs`; the first run answered 24 of 41. The scorecard also types a letter no key
   makes ("é") as text, which threw before.
   Three of the misses answered the same day (v1.303.1): "extrabase" and "most atbats" (words run
   together, read and finished as the stat) and "salami" (the grand slams).
   **Open:** the other misses are a doubled paste ("whitmorewhitmore"), names not in the league, and
   abbreviations with no clear reading ("pa/ip", "lbprc"); each waits for a second reader.
   ✅ **The Phase 0 tools** (Dec 2): speed in Firefox and WebKit, the box timed on real devices,
   its states checked and pictured in both themes, and its result count said to a screen reader
   (Phase 0, items 3 to 5).
   ✅ **MLB questions** (Dec 2, v1.303.3). 71 of them in MLB's own box (`mlb.mjs`): the first run led
   with the right row 73% of the time, and 18 of 29 team nicknames opened a player ("dodgers" was
   John Dodge). A team named whole now leads: 94% right row first, 100% in the top three, no dead
   keys. **Open:** a surname two players share ("freeman", "acuna", "henderson", "guerrero") opens the
   shorter name; it needs a playing-time read on the box's first focus to rank by. MLB settles in
   about 384ms against WPBL's 113 (StatsAPI's search).
   ✅ **Related questions** (Dec 2, v1.304.0). Under a stat answer, a "Related" group: the same
   question for a season, one game and a team, read by the instant readers and offered only when
   they answer ("most home runs" offers the single-game record, already answered, and the team
   ranking). A pick from it carries `related: true`, counted on /admin (migration 20261202200231).
   The measures the brief asked for were already there: picks per open (the Search box card),
   picks by kind including suggestions, and letters typed before a pick ("Avg typed").
   ✅ **The question as chips** (Dec 2, v1.305.0). When the lit row answers a stat question, its reading
   shows under the field as chips ("Kelsie Whitmore · HR · 2026 · vs LHP · 7th+ · Plate appearances"),
   each a menu of Find's own choices, with a + for an opponent, an arm, an inning or a place. A pick
   rewrites the words in the box and the box answers them, so nothing answers apart from typing
   (`src/searchChips.ts`). Built from the parser's readings (rankings, Find questions, a named
   player's question), never parsed again: a choice is offered only once the parser reads its words
   back as that question, so 115 of 797 choices over the test questions are left out rather than
   answered as something else (`searchChips.test.ts` holds the ceiling). `--chips` in the scorecard
   changes 14 chips in the real box and checks the words typed fresh lead with the same row; the
   box-state pass pictures the chips and a chip's menu. Building them found two wrong answers, fixed:
   "extra base hits with risp" asked for every hit (and "xbh with risp" for every plate appearance),
   and a pitcher's hand beside an inning or a count ("hr vs lhp in the 7th or later") found nothing.
   A pick is counted on the pick that follows (`chips: n` on `command_palette_picked`).
   **Open:** chips for a player's stat on a name row ("Whitmore hr"), a ranking against a team and a
   team ranking; a season of a small count has no words ("2 hr seasons" reads as games, the parser's
   choice), so the grain chip cannot offer it.
   ✅ **The answer in the box** (Dec 3, v1.306.0). A player's stat says its place and of how many
   ("11 HR · 2026 · T-1st of 31"), from the one ranking the leader row and the board share, and the
   nightly `check-answers` now opens that board, shows every row and checks both. Beside it, the season
   game by game (`wpblPlayerSeries`): the board's own column over the player's lines to each night, a
   total for a count and the running rate for a rate, drawn only when its last point prints the
   row's figure, and not for WAR or under three games. The figure waits for its line, so the answer
   lands once. The lit row's link copies from a button or Ctrl+C (`command_palette_link_copied`).
   **Open:** a player under the qualifying bar has no place and says nothing about why; MLB's stat
   answers have no line yet (a call a row there).
   ✅ **Comparisons and lists** (Dec 3, v1.307.0). "Whitmore or Sato more HR" (`parseStatCompare`):
   both figures off the board on one side for both, the better first or the way asked ("fewer"), and a
   player with no line on that side said in words. "Or", or a word that compares, makes it one, so
   "Whitmore vs Schroder hr" stays the matchup; before this "whitmore or sato more hr" was read as
   Whitmore's home runs off Sato. "Hunters players over .300" (`parseListAsk`): the board's own
   qualified pool for the team (the player's team, as its filter reads it), counted past the figure
   as the board prints it ("2 of 8 players · Lexi Hastings leads with .400"), opening that board sorted
   so the passing rows lead. The nightly `check-answers` counts the rows on that board; 7 questions
   joined the scorecard.
   **Open:** lists on MLB (its board has no team filter in the address); a list of teams ("teams over
   .500"); a stat compare between two teams.
   ✅ **All time and records ever** (Dec 3, v1.308.0). From the second season, "most hr all time"
   and "career era leaders" open the table's All seasons (`season=all`), and the career board the
   box answers from reads no play log over every season, as that table does not (`every` on
   `WpblBoard`): Overall, wOBA, wRC+, FIP and the batted-ball shares, which it dashes, offer no row.
   A career league figure opens All seasons too. "Most hr in a game ever", "most strikeouts in a game
   all time", "most hr in any season" and "in a season ever" read as Find over every season, one row a
   game or a season (`every` on `ParsedRecord`); before this "ever" was a word the box ignored. "Most
   hr ever" alone stays the career ranking. Checked by tests only: there is no second season to open.
   **Not done, and why:** pace ("Whitmore on pace") waits for 2027 games, since every 2026 pace is
   the final total. MLB parity (league line, standings, playoffs, lineup spot) waits on use: 15 MLB
   picks in the last 60 days against WPBL's 305, which is the condition item 10 of "ready for the
   2027 season" set. A career count with no table column ("most singles ever") is no row; Find's
   `career.1` could answer it.
7. ✅ **The known gaps the fan set held** (Dec 1, v1.298.0). "last game" with no team is the latest
   day played (`day: 'last'` on the slate); "extra inning games" lists every game past regulation,
   latest first (the game records reader, since Find needs a stat or a team); "rookies" opens the
   2027 rosters until the draft is entered, then lists the picks and signings; "inside the park home
   run" says the league's data does not record one (`unrecordedSuggestions`, the row for anything
   the feed never says).
8. ✅ **What the first run found** (Dec 1). The list said it was final while a lookup was still out,
   so the row that led depended on how fast the play log read; held lookups now count as busy. The
   likeliest finish of a word leads whatever group its row is in ("stolen", "strike"); one swap beats
   two changed letters in a name ("scihano"); two names of one team are the team ("la queens");
   "stats" after a name is the name; "highest contact" is contact rate; "highest fielding
   percentage" opens the fielding table on FPCT; "lob" and "stranded" rank the teams (the feed leaves
   a player's LOB empty); a play that never happened answers Never ("steals of home", "triple play");
   "last" no longer reaches the typo pass. Countries already listed their players. Top 1 went from
   96.3% to 100% of 577. Then the fan phrasings: a name and a whole stat is asked as typed ("sato
   strikeouts" was finished to "per inning"), page names forgive a slip and a word in front ("the
   standings", "stanidngs"), "home rnus", "dingers", "walks drawn", "o sullivan", a team named in
   full before players whose names start with it ("la").
9. **Concepts as things**, still open: a month alone ("august"), "clutch" (WPA), the World Cup for a
   country.

**Phase 2: more power.**

10. ✅ **The reading as chips**: "Whitmore · HR · 2026 · vs LHP · 7th+", each one a menu, so a question
   is changed without retyping it (Dec 2, v1.305.0; the log under item 6).
11. ✅ **The answer in the box**: the figure, its rank and a sparkline or small table, with a share link
   (Dec 3, v1.306.0; the log under item 6).
12. ✅ **Comparisons and lists**: "Whitmore or Sato more HR", "Hunters players over .300" (Dec 3,
   v1.307.0; the log under item 6).
13. ✅ **The open items** from the sections below: all time and career scope (Dec 3, v1.308.0; the log
   under item 6). Pace waits for 2027 games and MLB parity for MLB search to be used.
14. ✅ **Count and order splits** (Dec 5, v1.317.0). Each plate appearance carries the count's split
   before the last pitch (`ahead`, `even`, `behind`; a full count is none of them, and a trip with no
   pitch letters takes the count its narrative ends on), whether it went through 1-0 or 0-1, which
   time the batter is facing that pitcher in the game (`tto`, by the matchup, so a pinch hitter's
   first trip is a first look) and what the trip before was by the same pitcher in the same half
   (`afterbb`, `afterhr`, `afterh`). All are situations (`SITUATION_KEYS`), so a hitter's season is
   summed from them and they rank ("avg ahead in the count", "ops 3rd time through the order"). A
   player with only a split now leads with the season line there ("Whitmore ahead in the count"),
   RISP included. Checked on 2026: ahead 570, even 691, behind 622 and full 286 make all 2,169 plate
   appearances; first, second, third and fourth times through are 1,377, 656, 134 and 2.
   **Open:** a pitcher's season in a split (a pitcher's line is not summed from plate appearances),
   so "Sato 3rd time through" lists the trips; "ahead in the count" is always the hitter's, so a
   pitcher's "ahead" is typed as "pitchers counts" or "pitcher ahead"; "lowest avg with risp" and the
   other "lowest" situational rankings read nothing, a gap older than this.
15. ✅ **The wrong answers a 406-question probe found** (Dec 6, v1.325.0). Most came from the box
   finishing a whole last word into a stat: "what team is Whitmore on" asked OBP, "Sato best start"
   counted starts, "Hunters games back" found backwards strikeouts, "when does the season start"
   offered 8-strikeout starts. A whole word is no longer finished (`WHOLE_WORDS` in finderParse.ts).
   New readings: a team's leader ("who leads the Hunters in HR", "Queens top hitter"), two teams
   compared ("Hunters or Queens more HR"), Opening Day, a team's record and games back, the best
   and worst team, a player's longest streak, the best hitter or pitcher in a split (OPS), a
   player's stats in a split or a season high, the fastest player (baserunning runs), and rows that
   say the league does not record injuries, coaches or salaries. Page words for the final, the
   bracket, the combine and the draft application.
   **Open:** "Whitmore best game" (Run value's best games by WPA could answer it), "fewest errors",
   "worst hitter" (left out on purpose), "fastest pitcher" (no velocity until TrackMan), "Whitmore
   home road splits", "batting average leaders min 30 AB", and a team's leader in MLB's box.

**Phase 3.** Voice on phones, through the same parser; the lit row's page preloaded so Enter is
instant; 50ms of work a key at 4x CPU in all three engines.

## Search: ready for the 2027 season (Nov 30, 2026) 🎯⚙️

The box already answers records, firsts, situations, matchups and spans, with a preview card beside
the list. Readers mostly look up players (86 of 116 picks, "Search: what's next" item 13), so the work
left is less about new phrasings than about the box staying instant, knowing a game is on, and being
checked against the boards it opens. In the order worth doing:

1. ✅ **A speed budget** (Nov 30, v1.282.0). `npm run sweep -- --search-speed`, CI's `layout
   search-speed` slice, types ten questions into the box on a production build and fails over a
   budget of main-thread work per key (docs/CI.md, "Search speed"). Building it found the box slow:
   185 to 527ms of work a key at 4x CPU, now 42 to 90ms. The shell re-rendered around the box on
   every key (`PaletteHost` in App.tsx), every row ran four `sx` objects (now classes on the list),
   each reader re-normalized the text and re-checked every long word against every stat word (kept
   per text and per word), and Home kept animating under the blurred backdrop (the photo rail, and
   every CSS animation under an open dialog, now paused).
   Then, the same day, on a phone layout at 4x: the box came up 600 to 650ms after the tap, nearly all
   of it React holding a lazy component back (App.tsx draws it from the preloaded module now: 265 to
   364ms); the rows draw a moment after the letter, in a render the next key interrupts
   (`useDeferredValue`), so a key reaches the screen in 16 to 24ms; the box's frame styles are one
   stylesheet written once; the readers' module imports are kept rather than re-resolved per key; the
   first situation question's play-log build (192ms) runs while it is still being typed
   (`warmQuestions`). The sweep types on a phone as well as a desktop. Tried and dropped: a CSS fade
   in place of MUI's (the focus the iPhone keyboard needs forces the same layout) and drawing the
   empty box's rows a render late (no change to the tap).
2. ✅ **The preview card on a phone** (Nov 30, v1.284.0). The top row grows its card's head
   (`SearchPreviewStrip`): four figures, a ranking's top three, a play's words. Only the top row,
   which is what Go opens: a phone has no pointer to light another, and the keyboard leaves room for
   one card. No band, facts or clip, which the row and the page already carry.
3. ✅ **A player in a game today** (Dec 1, v1.285.0). A player row says "At bat · Bottom 6, 1-2",
   "Pitching · Top 3 · 41 pitches", "On 2nd · Bottom 6" or "Live · Bottom 5 · 1-for-3" while their game
   is live, in the results, Recent and Most searched (`playerLiveNotes` in `src/wpbl/searchLive.ts`, off
   the live games' box-score lines, read only after the first search). "Whitmore today" answers that
   game's line (`playerDayAnswer`). WPBL only: MLB would be a call a row. The preview card leads
   with the line so far (`playerTodayLines`, Dec 1, v1.286.0).
4. ✅ **"Today", "tonight", "live", "scores" alone** (Dec 1, v1.285.0) open that day's games, live first,
   then by first pitch, which a game still to come now shows ("Today · 7:05 PM"). With none, the next game
   day or Opening Day (WPBL from its schedule, MLB from its season calendar). The empty box leads with
   "Live now" while a game is on, and a team alone on a game day shows its game. Also: Recent's × and
   Shift+Delete take one entry out.
5. ✅ **New names before any stats** (Dec 1, v1.283.0). A draft pick or signing recorded in
   `wpbl_roster_moves` with a name and no player row is found by name (`src/wpbl/searchNewcomers.ts`),
   after the players who have a row: "Rowan Castellano · Drafted · Rd 2 · NY". The row opens
   `/wpbl/rosters` scrolled to their line on the team's card, outlined. A name a player row already
   answers for is left out. Left for the draft itself: once the league's list is public, add its
   names to the corpus test and check them in the box.
6. ✅ **The answer row checked against its board, nightly** (Nov 30). `scripts/check-search-answers.mjs`
   (`wpbl-search-answers.yml`, 08:40 UTC) types 21 questions into the live box, opens each answer
   row's link and compares: a ranking's leader, value and ties with the sorted board, a Find count
   and latest date with its summary line, a player's figure with the card's season row, a record with
   the holder's box-score line or, when tied, the Find board. All 21 agreed on its first run. Fails
   on a disagreement, which pages the owner.
7. ✅ **A miss offers its closest reading** (Dec 1, v1.286.0). The misses readers left were mostly a
   question with one word too many ("least qualified strikeouts"), so the text is read again with each
   word left out, by the readers that answer at once, and a "Closest" group names the word ignored. It
   waits out the miss like the examples, and the close still reports the text as missed.
8. ✅ **A weekly misses digest** (Nov 30). "Misses by week", the first card on `/admin`'s Search
   tab (`admin_search_misses`, `src/lib/searchMissDigest.ts`): a week's misses grouped by shape
   ("[player] first hr"), half-typed text folded into what it became, each shape marked New or
   Reads now (answered by a reader built since). Read every week from April, when stat questions
   start; it picks the next readers, not guesses made in winter.
9. ✅ **Small open items** (Dec 1, v1.292.0). A team's per-game figures ("Hunters runs per game",
   "runs allowed per game"): the count over the team's own games off the Teams board's rows, with its
   place among the teams (`wpblTeamPerGame`). A rare play typed alone ("walk-off", "steal of home",
   "triple play") opens the latest one (`namedPlay` in `src/league/firsts.ts`), only for plays Find
   has no board for. A player's own firsts ("Whitmore first hr") had answered since v1.234.0. Left
   out: the inside-the-park home run, which the feed has never written (none of 2026's 75 home runs
   says so), so there is no wording to read yet.
10. **MLB parity** (names in a question, preview cards, league line), only if `/admin` shows MLB
   search in use.

Already done: a search as a link, `?search=` (Nov 30, `public/opensearch.xml`, read once by
`src/App.tsx`). Left alone on purpose: more phrasings ahead of real misses, chat-style answers and
voice. Each adds weight to every keystroke for questions nobody has asked yet.

## Search: what's next (Oct 14, 2026) 🎯⚙️

Site-wide, both sections. The box (`src/CommandPalette.tsx`, see ARCHITECTURE's "Search") now reads
names with typos and nicknames, Find questions, rankings, a year, two players, a team and a part of
its page, and a game or a WPBL pairing (v1.158.0, log below). What is left, roughly in the order
worth doing:

1. ✅ **Stat definitions** (Oct 14). "what is OPS+", "wRC+ meaning", "what does FIP stand for", or
   a term typed bare that cannot be a name or a ranking ("fip", "wrc+"), opens the section's
   glossary scrolled to the term, with its group switched on. Asked in words, the row comes first;
   bare, it waits behind the rankings. `askedTerms` in `src/league/glossary.ts`.
2. ✅ **Career and all-time** (Oct 14). "most hr all time", "career era leaders", "Whitmore
   career". MLB links its all-time board, but only on the sorts it fetches: it is the top 100 on a
   fixed list of career sorts, so "fewest hr all time" would rank the home run leaders and offers
   no row. WPBL's all-time row is the one-season table while there is one season; from the second,
   the Stats boards read every season at once ("Find over every season", below), and search opening
   them for "all time" is that section's step 4. A player opens on the career from either section
   (WPBL's card shows its one season until there is a second).
3. ✅ **The answer in the row** (Oct 14, v1.160.0). "Whitmore avg" puts ".312 AVG · 2026" in front
   of the player row's subtitle, for the first three player rows (`typedStat` in finderParse.ts,
   `resolvePlayerStat` on the bridge). A word for both sides ("strikeouts") is read on the side the
   player plays, and on the word's lean for a two-way player. WPBL answers from the lines search
   already reads; MLB makes one call per player, kept for the session, and answers a retired player
   with no year typed for the career.
4. ✅ **A peek at the leader** (Oct 14, v1.160.0). A ranking row says "Kelsie Whitmore leads with 9"
   (or "4 tied at 9"). It is the first row of the board the link opens, from that board's own
   columns and rules (`src/wpbl/statColumns.ts`, moved out of StatsView for this; MLB's `sortBoard`
   and qualifier), so the two cannot disagree. Recent keeps the row without the name, which would
   go stale. **Advanced stats too** (same release): OPS+, wRC+, wOBA, ISO, BABIP, K%, BB%, ERA+, FIP
   and K/BB in both sections, WAR and WPA on WPBL ("highest wrc+", "Whitmore war"). They are season
   figures only (`RANK_ALIASES` in finderParse.ts, which the Find parser never reads, since "2 war"
   is not a game). WPBL builds them with the table's own builders (`hittingColumns`,
   `pitchingColumns`, `OVR_COLS` in statColumns.ts), reading the run values only for wOBA, wRC+ and
   FIP and the play log only for WAR and WPA; MLB folds them in with the table's `withAdvanced`,
   reading sabermetrics only for wOBA and wRC+ and park factors only for OPS+ and ERA+. **MLB has no
   WAR**: "most war" there offers no row, because the site has no MLB WAR to rank. A career answers
   on MLB only the figures that need no league (K%, ISO and the like).
5. ✅ **Live games first** (Oct 14, v1.162.0). A team typed alone ("Dodgers", "SF score") asks the
   section's game lookup for today, and a game under way leads as "SF 3 at NY 2 · Live · Bottom 6".
6. ✅ **Teams as the subject** (Oct 14, v1.162.0). "SF team ERA", "most runs by a team", "Dodgers hr"
   open the team stats board sorted on the stat (`parseTeamRankText`). MLB's Teams board has the
   plain columns only, so an advanced figure there offers no row.
7. ✅ **The other section** (Oct 14, v1.162.0). A name the section on screen cannot find is looked
   up in the other one, after the section found nobody and only for a plain name
   (`src/otherSection.ts`).
8. ✅ **A part of a player's page** (Oct 14). "Ohtani splits", "Whitmore game log" opens the card
   scrolled there, through `lib/sectionScroll.ts` as a team page row does: the game log, splits,
   pitch mix, advanced, fielding and contract on MLB; the game log, pitch profile, matchups, hit
   locations and fielding on WPBL (`src/lib/playerParts.ts`). The scroll is held for three seconds
   while the card's blocks land, since the first one measured scrolled and was then pushed 470px
   down. On a phone, "Ohtani pitch mix" turns to a two-way player's Pitching tab (Dec 1,
   v1.293.1).
9. **Spans and splits.** ✅ A month and a range of two dates (Nov 10, v1.226.0): "hr in august",
   "aug 1-15", "between aug 1 and 15", and the Find board's When row takes a month or the last 1 to 20
   games. ✅ Extra innings, a doubleheader and a stretch of N games (Nov 20, v1.250.0).
10. **Records and firsts.** ✅ Records (Oct 14, v1.162.0): "most hr in a game", "longest scoreless
    outing" open Bests at that card (`parseRecordText`), and the season ranking steps aside for
    single-game words. ✅ Firsts (Nov 9, v1.216.0): "first home run", "first grand slam of 2026",
    "firsts" (`parseFirstText`, `findFirsts` in `src/league/firsts.ts`). No page was built: the answer
    is the play, opened in Game Center through `requestPlay` as Find's inning rows are, so a first
    needed only the plate-appearance lines. ✅ The runners' plays (Nov 10, v1.232.0): "first balk",
    "first stolen base", "first caught stealing", "first pickoff", "first wild pitch", "first passed
    ball", "first double play", "first triple play", read off every row with `runnerEvents` (the
    plate-appearance lines drop those rows), plus first single, sacrifice fly and bunt, bunt hit,
    infield hit, pinch hit, pinch-hit and leadoff home run, steal of home. A bare "firsts" lists the
    headline kinds only. A passed ball and a double play name the team. A win, a save and a complete
    game have no single play to open. A player's own firsts ("Whitmore first hr") since v1.234.0.
    ✅ Plate-appearance records (Nov 9, v1.216.0): "longest at-bat", "most fouls", "longest strikeout",
    "most pitches thrown to one batter", "most strikeouts in a row" and the rest (`parsePaRecord` in
    `src/league/paRecords.ts`). The measure is read there; every other word goes to the Find parser as
    a plate-appearance filter, and the Find engine ranks, so the record is the board's first row. Each
    opens its play; a record shared by more than three plays lists three, then Find. Regular season
    unless the playoffs are named. TrackMan records (fastest pitch, hardest hit, longest home run) are
    the Tracking board's, which has every 2026 game since Dec 10, 2026; a records entry for them reads
    that board rather than a second list.
11. ✅ **Questions in Recent** (Oct 14). A ranking, a Find question or a glossary term run from the
    box comes back in Recent, merged with the players and teams by when each was opened
    (`src/lib/recentQuestions.ts`). On this device only: the sections' synced recents are typed as
    a player or a team, and an older client drops anything else as it writes the list back.
12. ✅ **Keyboard** (Oct 14, v1.162.0). Tab completes the lit row's name into the box, ready for
    " avg" after it; "?" lists everything the box understands.
13. ✅ **Examples from use** (Nov 30, v1.273.0). Readers search for players: over the 45 days to
    Nov 29, readers other than the owner made 116 picks. 86 were a player or team found by name,
    3 were stat questions and 4 were example rows, and the 4 misses were typos. So the empty box
    leads with "Most searched" under Recent (`wpbl_most_searched`), and the 27 examples are cut to
    8 plus "?" for all. Look again in spring, when the season brings stat questions to read.
    Then (v1.274.0) a name alone shows the season on the first three player rows, and the typed
    letters are bold.
    Then (v1.275.0) the empty box leads with the page it was opened on: a player, team or game.
    Then (v1.280.0) the lit player or team has a card beside the list on a desktop
    (`SearchPreviewPane`, `resolvePreview`): the season in figures, a team's place and last game. WPBL only.
    Then (v1.281.0) every question row has one too: a ranking's top five, a team ranking's four teams, a
    position ranking, a Find question's latest matches, and a first's or a record's play. WPBL only.
14. ✅ **Measure the forgiving pass** (Oct 14). A pick of a row only the typo fallback found carries
    `forgiving: true`, and the Search box card says how many player and team picks it saved
    (migration `20261014194835`, not applied yet).
15. ✅ **Cache MLB name lookups** (Oct 14). `searchPlayers` keeps each name's answer ten minutes,
    shares a call in flight, and keeps no failure.

Two limits to keep in mind rather than fix. A player's name inside a Find question ("Whitmore 2
hr") was dropped from the Find row until Nov 10 (v1.219.0), when search began reading names against
the roster (step 2 below). MLB's search still drops it. And MLB has no regular-season page for a pairing of
teams, so "Cubs vs Cardinals" answers with their latest and next game only.

## Search: every stat at every grain (Nov 10, 2026) 🎯⚙️

A probe of 42 stat words in 15 phrasings each ("most X in an inning", "3 X in a game", "most X by a
team", ...) found 360 of 630 with no row; "most stolen bases in an inning" was the one a reader asked.

1. ✅ **The answer in the row** (v1.221.0). Every row that opens Find says how often and when last, or
   the record itself ("Record 4 · Heights, Sep 4"); the board's summary line gives the first and latest
   date. `src/wpbl/findAnswer.ts`, `finderAnswerText` and `finderSpanText` in `src/league/finder.ts`.
2. ✅ **The runners by the inning** (v1.221.0). Steals, caught stealing, pickoffs, wild pitches, passed
   balls and balks, read off every row's narrative (`runnerEvents`), on a pitcher's and a team's
   half-inning. Against the box scores: 115 of 116 steals, 21 of 22 caught, 93 of 93 wild pitches, 18
   of 24 balks.
3. ✅ **New fields** (v1.221.0). Singles and extra-base hits at every grain, sacrifice flies and bunts
   at a game, a season and a team's inning, times on base on a team's inning.
4. ✅ **Records with no ranking** (v1.221.0). Fielding ("most errors in a game") and season counts the
   tables have no column for ("most singles", "most errors"), as Find, only where no ranking row
   answers. "Fewest" stays no record.

Still unanswered after these, in the order worth doing:

5. ✅ **A team's game as a grain** (v1.222.0). `club` beside the player's game, on every side and in
   MLB: the side's lines summed per game in the engine, with `won` and a signed `margin`. "By a team",
   "teams with 15 hits", "shutouts", "no-hitters", "blowouts", "won by 10", "lost by 8", "errorless
   games"; "most runs by a team" with no game said stays the team stats ranking. 2026: 18 runs is the
   most (Heights, Sep 3), one shutout, no no-hitter.
6. **Spans**: ✅ a month and a date range (v1.226.0). ✅ Extra innings and a doubleheader as a game
   filter, and a stretch of N games in a row (Nov 20, v1.250.0). A series is dropped: the WPBL's
   regular season has none.
7. ✅ **Fielding by the inning** (v1.222.0). A fielder's half-inning: errors where the text charges one
   ("error by", "dropped", "muffed"), double plays, passed balls, steals allowed, and the position.
8. ✅ **Pickoffs and pitches seen over a game or a season** (v1.222.0). `playTotals`, read only when a
   question asks for them (`finderNeedsPlays`). A runner is named in the log by name alone, so
   `runnerResolver` matches the clause to the batters that team sent up in that game (every runner
   batted first): times picked off and steals of home are a player's too (6 of 6 pickoffs resolve).
   A pinch runner who never batted stays unnamed.
8b. ✅ **A fielder by position** (v1.222.0). "error by ss" names a position, so `fieldingInningLines`
   tracks who holds each one: the lineup cards' starters (`src/wpbl/fielders.ts`), every change the log
   writes ("Jua Park to 2b for Amanda Gianelloni"), and the play's own pitcher at P. Against 2026's box
   scores, every error and double play it places is on the right fielder: 144 of 149 errors placed
   (none wrong), 170 of 174 double plays (one wrong). Putouts and assists are read off the same
   clauses (`outsIn`): 1,604 of 1,642 putouts and 636 of 667 assists on the right fielder, 7 credits
   more than the box gives. A team's half in the field is a second switch on the grain (`byClub`,
   `clubinning` in the address, "by a team" in search), and a position is asked in words ("errors at
   shortstop", "by a catcher", "at 2b").
9. **Not answerable from the data**: intentional walks (11 recorded in 2026), left on base (never
   recorded), earned runs and RBI in an inning (the log cannot say).

Shipped after this list, all Nov 10: answers in the box land sooner and the highlight stays on the row
the reader saw (v1.223.0, #252); named games (cycles, complete games), streaks, splits by month, the
last N games and which arm a pitcher throws, plus a replay of the logged misses (v1.224.0, #253); the
answer on its own line, stat rows open the game, and keys typed before the palette loads are kept
(v1.225.0, #254); a month and the last games on the board, date ranges in search, most bunts
(v1.226.0, #255); every sacrifice bunt counted (v1.227.0, #256); verbs ("hit 2 home runs"), run
homers, one-run games, a season against one pitcher or in one situation (`seasonFromPas`, v1.228.0,
#257); a card per match on a phone (v1.229.0, #258); the question as chips (`src/ui/finderChips.tsx`,
v1.230.0, #259); the nearest questions with an answer when one has none
(`src/league/finderNearMiss.ts`, v1.231.0, #260); firsts for the runners' plays (v1.232.0).

Accuracy (Nov 10, v1.232.0): every event the play log is read for is now counted against the box
score, per player and game, on every pull request and nightly (docs/PLAY_VALIDATION.md §2b). Its first
run found 52 plate appearances the readers dropped (0-0 trips with no pitch sequence), now counted, and
that the box counts balks and passed balls once per runner moved.

Still open, in the order worth doing: MLB's search
reading a name inside a question; near-misses on another side at a play-log grain (counted only where
its lines are already in hand, so left out today).

## Find over every season, before 2027 (Nov 20, 2026) 🎯⚙️

Every board on Stats was cut to the one season picked in the menu, so nothing could answer "most
home runs in a game, ever" or "Whitmore career" across years. The feed returns in spring 2027 and
these must work the day the first 2027 final lands. Built and checked against the dev fake 2027
(`dev/devSecondSeason.ts`, dev settings), since there is no second season to look at yet; nothing
changes on the site until there is one.

1. ✅ **The engine** (Nov 20). Handed lines from several years, `runFinder`'s season grain keeps one
   row per player per year (`season` on the row) instead of summing them, and `career` (`career.1`
   in `q`) sums every year into one. A stretch stays inside one season unless it is a career's. A
   fielder's games are counted per year, and each year's row is held to that year's rate bar
   (`qualifyFor`; the bar over every season is a career's, which no one season reaches). The answer
   line names the year of a date or a season once the matches span more than one. One year's lines
   come out exactly as before. Tests in `src/wpbl/__tests__/finderSeasons.test.ts`.
2. ✅ **All seasons on Stats** (Nov 21). `?season=all` (`WpblSeasonPick` in `SeasonContext.tsx`),
   offered first in the season menu and the phone's Filters sheet once there are two seasons, and
   read by every Stats board that ranks lines or players: Players and Teams (career totals),
   Leaders, Bests, Find and Charts. Not Overall, whose run values are fit to one season's league,
   and not Standings, a team page or anything else, which read the pick as the current year and
   name it in their menu. The stored seasons are one year each, so these boards sum the box-score
   lines; the rate bar scales with the games, so it is a career's. Find offers "Each season" or
   "Career" (Seasons, under + Add), shows a Year column on season rows, reads every season's play
   log for the inning and plate-appearance grains, and keeps "all" on every link it builds; its
   answer line (`findAnswer.ts`) reads `season=all` the same way, through the same bars
   (`finderQualify.ts`).
3. ✅ **Bests over every season** (Nov 21): the record book all-time, every date with its year
   (`GameYearContext` in `src/ui/gameLine.tsx`, which Find's dates use too).
4. ✅ **Search** (Dec 3, v1.308.0): "all time", "career", "ever" and "in any season" open that scope;
   "in 2026" picks the year. A player's own career line in the answer row.
5. **Overall over every season**: WAR and run value summed per season and then added, rather than
   one model fit across years. Fielding's play-log columns (range, throw-outs) dash over every
   season until then.

## Search: the gaps a 268-phrasing probe found (Nov 20, 2026) 🎯⚙️

A probe ran 268 questions a fan might type through the live box; 156 answered. Shipped the same day as
v1.249.0, in six steps: stat words no longer reach a stranger through the typo pass (`NOT_NAMES`) and a
half-typed milestone answers ("Hunters 100th"); bio, birthday, draft and jersey questions; standings;
the league's own line and a player's place on every stat answer; the Pitch by pitch rates and every
column by name ("best whiff rate", "k/9", "leverage", "best baserunner"); the playoffs as a cut, the
lineup spot ("cleanup hitters", "batting 9th"), the biggest plays by win probability and leverage, and
two-way players. ARCHITECTURE's Search entry names the modules.

Still open, in the order worth doing:

1. **MLB parity**: the league line, standings, playoffs and lineup spot are WPBL's alone.
2. **Columns the tables do not have**: BB/K, opponent average. ✅ Holds and blown saves, derived from
   the play log (Dec 4, v1.312.0, the Pitching table's Relief view).
3. **Pace** ("Whitmore on pace"), once 2027 games exist. ✅ Spans ("most hr in 5 games", Nov 20, v1.250.0).
4. ✅ **"Hunters runs per game"** and other team per-game figures (Dec 1, v1.292.0).
5. ✅ **Plays named in words** ("triple play" without "first", Dec 1, v1.291.0). Not the inside-the-park
   home run, which the feed has never written.
6. **Next game and yesterday** say nothing in the offseason; a row naming opening day once it is public.

## Search: names, records for every stat, looser wording (Nov 10, 2026) 🎯⚙️

A probe of about 30 phrasings found the misses: "most walks in a game" offers nothing (no Bests card
for walks), "most walks game" opens the SEASON leaders, "Sato vs hunters" reads as two players,
"whitmore off sato", "strikeouts inning", "hr at home" and "most pitches at bat" offer nothing, and
"hr vs boston" opens Boston's own home-run ranking. The root of most of them was that Find could not
ask about one player, so a name was dropped. Four pull requests, in this order (decided Nov 10):

1. ✅ **One player in Find** (Nov 10, v1.218.0). `playerId` on the query (`by` in the address, since
   `player` opens a player), at a game, a season and a pitcher's inning; at a plate appearance it is
   the matchup's batter (Hitting) or pitcher (Pitching), and `finderPlayerAt` swaps one for the other
   when the grain changes. Not at a team's half-inning, which is nobody's. A Player picker over the
   teams; a player with nothing asked is their game log in date order.
2. ✅ **Names in the search bar** (Nov 10, v1.219.0), with the matchup reading.
   `parsePlayerQuestion` in `src/league/playerQuestion.ts` finds roster names (whole, or the surname
   when it is no question word or team word, a possessive only with its apostrophe), takes them out,
   and hands the rest to the Find parser unchanged; a team-only rest is `parseClubScope`. The roster
   comes from the section through the search bridge (`resolvePlayerQuestion`), with who has hit and
   who has pitched off every season's lines, and the side a two-way player plays most for a
   team-only question. In the palette a batter-vs-pitcher row leads the compare row, a player's
   question leads Find, and the Find readings that would drop the name go. A player and a team is no
   compare lookup any more ("hunters" found a player). "Sato vs hunters" / "at Boston" / "against LA": the player's games against the team in
   date order, and a second row with their season against it. "Whitmore vs Sato" / "off" / "facing"
   with one batter and one pitcher: their plate appearances first, the side-by-side compare second.
   "Whitmore 2-hit games": the question narrowed to the player. WPBL only; MLB's search later.
3. ✅ **"Most X" for every stat and grain** (Nov 10, v1.219.0). `parseRecordQuestion` in
   finderParse.ts reads the team, place, year and grain ("in a game", "in an inning") off first, then
   the stat as a ranking, on one side (the stat's lean, or the side a word like "allowed" names). The
   Bests card where one keeps it and nothing narrows it, else Find at that grain asking for at least
   one, ranked highest first, so the record is the first row. A player's own record goes through the
   player reader. Bare "most X in an inning" stays the Find reading's (`inningRecord`, which also
   knows "biggest innings"). Asked for: "most walks in a game", "most strikeouts in
   an inning", "most pitches in an at-bat", "most hr in a game by Whitmore", "most hits vs Boston".
4. ✅ **Looser wording** (Nov 10, v1.220.0). Records take the grain word bare
   (`BARE_GAME_SPAN`, `BARE_INNING_SPAN`; never "innings pitched", "games played" or a number before
   "innings"), and the season ranking steps aside for a bare "game" once a stat is read. The
   plate-appearance grain and its records read "at bat" with or without "in an" (not after a number:
   "100 at bats" is a count), and the search bar's gate passes those words. A stat with an opponent or
   a place and no number is `parseScopedRank`: Find's season grain asking for at least one, beside
   the team-total row, counts only (a rate against one team is a few dozen plate appearances).
   "Home runs" is never read as "at home" any more, whichever reader takes the place first. The
   corpus is `src/__tests__/searchCorpus.test.ts`, every phrasing pinned to the row the palette puts
   first. One part of the plan was wrong and was left out: Hitting's row for "3 strikeouts in an
   inning" is a team's half-inning with 3 strikeouts, which can happen, so it stays. Also fixed:
   switching Find to plate appearances drops a floor one trip cannot reach ("5+ strikeouts"), which
   had matched nothing and read as 0. Planned as: Grain words count wherever they sit ("most walks game", "strikeouts inning",
   "hr at bat"); "in", "at", "on", "vs" are optional where nothing hangs on them, kept where they
   mean something ("in the 7th", "at home", "on 0-2"). "hr vs boston" offers both readings. No row
   for a side that can never match ("3 strikeouts in an inning" on Hitting). A corpus of about 80
   phrasings, each with the row it must open first, every miss above among them.

## Find by the inning (Nov 9, 2026) 🎯🔬

"Any pitcher with three strikeouts in an inning" is a Find question at a grain the board does not
have yet. Decided: **no new page and no second results view.** Search stays the front door (the
Find parser already turns a typed question into `?board=find&q=`), the Find board stays the answer,
and the inning becomes a third grain beside game and season. Branch `feat/inning-finder`.

The data holds up: on the 2026 log the plays' strikeouts match the box scores to one (330 against
331), every play names its pitcher, and seven pitcher-innings had three strikeouts (none had four,
and nobody threw an immaculate inning).

1. ✅ **Inning lines** (Nov 9). `inningPitchingLines` in `src/league/inningLines.ts`: one line per
   pitcher per half-inning, in the finder's own line shape, with BF, outs, K, BB, HBP, H, HR, R,
   pitches and strikes. Outs are read off the next row (a double play and a caught stealing count),
   a half with a pitching change is two lines, and R is the runs scored on the pitcher's watch, not
   the runs charged. League-neutral; tests in `src/league/__tests__/inningLines.test.ts`.
2. ✅ **The grain in the engine** (Nov 9). `FinderPer` gains `'inning'`, pitching side only;
   `runFinder` takes the lines as `FinderOptions.innings`, the way it takes fielding, and searches
   nothing on another side. The fields are the game line's own where they mean the same (K, BB, H,
   R, pitches, baserunners), so a question keeps its conditions across grains, plus Inning and Outs
   recorded. Columns: INN, BF, H, R, BB, K, P. `q=inning~so.gte.3` in the address. "1-2-3" and
   "immaculate" are just conditions (outs 3, BF 3, baserunners 0; K 3+, pitches 9 or fewer).
3. ✅ **The board** (Nov 9). Pitching's grain switch reads Single games, Single innings, Season
   totals (`grains` on the shared `FinderBoard`, so MLB's is unchanged). FindView reads
   `fetchWpblPlayLog(season)` only once the inning grain is picked, held with its season; the
   postseason scope, corrections and finals only come through the existing paths (5 innings of 3+ K
   in the regular season, 7 with the playoffs, which matches the database). Five examples:
   3+ strikeouts, Immaculate, 1-2-3, 3+ runs, 25+ pitches. Switching to Hitting or Fielding drops
   the question back to single games.
4. ✅ **The parser** (Nov 9). "in an inning", "in one inning", "in a single inning", "per inning"
   set the grain; "immaculate inning" and "1-2-3 inning" are their conditions with no number
   needed. Read before the stats, since "inning" alone is innings pitched ("5 innings, no walks"
   stays a start). Only a section that passes `{ innings: true }` gets inning readings, so MLB's
   search offers none. The search row reads "Pitching, single innings".
5. ✅ **The row** (Nov 9). An inning row opens Game Center on Play-by-Play, scrolled to the
   pitcher's first batter of that half: in the app through `requestPlay` (entryUrl.ts, taken once
   by the game it names), in a new tab through the `#play-N` fragment. The first batter, not the
   first row, because substitutions are not drawn as rows. A run scoring on a balk mid-at-bat can
   arrive as a row holding the count so far; it is no longer a batter faced (one row in 2026).
6. ✅ **The plate-appearance grain** (Nov 9). `plateAppearanceLines` in the same module: one line
   per trip to the plate, filed under the batter on Hitting and the pitcher on Pitching. It carries
   the count before the last pitch (foul rule applied), pitches, fouls, outs and runners it began
   with, runs on the play, the event as 0/1 fields under the game line's own keys, and walk-off.
   No RBI and no earned runs, which the log cannot state. `q=pa~...`; the switch reads Games,
   Innings, PAs, Seasons when there are more than two (fits 375px). Parser: "10-pitch at-bats",
   "8-pitch walks", "home run on 0-2", "full count", "bases loaded", "grand slams", "walk-offs",
   "2-out hits"; the event needs no number there, and a search row reads "0-2 count and Home runs
   at least 1". Checked against the database (playoffs in): 6 at-bats of 10+ pitches, 22
   bases-loaded walks, 7 grand slams. A hitting side at the inning grain was left out: a batter's
   half-inning is nearly always one trip to the plate, which this grain already is.

Shipped Nov 9, 2026 as v1.211.0 (#239). Follow-ups, in the order taken:

7. ✅ **Runners in scoring position and which inning** (Nov 9, v1.211.1). A `risp` field on the plate
   appearance; "with risp", "with runners in scoring position", "bases empty", "with runners on".
   Which inning in words at either grain: "in the 7th", "first inning", "5th or later", "after the
   6th", "before the 3rd", "extra innings" (past the league's regulation length, which the parser is
   now told). A count beside it is a pitcher's inning, an event with no number a plate appearance.
   Both play-log grains are in the layout sweep's routes (the play log was already recorded).
8. ✅ **Team half-innings** (Nov 9). Hitting's inning grain is a team's turn at the plate
   (`teamInningLines`): the batting counts, two-out runs (`r2`), how far it trailed as the half began
   (`trail`) and whether it took the lead (`tooklead`). Rows and tally are teams, with the team's
   mark where a portrait goes and "Team" over the column. Search: "5-run innings", "innings with 4+
   runs", "two-out rallies", "comebacks", "go-ahead innings"; a run count reads on either side, the
   team first. Database check (playoffs in): 26 innings of 5+ runs (the most, 10), 59 with 2+
   two-out runs; 23 comebacks in the regular season. The score is the log's running sum, so a game
   with missing plays can misread a lead from that point.
9. ✅ **Runs of plays** (Nov 9, v1.213.0). Three plate-appearance fields, each set only on a run's
   last plate appearance so a run matches once and the board's own order lists the longest first:
   `hrrow` (a team's home runs in a row within the half, both sides), `krow` and `retired` (the
   pitcher's, within the game, across innings). Retired is read off the outs, not the event: an out
   made and the batter not on (no hit, walk, HBP or fielder's choice), since infield flies and errors
   both arrive as `unknown`. Search: "back-to-back home runs", "b2b hr", "3 straight home runs", "5
   strikeouts in a row", "retired 10 straight", "9 straight outs". The search bar's gate also passes
   "comebacks", "go-ahead innings", "with runners on", and "most runs in an inning" / "biggest innings"
   open the inning grain, which already ranks highest first. 2026 (regular season): one back-to-back
   (two with the playoffs), three runs of 3+ strikeouts (the most, 4), and 9 retired is the longest.
   A run's row opens Game Center at its last plate appearance, not its first.
10. ✅ **Matchup filter** (Nov 10, v1.218.0). `batterId` and `pitcherId` on the query, asked at the
    plate-appearance grain only (the one line that names both players), on either side: a pitcher on
    Hitting is who batters faced, a batter on Pitching who pitchers faced, both is the head-to-head.
    The cut comes before the count, so the tally's "of N" is trips in the matchup. A matchup with no
    stat asked is its log in date order. Pickers under Matchup list who came to the plate (and who
    pitched to them) in the plays on screen, under the team each did it for most; `bat` and `pit` in
    the address, dropped with the grain. In the search bar since v1.219.0: "Whitmore vs Schroder"
    leads with their plate appearances, the side-by-side compare second.
11. **TrackMan fields** where a game has them, **win probability per plate appearance**, and **feat
    alerts** (immaculate innings, walk-offs) to Discord, Bluesky or Home.
12. **Across seasons** once 2027 plays exist, and **MLB** once its plays are mirrored (below).

Known limits: inning R is runs on the pitcher's watch, not charged runs; no RBI or earned runs on a
plate appearance; the 658 plays the feed calls `unknown` count as plate appearances with no event;
a walk-off on a wild pitch or balk is not one (it is no plate appearance); an inning row opens at
the pitcher's first batter, not the strikeouts.

**MLB** gets steps 2 to 5 for free once its plays are mirrored (ROADMAP.md item 6): the engine takes
a `League`, nothing in it is WPBL's. An MLB season is about 190k plays, too many for the browser, so
there the lines are built in Postgres and only the matches are read.

## Leverage index (Nov 9, 2026) 🔬

✅ **The engine and three surfaces shipped Nov 9, 2026** (see the log):
[`derive/leverage.ts`](src/wpbl/derive/leverage.ts), Tango's definition with this league's own
transitions priced by the win model. LI on every play of the win probability chart, pLI and gmLI on
the player page's Advanced tables and on the Stats table's Overall side. Checked against the play
log: the average plate appearance is 1.00, the bases-loaded, two-out, down-one last of the seventh
is 11.5.

**What it could do next**, cheapest first. Each reads numbers that are already computed.

- **The play-by-play.** A small LI beside each plate appearance, or a mark on the ones at 2.0 and up.
  The rows and the model are already on the page.
- **Live games.** The current batter's LI in the live strip and on Home's live card: the one number
  that says "tune in now". `leverageIndex` takes the state `deriveSituation` already reads.
- **Search and Find.** "highest leverage plays", "biggest spots of 2026", "Whitmore's at-bats at LI
  2+". A Find condition on LI fits the play grain beside the base-out and score filters.
- **Clutch.** WPA divided by pLI, less WPA/LI (context-neutral wins): FanGraphs' Clutch. Needs
  `wpaLeaders` to also sum WPA/LI per play, which is one more field on the same walk. Two seasons of
  this league is still a small sample; label it as a record, not a skill.
- **Bullpen use.** Per team, relievers ranked by gmLI: who a manager trusts. A small card on the team
  page, and the shape of a postseason preview.
- **Compare.** pLI and gmLI on the two-player table; the boards it reads already carry them.
- **Watch.** Rank clips by the LI of their play as well as by the swing: a strikeout that ended a
  bases-loaded tie is the clip a fan wants, and it moves win probability less than a homer in the
  third.
- **Share and Discord cards.** "LI 4.2" on a recap's swing of the game. The cards read stored numbers,
  so this waits until leverage is stored per play, if ever.
- **MLB.** The engine is WPBL-bound through its win model. MLB's Game Center draws its own win
  probability from the feed; an LI there would come from MLB's published tables, not this code.

## Live notes (Nov 10, 2026) 🎯🔬

The live game companion: as a game is played, every first, record, milestone, streak and rarity
it produces, each with the earlier plays that prove it. **The owner sees all of them; readers see
only the few that score highest.** WPBL only until MLB is scoped. Bluesky posts made from them stay
manual, since a post cannot be edited and the league corrects plays.

**One engine, three surfaces.** A pure function over the play log, rerun on every poll, so a note a
correction removes simply stops being produced. It reads what Find reads (`plateAppearanceLines`,
`runnerEvents`, `FIRST_KINDS`, the fielding readers) so a note cannot disagree with a Find answer or
a first. History is every earlier game, the frozen 2026 files included, so "first in WPBL history"
holds in 2027 without reading every season live. Notes the public does not see are hidden, not
private: the engine runs in the browser for everyone, and only the selection differs.

**What it notices** (the admin list is meant to be as wide as the log allows):

- **Counted facts at every lens.** Each play yields facts (a home run, a 6-4-3 double play, a
  runner thrown out at home 7-2, a pinch-hit homer, an error at short), and each fact is counted at
  every lens it has: the league ever, the postseason, the season, the team, the player's career and
  season, the pitcher it came against, the batter and pitcher pair, and the **crew**, the exact
  defenders in the chain ("first 6-4-3 double play from these three"). The first, second and third
  time at a lens are notes; so are round numbers (the 10th, the 100th).
- **Records in a game, an inning, a plate appearance**: a player's hits, homers, walks, steals, a
  pitcher's strikeouts and pitches, a team's runs and hits, the longest plate appearance. New,
  tied, or the nth time.
- **Watches**: a no-hitter or a perfect game through each inning, a cycle one hit type away, extra
  innings.
- **Streaks**: hitting, on-base and home run streaks across games, batters retired and strikeouts in
  a row, homers in a row, a team's wins in a row. Game streaks are regular season only, as MLB keeps
  them: the postseason neither extends one nor ends it.
- **A team's own history**: its first win, its 10th, its 50th, its first postseason win.
- **Situations**: "down 4 after 5 innings: teams are 1–12", from every earlier line score.
- **Matchups**: the batter against this pitcher, before the trip.
- **Leaders**: takes or ties the league lead in a counting stat.
- **The final**: the score's first time (Scorigami), comebacks, margins, shutouts, no-hitters.

**Scoring.** Category, lens (the league ever counts most, a player's season least), how often the
kind happens (a first single is common, a first triple is not), which time it is, and whether it is
a new record. A later note in the same group (a no-hitter through 5, then through 6) replaces the
earlier one. Readers see the top few at or above the public bar, one for each moment: a shutout
that is also a complete game shows once, as the complete-game shutout.

**Order of work.**

1. **The engine and a backtest**, on the frozen 2026 files: `npm run notes` prints every note of a
   game or the whole season and how many clear the public bar, which is how the bar is tuned. The
   tests run all 40 finals.
2. **The owner console** in `/admin`: every note of a live or finished game, by score, filtered by
   category and lens, the evidence one tap away, copy as a Bluesky post, mark as posted (and flagged
   if a correction later removes it). Find opened on the current situation. Not part of the
   redesign, so it can ship this winter. **Built Nov 13, 2026** (`/admin` → Notes), all but opening Find on
   the current situation, which is left for later.
3. **Readers' notes in Game Center**: the top notes as a strip while a game is live and a section on
   a finished one. Built on the redesigned Game Center beside the live field, so it is built once.
4. **Later**: hiding or promoting a note for readers (an owner-written table behind a writer
   function), push for the top tier, win probability swings, MLB.

## Where new things go (decided Aug 27, 2026)

The section has four nouns: games, teams, players, and **the league itself**. The fourth has
never had a home, which is why the media shelf sits on Home and the archive, the primer, the
glossary and the map have nowhere to be. Two containers, decided rather than drifted into:

- **Findings**, a chip on the Stats tab, for anything computed from the play log that ends in an
  answer: the steal economy, what a play is worth, what a count is worth, spray tendencies. One
  chip, however many cards. Shipped Aug 27. Rules for its cards are in the log entry above.
  **Folded into Run value on Sep 10, 2026 (v1.80.0)**: the container was right about its cards
  and wrong about being a destination, and the traffic said so. The rules survive in
  `src/wpbl/PlayValue.tsx`, which is also where the evidence is written down.
- **`/wpbl/league`**, for the durable half that is not a number: where the 118 players come
  from, the primer and glossary (#4), the inaugural-season archive (#2), the media shelf
  **moved off Home**, this-day, the awards ballot, the puzzle. All of it still works in
  February, which is more than the rest of the section can say. **Built and held back on Aug
  27**, not shipped: the page and the move both work, and the page wants another pass first.

**The league page gets no nav pill yet, deliberately.** It ships as a real path with real
sub-URLs, linked from the footer and one card on Home, and earns a sixth pill from the events or
does not get one. Two reasons: the top pills are already the least reachable place on an 812px
phone and the sixth used to sit off-screen entirely (see the note in
[`BottomNav.tsx`](src/wpbl/BottomNav.tsx)), and the footer is a proven crawl path, since it is
how Google found `/privacy` and `/terms` while `/mlb` sat undiscovered for months. Promoting it
later costs four lines; demoting it after it disappoints costs a redirect and an apology.

---

## The data-mining backlog (Aug 20, 2026)

Everything above was scoped from what the section is *missing*. This list came from the other
direction: reading the schema and querying production to find what is already **stored and
unread**. It is a menu to work through over the rest of the season and into the winter, not a
one-off, so nothing here gets deleted when it ships. It gets a ✅ and a pointer to the log.

Numbers are real, taken from the live DB on Aug 20, 2026 (16 final games, 1,527 plays, 393
batting lines, 766 tracking rows). Where a probe says "in the sample" it read 1,000 rows,
which is all PostgREST returns without paging.

> Re-run any of these with the anon key: `curl "$VITE_SUPABASE_URL/rest/v1/<table>?select=…"
> -H "apikey: $VITE_SUPABASE_ANON_KEY"`. Public-read RLS means the whole mirror is queryable
> from the shell in one line, which is how this list got its numbers.

### The three underused assets

**1. `pitch_events` / `pitch_sequence`: a pitch-level dataset nothing reads.** ✅ *shipped as
the Pitches board, Aug 20, 2026 (see the log)*. Six codes, 2,801 pitches in the sample: `B`
ball 1139 · `K` called strike 553 · `P` in play 542 · `F` foul 392 · `S` swinging strike 151 ·
`H` hbp 24. That is roughly 4,300 pitches across every final game, against TrackMan's 766 rows
across **two**. Three findings that made it cheap: `pitch_sequence` is the same data as a
string and agreed with `pitch_events` on all 739 rows that had both, so the string is the
whole read; both are null on exactly the plays that are not plate appearances (steals, wild
pitches, subs), so a row with a sequence is one completed PA with no double counting; and
`batter_id` / `pitcher_id` are only 2.4% and 1.4% null, so the play log keys on our own player
ids after all. **The feed's own `type` labels are wrong** and this is the trap: `K` arrives as
`"unknown"` and `P` as `"pitchout"`. Decode the code letter locally, never the label.

**2. Hit direction is in the narrative text, at near-total coverage.** 475 of 522 balls in
play in the sample name a fielder or a field (`ss` 69, `3b` 58, `lf` 53, `2b` 46, `cf` 44,
`rf` 39, …), and the 47 misses were "up the middle" and "to p" / "to c" phrasings the probe
regex did not cover rather than plays with no direction. That is a league-wide spray dataset
for **every** game, with no radar involved, sitting in a column already fetched for other
reasons.

**3. Base-out state plus `runsOnPlay()` gives run expectancy for free.** ✅ *shipped as the Run
value board, Aug 23, 2026, behind the experiments switch: see the log*. Every play stores outs and all three bases, and
summing runs chronologically reconstructs the score at each play. So RE24, and a WPA-shaped
leverage number (✅ *shipped Nov 9, 2026: see Leverage index above*), are derivable from our own 1,527 plays with no new field and no new table.
The table it produced is itself the finding: nobody on and nobody out is worth **1.13 runs** in
this league against roughly 0.5 in the majors, which is what makes a borrowed table unusable
here.

### The list

Tags as above: 🎯 casual · 🔬 serious fan · 🎮 fun/game · ⚙️ infra.

- **Play of the game / biggest swings of the season** 🔬🎮. ✅ *the engine shipped Aug 23, 2026
  behind the experiments switch; the biggest-swings list itself was built and cut, see the log*. Build the run-expectancy table from our own play log,
  rank every play by its RE change. It is also the honest half of win probability (#6) without
  needing a credible seven-inning win model, and every entry is a tappable name, which the
  traffic section says is the retention lever. **Still open**, and all of it now cheap because
  `derive/runExpectancy.ts` is pure and the values are already computed: a Game Center badge on
  the game's biggest play (the per-game play rows are already fetched there, so it costs no new
  request), a Home "swing of the day" card, which is the half of this that only works while
  games are being played, and the permanent top-10 in the archive (#2).
  The `batter_id` worry in the original entry is gone: 18 of 1,725 plays are missing one and
  every one of those is a pickoff or reached-on-error row rather than a plate appearance.
- **Spray charts on player pages** 🎯🔬. ✅ *shipped Sep 10, 2026, on player pages and
  `/wpbl/season` ([`SprayChart.tsx`](src/wpbl/SprayChart.tsx), from the play text)*. A fan diagram per hitter from asset 2, with
  pull/middle/oppo percentages, and the inverse for a pitcher. Lands on the surface that
  correlates with return visits.
- **Daily "Call the Play" puzzle on the site** 🎮. [`derive/trivia.ts`](src/wpbl/derive/trivia.ts)
  is already written, pure and seeded, and only Discord can reach it. Seed it from the date so
  everyone gets the same play, add a shareable result grid. ~980 usable plate appearances is
  about three years of daily puzzles, and it needs no live feed. **The strongest durable item
  on this page after the archive.** *First on the winter order (Sep 27): see Next.*
- **This day in the inaugural season** 🎯. A dated card replaying that day's recap, box,
  highlight reel and article. Everything is already mirrored (75 videos, 20 articles). Turns
  the archive from a static page into a daily surface.
- **Fan awards ballot** 🎮🎯. Every player in the league is a rookie and nobody has voted on
  anything. MVP, best pitcher, play of the year seeded from the leverage list. Uses the
  existing browser-writes-through-RLS path, and it *peaks after Sep 22* rather than dying with
  the feed. **Half built, Sep 6, 2026**: 13 categories in
  [`awards.ts`](src/wpbl/awards.ts) (five the numbers can argue about, eight only a fan can
  settle), shortlists in [`derive/awards.ts`](src/wpbl/derive/awards.ts) that reuse the MVP
  race, the run-expectancy table and the win model rather than inventing a second number for
  anything, the votes table and its two aggregate-read RPCs in
  `scripts/migrations/20260906214500_add_wpbl_fan_awards.sql`, and the client in
  [`awardVotes.ts`](src/wpbl/awardVotes.ts). **What is left is the surface**: the ballot and
  the running tally on `/wpbl/league`. The migration is applied. **Its write path was broken
  and is fixed** (Sep 7): the client upserted, which this table cannot accept, so no vote it
  ever took would have been stored. Go through `castWpblAwardVote`, which now calls
  `wpbl_cast_award_vote`; see the Sep 7 log entry. The bracket pick'em is the first surface
  on the ballot and is a working example of the whole path.
  One vote per browser (the analytics localStorage id), opening the day after the last
  regular-season game and closing Sep 23, except "Build Around Her", which stays open until
  spring and is the only thing on the section that still takes an answer in January.
- **Who owns whom: the batter-vs-pitcher board** 🔬. Four teams and six pairings means the same
  hitter and pitcher meet again and again, but the samples are smaller than this entry used to
  claim: across the 2026 regular season the most any pair met is 10 times, 85 pairs met 5+ times
  and 314 met 3+. Anything drawing a duel should lead with PA and the counts, not an average.
  ✅ **Shipped, three surfaces**: the comparison page draws ONE pair (Sep 12), the player card lists
  every opponent from both sides of the plate (Sep 28), and `/wpbl/matchups` is the league-wide
  board (Sep 28). Next is a "vs this pitcher" line on Game Center's Live tab for spring 2027, which
  first has to decide whether it means this season or a career, and that decision belongs to the
  multi-season work (#2), since these tables will mix 2026 and 2027 the day the first 2027 play
  lands.
- **Season series pages** 🎯. Six rivalry pages: running series record, the H2H grid, the
  matchup edges, every game log. Six durable indexable pages from data already held.
- **Where they come from** 🎯. `hometown` on 118 players and `birth_date` on 65: a league map,
  an age curve, youngest and oldest. Indexable prose and images for a section that has almost
  none, which feeds SEO (#3). **Coverage recheck Aug 27: `hometown` is on all 118 and
  `birth_date` on 106**, and the tail is the story: USA 64, Canada 18, then Mexico, Australia
  and Japan on 9 each, South Korea 4, and one player each from Venezuela, the UK, France,
  Puerto Rico and Curacao. Ages 18 to 40, median 24.
- **Rolling form** 🎯. A last-5-game OPS sparkline per player. Nothing on the section answers
  "who is hot right now".
- **Fielding in the Stats tab** 🔬. 303 fielding lines, computed in `stats.ts` already, surfaced
  only on player and team pages. Also unlocks a catcher board from `sba` / `cs`. (Same item as
  #7, restated here because the data audit reached it independently.)
- **Errors behind the pitcher** 🔬. Unearned runs and errors charged while each pitcher was on,
  from fielding lines plus narratives. Nobody else covering this league will have it.
- **What every kind of play is worth** 🔬. ✅ *shipped Sep 11, 2026 on the Run value board
  ([`PlayValue.tsx`](src/wpbl/PlayValue.tsx))*. The league's own linear weights, already computed by
  `playRunValues` and never shown: home run +1.55, double +0.82, single +0.54, walk +0.34,
  groundout -0.43, strikeout -0.52, double play -0.97, and the sacrifice bunt at **-0.00 runs
  across 14 attempts**. One small table settles "should they bunt" and "is a strikeout worse
  than a groundout" for this league rather than by analogy to the majors. (Data audit, Aug 27.)
- **What a single pitch is worth** 🔬🎯. ✅ *shipped Sep 10, 2026 as the count board on Run
  value*. Counts reconstruct cleanly from `pitch_sequence`, 5,657
  pitches, and nothing uses them: after 1-0 a hitter reaches base 48.4% of the time, after 0-1
  37.2%. **Eleven points of on-base on one pitch.** League first-pitch strike rate is 53.6%,
  and per-pitcher it separates (Kelsie Whitmore 72.0%, Gigi Schiano 43.2%), though only nine
  pitchers have faced 60 batters. `derive/pitches.ts` decodes the letters already and stops
  short of the count. (Data audit, Aug 27.)
- **Direction on every batted ball, from the prose** 🔬. 973 of 1,489 plate appearances name a
  fielder or a field in the narrative ("grounded out to 3b", "singled through the left side"),
  which crossed with `event_type` (groundout / flyout / popup / lineout) is a batted-ball
  profile for the whole season with no new ingest. Ground rates separate pitchers cleanly:
  Jill Albayati 69.2% on the ground, Raine Padgham 34.4%. Per batter it is thin, ~26 located
  balls for a regular, so this is a pitcher and team surface before it is the spray chart
  above. (Data audit, Aug 27.)
- **One ballpark, all season** 🎯. Worth confirming and then saying somewhere: the feed names a
  venue on 2 of 30 rows and RetroWPBL names one park on all 15 it covers, and they are the same
  Springfield ground. If that holds, "home" in this league means batting last and nothing else,
  which is context for every home/away number on the section. The record is consistent with it:
  the home side is 8-21 and scores fewer runs, 7.33 to 7.57. (Data audit, Aug 27.)
- **The season in 30 seconds** 🎯. Each team's W-L path and run differential over time as one
  chart, from 30 game rows. Makes a good share image.

### Visuals (Sep 13, 2026)

A second pass at the same data, asking what could be DRAWN rather than tabulated. Nothing here
repeats a chart that already exists (season shape, win probability, spray, team radar, pitch
location, the count and take/swing boards). Three of these extend entries above rather than
replacing them, and say so. Suggested first two: Scorigami and the count subway map, because
both are cheap, survive Sep 22 and make a share image.

**Durable**

- ~~**WPBL Scorigami** 🎯🎮. A grid of every final score, lit the first time it happened and linked to
  that game. In an inaugural season every score is a first, so the grid is mostly dark and fills in
  next year. From `wpbl_games` alone; postseason finals count here, since a score is a score.~~
  ✅ *Shipped Sep 13, 2026 as `/wpbl/scorigami` (see the log).*
- ~~**Road to Springfield**. Arcs from all 118 hometowns converging on the one ballpark.~~ ❌
  *Dropped Sep 30, 2026: illustrative map art and motion pieces are an artist's work, not
  something to generate. See the winter order.*
- **The count as a subway map** 🔬🎯. The 12 counts as stations, edge thickness for how many
  plate appearances traveled it, color for on-base rate from there. Draws "What a single pitch is
  worth" above: the 1-0 against 0-1 split (48.4% vs 37.2%) becomes a visible fork.
- **Umpire zone personalities** 🔬. Called-strike rate per plate umpire, `K` against `B` from
  `pitch_sequence`, keyed on `umpire_crew`. Only as wide as RetroWPBL's coverage (20 of 25 finals
  on Sep 1), and it must read the STARTING plate umpire per inning, not the crew list, since one
  game swapped the plate umpire in the 6th.
- **Pitcher barcodes** 🎯🔬. A pitcher's season as a strip of colored ticks, one per pitch (ball,
  called strike, whiff, foul, in play). An attacker and a nibbler look different before a number is
  read. Doubles as share-card art.
- **Game quilt** 🎯. Every game's win-probability line as a small tile, ordered by `excitement`.
  Tap a tile to open the game. *The top six of it shipped Oct 11 as "The wildest games" on
  `/wpbl/season`, each with its line; the full grid of all 40 is what is left.*
- **Who owns whom, as a web** 🔬. Batters and pitchers as nodes, edges weighted by plate
  appearances and colored by who won the matchup. A drawn form of the league-wide board still
  open under "Who owns whom" above; four teams make the web dense enough to read.

**Postseason, while games are still being played**

- ~~**When the runs come** 🎯. Runs by inning per team as a heatmap, regular season beside the
  postseason. From the line scores.~~ ✅ *Shipped Sep 14, 2026 as Runs by inning on `/wpbl/season`
  (see the log).*
- **Longest battles** 🎮. The season's longest at-bats drawn pitch by pitch, foul after foul, to the
  result. From `fouls` and `pitch_sequence`.
- **Tug of war** 🎮. A small rope per bracket game that moves on every lead change, sized to sit on
  the scoreboard strip.

**Odd, and real**

- **The league's edit history** 🔬. A diff-style timeline of what the league changed on a box score
  after final, from `wpbl_game_revisions`. Read-only by nature, and the only record of those edits.
- **Hear the game** 🎮. A game's win probability as a rising and falling tone, a click on each run.

## Player charts (Oct 20, 2026) 🎯🔬

Every player on two stats at once, the shape a table sorted by one column cannot show. MLB's
`/mlb/charts` plots the 30 teams; four teams make a thin plot, so WPBL's dots are players. The
frame is shared: [`src/ui/charts/`](src/ui/charts/) holds `ScatterPlot` (every dot a real link, a
tap pins the card before a second tap opens the player, a viewBox about the width it is drawn at so
the type stays readable on a phone), MLB's tooltip and `niceTicks` moved there from `src/mlb/`, and
`scale.ts`, the axis and guide arithmetic with no React in it, so `scripts/visuals/` can draw the
same axes for a share image.

**Shipped (v1.174.0):** Stats › Analysis › **Charts** (`/wpbl/stats?board=charts`, a query param,
so no new route), [`ChartsView.tsx`](src/wpbl/ChartsView.tsx) over
[`derive/charts.ts`](src/wpbl/derive/charts.ts). The side switch picks the charts: Hitting is
OBP vs SLG (OPS lines across it) and Swing% vs Contact%; Pitching is ERA vs FIP (with the ERA =
FIP diagonal) and F-Strike% vs BB%; Overall is Pos WAR vs Pit WAR for two-way players, the one this
league can ask and MLB barely can. Regular season only, qualified players by default (the Players
table's bars), from the stored seasons and the Pitch by pitch board's play log, so the board reads
nothing new. Labels only, no subtitles (the copy rule in CLAUDE.md, Oct 21, 2026). F-Strike% vs BB%
and the Overall side came off the board in v1.191.0 (Oct 29, 2026); Hitting is the only default.

**Next, in order:**

- **One headline chart on `/wpbl/season`**, OBP against SLG, linking to the board.
- **Share images.** Two-way players first (Kelsie Whitmore sits alone in the top right), through
  `npm run visual` using `scale.ts`. Recheck every number against the full season first.
- **Shipped Dec 4, 2026 (v1.311.0):** a player's dot on their own page (OBP vs SLG, K% vs BB%,
  `src/wpbl/player/LeagueChart.tsx`), and Strike% vs Whiff% on the board. K% vs BB% was already there.
- **More pairs, each a chip on the board once there are more than two a side:** pitches per PA
  against OBP; RE24 against WPA (when it mattered); OPS against left-handers and right-handers
  (platoon); batting runs against baserunning and fielding runs. wOBA against RE24 was weighed and
  dropped: over a 15-game season it is mostly noise. Groundball against
  flyball pitchers and the age curve on the visuals menu below are the same frame.
- **MLB's three team plots onto `ScatterPlot`**, which brings them the tap-to-pin and real links,
  and DraftValue's hand-drawn scatter with them.
- **Not planned:** a team highlight. A season total carries no team, and a traded player's team is a
  fact about a date (`src/wpbl/CLAUDE.md`), so coloring by `team_id` would put a traded player's whole
  season on the team they finished with.

## Offseason visuals (Sep 24, 2026)

A share series for Bluesky and Reddit, posted as "Offseason Visual #N" once or twice a week
through the winter. **This is a menu, not a schedule: the owner picks which one is next, every
time**, and nothing here is committed to or in order. Posted so far: #1 the hits bar chart race
(screen-recorded from the season page). Road to Springfield was dropped Sep 30, 2026 and is
not on the menu.

**How one gets made.** `npm run visual -- <slug> --n <number>` renders a visual from
[`scripts/visuals/`](scripts/visuals/) into `share/visuals/<slug>/` (gitignored) at three sizes:
1200x630 (Bluesky, link previews), 1080x1350 (Instagram feed, Discord, Reddit), 1080x1920
(stories). An animated one gets an .mp4 and a .png of its last frame, a static one the .png
alone. The series frame (the "Offseason Visual #N" tag, the title block, the footer, the three
layouts) lives in [`scripts/visuals/kit.ts`](scripts/visuals/kit.ts), so a new visual draws only
its own chart. **Re-check every number against the full season before it goes on an image**: the
figures below come from roadmap audits made with about 30 games in the mirror, and the season
finished at 40 finals plus the postseason.

**Where to post.** r/dataisbeautiful wants an [OC] tag and a comment naming the source and the
tool; r/sabermetrics suits the run-value ones; r/baseball the history and player ones. Link each
post to the site page it comes from, which is also the backlink work in docs/BACKLINKS.md.

**Ideas**, tagged 🎞️ animated or 🖼️ static:

- 🎞️ **Every home run of 2026.** Each homer drops onto a drawn field toward the side the play text
  names ("homered to left"), in date order, with a counter and the hitter's name.
- 🎞️ **Strikeout bar chart race.** The pitching twin of #1.
- 🎞️ **Scorigami fills in.** The grid lights up game by game in date order and ends mostly dark.
- 🎞️ **Every pitch in 30 seconds.** Each pitch of the season falls into a ball, called strike,
  whiff, foul or in-play pile.
- 🎞️ **Game quilt.** All 40 win-probability lines as tiles, dullest to wildest (`excitement`),
  then the wildest drawn out in full.
- 🎞️ **Longest at-bat, replayed** pitch by pitch with count bulbs, foul after foul.
- 🎞️ **Standings as a horse race.** The standings-by-date chart on `/wpbl/season`, recorded.
- 🎞️ **The stolen-base economy.** Runner dots sprint from first to second, the safe and the caught,
  then this league's break-even rate.
- 🎞️ **Tug of war** for each game of the final, a rope that moves on every lead change.
- 🎞️ **Hear the game.** The final's win probability as a rising and falling tone, a click on each
  run. A video with sound.
- 🖼️ **What every play is worth.** The league's own linear weights; the sacrifice bunt was worth
  -0.00 runs across 14 attempts (August figure).
- 🖼️ **Hall of Firsts timeline.** First hit, home run, win, save, walk-off, as one poster.
- 🖼️ **Run expectancy diamond.** The 24 base-out states as diamonds; bases empty with nobody out
  is worth about 1.1 runs here against about 0.5 in MLB.
- 🖼️ **The count as a subway map.** On base 48% after 1-0 and 37% after 0-1 (August figures).
- 🖼️ **Anatomy of the championship.** Game 5's win-probability line annotated with its swings.
- 🖼️ **Pitcher barcodes.** Each pitcher's season as a strip of ticks, one per pitch.
- 🖼️ **The chaos index.** Balks, wild pitches, passed balls and hit batters per game against MLB
  rates. Affectionate, not mocking.
- 🖼️ **Where the runs came from.** Every run by how it scored, and the share that never came off
  the bat.
- 🖼️ **Groundball vs flyball pitchers**, a named scatter from the batted-ball type in the play text.
- 🖼️ **Who owns whom.** The batter-vs-pitcher duels as a web.
- 🖼️ **Age curve**, 18 to 40, against OPS.
- 🖼️ **The data All-WPBL team**, drawn on a diamond.
- 🖼️ **The league's edit history.** What changed on box scores after final, as a diff
  (`wpbl_game_revisions`, which only we hold).
- 🖼️ **The season calendar**, a heatmap of every game day.
- 🖼️ **Home was not an advantage.** One ballpark all season, so "home" only meant batting last.

## From the Nov 1, 2026 brainstorm 🎯🔬

Big ideas outside every existing list, sorted by when they can start. Where each sits in the one
order is [ROADMAP-PRIORITIES.md](ROADMAP-PRIORITIES.md).

### Before the 2027 season: the live field 🎯

An animated diamond in Game Center: fielders, runners moving on each play, the count and outs, and
pitch location from TrackMan. It is the second screen
beside the broadcast; ESPN streams every WPBL game in the US. It extends `src/ui/BaseDiamond.tsx`
(occupied bases today) rather than replacing it, and is drawn from data, not illustrated.

**WPBL only** (Dec 24, 2026; it was to be built on MLB's spring training first). Tested on the 40
recorded finals while the feed is quiet, then wired to the 2027 feed in the spring.

**The engine first, Nov 8, 2026** ([docs/LIVE_FIELD.md](docs/LIVE_FIELD.md)): the timeline model,
its invariants and the MLB adapter, built apart from the drawing so the redesign does not redo it.
Every finished 2026 regular-season game (2,383) passes; 14 recorded games are the fixtures.
The WPBL adapter reads all 40 finals of 2026 to the line score, with six guessed moves in the
season. `advance()` handles live polling and `npm run field` prints a timeline. Left: the drawing,
with the redesign.

### Consider before next season: a weekly email digest 🎯

Push drew 12 subscriptions across the season; the Discord invite converted 7.7%. Email is the other
channel people keep. A Monday digest built from what is already computed (results, leaders, the
week's best games and plays), monthly in the offseason. The decision is whether to run a third
channel at all, made in the spring, not a build now.

### When the league announces a second season

Each needs the real shape of 2027 (teams, venue, dates), so none starts on a guess. What has been
reported, none of it final: the season between July 25 and Sept 16, probably at one newer stadium
near a major airport ([The IX, Nov 23](https://www.theixsports.com/news/wpbl-re-signs-37-players-hints-at-new-home-for-2027-season/)),
and the same four teams (the league's 2027 roster explainer, Nov 8).
One stadium again would put home and road splits off another year; that park's own factors would still
need splitting from Springfield's.

- **The home-park era (build)** 🔬. Every 2026 game was in Springfield, so park factors and home
  and road splits have never existed for this league. Park factors from our own run-expectancy
  table, a page per venue, home and road splits on player and team pages, road trips and travel.
  Park factors need a regression to the mean that a 30-game season makes heavy; say so on the page.
  The ballpark data and the weather that go with it are in "The home-park era" under the Dec 7,
  2026 review below.
- **The press box (build)** 🔬. Game notes before every game, the pack a team hands broadcasters and
  writers: streaks, matchups, milestones, quick facts, as a page and a printable file. Broadcasters
  and writers who use it link back, and links are the SEO brake (#3).
- **Fantasy (to explore)** 🎮. A free season-long game scored by run value, so it rewards what the
  site already measures. Only with enough players to draft from (six teams is about 180). Different
  from the pick'em, which picks games. The largest build here.
- **Projections and a season simulator (started Nov 20, 2026)** 🔬. Owner-only on /admin →
  Projections until the rosters fill out: returning production per team and player projections
  ([`derive/projections.ts`](src/wpbl/derive/projections.ts)). Next steps follow the rosters, in
  ROADMAP-PRIORITIES item 23: replacement level and team strength after the draft, projected
  standings at 20 a team, the simulator and "sim this matchup" on the real schedule. Must say
  plainly how noisy 30 games is. TrackMan feeds a hitter's K% (Whiff%) and a pitcher's BB% (Chase%)
  since Dec 20, 2026, measured by `npm run projection-check`.

---

## From the Dec 7, 2026 MLB sources review 🎯🔬

MLB will be sunset (owner, Dec 7, 2026; no date yet), so the MLB section gets no new features. A
survey of every MLB data source we do not use (StatsAPI's unused endpoints, Baseball Savant,
Retrosheet, Lahman, the Chadwick register, Umpire Scorecards, odds and weather APIs) was read for
what the WPBL could have instead. Most of what MLB offers the section already has. These four did
not exist anywhere in the roadmaps; the order is in ROADMAP-PRIORITIES (13b to 13d, 20).

### Live scores from the league's socket (consider this winter)

StatsAPI pushes a live game's changes; our ingest polls the league every two minutes. The league's
socket (`wss://stats.womensprobaseballleague.com/v1/ws?channel=boxscore:<gameId>`, ARCHITECTURE §7)
already sends `boxscore_snapshot` and `boxscore_updated`, and `listen-wpbl-tracking` reads only
`tracking_activity_updated`. Reading the box score envelopes too would put a play on the site
seconds after the league has it. Decide this winter; build against the 2027 feed, since a socket
message's shape is only knowable once games are live, and keep the poll as the fallback and the
writer of record (the ingest owns box scores).

### ✅ Player external links (Dec 26, 2026, v1.421.0)

Every player page links out: socials, the league's own player page, Baseball-Reference's Bullpen,
Wikipedia, WBSC. Links only, never copied content, the rule Reading already follows.

**The league already publishes the socials.** Its WordPress `wpbl_player` records (`/wp-json/wp/v2/wpbl_player`,
130 players, two pages of 100) carry `instagram_account`, `twitter_account`, `tiktok_account` and
`youtube_account` in `acf`, plus `stats_player_id`, the feed id that joins them to our players.
Filled on Dec 7: Instagram 93, X 37, TikTok 23, YouTube 11. **The values are hand typed and dirty**:
`https://instagram.com/Rosi del Castillo` (a name, not a handle), `https://x.com/@handle`, and a
YouTube field holding a single video's URL. So the sync normalizes to a handle per network, drops
what does not parse as one (counted, never guessed), and an owner override on `/admin` wins over
the league's value, the same shape as clip tagging's `manual` rows. `school` and `highest_level`
are empty on every record. The other links (Bullpen, Wikipedia, WBSC) are by hand on `/admin`, and
WBSC's comes from the World Cup crosswalk where a person is already matched.

### The home-park era: ballpark data and weather (when the league names the 2027 parks)

Everything ballpark-specific waits for the league to say where 2027 is played; the item above
("When the league announces a second season") is the plan for park factors and splits. Added:

- **Watch `wpbl_venue`.** The league's WordPress has a venue type (`/wp-json/wp/v2/wpbl_venue`),
  one record today: Robin Roberts Stadium with address, city, state, capacity 5,000, photo and a
  map link. The 2027 parks will most likely appear there first; `watch-wpbl-news` already walks the
  custom types, so a new venue should alert the owner.
- **A venue record per park**: name, city, coordinates, capacity, surface, roof, field dimensions
  where published, and the league's own fields. Coordinates feed the two items below.
- **Game-time weather on previews**: Open-Meteo's forecast (no key; the free tier is
  non-commercial, under 10,000 calls a day, and needs "Weather data by Open-Meteo.com" linked next
  to the data). After the game, RetroWPBL's recorded weather stays the record, as it is today.
- **Travel**: road trips and distance between parks, now that teams travel at all.
- **Day and night**: first pitch against sunset at the park, for day and night splits.

The fourth, umpire scorecards, has its own section below.

---

## Umpire scorecards (scoped Dec 7, 2026) 🔬

Umpire Scorecards (umpscorecards.com) grades every MLB plate umpire's calls against the pitch's
tracked location: accuracy, expected accuracy, and runs each call moved toward one team. **We did not
have location** when this was built: TrackMan's `plate_location_side` and `plate_location_height`
existed for 766 pitches in two games, and since Dec 10, 2026 exist for every 2026 game
(`wpbl_pitch_tracking.raw`), which is what version two needs. So version one measures **how big the zone played**, not
whether a call was right, and says so in its labels. Version two adds accuracy when location exists.

### What the data holds (measured Dec 7, 2026)

- All 40 finals have a plate umpire (`wpbl_game_details.ump_home`, from RetroWPBL), and no crew
  changed mid-game (`umpire_crew` never longer than four).
- **9 plate umpires**, from 1 game (Brian Delp) to 8 (Kelly Dine).
- **6,297 takes** (a `B` or `K` in `pitch_sequence`) over 2,855 plate appearances. League called
  strike rate per take: **31.9%**.
- **The count dominates the call**: called strike rate per take runs from 9% at 0-2 to 56% at 3-0
  (0-0 38%, 1-2 11%, 2-0 40%, 3-2 15%). An umpire's raw rate is mostly the counts their games
  reached, so the count has to come out first.

### The measure: strikes above expected

For every take, the expected chance of a called strike from the count, adjusted by that pitcher's
and that batter's own rates (log odds, shrunk toward the league, every rate computed **without the
umpire being graded**). Strikes above expected = called strikes minus the expected count. The probe
(a throwaway script over the public API, not in the repo):

| Plate umpire | Games | Takes | Called strike % | Expected | Strikes above expected | Per game |
|---|---|---|---|---|---|---|
| Joelyn Pullano | 5 | 755 | 35.9 | 31.5 | +33.1 | +6.6 |
| Po Chun Liu | 3 | 461 | 35.6 | 32.2 | +15.5 | +5.2 |
| Steve Berardino | 5 | 890 | 32.7 | 31.7 | +8.7 | +1.7 |
| Brian Delp | 1 | 173 | 34.7 | 31.6 | +5.4 | +5.4 |
| Kate Hart | 4 | 647 | 31.8 | 31.1 | +4.7 | +1.2 |
| Janet McKeen | 6 | 904 | 33.4 | 33.0 | +3.3 | +0.5 |
| Emilie Herpick | 4 | 674 | 30.3 | 30.7 | −2.9 | −0.7 |
| Annie Monachello | 4 | 586 | 29.5 | 32.5 | −17.6 | −4.4 |
| Kelly Dine | 8 | 1,207 | 27.9 | 34.3 | −77.6 | −9.7 |

One standard error is about 16 strikes per 1,000 takes, so most of the table is inside noise and
two ends are not: Kelly Dine's −78 is about five standard errors, Joelyn Pullano's +33 about two
and a half. That is a finding worth a board.

**Check before trusting it: the pitch codes are the scorer's, not the umpire's.** A scorer who
logs some called strikes as swinging would look like an umpire with a small zone. Kelly Dine's
games show nothing odd (swinging strikes are 11.0% of strikes against 8 to 13% elsewhere), but the
engine's tests should cross umpire with source (feed against RetroWPBL, which overrides reviewed
plays since Dec 1) and the board should say the codes are the scorer's.

### Runs, and which team it helped

Each strike above expected is worth the count's strike-minus-ball run value from
[`derive/countValue.ts`](src/wpbl/derive/countValue.ts), the league's own table. Summed per umpire
that is **run impact**; split by which team was pitching it is **favor**, Umpire Scorecards' name
for runs that went to one side. Per game it is noise at about 70 takes a team; season totals per
umpire and per team are the honest grain, and a game card shows it only as context.

### Surfaces

1. **The engine**, `derive/umpires.ts`, pure: takes from `pitch_sequence` through `countsThrough`,
   the expected model, strikes above expected, run impact, favor. Unit tests on fixtures, and a
   check that the league's total strikes above expected is zero by construction.
2. **The Umpires board** in Stats: games, takes, called strike %, expected, strikes above expected
   (total and per game), run impact, and K%, BB% and runs per game in their games. Only umpires with two
   or more games behind the plate are listed (owner, Dec 7: one game is not a sample). Definitions in
   `InfoDot`s; the only caption is "Crews via RetroWPBL".
3. **The game card**: in Game Center's game info, beside the crew already shown, the plate umpire's
   called strikes against expected for that game and the season's line.
4. **Search**: "biggest strike zone", "Kelly Dine", "umpires" already answers with the crew list
   (`searchMoreAnswers.ts`), which gains the line.

No new table, no ingest change: everything is in `wpbl_game_plays` and `wpbl_game_details`.
About two pull requests (engine and board; game card and search).

✅ **1 and 2 built Dec 7, 2026 (v1.327.0)**: [`derive/umpires.ts`](src/wpbl/derive/umpires.ts) and
[`UmpiresView.tsx`](src/wpbl/UmpiresView.tsx), `/wpbl/stats?board=umpires`. On the resolved play
log (RetroWPBL's letters over the league's) the ends move a little from the probe: Kelly Dine −70.7,
Joelyn Pullano +32.7. Run impact does not always share the sign of strikes above expected (Kate Hart
+6.7 strikes, −2.5 runs), because the extra strikes came in cheap counts; that is the column doing
its job.

✅ **3 and 4 built Dec 7, 2026 (v1.328.0)**: Game info on a final reads "Called strikes 36 of 99 takes ·
36.3 expected (−0.3)" and the plate umpire's season line, and the board gains **By team** (strikes
above expected on a team's pitches and on its hitters, and net runs). Favor per game was measured and
left out: a median of 1.3 runs and at most 3.5, and in 3 of 40 games at least the final margin, which
a card would read as "the umpire decided it" with nothing to say a call was wrong. By team is
centered (each umpire is measured against the others, so the league's raw total is about −18 strikes,
which would otherwise land on every team); every 2026 figure there is within about one standard
error. Strikes and runs can disagree by team (New York's hitters saw +19 strikes but gained runs,
because their extra strikes came in cheap counts). Search: "biggest/smallest strike zone", "umpire
scorecards", "Hunters strike zone", an umpire's whole name or "umpire Dine", and the crew answer
carries each umpire's figure. Left: version two, when pitches carry a location.

### Copy

Matter of fact, and fair to people who are named: "Strikes above expected", "Called strike %",
"Run impact". Never "missed calls", "bad", "accuracy" or "correct" in version one, because without
location nothing here knows whether a call was right.

### Version two: accuracy, when location exists

Once pitches carry a location (every 2026 game since Dec 10, 2026, and TrackMan through the
live socket in 2027), grade each take against the rulebook zone the way Umpire Scorecards does: correct and
incorrect calls, expected accuracy, and favor from the calls that were wrong. Batter height is not
in the feed, so the zone's top and bottom need a decision first (TrackMan's per-pitch zone if it
sends one, else a league-wide zone). The same engine could later run on the World Cup, whose play
logs have pitch by pitch from 2023 on.

✅ **Built Dec 11, 2026 (v1.349.0)**: [`derive/umpireCalls.ts`](src/wpbl/derive/umpireCalls.ts). Each located
ball and called strike (6,207 in 2026, intentional balls out) is graded against the batter's own zone:
ABS's 27% and 53.5% of standing height, the plate plus the ball's radius, and 2 inches either side
that never count against the umpire. Heights are `wpbl_players.height_in` (v1.348.0, 35 players,
about three quarters of the takes); the rest use 5' 6". The umpires adjusted for height in 2026, which
is why one league zone was not used. The board gains **Calls by location** (Correct%, strikes outside
by edge, balls inside, and a League row: 88.5%, 401 of 522 wrong strikes wide); a final's game info
reads "Calls 133 of 154 correct (86.4%) · 21 strikes outside · 0 balls inside"; search answers "most
accurate umpire", "missed calls", "umpire accuracy" and adds Correct% to an umpire's name. Version
one's copy rule still holds for its own columns. **Left**: expected accuracy (a call's difficulty
from its distance to the edge) and favor from the wrong calls, a missed-call location chart, and
measuring at mid-plate rather than TrackMan's front edge.

✅ **One model, Dec 12, 2026 (v1.359.0)**: version one is deleted. With 98% of 2026's takes located
(6,188 of 6,297), its count-based expected rate measured as the less accurate one: an umpire whose
games saw more pitches in the zone read as a big zone (Pullano +6.5 a game by the count, +3.4 by
location; Dine −5.2 and −8.5). Strikes above expected now come from the other umpires' calls on
pitches in the same place, by inch from that batter's zone edge, in `derive/umpireCalls.ts`, and the
board is one umpire table (Correct%, Str out by edge, Balls in, Above, Per G, Runs) plus By team.
K%, BB% and R/G went with the old table.

---

## Owner notes, Dec 7, 2026: search and Watch 🎯

The same evening's admin items shipped with them (award winners picked in /admin → Awards, and the
chart maker's axes).

### Search

**Shipped in v1.334.0 (Dec 8, 2026).** A superlative and a team ("highest average firebells", "lowest
era hunters", "most hits firebells", "who has the highest average on the firebells") read as the team's
leaders (`parseTeamLeaderText`), with the team total under Related, and "who leads the firebells"
offers WAR, OPS and ERA. "team" said keeps the total; an opponent ("vs firebells") keeps the ranking
against it. A game's or an inning's record offers both sides where both have the stat
(`parseRecordQuestion`); a season and a team's game stay one side, and MLB keeps its Bests card. On a
phone, Find draws the Stats table's ranked list, and the full table is one shared choice
(`src/ui/fullTable.ts`). Found on the way: a search opened while Stats was up kept the board's team;
the address now carries the filters too. Not done: a team's pitch rates ("highest whiff rate
firebells"), since the Pitches board has no team filter for the row to open on.

- **A team's leaders for a rate stat.** "most hits firebells" lists San Francisco's leaders, but
  "highest average firebells" and its relatives do not. Every rate a leaders phrasing takes should
  scope to a team the way a counting stat already does, with the team's qualified bar.
- **Both sides of a game event.** "most ground balls in a game" answers for hitters only; it should
  also offer the pitchers who allowed the most in a game. The same pairing applies to most batted-ball
  and plate-discipline events (fly balls, line drives, strikeouts, walks, whiffs): find every game
  record that has a pitching side and answer with both.
- **The stats table from an answer is wider than the Stats page.** Opening a result that lands in the
  stats table stretches it sideways so the page scrolls. It should take the Stats page's own width and
  column set wherever it can.

### Watch (`/wpbl/watch`): a full audit

- Each player's podcast appearances and other video on their page and in their Watch filter, not only
  clips.
- Every WPBL-related upload from day one belongs here, including the channels and creators outside
  the league's own that cover it well. Decide the source list first (which channels, how a video is
  judged WPBL-related, region blocks), then the sync.
- Audit the tab end to end before building: sections, order, filters, the player and team pages'
  video, empty states, and what a reader finds first. Expect more changes than the two above.

**Audited Dec 7, 2026; all eight findings fixed in v1.333.0:**
1. Videos YouTube no longer plays stayed listed: the sync now stamps `gone_at` and the public read
   hides those rows (a removed Short, and a press conference stream that never aired).
2. The league's weekly EXTENDED reels read as `highlight`, so each took Featured for three days, went
   to Discord as new and sat on its game as "Highlights 2". Now kind `extended`, "Extended highlights".
3. A four-minute reel filed as a full game (the league had renamed it). The details step now reads
   each title again and reclassifies a renamed upload; a "broadcast" under 30 minutes is `other`.
4. Player pages and the Players shelf showed Shorts only. Podcast episodes, compilations and features
   are tagged by the full names in their titles (`tagFeature`) and show beside the clips.
5. Fan compilations and features were not linked to players: the same tagger.
6. The Podcast shelf held four trailers under a minute or two: a podcast under 10 minutes is `other`.
   The Group Chat LIVE show stays, since Group Chat is the podcast's own name.
7. 182 of 317 Shorts named nobody in the title. The tagger now reads the description when the title
   names nobody (surnames and full names only); 217 descriptions read by hand took untagged Shorts
   from 149 to 123, and the Data API fills the rest on the next run.
8. Team pages had no video: they now end with the team's clips and videos.

Left from the note above: sources outside the two mirrored channels. The fan channel is complete
and the league's is complete; other channels with WPBL video are news segments and commentary, and
some re-upload full games without rights, so none is mirrored until a source is chosen by name.

## Owner notes, Dec 8, 2026: Find on phones and desktop 🎯

✅ Built in v1.335.0 (Dec 8, 2026), one pull request, in the order D, A, B, C, E, F. On the way: the
season and the playoffs moved out of Find's Filters sheet into "+ Add" on a phone, the desktop
dropdown moved into a portal (the Question card's `overflow: hidden` cut it after one row), and Find's
`/` now wins over the site search's on that board.

### What the owner's phone screenshots showed

1. **The question box sinks under the keyboard.** It sits mid-page and nothing in `src/` reads
   `visualViewport`, so the browser parks the input just above the keyboard, and the "Ask ›" line,
   the name suggestions and the results all draw below it, out of sight.
2. **A ranking is lost.** "Highest avg 5+ pa" read in search as "Batting average ≥ .005", with "not
   used: highest pa"; on Find it became PA ≥ 5 sorted by PA, with no AVG column.
3. **Four ways to add a filter**: the text box, "+ Add", "Filters" and each chip's ▾, beside Clear
   and the link.
4. **The chip editor covers the answer.** The PA sheet leaves five rows in view, and a count like
   50 takes 45 taps of the stepper; there is no Qualified.
5. **A plate appearance board with one batter repeats the name** on every row, puts the result (BB,
   FO) in gray meta while INN, OUT, ON, B and S get columns, and ends with a one-row "Most Plate
   Appearances Matching" card reading "6 of 6". One row said "Out" beside FO and GO: check it.
6. **Search's Find card says the leader twice** ("first, Denae Benites" over the list) and shows the
   parser's leftovers as "not used: …".

### The plan

- **A. Question mode on a phone.** A tap on the box opens a full-height panel with the input pinned
  at the top, as search does: the reading, the name suggestions, then a live top 3 that redraws as
  the words change. `visualViewport` keeps its bottom above the keyboard. Ask or Enter commits,
  closes and scrolls to the results. Search's Find card and this panel draw from one component.
- **B. One way to change the question.** The chips are the question: a tap edits one, and "+ Add"
  opens a picker with the text box at its top. "Filters" folds into "+ Add"; Clear and the link
  share one small row.
- **C. Editing beside the answer.** On a phone the editor is a short sheet with the live count and
  the results still in view; a number is typed on the numeric keypad, with presets (5, 10,
  Qualified). The stepper stays for small counts only.
- **D. A ranking survives.** "N+ pa/ab/ip/g" is always a floor on that stat, never a value for the
  ranked one. "Highest X" reaches Find as the sort, X's column first and X the phone list's value.
  Cases in `searchPhrasings.test.ts`.
- **E. The answer fits the question.** One batter or pitcher set: no name column, a title such as
  "Amira Hondras vs Kelsie Whitmore", the result as the first column, and a summary line (6 PA ·
  0-for-4 · 2 BB) where the one-row "Most… Matching" card was; that card only from two players.
  Search's card: "31 seasons" without the leader, leftovers as "Ignored: …".
- **F. Desktop.** The same model, with the live answer as a dropdown under the box. The chip editor
  stays a popover on its chip; `/` focuses the box and the arrows walk the suggestions; the table's
  header stays pinned.

Checked before it is ready: tests, typecheck and `npm run sweep -- --shift --ellipsis` at phone
width, in Firefox and by keyboard.

## From the Dec 26, 2026 audit 🎯⚙️

The whole site, for the months before the 2027 season. The order is in ROADMAP-PRIORITIES, "Before the
2027 season". What each item rests on:

**L1. The 2027 time zone, venue and playoff dates** (when the league announces them). Was "ready for any
2027 league"; the six-team work was dropped on Dec 27, 2026 (owner), since the league's roster explainer
names the same four teams. Game times are read as Central (`shared/gameTime.js`) and the bracket is
fixed at 2026's dates. A team the ingest does not know still fails its run (`unmapped team`), so a
surprise would be reported rather than missed.

**L2. Game day** (March to June). The replay screen (docs/GAME_REPLAY_PLAN.md) fed by a live game: the
field, live notes, the score. Home shows one live game at a time (`WpblApp.tsx`), and one stadium means
games back to back or together. Rehearsed by playing 2026 games as if live.

**L3. Pages Google and link previews can read** (January). ✅ The fixed pages and games, v1.422.0: until then
Home, Stats, Standings, the draft, Rosters, Watch and every team page reached Google and link previews
under one shared title that put MLB first, and a game page's HTML had no box score. The table is
`src/routeSeo.ts`, written in by `src/routeEdge.ts`. Left: Search Console (priorities, 13i), and
Google's test failing on pages that read more than about 3.5 MB.

**L4. A weekly email** (February). See "Consider before next season" above. Resend already sends from the
domain. The case is stronger than in November: 28 browsers take push, and 18% of new readers from
Dec 8 to 20 came back. It needs a list, a one-click unsubscribe, and the owner's yes on running it.

**L5. The press kit** (April and May). Embeddable standings, box scores and leaderboards (ops item 8), then
the press box's game notes. Writers use the site's numbers already, The IX by name.

**L6. Retire MLB** (May). About 41,000 lines, 104 of the sitemap's 400 addresses, 1 to 57 browsers a
week. A date, 301s for every address, then the code, its jobs and its fixtures.

**Small items.**
- ✅ **S1. Loading jumps.** 44% of phone visits to Stats scored "poor" on layout shift. Bests went from 0.76 to
  0.01, a team page from 0.18 to 0, League from 0.49 to 0. `npm run sweep -- --shift` now fails a page over 0.1.
- ✅ **S2. Older iPhones.** A pattern Safari before 16.4 cannot read stopped whole pages (one reader, 13 times in a day).
  Only search and the Find board load those patterns now; `oldSafari.test.ts` keeps it so. Search itself
  does not open there.
- ✅ **S3. Crawlers counted as readers.** Events wait for a sign of a person (`eventQueue.ts`). Expect
  browsers on /admin to step down from Dec 27, 2026.
- ✅ **S4. The draft alert** where readers are: nobody had turned it on, on a page 6 opened in 30 days.
- **S5. A schedule to subscribe to**, per team and for the league, once the 2027 schedule is out.
- ✅ **S6. Into player pages sooner** (v1.423.0). Of new readers from Dec 8 to 20, 29% of those who opened a player came
  back, and 11% of the rest. Player Spotlight names four more players a day and takes the awards card's place on Jan 1.
  Judge it about Jan 28, 2027 on the share of Home's browsers that open a player from it: 64 of 326 (20%) in the
  21 days to Dec 27, counting only browsers that sent a `web_vitals` event, half of them through the awards card.
- ✅ **S7. The box score in a game page's HTML**, with L3.
- **S8 to S10** are the owner's: AI training crawlers, the leaked-password check, a credit from writers.
- **S11. Worktrees**: 37, some with unsaved work. Look inside each before removing it.
- ✅ **S12. The 2027 notes**, corrected above.

## Women's baseball beyond the WPBL 🔬⚙️

Not covered (owner, Dec 24, 2026): the site is the WPBL. World Cup and national-team stats stay on WPBL
player and draft pool pages; what that takes is in [ROADMAP-WOMENS-BASEBALL.md](ROADMAP-WOMENS-BASEBALL.md).

---

## Parked, with reasons

- **Game predictions / pick'em (+ bots)** 🎮: *demoted from "the marquee open item",
  where it sat unstarted from Aug 4 to Aug 16.* With 12 games left, a Wilson-ranked
  leaderboard over ≤12 picks is statistical noise, and it is the largest build on the list
  (pick UI + grading + boards precompute + a daily bot Action). Its value decayed past its
  cost for *this* season. Revisit for **2027 Opening Day**, when it gets a full season to
  accumulate against. Or ship a stripped "pick today's winner + running record, no
  leaderboard" if the appetite is for something now.
- ~~**Multi-season support**~~: ✅ *unparked and built Oct 13, 2026* (Priorities P0).
- **Followed players / teams + notifications**: dropped as low-value for a four-team
  league. The per-game and all-games push reminders already cover the real need.
- **Favorite team + team color theming** ⚙️🎯: *built Aug 17, 2026, parked the same day
  on branch `wpbl-favorite-team`.* Working end to end, not shipped: the theming isn't
  settled. What's on the branch: a one-shot Home prompt that never shares a screen with
  the Discord card, a ★ toggle on each team page, "no favorite" as a real answer that
  never re-prompts, and a section that takes the team's color (solid nav chip, radial
  masthead, ~4% card wash, tinted card hairline, and `theme-color` for the phone's browser
  chrome). Contrast is measured per team rather than assumed, since a fixed white nav label
  fails WCAG AA on **seven of the eight** team/theme pairs.
  **Why it's parked, and the thing to solve first:** in a 30-game season, anything that
  prioritizes your team takes more away than it gives, because every game is a big slice of the
  whole. That is why the pick only ever *adds* color and never hides, reorders, or
  demotes the other three. That constraint leaves color doing all the work, and color
  alone didn't feel like enough to justify the ask. Two concrete problems to fix before
  unparking: **Heights blue (`#5bb2ec`) is nearly the league default (`#60a5fa`)**, so a
  quarter of the audience picks a team and sees almost nothing change; and a team page
  still shows its *own* team's colors in the body while only the chrome follows your
  favorite, which is defensible but was never actually decided.
  The DB column (`user_preferences.wpbl_favorite_team_id`) **is already on main and applied
  to production**: it shipped alone because it had been applied before the feature was
  parked. It is nullable and nothing reads it.
- **Ingest play-level `batter_id` / `pitcher_id` backfill**: ✅ **answered by measurement,
  Aug 22, 2026, and it was never as bad as this entry assumed.** The premise was that
  `resolveName` being exact-only leaves these null on any name variant. Counted over the whole
  play log: `batter_id` is null on **18 of 1,725** plays and `pitcher_id` on none, and all 18
  are `event_type: 'unknown'` rows (pickoffs, reached-on-error) rather than plate appearances.
  The Run value board reads the linkage directly and needs no name fallback. Nothing to unpark:
  win probability (#6) can assume the ids are there.
- **Game duration**: ✅ **unparked and shipped Aug 21, 2026**, from a source outside the feed.
  The original finding still stands for the league's own feed: no duration or first-pitch
  field, `completed_at` is a processing timestamp, plays carry no timestamps at all. RetroWPBL
  records `starttime` and `timeofgame` by hand and we now have permission to use it (see the
  log). Available only for games somebody has transcribed, which trails the schedule.
- **Streak report cards, Milestone Watch, WPBL Streak Survivor** 🎁: the remaining fun
  MLB mechanics. All want more season history than a six-week inaugural year provides.

---

## Ongoing hygiene & ops

- **Name-mangling audit.** ✅ *Esthela Segovia corrected Aug 24, 2026* (was "Estheoa";
  migration `20260824120000_fix_estheoa_segovia_name.sql`). She was a seed-only row with no
  feed id and no games, so a guarded `UPDATE` was safe and the ingest will not revert it.
  Watch for the next such case: same family as the issues
  [`names.ts`](supabase/functions/wpbl-ingest/names.ts) handles.
- **Portrait rights.** Ask the league for permission to republish player headshots. Open
  since the portrait work, and more pressing now that shared player links unfurl with them.
- **Triage the nightly scoring check.** `wpbl-pbp-validation` runs at 08:00 UTC and records
  its health to `/admin` (Clean / N new / Stale / Failed). It deliberately never fails the
  job, so nothing shouts: the state to act on is **Stale**, meaning the run went missing.
  New findings get either a correction in `wpbl_play_corrections` or a baseline update.
  **44 findings accepted as known, re-triaged Sep 1, 2026** (was 57 from Aug 17). See
  [`docs/PLAY_VALIDATION.md`](docs/PLAY_VALIDATION.md). The one finding in there that a
  human could still act on is the **Aug 20 NY at BOS** game, where the league's own play log
  is short about a dozen NY plate appearances, never records an out in either of the last two
  top halves, and lands a run under the final score. Everything else is the ordinary scoring
  sloppiness the baseline exists to hold.
- **Watch that the drift check stays green.** `wpbl-drift-check` runs at 07:30 UTC and, unlike
  the validator beside it, is allowed to fail: red means a game the feed and the mirror
  disagree about did not reconcile when re-ingested, which is the one case needing a person.
- **Re-baseline the RetroWPBL stats check when it goes red, and do it promptly.**
  `wpbl-retro-stats-check` reports only disagreements it has not been told about, so red means
  a person should look and then accept or act. Triage the findings, then
  `--update-baseline`, which REPLACES the list rather than appending: a disagreement the
  transcriber has since fixed drops out, which is the point. It went red on Sep 3, 2026, the
  day after it shipped, and stayed red for five days, because the baseline was taken fifteen
  minutes before RetroWPBL pushed a round of fix-ups. That is the muted-alarm failure the job
  was written to avoid, arrived at from the other direction.
- **Periodic dupe / orphan audit** of players and games; the ingest has produced duplicate
  roster rows before (bad decode, tz-twin games) and each was caught by hand.
- **Birth dates: 65 of 118 players.** The community sheet does not cover everyone.
  *Evaluated and declined (Aug 16):* RetroWPBL's `biofile.csv` would fill 37 of the 53
  gaps, but it carries no license (all rights reserved by default), 6 of its dates are
  year-only, and 13 disagree with our sheet, 5 of those as clean day/month transpositions,
  meaning one of the two sources has ambiguous date formatting. Not worth ingesting.
  Revisit only if we get explicit permission *and* a way to adjudicate the conflicts.
  **Closed Aug 21, 2026, and not by the permission.** Permission was granted, and re-checking
  the biofile against production the case had evaporated anyway: our own coverage is 106 of 118
  now, not 65, the biofile agrees on 104 of them, and it fills **zero** gaps, because the 12
  players we have no date for it has no date for either. One row disagrees (Luciana Moreno: we
  hold 2006-09-09 marked `doc-unsettled`, they hold 2006-09-06), which is a judgment call
  about two weak sources rather than a reason to ingest anything.

---

## Background: architecture and locked decisions

**The league.** Inaugural season Aug 1 – Sep 6, 2026, postseason Sep 9 – Sep 22. Four teams
(Boston Hunters, LA Queens, NY Heights, SF Firebells), 30 regular-season games (15 each), all
at one hub venue (Robin Roberts Stadium, Springfield IL). **Seven-inning games**, and ERA and the
strikeout rate are computed over **7** to match, which is what the league itself now publishes.
It was 9 until early September 2026, when the league switched its own stat page and this
followed it, verified against that page rather than assumed (see the Sep 3 log entry, and
`ERA_BASIS_CANONICAL` in [`stats.ts`](src/wpbl/stats.ts), which is the one definition of it). A
reader can switch to 9 in Settings, and nothing that leaves the site does. **Postseason:** all four teams qualify · semifinals best-of-3 ·
finals best-of-5, so 7–11 games follow Sep 6 (up to 8 more for a finalist).

**The published postseason schedule.** Every game 7:30 p.m. ET on ESPN+. An asterisk is
if-necessary. **The league also designates a home team for the six semifinal games** and for none
of the championship's five, which is on `POSTSEASON_SCHEDULE` as a seat: higher seed bats last in
games 1 and 3, lower seed in game 2. Every game is at the one hub venue, so that is a batting
order and not a building. **The feed stores start times in Central** (`WPBL_TZ` in
[`constants.ts`](src/wpbl/constants.ts)), so 7:30 ET arrives as `6:30 PM`, identical to the
regular-season slot: nothing keyed on the clock needs moving, and the cron windows already
cover it.

| Date | Round | | Date | Round |
|---|---|---|---|---|
| Wed Sep 9 | Semifinal A, G1 | | Wed Sep 16 | Championship, G1 |
| Thu Sep 10 | Semifinal B, G1 | | Thu Sep 17 | Championship, G2 |
| Fri Sep 11 | Semifinal A, G2 | | Sat Sep 19 | Championship, G3 |
| Sat Sep 12 | Semifinal B, G2 | | Sun Sep 20 | Championship, G4\* |
| Sun Sep 13 | Semifinal A, G3\* | | Tue Sep 22 | Championship, G5\* |
| Mon Sep 14 | Semifinal B, G3\* | | | |

Note the two dark days, Sep 15 and Sep 18, and that Championship G3 skips Friday. Anything
that infers "the season is over" from a gap in the schedule has to survive a two-day one.

**The Discord watch parties for all eleven are already up**, named for the slot rather than
the teams (`Semifinal A Game 1`), because an event is only worth having if it exists early
enough to RSVP to and nobody knows the matchups yet. `wpbl-discord-postseason` renames each
one as the bracket fills in, follows a first pitch that moves, and deletes the asterisked
games a clinched series never plays. See [`docs/DISCORD.md`](docs/DISCORD.md).

**Architecture, pivoted twice.** It began as owner hand-entry with Supabase as the source
of truth. In Aug 2026 the league published a public JSON feed at
`stats.womensprobaseballleague.com/v1`, so the model flipped to a **feed mirror**: the
`wpbl-ingest` edge function pulls on a cron and upserts games, box-score lines,
play-by-play and TrackMan tracking; the public reads the mirror. Hand-entry (`GameEntry.tsx`)
is retired.

**Locked decisions:**
- **WPBL-native components.** Lean components built for a small dataset, rather than forcing
  WPBL data into StatsAPI-shaped types. Borrow the site's *conventions* (team-color map,
  modal pattern, compact tabular-nums tables) so it still feels like one site.
- **The section is self-contained.** `src/wpbl/` has no MLB coupling; the shell (auth,
  search, notifications, theme, units) is the only shared surface.
- **Two write paths only**: browser-through-RLS for user rows, service-role for everything
  ingested or derived. See `CLAUDE.md`.

**Live gotchas worth remembering:**
- The recap engine (`derive/recap.ts`, `derive/discordRecap.ts`) is loaded by three builds
  including **Deno**, so its runtime imports need explicit `.ts` extensions and it must
  never import `constants.ts`. See `CLAUDE.md`.
- A **vendor-chunk split** (`manualChunks` splitting MUI/React) was tried and **reverted**:
  it produced a circular import that blanked the page on a fresh load. Any retry must keep
  React + MUI + emotion in one chunk and be browser-verified first.
- TrackMan coverage is partial and radar-based: home runs leave the park and often go
  unmeasured, so an absent HR on a distance board is a data gap, not a bug.

---

## Shipped log

The dated log of what shipped lives in [`docs/roadmap-log/`](docs/roadmap-log/), one file per month,
newest first. A new entry goes at the top of the current month's file (start a new file when the month
turns). The changelog in [`src/changelog.ts`](src/changelog.ts) holds the per-version detail.

- [Nov 2026](docs/roadmap-log/wpbl-2026-11.md)
- [Oct 2026](docs/roadmap-log/wpbl-2026-10.md)
- [Sep 2026](docs/roadmap-log/wpbl-2026-09.md)
- [Aug 2026](docs/roadmap-log/wpbl-2026-08.md)

## Realignment log

**Sep 24, 2026: realigned for the offseason.** The clock now says the season is over and grades
by durability alone; "Where the section stands" describes the offseason surfaces; the shipped log
is caught up from Sep 15 in one summary entry, since the changelog holds the detail; #5b is marked
shipped; the flag notes are corrected (it hides only the Run value steal card).

**Aug 16, 2026: split out of `ROADMAP.md`; reprioritized around the season clock.**
The WPBL section had outgrown living as an appendix to the MLB roadmap, and that doc's WPBL
entries had gone six days stale while v1.33 → v1.43 shipped. Changes to the plan, not just
the filing:

1. **Postseason data hygiene promoted to #1**: from "deferred, low stakes" to the lead
   item, and reframed. The old reasoning judged the *drama* of a bracket where everyone
   qualifies, and on that it was right, and a clinch tracker stays parked. But it never asked
   whether the code works, and it doesn't: the season-stat aggregation takes lines with no
   game context, so it *cannot* exclude a postseason game, and `counts_in_standings` is
   stored and never read. With semis best-of-3 and finals best-of-5 (format confirmed
   Aug 16), that's 7–11 games, up to 8 for a finalist against a 15-game season, landing
   unevenly on every leaderboard on the site. Only item here with a date we don't control.
   Split out **1b, series state**, as the postseason feature that does earn its keep.
2. **The season archive promoted to #2**: the section has no answer for Sep 7 onward, and
   parts of the answer must be captured while games are still being played.
3. **Predictions / pick'em demoted to parked**: it held the "marquee open item" label for
   twelve days without being started, which is itself a signal. Three weeks of games is not
   enough runway for a leaderboard, and it's the biggest build on the list.
4. **Search Console and the league primer moved up**: both are cheap, both are worth
   most during the season, and the primer feeds the SEO work.
