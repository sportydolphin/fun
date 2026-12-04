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

6. **WebKit's desktop search speed is noisy on the runner.** On #427 it failed twice on one key each,
   a different phrase each time ("most hr in a game" 264ms, then "whitmore 2 hit games" 304ms), and
   the rerun of the second gave 16ms; names that show nothing new swing too ("hunters" 40 to 112ms).
   Each costs a 20-minute rerun. Judge WebKit on the slowest key of two tries, or on p90 rather than
   the single worst key, once a few runs show what its steady numbers are. Not a looser budget.
   The player pick drifts the same way (Dec 3). "whitmore" was ready in 937 to 1,037ms on #427,
   1,205 to 1,470ms on #428 and 1,528 to 1,782ms on #429, against a budget of 1,500. A probe that
   day (#430, `main` with #428 reverted) was ready in 1,734ms, with "sato", "kelsie whitmor" and
   "first grand slam" over on keys too, so the rise was the runners, not the pull requests. Locally
   in WebKit, before #428 and on #429 alike: 980 to 1,139ms. Probe before changing code.

Not worth it: running a slice's five passes side by side on one runner (the shift and speed checks
are timing checks, and load makes them flaky); paid larger runners.

Measure 1 and 2 on one pull request before trusting the numbers above.
