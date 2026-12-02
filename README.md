# sportydolphin.fun

**Live at [sportydolphin.fun](https://sportydolphin.fun)** ([WPBL](https://sportydolphin.fun/wpbl) · [standings](https://sportydolphin.fun/wpbl/standings) · [stat leaders](https://sportydolphin.fun/wpbl/stats) · [players](https://sportydolphin.fun/wpbl/players) · [MLB](https://sportydolphin.fun/mlb))

A baseball web app with **two independent league sections**, switchable from the toolbar:

- **WPBL** (`/wpbl`): Women's Pro Baseball League coverage (the default section), one URL per tab (`/wpbl`, `/wpbl/schedule`, `/wpbl/standings`, `/wpbl/stats`, `/wpbl/teams`) plus a page per player at `/wpbl/players/<slug>`. Live scoreboard, schedule, standings, team pages, and a **Stats** tab that carries five boards on one screen: the season table, **Pitch by pitch** (~4,300 pitches decoded from the play log), **Run value** (this league's own run-expectancy table, and runs added / prevented per player), **Tracked** (TrackMan velocity / spin / exit velo, hidden while the league has published radar for barely any games) and the draft-class analysis. Also a **Game Center** (line score, box score, play-by-play, pitch data), **Hall of Firsts**, a **Watch** page (every game's highlights, condensed game and broadcast, the league's Shorts matched to the plays they show, and the podcast), a Reading page (two independent writers, linked out), a photo gallery with a Wikimedia Commons archive, opt-in **pre-game push reminders**, and **Discord integration** for the fan server (a self-editing "next games" board, a box score posted as each game goes final, highlight reels, birthday greetings, shop restock alerts, a `/player` slash command, and the mod-run `/predict` in-game game). Data comes from the league's public feed, mirrored into Supabase by the `wpbl-ingest` Edge Function.
- **MLB** (`/mlb`): a deeper, StatsAPI-driven app with a real URL per tab, team, player and game (`/mlb/scores`, `/mlb/teams/red-sox`, `/mlb/players/<name>-<id>`, `/mlb/games/<pk>`): live Game Center with scrubbable win-probability, a personalized home feed, a postseason bracket, a predictions game with a Wilson-ranked leaderboard and bot rivals, playoff odds, milestone watch, streak report cards, Streak Survivor, and more.

Both sections share one shell: auth, header search, notifications/Web Push, units, theme, and back-button history.

**Stack:** React 19 + TypeScript + Vite + MUI, Supabase (Postgres + Auth + Edge Functions) for data and accounts, and GitHub Actions for the nightly/periodic precompute and push-sender jobs. Installable PWA.

📐 **[ARCHITECTURE.md](ARCHITECTURE.md)**: full system diagram covering frontend routes, database tables, edge functions, the WPBL ingest pipeline, every cron job, and external integrations.

## Quick start

```bash
npm install
npm run dev
```

`npm install` also points git at the hooks in `.githooks/`, which rerun `npm ci` after a checkout or pull that changes `package-lock.json` (`SKIP_REINSTALL=1` turns that off).

Open the site at http://localhost:5173 (it redirects to `/wpbl`; MLB is one tap away via the MLB | WPBL toggle).

Client env vars (a `.env` with `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and (for push) `VITE_VAPID_PUBLIC_KEY`) are needed for live data and accounts; without them the app renders its empty states.

## Scripts

```bash
npm run dev      # Vite dev server
npm run build    # production build (vite build)
npm run preview  # serve the production build locally
npm run test     # Vitest, about 22s (jsdom pinned to 26.x, see note below); CI in docs/CI.md
npm run lint     # must print nothing; hook dependencies are an error
npm run sweep -- --replay --shift --baseline   # the layout check CI runs (see docs/CI.md for the dev server it needs)
npm run sweep:record                           # re-record its data after changing what a page fetches (needs .env)
npm run sweep -- --replay --behavior           # board filters survive a reload and Back (a step of CI's `layout extras`)
npm run shot -- /wpbl/stats 375                # PNG of one page at one width into shots/; --theme dark, --full
npm run migrate  # apply pending DB migrations (scripts/migrations/; needs SUPABASE_DB_URL)
npm run auth-link -- recovery you@example.com   # a real reset link pointing at localhost (see below)
npm run rehearse # the league feed through the ingest's rules, diffed with archive/ (no DB writes)
npm run discord-recaps -- --dry-run   # render the WPBL box scores this would post to Discord
npm run discord-highlights -- --dry-run # render the YouTube highlight posts this would send
npm run discord-commands -- --list    # show the Discord slash commands currently registered
npm run check-functions               # bundle the Cloudflare Pages functions as CI will
npm run validate-pbp -- --baseline scripts/wpbl-pbp-baseline.json  # WPBL scoring check (needs SUPABASE_DB_URL)
npm run restock-watch -- --status     # WPBL shop watcher: snapshot size, shortlist, last successful run
npm run sitemap                       # regenerate public/sitemap.xml from the roster (one URL per player)
npm run visual -- <slug> --n 3        # render an Offseason Visual (scripts/visuals/) into share/visuals/; --list, --stills
npm run substack-sync -- --dry-run    # the Substack mirror, without writing
npm run commons-sync -- --dry-run     # the Wikimedia Commons photo sync (rows land unapproved)
npm run retro-sync -- --dry-run       # RetroWPBL per-game facts (first pitch, length, crew, weather)
npm run tracking-watch -- --status    # is the league publishing TrackMan again?
```

### Testing auth links locally

A password-reset or email-confirmation link **cannot be tested by clicking it locally**, and it
fails in the least helpful way possible. The app asks Supabase to redirect back to the origin the
request came from, and if that origin is not in the project's redirect allow-list Supabase does
not error: it silently substitutes the Site URL. The link lands on production, runs whatever is
deployed there, and nothing anywhere says the redirect was swapped.

Two ways round it, and the first needs no dashboard access:

```bash
npm run auth-link -- recovery you@example.com     # password reset
npm run auth-link -- signup   new@example.com     # email confirmation
```

That prints a real callback URL pointing at `http://localhost:5173`, byte-identical to what
Supabase's verify endpoint would have redirected to, with real tokens and no email sent. Paste it
into a browser and every line of the app's link handling runs for real. It needs
`SUPABASE_SERVICE_ROLE_KEY` in `.env` (generating a link without sending it is an admin call).

To test the actual emails instead, add `http://localhost:5173/**` to **Authentication → URL
Configuration → Redirect URLs** in the Supabase dashboard. The dev server is pinned to 5173 with
`strictPort` for exactly this reason: a port that quietly drifts to 5174 breaks that match and
sends you back to production. Run a second server with `PORT=5174 npm run dev`.

**jsdom is pinned to `^26.1.0` on purpose.** jsdom 27 pulls in `html-encoding-sniffer@6`,
which is CommonJS but `require()`s the ESM-only `@exodus/bytes`: that only works on a Node
with `require(esm)` support (**22.12+**, or **20.19+**), and throws `ERR_REQUIRE_ESM`
everywhere else. jsdom 26 avoids that chain entirely and runs on any Node. Safe to un-pin
once every environment is on a supported Node (check `node -p process.features.require_module`).

Schema changes go through the migration runner. See
[scripts/migrations/README.md](scripts/migrations/README.md). The legacy `scripts/*.sql`
files are the already-applied baseline.

`package.json` holds more scripts than this list (45 in all); most are the Node jobs that GitHub Actions runs on a schedule, listed with their workflows in ARCHITECTURE §5 (predictions bots, payroll updates, streak/milestone/playoff-odds precompute, survivor resolver, and the Web Push senders, MLB `send-game-start.mjs` and WPBL `send-wpbl-game-start.mjs`).

## Layout

- [index.html](index.html) → [src/main.tsx](src/main.tsx): entry point (registers [public/sw.js](public/sw.js), which receives Web Push and serves [public/offline.html](public/offline.html) when a navigation cannot reach the network)
- [src/App.tsx](src/App.tsx): shell: routing between `/mlb` and `/wpbl`, toolbar, auth, search bridge
- [src/mlb/](src/mlb/): the MLB section (views, components, state, notifications)
- [src/wpbl/](src/wpbl/): the WPBL section (self-contained, WPBL-native components; no MLB coupling)
- [src/ui/](src/ui/): UI both sections share: the bottom nav, the tab pager, `ModalShell`, `PillGroup`, the desktop scale helpers
- [src/lib/](src/lib/): shared: Supabase client, analytics, push, notifications, units
- [shared/notifications.js](shared/notifications.js): one notification catalog shared by the in-site bell and the push senders
- [scripts/](scripts/): SQL migrations (`create_*`, `add_*`, seeds) and the Node cron jobs
- [supabase/functions/](supabase/functions/): Edge Functions (incl. `wpbl-ingest`, the WPBL feed mirror)
- [functions/](functions/): **Cloudflare Pages** Functions (not Supabase): `wpbl/` and `mlb/` answer real 404s for slugs naming nothing and 301 the old query-string links (and `wpbl/` rewrites a shared player link's Open Graph tags so it unfurls as that player); `p/` and `g/` are the short share links; `discord/wpbl` is the Discord bot; `api/` serves `/api/geo` and the owner's fan-photo upload. Each needs a route in `public/_routes.json`

## Docs

- [ROADMAP-WPBL.md](ROADMAP-WPBL.md): the WPBL plan (season clock, prioritized next list, dated realignment log)
- [ROADMAP.md](ROADMAP.md): the MLB plan
- [docs/PUSH_NOTIFICATIONS.md](docs/PUSH_NOTIFICATIONS.md): Web Push setup + the MLB and WPBL reminder senders
- [docs/DISCORD.md](docs/DISCORD.md): the WPBL fan-server integrations: the watch-party board, the box score posted when a game goes final, the highlight reels, and the `/player` bot
- [docs/PLAY_VALIDATION.md](docs/PLAY_VALIDATION.md): finding the league's scoring errors against the rules of baseball, the nightly check, and our read-time play corrections
- [docs/ADMIN_ANALYTICS.md](docs/ADMIN_ANALYTICS.md): the owner dashboard at `/admin`
- [docs/ANDROID.md](docs/ANDROID.md): shipping the site on Google Play as a Trusted Web Activity: what is built, the Windows build traps, and why the launcher app is not Capacitor
- [docs/IOS.md](docs/IOS.md): the App Store plan, which is a much bigger job than Android: no TWA on iOS, so Google sign-in and push both have to be rebuilt. Nothing exists yet but the Universal Links file
- [docs/COMMONS_PHOTOS.md](docs/COMMONS_PHOTOS.md): the Wikimedia Commons archive gallery, and why the approval gate lives in RLS rather than in the query
- [docs/READING.md](docs/READING.md): mirroring an independent writer's WPBL coverage, headlines only, never the article body
- [docs/RECAPS.md](docs/RECAPS.md): linking an outside outlet's recap from each game page
- [docs/FAN_PHOTOS.md](docs/FAN_PHOTOS.md): fan photographs tagged by who is in them: the ingest, R2 storage and the curation tool on `/admin`
- [docs/BACKLINKS.md](docs/BACKLINKS.md): the SEO work that is not code. The markup is done; links are the remaining brake
- [docs/GOOGLE_TASKS.md](docs/GOOGLE_TASKS.md): pulling the Google Tasks backlog into the repo (paused, manual only)
