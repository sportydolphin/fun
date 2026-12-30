# CI and the test loop

What runs on a pull request, what each check is protecting, and what to do when one goes red.
Read this before changing `.github/workflows/ci.yml`, `vite.config.js`'s `test` block,
`eslint.config.js`, or `scripts/layout-sweep.mjs`.

## The gate

`main` takes changes only through a pull request (`.github/rulesets/main-pull-requests.json`),
squash-merged, and Cloudflare deploys whatever lands. The ruleset requires two checks **by name**:

| Check | Job in `ci.yml` | What it runs | Typical time |
|---|---|---|---|
| `check` | `check` | `npm ci`, typecheck, lint, the tests, the production build, the bundle budgets (`npm run size`, [below](#bundle-budgets)), then the code the build never sees (below) | about 3 min |
| `layout` | `layout` | nothing itself: passes only if every `layout` slice did | seconds |

`layout 1/18` to `layout 18/18` are the layout sweep split by route, run in parallel, and each
runs every pass over its routes in turn, one step per pass: the default sweep, the pages a second
season changes ([below](#a-second-season)), then the same pages in Firefox, zoomed in and by keyboard
([below](#firefox-zoom-and-the-keyboard)). `layout extras` runs the passes that name their own
routes: the flag-gated routes, board filters surviving a reload and Back
([below](#filters-survive-a-reload-and-back)), `npm run shot`, and search speed on a production
build ([below](#search-speed)). A step after a failed one still runs, so one red pass does not
hide the others. **Each pass has ten minutes** (`timeout-minutes` on its step, about twice the
slowest, Dec 4, 2026): a pass that hangs fails alone and the slice goes on to the next, where the
hang once held the whole job until its thirty-minute limit.

**Nineteen slices, because a public repository runs 20 jobs at once.** Until Dec 2026 each pass
had slices of its own, 39 in all, so half of every run's slices queued behind the other half: on
Dec 1, 2026 a sweep whose slowest slice took 9 minutes took 17 to 28. Nineteen and `check` fit in
one wave, pay the setup (`npm ci`, the dev server) 19 times rather than 39, and let four passes
share the routes the dev server has already transformed. Raise the count only while `check`, the
slices and `changes` still fit in 20; past that, the wave splits again. Four slices took about 9
minutes each on Oct 14, 2026, nearly all of it the sweep's fixed waits, which stay as they are. **Which slice is slowest is the runner, not its routes**, so do not
rebalance the slices by route. The same routes took 2m54s and 5m44s on two runs, every route costs
between about 80 and 150 seconds, and a route's cost on one run barely predicts its cost on the next
(correlation 0.31 across 45 routes). The `layout` job exists because a matrix reports one check per slice under its own
name, and the ruleset can only require a fixed name. It runs under `success() || failure()`, which is `always()` short of a canceled run: a job whose needs
failed is otherwise skipped, and a skipped required check counts as passing. Not `always()`, which
it was until Dec 4, 2026: a canceled run (a draft marked ready, a push on top of a run) then ran it
after the cancel and printed `test "cancelled" = success`, a red `layout` beside the live run's on
10 of 75 attempts. Now it is canceled with its run, which is neither red nor passing. Never let it
pass on a canceled run: the canceled run's `layout` lands on the same commit after the new run has
started, and a green there could merge a pull request nothing has swept. **Rename a job and
you rename the check the ruleset waits for**, so every pull request waits forever.

**What a pull request sweeps: nothing, one section, or everything** (Dec 4, 2026). The `changes`
job lists the pull request's files and [`scripts/sweep-scope.mjs`](../scripts/sweep-scope.mjs)
places each one against the import graph of `src/` and `shared/`:

| Scope | When | Slices |
|---|---|---|
| none | every file is docs, `scripts/`, `.github/`, `supabase/`, a test, the changelog or `version.ts`, a Pages Function or `_redirects`, or code only `/admin` and the legal pages load | one, whose steps all skip |
| `wpbl` | code that only WPBL's routes load (a page `App.tsx` routes to, or `WpblApp` and below) | 12 and extras, `--section wpbl` |
| `mlb` | code that only MLB's routes load (`MlbStats`, the views `lazyViews.ts` routes to) | 7 and extras, `--section mlb` |
| all | the shell (`main.tsx` and what it imports statically), both sections, or anything the script cannot place | 18 and extras |

Code a section's folder holds is not that section's when the shell loads it from outside a router:
MLB's player search runs in WPBL's search box and the portraits draw in its previews, so both sweep
everything. A new folder counts as everything until the script says otherwise, and so do the sweep
itself (`scripts/layout-sweep.mjs`, `scripts/shot.mjs`, `scripts/fixtures/`), the scope script and
`ci.yml`. A renamed file counts under its old name too. Of 200 merged pull requests, 24 would have
swept nothing and 16 WPBL alone. A narrowed sweep keeps each slice about four routes, so it is no
faster on its own; what it saves is job slots, which the next pull request's sweep was queued for.
The script fails toward sweeping, and what it cannot see (an import with a computed path, which the
app does not use) is caught by the push to `main`, which always sweeps everything when it sweeps.
`changes` prints the scope each file got.

**A draft pull request runs `check` and no sweep** (Dec 4, 2026). The sweep takes 19 of the
account's 20 job slots, so a draft opened early for its preview link held them all. Its `layout`
check fails with "A draft is not swept" rather than passing on nothing; marking the pull request
ready starts the sweep. Open a pull request as a draft (`gh pr create --draft`) while it is still
changing, and mark it ready (`gh pr ready`) once, when it is done.

**A push to `main` that a merged pull request made sweeps only if that pull request's sweep saw other
code.** A pull request's run checks its branch merged onto `main` as it stood when the run began, so
when the merge's parent had landed before the pull request's last passing run, the squash commit is
the tree that run swept, and a second sweep could only repeat it (80 of 200 runs in Nov 2026 were
such pushes). Otherwise, and on every push no pull request made (the scheduled jobs), it sweeps.
`changes` prints the times it compared. The slices skip their steps rather than the whole job on purpose: a skipped
job fails the `layout` test, and a required check that never reports leaves the pull request waiting.

**The lockfile.** Every workflow runs Node 24 with npm 11, `.nvmrc` says 24, and `devEngines` in
package.json makes any other npm refuse at install with `EBADDEVENGINES`. That alone did not fix
Oct 14, 2026, when every check failed in seconds on `Missing: @emnapi/core from lock file`: npm on
Windows leaves `@napi-rs/wasm-runtime`'s optional `@emnapi/core` and `@emnapi/runtime` peers out of
the lockfile's top level, and npm on Linux requires them, so any `npm install` on a Windows machine
broke CI again. Both are now devDependencies, which puts them in the top level on every platform;
nothing imports them, so knip is told to ignore them. Another `Missing: X from lock file` is the
same bug: add X to devDependencies the same way.

**A branch is kept current by `pr-sync.yml`.** The ruleset does not require a branch to be up to
date, so after each pull request lands that workflow merges `main` into every open pull request set
to auto-merge (their checks re-run on the result), and comments on any that now conflict, since a
conflicting pull request otherwise waits on auto-merge with no notice. It merges rather than
rebases, so a local copy of the branch needs a `git pull` before its next push.

**Two TypeScripts are installed, on purpose.** `npm run typecheck` runs TypeScript 7, the native
compiler, installed as `typescript-7` (an npm alias): it checks the project in about 2 seconds
against 13 for TypeScript 6. `typescript` itself stays at 6.0 because typescript-eslint loads the
compiler's JavaScript API to parse, TS 7 has none, and typescript-eslint 8 accepts nothing past
6.0. Your editor uses 6.0 too. Both read the same `tsconfig.json`, so it must satisfy both: no
`moduleResolution: "node"`, which 6.0 deprecates and 7 removed. When typescript-eslint supports 7,
drop the alias and point `typescript` at 7.

After the build, `check` looks at the three kinds of code that deploy or run somewhere other than
the site, each of which used to fail only there:

- **Pages Functions** (`npm run check-functions`): bundled the way Cloudflare bundles them. `tsc`
  reads `functions/` already, but cannot see an import that drags in a Vite asset.
- **Cron scripts**: `node --check` on every `scripts/*.mjs`, and an esbuild bundle of every
  `scripts/*.ts`. Lint and `tsc` skip `scripts/` entirely.
- **Edge functions**: `deno cache` resolves each `supabase/functions/*/index.ts` and everything it
  imports, which is how the missing-`.ts` trap in src/wpbl/CLAUDE.md now fails on the pull request instead of
  at `supabase functions deploy`. It is not `deno check`: Deno's strict mode reports ten disagreements
  between the supabase-js types and the ingest's row shapes, and those are their own piece of work.

Last, `check` runs the dead-code report (`npm run knip`), which never fails the job: see "Dead code"
below.

Other checks on a pull request:

- `Cloudflare Pages`: builds a preview of the branch. Useful, not required.
- `Supabase Preview`: skipped; there is no branch database.
- There is deliberately **no** `Workers Builds` check: production is the Pages project. See
  "Cloudflare builds" below.

Open a pull request with `gh pr create --fill && gh pr merge --auto --squash`. It merges itself
once both required checks pass. The title and body become the commit on `main`, so they follow
the commit-message rule in CLAUDE.md (why, not what; no em dashes).

## Bundle budgets

`npm run size` runs [size-limit](https://github.com/ai/size-limit) on the build, with the
budgets in [`.size-limit.js`](../.size-limit.js), brotli sizes, about 8% over what `main`
measured, except the first load, which is held to about 4%:

| Budget | Measured | Limit |
|---|---|---|
| First load on `/wpbl`: the entry plus every live modulepreload in `index.html` | 396 kB (Dec 27) | 398 kB |
| `index.html`, which carries the inlined entry stylesheet, the static toolbar and titles, and the early reads' URLs | 9.5 kB (Dec 27) | 9.9 kB |
| The shell's chunk | 77 kB (Dec 27) | 83 kB |
| All JavaScript | 1.15 MB (Nov 18) | 1.18 MB |

The config also throws when that first load is over 20 files (LOADING.md, "Requests per page").

The first-load list is read out of `dist/index.html`, so it follows the preload plugin by itself;
the MLB links inside `<template>` are cut out first because no WPBL reader fetches them. The first
load is held closer than the rest because 8% was 32 kB of room, and the search parser (about 30 kB)
lived in it unnoticed until Nov 18, 2026.

A failure means something grew. **`npm run analyze`** finds it: the same production build, plus a
printed list of every module in the first load, largest first (packages summed), and a treemap of
every chunk at `node_modules/.cache/analyze/stats.html`
([`scripts/vite.analyze.config.mjs`](../scripts/vite.analyze.config.mjs)). Run it on `main` and on
the branch and compare the lists. Raising a limit is fine when the growth is wanted; say why in the
pull request. Run `npm run build` before `npm run size`, or the config throws.

## The tests

`npm run test` is Vitest, about 22 seconds for the whole suite locally (it was 87 before Oct 9,
2026). Two settings in `vite.config.js` carry most of that, and both have traps:

- **Two environments.** `*.test.tsx` runs in jsdom; `*.test.ts` runs in plain Node, which skips
  building a browser for the two thirds of the suite that is pure logic. A `.ts` test that needs
  `window`, `history` or `localStorage` says so in its first line:
  `// @vitest-environment jsdom`. Forgetting it fails loudly (`window is not defined`), never
  silently.
- **MUI is pre-bundled** (`test.deps.optimizer`), so each test file loads one file instead of
  hundreds. The cost: a test cannot `vi.mock` a single MUI module. None does; if one ever needs
  to, take that package out of `MUI_DEPS`.

Setup files: `src/test/setup.ts` (both environments: jest-dom, a storage shim for Node 25,
`matchMedia` and `ResizeObserver` stubs) and `src/test/setupDom.ts` (jsdom only, see flakes).

The tests run against placeholder Supabase settings (`test.env`), never the real project, so no
test may need `.env`. A test that needs data mocks the client or the module.

## Flaky tests

A flake fails CI on a change that cannot have caused it, and teaches everyone to re-run instead
of read. Two kinds have bitten this suite, both timing:

- **Anything the app starts and nothing awaits.** Game Center preloads the win probability chart
  with a fire-and-forget `import()`. A test file can finish while it is in flight, and the run
  fails with `Closing rpc while "fetch" was pending` while every test passes. `setupDom.ts` loads
  that module up front; add any new preloaded chunk there.
- **A fixed sleep standing in for an event.** jsdom delivers `popstate` on a timer, so a test that
  calls `history.back()` and sleeps 20ms loses the race under load. Use `traverse()` from
  `src/test/history.ts`, which waits for the event.

To hunt one, loop the suite and stop on the first real failure. Match the summary line, not the
word "failed", which the app's own logs print:

```bash
for i in $(seq 12); do npx vitest run > vt.log 2>&1; grep -qE "Tests .*failed|Errors " vt.log && break; done
```

## Lint

`npm run lint` must print nothing. `react-hooks/exhaustive-deps` is an **error**: as a warning
it sat at 45 in every run, where a new one was invisible, and two of the 45 were real stale-data
bugs. A dependency left out on purpose gets
`// eslint-disable-next-line react-hooks/exhaustive-deps` with the reason on the line above
(usually "keyed on the id, not the object, which is rebuilt on every poll"). For a hook with no
dependency list at all, the directive goes above the hook call, not above its closing brace.
`npm run lint -- --fix` removes unused imports; an unused variable is left for a person.

**Faded SVG text is a lint error** (`fillOpacity` or `opacity` on `<text>` or `<tspan>`, in
`no-restricted-syntax`). axe in the layout sweep measures HTML text and never an SVG label, so a
chart could fade every axis label under 4.5:1 and pass both checks, which MLB's charts did until
v1.181.0. Use `theme.palette.text.secondary` for a recessive label.

**Em dashes, British spelling and the word `club` fail a test**, `src/__tests__/houseRules.test.ts`, run with the
others. It reads every tracked file, so it covers what the lint never opens: `scripts/`,
`supabase/`, the workflows and the docs. In code it reads prose only (comments, strings with a
space, JSX text and `{/* */}` comments) through TypeScript's parser, so `let cancelled` and MLB's `'Cancelled'` stay
legal while the same word in a sentence fails. Inline code in backticks is skipped. The one `—`
allowed is the "no value" glyph: a whole string, `>—<`, or a whole table cell. Migrations applied
before Oct 22, 2026 and the legacy `scripts/*.sql` are history and are left out. The scanner and
its word lists are in `src/test/houseRules.ts`; an English word wrongly caught by the `-ise`
ending goes on its allow list there. Inside a string, `club` counts only standing alone, so a CSS
class (`.cmdk-strip-club`) or a key prefix (`club:`) is not prose; a lone `'Club'` is a label and
fails.

The same scanner runs earlier on fewer files through `scripts/house-rules.mjs`: on each file Claude
Code edits (a PostToolUse hook in `.claude/settings.json`, which hands the findings back in the same
turn) and on the staged files at commit (`.githooks/pre-commit`). `.githooks/pre-push` adds the
typecheck and `vitest related` on the branch's changed files. Every hook exits early under `CI`,
since `npm ci` installs them there too and the scheduled jobs push.

## Dead code

`npm run knip` lists unused files, exports and dependencies across `src/`, `functions/`,
`scripts/`, `shared/` and the edge functions; `knip.jsonc` says what runs without being imported
(Pages Functions route by path, each edge function is its own entry, the cron jobs are run by
name). It was clean when it went in, on Oct 14, 2026, after a first pass removed what it found:
a module from the deleted toys, the Hall of Firsts' read and logic (its card came off Home on
Aug 18), and some forty exports nothing imported.

The CI step **reports and never blocks** (`continue-on-error`). A change that orphans an export
leaves it for the next change to delete rather than holding itself up, so a yellow step on a
pull request is a to-do, not a failure. Keep it at zero all the same: a list that is never empty
is a list nobody reads, which is how the lint warnings got to 45.

Two things it cannot see, so each carries a JSDoc tag instead of an entry in a list:

- **Kept on purpose.** `@public` on the export, with the reason in the same comment (the Discord
  funnel RPC kept for its history, the recap outlet's sitemap kept for the day the feed's window
  closes, a compile-time assertion type that is exported only so it is not an unused local).
- **Two names for one thing.** `@alias` on the second (`WPBL_PLAYERS_INDEX`), or knip reports
  the pair as a duplicate export.

Test files count as entries, so an export used only by a test is not reported. That is the one
gap: a module whose only importer is its own test is dead code knip will call alive.

## The layout sweep

`scripts/layout-sweep.mjs` drives Chrome against the dev server and checks five things at four
widths (375, 760, 960, 1440) and both text sizes: text that overflows its box, anything that
moves when a page's skeleton is replaced by its content (the loading-states rule in src/CLAUDE.md;
default text size only, since Large text breaks overflow and almost never a skeleton's size),
every outline under 3:1 against what is behind it (the borders rule), and the axe-core rules in
`AXE_RULES`: text contrast, and a name on every control, link, image and input (the
accessibility rule). The last two run in the light theme and then the dark one on the same load.
The fifth is chart text: below 768px, any SVG label in a drawing 120px or wider that prints under
10px (`probeChartText`), measured as its font size times the drawing's scale on screen. It runs
last on each load, because a chart draws when its data lands and is not on the page at the first
settle. Fix a finding by laying the chart out at its box's width (`useChartViewWidth` in
`src/ui/charts/useViewWidth.ts`) or by raising the size in viewBox units. Beside it, at every
width, `probeChartNames` fails a scatter plot of six or more dots that was given names to draw and
drew none: the placement in `ScatterPlot` drops a name it has no room for, and dropping all of them
is a bug no other check sees.
A border finding prints its ratio, the color and the start of the box's text; an axe finding
prints the rule, the element's HTML and axe's own explanation, which is usually enough to find
the component. A rule goes into `AXE_RULES` only once it reads clean on every page.

In CI it runs in **replay** mode: every response comes from
`scripts/fixtures/layout-sweep/`, recorded from real data, with the clock frozen at the moment of
recording (`meta.json`). It is one gzipped file per response, named by a hash of the request, plus
`images.json`, so two pull requests that record different reads touch different files. It was one
`.json.gz` until Oct 2026, and every pair of branches that re-recorded it conflicted on a binary.
A request the fixture lacks fails the job rather than sweeping an empty page, and the log ends
with the exact command to record what is missing. **Change what a page fetches and you re-record**,
against real data (needs `.env`), either on your machine or with the **Sweep: record** workflow,
which records on a runner and commits to the branch (`gh workflow run sweep-record.yml -f
branch=<branch> -f routes=<routes>`, routes as the log printed them, `all` for a full record):

```bash
npm run sweep:record
```

and commit the new fixture in the same pull request.

Rows a job stores (`wpbl_tracked_seasons`, `wpbl_player_seasons`) are served at the version the code
expects, whatever they were recorded at (`onCodeVersion`), and the log says so: a branch that bumps a
version cannot record rows at it before the job has run, and without this the boards that read them
were swept empty.

Adding one page, or one read on one page? Merge instead, which records only what is missing and
keeps the fixture's clock, so the pull request does not also carry a day of unrelated data changes:

```bash
npm run sweep:record -- --merge --routes mlb/compare
```

`scripts/fixtures/layout-sweep-baseline.json` lists findings accepted as known. **It is empty**
and should stay that way: fix a finding rather than baseline it.

Flags worth knowing:

| Flag | Does |
|---|---|
| `--replay` | serve from the fixture, network shut (what CI does) |
| `--shift` | also run the loading-shift check (default text size only): what moved between the skeleton and the loaded page, and any page whose layout shift score passes 0.1, which also catches what moves and comes back. The known entries are `/wpbl/draft` at 760, 960 and 1440, whose loading rows are sized for the names re-signed since Nov 21 and whose fixture is from Oct 14 |
| `--record --merge` | add what the named routes fetch to the fixture, at its own clock |
| `--baseline` | fail only on findings not in the baseline file |
| `--routes a,b` | only these routes (leading slash optional, for Git Bash) |
| `--shard i/n` | every n-th route from the i-th (CI runs `1/18` to `18/18`, fewer for one section) |
| `--section wpbl` | only that section's routes, from whichever list the pass sweeps; a slice left with none exits clean |
| `--experiments` | with the experiments flag on; CI sweeps the flagged routes this way in the `layout extras` slice |
| `--cpu 4` | slow Chrome down to CI's speed |
| `--shots dir` | save the before and after frame of every case that shifts |
| `--behavior` | the filter and tab bar checks below, in place of the layout checks |
| `--seasons` | the WPBL with a second season (below), on its own list of routes |
| `--search-speed` | the search box's speed budget (below), in place of the layout checks |
| `--browser firefox` | the same checks in your installed Firefox, replaying Chrome's recording ([below](#firefox-zoom-and-the-keyboard)) |
| `--zoom` | a desktop at 200% and 400% zoom and with a 24px browser font, in place of the four widths |
| `--keyboard` | tab through every page, in place of the layout checks ([below](#firefox-zoom-and-the-keyboard)) |
| `--pick-motion` | time a search pick's morph, frame by frame, in place of the layout checks ([below](#the-picks-motion)) |

The sweep needs a dev server built the way CI builds it. With a real `.env` the app talks to the
real project; for a replay, start one with the placeholder settings:

```bash
VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=sweep-anon-key VITE_VAPID_PUBLIC_KEY=sweep-vapid-key npx vite --port 5180
npm run sweep -- --base http://localhost:5180 --replay --shift --baseline
```

## A second season

The league has one season until spring 2027, so the layouts a second one brings (the season menus,
"All seasons" on Stats, a Year column in Find, a year on every date, career totals) are on no page
the sweep sees. `--seasons` turns on the dev fake 2027 (`src/wpbl/dev/devSecondSeason.ts`, every
2026 regular-season game moved a year on, the first 40% played) and sweeps `SEASON_ROUTES`: each
Stats board, Find at every shape the year changes, Standings, the teams, a series and the season
recap, the ones with a season menu on the default year, on `season=2026` and on `season=all`. Not
Home: it picks its season or offseason shape by the calendar, and the fixture's clock is the
offseason while the fake 2027 has played games, a mix no reader meets. All
the checks run, the wrapped-row one included, so a control the wider "All seasons" pill pushes onto
a second line fails it. CI runs it as a step of each `layout` slice. Its reads are in the same
fixture; a page that starts reading something new for 2027 records with

```bash
npm run sweep -- --seasons --record --merge --text default
```

## Search speed

`npm run sweep -- --replay --search-speed --base <a vite preview>` (a step of the `layout extras`
slice, and the nightly `search-speed.yml`) opens WPBL Home at 1440px and again as a phone at 375px, opens the search box ("/" on a
desktop, a tap on the icon on a phone), types `SEARCH_PHRASES` into it a key at a time, and fails a
phrase over `SEARCH_BUDGET`: the main-thread work per key (Chrome's `TaskDuration`, script, style,
layout and paint), the slowest key's input-to-paint time, and the longest task. Work is the measure
that fails first, because it holds steady between runs where paint times move by a frame. The time
from "/" or the tap to the field is printed but not judged: on the replay it moves too much between
runs to fail on.

**Reported on a pull request, failed at night** (Dec 4, 2026). On a pull request Chrome runs
with `--timing-advisory`: a key over budget on both tries does not fail the step or `layout`.
Every key goes into the job summary, the ones over into `search-speed.md`, and the `search speed
report` job posts that as one comment on the pull request, edited on each run (it says so when a
later run is back within budget). What no runner explains still fails there: a phrase with no rows,
a pick never ready, an error, a read missing from the fixture. Every night at 09:20 UTC
`search-speed.yml` runs Chrome, Firefox and WebKit on `main` without the flag, judged the same way (over
on both tries), and a red run pages the owner through `workflow-failure-alert`. The 60 pull request
runs of Dec 2 to 4 had 47 red attempts: 25 a search-speed step (17 of them nothing else, nearly all
WebKit, which measured the same keys at a tenth of the time on the rerun), 10 the canceled-run red
(above, "The gate"), 10 another sweep pass, 2 `check`. Each search-speed one held a pull request 20
minutes for a rerun. Firefox and WebKit left pull requests on Dec 5, 2026: as a report that
never failed, they were 7.5 of `layout extras`' 19 minutes, the longest job in the run, so every
search pull request waited on them; they run only at night now. Budgets are unchanged; a key over in the comment is still worth a look before
merging, and the nightly run is where it becomes a failure.

**Nothing outside the box renders while a reader types** (Dec 9, 2026). The same pass counts
renders: an init script stands in for the React DevTools hook, which the production build calls
after each commit, and every component that rendered and draws an element outside the box's Modal
is a finding, named by where it sits on the page ("OUTSIDE" in the log, "rendered outside the box"
in the comment). It counts from half a second after the box opens to the last phrase, untimed first
phrase included. It is not timing, so `--timing-advisory` does not soften it and a retry does not
clear it: it fails the pull request. A component that draws nothing is not judged (`WpblSearch`
answers every key and returns null). The hidden Scores tab built under the first letters (#498) was
this and only the timing saw it, through the noise. A pull request that touches no search file skips
the step (below), so a shell or tab change that breaks this is caught by the nightly run instead.

**Only when search changed** (Dec 4, 2026). The `changes` job sets `search` for a pull request
that touches a file under `src/` named for search, finder, palette or glossary, `src/App.tsx`, the
sweep or its fixtures, `package.json`, the lockfile or `vite.config.js`; otherwise the speed
step skips and the box's states still run. They took about 10 of `layout extras`' 17 minutes, the
longest job in the run. A push to `main` always measures when it sweeps, which catches a reader's
helper whose name the list misses. To measure a pull request the list skips, touch a file it names.

It runs on a production build, never the dev server, whose React is many times slower. CI's runner at
1x did about twice a fast desktop's work a key on its first run (Nov 30, 2026), so compare a local
run at `--cpu 2`, not the `--cpu 4` the layout checks use:

```bash
npx vite build && npx vite preview --port 4173
npm run sweep -- --replay --search-speed --cpu 2 --base http://localhost:4173
```

Then, on the phone only, it picks a player and a game (`SEARCH_PICKS`) and times Enter to the box
gone and to the page it opens being ready: the sheet in place, its heading on screen, nothing loading
in view. Over `PICK_BUDGET` fails. A slow `ready` is usually the page's own reads starting only once
it is up, or a lazy sheet suspending; a slow `close` is the page being built in the pick's own task.

**One more try for what comes in over** (Dec 4, 2026). A phrase or a pick over its budget is
measured again on a fresh page in the same run, and fails only if it is over both times; the report
prints the first try beside the second. GitHub's runners are shared machines, and on Dec 2 to 4
WebKit failed one key a run, a different key each time, at 264 to 384ms against 16 to 24ms on the
rerun of the same build, which cost a 20-minute rerun each. A slow build is slow on both tries, so
this hides noise and not a regression. "No rows" is not a timing and is never retried.

**In Firefox and WebKit too** (Dec 2, 2026), two more steps of the same slice:
`--browser firefox` (the runner's own, as the Firefox sweep finds it) and `--browser webkit`
(Playwright's build, which the step installs; WebKit runs this pass and nothing else in the sweep).
Neither has Chrome's DevTools protocol, so they judge input to paint per key, from the browser's own
Event Timing, or from the keydown to the frame after it where a WebKit has none, and print work and
long tasks as dashes. A phone there is clicked, not tapped, in Firefox, which emulates no touch. On
the first local Firefox run every key painted within 32ms and both picks were ready in under 0.5s.
WebKit is not installed on the owner's machine (the browser is a download), so it runs on CI.

**WebKit's desktop is shown, not judged** (Dec 5, 2026). The nightly's first run failed on one
WebKit key at 1440px, 216ms of paint against 200, which painted in 16ms at 375px in the same run;
two more keys came in at exactly 200ms. With no work or long tasks to read, WebKit is judged on
paint alone, and at 1440px on a shared runner that measures the runner. WebKit's phone pass is
still judged, and Chrome and Firefox still judge 1440px. A phrase with no rows still fails.

### The pick's motion

`npm run sweep -- --pick-motion --base http://localhost:4173` (Dec 17, 2026) measures the morph a
search pick opens with (`src/ui/pickMorph.tsx`): a player and a game, tapped at 375px at 4x CPU
(`--cpu` overrides) and clicked at 1440px, three times each (`--runs`), on a production build
(`vite preview`; the dev server's React is many times slower). Per pick: tap to the ghost on screen,
tap to the morph's animations starting, the flight's length, its frames, how many came over 25ms
(one dropped at least), the worst gap, the longest animation frame (LoAF) inside it, and the longest
the screen held still before it. A pick whose ghost gave up says NO MORPH. `--widths 375` runs the
phone alone; `--json` keeps every frame for a number the table cannot explain.

It judges nothing and is not in CI: it is the ruler for smoothing the morph, run before and after a
change on the same machine. With `.env` it reads the real data; `--replay` needs the desktop preview
card's reads in the fixture.

**The box's states** (Dec 2, 2026): `npm run sweep -- --replay --search-states --shots <dir>`, a
step of the same slice, opens the box at 1440px and 375px and puts it in each state a reader meets
(empty, answered, a player's stat with its place and line, carried, the closest reading, no match,
the question as chips and a chip's menu open: `BOX_STATES`). Each is checked in both
themes as a page is (overflow, outline contrast, axe on the box) and fails when the list never
reaches its state, so a state that stops being reachable is caught. Its 32 pictures are kept as the
`search-box-states` artifact on every run. The box also says its result count to a screen reader
(a polite `role="status"`, CommandPalette.tsx) once the list settles.

A phrase with no rows fails too: an empty box is fast and proves nothing. A new reader the box runs
on every key shows here first; profile it before raising the budget (the Nov 30, 2026 numbers are
in `layout-sweep.mjs`). New reads the box makes record with
`npm run sweep:record -- --merge --search-speed --base http://localhost:4173`.

## Search scorecard

`npm run search-score` is the search box's quality in numbers, where the speed check above is its
speed. It types every question in [`scripts/search-score/gold.mjs`](../scripts/search-score/gold.mjs)
into the real box on a production build with the real data, a key at a time, waits after each key
for the list to be final (the listbox's `aria-busy` and `data-state`, set in `CommandPalette.tsx`),
and reports how many questions are answered, how many lead with the right row (top 1 and top 3),
how much of each question is typed before its row leads ("letters"), the share of prefixes that
show No match ("dead keys"), the share that keep the answer to the words before them ("carried")
and how long the list takes to settle. The questions are every player four ways, the unit corpus
(`searchCorpus.test.ts`) read at run time, readers' logged misses, a hand-written rest and fan
phrasings (`phrasings.mjs`); `gold.mjs` says where a new one goes. `--check` fails when a question
that led in the baseline no longer does; it compares the shares only over the same set of
questions, and the letters only on the questions that led both times, so a harder question added to
the set, or a long one that starts to lead, is not a fall. `--check --record` records only a run
that is no worse.

```
npm run build
npx vite preview --port 4199
npm run search-score -- --base http://localhost:4199
```

`--chips` runs `search-score/chips.mjs` instead: each question typed, one chip changed from its menu,
and the box after it checked against the same words typed fresh, so a chip never writes a question
the box answers differently from typing it.

It needs a real `.env`: the placeholder settings have no players to find. About 13 minutes at six
workers; `--fast` types the full text only (no letters, no dead keys) in about two, and `--only` or
`--tag miss` narrows it. `--check` fails when a figure falls below
[`scripts/search-score/baseline.json`](../scripts/search-score/baseline.json) or a question that led
there no longer does; `--record` rewrites the baseline, which a pull request that improves search
does on purpose. Not in CI yet: CI's builds have no data. The report lands in
`test-results/search-score/report.json`.

**MLB's box too** (Dec 2, 2026): `scripts/search-score/mlb.mjs` asks MLB's questions in the box on
`/mlb` (`section: 'mlb'`, named `mlb: …` in the report and the baseline, since "most home runs" is
asked in both): players by full name and surname, every team by its nickname, leaders, pages, a
player's stat and a Find question. The first run had 18 of 29 nicknames opening a player ("dodgers"
was John Dodge); a team named whole now leads (App.tsx). Its list settles in about 384ms against
WPBL's 113, since MLB's player search waits on StatsAPI. Open: a bare surname two players share
("freeman", "acuna") opens the shorter name, since the box knows no one's playing time.

**Readers' misses join every run** (Dec 2, 2026, `scripts/search-score/misses.mjs`): the last
twelve weeks of what readers typed into the WPBL box and left with nothing, read live through
`SUPABASE_DB_URL` (the same `admin_search_misses` /admin's digest reads, asked as the owner) and
**never written down**, since the repository is public. Each is typed a key at a time like the rest,
but has no row to lead until one is reviewed into `gold.mjs`, so it is scored apart: the run prints
"readers' misses  24 of 41 answered now", and `--misses` lists the unanswered ones in your
terminal. They are never in the figures, the baseline or the report file. Without the database URL
the run says so and scores the rest. A miss is reviewed into `gold.mjs` with the row that should
lead, and from then on it counts like any other question.

## Filters survive a reload and Back

`npm run sweep -- --replay --behavior` (a step of the `layout extras` slice) opens every stats board in
`BEHAVIOR_BOARDS` at 1440px, changes its filters, and checks they all hold after a reload, after
following a link elsewhere in the app and going Back, and after leaving the page and going Back.
A board's state is every pressed control and every select's value, plus the address with its
params sorted. sportydolphin/fun#201 is the bug it catches: WPBL's team, Playoffs and Qualified
lived in component state, so a reload or a shared link dropped them.

A finding names what was lost and the address before and after. Either the board stopped writing
a filter to the address, or stopped reading it back. "No control" means the board's controls
changed: fix the clicks in `BEHAVIOR_BOARDS`. Its reads are in the same fixture, and every
`--record` runs this pass on the boards among its routes, so the record command a miss prints
covers it.

The same pass checks the tab bar (`NAV_CASES`), on each section at 390px (touch) and 1280px, each
case on a fresh page:

- **Current tab**: scrolled down, a tap on the tab on screen goes to the top, and so does a second
  tap straight after; the address stays and `history.length` does not grow.
- **Logo**: the same, from the logo on Home.
- **Teams on a team page**: lands on the teams list.
- **Under a player panel** (1280): a player link on Home opens the panel, and Home closes it.
- **Back with More open** (390): closes the sheet and leaves the address. **A More row, then
  Back**: one press returns to the page the sheet was opened on.

sportydolphin/fun#503 fixed all of these; until then a phone's tap on the current tab did nothing,
MLB ignored it at every width, a desktop tap or the logo pushed a history entry each time, and Back
left the page under the sheet. The second tap is what catches a tap on the current tab routed
through the bar's pending state: that path reaches the section once, then ignores the same tab for
2s. A finding names the case and what happened instead. The cases start on `/wpbl`, `/mlb` and
their team pages, so `--record --merge --routes wpbl` records what the taps read. A merge answers
from the fixture what the fixture holds, so the page it clicks through is the replay's.

The same pass swipes between Stats and Standings (`SWIPE_CASES`) in each section at 390px, with the
phone's full table on, by real touches over the DevTools protocol (so Chrome only). Halfway across
it reads every footer, board foot and table's box, and once the swipe has landed it reads them
again: everything the landed tab shows must have been on screen mid-swipe, in the same place and at
the same height. Until src/ui/paneFooter.tsx the Stats table's footer flag was set on the whole page
only while Stats was on screen, so Stats slid in with its table 240px tall and landed at 604, and
the tab beside it slid in without its footer. A finding names the swipe, the element and both
readings. A swipe that does not change the tab is a finding too: the touch landed on something that
keeps the drag for itself, so move it in `runSwipe`.

## Firefox, zoom and the keyboard

Until Nov 23, 2026 every check here ran in Chrome alone, and the Find table reached production
drawing only its first column in Firefox (sportydolphin/fun#349). Three more passes cover what a
Chrome window at four widths never sees:

- **`--browser firefox`** runs the overflow, border and axe checks in Firefox, replaying the
  fixture Chrome recorded. It drives the **installed** Firefox over WebDriver BiDi (Playwright's
  `moz-firefox` channel; `SWEEP_FIREFOX=<path>` overrides), because Playwright's own Firefox build
  will not start on Windows here, and GitHub's Ubuntu runners carry Firefox already. Recording and
  `--cpu` stay Chrome's. Firefox has no phone emulation, only touch, so below 768px it is a narrow
  touch window rather than a phone. Its first full run found the full-bleed boards (Stats, Home,
  Scores) scrolling sideways by 90px at 1440: they were centered with `left: 50%` and a transform,
  which Firefox counts at the untransformed spot. `breakoutSx` centers with margins instead.
- **`--zoom`** replaces the four widths with three desktop cases: 640px (a 1280px window at 200%),
  320px (400%, WCAG's reflow width) and 1440px with a 24px browser default font. Each has a mouse
  and no touch, which is what separates it from a phone. The root font is `100%`, so the browser's
  own font size reaches every `rem`; Chrome sets it per page (`Page.setFontSizes`), Firefox by a
  preference on a browser of its own.
- **`--keyboard`** tabs through every page at 1440 and 640 and fails a stop that loses focus to
  the page, lands in hidden content, sits off screen or under the pinned chrome, or shows no focus
  ring (the stop drawn focused and blurred must differ), and focus cycling among a few controls
  outside a modal dialog. Then it opens the first player, game or picker with Enter: focus must move
  into the dialog, and Escape must close it and return focus to the control. A page not in front
  has no focus, so Chrome's pages run with focus emulation and Firefox's are brought forward.

CI runs each as a step of every `layout` slice, all from the same fixture. The keyboard pass is
the slow one per page, about 9s a page load (up to 150 Tab stops, each screenshotted focused and
blurred). On Linux, CI passes the runner's Firefox by path (`SWEEP_FIREFOX`): the
`moz-firefox` channel looks only at `/snap/bin/firefox`, and the runner's is not a snap.

## Looking at a page without the preview pane

`npm run shot -- <path> <width>` writes a PNG of one page to `shots/` (gitignored) and prints its
path. It reuses the dev server on 5173, or starts Vite for the one shot and stops it after. It
waits until the skeletons have been gone for a second, capped at 15s.

```bash
npm run shot -- /wpbl/stats 375
npm run shot -- /mlb/standings 1440 --theme dark --full
```

`--theme light|dark`, `--full` (the whole page), `--text large`, `--out <file>`, `--base <url>`.
The `layout extras` slice runs two of these against the placeholder database and keeps them as
the `page-shots` artifact.

## Rehearsing the draft

`npm run rehearse-draft` enters all 40 picks in the real console and reads them on the real draft
page, desktop and phone, with an undone pick, a failed save, a second console, an outage and a
trade on the way. Local only, about two minutes, most of it the page's own polls. The picks go to a
Postgres in memory and nothing is written to the live database; how, and what it leaves out, is at
the top of `scripts/rehearse-draft.mjs`.

## When the layout job fails and your machine is clean

This happens, because CI's runner is several times slower than a desktop and catches loading
phases a fast machine skips. It has never yet been noise: each one was a real jump a reader on
a slow phone would see, or the sweep misreading something, which is a sweep bug to fix.

1. Download the `sweep-shots-<n>` artifact from the failed run. It holds the before and after
   frame of every case that shifted.
2. Reproduce with `--cpu 4` on the failing routes.
3. If the frames show nothing moving, the sweep is wrong. Fixed so far: repeated text paired by
   document order (it pairs nearest copies now), text under an open modal (`aria-hidden`, now
   skipped), a fixed dialog measured against the page instead of the screen, and snapshots taken
   mid-transition.

## Cloudflare builds

One Cloudflare project deploys this repo: the **Pages project** `fun` (`fun-ege.pages.dev`). It
builds every branch, gives each pull request its preview, and deploys `main` to
`sportydolphin.fun`.

A standalone **Worker**, also `fun`, deployed `main` with `npx wrangler deploy` until Nov 8,
2026, when it was deleted with its route. It served nothing: the route `*.sportydolphin.fun/*`
never matches the apex, `www` is redirected by a zone rule before Workers run, and `photos.`
had its own carve-out (docs/FAN_PHOTOS.md). It was assets-only, so its zero invocations proved
nothing; the zone's per-host status counts did (`www` only ever answered 301). Its branch builds
ran `npx wrangler versions upload`, which needs a Wrangler config the repo does not have, and were
red on every pull request until turned off on Oct 9, 2026. Bring a Worker back only with a
Wrangler config in the same change.
