# WPBL feed and ingest traps

What the league feed does that it never says, and what the ingest does about it. Also binding on `scripts/check-wpbl-drift.mjs` and every other script that reads the feed. The player-id trap lives in [`src/wpbl/CLAUDE.md`](../../../src/wpbl/CLAUDE.md) because most of its consequences are on the page; it applies here too.

- **A function only our jobs run checks the caller's role itself** (`isServiceRole`,
  [`_shared/callerRole.ts`](../_shared/callerRole.ts)), first thing in the handler. Supabase's
  `verify_jwt` checks a token's signature, not whose it is, so never deploy one with
  `--no-verify-jwt`, and run it by hand with the service-role key.

- **`wpbl_game_plays` is a mirror. Never fix a scoring error by editing it.** `wpbl-ingest`
  deletes and reinserts every play for a game on each pass, so an edit survives two minutes
  and then vanishes with no trace it existed. Corrections go in `wpbl_play_corrections` and
  are applied as a read-time overlay keyed on `(game_id, sequence)`, never the play's uuid,
  which is regenerated on every reinsert. Same reasoning for every other mirrored WPBL
  table. See [`docs/PLAY_VALIDATION.md`](../../../docs/PLAY_VALIDATION.md). **The one table that is
  the opposite is `wpbl_game_revisions`**, which records what the league changed after a
  game went final. It is append-only, written by a single call inside
  [`scripts/check-wpbl-drift.mjs`](../../../scripts/check-wpbl-drift.mjs) that must stay BEFORE the
  repair, and nothing can regenerate it: the repair replaces the old scoring and the feed
  only ever serves the current version, so rebuilding this table would empty it in silence.

- **A TEAM'S FEED ID IS NOT THE TEAM EITHER, and the postseason proved it.** The league mints a
  new team id per context exactly as it does per player: Boston is `9f08or2mffx81409` all regular
  season and `rknw1oz8pl20apx4` in the bracket, same name, same team, both live in `/games` at
  once. `wpbl_teams.api_id` held one id, so `wpbl-ingest` could map neither postseason team and
  pushed `unmapped team in <game>` into `summary.errors` for all four bracket games, every pass,
  for two days. **`summary.errors` did not then set `ok: false`**, so the run logged `ok: true` and
  the only surface that noticed was an amber chip on `/admin` that nobody was looking at. Since
  Oct 2026 any entry there makes the run `ok: false`, which pages with the first errors named;
  do not add an expected, routine error to it, or the alarm learns to be ignored. Game 1 was
  played on Sep 9, 2026 with no row on the site: no scoreboard line, no Game Center, no push, no
  Discord recap. `wpbl_teams.api_ids` now holds every id a team has held and the ingest matches on
  any of them; it also ADOPTS an unseen id whose feed name matches a team exactly, and persists it,
  because the next set the feed mints will otherwise fail the same silent way. Two things to keep
  from it. **The postseason player ids are new too** and resolve on `(team, name)`, which is only
  safe because the team maps first: get the team wrong and every one of those lines forks a
  duplicate roster row. And **the feed sends `counts_in_standings: true` on postseason rows**, so
  the flag is useless here and `countsInStandings()` is holding the postseason out of the standings
  and every season total on its `game_type` backstop alone.

- **The postseason is a SEPARATE presto season, and it does not use the timezone-twin
  encoding.** The bracket games live under "Womens Pro Baseball League Playoffs 2026" with its
  own `season_id`, which is the root of the new team ids above and of this: the regular season
  publishes each game twice, tagged Central and tagged Eastern an hour apart, and `correctedStart`
  exists only to collapse that pair. The playoffs publish ONE copy, tagged Eastern, already
  carrying the true instant, so the shift put every bracket game an hour late. Sep 9's game was
  stored at 7:00 PM Central against a 6:00 PM first pitch, and nothing on the site said so: a
  start time is only ever contradicted by the game itself starting, which nobody is watching for.
  `correctedStart` now skips the shift on a postseason `game_type`. **The league's own schedule
  page is the check**, `womensprobaseballleague.com/schedule/`, which prints Pacific and agrees
  with `POSTSEASON_SCHEDULE` on all 11 postseason games. **And the feed's times can simply be
  wrong**, separately from any math we do: on Sep 9, 2026 its Sep 10 row said 5:00 PM Central
  against the league's 6:00 PM and had not been updated since Sep 7, so a game time that
  disagrees with the league page is not a bug in the conversion. It was still wrong on the
  page, which is the only place it counts: a Pacific reader was told 3:00 PM for a 4:00 PM
  first pitch, and the fix is not to touch the zone math, which was right the whole time.
  `applyLeagueStartTimes` in [`src/wpbl/startTimes.ts`](../../../src/wpbl/startTimes.ts) puts the
  league's own calendar (`wpbl_site_games`) over the feed's `start_time` for a game still
  SCHEDULED, matched on the date and both teams, and nothing else about the row. Applied in
  `WpblApp` rather than at `fetchWpblSchedule` where the section's three other schedule rules
  live, because it needs a second table the section deliberately does not wait on; the bell
  ([`notifications/gameStart.ts`](../../../src/wpbl/notifications/gameStart.ts)) and the push sender
  ([`scripts/send-wpbl-game-start.mjs`](../../../scripts/send-wpbl-game-start.mjs)) each apply the same
  rule to their own narrower read, because a reminder an hour early is the version of this that
  reaches somebody who is not even looking. Across all 34 games the feed had published the two
  sources agreed 33 times, which is what makes this a correction rather than a second opinion.

- **A game's status GOES BACKWARDS, and `completed_at` is the only field that does not.** Game 1
  of the 2026 postseason finished at 01:51Z on Sep 10. Both feed surfaces published
  `completed_at`, the list said Final, we stored final, `announceFinal` posted the recap a
  minute later. Then both surfaces reverted to `"In Progress - Bottom of 7th"` with
  `complete: false` and stayed there, and since the list status is re-read onto the row on EVERY
  pass, we followed: a live dot on a game nobody was playing, the semifinal's 1-0 lead gone from
  the bracket (which counts finals), and no second chance at the recap, because that fires on a
  not-final to final transition and the transition had been spent. `completed_at` was absent
  through the whole of the live game, checked in the bottom of the 1st, and is present on all 31
  started games in the feed against none of the 34 unplayed ones. It now outranks the status
  string in BOTH writers, the list upsert and the boxscore patch, which is what `isPlayed` in
  the phantom-suppression pass had always done with it.

- **The league feed's `/games` list caps at 50 and says nothing about it.** `GET /v1/games`
  returns a short array beside a `count` field holding the real total, exactly like the
  PostgREST cap above and just as quietly. The season crossed 50 on Aug 30, 2026 (56 records:
  the timezone twins mean rows grow at roughly twice the schedule) and the six it withheld
  included **the only copy of that night's game the league ever finished**, SF 11-9 NY with a
  full line score. `wpbl-ingest` logged `ok: true`, `error_count: 0` every two minutes right
  through it, because a truncated list is a perfectly valid list and every row in it ingested
  cleanly. The game simply did not exist to us, and the site told readers the league had gone
  quiet. **Always pass `?limit=`, and compare the row count against `count` before proceeding.**
  A short read must ERROR rather than degrade: the phantom-suppression pass reasons about which
  copies of a matchup exist, so a missing real copy makes a played game look like an unplayed
  phantom next to nothing, and phantoms get their rows DELETED.

- **A game goes read-only once it is stored final, and the league keeps editing it.** The
  every-two-minutes pass is `mode: "active"` with no `force`, so it never re-reads a final; the
  only gate that reopens one is the late-TrackMan backfill, which covers finals under 21 days old
  that still have zero tracking rows. Every correction that has reached us therefore arrived as a
  SIDE EFFECT of the league's pitch tracking being stalled, and stops the day it resumes. The
  league revises box scores long after the fact (an Aug 3 game last revised Aug 21, an Aug 8 game
  Aug 24), and **the `/games` list will not tell you**: its `updated_at` freezes at `completed_at`
  on a completed game while the boxscore's own `source_updated_at` marches on, so the only way to
  learn a game changed is to fetch the boxscore and compare. Worse, a pure SCORE correction does
  propagate on its own, because the list carries `presto_data.score` and the ingest folds it onto
  the row every pass: the scoreboard moves and the box score under it does not, so the game page
  contradicts itself rather than simply going stale.
  [`scripts/check-wpbl-drift.mjs`](../../../scripts/check-wpbl-drift.mjs) is what closes this, nightly.

- **TrackMan needs an API key, and until Dec 11, 2026 the ingest would not say if it stopped working.**
  `/games/<id>/activity` answered with no key all season and answers `401 missing api key` since
  at least Nov 6, 2026; the box score's own capped copy (`tracking_activity`) was gone from it
  before then. The league's IT gave us a key on Dec 8, 2026: `WPBL_API_KEY`, a Supabase secret
  for the ingest and a `.env` line for the rehearsal, sent as `X-API-Key`. Only `/activity` needs
  it; `/games` and the box score stay open. `fetchTracking` still falls back to the box score, which
  no longer carries any tracking, so a revoked key or a missing secret used to ingest `ok: true`
  with no pitch tracking at all. Now a missing key, or a 401 or 403 from `/activity` or `/hits`,
  lands in `summary.errors` for each game read (the `refused` callback), so the run is red within
  two minutes. A throttle, an outage or a 404 still only warns. A 429 or 5xx is retried first (`trackmanFetch`,
  4, 8 and 16 s, sized for an edge function's wall clock): the league throttles a few hundred
  requests in a few minutes, and a season published at once is caught up by the drift check
  re-ingesting every game back to back. A refused write to either TrackMan table does land in
  `summary.errors`. `npm run rehearse` prints the endpoint's status
  and whether it sent the key; check it before Opening Day. The nightly drift check also goes
  red on a refused key, and it re-ingests any game the league published tracking for after the
  21-day backfill window here stopped asking.

- **A TrackMan row can come with no batter, no pitcher and no inning, and the boards then skip
  it.** Every pitch of the Sep 14, 16 and 17, 2026 playoff games did (825 rows), and their
  `play_id` joins to nothing of ours. `scripts/fill-wpbl-tracking-gaps.mjs` matches each pitch to
  its at-bat in the play log and writes `wpbl_tracking_fills`; a BEFORE trigger on
  `wpbl_pitch_tracking` (`wpbl_tracking_fill_raw`) lays the fill into `raw` on every write, so the
  ingest's upsert keeps it. Do not drop the trigger, and do not write names into `raw` some other
  way: the next re-ingest erases them. Fills only take keys the feed left empty, and the rows list
  them in `raw.filled_keys`, with `raw.filled_from` saying how.

- **A TrackMan pitch's type can be ours, not the feed's.** Its "Fastball" label is wrong often
  enough to move a pitcher's fastball velocity by a mile an hour: 28 of Jacqui Reynolds' 2026
  "fastballs" broke glove side at slider speed. `wpbl_pitch_type_fixes` holds a movement
  rule's answer (migrations 20261215150628 and 20261215153252 have the rule and its checks), and a second BEFORE trigger,
  `wpbl_tracking_pitch_type_raw`, lays it into `raw.pitch_type`, keeping the feed's word in
  `raw.pitch_type_feed`. The generated `pitch_type` is therefore the fixed one everywhere; read
  `pitch_type_feed` when you need TrackMan's own label. A fix applies only while the feed still says
  what it was made from, so a league relabel wins. `npm run fix-pitch-types` reruns the rule, nightly
  after the drift check; never edit `raw.pitch_type` by hand.

- **A TrackMan pitch's place in the play log is `wpbl_pitch_links`, and nothing simpler.** Its
  `play_id` is one per pitch and names no play of ours, and counting pitches from the start of an
  at-bat goes wrong at the first gap: in 2026, 11% of (half-inning, batter) groups hold a different
  number of tracked pitches than the scorer logged. `scripts/link-wpbl-pitches.mjs` aligns the
  whole game on the fill job's costs plus each pitch's call, batter and inning (98.9% of 2026's
  logged pitches linked; 99.1% land on the same pitch with the calls and batters hidden), runs
  nightly after the drift check, and keys each link on the play's `(game_id, sequence)`. `match`
  says how far to trust it: on a `conflict` the scorer's `code` is the call, the radar's numbers
  are the measurement. A new call name from TrackMan reads as no call (`TRACKMAN_LETTER`) until
  it is added there; `npm run validate-pbp`'s `pitchLinks` check shows a game that stops linking.
  Warmup throws are never linked: the linker bars bare rows in a game the league named, and
  `wpbl_tracking_excluded` lists the rest, which a trigger on `wpbl_pitch_links` drops in silence.

- **The feed has a contract, [`feed-contract.ts`](feed-contract.ts), and it reports rather than
  refuses.** Every `/games` row, box score and TrackMan read (`/activity`, `/hits`) is checked with valibot against the shape the 2026
  feed actually sent (all 71 box scores and the list passed; fixtures in
  `src/wpbl/__tests__/fixtures/feed-2026/`). A broken row lands in `summary.errors`, grouped with a
  count, and is ingested anyway, because a renamed `game_type` breaks every row at once and
  dropping them would blank the site. TrackMan is checked per row (a present field has its type)
  and, on a final, per game (each field the ingest reads is on at least one row): a single pitch
  with no reading is normal and a game with none is a rename, which `?? null` would otherwise store
  as a season of pitches with no velocity. Only a list envelope with no numeric `count` stops the pass,
  because the truncation guard needs it. Two facts the contract had to learn from the real feed:
  `completed_at` is ABSENT, not `''`, until a game ends (so a final without it is the check), and an
  undecided bracket game's box score has `''` for both team ids. **The import is a bare
  `'valibot'`**, mapped in this folder's `deno.json`; a test fails if its version leaves
  `package.json`'s, and `denoGraph.test.ts` fails on any bare import the map lacks.

- **The league website's player fields changed shape in silence.** News Watch read
  `acf.player_status.value` and `acf.team_post.value`. On Nov 12, 2026 both became plain values,
  the fallback turned every player into "no status, no team", and the 130 changes were taken for
  the league clearing its records: the fix that day was to Discord's rate limit. The source then
  watched nothing for ten days with a green run. `acfValue` in
  [`shared/newsWatch.js`](../../../shared/newsWatch.js) reads both shapes and throws on a third,
  and a field empty on every record fails the source. Anything new reading `acf.*` goes through it,
  and 130 identical changes at once is a broken reader until the raw response says otherwise.
