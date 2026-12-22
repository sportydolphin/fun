# Controls audit and plan (Dec 12, 2026)

Pull request 1 (Stats) built Dec 13, 2026 (v1.362.0); pull request 2 (the rest of the site) built Dec 22, 2026 (v1.411.0). Every control on the WPBL pages at 390px and 1440px, read off production
with Playwright (`[aria-pressed]`, `select`, `[aria-haspopup]`, `[aria-current]`, switches), and
the code that draws them. MLB is out of scope (sunset, see ROADMAP-PRIORITIES); it shares
`PillGroup`, `FilterSelect` and `SheetTrigger`, so a change to those is swept on `/mlb` too.

## What is wrong

1. **The phone's view switch is at the foot of the board.** On the Players and Teams full table,
   Standard / Advanced / Situational / Win Prob / Tracked is a pill row under the last row, and it
   scrolls sideways (Tracked is cut off at the edge on a 390px phone). The control that changes the
   columns sits below the table it changes, beside "Ranked list", which is the same kind of choice
   (what shape the board takes) drawn a third way.
2. **The desktop bar changes a control's form by board, not by width.** `useRowFit` in
   `stats/ControlBar.tsx` folds seven controls one at a time as the row fills, so at 1440 the same
   control takes different forms on different boards:

   | Control | Teams, Bests, Charts, Pitch by pitch | Players, Leaders |
   |---|---|---|
   | View | pills | select |
   | Regular season / Playoffs / Both | chips | select |
   | Team | (none) | select at 1440, chips when the row has room |

   Moving between boards turns chips into selects and back. The fold order has been reworked five
   times (Nov 9, Nov 12, Nov 21, Dec 5, Dec 12) as each new control joined the row.
3. **One idea, many looks.** Across the site:

   | Idea | Forms in use |
   |---|---|
   | Regular / Playoffs / Both | Stats chips or select (desktop), sheet rows (phone), `SegNav` (player page, series, matchups), `PillGroup` "Regular season / Postseason" (season page) |
   | Team filter | chips "All / BOS" (Stats), select "All teams" (Stats folded, Charts phone, Watch), chips "BOS LA NY SF" (Charts desktop), `SegNav` (matchups), chips "Hunters (12)" (Reading), sheet rows with badges (Stats phone) |
   | Qualified | "✓ Qualified" chip (Players bar), "Qualified" toggle in the card (Charts), "All / 20+ PA" chips in the card (Draft), Qualified / Everyone rows (phone sheet) |
   | Side of the game | "Overall / Hitting / Pitching / Fielding" `PillGroup` (Stats), "Batting / Pitching" `SegNav` (player page), "Batting / Pitching / Fielding / Overall" (glossary, other order), selects (Find on a phone) |
   | Sort | sheet (Stats phone), column headers (Stats desktop), `SegNav` "Team / Name / Number" (Players index) |
   | A menu | `FilterSelect` chip, `SheetTrigger` pill, `SeasonPicker` "2026 ▾", Photos' "Who's in it ▾" |
   | On / off | `FilterChip` (most), MUI `Switch` (game page "Show only the plays that scored", Scorigami, next game card) |

   `PillGroup`'s own header says `SegNav` is for navigation and `PillGroup` for a setting on the data;
   five pages use `SegNav` for a setting.
4. **Stats boards keep some filters in the board instead of the bar.** Charts draws Qualified and
   the team chips inside its card, Draft its "All / 20+ PA", so on a phone those boards have a
   Filters pill in the bar and a second set of filters below it.
5. **Phone filters hide behind Sort.** On Players and Teams the one pill reads "Sort OPS", and Team,
   Position, 2027 and Qualified are a tab inside its sheet; the dot is the only sign they exist.

## The grammar

One form per job, decided by what the control is, never by how much room a board has left.

| Job | Form | Component |
|---|---|---|
| Which page or board | Underline tabs | `PageTabs` (`sub` for a second level) |
| Which side of the game | Segmented switch, first, same place on every board | `PillGroup` |
| A short setting on one block (2 or 3 options) | Segmented switch beside the block's title | `PillGroup` |
| Any other choice of one (View, Season, Games, Team, Position, 2027, Sort) | Dropdown chip: "Label ▾", lit when off its default | `FilterSelect`; a sheet where the options need badges, groups or hints (Sort, phone filters), behind the same closed look |
| On / off | Toggle chip, "✓" when on | `FilterChip` |
| Several filters with no room | One "Filters" chip with a count, opening a sheet (phone) or a popover (desktop) | `SheetTrigger` |
| A shelf that swaps the content (Watch, Photos) | Underline tabs | `PageTabs sub` |

`SegNav` keeps navigation only: the game page's Recap / Box Score / Play-by-Play / Pitch Data and the
section bar. MUI `Switch` stays in Settings only.

Words, everywhere: **Hitting** (not Batting), **Playoffs** (not Postseason), **Regular season** in a
dropdown and **Regular** in a three-way switch, sides in the order Overall, Hitting, Pitching,
Fielding.

## Stats on a phone

Two pinned rows, both above the board:

```
Leaders  Players  Teams  Bests  Find  Analysis      (scrolls away, as now)
[ Overall | Hitting | Pitching | Fielding ]         (pinned, full width)
[Standard ▾]  [Sort xwOBA ▾]  [Filters · 2]         (pinned)
┌ board ─────────────────────────────────────┐
│ ...                                         │
└ 16 players · CSV · Copy ────────────────────┘
```

- **View ▾ folds in Ranked list.** Its options: Ranked list, then a "Table" group with Standard,
  Advanced, Relief, Situational, Win Prob and Tracked (disabled with its hint when off). The
  "Full table / Ranked list" button at the foot goes. The ranked list already sorts by any column,
  so the column sets only mean something in the table. `useFullTable` is shared with Find, which
  keeps its own button.
- **Filters gets its own pill**, with the dot it already drew when a filter is off its default,
  opening the sheet on its Filter tab. Sort opens it on Sort. The sheet itself stays.
- **The side switch takes its own row**, full width (`fill`), so four sides are four equal targets
  instead of a dense pill squeezed beside Sort.
- **Net height is about zero on the full table.** The new pinned row (about 40px) replaces the
  foot's view row, which is the same height; the capped board keeps its rows. The ranked list
  scrolls the page, so the row costs nothing there.
- **Every board draws the second row**, so the board does not jump between tabs. Leaders and Bests:
  `[Filters]`. A fixed-slice board (Run value, Draft): its slice as a label, as the desktop does.
  Umpires has no side: the first row holds the slice label.
- **Narrow phones and Large text:** a row that does not fit wraps. A sideways scroller would clip
  the focus ring, and the board pins to the bar's measured bottom, so a taller bar costs a row of
  the table, never its headers. Nothing changes form.

## Stats on a desktop

```
Leaders  Players  Teams  Bests  Find  Analysis
[ Overall | Hitting | Pitching | Fielding ]   [2026 ▾] [Regular season ▾] [All teams ▾] [All positions ▾] [2027 ▾] [✓ Qualified]
┌ Standard  Advanced  Situational  Win Prob  Tracked ─────────────── CSV · Copy ┐
│ PLAYER        G   PA   AB ...                                                  │
```

- **View moves out of the bar to the top edge of the table**, as underline sub tabs (drawn over an
  empty board too, so a view with no rows still has a way back). The export links stay in the foot. It changes that table's columns, so it sits on the table, where FanGraphs and
  Savant put the same choice. It also takes the widest control out of the bar.
- **Every filter is a dropdown chip, always.** No chips-to-select fold. A board that does not take
  the filters does not draw them (drawing them disabled was tried for the slice and taken back on
  Dec 7, 2026); the side switch stays first and the filters stay at the right edge, so nothing else
  moves.
- **Three folds, not seven:** the side switch's padding, then Team, Position, 2027 and Qualified
  together into the Filters pill and its sheet (at 960 they fold, at 1280 they fit), then the year
  menu into that sheet.
- Column headers stay the sort.

## The Stats boards' own controls (kept)

Looked at for moving into the bar and left on their charts, because each is a setting of that chart,
not a filter of the board:

- **Charts:** the team chips highlight a team's dots (and the "Teams" toggle draws the team
  averages); nothing is filtered out, so a bar filter that left every player on the plot would read
  as broken.
- **Draft:** "All / 20+ PA" is the chart's sample cut, not the qualifying bar.
- **Tracked:** "Above expected / Below expected" is that card's setting.
- **Find:** unchanged. A tool's first choices belong in its form; its side switch drops Overall on
  purpose (axes.ts).

## The rest of the site

| Page | Now | Change |
|---|---|---|
| Player page | `SegNav` "Batting / Pitching"; `SegNav` "Regular / Playoffs / Both" | "Hitting / Pitching" (role pager keeps its swipe); slice as `PillGroup` |
| Series, Matchups | `SegNav` slice; Matchups also `SegNav` view and `SegNav` team row | `PillGroup` slice and view; Team ▾ dropdown |
| Players index | `SegNav` sort "Team / Name / Number" | "Sort Team ▾" dropdown chip |
| Game page (desktop) | MUI `Switch` "Show only the plays that scored" | "Scoring plays" toggle chip |
| Watch | 7 shelf chips, Team select | Shelves as `PageTabs sub`; Team ▾ unchanged |
| Photos | 4 shelf chips, custom "Who's in it ▾" menu | Shelves as `PageTabs sub`; menu takes `FilterSelect`'s closed look |
| Reading | writer chips and team chips with counts | Writer ▾ and Team ▾ dropdowns |
| Season page | `PillGroup` "Regular season / Postseason" | "Regular / Playoffs / Both" |
| Glossary | "Batting / Pitching / Fielding / Overall" | "Overall / Hitting / Pitching / Fielding" |
| Standings, Teams, Team page, Compare | `SeasonMenu` only | `SeasonPicker` takes the dropdown chip look |
| League, Team page radar, in-card stat pickers | `PillGroup` | unchanged |

## Pull requests, in order

Two, because each run is about 17 minutes of CI and a flake restarts it. Each is opened as a draft,
with the full local sweep of what it touches run first, and readied once (CLAUDE.md). They are two
because they could need reverting apart: the first rebuilds one control bar, the second touches a
dozen pages.

1. **Stats controls, phone and desktop.** View and Filters on top on a phone, one form per control
   on a desktop. `ControlBar.tsx`, `shared.tsx` (`BoardFooter` loses the view row and the list
   button; `ViewTabs`), `SeasonTable.tsx`, `Skeleton.tsx` (the loading bar draws the same rows),
   `StatsView.tsx`, `TriggerSelect` in `SheetTrigger.tsx`, disabled tabs in `PageTabs.tsx`. Rewrites the
   `BEHAVIOR_BOARDS` steps in `scripts/layout-sweep.mjs` that click chips by text ("Both", "NY") and
   the `data-one-row` check. Local sweep before it leaves draft: every `/wpbl/stats` route with
   `--shift`, the layout pass at 375, 390, 960, 1280 and 1440, `--text large`, `--behavior`,
   Firefox and `--zoom`.
2. **Site words and forms, and the grammar written down.** The table above, plus the grammar in
   `src/CLAUDE.md` with one line in the index, so the next control lands in its form. Local sweep of
   every route it changes, both sections (the shared primitives reach `/mlb`).

Addresses do not change (`side=`, `cols=`, the slice, `team=`), so links and analytics keep working;
`WPBL_PAGE_CONTROL` events keep their `control` names.

## Decisions for you

1. **Hitting or Batting** as the one word. Stats and the season page say Hitting; the player page and
   glossary say Batting. Stat sites mostly say Batting (Baseball-Reference, FanGraphs, ESPN); MLB.com
   and the MLB app say Hitting. Recommended: Hitting, the word most of this site already uses.
2. **Ranked list inside View ▾**, or kept as its own toggle in the second row. Recommended: inside.
3. **Desktop view as tabs on the table** or as a dropdown in the bar like the phone. Recommended: tabs.
4. **Two pinned rows on a phone.** Recommended, since the foot loses a row of the same height.
