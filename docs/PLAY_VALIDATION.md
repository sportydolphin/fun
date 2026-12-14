# WPBL play-by-play validation and corrections

The league's scoring has errors in it, and the league is not reachable to get them fixed at
source. So we find them mechanically instead of by watching fourteen games back, and we keep
our own corrections next to the mirror rather than in it.

Two separate things live here and they are easy to confuse:

- **Validation** finds candidate errors. It never changes any data.
- **Corrections** are our fixes, applied as a read-time overlay. Nothing writes them
  automatically; a human decides, usually after checking the video.

**Built Aug 17, 2026.**

---

## 1. The shape of it

| Piece | File |
|---|---|
| The validator | [`scripts/validate-wpbl-pbp.mjs`](../scripts/validate-wpbl-pbp.mjs) (`npm run validate-pbp`) |
| Accepted findings | [`scripts/wpbl-pbp-baseline.json`](../scripts/wpbl-pbp-baseline.json) |
| Nightly job | [`.github/workflows/wpbl-pbp-validation.yml`](../.github/workflows/wpbl-pbp-validation.yml) |
| Corrections table | [`scripts/migrations/20260817190000_add_wpbl_play_corrections.sql`](../scripts/migrations/20260817190000_add_wpbl_play_corrections.sql) |
| Run-health table | [`scripts/migrations/20260817200000_add_wpbl_pbp_validation_runs.sql`](../scripts/migrations/20260817200000_add_wpbl_pbp_validation_runs.sql) |
| The overlay | `applyPlayCorrections` in [`src/wpbl/api.ts`](../src/wpbl/api.ts) · tests in [`playCorrections.test.ts`](../src/wpbl/__tests__/playCorrections.test.ts) |
| Runs semantics | `runsOnPlay` in [`src/wpbl/derive/playByPlay.ts`](../src/wpbl/derive/playByPlay.ts) |
| Admin indicator | `WpblValidationChip` in [`src/AdminPanel.tsx`](../src/AdminPanel.tsx) · [`adminHealth.test.tsx`](../src/__tests__/adminHealth.test.tsx) |

Needs `SUPABASE_DB_URL`, the same session-pooler connection string the migration runner uses.
The checks are window functions and full-table joins across four tables, which is SQL's job
rather than something to reimplement over PostgREST.

---

## 2. Why it does not diff the box score against the play log

That is the obvious design and it does not work. Measured over the first 14 games, 291
player-games appear in both views and only 5 disagree, all of them on at-bats, with hits, home
runs, walks and strikeouts matching exactly.

The two views are generated from the same scoring input, so they inherit the same mistakes.
Credit a hit to the wrong player and both views agree with each other, and both are wrong.
Anything built on "do our two copies match" is dead on arrival.

What works instead is **baseball's own rules**, which hold regardless of what the scorer typed:
the batting order is strict, a half-inning ends on the third out, runs have to add up. A
violation of those is a real problem in the data rather than a disagreement between two copies
of it.

Every check points at one game, half-inning and lineup slot. That is the whole value: it turns
"watch fourteen games" into "check about thirty moments". **Read the output as candidates for a
video pass, not as a list of confirmed errors.**

### 2b. The diff that does work: our readers against the box score (Nov 10, 2026)

The argument above is about the SCORER's mistakes, and it holds. It says nothing about OURS. Almost
every play-log number on the site (Find, firsts, the inning and plate-appearance grains) is our code
reading the scorer's text, and a phrasing it does not know undercounts in silence: sacrifice bunts
written "SAC" with no "bunt" went uncounted until the owner caught them by hand. The box score counts
the same events without our parsing, so a gap between the two is ours until shown otherwise.

| Piece | File |
|---|---|
| The audit | `auditEventCounts` in [`src/wpbl/derive/eventAudit.ts`](../src/wpbl/derive/eventAudit.ts) |
| The script | [`scripts/check-wpbl-event-counts.ts`](../scripts/check-wpbl-event-counts.ts) (`npm run event-audit`, `-- --archive`, `-- --update-baseline`) |
| Accepted gaps, each with why | [`scripts/wpbl-event-baseline.json`](../scripts/wpbl-event-baseline.json) |
| On every pull request | [`src/wpbl/__tests__/eventAudit.test.ts`](../src/wpbl/__tests__/eventAudit.test.ts), over the archived seasons |
| Nightly, live | the last step of the job in section 5, which FAILS on a new gap |

Compared per player and game: a batter's hits, doubles, triples, home runs, walks, strikeouts, hit
batters, sacrifice flies and bunts; a pitcher's hits, home runs, walks, strikeouts, hit batters, wild
pitches and balks. Per team and game: steals, caught stealing, passed balls. Double plays are left out,
since the box credits every fielder in the chain.

**Also each batter's plate appearances**, against the box's `ab + bb + hbp + sf + sh` (Dec 14, 2026),
since every count above can be right while a row that was no trip is drawn as one. **And the log is
audited as the site reads it**, names respelled to the roster (`inRosterSpelling`): until then it was
audited raw, and the respelling took "Ashton Lansdell Dropped" for one name, ate "Dropped", and four
dropped foul balls became plate appearances on every surface while the raw log was fine. The archive
has no roster, so `-- --archive` audits the raw log. Catcher's interference is in no column of the
box's batting line, so neither sum counts it; `isCatcherInterference` keeps it out of the at-bats.

**What its first run found.** 41 gaps over 2026. 35 were ours: WPBL counted a row as a plate
appearance only when it had a pitch sequence, and the feed leaves the sequence off a trip that ended
0-0 with no pitch recorded, so 52 trips (11 singles, 3 doubles, 3 hit batters, both intentional walks,
a sacrifice bunt and the outs) were missing from every play-log board. `isPlateAppearance` in
[`src/wpbl/league.ts`](../src/wpbl/league.ts) now also reads the narrative's count, leaving out the
runner placed on second in an extra inning and a dropped foul ball, which carry one too. The FIP and
linear weights, relief leverage and fielding range read the same function.

**The box score counts a balk and a passed ball once per RUNNER it moved**, not once per pitch as the
rules do: in every 2026 game with one (12 of 12, 14 of 14) its figure is the runners the log says moved
"on a balk" or "on a passed ball", while a wild pitch is once per pitch (33 of 33). So 2026's box has
24 balks and 25 passed balls where the log has 18 balk pitches and 14 passed balls. The audit compares
those two by the box's own rule; Find and firsts count the pitch. The season tables, which sum the
box, carry the box's figure.

The 6 gaps left are the scorer crediting a hit or a strikeout to different players in the two views
(Aug 20, NY at BOS; Sep 3, NY at LA), each in the baseline with why, and candidates for a video pass.

---

## 3. The checks

| Check | Severity | What a hit means |
|---|---|---|
| `missingBatters` | high | The box score gives a batter plate appearances and the play log has nothing for them at all. The strongest check, and the one that found real errors first time out. |
| `battingOrder` | high | Consecutive plate appearances for one side must advance exactly one slot, 9 wrapping to 1. A jump repeated 3+ times means a whole slot is missing all game; a single one is likelier a mis-attribution. |
| `paCounts` | medium | The batter is in the log but short or long a trip. Catches what `missingBatters` cannot, since that one is all-or-nothing. |
| `outs` | medium | A half-inning that never reaches a two-out state, so the third out has nothing before it. |
| `runs` | medium | Runs in the play log against the final score. |
| `homeRuns` | medium | A home run whose `runs_scored` does not equal the number of occupied bases. The field excludes the batter, so those two have to agree. |
| `pitchers` | low | A pitcher in one view and not the other. |
| `trackingCoverage` | medium | A tracked final whose in-game TrackMan pitches (rows with an inning; the rest are warmups) are more than 5 off the box score's pitch total. Far short is a game the league published only part of; close but off points at the box score's pitch counts. The two 2026 games came to 288 of 289 and 289 of 289, and single pitchers differ by up to 2 at a pitching change, which is why it is per game. Silent on a game with no tracking at all. |
| `trackingCalibration` | medium | A tracked game whose pitchers' top speeds (each one's 90th percentile, so no pitch types needed) sit more than 1.5 mph off the same pitchers' averages in their other games that season: a radar out of calibration. In 2026 games spread about 0.3 mph past the noise and the largest was 1.0, mixed with arms gaining speed through August, so nothing is corrected. Needs three pitchers with 15 pitches each and three games apiece. |

Three of these were wrong when first written, and the reasons are worth keeping:

- **`outs` counted out events.** That undercounts badly: a double play is one row worth two
  outs, and a sacrifice retires the batter without being an "out" event. Written that way it
  flagged 50 half-innings, nearly all of them fine, which would have buried every real finding.
  It now uses the `outs` column, which is the state **before** a play, so a completed
  half-inning must contain a play that started with two away. The last half-inning of a game is
  exempt, since it ends when the winning run scores and is often not played at all.
- **`runs` was systematically biased.** Every gap it measured was negative, 1 to 3 short across
  15 of 28 team-games and never once over. "Has a gap" therefore said nothing. The cause was the
  runs semantics below; fixing that took it from 15 flagged team-games to 1, and that one is a
  real lead.
- **`homeRuns` claimed a feed bug that was not one, twice.** See below.

`battingOrder` deliberately excludes two benign cases: the same slot twice in a row, which is a
substitution taking over mid-slot, and slot 10, where the feed parks pitchers who never bat.

**What counts as a plate appearance was wrong for ten weeks (fixed Nov 1, 2026), and nobody read
the 27 "new" findings it produced.** The feed files an infield fly as `unknown`, so 10 real at-bats
were not counted; and it files a runner picked off or thrown out as `out` under the batter's name,
so 7 non-at-bats were. A real `out` carries a pitch count in its narrative and a runner's never
does. Together they were 21 of the 27. `classifyPa` had the same two gaps, so the batter vs pitcher
lines did too.

The other 6 are real, are accepted in the baseline, and are two games. Neither changes a score:

- **Aug 27:** Mo'ne Davis replaces Ayami Sato in center in the 4th. The box score gives Davis the
  next two plate appearances (2 AB, 1 H) and the play log names Sato on both.
- **Sep 3, NY:** the top of the 7th runs Willan (slot 8), Murphy (4), Yonetani (1), with Lahners a
  trip long and Narasaki a trip short against the box score.

Both are candidates for a video pass and a correction (§6). Neither has been watched.

---

## 4. The runs semantics, which have caught every reader so far

**`runs_scored` from the feed counts the RUNNERS who crossed, and never the batter.** A solo
home run reads 0, a two-run homer reads 1, a grand slam reads 3.

This is a consistent rule and not corruption. Measured over 1,352 plays, `runs_scored` equals
the number of "X scored" clauses in the narrative on every single row. Nothing else needs
adjusting either: wild pitches, errors and fielder's choices all carry their runs correctly,
because there the run belongs to a runner and the feed counts it.

It is also a trap, and it has caught every piece of code that read the field:

- The **validator** flagged 15 of 28 team-games as having lost runs. Crediting the batter took
  that to 1.
- The **play-by-play badge** in Game Center showed nothing on a solo home run, and the comment
  above it blamed wild pitches and fielder's choices. That explanation was never right: no play
  with `runs_scored = 0` mentions anyone scoring, on any of the 1,352 rows. Home runs were the
  whole gap.
- The **validator's home-run check** reported ten rows as a feed bug for carrying
  `runs_scored = 0` while their own narrative read "homered ... RBI". The data was
  self-consistent and the check was wrong. It was then rewritten to flag the `is_scoring_play`
  label on those same rows, and **that was the same mistake wearing a different hat.** Measured
  Sep 1, 2026 across every stored play, `is_scoring_play` is exactly `runs_scored > 0` with zero
  exceptions: it is a restatement of the field, not an independent flag the league can get
  wrong, so "home run not flagged as a scoring play" only ever meant "solo home run". Seventeen
  were in the findings by then and ten had been accepted into the baseline as real. The check now
  compares `runs_scored` with the number of occupied bases, which is the arithmetic the field
  actually claims, and finds nothing.
- **`firsts.ts` mis-dated a first RBI.** The Hall of Firsts tested `runs_scored > 0`, so a solo
  home run did not count as an RBI even though it credits the batter with one. Claire
  O'Sullivan's first RBI showed as an Aug 16 sacrifice when it was actually an Aug 15 solo home
  run, whose narrative says "RBI" in the feed's own words.

That last one is the argument for `runsOnPlay()` existing. `firsts.ts` had the rule written out
correctly in a comment on its grand-slam branch, twelve lines above the RBI check that got it
wrong. **Knowing the rule is not enough; it has to be callable.** Everything that needs runs on
a play now calls `runsOnPlay()`, and it has its own test.

The Hall of Firsts is the most attribution-sensitive surface in the app: a first is awarded
once and then reads as settled league history, so a wrong batter does not just mislabel one row,
it hands somebody else's milestone to them permanently.

### The sacrifices: `sacrifice` is the fly, and a bunt is "SAC" (Nov 10, 2026)

**The feed's `sacrifice` event is a sacrifice fly and nothing else**: all 35 of 2026's match the
box scores' SF. A sacrifice bunt is filed as how the batter was retired (`groundout`, or `unknown`
when the batter reached on an error) with "SAC" in capitals in the text, and **3 of the 10 never
say "bunt"** ("grounded out to 3b, SAC"). With "SAC" read as the bunt, the log's 10 match the box
scores' SH exactly, and the season has 18 bunts in all rather than the 15 the word alone finds.

Four readers each had their own rule and each was wrong in its own way: the bunt counts missed the
three; a team's half-inning in Find filed every sac fly as a sac bunt and every sac bunt as an
at-bat; batter vs pitcher counted a sac bunt as an at-bat; and the wOBA baseline counted one as an
ordinary out, against its own comment. All four now read `isSacBunt` / `isBunt` in
[`src/league/sacrifice.ts`](../src/league/sacrifice.ts), pinned by its test on the real rows.

Measured the same day against the box scores, every final: sac flies, sac bunts, doubles, triples
and home runs match exactly; hits, walks, strikeouts and hit batters are short 3, 3, 1 and 1, all
in Aug 20's blank rows (section 9). Infield hits ("singled to" a fielder) and pinch hits (each
"X pinch hit for Y" matched to X's next trip) read cleanly; two singles name no location at all.

---

## 5. The baseline and the nightly job

Run unattended, the validator reported 57 things at launch and would have reported 57 things the next day. A job
wired to "fail when anything is flagged" therefore fails every night and is ignored inside a
week.

So the job runs against a **committed baseline** of findings already seen, and reports only what
is new.

```bash
npm run validate-pbp -- --baseline scripts/wpbl-pbp-baseline.json
```

Other useful forms:

```bash
npm run validate-pbp -- --game 2026-08-01
```

```bash
npm run validate-pbp -- --json > report.json
```

**Triaging a finding** means either correcting it (§6) or accepting it. To accept:

```bash
npm run validate-pbp -- --baseline scripts/wpbl-pbp-baseline.json --update-baseline
```

then commit the baseline file. Anything not in it counts as new and shows in the admin panel.

A finding's identity is its check plus its whole row. Rows are aggregates of stable facts (date,
team, player, inning), so the same underlying problem fingerprints identically run to run, and a
genuinely new one cannot collide with an accepted one.

### The job does not fail on findings, on purpose

`wpbl-pbp-validation.yml` runs at 08:00 UTC, the small hours Central, by which point every game
of the previous day has long since gone final and nothing is mid-flight. It passes `--record`,
which writes a row to `wpbl_pbp_validation_runs` and **always exits 0**, including when the run
itself throws. A run that dies still has something to say: without that, the admin panel would
show the last good run and look healthy while the job had been broken for a week.

There is no Discord alert. One was written and removed: it needed a fourth webhook secret that
does not exist, and its condition read a variable from the step's own `env` block, which is not
available to that step's `if`, so it would never have fired.

---

## 6. Corrections: a read-time overlay

**Corrections cannot live in `wpbl_game_plays`.** That table is a mirror, and `wpbl-ingest`
treats it as one: it deletes every play for a game and reinserts them on each pass. An edit
written there survives until the next cron tick and then vanishes, silently, with no trace that
it was ever there.

So `wpbl_play_corrections` is a separate table, laid over the mirror on the way out.

**Keyed on `(game_id, sequence)`**, never the play's uuid, which is regenerated on every
reinsert and so identifies a row for minutes. `sequence` alone is not enough because it restarts
at 1 in every game, and the Hall of Firsts hands the overlay a whole season in one array.

**One row per corrected field**, not per play. A play can be wrong in more than one way (wrong
batter *and* wrong event), those are usually found at different times and by different means,
and one may be reverted without the other. `old_value` is kept so a correction can be audited
later against what the feed actually said, and so we can notice when the feed has since changed
its mind and the correction is stale.

Correctable fields are constrained by a check constraint: `batter_id`, `batter_name`,
`pitcher_id`, `pitcher_name`, `event_type`, `runs_scored`, `is_hit`, `is_scoring_play`,
`narrative`, and since Dec 1, 2026 `pitch_sequence`, `balls`, `strikes`, `fouls` (always corrected
together: the feed's counts follow from its letters on every row). An open string would invite corrections to fields the overlay does not apply, which
would then look applied and would not be. Values are text regardless of the column's real type;
the overlay casts on the way out.

`source` records how we know: `video` (strongest and slowest), `retrowpbl` (RetroWPBL's
video-checked account, the final layer over the feed since Dec 1, 2026, written and owned by
`scripts/resolve-wpbl-retro.mjs`), `derived` (a rule in the validator concluded it), `external` (a
second transcription filled a play the league left empty), or `league`.

**`source` reaches the reader.** `applyPlayCorrections` stamps it onto the play as
`corrected_source` (strongest first, when one play carries corrections from several), and the
Game Center's play-by-play draws a dagger on that row plus a counted line at the foot saying
where the account came from. It exists because the page was contradicting itself in silence: the
Aug 20, 2026 game showed two Katherine Murphy singles against a box score crediting her one, and
the second came from RetroWPBL's transcription of an inning the league published empty. The
disagreement between the two readings is real and unresolved, and is in the retro-stats
baseline; presenting it as one account that did not add up was the bug.

### Which reads apply corrections

| Read | Surface | Corrected |
|---|---|---|
| `fetchWpblGamePlays` | Game Center play-by-play | yes |
| `fetchWpblPlayLog` | Run value, win probability, the pitch-code boards, batter vs pitcher, the season's spray chart | yes, before any filter |
| `fetchWpblGameRecapPlays` | Home "Last Game" card, recap engine | yes |

The corrections table is tiny and usually empty, so the per-game reads fetch it alongside the
plays rather than after them, and the season-wide read takes the whole table rather than paging
it.

### Writing one

There is **no UI for this**, and RLS grants `select` only. Writes go through a direct psql
session or the service role. That is deliberate for now: a correction is a considered act backed
by video, not something to click. If a UI is ever wanted, the table needs an owner insert/update
policy adding, which it does not currently have despite what the migration's comment implies.

```sql
insert into wpbl_play_corrections (game_id, sequence, field, old_value, new_value, reason, source)
values ('<game uuid>', 214, 'batter_name', 'Wrong Name', 'Right Name',
        'Video at 1:42:10 shows the batter was Right Name.', 'video');
```

---

## 7. The admin indicator

`/admin` shows the check's health next to the feed mirror's own freshness, modeled on
`WpblFreshnessChip`.

| State | Meaning |
|---|---|
| **Clean** | Ran recently, nothing outside the baseline. |
| **N new** | Findings not in the baseline. Triage them. |
| **Stale** | No run in 26 hours. |
| **Failed** | The run itself errored. |

**Stale is the state that matters.** Findings are expected and the job is designed not to shout
about them, so the only thing needing attention is the run going missing. 26 hours rather than
24 because GitHub's cron is best-effort and a run slipping an hour under load is not a problem.

The thresholds are tested. The page itself was not verified end to end, since `/admin` needs an
owner sign-in.

---

## 8. What this cannot catch

Everything above tests the data against the rules of baseball. That catches plays that are
missing, duplicated, or attributed to a batter who breaks the order.

**It cannot catch two players swapped consistently through a game.** The order stays legal, the
outs add up, and both box lines look ordinary. Nothing that reads only the feed will ever see
it, which is why the answer had to come from outside the feed.

**Closed, partly, on Sep 2, 2026.** Closing it needs a second, independently produced
transcription of the same game, and `scripts/check-wpbl-retro-stats.mjs` now runs one nightly:
it derives per-batter PA, AB, H, 2B, 3B, HR, BB, SO and HBP from RetroWPBL's event files and
diffs them against our box-score lines. A consistent swap shows up as exactly the shape it is,
one batter short a plate appearance and another long one, in the same game. The Aug 27 NY at LA
game is the first it found: a strikeout we charged to Amira Hondras and they charged to Mo'ne
Davis, with the plate appearance moving the same way.

It is partial on purpose. It compares the counting stats whose Retrosheet event maps to them
without a judgment call, so it can see a plate appearance credited to the wrong batter but not
a fielding play credited to the wrong glove, and it says nothing about pitching. 18 disagreements
across 24 games are accepted in `scripts/wpbl-retro-stats-baseline.json`; the job reports only
what is new.

Baseball Reference added the WPBL to its register in Aug 2026 and would be the obvious third
opinion. It is not usable as one: the whole Sports Reference network answers 403 to an automated
fetcher and their terms forbid automated collection. There is also a question of what it would
prove, since the league's games carry `provider: "presto"` and BR's register data may come from
the same upstream, in which case agreement would show two parties ingesting one feed the same
way rather than the feed being right. RetroWPBL is the only source here that is genuinely not
downstream of it.

**The terms it runs under have not changed, and they are the reason it reads rather than
mirrors.** `github.com/exu6jh/RetroWPBL` is hand-written Retrosheet `.EVW` files with a batter id
on every plate appearance. **It carries no license, so it is all rights reserved by default and
must not be ingested or republished.** Reading it to check our own rows is a different act from
redistributing it; the author granted permission for our use on Aug 21, 2026 (ARCHITECTURE §10),
and `sync-wpbl-retro` mirrors only the `info` records. The play records stay unmirrored on
purpose: their value is as a check, and a second copy of the play-by-play would be a second
truth.

---

## 9. What the RetroWPBL check has found (Aug 27, re-run Sep 1, 2026)

Run as a check rather than a mirror, on the two games whose play-log runs disagree with their
own box score. Both were found by totaling the log per side and comparing it with the published
score, which is a stronger check than anything in §3 because it needs no rule about baseball at
all, and both were then explained line by line against RetroWPBL.

**Aug 15, LA at Boston. Found, diagnosed, and then fixed by the league before anything was
written.** The 3rd-inning row read *"Lexi Hastings stole second; Beth Greenwood stole home"* and
carried `runs_scored = 0`, leaving BOS on 3 in the box score and 2 in the log; RetroWPBL scores
the same moment `SBH;SB2`, a run. Within the hour the same row read *"Lexi Hastings stole
second; Beth Greenwood scored on a fielding error"* with `runs_scored = 1`, and the game
reconciled on its own.

**That is the standing lesson about corrections, not a footnote to this one.** `wpbl_game_plays`
is a mirror rewritten every couple of minutes (§6), so the league re-scoring a play reaches us
by itself. A correction written against the old reading would have survived the rewrite, been
laid over the new one, and made a one-run play into a two-run play, in a table nobody looks at
twice. **Re-read the row immediately before writing a correction for it**, and prefer waiting a
day on anything the league might re-score itself. The overlay is for what the feed will not
fix, not for what it has not fixed yet.

**Aug 20, New York at Boston (NY 9 in the box, 8 in the log).** From sequence 63, in the middle
of the 5th, the feed's rows go blank: no batter, no event type, no narrative, `outs` frozen at
0, fourteen of them across the 5th, 6th and 7th. RetroWPBL has all three innings in full,
including the 7th-inning hit-by-pitch with the bases loaded that is the missing run. **The
overlay cannot fix this one**: its correctable fields do not include `outs` or the bases, so the
base-out state of those rows is unrecoverable from our side. A re-ingest is the only fix, and
only if the feed has since filled them in.

This is also why the run-value table now reconciles per HALF-INNING against the line score
(`halfInningEndings` in [`runExpectancy.ts`](../src/league/runExpectancy.ts)) rather than
per game against the final score. The gap is in the top of the 7th and the line score says so,
so that one half-inning sits out and the other thirteen of a badly damaged game still count.
Fourteen blank rows carrying a pitch sequence were also being read as fourteen plate appearances
with nobody on and nobody out, in the most-populated cell on the board; a row that names no
batter is no longer a plate appearance.

**Both come back on their own if the feed fills them in.** The reconciliation runs in the
browser, over corrected plays, every time the board is opened: nothing is baked into a build, so
a re-ingest or a correction puts a half-inning back with no code change. Aug 15 is the proof.

**Aug 20 has NOT come back, and the damage is narrower than this entry first said.** Checked Sep 1
against the live feed, row by row across all 96 plays: the mirror is identical to it, so this is
what the league serves rather than something we lost. But only the tops of the **6th and 7th** are
ruined, 13 rows with no batter, no narrative and `outs` stuck at 0. The 5th's five batter-less rows
are ordinary substitution and baserunning events: they carry narratives ("Madison Willan scored."),
`outs` of 2, and 4 runs between them. Counting all 18 together overstates it. `event_type` on the
ruined rows is `unknown` rather than absent, which is the same value the feed uses for every
pickoff and substitution, so it cannot be used to tell the two apart.

### Sep 11, Semifinal A game 2: a pitching change naming a pitcher who had already left

The second correction this project has written, and the first against a line that is not a play.
San Francisco's sixth-inning change reads:

> Liz Gilder to p for Jill Albayati.

Albayati had been relieved in the bottom of the 3rd (sequence 34, *"Niki Eckert to p for Jill
Albayati"*), and the 4th and 5th were Eckert's. **The feed contradicts itself on the same row**:
`pitcher_name` on sequence 66 is Niki Eckert, and the boxscore beside it gives Albayati 2.2 IP
against Eckert's 2.1 and the win. Nothing else in the game disagrees: every play is attributed
correctly, the pitching lines are right, and one sentence of the league's prose is the whole of
it. Reported by a reader watching the game, which is `source = 'video'`.

Re-read against the live feed immediately before writing, per the standing lesson above. A
finished game also goes read-only to the ingest (the two-minute pass is `mode: "active"` with no
`force`), so unlike the Aug 15 case there is no window in which the league re-scoring this would
land under the overlay and be doubled; the only thing that reopens the game is the TrackMan
backfill.

**AND LOOKING FOR OTHERS FOUND NINE MORE, WHICH CHANGED THE FIX.** Comparing every mid-half
pitching change in the season against the `pitcher_name` on the rows around it: of 125, thirty-nine
are announced as a bare "X to p" that names nobody as relieved, and ten of the remaining 86 name a
departing pitcher who had already left. The incoming pitcher is right on all 125. So the prose is
missing or wrong about the outgoing pitcher 49 times, and `pitcher_name` is right every time.

**Those 49 are NOT corrections, and should not become them.** The play-by-play now derives its
pitching-change line from `pitcher_name`, which fixes all of them at the surface with no rows
written; `wpbl_play_corrections` still holds one row for this, the Sep 11 one, because that is the
one somebody watched. The rule this follows is the one in §6: a correction is a considered act
backed by evidence, and "the structured field disagrees with the prose" is a reason to prefer the
field at read time rather than to assert a fact about a game nobody checked.

**The first measurement of this was wrong and the reason generalizes.** It was taken with SQL
matching `to p for`, which misses the bare `X to p` form, and reported 39 changes as never
announced. Re-run with the predicate the application actually applies, all 125 are announced and
the finding is the ten wrong names instead, which is nearly the opposite story. A check written
against a pattern that merely resembles the code's is a check on something else.

**A CORRECTION ON A SUBSTITUTION ROW EXPOSED A HOLE IN THE FOOTNOTE.** `SourceNote` counts every
play carrying a `corrected_source`, and the play list's substitution branch drew no dagger, so
the foot of the page said "1 play corrected against video" with no mark above it to explain.
Every correction before this one had landed on a row rendered as a play. The substitution line
carries the mark now.

### Aug 29, New York at LA (LA 10 in the box, 9 in the log). Found Sep 1, 2026.

A third one, and the cleanest yet: bottom of the 1st, two out, bases loaded, Caitlin Eynon
doubles down the left-field line for **2 RBI**. The row carries `runs_scored = 1`, and its
narrative ends:

> ... Sarah Edwards advanced to third; Jamie Mackay scored; Samaria Benitez Samaria Benitez.

The verb is missing from Benitez's clause, her name is printed twice in its place, and
`runs_scored` counts the "X scored" clauses (§4), so the feed counts one run where its own RBI
count says two. The next row's bases agree with the transcription and not with the
number: Benitez is gone from third.

RetroWPBL scores the same plate appearance `D7/L.3-H(RBI);2-H(RBI);1-3`. Two runners home, which
is the missing run, and it is a text-generation fault rather than a scoring judgment.

**Corrected on Sep 2, 2026**, and it is the first correction this project has written: two rows
in `wpbl_play_corrections` for `(game_id, sequence 10)`, one moving `runs_scored` from 1 to 2 and
one repairing the narrative's missing verb, both `source = 'external'`. With the overlay applied
the game reconciles exactly, LA reading 10 in the play log against 10 on the board.

The row was re-read against the live feed immediately before writing, five days after the game,
per the standing lesson above: Aug 15 fixed itself within the hour and a correction written
against the old reading would have survived the rewrite and doubled the run. This one had not
moved, and a duplicated name is a text-generation fault rather than a scoring judgment anyone
is going to revisit.

It does not quiet the validator, which reads `wpbl_game_plays` directly with no overlay, so the
finding stays in the baseline. That is the right behavior: the mirror still carries the feed's
version, and the day the league fixes it at source is the day the finding should disappear on
its own.
