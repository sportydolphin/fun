# System Architecture

A single-page **Vite + React (TypeScript, MUI)** app hosted on **Cloudflare Pages** at
`sportydolphin.fun`, backed by **Supabase** (Postgres + Auth + Edge Functions + pg_cron),
with a fleet of **GitHub Actions** cron jobs for the periodic/back-end work. It hosts two
main sections: **MLB** (predictions, survivor, stat cards) and **WPBL** (a mirror of the
Women's Pro Baseball League official feed): plus a few small tools/games.

> **Keep this current.** When you add a table, a cron workflow, an edge function, or an
> external integration, update the matching diagram/table below. Each section notes the
> source of truth in the repo so it stays verifiable.

---

## 1. Whole system at a glance

```mermaid
flowchart TB
    user(["👤 Browser / PWA<br/>service worker + Web Push"])

    subgraph CF["☁️ Cloudflare Pages: sportydolphin.fun"]
        spa["Vite React SPA<br/>(App.tsx router)"]
        pagefn["Pages Functions<br/>/wpbl, /mlb: real 404s, legacy 301s,<br/>player share cards (both sections) · /p, /g, /m short links<br/>/discord/wpbl · /api/geo, /api/fan-photo,<br/>/api/calendar (schedules to subscribe to),<br/>/api/sb (edge cache for signed-out reads)"]
    end

    subgraph SB["🟢 Supabase project"]
        auth["Auth<br/>email + magic-link + Google OAuth"]
        db[("Postgres<br/>+ RLS")]
        edge["Edge Functions (Deno)<br/>wpbl-ingest · wpbl-substack-sync<br/>delete-account · send-test-push"]
        pgcron["pg_cron + pg_net + Vault<br/>wpbl-ingest-active every 2m<br/>wpbl-substack-sync hourly<br/>wpbl-bluesky-nudge every 5m"]
    end

    subgraph GHA["🔧 GitHub Actions (cron + manual)"]
        scripts["scripts/*.mjs<br/>bots · reminders · boards · odds · streaks<br/>scoring checks · ingest triggers"]
    end

    subgraph EXT["🌐 External services"]
        mlbapi["MLB StatsAPI<br/>statsapi.mlb.com"]
        mlbcdn["mlbstatic.com<br/>logos + player photos"]
        fangraphs["FanGraphs<br/>payrolls"]
        wpblfeed["WPBL Official Feed<br/>stats.womensprobaseballleague.com/v1"]
        wpblyt["WPBL YouTube<br/>channel RSS feed"]
        wpblshop["WPBL Shop (Shopify)<br/>/products.json catalog"]
        substack["Substack: towards a more perfect game<br/>+ The Rising Fastball<br/>archive API + RSS<br/>(blocks GitHub Actions, not Supabase)"]
        discord["Discord<br/>webhooks: board · box scores · highlights<br/>bot: /player · /ask · /search · /score · /predict interactions"]
        gtasks["Google Tasks API<br/>feature requests"]
        push["Web Push (VAPID)"]
    end

    user -->|HTTPS| pagefn
    pagefn --> spa
    spa -->|"anon key (VITE_*)"| auth
    spa -->|"read via RLS, write events/feedback/picks"| db
    spa -->|"invoke"| edge
    spa -->|"fetch stat data + images"| mlbapi
    spa --> mlbcdn

    auth --- db

    pgcron -->|"POST {mode:active}"| edge
    edge -->|"pull + upsert (service role)"| wpblfeed
    edge -->|"mirror headlines, never bodies"| substack
    edge --> db
    edge -->|"box score on a game going final"| discord
    pagefn -->|"player + season line (anon key)"| db

    scripts -->|"service-role key"| db
    scripts --> mlbapi
    scripts --> fangraphs
    scripts -->|"POST self-editing message"| discord
    scripts -->|"pull uploads (RSS)"| wpblyt
    scripts -->|"mirror catalog (read-only, never buys)"| wpblshop
    scripts -->|"pull headlines (never the body)"| substack
    scripts -->|"pull tasks"| gtasks
    scripts -->|"send"| push
    push --> user

    classDef ext fill:#fff3e0,stroke:#e08a00,color:#663d00;
    classDef sb fill:#e7f7ee,stroke:#1a9c5b,color:#0b4a2b;
    class mlbapi,mlbcdn,fangraphs,wpblfeed,wpblyt,wpblshop,substack,discord,gtasks,push ext;
    class auth,db,edge,pgcron sb;
```

**Two ways data reaches the DB:** (1) the browser writes user-generated rows directly
through RLS (events, feedback, picks); (2) everything derived or ingested is written by
**service-role** actors: the `wpbl-ingest` edge function (WPBL feed) and the GitHub
Actions scripts (MLB predictions, boards, odds, streaks). The browser only ever reads
those.

---

## 2. Frontend: routes & sections

Client-side routing in [`src/App.tsx`](src/App.tsx) (no framework router; matches
`window.location.pathname`). Heavy sections are `lazy()`-loaded chunks. `/` redirects to
`/wpbl`.

```mermaid
flowchart LR
    subgraph Main["Main sections (lazy chunks)"]
        mlb["/mlb + /mlb/{scores,standings,leaders,stats,charts,teams}<br/>+ /mlb/teams/&lt;team&gt; + /mlb/players/&lt;name&gt;-&lt;id&gt;<br/>+ /mlb/games/&lt;pk&gt; + /mlb/postseason/&lt;season&gt;/&lt;slot&gt;<br/>MlbStats.tsx"]
        wpbl["/wpbl + /wpbl/{schedule,standings,stats,teams}<br/>wpbl/WpblApp.tsx"]
        wplayers["/wpbl/players<br/>+ /wpbl/players/&lt;slug&gt;"]
        wleague["/wpbl/league<br/>LeaguePage.tsx (About the league)"]
        wreading["/wpbl/reading<br/>ReadingPage.tsx + Reading.tsx"]
        wwatch["/wpbl/watch, /wpbl/watch/&lt;id&gt;<br/>WatchPage.tsx + WatchVideoPage.tsx + Watch.tsx"]
        wphotos["/wpbl/photos<br/>PhotosGalleryPage.tsx + Photos.tsx (archive)"]
        wgloss["/wpbl/glossary<br/>GlossaryPage.tsx + glossary.ts"]
        mgloss["/mlb/glossary<br/>mlb/GlossaryPage.tsx + statGlossary.ts"]
        mpost["/mlb/postseason/&lt;season&gt;<br/>mlb/PostseasonPage.tsx + postseasonLeaders.ts"]
        mcmp["/mlb/compare<br/>+ /mlb/compare/&lt;name&gt;-&lt;id&gt;-vs-&lt;name&gt;-&lt;id&gt;<br/>mlb/ComparePage.tsx + compare.ts"]
        wsrc["/wpbl/sources<br/>SourcesPage.tsx + sources.ts"]
        wrost["/wpbl/rosters<br/>RostersPage.tsx + offseason2027.ts + TeamNeeds.tsx"]
        wdraft["/wpbl/draft, /wpbl/draft/2026<br/>DraftPage.tsx + draftBoard.ts<br/>TeamNeeds.tsx + draftNeeds.ts, DraftPool.tsx + draftPoolTable.ts"]
        wseason["/wpbl/season, /wpbl/season/2026<br/>SeasonPage.tsx (recap per year)"]
        wscori["/wpbl/scorigami<br/>Scorigami.tsx + derive/scorigami.ts"]
        wmatch["/wpbl/matchups<br/>MatchupsPage.tsx + derive/matchups.ts"]
        wreplay["/wpbl/replay/&lt;game&gt;<br/>replay/ReplayPage.tsx, unlinked"]
        wpitch["/wpbl/pitches<br/>PitchExplorerPage.tsx + derive/pitchExplorer.ts"]
        wseries["/wpbl/series/&lt;a&gt;-vs-&lt;b&gt; (six)<br/>SeriesPage.tsx + derive/seasonSeries.ts"]
        wcmp["/wpbl/compare<br/>+ /wpbl/compare/&lt;a&gt;-vs-&lt;b&gt;"]
        wgames["/wpbl/games/&lt;date&gt;-&lt;away&gt;-at-&lt;home&gt;"]
        wask["/wpbl/ask/&lt;the question in words&gt;<br/>AskPage.tsx + ask.ts"]
        api["/wpbl/api<br/>wpbl/ApiDocs.tsx"]
    end

    subgraph Legal["Legal"]
        priv["/privacy"]
        terms["/terms"]
        del["/delete-account<br/>Play data-deletion URL"]
    end

    subgraph Owner["Owner only"]
        adm["/admin<br/>AdminPage.tsx"]
    end

    root["/"] -->|redirect| wpbl
    wpbl --> wtabs["Tabs (SwipeableViews), one PATH each:<br/>Home · Schedule · Standings · Stats · Teams"]
    wtabs --> wstats["Stats boards:<br/>Leaders · Players · Teams · Bests · Find · Analysis<br/>(Analysis = Run value · Charts · Pitch by pitch · Umpires;<br/>Draft is on the season page)<br/>each on Hitting / Pitching / Fielding"]
    wpbl --> wplayers
    mlb --> mtabs["Tabs, one PATH each:<br/>Home · Scores · Standings · Stats · Teams<br/>(Stats = Leaders · Players · Teams · Bests · Find;<br/>Standings carries Charts)"]
    mlb --> mmore["More: Predictions · Streak Survivor ·<br/>Milestone Watch · Roster moves ·<br/>Postseason bracket · Playoff odds · Charts & payroll"]
```

- **Shared shell:** toolbar with search bridge, theme (`ThemeContext`), units
  (`UnitsContext`), the WPBL innings basis for ERA
  ([`EraBasisContext`](src/wpbl/EraBasisContext.tsx): mounted in the shell rather than in
  `/wpbl` because the Settings dialog is shell chrome and has to reach it from either
  section), auth (`AuthContext`), accessibility prefs
  ([`AccessibilityContext`](src/AccessibilityContext.tsx): text scale and a swipe-navigation
  opt-out), MLB⇆WPBL switch, and desktop scaling: `--app-type` / `--app-chrome` on both
  sections and the toolbar, one `DESKTOP_SCALE` in App.tsx, `chromePx()` / `typePx()` in
  `src/ui/scale.ts` (see the traps in src/CLAUDE.md and item 0 in ROADMAP-WPBL.md).
- **Search:** one box, [`src/CommandPalette.tsx`](src/CommandPalette.tsx), opened from the
  toolbar field, its icon, "/" and Ctrl+K in both sections, from a player or game sheet's own
  button, which covers the toolbar on a phone (`searchable` on ModalShell, `src/lib/searchOpen.ts`),
  and from the address: `?search=` on any app path opens it with those words, which is what the
  browser's own search for the site sends ([`public/opensearch.xml`](public/opensearch.xml), linked
  from index.html). Empty, it leads with the page it was
  opened on, a player, team or WPBL game (`resolveContext` on the bridge, built by
  [`src/wpbl/searchContext.ts`](src/wpbl/searchContext.ts) and
  [`src/mlb/searchContext.ts`](src/mlb/searchContext.ts) from data already in hand, once per open),
  then Recent, then on WPBL
  "Most searched" (the players other readers picked from search results over 30 days, from the
  anon-callable `wpbl_most_searched`: aggregates only, owner's browsers left out, two browsers at
  least per player; [`src/wpbl/mostSearched.ts`](src/wpbl/mostSearched.ts)), then the headline
  examples marked `lead`, with "?" for the rest. A name alone puts the season on the first three
  WPBL player rows (`line` on `PlayerStatAsk`, `wpblPlayerLine` in `src/wpbl/searchAnswers.ts`), and
  every row found by name bolds the typed letters (`matchRanges` in `src/lib/fuzzyName.ts`). Typed text is read by
  [`src/league/finderParse.ts`](src/league/finderParse.ts) as one of several kinds of question,
  each turned into a link by [`src/finderSearch.ts`](src/finderSearch.ts): a Find question ("5
  strikeouts no walks"), a ranking ("most hr 2026", linking the stats table sorted on that column),
  a team and a part of its page ("Dodgers roster"), a WPBL pairing's series page, and two players
  ("Whitmore vs Ibarra") or a game ("SF vs NY sep 9"). Those last two need the section's own data,
  so the palette asks through the search bridge
  ([`SearchBridgeContext.ts`](src/mlb/state/SearchBridgeContext.ts): `resolveCompare`,
  `resolveGames`), which WpblApp answers from what it holds and MlbStats from StatsAPI. A day alone
  ("today", "live", "scores") is `resolveSlate` (`parseSlateQuery`), and the games under way ride on
  the bridge as `liveNowRows` for the empty box. WPBL's player rows say where a player is in a live
  game, and "Whitmore today" answers that game's line, both from
  [`src/wpbl/searchLive.ts`](src/wpbl/searchLive.ts) over the live games' lines (`fetchWpblLiveLines`). The name
  search gets only the words left after any stat and year come out (`nameWords`), and the year
  goes beside it (`querySeason`) so a picked player opens on it; "career" or "all time" goes the
  same way and opens the career. A ranking with one ("most hr all time") is MLB's all-time board,
  offered only on the sorts that board fetches (`MLB_CAREER_RANKABLE`, pinned against
  `CAREER_SORTS`), and WPBL's one-season table only while the league has a single season
  (`seasonCount` on the bridge). A part of the card beside a name ("Ohtani splits") goes the same
  way (`queryPart`) and the row asks for the scroll (`src/lib/playerParts.ts`), held while the card's
  blocks land; a stat asked about ("what is FIP") opens the glossary at the term (`askedTerms`).
  A stat beside a name ("Whitmore avg") is answered in the player row (`typedStat`, the bridge's
  `resolvePlayerStat`), and a ranking row names its leader (`resolveLeader`), each section answering
  from its stats table's own columns and rules ([`src/wpbl/searchAnswers.ts`](src/wpbl/searchAnswers.ts),
  [`src/mlb/searchAnswers.ts`](src/mlb/searchAnswers.ts)). That includes the advanced figures (OPS+,
  wRC+, FIP, and WAR on WPBL), which are season-only words the Find parser never sees. WPBL's table
  and search both build their columns from [`src/wpbl/statColumns.ts`](src/wpbl/statColumns.ts).
  A league first ("first home run", "firsts") is WPBL's alone (`resolveFirsts`): the plate-appearance
  lines of the season asked, the earliest match by date and first pitch
  ([`src/league/firsts.ts`](src/league/firsts.ts)), and the row opens Game Center at that play.
  A plate-appearance record ("longest at-bat", "most strikeouts in a row") goes the same way
  (`resolvePaRecord`): its measure from [`src/league/paRecords.ts`](src/league/paRecords.ts), the rest
  of the words as a Find filter, ranked by `runFinder` over the plate-appearance lines.
  Every row that opens Find says how often and when last ("5 times · last Sep 3", "Never"), from the
  bridge's `resolveFindAnswer`: WPBL reads the question back off the row's link
  ([`src/wpbl/findAnswer.ts`](src/wpbl/findAnswer.ts)) and runs the board's own engine over the same
  cut, so the count is the board's (`finderAnswerText` in `src/league/finder.ts`); a record's row gives
  the record ("Record 4 · Heights, Sep 4") rather than the count. MLB answers none yet. A record no
  ranking or Bests card holds goes to Find too, fielding and season counts included
  (`parseRecordQuestion`'s `season` option, `fieldingStat`), and the inning grain counts the runners'
  plays off the narrative (`runnerEvents` in `src/league/inningLines.ts`).
  **A fifth grain, `club`** (Nov 10, 2026): a team's whole game, its side's lines of one game summed
  in the engine plus `won` and `margin` off the game row, so it needs no read and MLB has it too. "By a
  team" and the named games (shutouts, no-hitters, blowouts, "won by 10") ask it. Fielding's inning
  is a fielder's (`fieldingInningLines`): the log charges a position ("error by ss"), placed on whoever
  held it from the lineup cards (`src/wpbl/fielders.ts`, the team page's lineup read) and the changes
  the log writes, the pitcher always the play's own; errors counted where the text charges one, and
  putouts and assists read off the same clauses (`outsIn`). "Teams" beside "Fielders" on that grain
  (`byClub`, `q=clubinning~`) is the team's half in the field, every charge counted. And a
  game or a season asking pickoffs or pitches seen reads the play log (`playTotals`,
  `finderNeedsPlays`), which MLB's board is never offered (`plays={false}`). A runner the log names only
  by name is matched to the batters that team sent up in that game (`runnerResolver`), which is how a
  player's times picked off and steals of home are counted.
  **RetroWPBL's fields** (Dec 2, 2026): the play log carries `wpbl_play_details` on the row that ends
  each plate appearance (`withDetails` in `src/wpbl/api/plays.ts`, read beside the log's pages and
  scoped to the season the same way, edge tier `slow`), so a plate appearance has its batted ball
  (`gb`, `ld`, `fb`, `pu`), foul tips (the pitch letter `T`), pitcher's throws to a base, pitches
  with a runner going and automatic balls and strikes, and a game or season sums them (`gbs`,
  `pkt`, and on). A plate appearance RetroWPBL did not cover reads as none, never as a guess.
  The Stats boards' GB%, LD%, FB% and PU% (Dec 2, 2026) are each player's share of the balls it
  classified, counted once in [`derive/battedBalls.ts`](src/wpbl/derive/battedBalls.ts) for the
  stored season rows (`batted` on the counts, version 7) and the lines path alike; the season job
  reads `wpbl_play_details` through the same join (`src/wpbl/playDetails.ts`), and the stamp view
  covers its columns, never `resolved_at`, which every resolver run rewrites. `fielding` (Dec 22, 2026:
  the fielders on each out in order, and throwing errors) is read a game at a time by
  `fetchWpblGameFielding`, for the game replay and for Game Center's play-by-play of a final, which says
  "grounded out, shortstop to first" and "singled to left on a line drive" where the two accounts agree
  (`sentencesByPlay` in [`derive/playFielding.ts`](src/wpbl/derive/playFielding.ts)). The win probability
  readout and the live game keep the league's plain words.
  **Every play-log count in one place** (Dec 4, 2026): [`derive/playCounts.ts`](src/wpbl/derive/playCounts.ts)
  lays the batted balls, the pitch mix ([`derive/pitchMix.ts`](src/wpbl/derive/pitchMix.ts): P/PA,
  Swing%, Whiff%, CSW%, off `readSequence`) and inherited runners (IR, IRS%) on a season for the job
  (`mix` and `inherited` on the counts, version 9), StatsView's lines path and `searchAnswers.ts`
  alike. Version 10 adds `mound` ([`derive/mound.ts`](src/wpbl/derive/mound.ts)): innings begun,
  1-2-3 innings, leadoff reached, steals and pickoffs against, and the relief roles (holds, blown
  saves, shutdowns, meltdowns) behind the Pitching table's Relief and Situational views; and `cEr` on
  the WAR rows, the earned runs behind each catcher's CERA (`catcherEra` in `derive/playerValue.ts`). Version 11 adds `situ`
  ([`derive/situational.ts`](src/wpbl/derive/situational.ts)): plate appearances with runners in scoring
  position, the runner on third with less than two outs, and two-out RBI, behind the Hitting table's
  Situational view; the Teams board sums the same counts by batting team. Version 12 stores `value` on the postseason row too: playoff WAR, CS and the rest, priced at the regular season's rates ([docs/WAR.md](docs/WAR.md#the-playoffs)). The Players and Leaders boards' Last 5 / Last 10 games (`?games=last5`,
  [`derive/recent.ts`](src/wpbl/derive/recent.ts)) always take the lines path, with `keep` cutting the
  counts to each player's own games.
  **Who stood where** (Dec 4, 2026): `defenseIndex` in [`derive/fielding.ts`](src/wpbl/derive/fielding.ts)
  replays each team-game's defense from the box score's starting positions and the log's
  substitution rows, matching the log's spellings to the sheet loosely (`sheetMatcher` in
  `src/lib/fuzzyName.ts`); `details.fielders` (`wpbl_play_details.fielders`, written by the resolver
  only for a team-game whose RetroWPBL lineup is consistent) answers over it. Only the season job reads that column
  (`DETAIL_SELECT_WITH_FIELDERS`): it is about 1 MB a season, and in the browser's play log it put
  the search box over its WebKit speed bar, so a page computing fielding itself uses the replay. Against RetroWPBL's
  2026 the replay alone agrees on 99.4% of fielder-plays. Every out is credited to the nine on the
  field, which is WAR's fielding playing time and the Fielding board's Inn (`fieldOuts` on the stored
  value row, version 8).
  **Direction** (Dec 2, 2026): the play log also carries each batted ball's direction from the
  batter's side (`withDirections` in `src/wpbl/derive/spray.ts`, the spray chart's zones sided by
  the roster's `bats`), so Find asks `pull`, `ctr` and `oppo` and sums `pulls`, `ctrs` and
  `oppos`. A switch hitter's is left off: neither the feed nor RetroWPBL records their side.
  **Cuts** (Nov 10, 2026): a span (`from`/`to`, `MMDD` within the board's season), the last N games
  of the team or player asked (`last`), and the other player's arm (`hand`, off the roster's `bats` and
  `throws`, a switch hitter standing opposite the pitcher's arm) ride inside `q` as `from.0801~last.10~hand.l`
  (`encodeFinderQuery` / `decodeFinderCuts`), so no new param and no new carrying. The arm asks the
  plate-appearance grain, and a hitter's season, which is then summed from those plate appearances.
  Three more (Nov 20, 2026): extra-inning games (`extra.1`) and a doubleheader's games (`dh.a`,
  `dh.1`, `dh.2`), both from `finderGameKinds` (a game's length off its line score, or off the outs
  its pitchers got where there is none, as on MLB's mirror; a doubleheader is the same two teams twice
  on one date), and a stretch (`stretch.5`): each player's best run of N games in a row at the season
  grain, by the first stat, with a rate bar per game of it (`finderStretchBar`). MLB's board reads the
  cuts off its address too (`findQueryOf`), all but the arm, which needs the play log.
  A team's games with nothing asked answer as its record ("Hunters home record" reads 1–7). Complete
  games are a team's only pitcher that day (`soloPitchers`), and the hitting and on-base streaks are set
  on the game that ends each run (`markStreaks`), as the runs of plays are.
  Questions run from the box come back under Recent on this device
  ([`src/lib/recentQuestions.ts`](src/lib/recentQuestions.ts)), merged with the section's synced
  players and teams by when each was opened; MLB's name lookups are kept ten minutes
  (`searchPlayers` in `src/mlb/api.ts`). A miss is retried forgivingly
  ([`src/lib/fuzzyName.ts`](src/lib/fuzzyName.ts)), only on a miss, so a correct spelling is never
  crowded; a slipped stat word is put right inside the parser. A team page row scrolls to its part
  through [`src/lib/sectionScroll.ts`](src/lib/sectionScroll.ts), a one-shot request rather than a
  `#hash`, which both sections' address writers would drop. Open ideas are in "Search: what's next"
  in [ROADMAP-WPBL.md](ROADMAP-WPBL.md).
  **The Nov 20, 2026 additions** (v1.249.0), WPBL unless said: the roster answers bio questions
  (hometown, age, settled birthdays, draft slot, number) as player rows (`src/wpbl/rosterQuery.ts`);
  (added Dec 1, 2026) a 2027 draft pick or signing with no `wpbl_players` row yet, by name from `wpbl_roster_moves`, as a row
  that opens `/wpbl/rosters` at their outlined line (`src/wpbl/searchNewcomers.ts`);
  (added Dec 27, 2026) a player's 2027 status, a team's moves and open spots, picks by round, team and year and
  the draft pool by position (`src/wpbl/draftQuestion.ts`, first in the box through `playersLead`);
  `resolveMore` also answers standings (`parseStandingsAsk` in `src/wpbl/searchMore.ts`), the league's
  own line (`parseLeagueText`, the board's `league` and `teamGames`), the Pitch by pitch rates
  (`src/wpbl/searchPitchRates.ts`, ranked by the board's `rankBy`), a lineup spot
  (`src/league/lineupSpot.ts`, answered off `wpbl_lineup_history` in `src/wpbl/searchLineup.ts`), the
  biggest single plays by win probability or leverage (`src/wpbl/searchBigPlays.ts`) and two-way
  players. A player's stat answer carries their place (`rankedRows`, the leader peek's own ranking).
  The playoffs are a cut (`post`, written as `games=post`, which the boards and `findAnswer` already
  read); the answers load the postseason board (`WpblBoardInput.scope`). MLB offers no playoff row,
  since its tables keep no such slice. The listbox says when its rows are the answer to the text:
  `aria-busy` while a lookup is out or a miss is settling, and `data-state` (`answered`, `carried`
  when a miss keeps the answer to the words before it, `closest`, `miss`). Three checks read the box:
  the speed budget (`npm run sweep -- --search-speed`), the nightly answer check
  (`check-search-answers`) and the scorecard (`npm run search-score`, docs/CI.md), which types
  [`scripts/search-score/gold.mjs`](scripts/search-score/gold.mjs) a key at a time against a baseline.
- **WPBL tab pager:** [`src/wpbl/SwipeableViews.tsx`](src/wpbl/SwipeableViews.tsx),
  finger-tracking mobile swipe with keep-alive + idle neighbor pre-warming. Two scroll
  models via its `mode` prop: `window` for the section's own tabs (the page scrolls; each
  tab keeps its own `window.scrollY` and lands under the pinned nav) and `pane` for the
  Game Center's Live / Recap / Box Score / Play-by-Play / Pitch Data tabs, which sit in a
  modal or the desktop side panel, so each pane scrolls itself instead (the full desktop page
  below has no tabs). **Live and Recap share one slot**: Live exists only while the game is in
  progress and Recap only once it is final, so the two swap in place when a game ends under an
  open modal.
- **Detail views** ([`src/ui/ModalShell.tsx`](src/ui/ModalShell.tsx)): every card either section
  opens is a `ModalShell` in one of three shapes: a centered dialog, a bottom sheet on a phone
  (`sheet`, dragged down to close) and, since Oct 5, 2026, a nonmodal **side panel** on a desktop
  (`panel`), used by WPBL's player and game cards. The panel has no scrim, no scroll lock and no
  focus trap, and is swapped in place as the reader clicks down a list (the caller replaces the
  history entry). It renders its content under `PANEL_THEME`, which puts every breakpoint above
  `xs` out of reach, so the card draws its phone layout without knowing it is in a panel; layout
  code asks `usePhoneLayout()` rather than a raw media query for that reason. Stacking comes from
  a registry of open shells: a panel rises above whatever is open when it opens or swaps
  (`openKey`), and a dialog opened from inside a panel rises above it. A click on the page swaps
  whatever the panel holds; a link inside a card stacks on it. While a panel is open the
  page slides left into its own gutter, never changing its width (`panelShiftSx`, keyed on
  `useSidePanelOpen()`, a store the panel itself keeps): WpblApp by the current surface's width
  (`src/wpbl/layoutWidths.ts`), every standalone page by its `WpblPage` column. Game Center also has a
  **full page** (`layout="page"`, `GameCenterPage`), which WpblApp draws in place of the tabs
  when its history snapshot says `gamePage`: a game URL arrived at from outside the section, or
  the panel's "⤢ Expand". A player has one on the same terms (`playerPage`, PlayerDetailModal's
  `layout="page"`), and both share `DetailPageBar`. Plan and status: #9 in ROADMAP-WPBL.md; MLB's
  half is item 11 in ROADMAP.md.
- **Standalone pages and cards share their frame** since Oct 9, 2026: `SectionCard`, the card
  surfaces and `TYPE_SCALE` live in [`src/ui/card.tsx`](src/ui/card.tsx), the standalone-page
  header in [`src/ui/StandalonePage.tsx`](src/ui/StandalonePage.tsx) (WPBL's `WpblPage` binds it),
  and both glossaries' lists in [`src/ui/Glossary.tsx`](src/ui/Glossary.tsx). `src/wpbl/ui.tsx`
  re-exports the moved names. `/mlb/glossary` is a standalone page beside the section, so
  `isMlbPath` excludes it and the shell asks `isMlbSection` for "the reader is in MLB".
- **Player cards share their parts** ([`src/ui/playerCard.tsx`](src/ui/playerCard.tsx)) since Oct 6,
  2026: the type scale, the season line with its rank row, the rate strip, `StatLogTable` (game
  log, career, splits), the team band and its form strip, the section heading. WPBL's
  `PlayerDetail` and MLB's [`MlbPlayerDetail`](src/mlb/views/MlbPlayerDetail.tsx) both draw from
  it; what differs per league (tooltips, the rank ink, how high a rank must be to print) comes in
  through `StatCardContext`. MLB's card fetches its own data
  ([`src/mlb/playerProfile.ts`](src/mlb/playerProfile.ts): one wide StatsAPI read per season for the
  line, advanced, sabermetrics, expected, splits and fielding), so useMlbState holds only which
  player and which season.
- **WPBL URLs are paths, not query strings** ([`src/wpbl/routes.ts`](src/wpbl/routes.ts)):
  one path per tab since Aug 21, 2026, so each has its own title, description and canonical
  and Google has five WPBL pages to rank instead of one. `/wpbl?view=<tab>` still resolves
  (301'd at the edge). A tab lives in **four** places that must agree: `routes.ts`,
  [`src/seo.ts`](src/seo.ts), `public/_redirects` (both blocks) and the `Route` union in
  `App.tsx`; [`src/wpbl/__tests__/routes.test.ts`](src/wpbl/__tests__/routes.test.ts) pins
  them together because three of the four failures are invisible under `npm run dev`.
- **MLB URLs are paths too** since Oct 2, 2026 ([`src/mlb/routes.ts`](src/mlb/routes.ts)): a tab
  per path, a team per `/mlb/teams/<nickname>`, a player per `/mlb/players/<name>-<id>` (the id
  decides; the name is cosmetic and the edge 301s a stale one), and a game per `/mlb/games/<pk>`,
  which is the address of Game Center's SHEET rather than a page: it rides on the sheet's history
  entry (`src/mlb/state/sheetHistory.ts`) and `src/mlb/views/GameRoute.tsx` opens the sheet over
  Scores when the address is reached directly. A postseason series is the same arrangement at
  `/mlb/postseason/<season>/<slot>` (`alds-1`, `world-series`: the bracket slot, never the teams),
  opened over Standings by `src/mlb/views/SeriesRoute.tsx`. The shell asks `isMlbPath`, the
  section reads and writes the address in `useMlbState` and fires `MLB_PATH_EVENT` so the shell's
  path (and so `seo.ts`) follows. [`functions/mlb/`](functions/mlb/index.ts) 301s the old
  `/mlb?view=` / `?pid=` / `?tid=` / `?open=game` forms and 404s a player or game URL that names
  nothing.
  [`src/mlb/__tests__/routes.test.ts`](src/mlb/__tests__/routes.test.ts) pins the tabs and teams
  to `_redirects`, the sitemap and `routeSeo.ts`.
- **A fixed page's title and description** are in [`src/routeSeo.ts`](src/routeSeo.ts), read by the app
  (`seo.ts`) and by both sections' Pages Functions, which write them into the HTML with a line of
  text and links ([`src/routeEdge.ts`](src/routeEdge.ts)). A finished game's page also gets its box score
  (`wpblGameFallbackHtml`).
- **The MLB shell** ([`src/MlbStats.tsx`](src/MlbStats.tsx)) borrows WPBL's frame from
  [`src/ui/`](src/ui): the floating `BottomNav` and a More sheet on a phone, pills and a More menu
  above that, and every overlay a `ModalShell` (`src/mlb/components/MlbSheet.tsx`) that is also a
  history entry, so Back closes it. **Each view is its own chunk**
  ([`src/mlb/views/lazyViews.ts`](src/mlb/views/lazyViews.ts)): App.tsx's section loader starts the
  landing view's chunk beside MlbStats's rather than after it, and the rest are warmed 4s after
  landing. Scores is the exception, since GameRoute (mounted on every MLB page) needs FinalGames.
  State is one hook, [`useMlbState`](src/mlb/state/useMlbState.ts); views unmount on a tab change
  and refetch, unlike WPBL's kept-alive pager.
- **Answer pages** (`/wpbl/ask/<slug>`, [`src/wpbl/AskPage.tsx`](src/wpbl/AskPage.tsx) +
  [`src/wpbl/ask.ts`](src/wpbl/ask.ts), Dec 7, 2026): a search ranking as a page, such as
  `/wpbl/ask/most-home-runs-2026`. The slug is the question in words, written from the parser's
  reading so every phrasing is one address, with the season always in it. `ask.ts` runs in
  `functions/wpbl/index.ts` too, which 404s a slug that asks nothing, so it imports no Vite asset
  (the stats table's columns moved to [`src/league/leaderBoard.ts`](src/league/leaderBoard.ts) for
  that). The answer is the search box's own (`wpblLeaderPeek`, `wpblLeaderTop`). **Indexed: the
  curated set only** (`askIndexed`, Dec 8, 2026): the current season's league-wide ranking of each
  stat in the board's own order, about a hundred pages, which the page, the edge and the sitemap
  all read from that one rule. A team's, the playoffs' and the reversed order say `noindex`; a
  variant spelling names the canonical instead. The edge fills each page's title, canonical,
  robots and first-pass `<h1>`, and for the indexed set its top three, from
  `public/wpbl-ask.json`: written by `npm run ask-previews`
  ([`scripts/build-ask-previews.ts`](scripts/build-ask-previews.ts)) on the daily sitemap job,
  because the board engine cannot run at the edge. Home's offseason Search card
  ([`src/wpbl/home/SearchCard.tsx`](src/wpbl/home/SearchCard.tsx), from Jan 1, 2027) reads the
  same file for its three leaders, so a change to its shape breaks that card too.
- **Comparison pages** (`/wpbl/compare`, [`src/wpbl/Compare.tsx`](src/wpbl/Compare.tsx) +
  [`src/wpbl/derive/compare.ts`](src/wpbl/derive/compare.ts)): any two players side by side,
  with the pair in the PATH (`/wpbl/compare/denae-benites-vs-molly-paddison`). The path keeps
  the order the reader built it in, so the player they started from stays on the left; a pair
  still has ONE indexed spelling, the alphabetical one, declared as rel=canonical by
  `wpblCompareCanonicalPath` in [`routes.ts`](src/wpbl/routes.ts) rather than enforced with a
  301. The head-to-head card is the part no one else covering this league can show, since four
  teams means the same hitter and pitcher meet repeatedly. **Repeatedly is still small**: the
  2026 regular season has 893 batter/pitcher pairs over 2,103 plate appearances, 85 of them met
  5+ times and the most any pair met is 10. **Deliberately out of the sitemap**: 118 players is
  6,903 pairs, and submitting those would bury the ~125 URLs somebody actually wrote under
  machine-made pages, which is what a doorway page is. Found by being linked instead: the
  players index, the chip on each player's own card, and every opponent's name in the player
  card's matchup tables, all real anchors. Three route shapes, one component: the picker, the
  picker with one slot filled (`noindex`, a state rather than a page), and the pair. Reuses
  every read the section already caches, so it costs a reader arriving from anywhere in the
  section nothing
- **MLB's postseason recap** (`/mlb/postseason/<season>`, [`src/mlb/PostseasonPage.tsx`](src/mlb/PostseasonPage.tsx)
  + [`src/mlb/postseasonLeaders.ts`](src/mlb/postseasonLeaders.ts)), since Oct 30, 2026: one standalone
  page a season from 2022, linked from Home's champion card and the finished bracket. It reads the
  bracket, the World Series box scores and two `/stats?gameType=P` reads, and its series and games
  leave for their own addresses, since a sheet opened on it would move the address and unmount it.
- **MLB's comparison pages** (`/mlb/compare`, [`src/mlb/ComparePage.tsx`](src/mlb/ComparePage.tsx)
  + [`src/mlb/compare.ts`](src/mlb/compare.ts)), since Oct 9, 2026: WPBL's three states on MLB's
  player slugs, `/mlb/compare/<name>-<id>-vs-<name>-<id>`, resolved on the ids. Standalone like the
  glossary (`isMlbComparePage`, not an `isMlbPath`). The frame (heads, stat tables, head-to-head,
  picker, their loading states) is shared with WPBL's in [`src/ui/compare.tsx`](src/ui/compare.tsx).
  Reads per player rather than per league: each one's bio and season bundle (the player card's
  reads), StatsAPI's `vsPlayer` record for each way round a duel can exist (this season, the career
  and the postseason, never summed), and the two season pools only while the picker is up. The edge
  ([`functions/mlb/index.ts`](functions/mlb/index.ts)) 404s a slug naming nobody, 301s a stale name
  in the reader's order and titles a pair's unfurl; only the picker is in the sitemap. A season other
  than the current one is `?season=` (`withMlbCompareSeason`), the section's one query string: a view
  of the same pair, so every season of it declares the season-less canonical, and the edge keeps it
  through the 301. Entry points: the Compare chip on the player card (which carries the card's
  season), the More menu and the footer
- **Batter vs pitcher** ([`src/wpbl/derive/matchups.ts`](src/wpbl/derive/matchups.ts)): one
  derivation, `batterPitcherMatchups`, behind every surface that shows a duel. It reads the
  play log (`fetchWpblAllRunValuePlays`) or its plate appearances, never a read that drops routine
  outs, which would make every hitter bat about .650. It takes the schedule as a
  required argument and a `SeasonScope`, because the playoffs are 717 of the 2,820 stored plate
  appearances and a play cannot say which game type it came from. It keys on the player ids the
  ingest resolved, never the name: the ingest leaves an id null exactly when a name is ambiguous.
  Drawn on the player card as "Vs pitchers" / "Vs batters" (`playerMatchups`, most-faced first,
  following the card's Regular / Playoffs / Both toggle), and first on the compare page for one
  pair, regular season and playoffs as separate lines. **Both read `fetchWpblPlayerMatchupPlays`**,
  one player's plays (10 to 16KB) rather than the league log (about 280KB), falling back to her
  slice of the league log when another page has it fresh. It filters the database on her uuid
  ONLY: the play id columns are typed uuid, and a feed id in the list makes Postgres reject the
  whole query, which `safe` turns into an empty table. It also pulls in any play a correction
  moves onto her, since a filter on the mirror's ids cannot see those.
  The pitch explorer is `/wpbl/pitches` ([`PitchExplorerPage.tsx`](src/wpbl/PitchExplorerPage.tsx)),
  owner only for now (noindex, out of the menu and sitemap; the sweep opens it in the owner view):
  up to four chosen pitchers or batters, or one team's, their tracked pitches on the zone, filtered
  by type, opposing hand, count, result, speed, one opponent and one game, as dots or a 13-zone grid,
  split into small multiples, with a summary table, the pitch mix by count, and previous and next
  through the pitches in the order thrown. Each batter's height places the pitch against their own
  zone (`zoneGeometry.ts`). The read, `fetchWpblExplorerPitches`, filters
  `wpbl_pitch_tracking` on the chosen players' feed ids (`pitcher_id` / `batter_id`, both indexed)
  with each pitch's `wpbl_pitch_links` row embedded; the call, count and result come from that link
  into the season's play log (`derive/pitchExplorer.ts`), which a player page reads the same way
  for its Pitch by pitch tables (`player/PitchByPitch.tsx`), and every choice rides the address
  ([`pitchExplorerUrl.ts`](src/wpbl/pitchExplorerUrl.ts)). The league's figures (`?league=1`) and a
  team's view (`?team=`) read every pitch once, the same select with no player filter (about 11,000
  rows in 2026, cached). A pitcher's Pitch locations card links to it, for the owner.
  The league-wide board is `/wpbl/matchups` ([`MatchupsPage.tsx`](src/wpbl/MatchupsPage.tsx)):
  three views from `matchupBoard` (batter edge, pitcher edge, most faced), a team filter on the
  teams each side played for IN those at-bats, and the scope toggle. Its own read,
  `fetchWpblAllMatchupPlays`, takes eight columns and only plate-appearance rows (`PA_EVENT_TYPES`,
  built from the sets `classifyPa` reads, so it cannot drop an out), and fetches by key any row a
  correction turns into a plate appearance. Edges come from `edgeOf`, which will not call a duel
  the counts beside it contradict; the edge boards rank by margin over a league-average line, not
  by average, which put the smallest samples first. Each row links to the pair's compare page,
  which is how those out-of-sitemap pages are found. The season recap draws the top duel each way
  as a door into it.
- **The WPBL derive layer** ([`src/wpbl/derive/`](src/wpbl/derive)) is pure: arrays in, plain
  shapes out, no supabase and no React, so the same code serves the site, the Discord posters
  and the Deno ingest. `playByPlay` (parse a play, `runsOnPlay`), `runExpectancy` (the league's
  own run-expectancy table and what each play was worth) and `winProbability` built on it,
  `recap` / `discordRecap` / `blueskyRecap` / `discordBirthdays`, `predictions`, `trivia`,
  `bracket`, `seeding`, `series` / `seriesOdds`, `pitches`, `pitchingUsage`, `lineupGrid`,
  `matchups`, `compare`, `mvpRace`, `teamSpec`, `hometowns`, `articles`, `feedHealth`.
- **Settings** ([`src/SettingsDialog.tsx`](src/SettingsDialog.tsx)) is split by league, with
  a WPBL / MLB switch seeded from the section the reader came from, so a WPBL-only visitor
  never scrolls past thirty MLB crests. Account, accessibility, app and danger-zone settings
  sit outside that split; the device-level "stop all push" control does too, because one
  subscription delivers every reminder on the site.
- **Reduced motion** is honored site-wide from `src/styles.css`, with
  [`src/lib/motion.ts`](src/lib/motion.ts) for programmatic scrolls, which CSS cannot reach.
  Color tokens that have to clear WCAG AA in both themes (`--wpbl-pos`, `--wpbl-neg`,
  `--wpbl-medal-*`, `--wpbl-accent-fg`, `--wpbl-accent-solid`) are defined there too, keyed
  on `[data-theme]`.
- **`/scouting`**: the private scouting hub ([`src/scouting/`](src/scouting)): stats for every
  player off a 2027 WPBL roster, for members the owner adds in `/admin` → Scouting. Hidden
  (noindex, robots, no sitemap, no edge cache), but the lock is the membership check in every
  `scout_*` RPC, each of which writes `scout_access_log` first. Three views: Players, Sources
  (every source, what it takes and what its publisher's terms say, from
  [`src/scouting/sources.ts`](src/scouting/sources.ts)) and, for matchers, Matches. On
  `npm run dev` with nobody signed in the page runs on made-up players
  ([`src/scouting/devFixtures.ts`](src/scouting/devFixtures.ts)), never in a build. See
  [`docs/SCOUTING_HUB.md`](docs/SCOUTING_HUB.md).
- **`/admin`**: the owner's analytics dashboard plus the operational admin tools (they
  used to be a dialog off the account menu; there is deliberately one surface now). Reads
  the `events` table through owner-guarded `security definer` RPCs. Three groups since
  Aug 20, 2026: **Audience** (the analytics, and the only group the range/league filters
  govern), **Health** (the four background pipelines, with a summary strip that follows you
  across the other groups) and **Tools**. See
  [`docs/ADMIN_ANALYTICS.md`](docs/ADMIN_ANALYTICS.md), whose security section is
  load-bearing. The route gate is cosmetic; the RPC guards are the boundary. Rows with
  `path = '/'` are test-run writes and a trigger diverts them to `events_test` (owner-only,
  no policies), so no RPC has to filter them.
  **Visuals** (Dec 6, 2026, [`AdminVisuals.tsx`](src/wpbl/AdminVisuals.tsx)) is a chart maker for
  graphics to post: WPBL hitters, pitchers, teams or a race, drawn by Vega-Lite and framed on a
  canvas at a platform's exact size (1200x630, 1080x1080, 1080x1350, 1080x1920), exported as a PNG
  or as the spec. Its rows come only from the Stats boards' own functions
  ([`visuals/dataset.ts`](src/wpbl/visuals/dataset.ts)): the stored seasons when current, else the
  same rows rebuilt in the browser by `buildPlayerSeasonRows`. Vega loads from
  [`visuals/vegaRuntime.ts`](src/wpbl/visuals/vegaRuntime.ts) on that tab alone and has its own
  `.size-limit.js` line. No table: the choices ride in the address (`?tab=visuals&v=`).
  **Raw rows are kept 90 days** (Oct 11, 2026): `events_maintain()` rolls each UTC day into
  `events_daily` (events, browsers and users per event per league, with the `'all'` rollups)
  before deleting anything, so past 90 days the daily counts survive and the per-row detail
  does not. `player_opens_daily` is the same for player pages, both leagues (opens and browsers per
  player per day, the owner left out), written by the same daily run. The range cards stop at the line; "Since launch" (`admin_daily_trend`) is the one
  card that reads `events_daily`. **Every page load writes one `landed` row** (Nov 11, 2026,
  [`src/lib/landing.ts`](src/lib/landing.ts)): the referrer's host, `utm_source`, installed-app
  opens and the landing route, read by the Today and Sources cards. **Crawlers write nothing**:
  `silenced()` refuses a bot user agent, because Google's renderer was a new "browser" on every
  page it drew.
- **Client libs** ([`src/lib/`](src/lib)): `supabase` (anon client), `analytics`
  (→ `events` table), `analyticsAdmin` (owner-only reads of it), `push`, `notifications`,
  `adminUsers`, `feedback`, `userActive`, `usernames`, `units`.

---

## 3. Database (Supabase Postgres)

Tables grouped by domain. The pre-runner **baseline** schema is the legacy
[`scripts/*.sql`](scripts) files (`create_*`, `add_*`, `seed_*`), applied once by hand;
**new** schema changes go through the migration runner
([`scripts/migrations/`](scripts/migrations) + `npm run migrate`, see §10). Public reads go
through **RLS**; service-role actors bypass it to write.

The scouting hub's six tables (`scout_members`, `scout_access_log`, `scout_people`,
`scout_lines`, `scout_matches`, `scout_notes`) have RLS on and **no policies**: the browser reaches them only
through the `scout_*` definer RPCs, which check membership (or matcher access, for the matcher's
two) and log the read, and the owner's three `admin_scout_*` RPCs. `scout_matches` holds the
questions joining Japan's kanji-named players to romanized hub players, which the readers apply;
`scout_notes` holds members' shared notes on players, read and written only through
`scout_player`, `scout_note_add` and `scout_note_delete`. `scout_people` and `scout_lines` hold the sources other than the WPBL
(the World Cup, WBSC's Asian, Americas and European events, Venezuela's national events, and
Japan's Omyutech cups),
written by `npm run scouting-load` over `SUPABASE_DB_URL`; WPBL lines are
read from `wpbl_player_seasons` at call time, each labeled with the team that season's
`wpbl_batting_lines` / `wpbl_pitching_lines` name (never `wpbl_players.team_id`, the team today),
and a WPBL player with no stored country takes it from `wpbl_players.hometown`
(`scout_hometown_country()`). `scout_prospects` sends only the stat keys the table sums
(`scout_list_numbers()`) and each person's count of notes, never their text
([`docs/SCOUTING_HUB.md`](docs/SCOUTING_HUB.md)).

`roadmap_items` is the owner's priority list behind `/admin` → Roadmap
([`AdminRoadmap.tsx`](src/AdminRoadmap.tsx)): RLS `is_site_owner()` for every verb, written by
the browser with plain insert, update and delete, and never edge-cached.

```mermaid
flowchart TB
    subgraph WPBL["WPBL: mirror of the official feed (written by wpbl-ingest)"]
        t_teams["wpbl_teams"]
        t_players["wpbl_players"]
        t_games["wpbl_games<br/>(+ live_state jsonb)"]
        t_bat["wpbl_batting_lines"]
        t_pit["wpbl_pitching_lines"]
        t_field["wpbl_fielding_lines"]
        t_plays["wpbl_game_plays<br/>(play-by-play)"]
        t_track["wpbl_pitch_tracking<br/>(TrackMan; pitcher_id, batter_id, pitch_type generated from raw)<br/>+ wpbl_tracked_games, wpbl_tracking_pitchers, wpbl_tracking_batters, wpbl_tracking_highlights, wpbl_tracking_pitch_types<br/>(VIEWS: the Tracking board and Home's banner, grouped, keyed by season; fair balls only, from wpbl_batted_balls)<br/>+ wpbl_tracking_fills (batter and pitcher for unnamed pitches, laid into raw by a trigger)<br/>+ wpbl_pitch_type_fixes (Fastball/Undefined labels checked against movement, laid into raw by a trigger)<br/>+ wpbl_pitch_links (each pitch's play and place in its pitch sequence)<br/>+ wpbl_tracking_excluded (warmup throws; a trigger keeps them out of wpbl_pitch_links)"]
        t_batted["wpbl_batted_balls<br/>(TrackMan batted balls: distance, spray angle, hang time)"]
        t_runs["wpbl_ingest_runs<br/>(ingest health)"]
        t_pbpval["wpbl_pbp_validation_runs<br/>(scoring-check health)"]
        t_beats["cron_heartbeats<br/>(generic per-job health)"]
        t_alert["admin_alert_state<br/>(health-alert dedupe)"]
        t_rem["wpbl_game_reminders"]
        t_wsent["wpbl_game_start_sent"]
        t_vid["wpbl_videos<br/>(YouTube uploads; is_short from a probe or the length; title, description, length and views from the Data API; gone_at hides what YouTube no longer plays)"]
        t_vtag["wpbl_video_tags<br/>(each Short's game, play, players, team; whom each podcast episode, compilation and feature is about)"]
        t_vmark["wpbl_video_marks<br/>(each plate appearance's seconds on its game's video, a row a video;<br/>by hand, npm run video-marks; public, edge-cached)"]
        t_replay["wpbl_game_replays<br/>(a final's notes and odds for its replay, a row a game; by hand, npm run replays;<br/>a reader sees a row only once published_at is set)"]
        t_dnight["wpbl_draft_night<br/>(the draft's live switch, one row a season, from /admin → Draft; on, the edge holds wpbl_roster_moves 10 seconds and /wpbl/draft polls every 15)"]
        t_dalert["wpbl_draft_alert, wpbl_draft_alert_sent<br/>(the draft start push: what the owner asked for, what the job answered, who was told; no browser access but two owner functions)"]
        t_moves["wpbl_roster_moves<br/>(re-signings, trades, draft picks, signings and releases, from /admin → Rosters and → Draft, re-signings also from the Instagram watch, each with its source link)"]
        t_lawards["wpbl_league_award_winners<br/>(the league's own award winners, one row per award, picked from /admin → Awards; the awards and their reveal days are src/wpbl/leagueAwards.ts)"]
        t_npost["wpbl_note_posts<br/>(live notes posted to Bluesky, by key; owner-only, from /admin → Notes)"]
        t_hipost["wpbl_discord_highlight_posts<br/>(one post per reel)"]
        t_bpost["wpbl_discord_birthday_posts<br/>(one greeting per person per year)"]
        t_lineup["wpbl_lineup_history (VIEW)<br/>wpbl_pitching_usage (VIEW)"]
        t_art["wpbl_articles<br/>(Substack headlines; NO body text)"]
        t_recaplink["wpbl_recaps<br/>(This is Women's Baseball: LINKS only, one per game)"]
        t_site["wpbl_site_games<br/>(league WEBSITE calendar: postseason home/away, tickets)"]
        t_photo["wpbl_photos<br/>(Commons archive; approved-only reads)"]
        t_fanphoto["wpbl_fan_photos + wpbl_photo_subjects<br/>+ wpbl_photo_figures + wpbl_photo_categories<br/>+ wpbl_photo_contributors<br/>(fan photos tagged by subject; approved-only; contributors owner-only)"]
        t_gdet["wpbl_game_details<br/>(RetroWPBL: first pitch, length, crew, weather)"]
        t_retro["wpbl_retro_records + wpbl_retro_players + wpbl_retro_events<br/>(RetroWPBL event files as written, their ids to ours,<br/>and Chadwick's cwevent fields; service-only, never rendered)"]
        t_pdet["wpbl_play_details<br/>(per PA, RetroWPBL only: batted-ball type, location,<br/>pickoffs, runner going, automatic balls and strikes,<br/>the defense behind the pitcher, who threw to whom,<br/>throws and steals on their pitch,<br/>the scorers' own notes)"]
        t_trackwatch["wpbl_tracking_watch<br/>(TrackMan watermark, one row)"]
        t_runenv["wpbl_run_environment<br/>(priced wOBA/FIP weights, one row)"]
        t_pseasons["wpbl_player_seasons<br/>(every player's season totals + WAR, per year and slice)<br/>+ wpbl_player_season_stamp (VIEW: inputs' fingerprint)"]
        t_tseasons["wpbl_tracked_seasons<br/>(every player's and team's Tracked figures + percentiles, per year and slice)<br/>+ wpbl_tracked_inputs (marker kept by triggers)<br/>+ wpbl_tracked_season_stamp (VIEW, job only)<br/>+ wpbl_tracked_balls (every tracked ball in play: result, team, pitcher, distance, xBA, xSLG)"]
        t_board["wpbl_discord_board_state<br/>(the board's message id)"]
        t_wbsc["wbsc_world_cup_lines<br/>(World Cup lines per WPBL player; public reads, edge-cached)"]
        t_wbscp["wbsc_person_world_cups<br/>(every World Cup person's lines; service role and owner only)"]
        t_pool["wpbl_draft_pool_additions<br/>(2027 draft pool players with no WPBL row; public, edge-cached)"]
        t_plinks["wpbl_player_links<br/>(players' pages elsewhere, proposed and approved; owner-only, approved ones copied to `links` on the player's row)"]
        t_recap["wpbl_discord_recap_posts<br/>(posted box scores + hash)"]
        t_pround["wpbl_predict_rounds<br/>(Discord predictions: one per half-inning asked)"]
        t_ppick["wpbl_predict_picks<br/>(one pick per person per round)"]
        t_pwin["wpbl_predict_winners<br/>(one winner per game)"]
        t_corr["wpbl_play_corrections<br/>(OUR fixes, not the feed's)"]
        t_rev["wpbl_game_revisions<br/>(what the league changed after final; append-only)"]
        t_moves["wpbl_player_team_changes<br/>(trades the ingest spotted, and recorded trades)"]
        t_restock["wpbl_restock_watch<br/>(shortlist: shout about these)"]
        t_shopp["wpbl_shop_products<br/>+ wpbl_shop_variants<br/>(catalog snapshot)"]
        t_shopr["wpbl_shop_watch_runs<br/>(watcher health, per source)"]
        t_lots["wpbl_auction_lots<br/>(The Realest: memorabilia lot snapshot)"]
        t_ment["wpbl_mention_hits<br/>+ wpbl_mention_watch_runs<br/>(mention watcher queue + health)"]
        t_ig["wpbl_instagram_posts<br/>+ wpbl_instagram_watch_runs<br/>(league + team Instagram posts, re-signings and trades flagged)"]
        t_bsky["wpbl_bluesky_recap_posts + wpbl_bluesky_start_posts<br/>(finals and game-start reminders posted to Bluesky; no edit, so no hash)"]
        t_bshop["wpbl_bluesky_shop_items + wpbl_bluesky_shop_threads<br/>(shop drops and restocks queued by the watcher, posted as one thread per drop)"]
        t_awards["wpbl_award_votes<br/>(fan ballot + bracket pick'em; RPC-written, aggregate-read only)"]
    end

    subgraph MLB["MLB predictions / survivor / stats (written by GH Action scripts)"]
        m_boards["prediction_boards"]
        m_streaks["streak_leaders"]
        m_odds["playoff_odds"]
        m_surv["survivor_picks"]
        m_survs["survivor_stats"]
        m_mile["milestone_watch"]
        m_pay["team_payrolls"]
        m_contract["player_contracts"]
        m_gpred["game_predictions"]
        m_pstats["prediction_stats"]
        m_lines["mlb_games + mlb_batting_lines<br/>+ mlb_pitching_lines + mlb_players<br/>(every box-score line; view mlb_season_lines)"]
    end

    subgraph APP["App / users / notifications"]
        a_users["usernames"]
        a_feed["feedback"]
        a_events["events (analytics, 90 days raw)"]
        a_daily["events_daily + player_opens_daily<br/>(the record past 90 days)"]
        a_push["push_subscriptions"]
        a_sent["game_start_sent"]
        a_prefs["user_preferences<br/>(notification + section prefs)"]
        a_roles["user_roles<br/>(cosmetic capability grants; RPC-written)"]
    end

    t_teams --- t_players
    t_games --- t_bat & t_pit & t_field & t_plays & t_track & t_batted
    t_plays -.->|read-time overlay| t_corr
    t_games -.->|written by the nightly drift check, never rebuilt| t_rev
    t_players --- t_moves
```

Feed identity is reconciled by `api_id` (games) and fuzzy roster matching in the ingest
function, so our readable team slugs / player UUIDs stay stable across feed spelling
variants.

**Heights are ours, not the feed's.** `wpbl_players.height_in` (with `height_source` and
`height_grade`) is written by `npm run heights` (`scripts/set-wpbl-heights.mjs`) from
`scripts/wpbl-heights.json`, gathered by hand from team, federation and college rosters and the
Bullpen wiki, because the league's own height field is empty in both its stats API and its website.
The file is the whole truth: a player it drops goes back to no height. The player page prints it,
and it sizes each batter's strike zone.

**A player's feed id is not the player.** The league mints a NEW `player_id` when someone
changes team, flags both ACTIVE and links them with nothing, so `wpbl_players.api_ids` holds
every id a person has ever had (`api_id` is whichever is current) and the ingest matches on
any of them. `team_as_of` records the date of the newest box score that placed her on
`team_id`, which is what stops a re-read of an old game from undoing a trade, and every move
the ingest makes on its own is logged to `wpbl_player_team_changes`. A `traded` row in `wpbl_roster_moves` moves the player too (trigger `wpbl_apply_trade`): `team_id` goes to the receiving team and `team_as_of` to the announcement date, so no older box score can move them back, and the move is logged with reason `roster move`. Historical team is never
read off the roster row: box-score lines and plays each carry the team that game was played
for, and that is what the game logs and team pages use.

**Nor is a team's feed id the team.** The same rule applies one level up: the league mints a
new team id per context, so Boston is one id all regular season and a different one in the
postseason, both live in the feed at once. `wpbl_teams.api_ids` holds every id a team has held
(`api_id` stays the seed key) and the ingest matches on any of them, adopting and persisting an
unseen id whose feed name matches a team exactly. Before that column existed the ingest could
map neither postseason team and dropped all four bracket games for two days while reporting
`ok: true`, which is why the adoption path exists rather than a second hand-written mapping.

**`wpbl_play_corrections` is the one WPBL table the feed does not write.** It holds our own
fixes to the league's scoring and is applied as a read-time overlay, because `wpbl_game_plays`
is a mirror that `wpbl-ingest` deletes and reinserts wholesale on every pass, so an edit made
in place would vanish at the next cron tick. See
[`docs/PLAY_VALIDATION.md`](docs/PLAY_VALIDATION.md).

**`wpbl_game_revisions` is the one WPBL table nothing can rebuild.** It records what the league
changed about a game after it was stored final: the score, a named player's line, a rewritten
play. Written only by [`scripts/check-wpbl-drift.mjs`](scripts/check-wpbl-drift.mjs), in the one
moment both versions exist, which is between finding drift and repairing it. A repair re-ingests
the game, and `wpbl-ingest` deletes and reinserts, so a second later the old scoring is gone from
our tables and the feed serves only the current version. **A "resync" of this table would
therefore empty it silently**, which is why it is append-only, has one writer, and is read by
nothing derived. `kind` separates a real league re-score (the feed's `source_updated_at` moved)
from our own mirror being wrong (it did not), and only `'league'` rows are readable by the
browser, enforced in the RLS policy rather than in the query. It supplies the "what" for the
"when" that `wpbl_games.source_updated_at` already carries, and it starts on the day it shipped:
an empty answer means "no revision caught since then", never "never revised".

**`wpbl_award_votes` holds two features, and both write through a function.** It is "one
browser, one answer, per named question": the fan awards ballot
([`awards.ts`](src/wpbl/awards.ts)) and the postseason bracket pick'em
([`derive/seriesPicks.ts`](src/wpbl/derive/seriesPicks.ts), whose ids are `pickem:<season>:…`
and whose answers are `<team id>:<wins>-<losses>`). The questions live in code and never in
the table, which is what lets a new one ship without a migration; the ids are therefore
PERMANENT, since renaming one orphans every answer already stored under it.

**THE FAN AWARDS BALLOT IS OWNER-AND-COLLABORATOR AS IT STANDS, and the pick'em beside it is
open to everyone.** Both
write to this table, but only the pick'em is a feature fans have. The ballot renders behind
`useIsAdmin()` in two places, [`WpblHome.tsx`](src/wpbl/home/WpblHome.tsx) (which draws the MVP race card in
that slot for everyone else, so nothing on the page changes for a reader) and inside
[`FanVote.tsx`](src/wpbl/FanVote.tsx) itself (folded into `drawable`, so a hidden card also
fetches nothing and reports nothing). `/wpbl/awards` still answers 200 so the owner can open and
reload it, and is kept out of `sitemap.xml`, disallowed in `robots.txt` and marked `noindex` in
[`seo.ts`](src/seo.ts) so it reaches nobody else. **That gate is cosmetic**, the same as the one
on `/admin` and for the same reasons: the component and the shortlists are in the bundle either
way, and `wpbl_cast_award_vote` has always been callable by anyone. It hides the ballot; it does
not make it secret. `fanVoteGate.test.tsx` pins every branch, and four assertions in
`routes.test.ts` invert together on the day it opens.

**Since Sep 10, 2026 the gate is `useCanSeeFanAwards()` rather than `useIsAdmin()` directly**:
the owner, plus anyone holding the `collaborator` role. Ghost Baseboo is the first and the
reason, since the awards were his idea and the categories were picked with him. **Widening who
SEES it is not launching it**: the page is still out of `sitemap.xml`, disallowed in
`robots.txt` and `noindex`, and `routes.test.ts` now says so in as many words. The important
rule is that the two gates share one DEFINITION, not just one condition: they are deliberately
in two places, and the day one widens without the other, Home's outer gate hands the slot to a
card the inner gate then renders nothing into.

**`voter_key` is the signed-in user id, for both surfaces.** The pick'em got there first, on
Sep 8, 2026; the awards ballot followed on Sep 10, hours after opening to fans. Both publish
their tally back to the reader, and a key held in localStorage is minted fresh by a private
window and again by a cleared cache, so the number on screen was only ever as honest as the
least patient person looking at it. **The key is a required argument with no default** in all
four client functions ([`awardVotes.ts`](src/wpbl/awardVotes.ts)): it used to fall back to the
browser id, which meant a call site that forgot it wrote a vote under a key nobody would look
up again, silently, on the one table whose failure mode is looking exactly like a poll nobody
answered. Rows written under the old browser keys are still in the table and still counted;
they were cast by real people, and nothing distinguishes them but their shape.

It has **no select policy**, deliberately: raw rows would hand out every `voter_key`, and the
update policy is guarded by nothing except those keys being unguessable. All four of its
entry points are therefore security-definer functions: `wpbl_award_results`,
`wpbl_award_ballot`, `wpbl_cast_award_vote` and `wpbl_clear_award_vote` (there is no delete
policy either, so withdrawing an answer needs a function of its own). The writer is not decoration: a browser
`.upsert()` on this table is refused outright, for the reason in scripts/migrations/CLAUDE.md.

**`user_roles` says who is not the owner and not an ordinary reader either.** One row per
grant, `(user_id, role)`, with a `note` recording why. It exists because the owner is one
address that never changes (`ADMIN_EMAIL`, `is_site_owner()`) while a collaborator is a person
who arrives, and shipping a deploy to add one is not a workflow. **A role grants nothing on
its own**: it is read by the client to decide what to draw, exactly as `useIsAdmin()` is, and
every server-side check in this schema still asks `is_site_owner()`. A role that ever needs to
unlock a WRITE gets that check in the RLS policy for the write, never here. Select is own-rows
(a role is not a secret from the person holding it) plus the owner; writes go through
`admin_set_user_role`, so a signed-in reader cannot enumerate who the collaborators are.

**`wpbl_photos` is the one WPBL table whose rows are not public simply by existing.** Its
`select` policy is `using (approved)`, not `using (true)`, because the unreviewed Commons
backlog is the majority of the table and includes files that are correctly categorized on
Commons and still have no business on the site. `fetchWpblPhotos` deliberately does not
repeat the filter in the query, so nobody can mistake a client-side `.eq()` for the thing
keeping the backlog private. See [`docs/COMMONS_PHOTOS.md`](docs/COMMONS_PHOTOS.md).

**`wpbl_fan_photos` is the second, and its tag table follows it.** Same `using (approved)`
gate on the photo, and `wpbl_photo_subjects` gates its own `select` on the parent photo being
approved, so an unreviewed photo leaks neither its existence nor who curation thinks is in it.
`wpbl_photo_contributors` is owner-only with no public policy at all: the contact and permission
record never reach the browser, and only the public `credit` is denormalized onto the photo row
(RLS is row-level and cannot hide a column). `wpbl_photo_figures` and `wpbl_photo_categories` are public-read (they
supply the gallery's subject and category filters). This is fan photography of the current league, tagged by subject and
shown on player pages, and is NOT the Commons archive above. See
[`docs/FAN_PHOTOS.md`](docs/FAN_PHOTOS.md).

**The 2027 draft pool's additions** (`wpbl_draft_pool_additions`, migration 20261215213937): the
players the league names for the draft who never played a WPBL game. Not rows in `wpbl_players`,
which is the feed's roster; the client appends them to `fetchWpblAllPlayers` ([`api/pool.ts`](src/wpbl/api/pool.ts)),
so each gets a page at `/wpbl/players/<slug>`, a search hit and a row in the draft page's pool
(`DraftPool.tsx`), and the edge ([`shareEdge.ts`](src/wpbl/shareEdge.ts) `readRosterEdge`) and the sitemap resolve
them the same way. An addition whose name `wpbl_players` already holds is dropped (`poolOffRoster`),
so a drafted player's feed row takes over the page. Written by the Instagram watcher (`kind = 'pool'`)
and /admin → Rosters. A trigger copies the person's World Cup events into `world_cup` from
**`wbsc_person_world_cups`**, a private shelf of every World Cup person with no WPBL row, written by
`npm run wbsc -- --upload-people` (which re-copies every pool row in the same transaction). On a "no"
from WBSC, empty the shelf and null `world_cup` beside emptying `wbsc_world_cup_lines`.
The same trigger copies the row's regional national-team events (migration 20261215233620) into
`regional` from the scouting hub's `scout_lines` (sources `wbsc-americas`, `wbsc-asia`,
`wbsc-europe`) for `scout_person_id`, which an insert fills with the one hub person of that exact
name and /admin → Rosters sets by hand. The page reads only the copy (the National team section in
[`player/WorldCup.tsx`](src/wpbl/player/WorldCup.tsx)); `scripts/load-scouting.ts` re-copies every
pool row in its own transaction.

**`wbsc_regional_lines` is public** (migration 20261216003114): each WPBL player's regional
national-team events, the National team table on their page ([`player/WorldCup.tsx`](src/wpbl/player/WorldCup.tsx)).
A copy of the scouting hub's lines for the people it joined to a WPBL player
(`scout_people.wpbl_player_id`), rebuilt whole by `refresh_wbsc_regional_lines()`, which
`scripts/load-scouting.ts` calls in every load's transaction; the load then rewrites
`src/intl/wpblNationalTeams.json`, the bundle's list of who has rows and how many (as
`wpblWorldCups.json` is for the World Cup), to be committed. On the edge cache's list. On a "no"
from WBSC, empty it and purge the cache, beside nulling the pool rows' `regional`.

**`wbsc_world_cup_lines` is public** (migration 20261114045004; owner-only from Nov 2 to Nov 13,
2026). It is the World Cup table on WPBL player pages ([`player/WorldCup.tsx`](src/wpbl/player/WorldCup.tsx)),
WBSC's box scores summed per event, shown on implied permission (ROADMAP-WOMENS-BASEBALL.md,
"Permission"). On the edge cache's list, since every reader sees the same rows. Written by
`npm run wbsc -- --upload` over `SUPABASE_DB_URL` from the gitignored `archive/wbsc/international.json`,
the way migrations are applied, so no key a browser holds can write it. Its shape, without the
numbers, ships in the bundle as `src/intl/wpblWorldCups.json` so the page draws the table empty
before the read lands. On a "no" from WBSC: empty the table and purge the edge cache. See
[`docs/WBSC_INGEST.md`](docs/WBSC_INGEST.md).

**Public photo tagging rides beside it without touching that gate** (built Oct 20, 2026, migration
`20261020200000_public_photo_tagging.sql`). Since Nov 12, 2026 (`20261113080000`) a photo with a
credit and a photographer on file publishes itself on insert (trigger `wpbl_fan_photo_publish_credited`),
and the tag queue serves published photos only. `wpbl_fan_photos.open_for_tagging` is the owner's
per-photo switch; the queue is read through the definer function
`wpbl_photos_to_tag(p_key, p_limit, p_skip)`, which returns a narrow column list. Strangers write
through `wpbl_suggest_photo_tags` and `wpbl_report_photo` into `wpbl_photo_tag_suggestions` and
`wpbl_photo_reports`, which have an owner policy and none for anon, the same footing as the award
votes, so not a fourth write path. The limits key on a salted hash of the caller's address
(`wpbl_photo_tag_secret`, no policy at all) as well as the browser key, and `wpbl_photo_tag_blocks`
silently drops a blocked caller. `wpbl_merge_players` repoints the suggestions. None of it is on the
edge-cache list. See [`docs/PHOTO_TAGGING.md`](docs/PHOTO_TAGGING.md).

**R2 usage** (Nov 12, 2026): `r2_storage_snapshots` (one row per bucket per day: objects, bytes, the
month's Class A and B operations) and `r2_usage_alerts` (one row per free-tier allowance per month
already pushed), written by `r2-storage-watch` over `SUPABASE_DB_URL`, owner-read only. Fan uploads,
which need them, are planned in [`docs/FAN_UPLOADS.md`](docs/FAN_UPLOADS.md).

**Fan photo submissions** (Nov 13, 2026, `20261113170000`): `wpbl_photo_submissions` (a signed-in fan's
photo waiting in the private bucket; the fan reads their own rows, the owner all),
`wpbl_photo_upload_terms` (the exact permission wording by version, public) and
`wpbl_photo_upload_blocks` (owner-only). `wpbl_photo_contributors.user_id` links a fan's record.
The fan writes only through `wpbl_check_photo_submission` and `wpbl_submit_photo` (called by
`/api/fan-submission` on the fan's own token, the first write path) and
`wpbl_remove_my_photo_submission`; the owner through `wpbl_approve_photo_submission`,
`wpbl_reject_photo_submission` and `wpbl_block_photo_uploader`, each checking `is_site_owner()`.
See [`docs/FAN_UPLOADS.md`](docs/FAN_UPLOADS.md).

**WPBL NOW, the news desk** (Dec 6, 2026, `20261206074041`, `20261206074328`; tester preview):
`news_posts` (a story: Markdown body with @-mention tokens, `draft` / `review` / `published`),
`news_post_tags` (one row per player, team, game, move, trade, video or topic a story is about,
exactly one target column set), `news_topics` (the owner's fixed topic list, public),
`news_authors` (bylines) and `news_post_revisions` (append-only, every published version,
owner-read). **Readable only by the owner, testers and writers** (`news_can_read()`) until launch,
when the read policies become `status = 'published'`; none of it is on the edge-cache list. Writes
go through definer functions that check the caller (`news_save_post`, `news_set_status`,
`news_delete_post`, `news_save_my_author`): anyone with the `writer` role changes any post but
someone else's draft; publishing takes someone other than the author, or the owner. `wpbl_merge_players` repoints player tags.
Since Dec 16, 2026 (`20261216054125`): a player tag may name a draft pool addition
(`wpbl_draft_pool_additions.id`), so joining one to the feed's row must repoint its tags too;
`news_posts.sources` holds the links a story rests on (optional); and sending a story to review
wakes the photo-submissions workflow (`news_review_nudge`, the same sweep), whose sender pushes
the owner "N stories to review", with the bell's twin in `src/wpbl/notifications/newsReview.ts`.
Since Dec 20, 2026 (`20261220150000`): `news_reactions` (one row per reader, post and kind), RLS on
with no policies, so the browser never reads who reacted; counts through `news_reaction_counts` and
taps through `news_toggle_reaction` (signed in only), both gated on `news_can_read()`, so launch must
open them alongside the read policies.
Since Dec 23, 2026 (`20261223210000`), approval in Discord: `news_approvers` (site account to Discord
id, owner-managed), `news_review_log` (every decision, append-only; `posted_at` null is owed to the
channel), `news_review_cards` (the message each round was posted as, no policies) and
`news_posts.review_round`, which an edit in review moves on so an old card cannot approve new words.
`news_discord_decide()` (service role only) enforces "never the author"; the photo-submissions job
posts and closes the cards, and `functions/discord/wpbl` answers the taps.
Since Dec 25, 2026 (`20261225210000`): a changed transaction in review is a new round; `news_attach()`
lets a writer attach their own live story; `news_discord_take_down()` (service role only) returns a
live story to draft; `news_posts.edited_at` is when a live story's words last changed; and
`news_review_log` has no foreign key, so a deleted story keeps its lines.
Since Dec 26, 2026 (`20261226010000`): the `writer` role is the one WPBL NOW role (docs/NEWS_DESK.md,
"The role"). It approves, edits and takes down as well as writes; `news_approvers` only maps a Discord
account to a site account; and `news_save_post` / `news_set_status` take `p_seen`, the version the
change was made from, and refuse a stale one.
`news_settings.is_public` (`20261226200000`, off) opens all of it to everyone through `news_can_read()`;
the Pages Function reads it for `/wpbl/news/<slug>`, `/wpbl/news/feed.xml` and `/wpbl/news/sitemap.xml`.
Surfaces: `/wpbl/news`, `/wpbl/news/<slug>`, `/wpbl/news/desk`, player and team pages and Home's card for testers
([`src/wpbl/news/`](src/wpbl/news/)). See [`docs/NEWS_DESK.md`](docs/NEWS_DESK.md).

Comments (`20261226120000`, docs/NEWS_DESK.md "Comments"): `news_comments`, `news_comment_reports`,
`news_comment_blocks` and `news_comment_log` have RLS on and no policies; the browser goes through
`news_comments_for()` and the `news_comment_*` functions. `news_settings` holds the site-wide switch.
`discord_due_at` marks a comment whose Discord message is behind it; the photo-submissions job posts and
corrects them, woken by a trigger and by `news-comments-sweep` (pg_cron, every minute, idle when nothing
is due). A tap in Discord is `news_discord_comment()` (service role only).

**Reserved, unread column:** `user_preferences.wpbl_favorite_team_id` (text) exists in
production but nothing reads it, because the favorite-team feature it belongs to is parked on the
`wpbl-favorite-team` branch (see ROADMAP-WPBL.md, "Parked, with reasons"). It shipped
ahead of its feature only because it had already been applied when the work was parked, and
omitting the file made the migration runner report a missing-file warning on every machine.

---

## 4. WPBL ingest pipeline

The one automated write path into the WPBL tables.
[`supabase/functions/wpbl-ingest/index.ts`](supabase/functions/wpbl-ingest/index.ts),
scheduled by [`scripts/wpbl_cron.sql`](scripts/wpbl_cron.sql).

```mermaid
sequenceDiagram
    participant Cron as pg_cron (every 2 min)
    participant Net as pg_net + Vault
    participant Fn as wpbl-ingest (Edge Fn)
    participant Feed as WPBL Official Feed
    participant DB as Postgres (service role)
    participant App as Browser (WPBL section)

    Cron->>Net: fire job "wpbl-ingest-active"
    Net->>Fn: POST /functions/v1/wpbl-ingest {mode:"active"}<br/>Bearer = service-role key from Vault
    Fn->>Feed: GET schedule + boxscores for non-final games
    Feed-->>Fn: games, lines, fielding, plays, TrackMan
    Fn->>Fn: reconcile teams (api_id) + players (fuzzy match)
    Fn->>DB: upsert games / lines / plays / pitch_tracking (idempotent)
    Fn->>DB: record wpbl_ingest_runs (health)
    App->>DB: read via RLS (cached client-side; polls faster while live)
```

- **Modes:** `active` (default: only games not yet `final`), `all` (full backfill),
  `gameId` (one game), `force` (re-pull finals for corrections).
- **Idempotent** → safe to run every 2 minutes. A stored final is otherwise never re-read, so
  the only thing a finished game still costs is the **late-TrackMan backfill**: finals under 21
  days old with no tracking rows (read from `wpbl_tracked_games`, one row a game: the table itself is
  about 380 rows a game and passes PostgREST's 1000-row cap at three) get their box score re-fetched, because the league reconciles
  TrackMan in batches that land days after a game. That gate had no memory until Sep 4, 2026 and
  so re-asked every two minutes forever, which by then was ~24,000 requests a day to the league
  for data that had not existed for a month. `wpbl_games.tracking_checked_at` now records when
  we last looked, and the stamp rides the update the fetch was already making, so it is **once
  an hour per game**. Anything that widens the set of finals the pass touches has to reckon with
  the same arithmetic.
- **Two rule modules sit outside `index.ts`, and both of them DELETE rows**, which is why they
  are dependency-free and pinned from the app's own test runner rather than living in a file
  only Deno can load: [`names.ts`](supabase/functions/wpbl-ingest/names.ts) (is this the same
  person, and did she change team) and [`games.ts`](supabase/functions/wpbl-ingest/games.ts)
  (`bestTwin`: which copy of a duplicated game to keep; the feed publishes every game twice,
  once tagged Eastern and once Central, and the losing copy's row is deleted).
- **The feed contract**, [`feed-contract.ts`](supabase/functions/wpbl-ingest/feed-contract.ts)
  (valibot, mapped for Deno in the function's own `deno.json`), checks every `/games` row and box
  score. A break goes to `summary.errors` and the row is still ingested; any error makes the run
  `ok: false`, which `admin-health-alert` pages with the errors named. Pinned against the real
  2026 feed in `src/wpbl/__tests__/feedContract.test.ts`.
- **The transforms**, [`transform.ts`](supabase/functions/wpbl-ingest/transform.ts): every row the
  ingest makes from the feed (dates, status, the duplicate copies, the game row, a box score's
  lines and plays, TrackMan), with no database in it. `index.ts` keeps the roster resolver, the
  writes and what to fetch. Shared with `npm run rehearse`
  ([`scripts/rehearse-wpbl-feed.ts`](scripts/rehearse-wpbl-feed.ts)), which runs the live feed
  through it and diffs every row with `archive/`, writing nothing: the spring check that the feed
  still says what the ingest expects. Pinned in `src/wpbl/__tests__/ingestTransform.test.ts`.

---

## 5. Scheduled jobs

**Not scheduled, listed here so the workflow folder has no strangers:** `ci.yml` runs on every pull
request and every commit on `main` (type-check, lint, tests, build) and holds no secrets. Its `check`
job is required to merge into `main` (`.github/rulesets/`), and so is its `layout` job, which passes
only when every `layout` slice does: `layout 1/18` to `18/18` each run every `npm run sweep` pass over an eighteenth of the routes, and `layout extras` the passes that name their own,
against the dev server (the `changes` job runs `scripts/sweep-scope.mjs` over the changed files and narrows the
slices to one section, or to one that skips every step when no swept page can change), served from a recorded snapshot of the data
(`scripts/fixtures/layout-sweep/`, one file per read), and fails on any finding not already in
`scripts/fixtures/layout-sweep-baseline.json`, which is empty. The whole of it is in
[docs/CI.md](docs/CI.md).
`sweep-record.yml` (manual) records what that snapshot lacks onto a pull request's branch, and
`pr-sync.yml` runs after each pull request lands, merging `main` into every open pull request set to
auto-merge and commenting on any that conflict. Both push on `MAIN_BOT_DEPLOY_KEY` so the branch's
checks run, and neither job that holds it runs code from a branch.
`workflow-failure-alert.yml` runs on `workflow_run` and pages the owner when a scheduled run goes red:
it records a `workflow:<name>` row in `cron_heartbeats`, then runs `check-admin-health`. It must name
every scheduled workflow, and `workflowDeps.test.ts` fails CI otherwise. Every cron installs its few
packages through `.github/actions/script-deps`, which installs exactly that list at the lockfile
versions; the same test checks each list against the imports of the scripts the workflow runs.

### GitHub Actions (`.github/workflows/*.yml`): all times **UTC**, all also `workflow_dispatch`

**The MLB jobs are gated to the MLB calendar** (since Oct 2026). Each runs
[`scripts/mlb-job-due.mjs`](scripts/mlb-job-due.mjs) `games` or `regular` before installing
anything and skips the rest of the job outside its window, which is read from the league's own
`/seasons` calendar ([`shared/mlbSeason.js`](shared/mlbSeason.js), the same module the site's
season phase uses). **games**: the day before opening day to two days past the end of the
postseason. **regular**: opening day to two days past the last regular-season game, longer while a
makeup is still to be played. Fails open (a calendar it cannot read runs the job), and a manual
`workflow_dispatch` always runs. The `regular` boards leave their last row in place all winter as
the season's final word, and the site reads it that way rather than as stale.

| Workflow | Schedule (UTC) | Script(s) | Purpose |
|---|---|---|---|
| `daily-bots` | `0 14` + `30 15` (retry) | `update-payrolls`, `run-bots`, `run-survivor-bots` | Bot predictions + survivor picks before first pitch (gated: `games`); refresh payrolls (every day, since contracts move most in the winter) |
| `daily-reminders` | `0 16` | `send-reminders` | Push: nudge users to make their picks (gated: `games`) |
| `game-start-reminders` | `*/5 15-23,0-4 * 3-10` | `send-game-start` | Push: MLB game starting soon (active hours; gated: `games`) |
| `wpbl-game-start-reminders` | `*/10 15-23,0-2` (Mar-Oct) | `send-wpbl-game-start` | Push: WPBL game starting soon. Writes a `cron_heartbeats` row (failure-only: a run that errors pages the owner via `admin-health-alert`; its game-hours cadence rules out a staleness alarm) |
| `admin-health-alert` | `*/15 * * * *` | `check-admin-health` | Push the OWNER when a background pipeline breaks (failed/stalled ingest, the "unmapped team" ok:true-with-errors trap, the nightly scoring job failing or going missing, and a game from the last three days left never started, stuck live, or final with no box score however clean the runs look, and the same error screen drawn for three or more browsers on a production build in the last day), so a red state reaches them without opening `/admin`, the failure mode the Health group's amber chip could not escape on its own. What pages is decided in [`shared/adminHealth.js`](shared/adminHealth.js) (unit-tested); `admin_alert_state` dedupes so an outage pages once, not every run. Every page also goes to the ops Discord channel when `DISCORD_ALERTS_WEBHOOK_URL` is set, the second channel for the never-started (freshness) alarm and the rest. TrackMan "behind" and nightly findings are expected and never page. `--dry-run` / `--test` via `workflow_dispatch`. Subject to the same GitHub schedule throttling as the rest; add a `repository_dispatch` + pg_cron nudge if a faster guarantee is wanted |
| `wpbl-discord-board` | `*/15 14-23,0-3` (Mar-Oct) | `update-wpbl-discord-board` | Self-editing WPBL "next games" Discord message |
| `wpbl-discord-postseason` | `15 */3` (Sep-Oct) | `sync-wpbl-discord-postseason` | Reconcile the bracket's Discord watch-party events against the feed: name each for the teams that made the round, follow a rescheduled first pitch, and delete the games a clinched series will never play. Needs a bot token (scheduled events have no webhook path); a no-op when no bracket events exist |
| `wpbl-discord-recaps` | `0 18-23,0-4` (hourly, Mar-Oct) | `post-wpbl-discord-recaps` | Backstop + corrections for the Discord recaps `wpbl-ingest` posts (a final it missed; a box score revised afterwards) |
| `wpbl-youtube-sync` | `0,30 14-23,0-3` | `sync-wpbl-youtube`, `post-wpbl-discord-highlights` | Mirror WPBL YouTube uploads → `wpbl_videos` (the `/wpbl/watch` page, its card on Home and the recap, and each game's videos), then post any new game highlight reel (identified from the title by `classify()`) to the Discord highlights channel in the same pass. **Shorts** are identified by probing `youtube.com/shorts/<id>` (200 = Short, 303 to `/watch` = not) because no title reveals one; they are no longer posted to Discord (Nov 28, 2026), since the league puts each on Instagram and the Instagram watcher posts that. Each stream seeds itself the first time the job meets it, so adding one never floods the channel. **Two YouTube channels** feed the sync (`CHANNELS`): the league's and WPBL from Day 1 (fan condensed games, embedded with permission); the Discord step posts the league's only. Manual input `all_uploads` runs `--all`, paging every upload, for the first run after a channel is added; `reclassify` runs `--reclassify`, which re-runs the classifiers over every STORED row from its stored title (no YouTube call), for the first run after a classifier changes; `relink` runs `--relink`, re-tagging every upload. **Clip tags**: every run also re-tags the last 72 hours' uploads into `wpbl_video_tags` with [`scripts/wpbl-clip-tags.mjs`](scripts/wpbl-clip-tags.mjs), which matches the player and event a Short's title (or, when the title names nobody, its description) names against `wpbl_game_plays` (keyed `(game_id, sequence)`, never a play uuid). Every other upload that is not a game's own video (podcast episodes, compilations, features, press conferences) is tagged by the full names and the team in its title (`tagFeature`), which is what puts a player's podcast episode on their page. Four levels, stopping where the evidence does: `play`, `game`, `player`, `team`; a `manual` row, set by hand on `/admin` → Clips ([`AdminClips.tsx`](src/wpbl/AdminClips.tsx)), is never touched, and an empty manual row is how a clip is marked as from no game. Read by the Watch page's team filter and Players shelf, Game Center's clip row and play-by-play, and the player and team pages. **Gone**: the details step stamps `gone_at` on an upload the Data API stops returning or a stream a day past its start that never aired, and clears it if the video returns; the public read hides those rows (refused on a run where over a tenth go missing at once) |
| `wpbl-discord-birthdays` | `20 14` (daily) | `post-wpbl-discord-birthdays` | Post the day's roster birthdays to the Discord birthdays channel, and nothing at all on the days nobody has one |
| `wpbl-tracking-listen` | `20 18` + `20 21` (May-Oct), the backstop to `wpbl_nudge_tracking_listen` | `listen-wpbl-tracking` | Hold the league's LIVE SOCKET open through a game and write any TrackMan that arrives → `wpbl_pitch_tracking`. **Was the only path left to tracking** until Dec 8, 2026, when the league gave us a key for `/v1/games/{id}/activity` (`WPBL_API_KEY`, see the feed row in §8); kept as the live path, since the ingest only reads REST on its own passes. The boxscore no longer carries `tracking_activity` as a key at all, and the league's own client handles a `tracking_activity_updated` envelope on `wss://stats.womensprobaseballleague.com/v1/ws?channel=boxscore:<id>`. That socket only sends TrackMan to a client with the key (an `X-API-Key` connection header, `WPBL_API_KEY` in Actions secrets), found in the league's `/openapi.yaml` on Dec 8, 2026. Writes tracking and nothing else; box scores stay the ingest's. **Opened for every game by pg_cron**: `wpbl_nudge_tracking_listen` runs every 5 minutes and dispatches a run from 40 minutes before any game's first pitch, whatever its game type, and one run attaches to every game in its window, so a regular-season day with two games needs one run. Exits in seconds when no game is inside the window, says in as many words whether anything was published, and fails when the socket sent rows it could not write (the socket does not replay them) |
| `wpbl-site-calendar` | `0 */3` | `sync-wpbl-site-calendar` | Mirror the league's own WEBSITE calendar (`wp-json/wpbl/v1/calendar-events`, the one behind womensprobaseballleague.com/schedule/) → `wpbl_site_games`. **A different publication from the stats feed**, and the only source for a fixture that feed has not carried yet: it needs two teams on a row, so it held nothing for the postseason while the website had all eleven games with times, tickets and, for the semifinals, **which team bats last**. Upserts only, never deletes, so a short read costs nothing |
| `wpbl-recaps-sync` | `0 1-7,13` | `recaps-sync` | Mirror This is Women's Baseball's game recaps as LINKS → `wpbl_recaps` (the recap card on a finished game), resolving each headline to the game it is about. Hourly through the window their posts actually land in, since they file within an hour of the final and a once-a-day job would leave the game page bare for the evening a reader is most likely to be on it; the 13:00 run catches the one filed the following night. Upserts only ([`docs/RECAPS.md`](docs/RECAPS.md)). Writes a `cron_heartbeats` row (failure-only, like the game-start sender) |
| `wpbl-run-environment` | `17 * * * *` (hourly) | `run-environment` | Price the season's run environment once → `wpbl_run_environment`: the wOBA and FIP weights the Stats tab took from walking the whole play log in every reader's browser, by the same code ([`derive/runEnvironment.ts`](src/wpbl/derive/runEnvironment.ts)) over the same corrected plays. The row carries the number of regular-season finals it priced and the table's method (`RE_METHOD`, Dec 2026), and the browser uses it only when both match its own schedule and code and no game is live, falling back to the play log otherwise, so a lagging run costs speed, never a wrong number. A paged read that comes back short fails the run rather than pricing a partial season. Run by hand with `dry_run: false` after a play correction, which changes the plays without changing the count |
| `wpbl-player-seasons` | `37 * * * *` (hourly) backstop; `wpbl-player-seasons-nudge` dispatches it when its inputs change, and `wpbl-drift-check` after a repair | `player-seasons` | Total every player's season once → `wpbl_player_seasons`: the counting stats, RetroWPBL's batted balls, WAR and its parts, the leverage sums behind pLI and gmLI, the box-score position, each player's team for the season (`seasonClubs`, on the league row), each team's WAR (`teamWar` in [`derive/teamValue.ts`](src/wpbl/derive/teamValue.ts), on the league row since Dec 20, 2026, for the team page) and each year's wOBA/FIP weights that the Stats tab's Players, Leaders and Overall boards and the WPBL search answers otherwise built in every browser from every box-score line and the play log. Same code as the browser ([`derive/playerSeasons.ts`](src/wpbl/derive/playerSeasons.ts)) over the same inputs in the same order. **"Current" is a fingerprint of the inputs**, the view `wpbl_player_season_stamp` (md5 over the schedule columns the engines read, every line, every play, every correction, RetroWPBL's play details (since Dec 2, 2026), the roster's id/name/team/position): the job reads it BEFORE its inputs and writes it on every row, and a reader uses the rows only when the live stamp matches, so a change from any writer (ingest, drift repair, backfill, a hand correction) costs speed until the next run, never a wrong number. Skips the write when the stamp already matches (the offseason's run is one read) and while a game is live; a short paged read fails the run. Service role on Actions, `SUPABASE_DB_URL` by hand. **Then the tracked seasons** (`tracked-seasons`, [`compute-wpbl-tracked-seasons.ts`](scripts/compute-wpbl-tracked-seasons.ts)) → `wpbl_tracked_seasons`: each player's Tracked-board figures (exit velocity and its max, hard-hit, xBA, xSLG, xwOBA, Chase%, Z-Contact%, fastball velocity, max velocity, spin, Zone%, expected whiff rate; since Dec 13, 2026 the percentile panel's rows too (docs/SAVANT_PLAN.md): Barrel%, Sweet-spot%, Whiff%, K% and BB% off the box score, and extension, through `panelRates`, then xERA (Base Runs per expected out), pitching run value and its pitch groups, and WAR's batting, baserunning and fielding runs, which the job computes with `playerValueSeasons`; since Dec 13, 2026 the `fielding` role too: outfield chances, outs above average, Catch% and xCatch% against a catch model fit on every season's landing spots and hang times, unranked, and catchers' pop and exchange times on steals of second, ranked from 5 throws, all from [`derive/trackedFielding.ts`](src/wpbl/derive/trackedFielding.ts)) with rank and percentile against the board's own gates (and, from half a gate up to it, a `provisional` percentile for the panel's faded bar; version 8), for the player page's percentile panel and the Players table's Tracked view (Hitting, Pitching and Fielding), and each hitter's season by pitch group (`splits`), for the player page's Tracked and By pitch type blocks, and since Dec 15, 2026 each pitcher's pitch types (`arsenal`: count, usage, velocity, spin, break, xWhiff% and Whiff% by the feed's type, as the Tracked board's pitch-type table draws them), for the search box's "Sato slider spin" and "fastest curveball", and since Dec 19, 2026 each qualifying hitter's zone maps (`zones`: Hard-hit%, exit velocity and Swing% on a 16 by 17 grid over the plate, pulled toward the league for batters on the same side, from [`derive/zoneMap.ts`](src/wpbl/derive/zoneMap.ts)), for the player page's Strike zone chart. With them, each team's figures as `team_hitting` and `team_pitching` rows (`player_id` is the team's id; `trackedTeamRows`), for the Teams table's Tracked view and the search box's team answers. And since Dec 13, 2026 every tracked fair ball in play → `wpbl_tracked_balls` ([`derive/trackedBalls.ts`](src/wpbl/derive/trackedBalls.ts)): its play's result, whether the batter was put out, the batter's team on the box-score line, the pitcher and the team in the field (since Dec 15, 2026), exit speed, launch, distance, and its xBA and xSLG from the same contact-model fit with its own training index skipped (a barrel is xBA .500 and xSLG 1.500), written in the same transaction under the same stamp, marker and version, for the play-by-play's xBA, a recap's hardest-hit and unluckiest outs, and the search box's ball records (longest and hardest-hit, home runs, and from the pitcher's side). The board's own code ([`derive/trackedSeason.ts`](src/wpbl/derive/trackedSeason.ts)) over the app's own reads (so it needs `VITE_SUPABASE_*` too). **"Current" is a marker the database keeps**: triggers on every input table (games, lines, plays, corrections, play details, players, pitch tracking, pitch links, run environment, and since Dec 13, 2026 TrackMan's /hits rows in `wpbl_batted_balls`) set `wpbl_tracked_inputs.changed_at` on an insert, a delete or an update that changed the row; each stored row carries the marker as the job read it first (`inputs_at`), and a reader shows rows only while that is at or past the live marker. A one-row read, where the fingerprint behind it (`wpbl_tracked_season_stamp`, 600 ms) is the job's alone: when it still matches, the job only moves `inputs_at` forward |
| `wpbl-tracking-watch` | `30 8,20` (twice daily) | `watch-wpbl-tracking` | Notice when the league resumes publishing TrackMan data → `wpbl_tracking_watch`, and say so in the admin Discord. Replaced a Home teaser card that hid itself when the feed fell behind. Two checks: our own tables, and (with `WPBL_API_KEY`) the league's `/activity` route for every untracked final, since the ingest stops reopening a final for TrackMan after 21 days and an offseason batch would otherwise reach nobody. The second alerts when `upstream_ready_games` grows and names the forced re-ingest that pulls the games in; a refused key fails the run |
| `wpbl-news-watch` | `20 */3` (year-round) backstop; `wpbl-news-watch-nudge` dispatches it every 3 hours | `watch-wpbl-news` | Report anything the league publishes, from every source we can read: the stats feed (seasons, teams, games), the league WordPress site (`wp-json/wp/v2`: posts, pages, transactions, teams, venues, game pages, promos, partners, videos, and each player record's `player_status`, team and headshot), the website calendar, the league's YouTube uploads (from `wpbl_videos`) and Google News. Compares each with `wpbl_news_watch` (one row per seen item) and `wpbl_news_watch_sources` (per-source read health). **Loud**, a push to the owner plus Discord: a new feed season, team or game, a new league team or venue record, or a calendar game past 2026 (`LOUD_SOURCES` in [`shared/newsWatch.js`](shared/newsWatch.js)). Everything else is a quiet digest in the ops channel. A player field in a shape we do not know fails its source rather than reading as empty; a re-signing edits neither status nor team (none of November 2026's 37 did). A changed headshot's line names the `npm run portraits` command that imports it. A source's first good read seeds silently; one failing 8 runs in a row turns the run red. Sends before it records, so a crash repeats a report rather than losing one. Heartbeat `wpbl-news-watch` (12h). Modes via `workflow_dispatch`: status, dry-run, reseed, test |
| `wpbl-draft-start-notify` | none: the owner's button in /admin → Draft (`wpbl_draft_alert_send`) | `notify-draft-start` | One push a season saying the draft has started, to readers with `user_preferences.notify_wpbl_draft` (the button on `/wpbl/draft` and Settings), or to the owner alone as a rehearsal. The request and the job's answer are in `wpbl_draft_alert`; `wpbl_draft_alert_sent` holds who was told, so a retry reaches only the rest |
| `photo-submissions-notify` | none: woken by the database | `notify-photo-submissions` | Push the owner when fans submit photos (one line for the queue, replaced each time) and a fan when the owner decides (one push per run for all their decisions). `wpbl_photo_submission_nudge` (a trigger on `wpbl_photo_submissions`) wakes it through `wpbl_dispatch_workflow`; the pg_cron job `photo-submissions-sweep` (`*/10`) wakes it again while `owner_notified_at` or `fan_notified_at` is still owed. The bell shows both from the table (`src/wpbl/notifications/photoSubmissions.ts`). Heartbeat `wpbl-photo-submissions` (failure-only). See [`docs/FAN_UPLOADS.md`](docs/FAN_UPLOADS.md) |
| `requests-check` | `41 10` (year-round) | `check-requests` | Count the requests each kind of page on the live site makes, against the 250 or so at which Google stops reading a page. Holds no key. See `docs/LOADING.md`, "Requests per page" |
| `r2-storage-watch` | `17 11` (year-round) | `watch-r2-storage` | Read every R2 bucket's size, object count and the month's Class A and B operations from Cloudflare's GraphQL analytics (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ANALYTICS_TOKEN`, Account Analytics Read only) into `r2_storage_snapshots` (one row per bucket per day, owner-only, shown in `/admin` → Photos → Storage). Pushes the owner once per allowance per month at 80% of the free tier (`r2_usage_alerts`; math in [`shared/r2Usage.js`](shared/r2Usage.js)). Ends green with a warning while the Cloudflare secrets are unset. Heartbeat `r2-storage-watch` (36h). See [`docs/FAN_UPLOADS.md`](docs/FAN_UPLOADS.md) |
| `wpbl-retro-sync` | `0 10` (daily) | `retro-sync` | Pull the per-game facts the league feed does not publish from RetroWPBL's event files → `wpbl_game_details` (first pitch, length of game, umpiring crew, weather), shown under the Game Center scoreboard. Since Dec 1, 2026 it builds Chadwick 0.11.0 from the pinned release (hash-checked) and runs its `cwevent` over every file → `wpbl_retro_events`, failing the run if any game comes back with fewer events than plays; then `resolve-wpbl-retro` lays RetroWPBL's account of every plate appearance over the league's → `wpbl_play_corrections` (source `retrowpbl`, rows it owns and rewrites) and `wpbl_play_details`. Pairs PAs half-inning by half-inning and skips any half that does not pair; keeps ours where RetroWPBL's pitch sequence cannot have happened; rewrites runner wording only where RetroWPBL's own bases do not contradict themselves; never touches a `video` or `derived` correction. It also stores every record of every matched game → `wpbl_retro_records` (replaced whole per game, in one transaction) and matches their player ids to ours → `wpbl_retro_players`, against each game's box-score lines for that team (same name, else the only one with that surname; every game must agree, and a `manual` row is never overwritten). Reads the postseason folder too, listed through GitHub's API rather than named, so a season's rounds are whatever upstream has. Matches games on (date, home team); an unmatched game is counted and skipped, never guessed at. The source is hand-transcribed and runs several games behind, so a missing row means "not written up yet" and coverage is reported rather than warned about |
| `wpbl-play-gap-fill` | `30 10` (daily) | `fill-play-gaps` | Fill the plays the league published EMPTY from RetroWPBL's transcription of the same game → `wpbl_play_corrections`, never the mirror. The Aug 20 NY at BOS game is why it exists: 14 rows carrying a pitcher and a pitch sequence with no batter, no event and no narrative, New York's whole sixth and seventh among them, and the drift checker says our copy matches the feed exactly, so there was nothing to re-ingest. **Two things only.** A row the league published empty, and a row whose batter its own box score rules out: Aug 27 has two plate appearances under Ayami Sato, whose line in the same box score is 0 for 0 with no walk and no strikeout, while Mo'ne Davis has the at-bats and no plays. That is an internal contradiction rather than a second opinion, so it is settled here; a disagreement between two players who both batted is left alone and reported, which is the retro stats check's job and its answer is a person. The name fix identifies the play by its event type and by the replacement being absent from the whole game log, never by position, since our log carries substitution rows theirs folds away. Alignment is gated on the half-inning holding the same number of plays AND every row we already have naming their batter at the same index, which is a free checksum; a half-inning failing either is skipped. Insert-only, so a correction written by hand always outranks it. Runs between the retro sync at 10:00 and the stats check at 11:00 |
| `wpbl-commons-sync` | `0 9 * * 0` (weekly, Sun) | `sync-wpbl-commons` | Mirror freely licensed women's baseball photography from Wikimedia Commons → `wpbl_photos` (the "From the archive" category of the `/wpbl/photos` gallery). Writes to a review queue: rows land `approved = false` and nothing renders until a human publishes them ([`docs/COMMONS_PHOTOS.md`](docs/COMMONS_PHOTOS.md)) |
| `resolve-survivor` | `30 6` | `resolve-survivor` | Grade survivor picks overnight (gated: `games`) |
| `update-playoff-odds` | `20 6` | `simulate-playoff-odds` | Monte-Carlo playoff odds (gated: `regular`) |
| `mlb-lines` | `0 10` | `sync-mlb-lines` | Every finished MLB game's box-score lines → `mlb_games`, `mlb_batting_lines`, `mlb_pitching_lines`, `mlb_players` (gated: `games`), for the Bests and Find boards on `/mlb/bests` and `/mlb/find`. Reads finals not yet stored plus the last three days again, so the scorer's changes land; manual input `all` re-reads the season. **Final means `codedGameState` F**: a postponed game also says `abstractGameState: "Final"`, and its makeup reuses the gamePk. Lines are replaced per game inside a transaction, 25 games to one, and nothing else is ever deleted. The browser reads the season as ONE row of the `mlb_season_lines` view (column names plus arrays, about 600 KB gzipped, edge-cached `slow`), because the plain tables are 71 pages and 12 MB of JSON; WPBL's engines in `src/league/` run over it unchanged. Playoff rounds are written `counts_in_standings = false`, the definitive signal, since one-letter round codes cannot be matched by pattern. Pitching lines carry `gs` and `decision` (W, L, S or H, null for none), the same columns as WPBL's, from the box score's `gamesStarted`, `wins`, `losses`, `saves` and `holds`. Backfill another season with `node --env-file=.env scripts/sync-mlb-lines.mjs --season <year> --all` and lower `MLB_LINES_FIRST_SEASON`. **Closed seasons are not in Postgres** (Nov 8, 2026): every season up to `MLB_LINES_FROZEN_THROUGH` (`shared/mlbLinesArchive.js`) is that same view row frozen as a file on R2 at `photos.sportydolphin.fun/mlb/lines/v1/<season>.json`, read by the browser directly, and the sync refuses a frozen season without `--unfreeze`. Freeze a finished season with `npm run freeze-mlb-lines`; see [`docs/MLB_LINES_ARCHIVE.md`](docs/MLB_LINES_ARCHIVE.md) |
| `update-streaks` | `0 6` + `0 23` + `0 3` (in-season) | `update-streaks` | Streak leaderboards (gated: `regular`) |
| `update-milestones` | `0 7` | `update-milestones` | Milestone watch (gated: `regular`) |
| `update-prediction-boards` | `30 7` | `update-prediction-boards` | Prediction leaderboards (gated: `games`) |
| `pull-feature-requests` | manual only | `pull-tasks` | Google Tasks → `docs/feature-requests.md`. Schedule removed Sep 27, 2026, when the task list stopped being kept |
| `build-sitemap` | `40 6` | `sitemap`, `ask-previews` | Rebuild `public/sitemap.xml` from the roster (one URL per player) and `public/wpbl-ask.json` (the indexed answer pages' top three), and commit **only if either changed**: a push to main is a deploy, so an unconditional rewrite would ship one a day for nothing |
| `wpbl-restock-watch` | `*/10 * * * *` | `watch-wpbl-restock` | Two sources. **Shopify store, every run:** mirror the catalog and announce new merch + restocks, quiet batched feed to the shop channel, loud `@everyone` for the shortlist **and for new merch** (a drop cannot be shortlisted: a shortlist names a handle, and a handle only exists for something that already does, which is why the eight team jerseys of Sep 7, 2026 reached nobody's phone). **Bluesky:** new products that can be bought and every restock (one size of one item at most once in 24 hours) are queued in `wpbl_bluesky_shop_items`; on a run where the queue holds anything, a second job calls `wpbl-bluesky-shop`. **The Realest, hourly:** mirror the league's memorabilia lots and announce new ones, quietly, in the same shop channel. There are no restocks there because every lot is one of one. The hourly gate is in the script (a check against the last attempt in `wpbl_shop_watch_runs`), not in the cron, because GitHub's schedule slips and two cron lines would collide on the hour. Notifies only, never buys and never bids (see [`docs/DISCORD.md`](docs/DISCORD.md)) |
| `wpbl-bluesky-recaps` | `repository_dispatch` (`wpbl-final`), + `*/15` (Mar-Oct) as backstop | `post-wpbl-bluesky-recaps` | Post a finished WPBL game to our own Bluesky timeline: the recap as text, the box score as a rendered image (Bluesky has no monospace, so the Discord table cannot be reused). Bluesky posts cannot be EDITED, so unlike the Discord recap nothing is ever re-sent: a game is published only once the LEAGUE's own `source_updated_at` on it is 45 minutes old, so corrections land first. That basis matters: it used to be measured from when this job first saw the game, which needed two runs to publish anything and, against GitHub's real cadence, made a 45-minute window a 5-to-12-hour one. The database now triggers it (`wpbl-bluesky-nudge`, pg_cron table below). Never backfills |
| `wpbl-bluesky-game-start` | `repository_dispatch` (`wpbl-bluesky-game-start`), + `*/15` (Mar-Oct) as backstop | `post-wpbl-bluesky-game-start` | Post a "starting soon" reminder for a WPBL game to our own Bluesky timeline: text only, no card. The pre-game twin of the recap poster, with the window pointing the opposite way: it publishes only while a game is still `scheduled` and its first pitch is inside a short window ahead, and never once it has started, because a permanent "first pitch soon" over a game already underway cannot be edited away. Carries the league's own wall-clock start (via `applyLeagueStartTimes`), not a countdown, since the post outlives the minute it was written; adds the round and series line in the postseason. No seed and no backfill: only games about to start are ever eligible. The database triggers it (`wpbl-bluesky-start-nudge`, pg_cron table below) |
| `wpbl-bluesky-shop` | `workflow_call` from `wpbl-restock-watch`, only when the queue holds something | `post-wpbl-bluesky-shop` | Post WPBL shop drops and restocks to the shop's own Bluesky account (`BLUESKY_SHOP_*`), one thread per drop: a root post naming every item (whole titles, or shortened by type until all fit; a batch too big for one post becomes numbered threads), jerseys first, up to four photos and the shop link, then one reply per item with its link card and the sizes that came back. New products wait until nothing has joined them for 20 minutes, because drops land over several watcher runs and a post cannot be edited; restocks post at once. Re-reads stock first and closes an item whose returned sizes sold out again, or one queued over 12 hours ago, unposted. A crash mid-thread resumes the replies from `wpbl_bluesky_shop_threads` rather than reposting. `WPBL_BLUESKY_SHOP=off` (repo variable) stops the queueing |
| `wpbl-player-links` | `23 11` | `player-links` | Propose each player's outside links from the league website's `wpbl_player` records, and the Bullpen pages in `scripts/wpbl-heights.json` → `wpbl_player_links`. Nothing is public until the owner approves it on /admin → Rosters; a trigger then copies it to `links` on `wpbl_players` or `wpbl_draft_pool_additions`. Fails when the league's fields change shape or half the accounts vanish |
| `wpbl-instagram-watch` | `7 * * * *` backstop; `wpbl-instagram-watch-nudge` dispatches it every 15 min | `watch-wpbl-instagram` | Read the league's Instagram and the four teams' through Meta's Business Discovery API, store every post in `wpbl_instagram_posts`, and send each **re-signing** (re-signing wording plus a rostered player's full name, Banana Ball refused) to Discord once, **writing it into `wpbl_roster_moves`** (Home's rosters card and the rosters page) when the player is on the posting team's 2026 list, inside the window, not yet recorded and under the ten; anything refused is announced with the reason for /admin. **Inside the re-signing window** it also sends Discord, once per post (`flagged_at`), every post it did not record that might be one (`needsReview`: a rostered player's name, nickname or surname, any return wording, 2027, or a caption under 60 characters), for the owner to record from /admin. **League award reveals** (`kind = 'award'`, wpbl_official only: one sentence naming a `LEAGUE_AWARDS` title and exactly one player) write the winner into `wpbl_league_award_winners` with the team from the 2026 rosters, within a month of the award's reveal day and never over a winner already picked from /admin, then go to Discord once; anything refused goes with the reason. **Draft pool additions** (`kind = 'pool'`, wpbl_official only: draft pool wording and the name just before "has joined" or "is eligible", never a 2026 player) write a `wpbl_draft_pool_additions` row, linked to the one World Cup person in `wbsc_person_world_cups` with that name (none when two share it), then go to Discord once. Each newly recorded re-signing is also pushed to readers with `user_preferences.notify_wpbl_resigns` (Settings, WPBL, Roster moves). **Trade posts** (`kind = 'trade'`) are never recorded: each trade goes to Discord once for the owner to record from /admin, and every recorded trade row with no `pushed_at` is pushed to the same readers, one push per `trade_id`, then stamped. /admin saves a trade's rows in one insert, so a run never sees half a trade; rows added later to a trade already pushed (a correction) are stamped without a push. The teams post re-signings themselves, so all five accounts are read. **Highlights channel**: every new post from all five accounts (photos, carousels, reels; not merch) goes to the Discord highlights channel once (`discord_posted_at`, `DISCORD_HIGHLIGHTS_WEBHOOK_URL`). It replaced the YouTube Shorts stream, which the league duplicates on Instagram. Needs `META_ACCESS_TOKEN` (a user token from the "wpbl watcher" Meta app with `instagram_basic`, `instagram_manage_insights`, `pages_read_engagement`, `pages_show_list`) whose data access lapses 90 days after approval; the job warns a week ahead |
| `wpbl-mention-watch` | `17 * * * *` (year-round) backstop; `wpbl-mention-watch-nudge` dispatches it hourly | `watch-wpbl-mentions` | Search Reddit posts, Reddit comments (search does not index them, and the question is usually a reply in somebody else's game thread) and Bluesky for people asking where to follow a WPBL game, and digest the threads worth answering into a private Discord channel. **Site mentions only since Sep 27, 2026** (`LEAGUE_LEADS = false`): only posts naming sportydolphin are reported. **Finds threads, never replies to them**: the only place it posts is our own webhook. Facebook is absent because no permitted automated path to group content exists (see [`docs/DISCORD.md`](docs/DISCORD.md)) |
| `wpbl-pbp-validation` | `0 8` | `validate-wpbl-pbp` | Check the league's play-by-play against the rules of baseball; records health to `wpbl_pbp_validation_runs`. **Never fails on findings** (see [`docs/PLAY_VALIDATION.md`](docs/PLAY_VALIDATION.md)). Its last step, `npm run event-audit`, counts our play-log readings against the box score and **does fail on a gap not in `scripts/wpbl-event-baseline.json`** (PLAY_VALIDATION §2b) |
| `wpbl-search-answers` | `40 8` | `check-search-answers` | Types questions into the live search box and checks each answer row against the page it opens (ranking board, Find summary, player card, box score). **Fails on a figure that disagrees**; an unreadable row only prints. Needs no secrets: it reads the public site |
| `search-speed` | `20 9` | `layout-sweep.mjs --search-speed` | The search box's speed budget on `main` in Chrome, Firefox and WebKit, against a production build and the sweep's fixtures (no secrets). **Fails on a key over budget on both of its two tries**, the timing a pull request only reports since Dec 4, 2026 (`--timing-advisory` in `ci.yml`, docs/CI.md "Search speed"); `workflow-failure-alert` pages the owner |
| `wpbl-drift-check` | `30 7` | `check-drift` | Re-read every completed game from the league feed and compare it with the mirror, then re-ingest whatever moved (`{ gameId }` per game, never `force`). Exists because `wpbl-ingest` stops re-reading a game once it is stored final: the only gate that reopens one is the late-TrackMan backfill, so corrections have been arriving as a side effect of the league's tracking being stalled, and never at all past 21 days. **Fails only when a repair did not reconcile the two**, which is the one case needing a person. Runs half an hour ahead of the validator so that one reads corrected data. **Also writes `wpbl_game_revisions`**, by name, BEFORE repairing: the repair destroys the old scoring, so this is the only moment a changelog can be written at all. Writes a `cron_heartbeats` row at the end of each run (ok even when drift is found: that is the job working), so `admin-health-alert` pages the owner if this nightly job goes silent. **Also catches late TrackMan** (Dec 8, 2026): with `WPBL_API_KEY` it reads every completed game's `/activity` and `/hits` and re-ingests any game whose pitch event or batted-ball ids we do not all hold, at any age, where the ingest's own backfill stops at 21 days and at the first row. That repair writes no revision and does not retotal player seasons; a key the league refuses fails the run. Feed reads back off on 429 (the league throttles a few hundred requests in a few minutes) and a read that still fails is counted, never read as "In sync". After a run that repaired a game it dispatches `wpbl-player-seasons` (with the workflow's own token, `actions: write`), since the repair left every stored player season behind. **Then checks TrackMan's fastball labels against movement** (`fix-wpbl-pitch-types.mjs` → `wpbl_pitch_type_fixes`), rewriting a pitch only when its fix changed, **and ties tracked pitches to the play log** (`link-wpbl-pitches.mjs` → `wpbl_pitch_links`), whatever the check found, rewriting a game only when its links changed |
| `wpbl-retro-stats-check` | `0 11` | `check-retro` | Derive per-batter PA/AB/H/2B/3B/HR/BB/SO/HBP from RetroWPBL's hand-written Retrosheet files and diff them against our box-score lines. **The only check here not downstream of the league feed**: the drift checker compares our mirror with the league's API and the play-by-play validator tests that API against the rules of baseball, so neither can see an error the LEAGUE made. Baselined like the validator (two people watching one game always disagree about something) and warns (yellow, not red) on anything NEW, so that red means a crash, which pages. Runs an hour after the retro sync so a game transcribed overnight is in place. Writes nothing, ever: its output is a disagreement for a person. Reads the postseason too since Dec 1, 2026 |
| `db-backup` | `41 9` | `backup` | Dump `public`, `auth`, `storage` and `cron.job`, encrypt to `scripts/backup/public-key.asc`, keep as a 90-day artifact, then restore into a scratch Postgres and compare every table's row count with live. The copy that does not depend on Supabase. See [`docs/BACKUPS.md`](docs/BACKUPS.md) |
| `wpbl-archive` | `0 22 * * 0` (weekly, Sun) | `archive` | Write the league's public record to `archive/` (one `wpbl-<year>/` per season, plus `wpbl/` for the teams, players and links) and commit it **only when the data changed**, so a quiet week costs no deploy. Reads through the ANON key on purpose: the files go in git, so the export must be incapable of holding anything that was not already public, and RLS is what enforces that. **Not a database backup** (no auth, analytics, feedback, push or predictions): it exists because on Sep 22 the feed goes quiet and the mirror stops being a cache of someone else's data and becomes the only copy of the inaugural season we control. Fails rather than writing a partial file if any table reads short of the server's own row count. See [`archive/README.md`](archive/README.md) |
| `wpbl-postseason-check` | `40 */6` (Sep + Oct only) | `check-postseason` | Compare the league's published postseason dates against the feed's own `game_type` / `counts_in_standings`, and **fail loudly** when they disagree. The exact opposite policy to the row above, deliberately: that one reports dozens of known findings nightly and a red X would be noise, this one has nothing to say on any ordinary day and goes red once, on the day `countsInStandings` needs widening. Until then every season total on the site is silently folding the postseason in. The date is allowed to raise the alarm and never to decide what counts: a rained-out regular-season game made up on Sep 8 must not vanish from the standings |
| `wpbl-roster-fork-check` | `15 8,20` | `check-roster-forks` | Fail when one team carries two players with the same SURNAME, which is almost always one player the ingest has split in two. Same loud-failure policy as the row above and the same reason for it: across the 118 players there are six shared surnames and every pair is split across two teams, so the expected output is nothing and a red X IS the signal. Written the day the league published Claire O'Sullivan as **Catherine** in a postseason box score under a freshly minted feed id: the `(club, name)` fallback matched nobody, a second player row was inserted, her game went under it, and a READER caught it. **The fix is never a looser name matcher** (`matchFeedName` already takes a prefix or one edit per half of a name, and Catherine/Claire are four apart; matching on surname alone would silently weld two real teammates into one person). It prints how many games each row has, when each was created, and whether the two have ever shared a box score, which a split player never can; a person then runs `wpbl_merge_players(keep, dupe)` or adds the pair to `KNOWN_PAIRS` |

**The three game-dependent WPBL jobs carry a `3-10` season window**, matching the MLB ones.
The 2026 feed runs Aug 1 to Sep 22, postseason included, and then goes quiet until spring, and without a window they
spend the winter waking a runner ~139 times a day to find no game, which buries real failures
in noise. The window is wider than the season we know about on purpose: 2026 was the inaugural
year, and a window that clips a real 2027 season would fail silently. `wpbl-youtube-sync` is
deliberately NOT gated: the channel keeps posting out of season, and the Watch page
would stop updating all winter. Every one of them has `workflow_dispatch` for an off-season run.

> Ordering is intentional (see each workflow's header comment): bots/survivor pick *before*
> first pitch (14:00); grading + boards run overnight after west-coast finals (06:00–07:30).

### pg_cron (in-database): [`scripts/wpbl_cron.sql`](scripts/wpbl_cron.sql)

| Job | Schedule | Action |
|---|---|---|
| `wpbl-ingest-active` | `*/2 * * * *` | `pg_net` POST → `wpbl-ingest` `{mode:"active"}` (key from Vault), **only when `wpbl_ingest_due()`**: every tick within `[-2, +3]` Central days of a game (feed or site calendar) or while a game reads live, otherwise the :00 tick of 00/06/12/18 UTC. The floor keeps reading `/games` all winter, so a newly published season reopens the two-minute cadence with nobody touching anything; `admin-health-alert` relaxes its ingest staleness window to 7h on the same test |
| `wpbl-shop-watch-nudge` | `*/10 * * * *` | `wpbl_nudge_shop_watch()` → GitHub `repository_dispatch` `{event_type:"wpbl-shop-watch"}`. The shop watcher asks for 144 runs a day and **GitHub gave it 7.1** (measured Sep 7, 2026 over 60 runs / 203 hours: median gap 3h23m, worst 7h46m, never within an hour of its `*/10`), which for a store where a restock can sell out inside an hour is close to not running |
| `wpbl-game-start-nudge` | `*/5 * * * *` | `wpbl_nudge_game_start()` → `{event_type:"wpbl-game-start"}`, when a scheduled game's first pitch is between 5 minutes ago and 2 hours away. Wide enough for any reader's `lead_min`; the sender re-checks each one, so this only decides whether waking a runner is worth it. **A late push notification is a wrong one** |
| `wpbl-tracking-listen-nudge` | `*/5 * * * *` | `wpbl_nudge_tracking_listen()` → `{event_type:"wpbl-tracking-listen"}`, 40 minutes before first pitch, **keyed on the game id with a 6-hour gate so a game gets exactly one listener**: the job it starts holds a socket for hours and a second dispatch would queue behind it and hold another |
| `wpbl-instagram-watch-nudge` | `*/5 * * * *` | `wpbl_nudge_instagram_watch()` → `{event_type:"wpbl-instagram-watch"}`, gated at 4 minutes until the window closes (Nov 21, 04:59 UTC) and 14 after, so it falls back to every 15 minutes by itself. Re-signings land during a ten-day window (Nov 9 to 20, 2026) and are on every fan account within the hour, so GitHub's 5 to 7 runs a day would hear of them half a day late |
| `wpbl-news-watch-nudge` | `20 */3 * * *` | `wpbl_nudge_news_watch()` → `{event_type:"wpbl-news-watch"}`, gated at 170 minutes. GitHub ran the schedule once a day on Dec 3, 2026 |
| `wpbl-mention-watch-nudge` | `17 * * * *` | `wpbl_nudge_mention_watch()` → `{event_type:"wpbl-mention-watch"}`, gated at 55 minutes, for the same reason |
| `wpbl-player-seasons-nudge` | `*/5 * * * *` | `wpbl_nudge_player_seasons()` → `{event_type:"wpbl-player-seasons"}`, when `wpbl_tracked_seasons` is behind the `wpbl_tracked_inputs` marker and no game is live, gated at 14 minutes. **The player page hides its percentiles while those rows are behind**: on Dec 14, 2026 an ingest write at 12:00 UTC hid them on every page until 15:18, because GitHub had last run the hourly job at 08:12 |
| `admin-health-nudge` | `*/15 * * * *` | `wpbl_nudge_admin_health()` → `{event_type:"admin-health"}`, gated to when a game falls in a `[-2, +3]`-day window around today. This is the workflow that pages the owner about a broken pipeline, so leaving it to GitHub's throttled scheduler would make the alarm itself unreliable. **The season gate is why it is date-based, not status-based**: in-season the ingest runs every 2 min so a 15-min staleness is a real stall, but off-season the feed is legitimately quiet and an ungated check would read that quiet as a stall and page a false alarm |
| `wpbl-bluesky-nudge` | `*/5 * * * *` | `wpbl_bluesky_nudge()`: when a WPBL final has been settled 45 min, `pg_net` POST → GitHub `repository_dispatch` `{event_type:"wpbl-final"}` (fine-grained PAT from Vault), so the Bluesky recap does not wait on GitHub's schedule. **Exists because GitHub does not honor `schedule` in this repo**: the 30 scheduled runs before Sep 3, 2026 came 130 to 452 min apart against a `*/15` cron, and the daily workflows ran 4 to 11 hours late, all of them green. Returns 0 and warns (never errors) when no token is in Vault, and the workflow's own `schedule:` line stays as the late-but-not-broken backstop |
| `wpbl-bluesky-start-nudge` | `*/5 * * * *` | `wpbl_nudge_bluesky_game_start()` → `{event_type:"wpbl-bluesky-game-start"}`, when a scheduled game's first pitch (site-calendar start over the feed's) is between 12 min ago and 40 min away and it has not been posted. Coarse on purpose; the poster re-checks with the full start-time correction and is the only decider. A distinct event type from the push reminder's `wpbl-game-start`, so the two fire independently. **A late reminder is a wrong one**, so the window errs wide: a missed nudge falls to the schedule backstop, a wrongly-timed permanent post cannot be taken back |
| `events-maintain` | `23 9 * * *` | `events_maintain()`: roll every complete UTC day of `events` into `events_daily` and `player_opens_daily`, then delete raw rows older than 90 days. Never deletes a day it has not rolled up. In [`20261011034522_events_rollup_and_retention.sql`](scripts/migrations/20261011034522_events_rollup_and_retention.sql), not `wpbl_cron.sql`, as is the next one |
| `cron-history-prune` | `41 9 * * *` | Delete `cron.job_run_details` older than 7 days. pg_cron logs every run of every job and never forgets one; it reached 49 MB by Oct 2026 |
| `notification-state-prune` | `23 4 * * *` | Delete `notification_state` rows untouched for 30 days (the bell keeps 14). In [`20261121004940_notification_state_sync.sql`](scripts/migrations/20261121004940_notification_state_sync.sql) |


**All five of these nudges share `wpbl_dispatch_workflow(event, key, gap)`**, which holds the Vault
token, the HTTP call and the per-`(event, key)` gate, and they use the SAME `github_dispatch_token`
the Bluesky nudge already had. Every one is `revoke`d from `anon` and `authenticated`: they read a
token and can start a workflow, so pg_cron (running as `postgres`) is the only caller.

**The `schedule:` lines stay in every workflow**, as the backstop for the day the token expires.
**And the one way this fails silently**: `repository_dispatch` only starts a workflow whose file on
the DEFAULT BRANCH declares the matching type, so a dispatch answers `204` and runs nothing at all
until the trigger is merged. Verified with a hand call the moment the migration landed: `204`, no
run, because the triggers were still on a branch.

---

## 6. Notifications / Web Push

```mermaid
flowchart LR
    subgraph Client
        sw["Service worker"]
        bell["NotificationBell / Settings"]
    end
    bell -->|"subscribe (VAPID public key)"| sub["push_subscriptions table"]
    subgraph Senders
        gha["GH Actions:<br/>send-reminders · send-game-start ·<br/>send-wpbl-game-start"]
        fn["Edge fn: send-test-push"]
    end
    sub --> gha
    gha -->|"web-push (VAPID private key)"| push["Push service"]
    fn --> push
    push --> sw
    sw -->|"notificationclick → open route"| Client
```

De-dupe guards (`game_start_sent`, `wpbl_game_start_sent`) keep each reminder to one send.

**The bell's read and dismissed marks sync per account** through `notification_state`
(`user_id`, `notification_id`, `read_at`, `dismissed_at`): readable by its owner, written only through
`notification_state_mark(ids, dismiss)`, which only moves a mark forward, so two devices writing at
once cannot undo each other. [`src/lib/notifications.ts`](src/lib/notifications.ts) queues each mark
in an outbox until it lands, pulls the account's marks on every bell refresh (mount, every 5 min,
and whenever the tab comes back), merges with other tabs on every write, and closes OS banners for
notifications already read. There is no Realtime channel: a browser picks up another's marks when it
is next looked at, which is when they matter, without a socket open on every page.
Setup walkthrough: [`docs/PUSH_NOTIFICATIONS.md`](docs/PUSH_NOTIFICATIONS.md).

---

## 7. External integrations

| Service | Used by | For |
|---|---|---|
| **MLB StatsAPI** (`statsapi.mlb.com`) | SPA + `run-bots`, `update-*`, `simulate-playoff-odds` | Schedule, standings, stats, people, transactions |
| **mlbstatic.com** | SPA | Team logos + player photos |
| **FanGraphs** | `update-payrolls` | Team payroll data |
| **WPBL Official Feed** (`stats.womensprobaseballleague.com/v1`) | `wpbl-ingest` | Games, box scores, play-by-play. **TrackMan needs a key**: `/activity` has answered `401 missing api key` since Sep 1, 2026, and the box score's embedded `tracking_activity` returns empty. The league's IT gave us a key on Dec 8, 2026; `fetchTracking` sends it as `X-API-Key` from `WPBL_API_KEY` (§9). With it, all 71 games of 2026 were read: on Dec 8 only the Aug 2 and Aug 3 games had tracking (766 events), and the league published the other 38 finals (30 regular-season games and 10 playoff games in all) on Dec 8-10 (10,849 events, 2,908 with an exit speed). `/games` and `/games/{id}/boxscore` need no key, and `fetchTracking` falls back to the box score on a non-OK response, so a revoked key logs a warning and writes the rest. The rows we hold survive a keyless read only because that write is guarded by `if (tracking.length)`: an empty fetch writes nothing rather than deleting, unlike `syncGameRows`, which clears a game's rows when the feed sends none. Do not "tidy" that asymmetry. **Batted balls** come from `/hits` (partner key too) into `wpbl_batted_balls`: TrackMan's own batted-ball record (150 for the two August games, which the numbers below were checked on). Each one is a row of `/activity` too, reached by `provider_event_id` = `wpbl_pitch_tracking.play_id`: the exit speed matches on all 150 and the distance on all 126 `/activity` carries (it has none for the other 24; `kind` there says `hit` on only 89, which is where an earlier count of 89 came from). What `/hits` alone holds is spray angle, hang time, the play's result and those 24 distances. The batter and pitcher ids on it are TrackMan's, not the league's, so a reader takes the league's through the joined pitch. Same write guard, and a refused write lands in `summary.errors` **Unnamed pitches**: the Sep 14, 16 and 17, 2026 playoff games came with no batter, pitcher or inning on any pitch. `npm run fill-tracking` (`scripts/fill-wpbl-tracking-gaps.mjs`, by hand) matches each pitch to its at-bat in the play log and writes `wpbl_tracking_fills`; the `wpbl_tracking_fill_raw` trigger lays those into `raw` on every write, for keys the feed left empty only, so re-ingests keep them and the league's own names win. **Pitch types**: TrackMan's "Fastball" label is checked against movement: a "fastball" 3+ mph under the pitcher's median fastball that is nearer another of that pitcher's own pitch types (by speed, side break and vertical break) becomes "Undefined", and an "Undefined" pitch at the fastball's speed and movement becomes "Fastball". `npm run fix-pitch-types` (`scripts/fix-wpbl-pitch-types.mjs`, nightly in `wpbl-drift-check`) writes `wpbl_pitch_type_fixes`; the `wpbl_tracking_pitch_type_raw` trigger lays them into `raw.pitch_type`, keeping the feed's word in `raw.pitch_type_feed`. **Pitch to play**: `npm run link-pitches` (`scripts/link-wpbl-pitches.mjs`, nightly in `wpbl-drift-check`) aligns every tracked pitch with its logged pitch, on the corrected play log, and writes `wpbl_pitch_links` (`play_sequence`, `pitch_index`, the scorer's `code`, `match`: `exact`, `nocall` or `conflict`); `play_id` joins to nothing of ours |
| **WPBL live socket** (`wss://stats.womensprobaseballleague.com/v1/ws`) | `listen-wpbl-tracking` | The league's own live channel, `?channel=boxscore:<gameId>`. Open without a key, but per the league's `/openapi.yaml` (read Dec 8, 2026) a keyless client gets no TrackMan: the snapshot drops `tracking_activity` and no `tracking_activity_updated` frames come. The listener sends `WPBL_API_KEY` as an `X-API-Key` connection header. Three envelope types: `boxscore_snapshot`, `boxscore_updated` and **`tracking_activity_updated`**. We read only the last, since the ingest owns box scores. **This exists because the REST tracking route was gone** from Sep 1 until the league's key on Dec 8, 2026: `/activity` is 401 without a key and the boxscore's `tracking_activity` key is absent (retested Sep 7, 2026 with `?include=`, `?tracking=1`, `?expand=`, `?with=`, all byte-identical). Found by reading their site's `wpbl-draft-picks/assets/js/live-stats.js`. The same socket would also replace the ingest's two-minute polling, which is not done |
| **WPBL website calendar** (`womensprobaseballleague.com/wp-json/wpbl/v1/calendar-events`) | `sync-wpbl-site-calendar` | The league's marketing site, which publishes a schedule the stats feed does not: a game row there needs two teams, so the feed carried no postseason at all while this had all eleven games. Mirrored into `wpbl_site_games` for **who bats last** (the six semifinal games, and the championship's once the finalists are known), first-pitch times, the league's own game pages and ticket links. **Not a second opinion on anything the feed carries**: scores, box scores, plays and standings stay the feed's, and only `postseasonScheduleRows` reads this, only for a fixture the feed has no row for. Which series a row belongs to is parsed from its slug (`semi-final-series-a-playoff-game-2`), the only field that says; an unrecognized slug stores nulls and the app falls back to its own published constant |
| **WPBL website content** (`womensprobaseballleague.com/wp-json/wp/v2/*`) and **Google News RSS** | `watch-wpbl-news` | Read only, to notice news: the league's WordPress REST collections (posts, pages, the custom `wpbl_*` types and the media records behind player headshots, paged 100 at a time by `X-WP-TotalPages`) and two Google News searches (the full league name, and `WPBL baseball -pickleball`, since WPBL is also a pickleball league). Nothing from either is shown on the site |
| **WPBL YouTube** (channel RSS `feeds/videos.xml`, or the Data API when `YOUTUBE_API_KEY` is set) | `sync-wpbl-youtube` | Highlight/recap videos → `wpbl_videos`, from two channels told apart by `channel_id`: @wpbl_official and @wpblfanrecaps ("WPBL from Day 1", condensed games and compilations, credited on every card via `videoChannels.ts`). Kinds (`classify()`): `highlight` reels, `extended` reels (the league's weekly EXTENDED uploads, never posted to Discord or featured), `full_game` broadcasts and `condensed` fan cuts are matched to a game from the title; a podcast under 10 minutes or a broadcast under 30 is filed as `other` once its length is known (`settleKind`), and a renamed upload is reclassified from its new title; Shorts never are, since no Short's title names its game. Game Center shows every video of a game, shortest watch first. SPA embeds via youtube-nocookie on click. Also probes `youtube.com/shorts/<id>` once per new upload to fill `is_short`: **null there means undetermined, never "no"**, since YouTube bot-gates this repo from CI IPs and a gate read as "not a Short" would permanently exclude a clip from the Discord channel. Only a 200 or a redirect to `/watch` is recorded, and a value already stored is never re-probed. **Region restrictions**: every run also reads `contentDetails.regionRestriction` for each long-form upload onto `region_allowed` / `region_blocked` (Data API key required; re-read at least daily, since rights windows end). The league's full-game broadcasts are blocked in the US. `fetchWpblVideos` drops whatever the reader's country cannot play (`playableIn`), with the country from `/api/geo` and the US assumed when it is unknown |
| **The Two Way Replay** (`thetwowayreplay.substack.com`) | `sync-wpbl-substack` | Austin Klewan's WPBL blog, **mirrored with explicit permission (granted Nov 2026)** on the same terms: headline, dek, cover, link, never the body. Only the posts listed by id in `TWO_WAY_REPLAY_POSTS`, each with its own permission (one so far). `source = 'two-way-replay'` |
| **The Rising Fastball** (`therisingfastball.substack.com`) | `sync-wpbl-substack` | D.A. Espinoza's women's baseball coverage, **mirrored with explicit permission (granted Sep 2026)** on the same terms as the row below: headline, dek, cover, link, never the body. Only the league posts: a title starting "WPBL" or a profile naming a rostered player, English editions only (the Japanese and Spanish translations are dropped). `source = 'rising-fastball'` |
| **towards a more perfect game** (`towardsamoreperfectgame.substack.com`) | `sync-wpbl-substack` | An independent writer's WPBL coverage, **mirrored with her explicit permission (granted Aug 17, 2026)**; her name is on every card and every card links straight to her post: headline, dek, cover, word count and link → `wpbl_articles`, matched to players/clubs/games. **The article body is never stored.** The RSS feed carries the full text, and the job reads it only to find names in it; `wpbl_articles` has no body column so the rule is enforced by the schema. Every surface links out to her site |
| **This is Women's Baseball** (`thisiswomensbaseball.com/f.rss`) | `sync-wpbl-recaps` | An independently run WPBL outlet that files one recap per game, **linked with their explicit permission (granted Sep 12, 2026)**; their site is All Rights Reserved, so that permission is the whole basis for this and their name is on every card. **Links only**: the headline, their URL, their cover image's URL and the date go into `wpbl_recaps`, which has no column for prose and never will. Their feed offers the lede and the sync does not read it, because on a 180-word recap the lede is roughly half the article. The cover is EMBEDDED from their CDN, never mirrored, and resized by their own isteam parameters (248 KB to 18 KB). Placing a headline on one of our games is the hard part and lives in `derive/recaps.ts`: two phases, six rules, 33 of 33 games matched with nothing ambiguous, and an unmatched game shows no card rather than a guess. The feed is a 50-item window that ignores every paging parameter, so the sync upserts and never deletes ([`docs/RECAPS.md`](docs/RECAPS.md)) |
| **RetroWPBL** (`github.com/exu6jh/RetroWPBL`) | `sync-wpbl-retro` | An independent hand transcription of the season into Retrosheet format, **used with the transcriber's explicit permission (granted Aug 21, 2026)**; the repository carries no license file, so that permission is the whole basis for using it and is credited in the UI wherever the data renders. **Since Dec 1, 2026 it is the final layer over the league feed**, by the owner's decision and with the transcriber's permission widened to their stats: it is reviewed against game video, and on the 44 plate appearances where logic alone can tell which source is wrong, the feed was wrong 39 times. A RetroWPBL record that cannot have happened (a five-ball walk) still loses to one that can. **Read through Chadwick** (chadwickbureau/chadwick, GPL, run only in CI and never shipped), the reference Retrosheet parser, never by hand: a hand-written reader got hard-hit balls (`G5+`), runners safe on errors (`1XH(96E2)`) and force-outs (`54(1)`) wrong on its first day. Every record is stored in `wpbl_retro_records`, **stored and never rendered**: surfaces read only the resolved play log, so a reader still sees one version of each play. Before that date only the `info` records were read (first pitch, `timeofgame`, crew, weather, none of which the feed has) and their plays served as a check; the Sep 9, 2026 gap fill was the first exception. Their `discrepancies.csv` lists every place they found the league's scoring wrong on video. Attendance is present upstream and is 0 on every row, so it is not stored. **Umpire names come from `biodata/biofile.csv`, not `umpires/UMPIRES2026.txt`**, which is stale; an id that resolves to no name is dropped and counted, never rendered |
| **Wikimedia Commons** (`commons.wikimedia.org/w/api.php`) | `sync-wpbl-commons` | Freely licensed photographs of women's baseball → `wpbl_photos`, walked from three seed categories. **Public domain, CC0, CC BY and CC BY-SA only**, tested on the machine-readable license slug: Commons is not uniformly free. Attribution and a link to the file page are rendered on every card, because CC BY-SA requires it. Descriptions and credits are stored as plain text, never HTML. A contact-carrying user-agent is mandatory, not polite ([`docs/COMMONS_PHOTOS.md`](docs/COMMONS_PHOTOS.md)) |
| **WPBL Shop** (`shop.womensprobaseballleague.com`, Shopify) | `watch-wpbl-restock` | The published catalog via `/products.json`, diffed against a stored snapshot to find new merch and restocks. **Read-only, and it stays that way**: the job announces and never carts or checks out |
| **The Realest** (`therealest.com/wpbl`, marketplace) | `watch-wpbl-restock` | The league's memorabilia lots via `api.therealest.com/v1/search?partner=WPBL`, diffed against `wpbl_auction_lots` to find new ones. Game-used bases, game-worn jerseys, locker nameplates, lineup cards, infield dirt: **one-of-one, so there is no restock**, and a new `lot_id` is the only announcement. Filter on `partner`, not on the text `q=WPBL`: the partner is who consigned the lot, and the text match misses the ones titled only "Opening Day Game-Used Rosin Bag". `limit` caps at 100 and the real count is in `pagination.total`, so a short read **errors** rather than degrading, the same rule as the league feed's `/games`. **`api.therealest.com/robots.txt` is `Disallow: /`**, which on an API subdomain normally means "keep out of the search index" rather than "no clients", but it is still their stated wish: hence hourly rather than every ten minutes, an honest user-agent naming the site and a contact, and a `WPBL_AUCTION_WATCH=off` repository variable that stops it without a deploy. Read-only: it announces, and never bids or buys |
| **Discord webhooks** (send-only) | `update-wpbl-discord-board`, `wpbl-ingest`, `post-wpbl-discord-recaps`, `post-wpbl-discord-highlights`, `post-wpbl-discord-birthdays`, `watch-wpbl-restock` | Self-editing WPBL board + events/watch-party links; per-game box scores posted as a game goes final and edited in place on a correction; new YouTube game highlight reels and every Instagram post from the league and the teams (`watch-wpbl-instagram`), posted once each; a birthday greeting on the days someone has one; shop restock alerts and new memorabilia lots |
| **Discord interactions** (inbound) | [`functions/discord/wpbl.ts`](functions/discord/wpbl.ts) | The `/player` slash command: an HTTP interactions endpoint (no gateway bot, nothing long-running), answering with a player's season and serving name autocomplete. Also `/score`, the box score of a game happening now (shares the live-situation reading with the site via `src/wpbl/derive/liveSituation.ts`), and `/predict`, the mod-run in-game predictions game (every round is about a half-inning that has not started, which is what makes it fair), whose answer buttons arrive here as component interactions |
| **Discord message edits** (outbound) | the same function + [`wpbl-ingest/settle-predictions.ts`](supabase/functions/wpbl-ingest/settle-predictions.ts) | Editing a prediction round's own message to reveal the answer. Prefers `DISCORD_BOT_TOKEN` (no time limit, needs the app in the guild via the `bot` scope) and falls back to the round's interaction token (no credential, dies after 15 minutes). A half-inning takes ~10 minutes to play out, so the fallback alone leaves many cards stale; the round still grades and scores either way |
| **Google Tasks API** | `pull-tasks` | Ingest feature requests |
| **Web Push (VAPID)** | reminder scripts + `send-test-push` | Browser notifications |
| **Google OAuth** | `AuthContext` via Supabase Auth | Sign-in |
| **Supabase Auth email** | `AuthContext` | Sign-up confirmation and password reset. Links redirect back to whatever page they were requested from, so **every such origin must be in the project's redirect allow-list** or supabase silently substitutes the Site URL (which is why a local reset link lands on production unless `http://localhost:*` is allowed). The client runs the default `implicit` flow, so the callback arrives in the URL fragment; `AuthContext` reads its `type` at module scope and then drives both dialogs off `getSession()`, because neither `PASSWORD_RECOVERY` nor `SIGNED_IN` can be relied on to reach a listener in time |

---

## 8. Edge Functions (Deno): [`supabase/functions/`](supabase/functions)

| Function | Trigger | Purpose |
|---|---|---|
| `wpbl-ingest` | pg_cron (every 2m) + manual, service role only ([`callerRole.ts`](supabase/functions/_shared/callerRole.ts)) | Mirror the WPBL official feed into Postgres (idempotent); posts a game's box score to Discord on a not-final → final transition ([`announce-final.ts`](supabase/functions/wpbl-ingest/announce-final.ts)); locks, grades and reveals any open Discord prediction rounds against the half-innings it just wrote, and crowns one winner per game on that same final transition ([`settle-predictions.ts`](supabase/functions/wpbl-ingest/settle-predictions.ts)) |
| `wpbl-substack-sync` | pg_cron (hourly, :17) + manual, service role only | Mirror both writers' WPBL coverage into `wpbl_articles`, one pass per publication (`SOURCES` in `derive/articles.ts`): headline, dek, cover, word and clip counts, and which players/clubs/game each post is about. Read by the `/wpbl/reading` page, Home's latest-post line, the game story card and the player/team "written about" lists. Never stores her article text. Runs here rather than in GitHub Actions because Substack serves Cloudflare's JS challenge to Actions runners and not to Supabase ([`docs/READING.md`](docs/READING.md)). Logic shared with `npm run substack-sync` via [`src/wpbl/substackSync.ts`](src/wpbl/substackSync.ts) |
| `delete-account` | SPA (authed user) | Delete the calling user's auth record + app rows; a writer's published stories stay without a byline |
| `send-test-push` | SPA (Admin panel) | One-off Web Push to the caller's own devices |
| `admin-usage` | SPA (Admin Health tab) | The Supabase plan, an estimated monthly cost, disk, database size and largest tables, storage and active users against the plan's quotas, and 7 days of API requests; for the last 24 hours, API and database errors and each edge function's calls, errors and speed; the security and performance advisors; and the latest backup, from the documented Management API. Owner only (`is_site_owner()` under the caller's JWT). The cost is an estimate from published prices (`PLAN_TERMS` in [`src/lib/supabaseUsage.ts`](src/lib/supabaseUsage.ts)) because the dashboard's own `/platform` bill refuses personal access tokens. Each part fails on its own and the card keeps the rest ([`normalize.ts`](supabase/functions/admin-usage/normalize.ts)) |

`SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` are injected automatically; VAPID secrets and
`DISCORD_RECAP_WEBHOOK_URL` are set via `supabase secrets set` (the recap webhook is
optional, and without it `wpbl-ingest` skips the Discord post and the hourly job covers it). Walkthrough: [`supabase/functions/README.md`](supabase/functions/README.md).

---

## 9. Configuration / secrets reference

| Scope | Vars | Where |
|---|---|---|
| **Client (build-time)** | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Cloudflare Pages env + `.env` |
| **Pages Functions** (`functions/wpbl`, `functions/mlb`, `functions/discord/wpbl`, `functions/api/fan-photo`, `functions/api/fan-submission`, `functions/api/geo`, `functions/api/calendar`, `functions/api/sb`) | the same `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`, plus `SUPABASE_SERVICE_ROLE_KEY` for `/predict` and WPBL NOW approvals (`news_discord_decide`, `news_discord_take_down`) only, plus the five `R2_*` vars for `/api/fan-photo` (and `R2_SUBMISSIONS_BUCKET`, the private bucket, for `/api/fan-submission`) | Cloudflare Pages env (available to functions at runtime). The Discord app's Ed25519 public key is committed in the function rather than held here, since it verifies Discord's signatures and grants nothing, so it survives redeploys with nothing to re-enter. **The service-role key is the one real secret here**: `/predict` writes picks, the predictions tables are RLS-on with no policies, and the anon key ships in the client bundle so it cannot be trusted to say which Discord user a pick belongs to. `/api/fan-photo` holds the R2 keys and gates every upload on the DB's own `is_site_owner()` called with the caller's token (no owner email or JWT secret duplicated at the edge); it writes only R2, never a DB row. `/api/geo` needs nothing: it returns Cloudflare's `cf.country` for the request, uncached and unstored, so the page can hide videos the reader's country cannot play. `/api/calendar/wpbl.ics` and `/api/calendar/<team>.ics` are the schedule as a calendar to subscribe to (`src/wpbl/calendarFeed.ts`), read as anon; a failed or empty read answers 503, since an empty calendar would clear every subscriber's games. `/api/sb` answers signed-out GETs of the tables in `src/lib/edgeTables.ts` from Cloudflare's cache, always asking Supabase as anon, whatever Authorization arrives. A signed-out /wpbl load asks it for the teams, the schedule and the roster from an inline script in `index.html`, before any bundle loads, and the client claims those answers by URL (`src/lib/earlyReads.ts`) |
| **Migration runner** | `SUPABASE_DB_URL` (Postgres connection string, Supabase *session pooler*, port 5432) | `.env` locally + repo **Actions secret** |
| **Edge functions** | `SUPABASE_URL`*, `SUPABASE_SERVICE_ROLE_KEY`*, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `DISCORD_RECAP_WEBHOOK_URL`, `DISCORD_BOT_TOKEN` (for the `/predict` reveal), `WPBL_API_KEY` (the league feed's key, sent by `wpbl-ingest` as `X-API-Key` for TrackMan's `/activity`; also in `.env` for `npm run rehearse`), `MGMT_API_TOKEN` (a Supabase personal access token for `admin-usage`, scoped to read only: Organization Settings, Project Settings, Database, Usage Analytics; even read it is the account's whole picture, which is why only that function holds it) | Supabase (*auto-injected) |
| **pg_cron** | service-role key; `github_dispatch_token` (fine-grained PAT on `sportydolphin/fun`, Contents: read+write, used only to fire the Bluesky nudge's `repository_dispatch`) | Supabase **Vault** (`wpbl_service_role_key`, `github_dispatch_token`) |
| **Feedback email** (the `email_new_feedback` trigger on `feedback`, via `pg_net` to Resend) | `resend_api_key`, `feedback_email_to` (support@sportydolphin.fun). Sent from feedback@sportydolphin.fun, verified in Resend. A no-op until both exist, and never able to refuse a note. See [`20260925001112_email_feedback_to_the_owner.sql`](scripts/migrations/20260925001112_email_feedback_to_the_owner.sql) | Supabase **Vault** |
| **Fan-photo ingest** (`scripts/ingest-fan-photos.mjs`, owner-run, not on a cron) | `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE` (the bucket's custom domain, not r2.dev), plus `SUPABASE_DB_URL` for the raw-SQL upsert | `.env` locally. None is read under `--dry-run`. See [`docs/FAN_PHOTOS.md`](docs/FAN_PHOTOS.md) |
| **R2 storage watch** (`r2-storage-watch.yml`) | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ANALYTICS_TOKEN` (a Cloudflare API token with Account Analytics Read and nothing else), plus `SUPABASE_DB_URL` and the VAPID keys | repo **Actions secrets** |
| **GitHub Actions** | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (the anon-key jobs: `build-sitemap`, `wpbl-archive`, `wpbl-postseason-check`, which FAIL without them), `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `VAPID_*`, `DISCORD_BOARD_WEBHOOK_URL`, `DISCORD_BOARD_MESSAGE_ID`, `DISCORD_EVENTS_URL`, `DISCORD_WATCH_PARTY_VC_URL`, `DISCORD_RECAP_WEBHOOK_URL`, `DISCORD_HIGHLIGHTS_WEBHOOK_URL`, `DISCORD_BIRTHDAY_WEBHOOK_URL`, `DISCORD_RESTOCK_WEBHOOK_URL`, `DISCORD_SHOP_WEBHOOK_URL`, `DISCORD_RESTOCK_MENTION` (optional), `DISCORD_MENTIONS_WEBHOOK_URL`, `DISCORD_MENTIONS_MENTION` (optional), `DISCORD_RESIGN_WEBHOOK_URL` and `DISCORD_RESIGN_MENTION` (both optional; the Instagram watcher falls back to the alerts webhook), `META_ACCESS_TOKEN`, `META_IG_USER_ID` (the Instagram watcher), `WPBL_API_KEY` (the tracking listener's socket; the league feed's key), `DISCORD_ALERTS_WEBHOOK_URL` (the ops channel: the tracking watch and `admin-health-alert`), `DISCORD_BOT_TOKEN` (the postseason event sync, the only Actions job that writes to Discord with the bot rather than a webhook), `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`, `BLUESKY_IDENTIFIER`, `BLUESKY_APP_PASSWORD` (shared by the mention watcher, which only reads, and the recap and game-start posters, which publish), `BLUESKY_SHOP_IDENTIFIER`, `BLUESKY_SHOP_APP_PASSWORD` (the shop drops' own account), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GOOGLE_TASKS_LIST` | Repo **Actions secrets** |

---

## 10. Deploy & hosting

- **Frontend:** `vite build` → **Cloudflare Pages** (`sportydolphin.fun`), deployed on push
  to `main`. Bundle budgets in CI: `.size-limit.js`, [docs/CI.md](docs/CI.md#bundle-budgets).
- **Open data:** the build publishes the WPBL archive (`archive/wpbl/` and every
  `archive/wpbl-<year>/`, never `archive/wbsc/`) at `/data/wpbl/`, with an `index.json` listing
  every file, via [`scripts/vite-plugin-wpbl-data.mjs`](scripts/vite-plugin-wpbl-data.mjs). Each
  table is also written as `<table>.csv` beside its JSON ([`scripts/wpbl-csv.mjs`](scripts/wpbl-csv.mjs)),
  and `/wpbl/data` ([`src/wpbl/DataPage.tsx`](src/wpbl/DataPage.tsx)) lists them from the bundled
  manifests. Board exports (CSV and Copy at a stats board's foot) are client-side, in
  [`src/ui/exportTable.ts`](src/ui/exportTable.ts).
  Readable from any origin (`_headers`). The site itself never reads these files, so a file that
  lags a correction is only a stale download; the weekly `wpbl-archive` commit refreshes them.
- **Brand icons:** every icon the site publishes (tab, home screen, install tile,
  notification, social card) is generated from the one logo master, `public/logo.png`, by
  [`scripts/make-brand-icons.py`](scripts/make-brand-icons.py). That script is a manual
  design step, not part of the build: run it when the art changes and commit what it
  rewrites. **`public/icon.svg` is one of its outputs, so hand-edits there are lost on the
  next run.** Which file fills which slot, and why no one file can fill them all, is in the
  script's own docstring. `index.html` declares the tab, apple-touch and social tags;
  `public/manifest.webmanifest` declares the install tiles; `public/sw.js` names the
  notification image and badge.
- **Installed app / offline:** [`public/sw.js`](public/sw.js) has two jobs and only two:
  receive Web Push, and answer a **navigation** that cannot reach the network with
  [`public/offline.html`](public/offline.html), a static dependency-free page served with a
  503. It still does **not** cache the app shell and must not start: a cached shell is a
  stale app that renders perfectly and is therefore invisible. Only the offline page and the
  three images it draws are precached, navigations are network-first, and nothing is written
  back. The offline page exists for the Android wrapper below, where there is no browser
  chrome to explain a dead network and Chrome's dinosaur would otherwise fill the screen
  under our icon. Pinned by [`src/__tests__/pwaShell.test.ts`](src/__tests__/pwaShell.test.ts).
- **Android app (built and device-verified, not yet on Play):** a Trusted Web Activity
  generated by Bubblewrap from the live `manifest.webmanifest`, so the web deploy *is* the app
  deploy and the `.aab` is rebuilt only when the name, icon, package id or target SDK change.
  The Bubblewrap project is the sibling directory `../sportydolphin-android`, deliberately
  outside this repo so the keystore cannot be committed beside tracked files.
  `public/.well-known/assetlinks.json` is what removes the URL bar; it currently carries the
  upload key only, and needs Google's Play App Signing fingerprint added after the first
  upload or the build Play serves will show a URL bar that a sideloaded APK does not. Plan of
  record, including why it is not Capacitor (Google blocks OAuth in embedded WebViews, and
  sign-in is a Google OAuth flow): [`docs/ANDROID.md`](docs/ANDROID.md).
- **iOS app (not started; only the web half exists):** there is no TWA on iOS, so this is a
  Capacitor project rather than a second export target, and it means rebuilding Google
  sign-in (Google refuses OAuth in a WebView), adding APNs alongside Web Push, and clearing
  App Store guideline 4.2. **Try the free option first**: iOS Safari already installs the
  site as a PWA and, since 16.4, that install can receive Web Push. Live ahead of the app:
  `public/.well-known/apple-app-site-association`, **carrying a placeholder Team ID**, plus
  its content-type rule in `public/_headers`, both pinned in `pwaShell.test.ts`. Plan of
  record: [`docs/IOS.md`](docs/IOS.md).
- **Link previews, MLB:** [`functions/mlb/index.ts`](functions/mlb/index.ts) rewrites the tags of
  `/mlb/players/<slug>`, `/mlb/compare/<a>-vs-<b>` (the two names, default cover) and `/mlb/games/<pk>` from the StatsAPI read that already proves the page
  exists (player: name, team and season line, an hour at the edge; game: score, status and series,
  five minutes). Wording in [`src/mlb/ogCard.ts`](src/mlb/ogCard.ts). The player image is MLB's
  headshot padded to 1200x630 on the team color by MLB's image CDN (`c_pad`); a game keeps the
  default cover. The rewrite itself is [`src/lib/ogTags.ts`](src/lib/ogTags.ts), shared with WPBL.
- **Link previews:** [`functions/wpbl/index.ts`](functions/wpbl/index.ts) is a Pages
  Function that rewrites the Open Graph tags of `/wpbl?player=<id>` at the edge, so a
  shared player link unfurls with that player's name, team, and season line instead of the
  site's generic card (unfurlers don't run JS, so `src/seo.ts` can't reach them). Wording
  lives in [`src/wpbl/ogCard.ts`](src/wpbl/ogCard.ts). The image is a per-player 1200x630
  card generated by
  [`scripts/make-wpbl-share-cards.py`](scripts/make-wpbl-share-cards.py) and republished,
  with the headshots it is built from, at `/cards/<slug>.webp` and `/portraits/<slug>.webp`
  by [`scripts/vite-plugin-wpbl-images.mjs`](scripts/vite-plugin-wpbl-images.mjs), since
  the edge has no copy of the build's hashed-asset map. It is a whole card rather than the
  headshot because Bluesky and anything else reading only `og:` puts whatever it is given
  into one 1.91:1 banner, and a square arrived center-cropped across the player's face. It **edits** `index.html`'s tags
  and never appends: unfurlers read the first occurrence of a property, so a default that
  ships in the static head cannot be overridden by a tag added after it.
- **Short share links:** [`functions/p/[[code]].ts`](functions/p/%5B%5Bcode%5D%5D.ts) and
  [`functions/g/[[code]].ts`](functions/g/%5B%5Bcode%5D%5D.ts) resolve `/p/<code>` and
  `/g/<code>` to the canonical player/game page with a `302`, for a share short enough to sit
  in a DM or a post (the player and game copy buttons emit these). The code is the first 8 hex
  of the row's uuid ([`wpblShortCode`](src/wpbl/routes.ts)), resolved by id-prefix against the
  roster/schedule, so there is **no storage and no new write path**: a short link is a shorter
  spelling of the legacy `?player=`/`?game=` deep link. The unfurl survives because the redirect
  lands on the canonical path the OG rewriter above still handles, and every major unfurler
  follows the redirect. The reads it shares with that rewriter live in
  [`src/wpbl/shareEdge.ts`](src/wpbl/shareEdge.ts). Usage is measured through the ordinary
  browser analytics path, not an edge write: the redirect carries a `?ref=short` marker that
  [`WpblApp`](src/wpbl/WpblApp.tsx) reads once on landing (`wpbl_share_opened`), paired with
  `wpbl_share_copied` on the copy button, so the funnel counts human opens and never the crawler
  fetches that unfurl the card. `302` not `301`: a slug can change if a namesake later joins, and
  a short link carries no ranking signal to preserve (not indexed, not in the sitemap).
  **MLB's are `/m/<code>`** ([`functions/m/[[code]].ts`](functions/m/%5B%5Bcode%5D%5D.ts)), copied
  by the series, game and player Copy link controls: `p`/`g` plus the player id or gamePk in base
  36, or `s` plus the two-digit season and the series id (`/m/s26d1`). The code IS the id, so
  there is nothing to store or resolve; the edge reads only a player's name, to land on the
  canonical slug in one hop. Counted as `mlb_share_copied` / `mlb_share_opened`.
- **Discord bot:** [`functions/discord/wpbl.ts`](functions/discord/wpbl.ts) is a second
  Pages Function, serving the `/player` slash command as an HTTP interactions endpoint,
  Discord POSTs the command and takes the reply from the response body, so there is no
  gateway websocket and no process to keep running. Verifies Discord's Ed25519 signature,
  resolves the typed name against the roster
  ([`src/wpbl/playerSearch.ts`](src/wpbl/playerSearch.ts)), and answers from the same
  `stats.ts` aggregation the site uses. Setup: [`docs/DISCORD.md`](docs/DISCORD.md).
- **`public/_routes.json` is an allow-list**, and it gates all of the above: only the paths
  named in `include` (`/wpbl`, `/wpbl/*`, `/mlb`, `/mlb/*`, `/discord/wpbl`, `/p/*`, `/g/*`, `/api/*`) invoke the Functions
  worker, everything else is served as a plain asset with no function run. **Adding a function
  under `functions/` is not enough. Its route has to be added here too**, or it compiles,
  uploads, deploys and is then never called. It **narrows only**: routing is by file path, so `functions/wpbl/index.ts` serves
  `/wpbl` and nothing below it no matter what `include` says. The subtree is covered by the
  catch-all `functions/wpbl/[[tab]].ts`, which re-exports `onRequestGet` so the two cannot
  drift; without it a player shared from `/wpbl/stats?player=…` unfurls as the generic card. `npm run check-functions` bundles the functions the way Cloudflare will, since a
  failed functions build leaves the previous deployment serving rather than failing the
  deploy.
- **`public/_redirects` is the SPA route table**, and it is also an allow-list. Pages' own
  default is to serve the shell with a 200 for any unmatched path, which made every typo on
  the domain a valid, indexable page (Google indexed `/wpbl),and`, picked up from a mangled
  pasted link). The file inverts that: each app route gets a `200` rewrite to `/` plus a
  `301` folding its trailing-slash spelling, and everything else falls through to
  `public/404.html` with a real 404. **There is deliberately no `/*` rule doing that**:
  Cloudflare validates the file at upload time and rejects the whole thing for any status
  outside 200/301/302/303/307/308, which fails the build and leaves the previous deploy
  serving, so the site does not break, it silently stops updating. `/*  /404.html  404` did
  exactly that on Aug 21, 2026. The rule was never needed, because serving that file for an
  unmatched path is the platform default once it exists. Static assets and the Functions
  above are both matched ahead of the fallback. **A new route in the `Route` union in
  [`src/App.tsx`](src/App.tsx) needs a line in both blocks here**, or it 404s in production
  and works fine in dev, since Vite serves the shell for everything. Check a build with
  `npx wrangler pages dev dist`. The two wildcards, `/wpbl/players/*` and `/wpbl/games/*`,
  exist because the valid slugs are rows in `wpbl_players` and `wpbl_games`; the Pages
  Function 404s unknown ones first, which is the only thing keeping those directories from
  being an infinite set of 200s. Note there is deliberately no `/wpbl/games` line: there is
  no games index, so the bare path falls through to the 404.
- **`public/sitemap.xml` is generated** by `npm run sitemap`
  ([`scripts/build-sitemap.ts`](scripts/build-sitemap.ts)): the static routes, one URL per
  player, one per game that has been PLAYED, and one per MLB postseason series with a final
  in it since 2022 (StatsAPI; a season it cannot read keeps the series already listed), all read live. A scheduled game is left out
  until it is final, because until then its page is a preview with no box score. It warns
  loudly if two players share a slug, since that is the one case where a player's URL is not
  simply their name. Re-run it when the roster or the results change; a hand-edit is lost.
  It also lists the indexed answer pages (`askIndexedPages`), and the same job then rewrites
  `public/wpbl-ask.json` (`npm run ask-previews`), their top three for the edge; generated too.
- **Edge functions:** `supabase functions deploy <name>` (manual). `wpbl-ingest` also
  announces a game to Discord the moment it sees it go final
  ([`announce-final.ts`](supabase/functions/wpbl-ingest/announce-final.ts)): the
  scheduled `wpbl-discord-recaps` job then only handles what the ingest missed and
  later corrections. Both render through `src/wpbl/derive/discordRecap.ts` and claim
  the game by primary key in `wpbl_discord_recap_posts`, so neither double-posts.
  Silent until `DISCORD_RECAP_WEBHOOK_URL` is set as a function secret.
- **DB schema:** `npm run migrate` applies pending [`scripts/migrations/*.sql`](scripts/migrations)
  (tracked in a `schema_migrations` table; needs `SUPABASE_DB_URL`). The legacy
  `scripts/*.sql` baseline was applied by hand and is not re-run.
- **pg_cron:** `scripts/wpbl_cron.sql` once, after deploying `wpbl-ingest`.
- **Cron scripts:** run automatically by GitHub Actions (Node 22) using repo
  secrets.

---

### Source-of-truth index
- Routing/shell → [`src/App.tsx`](src/App.tsx)
- WPBL section → [`src/wpbl/`](src/wpbl) (`WpblApp.tsx` with its tabs, history snapshot and search in `app/`, `api.ts` re-exporting one module per table family from `api/`, `SwipeableViews.tsx`, and `PlayerDetail.tsx` with its parts, reads and season arithmetic in `player/`)
- MLB section → [`src/MlbStats.tsx`](src/MlbStats.tsx), [`src/mlb/`](src/mlb)
- League-neutral engines (Bests, Find, the pitch-code boards, run expectancy) → [`src/league/`](src/league), on the neutral types in [`types.ts`](src/league/types.ts). What differs by league is a `League` from [`src/wpbl/league.ts`](src/wpbl/league.ts) or [`src/mlb/league.ts`](src/mlb/league.ts) (regulation innings, the pitch-code alphabet, the pitch boards' bars, how a play's runs are counted), never a literal in an engine. WPBL's `derive/bests.ts`, `finder.ts`, `pitches.ts` and `runExpectancy.ts` bind the engines to WPBL and keep their old exports. The season split those engines take is [`src/league/season.ts`](src/league/season.ts), re-exported by `src/wpbl/season.ts`
- DB schema → baseline [`scripts/*.sql`](scripts) · new changes [`scripts/migrations/`](scripts/migrations) via [`scripts/migrate.mjs`](scripts/migrate.mjs)
- Cron → [`.github/workflows/`](.github/workflows) + [`scripts/wpbl_cron.sql`](scripts/wpbl_cron.sql)
- Discord (board + box scores + the `/predict` game) → [`docs/DISCORD.md`](docs/DISCORD.md)
- Win probability through a game, and what each play did to it (the chart and the "swing of the game" line on Game Center's Recap tab, live for everyone since v1.48.1, Aug 23, 2026) → [`src/wpbl/derive/winProbability.ts`](src/wpbl/derive/winProbability.ts), drawn by [`src/wpbl/WinProbView.tsx`](src/wpbl/WinProbView.tsx). It looks nothing up: the run-expectancy cells carry a run histogram as well as a mean, and win probability falls out of convolving those backwards from the last out. Team-neutral by construction, and measured on 263 half-innings, both of which the card says on its face
- What a situation is worth, and what each play was worth (the Run value board on Stats, live for everyone since v1.52.0, Aug 27, 2026) → [`src/wpbl/derive/runExpectancy.ts`](src/wpbl/derive/runExpectancy.ts), drawn by [`src/wpbl/RunValueView.tsx`](src/wpbl/RunValueView.tsx). The table is built from THIS league's plays, never a borrowed major-league one: the WPBL scores ~15 runs a game over seven innings, so every state is worth roughly double. ONE board draws it, all of it, since Sep 10, 2026 (v1.80.0): the count grid, the take/swing split, the per-event prices and the steal card, and since v1.342.0 the season's constants (`derive/leagueConstants.ts`, `LeagueConstantsCard.tsx`). Its RE24, WPA and BsR top-ten lists became columns that day: the Players table's Win Prob view on Hitting and Pitching (`valueCols` in `statColumns.ts`, read off `WpblValueTotals`) and BsR on Overall. The last two came off a board of their own called Findings, whose cards live in [`src/wpbl/PlayValue.tsx`](src/wpbl/PlayValue.tsx) with the traffic that argued for the merge (readers swept that row rather than choosing it, and 41% of the people who read Run value never reached the prices it is built on). **The explanation lives here and only here**: one shut card, three steps (a situation is worth something, with the 24-cell grid as its evidence; a play is worth what it changed, with the formula as three named terms; one real play, with those same terms as a ledger), then the caveats. The play-value card carries a row that opens it and scrolls to it rather than a second copy. The example is CHOSEN by `workedExample()` (the play nearest its own event's average) rather than written down, because the table moves with every ingest and pasted numbers would silently stop matching it. The ledger's total is the sum of its own rounded terms rather than the rounded true value, so the column a reader is invited to check actually adds up
- The standings plotted against the calendar (the "Standings by date" chart under the standings table) → [`src/wpbl/derive/seasonShape.ts`](src/wpbl/derive/seasonShape.ts), drawn by [`src/wpbl/SeasonShapeCard.tsx`](src/wpbl/SeasonShapeCard.tsx). Games above .500 per team, one column per playing date. **Pointing at it drives the standings table above**, which re-renders at that date, animates the teams into their new places ([`src/wpbl/rowFlip.ts`](src/wpbl/rowFlip.ts), a FLIP: the DOM reorders so a screen reader's order stays true, and the movement is put back with transforms; the divider lines are a separate layer drawn OVER the rows from `useRowDividers`, because a border on a `<tr>` travels with the team and, under `border-collapse: collapse`, is painted beneath the opaque backing a moving row needs, so a reorder made every line in the table vanish for the length of the animation), and says which date it is showing; hover on a desktop, press and hold on a phone, arrow keys from the keyboard, or press play to walk the season. The gesture is `useChartScrub` in [`src/wpbl/chartScrub.ts`](src/wpbl/chartScrub.ts), lifted out of the win probability chart when this became the second caller: it tells a press apart from a scroll, and it sets `data-swipe-lock`, without which a drag across the chart pages to the Stats tab, since `/wpbl` swipes between its five pages on exactly that gesture. **It does not compute standings, it calls `computeStandings` once per column** on the games played up to that column: 20 dates over 34 games is nothing, and what it buys is that the chart cannot disagree with the table above it, tiebreaks included. The first cut accumulated its own wins and losses and was wrong inside an hour, breaking an 8-7 tie on games played where the table breaks it on head-to-head. **`standingsFinals` in [`season.ts`](src/wpbl/season.ts) is now the one definition of "a counted result, in the order it was played"**, shared with `computeStandings`; re-implementing it is how `headToHead` drew SF 6-0 over Boston above a 10-5 table. Two written findings sit under the chart: `leadStory` (days each team spent top of the table, and how often the lead changed hands), which is what a single standings frame structurally cannot report, and `biggestRun`, which **refuses a climb measured from the opening column** because every team starts level, so "up 4 games since opening day" is that team's standings row read back to it
- Why a game that should have started is showing nothing → [`src/wpbl/derive/feedHealth.ts`](src/wpbl/derive/feedHealth.ts), drawn by [`src/wpbl/FeedDelayNote.tsx`](src/wpbl/FeedDelayNote.tsx) on Home's next-game card and in Game Center. **It exists to tell two identical-looking silences apart**: the league not publishing, and our own ingest having stopped. `wpbl_games` carries both clocks, and only the combination "ours fresh, theirs stale" licenses pointing upstream, so the check reads `updated_at` BEFORE `source_updated_at` and reports our own outage as ours. Gated on the scheduled first pitch having passed, without which every future game on the calendar reports a broken feed (a row three days out has a month-old `source_updated_at` by construction). Live case that produced it: Aug 30, 2026, the league's record frozen at 21:54:31Z through a 23:30Z first pitch while our cron ran clean every two minutes
- Any question the boards do not already answer (the Find board on Stats) → [`src/wpbl/derive/finder.ts`](src/wpbl/derive/finder.ts), drawn by [`src/wpbl/FindView.tsx`](src/wpbl/FindView.tsx). A search over every stored box-score line: up to six `stat op value` conditions, all ANDed, plus team, opponent, home/away and the season slice. It returns TWO answers, the matching games and a tally of who matched most, because the second is the more interesting one and is free once the matching is done. **Tractable only because of the scale**: Stathead exists because MLB has millions of game lines and needs an index; this league's whole season is ~750, already cached app-wide, so the engine is a filter and a sort with no RPC and no new table. Three things to keep. **Every condition is AND** and that is a stopping point rather than an oversight: "five strikeouts and no walks" is a question people ask and the OR of it is not, and a boolean tree would cost the whole UI. **An unrecognized field matches NOTHING rather than being ignored**, because a dropped condition answers a wider question than the URL asked and a reader cannot see that it happened. And **innings are the one field whose typed unit differs from its stored one**: "4.2" is four and two thirds, parsed with `ipToOuts` rather than Number, which is why the value control is a text input and not `type="number"`. The query encodes into ONE query param (`q=so.gte.5~bb.lte.1`), readable and URL-safe unencoded, so a shared link looks like a question rather than a tracking string; `STATS_URL_PARAMS` in `src/wpbl/stats/address.ts` is what carries it past WpblApp's mount stamp. **Four grains since Nov 9, 2026**, all through the same engine in [`src/league/finder.ts`](src/league/finder.ts): a game, a season (lines summed, the only grain that asks rates), an inning (a pitcher's half-inning on Pitching, a team's half at the plate on Hitting) and a plate appearance (count, runners, outs, walk-off, and the runs of plays `hrrow`, `krow` and `retired`, each set only on a run's last plate appearance so a run of three is one match). The last two are built from the season's play log by [`src/league/inningLines.ts`](src/league/inningLines.ts), read only once one of them is picked; MLB has no play log, so its Find and search offer neither. The plate-appearance grain also takes a matchup (`batterId`, `pitcherId`; `bat` and `pit` in the address), since a trip to the plate is the one line that names both players; every other grain but a team's half-inning takes one player (`playerId`, `by`), which `finderPlayerAt` turns into the matchup's batter or pitcher and back as the grain changes. A name in a typed question is read by [`src/league/playerQuestion.ts`](src/league/playerQuestion.ts) against the roster the section hands the palette through the search bridge (`resolvePlayerQuestion`), and the rest of the question by `finderParse.ts` unchanged. Typed questions ("3 strikeouts in an inning", "back-to-back home runs") are read by `finderParse.ts`, where a bare "inning" is the inning grain unless its own number precedes it or "pitched" follows, the forms innings pitched is written in
- Which player a roster move recorded by name is (a draft pick with no `wpbl_players` row yet) → `joinMoves` in [`src/wpbl/rosterMoveNames.ts`](src/wpbl/rosterMoveNames.ts); a move is written through its `moveSubject`, since a pool addition's id is not a `wpbl_players` id
- A player's 2027 status (re-signed, traded, draft eligible, which team holds them), read by the player card, the rosters page and the Stats 2027 filter (`?roster=`, v1.264.0) → `rosterStatus` / `rosterStatuses` in [`src/wpbl/offseason2027.ts`](src/wpbl/offseason2027.ts), over `wpbl_roster_moves`. One source, so the three cannot disagree. A team means the players it holds for 2027, never a match on `teamId`: an unplaced player's status carries the 2026 team. `rosterFilterOffered` shows the filter on the 2026 board only, by calendar and schedule, so it is there from the first paint. Search's "2027 rosters" group is [`src/wpbl/searchRoster.ts`](src/wpbl/searchRoster.ts)
- A player's splits (platoon, base-out, count, inning, lineup spot) on the player page (v1.262.0) → [`src/wpbl/derive/splits.ts`](src/wpbl/derive/splits.ts), drawn by [`src/wpbl/player/Splits.tsx`](src/wpbl/player/Splits.tsx). Sums of Find's own `plateAppearanceLines`, so a split and the matching Find question always agree
- The best single GAME anybody had (the Bests board on Stats) → [`src/wpbl/derive/bests.ts`](src/wpbl/derive/bests.ts), drawn by [`src/wpbl/BestsView.tsx`](src/wpbl/BestsView.tsx), whose rows are [`GameLineRow.tsx`](src/wpbl/GameLineRow.tsx) shared with Find. Six hitting boards and four pitching ones, each ranking individual box-score lines rather than season totals: this is the league's record book, and it is the half of ROADMAP-WPBL #2 ("single-game records") that was buildable from what the mirror already holds. **It costs no fetch**: `fetchWpblAllLines` is cached app-wide and every line carries its own `game_id`, so the board is a sort over arrays the Stats tab already had. Four things worth keeping. **No qualifier**, because a counting stat over one game is not an estimate of anything and the sample IS the record; the day a rate board is added it needs a bar, and the bar belongs in `stats.ts` with the others. **Ties share a rank and the cut extends through one**, since a four-team league ties constantly (the strikeout record is held jointly) and publishing "the top five" while dropping somebody who did exactly what the fifth did is the one error a records board cannot make. **Finals only**, so a half-finished line cannot stand as a record; the cost is that a game whose status goes backwards drops off until it settles, which is visible and self-correcting. And **the team comes off the LINE, never the roster**, which is the section's standing identity trap. **There is deliberately no game score**: Bill James's formula spends 50 points before an out is recorded, and this league's longest outing is 5.1 IP, so it ranks a two-inning relief cameo (59) one point behind the season's best start (61). "Longest scoreless outing" is the part of that question a box score can settle without inventing a constant; the honest composite would price an outing against `derive/runExpectancy.ts`, which needs the play log this module does not fetch
- Who is having the best season, on one number a hitter and a pitcher can share (the MVP race card on Home) → [`src/wpbl/derive/mvpRace.ts`](src/wpbl/derive/mvpRace.ts), drawn by [`src/wpbl/MvpRace.tsx`](src/wpbl/MvpRace.tsx). Runs created at the plate plus runs saved on the mound, summed off `playRunValues`, so it is the same number the Run value board publishes rather than a second estimate of it. A box-score run estimator was prototyped and rejected for exactly that reason: a calibrated Base Runs fit prices a WPBL home run at +1.33 against the league's own +1.55, which would have put two "runs added" figures for one player on the same site. **Not WAR**: no replacement level, no positional adjustment, no fielding, and no baserunning (a steal carries no pitch sequence, so it belongs to no plate appearance and is credited to nobody). It is the only surface here that reads both sides of the ball, which is why a two-way player leads it while trailing on the batting board. Regular season only, for free: both engine functions run their input through `regularSeasonLines`
- Where the league's players come from, out of one free-text `hometown` column → [`src/wpbl/derive/hometowns.ts`](src/wpbl/derive/hometowns.ts), drawn by [`src/wpbl/LeaguePage.tsx`](src/wpbl/LeaguePage.tsx) at `/wpbl/league`. **Not a map, deliberately**: there are no coordinates in the payload and no honest way to invent them from a string where "Ontario, California, USA" and "Oakville, Ontario, Canada" share a word. One country shows at a time, picked from chips, and the rest are hidden with CSS rather than unmounted, because the page's 118 player anchors are part of the crawl path it exists for
- Who bats last in a postseason game, and where that is known from → the league's own website calendar, mirrored by [`scripts/sync-wpbl-site-calendar.mjs`](scripts/sync-wpbl-site-calendar.mjs) into `wpbl_site_games`, applied by `postseasonScheduleRows` in [`src/wpbl/derive/bracket.ts`](src/wpbl/derive/bracket.ts). **The stats feed cannot answer this**: it needs two teams before it will carry a game row, so it held no postseason at all until the seeds were set. The fallback is `POSTSEASON_SCHEDULE` in the same file, which states the same thing as a SEAT ("the higher seed bats last in games 1 and 3") and so is still true when the mirror is empty or unmatched. `npm run check-postseason` compares the two and goes red when the league moves a game
- Where a hitter puts the ball, out of a feed that publishes no hit location at all → [`src/wpbl/derive/spray.ts`](src/wpbl/derive/spray.ts), drawn by [`src/wpbl/SprayChart.tsx`](src/wpbl/SprayChart.tsx) on the player page. There is no coordinate anywhere in the league's data, so the direction is READ OUT OF THE SCORER'S ENGLISH in each play's narrative ("singled to left field", "grounded out p to ss to 1b", "doubled down the 3b line"), which places 99% of the season's 1,535 batted balls into eleven zones. **Zones, never coordinates, and the card says so**: scattering dots inside a wedge would invent precision the league never recorded, and when RetroWPBL's hit locations arrive the same zones gain real points inside them. Three traps are pinned in `spray.test.ts` because each one was wrong first: everything after the first semicolon is a RUNNER ("advanced to second" is not a batted ball), a fielding relay is a chain whose FIRST link is the direction, and "down the 3b line" is a ball into the left-field corner rather than one the third baseman fielded. A switch hitter gets a chart and no pull rate, since the feed records handedness only on the roster
- What a count is worth, off the only thing the feed records about every pitch → [`src/wpbl/derive/countValue.ts`](src/wpbl/derive/countValue.ts), drawn by [`src/wpbl/CountBoard.tsx`](src/wpbl/CountBoard.tsx) on the Run value board. `pitch_sequence` is on 2,222 plate appearances and priced against the run-expectancy table built from these same plays, so it is in THIS league's runs (a half-inning here is worth roughly double a major-league one). Two traps. **The stored `balls` / `strikes` columns include the deciding pitch**, so a walk is recorded 4-0 and a strikeout 1-3, counts the batter never stood in and 633 of 2,222 rows carry: the sequence is walked and clamped instead, the same answer as the `live_state` trap in src/wpbl/CLAUDE.md. And **`P` is the ball being put in play while the feed's own `pitch_events` calls it a pitchout** on all 1,563 of them, which would make this a league where a fifth of pitches are pitchouts; read the code, never the label. Measured: 0-0 is -0.01, 3-0 is +0.26, and the first pitch is worth 0.13 runs either way
- Which slice of the season a board is showing (the Regular season / Playoffs / Both switch on Stats) → `scopedLines` and `SeasonScope` in [`src/wpbl/season.ts`](src/wpbl/season.ts), passed as an optional last argument that DEFAULTS TO `regular` on every aggregate, so the OG share cards, the Discord `/player` card and the player pages publish exactly what they did before the switch existed. **The two slices fail in opposite directions and both are correct**: `regular` drops a game only on positive evidence (a feed rename costs a few games, never a blank standings page, as `countsInStandings` explains at length), while `postseason` KEEPS a game only on positive evidence, because "everything that does not look regular" is a definition of *unrecognized* and on that same rename it would republish all 30 regular-season games under a heading reading Playoffs. An empty playoff board is visibly broken and gets fixed; a full one made of the wrong games is invisible. `seasonScope.test.ts` pins both directions and the partition between them. The qualifier denominator moves with the scope too, or a hitter would need a full season's plate appearances to make a rate board in a three-game series
- Prediction/trivia question rules → [`src/wpbl/derive/predictions.ts`](src/wpbl/derive/predictions.ts), [`src/wpbl/derive/trivia.ts`](src/wpbl/derive/trivia.ts)
- Owner analytics (`/admin`, the `admin_*` RPCs) → [`docs/ADMIN_ANALYTICS.md`](docs/ADMIN_ANALYTICS.md)
- Who the 150 accounts are, what they read and what they have switched on → `admin_user_roster` ([`20260910004500_add_admin_user_roster_rpc.sql`](scripts/migrations/20260910004500_add_admin_user_roster_rpc.sql)), drawn by [`src/AdminUsers.tsx`](src/AdminUsers.tsx). **Every fact that describes a WPBL reader is in a table RLS'd to own-rows-only**, so the panel's predecessor read three tables from the browser and could only ever describe an MLB predictor. Same doc, §5, which also carries the counting rules (a push subscription is not reachability; a stray few events on the other section is not a split). Clicking a row opens `admin_user_detail` for that one account ([`src/AdminUserDetail.tsx`](src/AdminUserDetail.tsx)): what they do, where they go, who they look at, and what they came looking for and did not find. **`props->>'teamId'` is shared by both sections and they do not mean the same thing** (our slug against a StatsAPI integer), so the two lists drawn as WPBL objects are scoped with `admin_event_league` while the rest stays cross-section on purpose
- Android app / TWA plan, and the offline page it exists for → [`docs/ANDROID.md`](docs/ANDROID.md), [`public/sw.js`](public/sw.js)
- Brand icons (favicon, home screen, install tiles, social card) → [`scripts/make-brand-icons.py`](scripts/make-brand-icons.py), from [`public/logo.png`](public/logo.png)
- Player share cards, and why og:image is not the headshot → [`scripts/make-wpbl-share-cards.py`](scripts/make-wpbl-share-cards.py), from [`src/wpbl/portraits/`](src/wpbl/portraits/) plus the team colors in [`src/wpbl/constants.ts`](src/wpbl/constants.ts). **Rerun it after a trade**: the team on the art is the team the roster named the day it was generated
- Manager portraits for the awards ballot, cut out of the league's announcement graphics because the feed carries no manager at all → [`scripts/make-wpbl-manager-portraits.py`](scripts/make-wpbl-manager-portraits.py), writing [`src/wpbl/managers/`](src/wpbl/managers/). Carries the framing rule the roster art follows, so a new bench is a row in its table rather than a fresh crop by eye
- Why a 46px face does not decode a 512px file → `wpblPortraitSet` in [`src/wpbl/portraits.ts`](src/wpbl/portraits.ts), which hands `PlayerPortrait` a `srcset` of a 128 thumb and the 512, and lets the browser choose. The thumbs are generated by [`scripts/make-wpbl-portrait-thumbs.py`](scripts/make-wpbl-portrait-thumbs.py) into `portraits/thumbs/` and `managers/thumbs/`; **the 512s stay**, because they are the source for the share cards and the player page at 2x actually wants one. A browser decodes at natural size, so thirty ballot tiles were holding ~30MB of bitmap for pictures of a face. `portraitAlpha.test.ts` fails on a portrait with no thumb
- A league headshot newer than ours → `npm run portraits` ([`scripts/wpbl-portraits.py`](scripts/wpbl-portraits.py)) lists and imports them, against [`scripts/wpbl-portrait-sources.json`](scripts/wpbl-portrait-sources.json); News Watch's `site-headshot` source is what announces one
- Why every roster headshot has a transparent background → [`scripts/cut-out-wpbl-portraits.py`](scripts/cut-out-wpbl-portraits.py), keying the white studio paper out of [`src/wpbl/portraits/`](src/wpbl/portraits/) IN PLACE (the file is its own source; git is the only copy of what went in). `PlayerPortrait` fills its circle with the team color and draws the photo over it, so a headshot that keeps its white renders perfectly and is the one face on the page wearing no color. 65 of 118 were like that until Sep 10, 2026. **Run it when a new portrait lands**; `portraitAlpha.test.ts` fails on any bundled file with no alpha channel
- When a game starts, and which league source says so → `applyLeagueStartTimes` in [`src/wpbl/startTimes.ts`](src/wpbl/startTimes.ts). The stored `start_time` is a CENTRAL wall clock everywhere (one hub venue), converted to the reader's own zone at render by `formatGameTime`; nothing in the section prints a raw one. **The league's own calendar outranks the stats feed for a game still scheduled**, because the feed publishes a first pitch and then stops touching the row: on Sep 10, 2026 it had that night's semifinal an hour early for three days while `wpbl_site_games`, the league's published schedule and `POSTSEASON_SCHEDULE` all agreed on 6:00 PM. Applied in `WpblApp` (a second table the section must not wait on), and repeated in the bell and the push sender against their own reads
- Scoring validation + our play corrections → [`docs/PLAY_VALIDATION.md`](docs/PLAY_VALIDATION.md)
- Whether our BATTING LINES are right, as opposed to faithfully mirrored → [`scripts/check-wpbl-retro-stats.mjs`](scripts/check-wpbl-retro-stats.mjs), against RetroWPBL. Everything else validates the feed or our copy of it; this is the only thing that can disagree with the league and be right. Baseball Reference carries the WPBL too and is not usable for it: 403 to automated fetchers, and their terms forbid automated collection
- Whether our SEASON TOTALS match the league's own → `npm run check-league-stats` ([`scripts/check-wpbl-league-stats.ts`](scripts/check-wpbl-league-stats.ts)), against the season lines on the league site's player pages (regular season and postseason; batting, pitching with ERA, fielding). Run by hand once or twice a season, not on a schedule: it reads web pages, slowly, because the site's Cloudflare cuts off a fast loop. The only check that would have caught the ERA-per-9 mistake. First run, Nov 23, 2026: all 118 players agree on every count and rate; the league side has gaps of its own (players traded mid-season counted only before the trade, four pages that print nothing, SV and DP never filled). The box score's own `obp`/`slg`/`ops`/`whip` are no substitute: they are that one game's rates, and its `whip` reads "3.1" innings as 3.1
- Where TrackMan can still come from, and what is already gone → [`scripts/listen-wpbl-tracking.mjs`](scripts/listen-wpbl-tracking.mjs). We hold **every 2026 final**, the 30 regular-season games and the 10 playoff games (10,849 rows, Dec 8-10, 2026; 766 rows from the Aug 2 and Aug 3 games before that), and the counts below are from those two: every pitch (release speed, spin, extension, break, plate location, pitch type), and 150 batted balls with **exit speed and launch angle, 126 of them with a projected distance** (`raw->>'distance'`, equal to `/hits`' `projected_distance` on all 126). **`kind` is not the batted-ball flag**: it reads `hit` on 89 of the 150 and `pitch` on the other 61, outs and singles among them, so a reader asks for an exit speed or a distance instead (as the board's views do). With the league's key (Dec 8, 2026) `/activity` answers for every game. **Two kinds of reading are the radar's mistakes** and are dropped (the reading, never the row) by `wpbl_tracking_events` and by `trustedSpin`/`trustedExit` in `src/wpbl/trackingReadings.ts`: spin at or above 3,000 rpm (read at about twice its rate) and an exit speed over 105 mph below -20 degrees (a ball driven into the ground). `vertical_break` and `horizontal_break` are in **inches** though every row's `distance_unit` says feet (a 2026 fastball's vertical break averages -44.8, beside a 5.3 extension that is feet), and the vertical one is total break, gravity included, not the induced break MLB sites print. Without it, everything REST was retested on Sep 7, 2026 and is closed: `/activity` 401, `tracking_activity` absent from the boxscore under every include-style parameter, `/v1/pitches` `/v1/activity` `/v1/tracking` `/v1/trackman` 404, nothing tracking-shaped anywhere in `/v1/games`. What is open is the league's own WebSocket, which is why the listener exists
- How the Tracked board prices a ball in play (xBA, xSLG, xwOBA), and whether the model is any good → [`src/wpbl/derive/expectedStats.ts`](src/wpbl/derive/expectedStats.ts), checked by `npm run expected-check` ([`scripts/check-wpbl-expected.ts`](scripts/check-wpbl-expected.ts)): the settings sweep, calibration by region, split-half reliability and the season's biggest gaps. A kernel fit to every tracked ball in play the league has, read through `wpbl_pitch_links` (code P) embedding `wpbl_tracking_events` (`fetchWpblPricedBalls`), with each ball's result from the corrected play log. Rerun it after a season of new radar, before changing a setting
- How the Tracked board grades a pitcher's stuff (expected whiff rate by pitch type), and why it is whiffs and not runs → [`src/wpbl/derive/stuff.ts`](src/wpbl/derive/stuff.ts), checked by `npm run stuff-check` ([`scripts/check-wpbl-stuff.ts`](scripts/check-wpbl-stuff.ts)): out-of-sample fit by game, reliability, and a half-season predictive test; `--target runs` repeats them on each pitch's run value (`pitchWorths` in `derive/pitchValue.ts`). A kernel fit to the season's swings, from the pitches the discipline cards already read (`fetchWpblGamesPitches`). Rerun it after a season of new radar, before changing a setting
- Whether the mirror still matches the league feed, and how a late correction reaches us at all → [`scripts/check-wpbl-drift.mjs`](scripts/check-wpbl-drift.mjs). `wpbl-ingest` never re-reads a game once it is stored final unless something reopens it, and the only thing that does on a schedule is the late-TrackMan backfill (finals under 21 days old with no tracking rows). The league keeps revising box scores well past that, and its `/games` list hides it: `updated_at` there freezes at `completed_at` while the boxscore's own `source_updated_at` moves for weeks
- What ERA is divided by, and why it follows the league rather than the arithmetic → `ERA_BASIS_CANONICAL` in [`src/wpbl/stats.ts`](src/wpbl/stats.ts) (stored value, never a setting) with the reader's override in [`src/wpbl/EraBasisContext.tsx`](src/wpbl/EraBasisContext.tsx) (display only). **Per 7 since Sep 3, 2026, per 9 before that**, because the league changed and this follows it. The reasoning and the sources are the Aug 26 and Sep 3, 2026 entries in [`ROADMAP-WPBL.md`](ROADMAP-WPBL.md)
- Which position a player is listed at (the season overrides the roster) → [`src/wpbl/positions.ts`](src/wpbl/positions.ts), shared by the site, the unfurl card and the Discord bot
- Where any of it came from, and whose it is → [`src/wpbl/sources.ts`](src/wpbl/sources.ts), drawn by [`src/wpbl/SourcesPage.tsx`](src/wpbl/SourcesPage.tsx) at `/wpbl/sources`. Seven sources, each with what was taken, where it renders and **the basis for using it**, which for the two writers and RetroWPBL is permission alone, each with its date. **A credits page and not a links page**: every entry is something the site actually uses, and the day it grows an "other sites you might like" section it becomes a link farm and stops being worth linking to, which is the point of having it (docs/BACKLINKS.md: inbound links are the remaining constraint, and the honest way to ask for one is to have given one). A sibling of `/wpbl/league` for the same reason the glossary is, plus one of its own: its job is to be CITED, and an anchor inside someone else's page is not a thing you send. It does NOT replace the credit beside the content, which is what stops a reader mistaking somebody else's work for ours. Footer link, no nav pill. The Terms page keeps its accuracy statement and points here for the detail
- The same for MLB → [`src/mlb/statGlossary.ts`](src/mlb/statGlossary.ts) (terms, `MLB_RULES`, the groups), drawn by [`src/mlb/GlossaryPage.tsx`](src/mlb/GlossaryPage.tsx) at `/mlb/glossary`, linked from the footer, the More menu and every stat tooltip on the player card. The qualifying bar it quotes is [`src/mlb/qualify.ts`](src/mlb/qualify.ts), the one constant every board applies
- How a pitcher earns a win, why an inning ended, what an abbreviation means → [`src/wpbl/glossary.ts`](src/wpbl/glossary.ts), drawn by [`src/wpbl/GlossaryPage.tsx`](src/wpbl/GlossaryPage.tsx) at `/wpbl/glossary`. **The one page here answering a question with no other answer on the web**, which is why it is a sibling of `/wpbl/league` and not a section of it: one URL cannot rank for both "where the players came from" and "WPBL rules". Footer link, deliberately no sixth nav pill. It is also the single source for the stat definitions that Home, StatsView, Game Center and the player card all abbreviate, which used to be explained on PlayerDetail and nowhere else
- Which copy of a duplicated game survives, and why deciding it on the id was a coin flip → `bestTwin` in [`supabase/functions/wpbl-ingest/games.ts`](supabase/functions/wpbl-ingest/games.ts), pinned by [`src/wpbl/__tests__/ingestTwins.test.ts`](src/wpbl/__tests__/ingestTwins.test.ts). It DELETES the losing copy, so it is dependency-free and testable from the app's runner for the same reason `names.ts` is
- Which TEAM a player counted for (the line overrides the roster, because people get traded) → the `team_id` on each box-score line and play; the rules that recognize a trade are `tradeMatch` / `teamMoveWins` in [`supabase/functions/wpbl-ingest/names.ts`](supabase/functions/wpbl-ingest/names.ts), and `wpbl_merge_players(keep, dupe)` folds a duplicate back into one person
- iOS / App Store plan, and the Universal Links file already live ahead of the app → [`docs/IOS.md`](docs/IOS.md), [`public/.well-known/apple-app-site-association`](public/.well-known/apple-app-site-association)
- The Substack mirror (why it runs on Supabase and not Actions, and why no body text is stored) → [`docs/READING.md`](docs/READING.md)
- SEO work that is not code (backlinks: who to contact, and the drafts) → [`docs/BACKLINKS.md`](docs/BACKLINKS.md)
- Archive gallery: which photos ship, and the approval gate → [`docs/COMMONS_PHOTOS.md`](docs/COMMONS_PHOTOS.md)
- What a finished game looks like on a public timeline, and why it is an image rather than a table → [`src/wpbl/derive/blueskyRecap.ts`](src/wpbl/derive/blueskyRecap.ts) and [`scripts/post-wpbl-bluesky-recaps.ts`](scripts/post-wpbl-bluesky-recaps.ts)
- What a game about to start looks like on a public timeline, and why it carries a wall clock rather than a countdown → [`src/wpbl/derive/blueskyGameStart.ts`](src/wpbl/derive/blueskyGameStart.ts) and [`scripts/post-wpbl-bluesky-game-start.ts`](scripts/post-wpbl-bluesky-game-start.ts)
- What a shop drop or restock looks like on Bluesky, and why the links go in the replies → [`src/wpbl/derive/blueskyShop.ts`](src/wpbl/derive/blueskyShop.ts) and [`scripts/post-wpbl-bluesky-shop.ts`](scripts/post-wpbl-bluesky-shop.ts)
- Finding the people already asking where to follow a game (which platforms permit it, which need a credential, why a comment is judged differently from a post, and why the job never replies) → [`scripts/watch-wpbl-mentions.mjs`](scripts/watch-wpbl-mentions.mjs) and the "mention watcher" section of [`docs/DISCORD.md`](docs/DISCORD.md)
- Live notes, every first, record, milestone and streak a game produces (the engine, WPBL's reader of the scorer's words, and the 2026 backtest that sets the public bar) → [`src/league/liveNotes.ts`](src/league/liveNotes.ts), [`src/wpbl/derive/liveNotes.ts`](src/wpbl/derive/liveNotes.ts) and [`scripts/live-notes.ts`](scripts/live-notes.ts), run as `npm run notes`; the owner console (every note of a game, filters, evidence, copy as a post, posted marks in `wpbl_note_posts`) → [`src/wpbl/AdminLiveNotes.tsx`](src/wpbl/AdminLiveNotes.tsx), `/admin` → Notes
- Game replay, a final played back pitch by pitch with its notes (owner only) → the frames [`src/wpbl/derive/gameReplay.ts`](src/wpbl/derive/gameReplay.ts), the stored notes and odds [`src/wpbl/derive/storedReplay.ts`](src/wpbl/derive/storedReplay.ts) (`npm run replays`), the screen [`src/wpbl/replay/`](src/wpbl/replay/), `/admin` → Replay; [docs/GAME_REPLAY_PLAN.md](docs/GAME_REPLAY_PLAN.md)
- Offseason Visuals, the share series for Bluesky and Reddit (the series frame, three output sizes, frames rendered with resvg and piped into ffmpeg, and a starter to copy) → [`scripts/visuals/kit.ts`](scripts/visuals/kit.ts), run by [`scripts/make-visual.ts`](scripts/make-visual.ts) as `npm run visual -- <slug>`; the list of ideas is in ROADMAP-WPBL.md
- The three non-league feeds each live where a reader looks for them, not in one shared card: the
  writing on its own page (`/wpbl/reading`, [`src/wpbl/ReadingPage.tsx`](src/wpbl/ReadingPage.tsx)),
  the Commons archive as a category of the photo gallery, and the video on its own page
  (`/wpbl/watch`, [`src/wpbl/WatchPage.tsx`](src/wpbl/WatchPage.tsx)) and on each game and player.
  Each video has its own page at `/wpbl/watch/<YouTube id>` ([`src/wpbl/WatchVideoPage.tsx`](src/wpbl/WatchVideoPage.tsx)),
  with a real 404 from [`functions/wpbl/index.ts`](functions/wpbl/index.ts). Every surface plays through
  [`src/wpbl/watch/YouTubePlayer.tsx`](src/wpbl/watch/YouTubePlayer.tsx), on the IFrame API, which records
  progress per browser ([`watch/progress.ts`](src/wpbl/watch/progress.ts)) and reports the end of a video.
  Best games and Biggest plays ([`watch/rankings.ts`](src/wpbl/watch/rankings.ts)) rank by the win model, and
  read the play log only once a reader comes near them ([`watch/useWatchRankings.ts`](src/wpbl/watch/useWatchRankings.ts)).
  The old league-page "media shelf" hid all three behind a collapsible segmented card.
- The WPBL pages that are not tabs, in order, for the More menu, its phone sheet and the footer →
  [`src/wpbl/morePages.ts`](src/wpbl/morePages.ts). One list, so the three cannot drift
- What is happening in a game right now (Game Center's Live tab: the count as a scoreboard band, the bases with the runners NAMED, the batter/pitcher matchup with each one's line in this game, the last play, and the win-probability chart under it) → [`src/wpbl/LiveGameView.tsx`](src/wpbl/LiveGameView.tsx), fed by `deriveSituation` in [`src/wpbl/Live.tsx`](src/wpbl/Live.tsx). Three things about the feed shape it and are written up in that file's header: `live_state.first_base` is a runner's NAME rather than a flag (the header strip's 34px glyph throws it away with a `!!`); there is no id for the batter or the pitcher, so both are matched by name against the rosters the modal already holds and the match is built to fail rather than guess; and the feed publishes counts that cannot exist between at-bats, so the bulbs clamp
- Replaying a finished game as a live one, for local work on any of the above → [`src/wpbl/dev/devLiveGame.ts`](src/wpbl/dev/devLiveGame.ts), driven from the dev gear. **It reaches the app through a slot in [`api/core.ts`](src/wpbl/api/core.ts) (`installWpblReadOverlay`) that `DevSettings` fills in, never an import the other way**: the simulator is reachable only from `DevSettings`, which is absent from the production bundle, so everything behind it goes too. An import from the read path into a dev module would have to survive on tree-shaking, and `mlb/dev/devSim.ts` is in the shipped bundle today for exactly that reason. The install itself is wrapped in `if (import.meta.env.DEV)`, because a bare call at module scope is a side effect that makes the file unremovable. Everything it publishes is derived from the plays the league actually logged; the box score is NOT replayed (one cumulative row per player, nothing to rewind to) and the panel says so
- Local-dev-only controls (the surface settings, device sim, simulated login, notification tester, the WPBL Discord-invite undo, the live-game simulator above) → [`src/dev/DevSettings.tsx`](src/dev/DevSettings.tsx), gated on `import.meta.env.DEV`. **Anything it reaches into has to be import-light**: App.tsx imports that file eagerly while both sections are `lazy()`, so a convenience import from inside `MlbStats`/`WpblApp` pulls that section's chunk into the main bundle for every visitor, in production, to serve a control that only exists in dev. That is why the invite's dismissal key and its undo live in their own [`src/wpbl/discordInvite.ts`](src/wpbl/discordInvite.ts) rather than in Home
- Edge functions → [`supabase/functions/`](supabase/functions) · Cloudflare Pages functions → [`functions/`](functions)
- Cron script logic → [`scripts/*.mjs`](scripts) · the Discord recap poster is TS
  ([`scripts/post-wpbl-discord-recaps.ts`](scripts/post-wpbl-discord-recaps.ts)), bundled at CI
  time so it can share the site's recap engine; its message lives in
  [`src/wpbl/derive/discordRecap.ts`](src/wpbl/derive/discordRecap.ts)
