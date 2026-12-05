# CI speed plan

Measured on sportydolphin/fun#427's run (Dec 2, 2026): 23 minutes end to end. `check` took 3, the
18 route slices 8 to 16 (11/18 the slowest at 16.2), and `layout extras` 22.7, which alone sets the
run's length, since its steps run one after another.

| `layout extras` step | Minutes |
|---|---|
| Search speed in WebKit (mostly `playwright install --with-deps webkit`, an apt install every run) | 8.8 |
| Filters survive a reload and Back | 4.7 |
| Search speed in Firefox | 3.8 |
| Search speed (Chrome) | 2.8 |
| Experiments, shot, box states | about 2 |

## Measured again, Dec 3 (#428 to #431)

Runs took 16 to 18 minutes, not 23. The WebKit install is now 31 seconds of its 3.5-minute step
(apt had the libraries or was quick), so step 1 has nothing left to win. `layout extras` was 17 to
18 minutes against 13 to 16 for the slowest route slice:

| `layout extras` step | Minutes |
|---|---|
| Filters survive a reload and Back | 4.7 to 5.8 |
| Search speed in WebKit (install 0.5) | 3.3 to 3.7 |
| Search speed in Firefox | 3.2 to 3.4 |
| Search speed (Chrome) | 2.8 |
| Experiments, shot, box states | about 2.5 |

What shipped (Dec 4): step 3, and step 5's Vite cache. On a pull request that leaves search alone,
extras drops to about 7.5 minutes and the run to the slowest route slice. Step 2 is held: on a
search pull request it would trade 17 minutes of extras for one more minute on every route slice
(17 slices for 18), about a minute saved. Step 1 is dropped. Re-time after a few runs.

## In order (Dec 2)

1. **WebKit without the install.** Run that step in Playwright's container image, which has the
   browsers and their libraries, or cache them across runs. Expected: 5 to 7 minutes off extras.
2. **Split `layout extras` in two**: the three search-speed engines and the box states in one job;
   experiments, behavior and shot in the other. The run then takes as long as the slowest slice,
   about 16 minutes. The account runs 20 jobs at once and 19 slices plus `check` fill that exactly
   (ci.yml says why), so the new job costs a route slice: 17 slices, not 18. Re-time the slices
   after; which one is slowest is the runner, not its routes.
3. **Search speed only when search changed**: the box (`CommandPalette.tsx`, `src/ui/searchChips*`),
   its readers (`finderSearch.ts`, `searchChips.ts`, `src/league/finderParse.ts` and the rest) and the
   sweep itself. The `changes` job already skips the sweep for docs-only pull requests the same way.
4. **One pull request in CI at a time.** Two at once is 40 jobs against the 20 limit, and the second
   waits a whole wave (#426's slices sat pending while #421 ran). A habit, not a change.
5. **Small**: cache Vite's pre-bundled dependencies (`node_modules/.vite`) keyed on the lockfile, since
   each slice starts a cold dev server (perhaps 30 seconds a slice); rerun a flaky job with
   `gh run rerun --failed` rather than pushing again, which reruns all twenty.

6. **Done Dec 4, 2026: a slow phrase or pick is measured twice** (docs/CI.md, "Search speed"),
   and each sweep step has ten minutes, so a pass that hangs costs ten minutes, not the job's thirty.
   **WebKit's desktop search speed is noisy on the runner.** On #427 it failed twice on one key each,
   a different phrase each time ("most hr in a game" 264ms, then "whitmore 2 hit games" 304ms), and
   the rerun of the second gave 16ms; names that show nothing new swing too ("hunters" 40 to 112ms).
   Each costs a 20-minute rerun. Judge WebKit on the slowest key of two tries, or on p90 rather than
   the single worst key, once a few runs show what its steady numbers are. Not a looser budget.
   The player pick drifts the same way (Dec 3). "whitmore" was ready in 937 to 1,037ms on #427,
   1,205 to 1,470ms on #428 and 1,528 to 1,782ms on #429, against a budget of 1,500. A probe that
   day (#430, `main` with #428 reverted) was ready in 1,734ms, with "sato", "kelsie whitmor" and
   "first grand slam" over on keys too, so the rise was the runners, not the pull requests. Locally
   in WebKit, before #428 and on #429 alike: 980 to 1,139ms. Probe before changing code.

7. **Done Dec 4, 2026: timing stops holding merges.** The retry in item 6 was not enough: on
   #439 WebKit's "sato" (208ms) and "kelsie whitmor" (216ms) were over on both tries, on a pull
   request whose only search change was an unused function. Of 47 red attempts in the 60 pull
   request runs of Dec 2 to 4, 25 were search speed (17 nothing else) and 10 the canceled-run
   `layout` red; 10 were another sweep pass and 2 `check`. A pull request now reports its keys (job
   summary and one comment, `--timing-advisory`) and `search-speed.yml` fails on them nightly on
   `main`, with the same budgets and the same two tries. The summary job runs under `success() || failure()`,
   so a canceled run is no longer a second red `layout`. docs/CI.md, "Search speed" and "The gate".
   Next if reruns persist: "Every page by keyboard" on slice 10 failed 5 times in those runs, and
   "Sweep with a second season" 14; whether those are noise or findings was not checked.

Not worth it: running a slice's five passes side by side on one runner (the shift and speed checks
are timing checks, and load makes them flaky); paid larger runners.

Measure 1 and 2 on one pull request before trusting the numbers above.

## How changes flow (Dec 4, 2026)

The run is long, but the cost that adds up is queuing: on Dec 2 to 3 nine search pull requests ran
one after another, each 17 minutes, several of them fixes to the one before. The account runs 20
jobs at once and a run is 20, so a second pull request in CI waits a whole run.

1. **One pull request per change a reader would notice.** Its polish, follow-up fixes and fixture
   updates go on its branch before it is ready, not into the next pull request. Split only what
   could need reverting apart. Not bigger for its own sake: a large diff is harder to review and
   one red check holds all of it.
2. **Local checks first.** The tests, typecheck, lint and the sweep for the routes a change touches
   (`npm run sweep -- --routes ...`), so CI confirms rather than discovers.
3. **Draft until done.** `gh pr create --draft` runs `check` and no sweep (ci.yml); `gh pr ready`
   starts the sweep once. A preview link no longer costs the 20 slots.
4. **No pushes into a running CI.** The run in progress is canceled and starts over. Batch fixes
   and push once, unless the run is already failing.
5. **One pull request in CI at a time.** The next one waits as a draft or a local branch.
6. **Flakes rerun, not repush:** `gh run rerun <run> --failed`.

Outside the repository, one paid option and one free one:

- **GitHub Pro** ($4 a month) raises the limit to 40 jobs at once (Team 60), so two pull requests
  run side by side instead of one queuing behind the other. It does not make one run faster.
  The owner's call.
- **A merge queue** batches pull requests and tests them together, but GitHub offers it only in
  repositories owned by an organization (a free one counts). Moving the repository to an
  organization would mean reconnecting Cloudflare Pages, the deploy key, the ruleset and the
  secrets; not worth it at one pull request at a time.

Sweeping only what a change can reach shipped by section, not by route (Dec 4, 2026, docs/CI.md
"What a pull request sweeps"): 40 of 200 pull requests sweep less, and the rest reach the shell or
search, which every route loads. Narrowing further to single pages would need a map from each route
to the modules it loads, kept by hand; measure the section split's saving before building it.


**Firefox and WebKit search speed left pull requests** (Dec 5, 2026). After timing became a report
on pull requests (#440), the two engines still took 7.5 of `layout extras`' 19 minutes, the longest
job, on every pull request that touches search. They now run only in the nightly
`search-speed.yml`, which is the run that fails on timing anyway. The day before, one pull request
(#439) took 98 minutes because its `layout extras` failed three times on WebKit timing noise; that
is the failure #440 stopped, and this is the time that remained.
