# Priorities: every roadmap in one order

> Set **Oct 16, 2026**; the November list reset
> **Nov 6** while the redesign waits on Figma; the three large items set in order **Nov 8**; brought current **Dec 24**, when
> the site was set as the WPBL alone. One
> list across the four roadmaps, so nobody has to merge them in their head:
> [ROADMAP-WPBL.md](ROADMAP-WPBL.md) (WPBL, plus the site-wide ops list and search),
> [ROADMAP.md](ROADMAP.md) (MLB), [ROADMAP-WOMENS-BASEBALL.md](ROADMAP-WOMENS-BASEBALL.md) (the World
> Cup on WPBL pages), [ROADMAP-UI.md](ROADMAP-UI.md) (the visual overhaul), and the
> one plan that lives in `docs/`, [PHOTO_TAGGING.md](docs/PHOTO_TAGGING.md). Each item names where its
> detail is; the detail stays there and is not copied here.
>
> **This file is the order; the four roadmaps are the reasoning.** When an item ships, tick it here
> and in its roadmap. `/admin` → Roadmap (`roadmap_items`) was seeded on Oct 13 from ROADMAP-WPBL's
> priorities and does not know about the World Cup, the UI overhaul or photo tagging; reseed it from
> this file or retire it, rather than keep two orders.

## The rules that set the order

1. **The 2027 WPBL season outranks everything.** The WPBL is the site's audience (WPBL sessions ran
   about 20 to 1 over MLB in the season). Anything that could break on its first game is done by
   March, whatever else is half built.
2. **The site is the WPBL** (owner, Dec 24, 2026, replacing Nov 1's "the site is women's baseball"): the
   best it can be for one league, not several in part. Another competition's stats appear only where they
   say something about a WPBL player. *ROADMAP-WOMENS-BASEBALL, "The rule".*
   **MLB will be sunset** (owner, Dec 7, 2026; no date yet): no new MLB features. MLB's sources
   (StatsAPI, Baseball Savant, Retrosheet, Umpire Scorecards) are a reference for what the WPBL could
   have, which is where items 13b to 13d and the ballpark work in item 20 came from.
3. **Winter work is durable or it is nothing.** No guessing at the 2027 feed; season-locked work is
   built in the spring against the real one.
4. **Measure before building more.** Items below that wait on a read of `events` say so.
5. **One person.** Owner-only work (Figma, Play's console, the crosswalk review, outreach) runs beside
   the code, not in its place.
6. **Large items** (Nov 8, 2026, less the World Cup section, dropped Dec 24): the apps (Android and iOS),
   and the redesign, optional since Dec 9. The season's deadlines (rule 1, item 8, the live field)
   outrank both.

## Done since Oct 16

- ✅ **Crash triage** (Oct 20): all five reader crashes were one bug, the stale-build reload's own
  `vite:preloadError` cancel. *ROADMAP-WPBL, Oct 10 audit, ops item 2.*
- ✅ **The worst layout shifts** (Oct 20): the MLB player page went from 0.39 on a phone to about
  0.03; WPBL's p75 is 0.013. *ROADMAP-WPBL, Priorities P1; ROADMAP.md, "From the Oct 10 audit".*
- ✅ **Photo tagging, first version** (Oct 21). Left: confirm `ip_hash` is filling on the first real
  suggestions. *docs/PHOTO_TAGGING.md, "Launching".*
- ✅ **The largest WPBL files split** (Oct 17): `FanVote.tsx` and `SeasonPage.tsx`.
- ✅ **Database backup outside Supabase** (Oct 31). Left, for the owner: put the private key in a
  password manager. *docs/BACKUPS.md.*
- ✅ **MLB's offseason** (v1.203.0 to v1.205.0): the offseason Home, division winners, winter boards,
  the Hot Stove order.
- ✅ **World Cup stage 0's data** (Nov 2): every event since 2010 imported (2010 from IBAF's archived
  pages, 2012 and 2014 added Nov 3), the crosswalk and the same-person review confirmed and backed up
  off this machine, `international.json` built.
- ✅ **World Cup stage 1 as an owner-only preview** (Nov 2): `people.json`, one person across every
  competition, and the World Cup rows on WPBL player pages (#183, #184, #182).
- **World Cup pages, dev only** (Nov 2 and 3; removed Dec 24): editions, games with our own play by play,
  a page for every player, navigation, search and the indexable threshold (#187 to #194).
- ✅ **Search ranked and accent-blind, answered from the browser** (Nov 2, v1.207.0, #186).
- ✅ **Stats accuracy** (Nov 23): one definition of each rate across the WPBL, MLB and the World Cup
  (#345), and every 2026 season total checked against the league's own player pages (#346, all 118
  agree). *ARCHITECTURE, source-of-truth index.*
- ✅ **WPBL player pages: splits** (Nov 24, v1.262.0, #351), and player tables that drop their least
  used columns to fit (v1.263.0).
- ✅ **`wpbl-postseason-check`** is green: every run through Oct 31 passed, and its schedule only
  covers September and October.

## The 2027 offseason calendar

Set Nov 22, 2026, from the league's own posts. Only these may be said on the site; an exact day waits
until the league publishes one.

| When | What | Source |
|---|---|---|
| Nov 9 to 20 | Exclusive re-signing window, closed | [Explainer](https://www.womensprobaseballleague.com/2026/11/09/2027-wpbl-roster-composition-explainer/) |
| Nov 21 to 22 | Re-signings revealed after the window; all final, Boston at 7 (confirmed Nov 23) | Team posts (`RESIGN_ANNOUNCEMENTS_UNTIL`) |
| **Dec 15, 11:59 p.m. ET** | Draft applications close | [Application](https://www.womensprobaseballleague.com/2027-player-draft-application/) |
| By Jan 22, 2027 | Applicants hear whether they are eligible | Application |
| Late Feb to early Mar | Draft combine, no day or place yet | Application |
| Feb to Mar | The draft: 10 rounds, no day yet | [League post](https://www.instagram.com/p/DfiQ0QdiP-i/) |
| Two weeks, start not stated | For a pick to sign, then they are a free agent | Explainer |
| After the draft | Free agency up to 20 players, no dates yet | Explainer |
| Not announced | Schedule, Opening Day, venues | |

What that asks of the site, in order, each done before its date:

- ✅ **The roster model** (Nov 22): drafted and unsigned, signed and released, newcomers by name, each
  entered from /admin → Rosters; "Not announced" until a team's reveals end.
- ✅ **Trades** (Nov 21 to 22, v1.253.0 to v1.255.0, #341): players and picks, the Transactions card on
  Home, a push per trade, and a recorded trade moves the player (`wpbl_apply_trade`). Saving a trade
  whole in one write followed (#358).
- ✅ **The 2027 roster filter on Stats** (Nov 24, v1.264.0 to v1.264.2): the 2026 Players board by
  2027 team or status, and search's "2027 rosters" group.
- ✅ **The draft hub** (Dec 16 to 23, v1.387.0 to v1.412.0, #574, #595, #625), on its own page,
  `/wpbl/draft`, rather than `/wpbl/rosters`: the board, the pool, each team's roster by position.
- **Newcomers** (January): ~~how a player with no feed id gets a page and a World Cup link~~ (Dec 15, v1.384.0: the league's
  draft pool additions, `wpbl_draft_pool_additions`), ~~how a move recorded by name joins that player,
  and how both later merge with the feed's player~~ (Dec 23, v1.412.1: `joinMoves`, by name on every read).
- **Draft night** (by mid-February), in three parts, then a rehearsal of all 40 picks on a fake draft
  (✅ Dec 25, v1.420.0: `npm run rehearse-draft`; run it again once `DRAFT_STARTS_2027` is set):
  1. ✅ picks record correctly (Dec 23, v1.412.1): a pool addition's pick is stored by name and joined to
     its page, then to the feed's row (`rosterMoveNames.ts`), and the table takes one player a pick;
  2. ✅ the owner's draft console and live switch (/admin → Draft) and a live `/wpbl/draft` (Dec 23,
     v1.413.0). When the league names the day, set `DRAFT_STARTS_2027` (`offseason2027.ts`): from then
     the picks lead the page;
  3. ✅ one push when the draft starts, for readers who ask for it (v1.418.0). Not one a pick: the whole
     draft takes an hour or two (owner, Dec 23).
- ✅ **Before free agency** (Dec 25): a second signing or release of a player in one offseason saves
  (`wpbl_roster_moves_one_per_player_team_day`; only the same team and day twice is refused), and a roster counts
  past 20, which New York's 10 kept and 11 picks already reach.

## Before the 2027 season: the December audit

Set Dec 26, 2026, from an audit of the whole site: what to do between now and the first pitch, none of
it resting on TrackMan being back. It comes ahead of the two lists below; where an item is already on
them, this says when. Detail and evidence: *ROADMAP-WPBL, "From the Dec 26, 2026 audit".*

| When | What |
|---|---|
| January | ✅ S1 to S4, S7, S12, and L3's titles and text (v1.422.0) · S6 (v1.423.0) · WPBL NOW public by Jan 22 · owner: S8, S9, S10 |
| February and March | **L4**, the first email before the draft · the draft itself · item 8's spring readiness |
| March to June | **L2**, the live Game Center (items 13, 13a, 13b) · **L5**, the press kit (item 21) · **L6**, MLB retired in May · the apps (item 12) |
| Once the league announces them | **L1**, the time zone, venue and playoff dates · S5, once the schedule is out |
| July | A full rehearsal of a game day · the season simulator public (item 23) once the schedule is out |

**Large**
- **L1. The 2027 time zone, venue and playoff dates**, done with item 14. Cut down Dec 27, 2026 (owner):
  2027 is the same four teams, so there is no expansion work.
- **L2. Game day.** The replay screen becomes the live Game Center: field, notes, scores, several games at once.
- **L3. Pages Google and link previews can read.** Titles, text and WPBL first: done. Left: item 13i in Search
  Console, and the pages too heavy for Google's test.
- **L4. A weekly email** (settles item 16): results, leaders, the best plays; monthly until the season.
- **L5. The press kit**: standings, box scores and leaderboards a site can embed, then item 21's game notes.
- **L6. Retire MLB before the season**: a date, redirects, then the code and its jobs.

**Small**
- ✅ **S1.** The jumps while Stats, League and a team page load, and a check that catches the next one.
- ✅ **S2.** The crash on iPhones older than iOS 16.4: at worst only search fails.
- ✅ **S3.** Crawlers out of the reader counts.
- ✅ **S4.** The draft alert on Home's Rosters card and the Rosters page.
- **S5.** A team's or the league's schedule as a calendar to subscribe to; today only the next game can be added.
- ✅ **S6.** More ways into player pages on Home's first screen: readers who open one come back more.
- ✅ **S7.** The score, the box score and player links in a game page's text.
- **S8.** Decide whether AI training crawlers stay blocked (owner). GPTBot and ClaudeBot get a 403; AI search passes.
- **S9.** Turn on Supabase's leaked-password check (owner, one switch).
- **S10.** Ask the writers already using our stats for a regular link or credit (owner).
- **S11.** Clean up the 37 git worktrees, each checked for unsaved work first.
- ✅ **S12.** This file's notes on where and when 2027 is played.

## Now: November, while the Figma file is finished

Set Nov 6, 2026. The `redesign` branch (`../fun-redesign`) is paused on the owner's Figma pass, so
this list is work that does not touch what it is rebuilding: Home, the score strip, the section and
heading components, the shared UI in `src/ui/`. A WPBL page the redesign has not reached yet is fine
to change only if the change is small; anything larger waits so it is not built twice.

1. ~~**The Stats phone bar, landed once.**~~ ✅ Nov 6: #198 merged; the other copy is parked in a stash.
2. ~~**#195 into `redesign` conflicts.**~~ ✅ Nov 6: #195 is mergeable into `redesign` again.
3. ~~**The World Cup goes public.**~~ Dropped Dec 24, 2026 (rule 2). Its stats on WPBL player pages stay.
4. ~~**The feed rehearsal**~~ ✅ Nov 6 as `npm run rehearse` (#200); see Winter, item 8.
5. ~~**Google Play release.**~~ Moved on Nov 8, 2026, with iOS as one
   apps phase. See Winter, item 12.
6. **The Figma file, finished**, if the redesign resumes: then Home's step 1, the in-season and
   postseason Home. Owner. *ROADMAP-UI.md, "Handoff".*
7. ~~**Past seasons frozen as static JSON** (also the open-data download) and a `size-limit` bundle
   budget in CI.~~ ✅ Nov 7: `archive/` published at `/data/wpbl/`, the budgets in
   `.size-limit.js`. *ROADMAP-WPBL, engineering backlog P2.*

**Small, any time this month:**

- ~~Photo tagging: confirm `ip_hash` is filling on the first real suggestions.~~ ✅ Nov 7: the one
  suggestion so far (Oct 21) carries it. *docs/PHOTO_TAGGING.md.*
- The backup's private key into a password manager. Owner. *docs/BACKUPS.md.*
- `/admin` → Roadmap: reseed it from this file or retire it.
- ✅ **Search examples from use** (Nov 30, v1.273.0): "Most searched" in the empty box, 8 examples.
  *ROADMAP-WPBL, "Search: what's next" item 13.*
- ~~The dupe and orphan audit of players and games~~ ✅ Nov 7, clean: 40 finals, each with a box
  score and plays; 118 players, no shared names or feed ids; every line, play and fielding row
  names a known player and game. Rerun once the 2027 feed starts adding rows. Left: the
  portrait-rights ask to the league (owner).
  *ROADMAP-WPBL, "Ongoing hygiene & ops".*

**Not now, because the redesign would redo it:** the live field's drawing (its engine is
under way, Nov 8: docs/LIVE_FIELD.md), the live files on the type
scale, and anything large on Home. The
WPBL Stats boards and controls may change on `main` (owner, Nov 24); the redesign folds them in.

**In flight off `main`** (Dec 1): nothing of the browser coverage pass, which shipped (#392, its
keyboard sweep steadied in #402). The Supabase cost card shipped (#371). A neutral gray behind portrait cut-outs is
stashed, undecided.

## Winter: December to March, all of it before the 2027 season

8. **Spring readiness**, the one block that cannot slip past March:
   - search ready for the season: a speed budget, the preview card on a phone, a player live in a
     game, today's games by a word, new names found before they have stats, answer rows checked
     against their boards nightly, a weekly misses digest. *ROADMAP-WPBL, "Search: ready for the
     2027 season".*
   - ✅ search measured and smoothed (Dec 1, v1.295.0 to v1.297.0, #401 to #404): the scorecard
     (`npm run search-score`), 734 questions at 99.5% on the right row first, dead keys 10.4% to 3.3%.
     The question openers and the four known gaps followed (v1.298.0). Then the weekly misses into
     the question set, MLB questions, speed in Firefox and WebKit, field INP, snapshots and
     screen-reader checks (Dec 2, #423 to #425), related questions (v1.304.0) and the reading as chips
     (v1.305.0), the answer in the box (v1.306.0), comparisons and lists (v1.307.0), and all time and records
     ever (v1.308.0). Next: the CI speed plan (docs/CI_SPEED_PLAN.md); pace waits for 2027 games and
     MLB parity for MLB search to be used. *ROADMAP-WPBL, "Search: the
     best on any stats site".*
   - ✅ search for the draft (Dec 27, v1.424.0): 2027 status, team moves and open spots, picks by round,
     team and year, the pool by position. `npm run rehearse-draft` types them against 40 pretend picks.
   - ~~the feed rehearsal~~ ✅ built Nov 6 as `npm run rehearse`: the whole feed through the ingest's
     own transforms, diffed with `archive/` and no database writes. 2026 matches row for row; TrackMan's
     `/activity` now wants an API key. Run it again when the feed wakes;
   - ~~`wpbl-postseason-check` failing on missing secrets~~ ✅ Nov 6;
   - ~~a feed contract in `wpbl-ingest`, `summary.errors` meaning failure, and a Discord freshness
     alarm~~ ✅ done Oct 17, deployed Oct 20;
   - ~~the column-partition test for `LIVE_GAME_COLUMNS` and the line column lists~~ ✅ done Oct 17;
   - every Trap in CLAUDE.md re-verified against the 2027 feed once it speaks.
   *ROADMAP-WPBL, ops item 7, Priorities P0 and P2, engineering backlog.*
9. **UI overhaul, phases 2 and 3** (optional since Dec 9, 2026): the `redesign` branch is this
   work, resumed once the Figma file is done. Home first, then WPBL page by page while its feed is
   quiet, then MLB; it merges to `main` in one piece as v1.208.0. Stops in March so the sweep
   baselines are settled before the season. *ROADMAP-UI.md, "Handoff", Phases 2 and 3.*
10. ~~**The women's baseball shell**~~ and
11. ~~**The World Cup section**~~: dropped Dec 24, 2026 (rule 2), the unreleased pages with them.
    *ROADMAP-WOMENS-BASEBALL.*
12. **The apps, Android and iOS** (decided Nov 8, 2026).
    Android first: the code is done and only Play's own process is left (account, upload, listing,
    then 12 testers for 14 days, the long pole). Owner. iOS is a much bigger build: the home-screen
    PWA on a real iPhone first (it might end the project), then the Team ID, the auth rewrite with
    Sign in with Apple, the Capacitor build on a Mac, APNs, Live Activities. If it cannot ship
    before the season, it waits rather than land under it (rule 1). *ROADMAP-WPBL ops item 9;
    docs/ANDROID.md; docs/IOS.md.*
13. **The live field**, in the WPBL Game Center before the 2027 season: an animated diamond with
    runners, the count and pitch location. WPBL only (Dec 24, 2026; it was to be built on MLB's spring
    training first). It runs on its date, not in the queue above: tested on the recorded games, which
    its adapter already reads (all 40 finals), then wired to the 2027 feed.
    The engine, apart from the drawing, started Nov 8 (docs/LIVE_FIELD.md).
    *ROADMAP-WPBL, "From the Nov 1, 2026 brainstorm".*
13a. **Live notes** (decided Nov 10, 2026): every first, record, milestone and streak a game produces,
    all of them in /admin and the top few for readers. The engine and its backtest first (works on the
    frozen 2026 files), then the owner console this winter, then the readers' strip on the redesigned
    Game Center beside the live field. WPBL only. *ROADMAP-WPBL, "Live notes".*
13b. **Live scores from the league's socket** (to consider this winter, owner, Dec 7, 2026): the
    feed's websocket already sends `boxscore_snapshot` and `boxscore_updated`, and we listen only for
    tracking. Reading the box score there would replace the ingest's two-minute polling while a game
    is live, the way StatsAPI's live feed pushes changes. *ROADMAP-WPBL, "From the Dec 7, 2026 MLB
    sources review".*
13c. ✅ **Player external links** (Dec 26, 2026, v1.421.0): socials, the league's page, Bullpen and Wikipedia on
    each player page, proposed daily from the league website and shown once approved on /admin → Rosters. No WBSC
    link: it has no page per player. *ROADMAP-WPBL, "From the Dec 7, 2026 MLB sources review".*
13d. **Umpire scorecards** (scoped Dec 7, 2026): each plate umpire's zone from our own pitch log.
    Built Dec 7: the engine and the Stats board (v1.327.0), the game card, By team and search
    (v1.328.0). Version two waits for pitch locations.
    *ROADMAP-WPBL, "Umpire scorecards".*
13e. **Search: team leaders for rates, both sides of a game record, the answer's table width**
    (owner, Dec 7, 2026). ✅ Shipped in v1.334.0, with a Stats fix found on the way (a search kept
    the board's old team). Left: a team's pitch rates ("highest whiff rate firebells"), which need a
    team filter on the Pitches board first. *ROADMAP-WPBL, "Owner notes, Dec 7, 2026".*
13f. **Watch: a full audit** (owner, Dec 7, 2026). Audited Dec 7; all eight findings fixed in
    v1.333.0 (player and team video, extended reels, gone videos, podcast trailers, description
    tagging). *ROADMAP-WPBL, "Owner notes, Dec 7, 2026".*
13g. **Find on phones and desktop** (owner, Dec 8, 2026): a question mode that keeps the box above
    the keyboard, one way to add a filter, an editor that leaves the answer in view, rankings that
    survive "5+ pa", and answers shaped to the question. ✅ Built in v1.335.0, A to F in one pull
    request. *ROADMAP-WPBL, "Owner notes, Dec 8, 2026".*
13h. **Every play, on video**: Watch on a plate appearance, and a reel from any list of them. Step 1 built
    Dec 22, 2026, owner only, and all 11 broadcasts that play in the US were timed by Dec 23. Next: mark the
    other 29 games by hand from the WPBL from Day 1 channel's condensed games, with its permission.
    *docs/PLAY_VIDEO_PLAN.md.*
13i. **Google knows 15 of the sitemap's 400 pages** (to do, owner, Dec 23, 2026). Search Console's
    export: 8 indexed, 7 not, and no "Discovered" row, so the sitemap has probably not been read. The
    live file is fine (200, valid XML). In order:
    - Search Console, Sitemaps: check the status and "Last read" for `/sitemap.xml`. Submit it again
      if it is missing or says "Couldn't fetch"; if that fails, submit `/sitemap.xml?v=2`.
    - URL Inspection, Request indexing: `/wpbl/stats`, `/wpbl/standings`, `/wpbl/players` and a few
      top players.
    - Look up the 4 "Crawled, currently not indexed" URLs. If they are tab pages, send each one's
      title and canonical from the server, as `/wpbl/players` does its canonical; never a canonical
      in `index.html`.
    - Links from other sites: *docs/BACKLINKS.md.*

## Spring 2027

14. **The 2027 calendar into the code**: `POSTSEASON_SCHEDULE`, `PICKEM_SEASON` and the award
    constants, once the league publishes. *ROADMAP-WPBL, Priorities P0, "Left for spring".*
15. **The Bluesky rethink**, before the posters wake with the season. *ROADMAP-WPBL, the clock.*
16. **A weekly email digest: decide before the season.** Now L4 above, in time for the draft. Push drew 12 subscriptions; Discord
    converted 7.7%. Decide whether email is the third channel, not whether to build it now.
    *ROADMAP-WPBL, "From the Nov 1, 2026 brainstorm".*
17. **The pick'em, decided for Opening Day** (parked until then). *ROADMAP-WPBL, Parked.*
18. **The live files onto the type scale** (WPBL's `Live` and `LiveGameView`, MLB's live and
    postseason files), when they return. *ROADMAP.md, Oct 15 audit item 2.*
19. **WPBL players at the World Cup Finals** (Jul 19 to 25): their lines updated after the last game, and
    perhaps one card during it. *ROADMAP-WOMENS-BASEBALL, "The 2027 Finals".*

## When the league announces a second season

Started by the announcement (teams, cities, dates), not by the calendar: each needs the real shape
of 2027. As of Nov 23 the season is planned between July 25 and Sept 16, probably at one newer
stadium near a major airport ([The IX](https://www.theixsports.com/news/wpbl-re-signs-37-players-hints-at-new-home-for-2027-season/));
the league's Nov 8 roster explainer names the same four teams.
Home cities come later, and nothing is final. Detail in *ROADMAP-WPBL, "From the Nov 1, 2026 brainstorm".*

**Home's 2027 Rosters card** ([`home/RostersCard.tsx`](src/wpbl/home/RostersCard.tsx), shipped Nov 9,
2026 for the re-signing window) grows one phase at a time, each only once the league publishes it.
Since Nov 28 it counts toward 20 (kept, drafted, signed, plus picks held) and names the next date in
`MILESTONES_2027`; add the combine and draft days there when the league names them. Still to come:
the draft itself (picks by round, each team's count toward 20); free
agency (the same count); then the schedule, when the card becomes Opening Day and
`offseasonByCalendar` starts turning Home back. The move kinds and the dates so far are in "The
2027 offseason calendar" at the top.

20. **The home-park era** (build): park factors from our own run-expectancy table, home and road
    splits, a page per venue, road trips. None of it could exist while every game was in Springfield.
    Starts the day the league names where 2027 is played (owner, Dec 7, 2026), with everything
    ballpark-specific: a venue record per park, a game-time weather forecast on previews, and the
    rest of the list in ROADMAP-WPBL, "The home-park era".
21. **The press box** (build): game notes before every game, the pack a team hands broadcasters and
    writers. The links it earns are the SEO brake.
22. **Fantasy** (to explore): a free season-long game scored by run value. Only with enough players
    to draft from.
23. **Projections and a season simulator** (started Nov 20, 2026, owner-only on /admin → Projections):
    returning production per team, and player projections regressed by points measured from the
    season's own talent spread, World Cup lines translated and weighted, a simulated season's range.
    Grows with the rosters, each step when the league fills them in, not on a date:
    - **each roster move**: nothing to do, the tab reads `heldPlayers` (every kind of move); check that the
      re-signed, drafted and signed players all project (a drafted player with no WPBL or World Cup
      line projects as league average and should read as such). Checked Nov 24, 2026 at 37 held
      (re-signings and the Zettlemoyer trade): every one has a 2026 line of 10 PA or BF and projects.
      A trade counts as an addition to the new team in Returning production, not only a loss to the old;
    - **the draft** (10 rounds): a replacement-level prior for players with no line, so a team's
      depth is not priced at league average (built Dec 21, 2026: `replacementRates`, the 2026 picks
      after round 2, about wRC+ 73 and FIP 7.1; World Cup players keep the league's center, which a
      backtest on 2026 favored); team strength as projected runs over a depth chart (built Dec 21,
      2026: the "Team strength" card, `playingTimeCurve` and `depthChart`, calibrated so 2026's own
      rosters average .500); a draft board of the pool by the run difference a game each player adds
      to each team (Dec 21, 2026, the "Draft board" card);
    - **rosters at 20**: projected standings and odds from team strength (`seriesOdds`, the
      bracket; built Dec 21, 2026 as the "Projected standings" card, `seasonOdds`, in the 2026
      format until the league publishes 2027's), and the call on going public, with a plain line on how noisy a 15-game team season is;
    - **the schedule and team count**: the season simulator on the real schedule (expansion
      teams included), then "sim this matchup". Built ahead, Dec 21, 2026: once the 2027 schedule
      is in `wpbl_games`, the "Projected standings" card keeps its finals and simulates the rest;
    - **in season** (built Dec 21, 2026, dormant until the first 2027 game): a player's line is 2027
      in full plus 2026 aging toward 0.8 as the season is played (`blendSeasons`, `seasonProgress`),
      each season's radar blended into its own line. Check it after the first week of games.
    Revisit the World Cup weight each time the overlap grows: the model card shows its correlation.
    **TrackMan** (Dec 20, 2026): a hitter's K% reads partly from Whiff% and a pitcher's BB% from Chase%
    (`TRACKED_EVIDENCE`), the two the radar predicted better than the line alone in `npm run projection-check`.
    Rerun the check with 2027's radar, season against season rather than halves of one.
    **Draft pool** (Dec 20, 2026): declared players project from their World Cup lines alone (the
    tab's "Draft pool" chip). A World Cup line counts 0.8 times as much for each year back, and a
    translation ratio is pulled toward 1 by how few events it rests on (`shrinkFactor`).

## Later, when there is room

- The embeddable standings and box-score widget (ops item 8; `/wpbl/data` shipped Nov 8), then a DuckDB-WASM
  sandbox over the frozen season files.
- The rest of the engineering backlog's P3: prefetch on hover, `html2canvas` replaced, virtualized tables, `fast-check` tests for `derive/`.
- MLB Draft board; Tracked on MLB, if ever.
- ~~Search: a player's own firsts~~ ✅ (v1.234.0). Spans ✅ (months and date ranges Nov 10, v1.226.0; extra innings,
  doubleheaders and stretches Nov 20, v1.250.0; no series, which the WPBL regular season lacks). Firsts ✅ (Nov 9, v1.216.0; runners' plays Nov 10, v1.232.0).
- The Visuals list, the data-mining backlog, portrait rights. *ROADMAP-WPBL.*
- UI overhaul phases 4 (motion) and 5 (styling engine).
- **Team rename in code**: every `club` identifier (about 2,400 in 206 files) to `team`, in one pull
  request once the redesign has merged and no other branch is open. *[docs/TEAM_RENAME.md](docs/TEAM_RENAME.md).*

## Parked, and why

- **Call the Play**: the owner does not rate it; stashed. Ask before picking it up.
- **Favorite-team theming**: color alone did not justify the ask (branch `wpbl-favorite-team`).
- **"This day in the inaugural season"**: nothing to replay until August 2027.
- **Rolling form, WPBL streaks and milestones**: need games, and more than one season of them.
- **Road to Springfield**: dropped for good; do not rebuild.
