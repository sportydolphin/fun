# Admin analytics: `/admin`

The owner's dashboard for what people actually do on the site: what got clicked, by how
many browsers, trending which way. It exists so answering "is anyone using the tracking
tab?" doesn't mean opening the Supabase SQL editor.

**Built 2026-08-16.** Superseded `docs/ADMIN_ANALYTICS_PLAN.md`.

---

## 1. The shape of it

| Piece | File |
|---|---|
| SQL: nine `security definer` RPCs | [`20260816195705_add_admin_analytics_rpcs.sql`](../scripts/migrations/20260816195705_add_admin_analytics_rpcs.sql) + [`20260820064501_add_admin_wpbl_stats_board_rpc.sql`](../scripts/migrations/20260820064501_add_admin_wpbl_stats_board_rpc.sql) + [`20260825065648_add_admin_wpbl_entry_point_and_search_rpcs.sql`](../scripts/migrations/20260825065648_add_admin_wpbl_entry_point_and_search_rpcs.sql) |
| SQL: the offseason pages card | [`20260925013201_admin_wpbl_page_usage_rpc.sql`](../scripts/migrations/20260925013201_admin_wpbl_page_usage_rpc.sql), sections merged in [`20261113062858_admin_home_funnels_and_merged_page_sections.sql`](../scripts/migrations/20261113062858_admin_home_funnels_and_merged_page_sections.sql) |
| SQL: Home cards, seen then used | `admin_home_funnels` in the same file |
| SQL: the MLB card | [`20260928073655_admin_mlb_usage_rpc.sql`](../scripts/migrations/20260928073655_admin_mlb_usage_rpc.sql) |
| SQL: the Search box card | [`20261014060457_add_admin_search_palette_rpc.sql`](../scripts/migrations/20261014060457_add_admin_search_palette_rpc.sql) + [`20261014183000_add_palette_missed_queries.sql`](../scripts/migrations/20261014183000_add_palette_missed_queries.sql) |
| SQL: the Search tab | [`20261120091845_add_admin_search_log_rpc.sql`](../scripts/migrations/20261120091845_add_admin_search_log_rpc.sql) + [`20261120092204_admin_search_log_takes_a_section.sql`](../scripts/migrations/20261120092204_admin_search_log_takes_a_section.sql) |
| SQL: the misses digest | [`20261130180000_add_admin_search_misses.sql`](../scripts/migrations/20261130180000_add_admin_search_misses.sql) |
| The misses digest's grouping | [`src/lib/searchMissDigest.ts`](../src/lib/searchMissDigest.ts) and [`src/searchMissReads.ts`](../src/searchMissReads.ts), tested in [`searchMissDigest.test.ts`](../src/__tests__/searchMissDigest.test.ts) |
| The Search tab | [`src/AdminSearch.tsx`](../src/AdminSearch.tsx), tested in [`adminSearch.test.tsx`](../src/__tests__/adminSearch.test.tsx) |
| The search box and its events | [`src/CommandPalette.tsx`](../src/CommandPalette.tsx), opened from [`src/App.tsx`](../src/App.tsx) |
| MLB Home card seen / used | [`src/mlb/components/TrackedCard.tsx`](../src/mlb/components/TrackedCard.tsx) |
| SQL: Today, Returning / Engaged, Return rate, Sources, Since launch | [`20261111061433_admin_briefing_audience_and_traffic_sources.sql`](../scripts/migrations/20261111061433_admin_briefing_audience_and_traffic_sources.sql) |
| Where a load came from (`landed`) | [`src/lib/landing.ts`](../src/lib/landing.ts), called from [`src/main.tsx`](../src/main.tsx) |
| SQL: the Page speed card | [`20260927074721_add_admin_web_vitals_rpc.sql`](../scripts/migrations/20260927074721_add_admin_web_vitals_rpc.sql) |
| Real-user timing capture | [`src/lib/webVitals.ts`](../src/lib/webVitals.ts), `trackOnExit` in [`src/lib/analytics.ts`](../src/lib/analytics.ts) |
| Typed RPC wrappers + pure helpers | [`src/lib/analyticsAdmin.ts`](../src/lib/analyticsAdmin.ts) |
| SQL: the roster + roles | [`20260910004500_add_admin_user_roster_rpc.sql`](../scripts/migrations/20260910004500_add_admin_user_roster_rpc.sql) |
| The Users panel + its roster wrapper | [`src/AdminUsers.tsx`](../src/AdminUsers.tsx), [`src/lib/adminUsers.ts`](../src/lib/adminUsers.ts) |
| SQL: one person's detail | [`20260910061500_add_admin_user_detail_rpc.sql`](../scripts/migrations/20260910061500_add_admin_user_detail_rpc.sql) + [`20260910064500_scope_user_detail_to_wpbl_subjects.sql`](../scripts/migrations/20260910064500_scope_user_detail_to_wpbl_subjects.sql) |
| The per-user drill-down | [`src/AdminUserDetail.tsx`](../src/AdminUserDetail.tsx) |
| Roster helper tests | [`src/__tests__/adminUsers.test.ts`](../src/__tests__/adminUsers.test.ts) |
| Helper tests | [`src/__tests__/analyticsAdmin.test.ts`](../src/__tests__/analyticsAdmin.test.ts) |
| The page | [`src/AdminPage.tsx`](../src/AdminPage.tsx) |
| Health + tools it embeds | `useOpsHealth`, `HealthStrip`, `HealthGroup`, `AdminTools` in [`src/AdminPanel.tsx`](../src/AdminPanel.tsx) |
| Group + health tests | [`adminPage.test.tsx`](../src/__tests__/adminPage.test.tsx), [`adminHealth.test.tsx`](../src/__tests__/adminHealth.test.tsx) |
| Route + owner gate | [`src/App.tsx`](../src/App.tsx) |
| Event capture (unchanged) | [`src/lib/analytics.ts`](../src/lib/analytics.ts), [`scripts/create_events.sql`](../scripts/create_events.sql) |

`/admin` is a static SPA route, so `public/_routes.json` needs nothing. That file only
lists paths that hit Cloudflare Functions.

**There is one admin surface.** The old `maxWidth="xs"` dialog off the account menu was
folded into this page (`AdminPanel.tsx` now exports `AdminTools`, the same sections with
the dialog chrome removed); the ⚡ Admin menu item navigates here. Feedback and Users are
still modals, but they're drill-downs opened *from* the page. If you add an admin feature,
it goes on this page. Don't start a second surface.

**The Overview tab** (Dec 22, 2026, [`src/AdminOverview.tsx`](../src/AdminOverview.tsx)) is what
`/admin` opens on: what needs the owner, the last seven whole days against the seven before, today so
far, visitors per day, and the top five sources, players and actions. It makes five small reads of its
own; Audience's fifteen wait until that tab is opened. The page says "visitor" where the RPCs say
`browsers`, and "did something" where they say `engaged`. A `?range=` or `?league=` link with no `tab`
still opens Audience.

**"Exclude me" covers every count** (Dec 22, 2026, `20261222210000`). Every RPC that reads `events` for
a count takes `exclude_me` and `me_sessions` and reads through `admin_visible_events`, which drops every
browser ever signed in as the caller. A new RPC should do the same. Four things to know: the helper has
no `set search_path`, because that stops Postgres inlining it and each caller then reads all 90 days;
"since when" dates and the briefing's error screens read the raw table on purpose; `admin_daily_trend`
(Since launch) reads a rollup with no browser ids, so it still counts the owner; and a changed parameter
list needs the old function dropped and its grants set again.

**No change is shown against a window that was not recorded.** `previousRecorded` compares the start of
the previous window with `first_event`. Raw rows go at 90 days, so the 90-day range never has one; it
read "×16" and "+721%" before.

**The Search tab** (Nov 20, 2026) is its own group, beside Audience, because the owner is about half
of every search event and the Audience cards count them all. It reads `admin_search_log` alone, with
its own range, section and "Exclude me" chips (on by default, remembered per browser).

**The misses digest** (Nov 30, 2026) is the Search tab's first card, "Misses by week": one week of
the text the box offered nothing for, from `admin_search_misses` (12 weeks, Monday to Sunday in the
browser's zone, the same section and "Exclude me" chips). It is how the next readers get picked
from April, when stat questions start. The browser groups the phrasings by shape: a roster name, a
team, a year and a number each become a slot, so "Whitmore first hr" and "Sato first hr" are one
row, "[player] first hr", counted by browsers. Text still being typed when the box closed ("can",
"cana") folds into the phrasing it became ("canada"). **New** means no phrasing of that shape
missed in any earlier week, before the window too (`first_at` is each text's first miss ever).
**Reads now** means today's question readers answer it (`readsNow`, the readers the palette runs,
in its order), so a miss answered by a reader built since is marked rather than built twice. It
checks the question readers only: a name the box now finds is not marked.

**Five tabs** (Dec 22, 2026): **Overview**, **Audience** (the analytics, and the only tab the range
and league chips apply to), **Search**, **Health** (what needs a look first, then what has never run,
with the healthy jobs behind a count) and **Manage** (everything the owner operates: feedback and
users, notes, replay, photos, clips, awards, rosters, projections, visuals, scouting, roadmap). There
were fourteen in one row, which ran off a phone and put four that are read daily beside ten that are
opened when there is something to do. Each page inside Manage keeps its own `?tab=` (`photos` is in a
notification's link), and `tools` is still the address of "Feedback and users". A new owner tool goes
in `MANAGE` in `AdminPage.tsx`, not in the top row. One rule holds the tabs together:

- **Pipeline health follows you.** `HealthStrip` renders above every group except Health
  itself, because the pipelines are the only thing here that is ever urgent and they used to
  live at the very bottom of the page. It goes quiet on the Health group rather than sitting
  directly above its own detail.
**What Audience shows, and what it deliberately does not** (Aug 25, 2026). The group was
audited alongside the new events and two things came off it:

- **The Discord funnel card is gone.** The promo it measured left Home on Aug 19, so its
  impressions and dismissals froze while joins kept accruing from the footer link: the rates
  were drifting toward a "joined" share that would eventually pass 100%, and the card opened by
  telling you not to read it. `admin_discord_funnel` and `fetchDiscordFunnel` still exist and
  still work; the wrapper is simply out of `fetchAnalytics`, so the page no longer spends a
  round trip on numbers that cannot move. The run it recorded is in the WPBL roadmap.
- **The headline row is three tiles, not five.** "Events" was a headline that a DEPLOY moves:
  adding seven event names on Aug 25 lifts it about a fifth with nothing changing in what
  anyone did, and the number was already on the page twice (the chart plots it per day, the
  Events card breaks it down). "Active today" and "Active 30d" were two tiles carrying three
  numbers, and unlike their neighbors they ignore the range chips entirely. They became one
  tile whose sub-line named all three windows. **Since Nov 11, 2026 the row is Browsers,
  Returning and Engaged** (see "Today, sources and return rate" below): "Signed in" moved under
  Accounts, at 0 to 5 users a day it said nothing about the day, and the fixed windows went to
  the Today card, above the chips.

**Today, sources and return rate** (Nov 11, 2026). On Nov 10 the page showed 106 browsers and
nothing else, against a usual 10 to 30: not that it was unusual, not that 91 were new and 19 did
anything, not where they came from. Four additions, one migration
([`20261111061433_admin_briefing_audience_and_traffic_sources.sql`](../scripts/migrations/20261111061433_admin_briefing_audience_and_traffic_sources.sql)):

- **Today** (`admin_briefing`), the first card, above the range chips it ignores. Browsers so far
  against the median of the SAME HOURS of the last seven days (a whole-day median would make every
  morning read low), new and returning, engaged, today's sources, and then only what needs the
  owner: error screens on the running deploy (`runningBuild()` is passed in and matched against
  `app_error`'s `build`), a pipeline that is not green, unhandled feedback. A quiet day has no
  alert lines. Under a median of 5 there is no multiple, since 6 against 3 is not news.
- **Engaged** means the browser did something beyond arriving. Impressions are not enough of a
  rule: a comparison page records `wpbl_compare_viewed` on load and a video page records
  `wpbl_highlight_played` (`from: 'link'`) on load, and over the 30 days to Nov 10, 2026 those
  two were 300 browsers that never touched anything. `ARRIVALS` in `analyticsAdmin.ts` names them
  (an `event:via` entry names one value), and `PASSIVE_EVENTS` (every non-action in `EVENT_INFO`
  plus `ARRIVALS`) is SENT to each RPC as `passive`, so the list lives in one place.
  `admin_event_engaged` also treats any `*_shown` / `*_seen` name as passive, because retired
  impressions (`wpbl_bracket_shown`) are in the rows and not in the client's list; without that
  rule 98% of September's new browsers read as engaged. **A new event that fires on page load is
  an arrival**: add it to `ARRIVALS`, or every landing on that page counts as a reader.
- **Returning** is first seen before the range starts. Raw rows go at 90 days, so "first seen"
  means first seen since the oldest row; within two weeks of that line the tile says so. The
  **Return rate** card (`admin_audience`'s `cohorts`) is each complete week's new browsers and the
  share back on another day within 7 days, plus how many did anything on day one. Weeks within
  two weeks of the history line are left out. The doc used to list retention as deliberately not
  built; it was the clearest way to say the October traffic was mostly one-page visits.
- **Sources** (`admin_traffic_sources`) reads `landed`, one row per page load from
  [`src/lib/landing.ts`](../src/lib/landing.ts): the referrer's HOST only (a full URL can hold a
  search or a private thread), `utm_source` (or `short` for this site's short links), whether it
  opened as the installed app, and the landing route (`routeOf`, detail pages as `:id`). A load is
  engaged when its browser did an engaged event within 30 minutes, since no other event carries a
  page-load id. Names come from `sourceLabel` (hosts and Android packages to "Google", "Gmail",
  "Instagram"...), and hosts under one name are summed. Ignores the league chips.
  `landed` is not a page view, so the rule in `analytics.ts` against logging those stands.
- **Since launch** (`admin_daily_trend`) is `events_daily`'s all-events rows, true distinct
  browsers per UTC day back to Aug 5, 2026, with a 7-day mean. An RPC rather than a table read
  only because a select stops at 1000 rows in silence.

**Crawlers write nothing** (Nov 11, 2026). Google's renderer runs the page's JavaScript and keeps
no storage, so every page it drew was a new "browser" with one event: the 218 single-page
comparison visits and the Nov 10 run of one-off video pages have that shape. `silenced()` in
`analytics.ts` now refuses a bot user agent (`isBotAgent`) alongside test runs, automation and
the dev server: refused rather than flagged, like the test runs, so no RPC needs a filter. Counts
before that date include them, so expect browsers to step down on it.

**Nor do the ones that do not say so** (Dec 27, 2026). A crawler under an ordinary browser's name passed that
check: 74 of 87 "browsers" of a video page in 30 days sent two events in two seconds and nothing after.
A page's events now wait for a sign of a person (a tap, a pointer, a key, a scroll wheel, ten
seconds in front) or for the page to be left the way a browser leaves one; see `waitForReader` in
[`eventQueue.ts`](../src/lib/eventQueue.ts). So an event's `created_at` can be up to ten seconds after it
happened, and browsers step down again on that date.

**The Today range is a partial day, and the deltas know it.** `days_back = 1` means midnight-to-now
in the reader's timezone, so the chip says "Today" rather than "24h": at 9am it covers nine
hours. Its previous window is ALL of yesterday, which would read negative every morning and
only catch up around midnight, so `comparable` in `AdminPage.tsx` drops every change arrow on
that range and says why. The same bias exists at 7d and 30d (every window is *n-1* full days
plus a partial one), at a seventh and a thirtieth of the weight, which is why those keep
theirs. A true rolling 24h window would need an hours parameter on all nine RPCs and an
hour-bucketed series behind the chart; that is a different feature, not a different label.

- **A pipeline with no row is `idle`, never `ok`.** "Not yet run" and "ran and was fine" are
  different answers, and collapsing them is how a job that never started reads green. The
  thresholds live in pure `*Status` functions in `AdminPanel.tsx` with tests, because none of
  the four jobs fails loudly and this page is the only place their state is visible.

Because /admin is behind the owner gate, it is the one page that cannot be checked by opening
a browser. `adminPage.test.tsx` is the substitute and is worth keeping honest.

---

**The Audience group reads as headlines first** (Sep 25, 2026). Every card folds, with a one-line
answer in its header, because the page is mostly read on a phone and nine open tables was a scroll
through all of them to reach one. The raw event list became the last, closed card ("All events");
above it, `EVENT_INFO` in `analyticsAdmin.ts` labels every event name, files it under an area, and
marks it an action, an impression or retired. Impressions are read in "Home cards: seen, then
used" as the first half of a pair (`HOME_FUNNELS`, counted by `admin_home_funnels`: a use counts
only from a browser that saw the card, and only from the card where the event carries `from`), actions in "What
people do", and retired names only in the raw list. **Add a new event to `EVENT_INFO` when you add
it to `EVENTS`**: an unlabeled one still shows under "Other" with its raw name, and
`analyticsAdmin.test.ts` fails until it has a label. "Offseason pages" reads the three
`wpbl_page_*` events through `admin_wpbl_page_usage`, which folds a section's spellings to one key
(`admin_page_section_key`): the events carry the heading text, so a recased or renamed heading
split its row in two until Nov 12, 2026. A renamed heading needs its old name in that key's list. "MLB: what gets used" reads the five `mlb_*`
events through `admin_mlb_usage` (Sep 28, 2026): each Home card as used over seen, how tabs are
reached, and where players and teams are opened from. It exists to decide what
MLB keeps as it is aligned with WPBL (ROADMAP.md).

**A card says what the league chips do to it** (Dec 22, 2026), with `scope` on `Fold`: a WPBL card is
not drawn when MLB is chosen, the MLB card is not drawn when WPBL is, and a card that counts the whole
site stays with "WPBL and MLB" beside its title. They used to keep the same numbers under every chip.
A card with no `scope` must pass the league to its RPC. Every card but Activity starts closed.
The two search cards left Audience the same day: the Search tab answers them in full. Their RPCs,
`admin_wpbl_search` and `admin_search_palette`, are still in the database with no caller.

## 2. The security model: read this before changing any of it

**Analytics data is readable only by the site owner, and the only thing enforcing that is
the pair of `security definer` + an explicit `is_site_owner()` guard inside each function.**

- `events` is RLS'd to owner-only reads. The RPCs are `security definer` so they can
  out-rank that RLS, which means **each one must re-check `public.is_site_owner()` itself**
  before touching a row. `security definer` without the guard would publish every visitor's
  activity to anyone with an account.
- Every function is `set search_path = ''` (closes definer-path hijacking, hence the
  schema-qualified names throughout) and `revoke all ... from public` +
  `grant execute ... to authenticated`.
- **Never expose this as a view.** A plain Postgres view runs with its owner's rights and
  bypasses the underlying RLS. The WPBL views here (`wpbl_pitching_usage` and friends)
  `grant select to anon, authenticated`; copying that pattern for analytics would make it
  world-readable. If you ever genuinely need a view, it must be
  `with (security_invoker = true)`.
- Some growth counts read tables that are RLS'd to **own rows only**
  (`push_subscriptions`, `user_preferences`). Counting those from the browser silently
  returns *your own* devices. They must come from an RPC.
- The `/admin` route gate in `App.tsx` and `useIsAdmin()` are **cosmetic**. They keep a
  non-owner from seeing a broken page; they are not the boundary.
- `usernames.user_id` is `text` while `events.user_id` is `uuid`. Any join between them
  needs an explicit cast. `user_preferences`, `push_subscriptions`, and
  `wpbl_game_reminders` are all `uuid`: `usernames` is the odd one out.

To verify the boundary still holds: sign out (or sign in as anyone else), open the console,
and call one of the RPCs. It must return a 401 / `not authorized`, not data.

**`admin_user_roster` returns email and last sign-in, which nothing else here does.** They
come from `auth.users` and no browser read can reach them; this function is the boundary that
keeps them owner-only. It is the reason the panel can answer "which of these is the person who
emailed me" at all, and the reason it must never be relaxed into a view or granted to `anon`.

**Test-run rows live in `events_test`, not `events`.** Vitest loads the real `.env`, so until
Sep 24, 2026 every component test that fired `track()` wrote a production row: 41,100 events
by then, and most of that day's apparent traffic. Their signature is `path = '/'`, which the
live app never records (the root redirects before anything fires). `track()` now returns early
under Vitest, and a `before insert` trigger on `events` diverts any `'/'` row into
`events_test`, which has RLS on and no policies. Moved rather than flagged, so none of the
`admin_*` functions needs a filter it could forget. See
[`20260924233310_quarantine_test_run_events.sql`](../scripts/migrations/20260924233310_quarantine_test_run_events.sql),
which also carries the one statement that moves them back.

**The dev server writes nothing either, as of Oct 10, 2026.** `npm run dev` talks to the
production project, and until then every local session wrote real rows: 234 of the 286
`app_error` rows in the two weeks before were hot-reload crashes against `localhost:5173`. Unlike
the test runs, these left no signature to divert on (a dev page records the same paths a reader's
does), so the gate is in the client only: `silenced()` in `analytics.ts` refuses a test run,
automation (`navigator.webdriver`, which covers the layout sweep) and a DEV build. To watch a new
event arrive while building it, set `localStorage.sdDevTrack = '1'` in the dev build. Rows from
before the gate stay where they are, so `app_error` counts before Oct 11 are mostly noise.
`app_error` also carries `build` now, the entry script's name (`index-B3x9kQ1a`), so a crash can
be pinned to the deploy that shipped it.

---

## 3. The RPCs

All take `days_back` (clamped 1–365) and an IANA `tz`, and all return `jsonb`, except the
last two rows, which say what they take instead.

| Function | Returns |
|---|---|
| `admin_analytics_overview(days_back, tz, league)` | gap-filled daily series, window totals, previous-window totals, fixed today/7d/30d browser counts, `first_event` |
| `admin_event_counts(days_back, league, tz)` | per-event count / browsers / users, plus the same for the previous equal window |
| `admin_wpbl_tab_stats(days_back, tz)` | `props->>'view'` × `props->>'via'` |
| `admin_wpbl_stats_boards(days_back, tz)` | inside the Stats tab: boards, how they were reached, sort columns, filter use |
| `admin_wpbl_entry_points(days_back, tz)` | `props->>'from'` for player / team / game opens, plus Game Center tab × via |
| `admin_wpbl_search(days_back, tz, lim)` | the header-search funnel, what was picked, and the queries that matched nothing |
| `admin_search_palette(days_back, tz)` | the search box in both sections, per section: opens, picks that left it, closes with nothing (after typing, and offered nothing), how it was opened (`via`), picks by kind with average row and top-row share, stat questions by side, and WPBL queries that read as one |
| `admin_search_log(days_back, tz, exclude_me, me_sessions, lim, sect)` | the Search tab: one row per finished search (a pick that left the box, or a close after typing) as totals, a gap-filled daily series by outcome, picks by kind, WPBL players by searches, picked rows by `title`, text that found nothing, and the newest `lim` searches as a log. `exclude_me` drops every browser ever signed in as the caller plus `me_sessions` (the client sends its own id); `sect` is `all`, `wpbl` or `mlb`. Each log row names its account (`user`), and a signed-out search takes the only account ever signed in on that browser, flagged `user_inferred`; a browser two accounts have used names nobody. Players, picks and misses carry `users` (`20261221180000`) |
| `admin_home_funnels(days_back, tz, funnels)` | per funnel passed in (`HOME_FUNNELS`): browsers that fired the impression, and those of them who fired a use, from the card where `from` is given |
| `admin_top_players(days_back, lim, tz)` | `props->>'playerId'` joined to `wpbl_players` |
| `admin_discord_funnel(days_back, tz)` | shown / joined / dismissed, **by distinct session** |
| `admin_growth(days_back, tz)` | signups per day, user totals, push subscribers, reminder opt-ins |
| `admin_mlb_usage(days_back, tz)` | MLB Home cards (`props->>'card'`, seen and used in browsers), tabs (`view` × `via`), and player / team opens by `from` |
| `admin_briefing(tz, passive, build)` | `week`, the last seven whole days against the seven before; then today: browsers, new, engaged and events so far; `pace`, browsers by this clock time on each of the last 7 days and their median; `errors`, today's error screens and those on `build`; today's `sources` from `landed`, and `sources_since` |
| `admin_audience(days_back, tz, league, passive)` | the range's browsers, new (first seen in it) and engaged, against the previous window; `history_from`; and `cohorts`, each complete week's new browsers, how many came back within 7 days and how many did something on day one |
| `admin_traffic_sources(days_back, tz, passive)` | `landed` rows by referrer host × `utm` × installed app, and by landing route: loads, browsers, new browsers, and browsers engaged within 30 minutes; `since` |
| `admin_daily_trend(section)` | `events_daily`'s all-events rows for one league (or `all`): events, browsers, users per UTC day. **Takes no window**: it is the whole history |
| `admin_web_vitals(days_back, tz)` | real page loads: p75 LCP / INP / CLS / FCP / TTFB and the share under Google's "good" line, by device and section with rollups (null = all); and `shifts`, the elements that were the largest layout shift of loads over CLS 0.1, by route, ranked by how many such loads each one was; and `box`, the search box's slowest interaction per visit (p75, share under 200ms, share whose page INP was the box) by device |
| `admin_user_roster(days_back, tz)` | one row per account: identity + auth.users email/provider/last sign-in, windowed activity and its WPBL/MLB split, favorite team, notification opt-ins, push devices, game reminders, series picks, feedback count, roles, MLB pick record |
| `admin_set_user_role(target, want, granted, why)` | grant or revoke a `user_roles` row |
| `admin_wpbl_award_votes()` | one row per fan-award and pick'em vote: category, choice, a stable HASH of the voter key, and when it was cast. **Takes no arguments and returns rows rather than `jsonb`**, unlike everything above it: it is a poll, not a window, and the table is one row per person per question. **It never returns the voter key.** Since Sep 10, 2026 a key is a user id, and knowing one is the whole of what lets a caller rewrite that person's ballot through `wpbl_cast_award_vote`, so a panel holding them would make every screenshot a set of credentials |
| `admin_user_detail(target, days_back, tz, lim)` | one account: gap-filled daily series, browsers, first/last seen and lifetime total, then what they do (event names), where they go (WPBL tabs + routes), who they look at (players, teams), what they searched for and did not find, their feedback, their series picks and their live game reminders |

Two shared helpers: `admin_event_league(props, path)` and `admin_safe_tz(tz)`.

The existing three indexes on `events` cover every one of these. No new indexes.

`admin_wpbl_entry_points` and `admin_wpbl_search` were added 2026-08-25 alongside the events
they read (`wpbl_team_opened`, `wpbl_searched`, `wpbl_search_picked`, `wpbl_game_tab`, and the
`from` prop that `game_center_opened` and `wpbl_player_opened` now carry). Two things about
them are load-bearing:

- **`admin_wpbl_entry_points` filters `game_center_opened` on `props->>'league' = 'wpbl'`.**
  That event is shared with `/mlb`, which has its own entry points and none of this labeling;
  without the filter the card would mix two sections' surfaces under one set of names.
- **The search became one box on Oct 14, 2026, and three things changed with it.** The toolbar
  field turned into a button that opens the palette (`src/CommandPalette.tsx`), as do its icon,
  "/" and Ctrl+K, in both sections. (1) The section events still fire on a pick, from the same
  handlers, so `wpbl_search_picked` (`source` result or recent) and `mlb_player_opened` /
  `mlb_team_opened` (`from` `header_search` or `recent`) are one unbroken series across the date.
  MLB's Your team and Trending rows still report `header_search`, exactly as they did from the old
  dropdown; the palette's own `kind: 'suggestion'` is what tells them apart. (2) `wpbl_searched`
  gained `finder`, the number of Find readings offered, and a query with one is NOT a miss: it
  keeps no `q` and is not in `empty`. Before the date every stat question typed into WPBL's field
  was counted as a search that found nothing, so the "Found nothing" share drops on Oct 14 for a
  reason that is not better search. (3) The palette's own events (`command_palette_opened`,
  `_picked`, `_dismissed`, `_recents_cleared`, `search_finder_picked`) start that day and are read
  by `admin_search_palette`. Every open ends in one `picked` that left the box (an `example` row
  fills it with a sample question and keeps it open, so it is excluded) or one `dismissed`.
  From the same day a pick of a player or team row that only the typo fallback found carries
  `forgiving: true` (absent otherwise), counted per kind as `picks[].forgiving`; a question taken
  from Recent is `kind: 'recent'`, like a player taken from there. From Nov 28, 2026 a pick of a
  row that answered a question finished from what was typed (`completeQuestion`, "inher" read as
  "inherited runners") carries `completed: true`, absent otherwise. Since Nov 29, 2026
  (`20261129140000`) `admin_search_palette` counts it per kind as `picks[].completed`, and
  `admin_search_log` in `totals.completed` and on each log row.
- **`related: true` on `command_palette_picked`** (Dec 2, 2026): a row from the Related group,
  the same question at another grain offered under a stat answer. Counted by `admin_search_log`
  in `totals.related` (the Search tab's "Related") and on each log row (`20261202200231`).
- **`closest: true` on `command_palette_picked`** (Dec 1, 2026): a row from a miss's "Closest"
  group, the text read again with one word left out. The text still counts as missed: a close after
  it reports `q` as before, so `missed` keeps listing what the box could not read as typed. One
  entry removed from Recent is its own event, `command_palette_recent_removed`, so the cleared count
  stays whole-list clears. No RPC reads either yet.
- **`via: 'url'` on `command_palette_opened`** (Nov 30, 2026): the box opened from `?search=` in the
  address, which is what the browser's own search for the site sends (public/opensearch.xml).
- **`via: 'sheet'` on `command_palette_opened`** (Nov 30, 2026): the box opened from a player or
  game sheet's own search button, which a phone's sheet carries because it covers the toolbar.
- **`kind: 'context'` is a row of the page group** (Nov 30, 2026): the empty box's first group, the
  page it was opened on (a player's game log, a team's roster). Its "Compare with…" row fills the box
  and keeps it open, so it is counted as `example`, with that title, like every pick that does not leave.
- **`wpbl_search_picked` with `source: 'result'` is public in aggregate since Nov 30, 2026.**
  `wpbl_most_searched` (anon-callable, security definer) counts the browsers that picked each
  player from search results over 30 days, for the empty box's "Most searched". It returns a
  player id and a count only, needs two browsers per player and leaves out every browser ever
  signed in as the owner. Its rows and the WAR leaders pick as `kind: 'suggestion'` and
  `source: 'suggested'` (they were `recent` before), so a pick from the list never feeds its own count.
- **Two events store typed text, and both only on a miss.** `wpbl_searched` keeps `q` when the
  query matched nothing (no player, team, Find reading, ranking or pair), and since Oct 14, 2026
  `command_palette_dismissed` keeps it, in both sections, when the box was closed having offered
  no row at all for what was typed; `admin_search_palette` lists those as `missed`. Both drop it
  otherwise and cap it at 40 characters. Since Dec 21, 2026 the box itself tells `wpbl_searched`
  whether anything answered (`noteSettled`); before, the event judged by those five readings alone, so a
  records, TrackMan, pitch-rate, game or page answer was logged as a miss. The "Found nothing" share
  drops on that date for a reason that is not better search, and `q` is the text as typed, where it
  had been the name the box took out of it. Since Nov 20, 2026 `command_palette_picked` carries `title`, the
  picked row's own label (a player's name, "Most strikeouts"): the site's text, not the reader's, which is what
  lets the Search tab's log say what a search found without recording what was typed. That asymmetry is the point: a query that matched is already described by
  whichever row the reader picked, so keeping it would be collecting freeform user text for
  nothing, while a query that matched nothing is the only thing on this dashboard that names a
  specific thing to go and fix. Do not "make it consistent" by logging every query.

`admin_wpbl_stats_boards` was added 2026-08-20 in its own migration
([`20260820064501_add_admin_wpbl_stats_board_rpc.sql`](../scripts/migrations/20260820064501_add_admin_wpbl_stats_board_rpc.sql)),
same security model, and returns one object with four arrays rather than four functions:
it is one card and one question.

---

## 4. Counting rules the numbers depend on

- **`web_vitals` is one row per production page LOAD, sent as the page is hidden or left**
  (Sep 27, 2026). It is written by `trackOnExit`, a `keepalive` fetch with `user_id` null,
  because an ordinary request is canceled with the page and there is no time to read the
  session. So it never carries a user, and it is read only as percentiles through
  `admin_web_vitals`, never counted as activity (`EVENT_INFO` files it as an impression). A load
  that never painted (opened in a background tab) sends nothing, and INP is absent from a load
  nobody interacted with, which is why each `*_good` share is over the loads that reported it.
  **Since Oct 11, 2026 it also names the load's largest layout shift**: `cls_target` (the element,
  as a selector without Emotion's per-build classes), `cls_label` (the heading of the box it sits
  in), `cls_shift`, `cls_state` (the load state then) and `cls_route`, the route the reader was ON
  WHEN IT MOVED, stamped by a `PerformanceObserver` running from the first moment. That is not the
  event's `path`, which is wherever the page was left, nor the landing page: field CLS is the worst
  burst across the visit and in a single-page app that is usually a later page. Detail routes
  collapse to `:id` so a player page is one row rather than one per player.
  **Since Dec 2, 2026 it also times the search box** when the visit used it: `box_inp` (the
  slowest interaction inside `.cmdk-root`, input to next paint by Event Timing, observed from the
  first moment) and `box_slow` (how many took 16ms or more, the browser's reporting floor), and
  `inp_target` names the page INP's element, "search box" when it was the box. Times and counts
  only, never what was typed. `admin_web_vitals` returns them as `box`, the Page speed card's
  "Search box" rows.

Break one of these and the dashboard keeps rendering. It just lies.

- **An MLB card is "seen" when it reaches the top three-quarters of the screen, not when it
  renders, and "used" is the first click anywhere inside it.** Both are once per page load per
  card (`trackImpression`), so the card is browsers over browsers. A click inside a modal the
  card opened counts for the card. Report boards are keyed by board (`report_lowest_payroll`),
  not by slot, because the two slots rotate through fifteen boards day to day.
- **`mlb_tab_viewed` leaves out Back/Forward and every link into the player and team pages.**
  Those pages are the view called `search`; reaching one by a link is already an
  `mlb_player_opened` / `mlb_team_opened` with its source, so the tab card's `search` row is pill
  taps only. The open's `from` is the tab the reader was on, except `header_search`, `recent` and
  `team_page`, which name themselves.
- **"Browsers", never "visitors".** `session_id` is a random per-browser id in
  localStorage. One person on a phone and a laptop is two; clearing site data starts a new
  one. The UI says "browsers" everywhere on purpose.
- **Exclude the `'no-storage'` sentinel from distinct counts.** `analytics.ts` writes that
  literal when localStorage is unavailable (221 rows and counting), so counting it would
  collapse every such visitor into one implausibly busy browser. Those rows still count as
  *events*: they're filtered only out of `count(distinct session_id)`.
- **Funnel rates are over distinct sessions.** `discord_shown` fired on every card mount,
  roughly 3× a session. Raw `joined / shown` read ~3%; the honest sessions-that-joined ÷
  sessions-that-saw-it number was **8.3%**. The card is retired but the rule is not: any new
  funnel counts distinct sessions, or it reports a third of the truth.
- **An event's count jumps on the day it was INSTRUMENTED, not on the day behavior
  changed.** Search, team opens and the Game Center tabs all begin Aug 25, 2026, so any window
  spanning that date compares a surface against its own silence. The page's footnote says so;
  the trap is reading a 30d delta on a young event as growth.
- **Gap-fill day series in SQL.** Days with zero events have no rows; without
  `generate_series` a quiet week silently compresses and reads as a busy one.
- **`wpbl_team_opened` and `wpbl_bracket_team` / `wpbl_seeding_team` overlap on purpose.**
  The first is fired by `selectTeam` in `WpblApp.tsx` and counts every team-page open in the
  section; the other two are the bracket's and the seeding card's own funnels and carry the
  seed, which `selectTeam` does not know. A click on either card is therefore in both. Adding
  them together double-counts.
- **`from` on a player/team/game open is the SURFACE, not the widget**, and rows written
  before 2026-08-25 have no `from` at all. They report as `—`, which is honest (we did not
  know) rather than being folded into whichever surface looks likeliest.
- **League comes from `props->>'league'`, falling back to `path`.** Most events carry the
  prop; the WPBL-only and cross-cutting ones (tab views, player opens, Discord, login)
  don't, and `path` resolves 100% of those. Don't reintroduce an "unlabeled means WPBL"
  assumption: it's true of today's traffic mix, not of the data.
- **Inside the Stats tab, `open` and `return` are per page-load, not per browser.** The tab
  pager unmounts a pane when the reader leaves it, so the flag behind those two names lives at
  module scope in [`stats/StatsView.tsx`](../src/wpbl/stats/StatsView.tsx). A component-scoped flag would be
  born false on every visit and call all of them `open`. It also means the board a `return`
  reports is the default one, not the board that reader left: the unmount takes the axes with
  it. Board counts are therefore arrivals plus deliberate switches, and only the switches say
  what someone chose.
- **Day buckets are timezone-dependent.** The client passes its own IANA zone and the page
  labels the axis with it; an unrecognized zone falls back to UTC rather than raising.
- **`noindex` is written on every route change, never conditionally.** See
  [`src/seo.ts`](../src/seo.ts). In a SPA a tag set for `/admin` persists in `<head>`, so a
  conditional write would leave `noindex` on whatever public page the user visited next.
  `robots.txt` also disallows `/admin`; neither is a security control.

---

## 5. The Users panel

The roster drill-down off Tools. Rebuilt Sep 9, 2026.

**What was wrong with the old one.** It was a `maxWidth="sm"` dialog with a 400px scroll box
and five columns (name, joined, picks, accuracy, deactivate), reading `usernames`,
`prediction_boards` and `prediction_stats` straight from the browser. It described an MLB
predictor, which is what this site used to be. Against a roster of ~150 accounts that are
overwhelmingly WPBL readers, four of its five columns were empty, and the question actually
worth asking (who reads this, on which section, with what turned on) could not be asked at
all, **because every fact that would answer it is in a table RLS'd to own-rows-only**
(`user_preferences`, `push_subscriptions`, `wpbl_game_reminders`) or owner-only (`events`).
Reading those from the browser returns your own row. That is the same trap this document
already records for `admin_growth`; the panel had simply never been asked the question.

**Two layouts, not one responsive table.** Nine columns of small numbers is right on a desktop
and unreadable on a 375px phone, and letting it scroll sideways hides the columns that carry
the answer behind a gesture nobody makes. Under `md` the same rows are cards. Both read the
same derived values (`userLeague`, `userIsReachable`, `sortUsers`), which live in
`lib/adminUsers.ts` and `AdminUsers.tsx` with tests rather than inline in the JSX, because all
three are wrong in ways that keep rendering perfectly.

Three counting rules the columns depend on:

- **The default sort is last seen, not join date.** The old panel answered "who signed up
  recently", which on a roster that stopped being new months ago is a list of the least engaged
  people on the site.
- **A push subscription is not reachability.** A device with every toggle off receives nothing,
  and `userIsReachable` requires both. This is the same rule the pick-reminder backfill in
  `20260816073902` states in SQL, and counting devices alone overstates the audience for every
  push feature here.
- **A stray few events on the other section is not a split.** `/wpbl` is the default route, so
  an MLB reader lands there on the way in every visit; `userLeague` needs a fifth of the rows on
  the minority side before it says "both", or almost nobody reads as one-sided.

**Developing it against the real roster meant the real people on screen.** `localStorage`
`sdDevFakeUsers = '150'` in a dev build swaps in a seeded spoofed roster
([`src/dev/fakeUsers.ts`](../src/dev/fakeUsers.ts)) whose distribution covers every state the
panel branches on: dormant accounts, one deactivated, two with roles, a long tail of activity.
Gated on `import.meta.env.DEV` as well as the flag, and its writes are short-circuited so the
granted and deactivated layouts can be looked at without an RPC that would refuse a fake uuid.

**Clicking a row opens that person.** A table row is a set of totals, which is the right
answer to "who are these 150 people" and no answer at all to the question that always follows,
so `admin_user_detail` is a second RPC taking a target rather than more columns. It is a
stacked dialog, not a split pane: the roster's nine columns need the full width, so a split
would drop half of them and cost you the table you were reading. Three things in it are load
bearing:

- **Every panel hides itself when it is empty.** Most accounts have never sent feedback, never
  made a pick and never searched for something that was not there. A fixed layout would be six
  "None" boxes around the one section with anything in it. What is left standing IS the answer.
- **`props->>'teamId'` is shared by both sections and they do not mean the same thing.** A WPBL
  team id is our own slug, an MLB one is a StatsAPI integer. The first version of this grouped
  on the column raw and came back with `LA` on top of 136, 117, 139 and eight more, all of which
  the panel would have drawn as an empty team badge. `players` and `teams` are scoped with
  `admin_event_league(props, path)`, and `teams` is joined to `wpbl_teams` so an id that
  resolves to nothing cannot reach the page. `actions`, `paths` and the series stay
  cross-section deliberately: they are what says this person reads MLB at all.
- **The search list is only the misses.** `analytics.ts` keeps the typed text when a query
  matched nothing and drops it otherwise, so this cannot be a log of what somebody searched
  for. The panel says so on its face, because a heading like "what they searched for" would
  claim we collect something we deliberately do not.

Two smaller ones. The daily chart draws nothing for a day with no events rather than a
one-pixel stub, because on this data the gaps are the information. And the reminders list is
live opt-ins, never a history (rows are deleted as games pass), which the panel also says,
since the wrong reading is the easy one.

**Roles are granted from the row menu.** See `user_roles` in ARCHITECTURE §3: the grant is
cosmetic, it decides what the client draws, and it is never the thing keeping anything safe.
The reader's own side is `useSiteRoles()` in [`src/lib/roles.ts`](../src/lib/roles.ts), which
reads its own rows (that is the whole of the select policy) and caches the answer in
localStorage per account. **The cache is why**: `useIsAdmin` beside it is synchronous, so
without one the fan-awards slot on Home draws the MVP race and then swaps under a collaborator
on every single load. Safe only because the gate is cosmetic; a role that ever guards something
real gets checked with `public.user_has_role()` server-side, and this cache stops being what
decides it.

**A grant is user data, not schema, so it is not a migration.** The repo is public and a role
row names a real person's account id. Grants live in the database next to their `usernames`
row and are made from this panel; the migration ships the empty table and the two functions.

**`revoke ... from public` does not actually remove `anon` on this database.** Supabase grants
EXECUTE to `anon` / `authenticated` / `service_role` itself when a function is created, so all
eleven `admin_*` functions show `anon` in `information_schema.role_routine_grants` despite the
revoke line every one of them carries. Verified Sep 10, 2026. **The guard is the boundary and
it holds** (an anon call to `admin_user_roster` and to `admin_set_user_role` both return
`42501 not authorized`, and a direct read of `user_roles` returns `[]`), but the "belt and
braces" claim in §2 is aspirational rather than true, and nobody should rely on the revoke
line stopping an unauthenticated caller from reaching the guard.

---

## 6. Known limitations

- **History starts 2026-08-05.** The 90-day range is mostly empty and the previous-window
  deltas read "—" for anything longer than the data. The chart trims the leading blank days
  (`trimLeadingEmpty`) and the page says so above the tiles. Both stop mattering on their
  own as the table fills.
- **Raw rows are kept 90 days** (Oct 11, 2026; the first delete is due Nov 3, 2026).
  `events_maintain()`, daily on pg_cron, rolls each complete UTC day into `events_daily` before it
  deletes anything, so the long-run daily counts survive and the per-row detail does not. Two
  consequences: the 90d range's previous-window deltas read "—" for good, since they would need
  180 days, and a person's "first seen" and lifetime total on the Users panel stop at the line.
  Nothing on the page reads `events_daily` yet; it is the record for whoever wants a trend longer
  than the range chips allow.
- **Player page opens are kept per player** in `player_opens_daily` (Dec 31, 2026; history from
  Oct 2, 2026, since the 2026 season's rows were already gone). `events_rollup_day` fills it, so a
  day is in both rollups or neither. It leaves the owner's browsers out, and `events_daily` does
  not. Rank a season on summed `browsers`, which is browser-days and not distinct browsers; a page
  load that starts on a player page is not an open. Nothing on the page reads it.
- **Load-on-mount only**, with a manual refresh control. No polling, no realtime.
- **Every window ends mid-day.** The current window is *n-1* complete days plus today so far;
  the previous window is *n* complete days. So every delta on the page is biased slightly
  negative, by roughly `(1 - fraction of today elapsed) / n`. Negligible at 30d, suppressed
  outright at 1d (see above), and genuinely worth fixing only by comparing against yesterday
  truncated to the same clock time, which is a change to `admin_analytics_overview` and
  `admin_event_counts` that would move every number already on the page.
- Not built, deliberately: a first-visit → signup funnel and CSV export. Return rate by weekly
  cohort was on this list until Nov 11, 2026.
