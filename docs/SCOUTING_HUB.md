# Scouting hub

`/scouting`: stats on every player who is not on a 2027 WPBL roster, for the few people the
owner lets in. Private and non-commercial; World Cup data is cleared for use here.

## Who gets in

- **One account per person.** A member signs up on the site as anyone does (email and password,
  or Google) with the email the owner added in `/admin` → Scouting. Membership is that email in
  `scout_members` with `active = true`; turning the switch off ends access at the next read.
- The email must be confirmed (`auth.users.email_confirmed_at`), so nobody can sign up with a
  member's address and walk in. The site owner is always a member.
- **Matchers** are members with `can_match` on (the Matcher switch in `/admin` → Scouting). Only
  they see Matches on `/scouting` and can answer it (`is_scout_matcher()`); the owner always can.
  The switch does nothing for someone whose access is off.
- **The route is not the lock.** It is noindex, disallowed in robots.txt, not in the sitemap and
  not in `src/lib/edgeTables.ts`, but all of that only keeps it out of sight. The lock is in the
  database: the six tables have RLS on and no policies, and every read is a `security definer`
  RPC that checks `is_scout()`.
- **One way out, on purpose.** Regional national-team lines (`wbsc-americas`, `wbsc-asia`,
  `wbsc-europe` only) are public on player pages, as copies: on a 2027 draft pool player's
  `wpbl_draft_pool_additions` row (migration 20261215233620) and, for the people joined to a WPBL
  player, in `wbsc_regional_lines` (20261216003114). Nothing else of the hub's is public. A load
  re-copies both before it commits, then rewrites `src/intl/wpblNationalTeams.json`: commit it.

## The access log

Every scouting RPC calls `scout_log(view, subject)` before it answers, allowed or not, so the log
holds every read of every page and every refusal. A row is the time, the account (if any), the
view (`open`, `list`, `player`, `note`, `note-delete`, and the matcher's `matches` and `match`), what was read, and the IP, country and user agent
from Cloudflare's request headers. Rows with view `export` are from the CSV export, removed Dec 17, 2026.

- A refusal returns `{"denied": true}` rather than raising, because an error would roll back the
  log row that records it.
- Refusals are capped at 60 an hour per IP, so a script hammering the RPCs cannot fill the table.
- `/admin` → Scouting marks a row **New** the first time a reader shows up from that country on
  that browser. A member on a new laptop, or a login someone else is using, shows up there first.

## Data

| Source | Where it lives | How it gets there |
|---|---|---|
| WPBL | `wpbl_player_seasons` | Read at call time; regular season and postseason are separate lines |
| World Cup | `scout_lines` (`source = 'wbsc'`) | `npm run scouting-load -- --wbsc <archive/wbsc>`, from the files `npm run wbsc` writes |
| WBSC regions, Venezuela | `scout_lines` (`wbsc-asia`, `wbsc-americas`, `wbsc-europe`, `venezuela`) | `npm run scouting-load -- --source wbsc-events`: fetches 16 events into `.wbsc-cache/scouting/` (`WBSC_EVENTS` in `src/scouting/wbscEvents.ts`) |
| Japan | `scout_lines` (`japan`) | `npm run scouting-load -- --source japan`: fetches five Omyutech cups into `.omyu-cache/` (`JAPAN_CUPS` in `src/scouting/omyutech.ts`) |

- People are keyed `wpbl:<uuid>` for anyone the WPBL knows, so their league and World Cup lines
  hang from one person, `wbsc:<slug>` for WBSC's other players and `omyu:<birthday>-<kanji>` for
  Japan's.
- "Off a roster" is the latest 2027 `wpbl_roster_moves` row per player not being `released`
  (`scout_rostered_2027()`). The page can show rostered players too, for comparison.
- The list sends only each line's top-level numbers (`scout_numbers`); the WPBL seasons' nested
  objects (pitch mix, splits) would triple it for nothing the table shows.
- **ERA is per 7 innings for every source**, as everywhere on the site. Japanese leagues print it
  per 9; convert before comparing.
- The loader replaces a source whole in one transaction: a player the importer dropped loses their
  rows, and a failed load leaves the old rows standing. `--dry` prints the counts and writes nothing.

### The WBSC events (`--source wbsc-events`)

- **Lines are box scores summed, checked twice.** Each game's rows must add up to its own totals
  line, and each player's event line must equal WBSC's own event totals
  (`/api/v1/stats/events/<key>/index`, the numbers its stats page shows). Any mismatch stops the
  load; the ones checked by hand on WBSC's pages are in `KNOWN_FAULTS`. The 2023 BFA Asian Cup's
  schedule leaves out a Hong Kong game its totals count, so that event's lines come from the totals
  (`linesFromTotals`).
- **WBSC player ids are per event**, so people are joined across events, and to the people already
  in the hub (World Cup people, and WPBL players by their hometown's country), by accent-folded
  name in any word order plus country. Birth years more than two apart are two people; within two
  they are one, keyed differently at one event.
- **A shortened name joins by a looser rule** (`looseMatch`): the same first name, and every name of
  the shorter in the longer, so "Abril Amaro" finds "Abril Yosmeily Amaro Rojas". Only when it fits
  exactly one person and the birth years agree. Every such join, and every name two people could
  have, goes to `.wbsc-cache/scouting/review.json` for a read-down.
- New people are `wbsc:<country>-<name>`; two of one name get their birth years in the id.
- **Bios** (position, bats, throws, birth year) come from each event's roster as the box score
  carries it, the latest event first, into `scout_people`. The WPBL's own fields win where it has
  them. Age from a year alone is the age reached that year.
- Like the World Cup import, the fetched pages stay on the machine that ran it: WBSC has not
  cleared its data for this public repository, and the tests use made-up players.

Load counts on Dec 15, 2026: 2,091 event lines, 1,234 people; 975 new (506 of them Venezuelan),
259 joined to people already in the hub (239 from the World Cup, 20 WPBL players), 169 of those
joins by the looser rule.

### Japan (`--source japan`)

- **Five Omyutech cups**: the 2026 All-Japan Women's Championship (20260002150), the All-Japan
  Women's Adult Team Championship (20250000993, 20260022217) and the Premier Venus League
  (20250024851, 20260007467). The league's cup already counts its interleague games, so the
  interleague cup (20260007470) is never loaded.
- **Lines** are each team's `teamStats.action` rows, pitchers' batting included; **bios**
  (position, hands, full birthday) are `teamPersons.action`. In that JSON `dobNum` is doubles and
  `dbNum` is hit by pitch. Omyutech's own sums sometimes disagree with themselves (a PA total off
  its parts, a team row off its players); those go to `.omyu-cache/reports.txt` and do not stop
  the load.
- **Names stay in kanji.** A machine romanization of a given name is wrong often enough to join two
  people who are not one, so across Omyutech's cups a person is one kanji name with one birthday,
  and nobody is joined to a romanized hub person (World Cup, WBSC or WPBL) by the loader.
- **Players from abroad** are in Latin letters, spelled a new way at each cup, with no country given:
  theirs is left empty, and they are never a matcher's candidate. One known to be in the hub
  already is joined by the loader from `JAPAN_JOINS` (`omyutech.ts`): Claire O'Sullivan was three
  people here, and five other players one each, until Dec 25, 2026.
- **Every other join is a matcher's call**, on `/scouting` → Matches (below). The loader writes one
  question per hub player from Japan who could be in these cups into `scout_matches`: a WPBL
  player's candidates share their exact birthday, anyone else's share the birth year and agree on
  bats and throws. A reload keeps an answer while its player is still a candidate, and a "none"
  until someone new turns up.

Load counts on Dec 15, 2026: 1,886 cup players, 1,015 people, 1,886 lines; 7 held, 0 matched (41
questions open, 6 with a same-birthday WPBL candidate); 104 Omyutech disagreements reported.

### The matcher

- **The answers are read, never written into the lines.** `scout_lines` keeps every Omyutech
  player under their own `omyu:` id. `scout_all_lines()` hangs a matched player's lines on the
  person they were matched to, and `scout_all_people()` drops the matched player as a person of
  their own and fills the hub person's gaps (a full birthday where WBSC gave a year, a position)
  from them. So an answer shows at once, and Undo or Reopen takes it back the same way.
- **Held players**: an Omyutech player born the same day as a WPBL player whose question is open is
  left out of the hub (`scout_held()`). Shown on their own, a player on a 2027 roster would
  appear as a prospect under their kanji name.
- One Omyutech player answers one question at most (a unique index on `answer`); the RPC says
  which hub player already has them.
- `scout_match_list()` sends the questions, the candidates' own lines and bios, and the hub
  players' lines from other sources; `scout_match_answer()` saves one answer with who gave it.
  Both log first and answer a refusal with a value, like every scouting RPC.
- The table has a `source` column for other sources' joins, but the WBSC events' doubtful joins
  are not among them (below).

### Why the WBSC events' doubtful joins are not in Matches

Looked at on Dec 15, 2026, and left in `review.json`: they do not fit the matcher's question.

- **The question runs the other way.** A Matches question is one hub person and the players who
  could be them, with one answer, and a candidate answers one question at most
  (`scout_matches_one_answer`). A WBSC doubt is one event player and the hub people they could be,
  and one hub person can take several event players: 14 of the 155 looser-rule targets take two
  shortened spellings each (28 of the 169 joins). One answer per hub person cannot say "both".
- **The loader applies these joins itself.** It writes a looser-rule player's event lines under
  the hub person's id, so there is nothing for an answer to take back. To answer them at read time
  the loader would have to store each doubtful player under their own id, and `scout_matched()`
  would carry joins in both directions and in chains (an Omyutech player matched to an event
  player who is joined to a World Cup person). `scout_all_people()` fills a person's gaps through
  a join that assumes one matched player per person, so it would list a person twice.
- **What it would take**: questions keyed by the doubtful event player, with the hub people as
  candidates and no one-answer index; the loader storing those players under their own ids, with
  each looser-rule join written as a proposed answer (no `answered_by`) so nothing changes until a
  matcher says no; `scout_matched()` following one hop of event joins after the Omyutech ones;
  `scout_all_people()` filling gaps from one matched player per field; and Matches reading a
  doubtful player's own stored lines rather than `scout_all_lines()`, which would already show
  them on the hub person. A loader change, two or three function rewrites and a second question
  layout on Matches.
- **The one ambiguous name is a World Cup duplicate.** Kyra van Genderen (NED) is two World Cup
  people, `wbsc:kyra-genderen-van` (2012, 2014) and `wbsc:kyra-van-genderen` (2010, 2016), so her
  European Championship lines became a third, `wbsc:ned-kyra-genderen-van`. The fix is in the
  World Cup import's names, not here.

## Internal use only

No export: the CSV button and `scout_note_export` were removed on Dec 17, 2026, because two
publishers' terms forbid republishing (Sources view below) and a file leaves the hub in a way a
sign-in page does not. Do not add one back, nor a Copy or print layout, without the publishers'
written permission. The page heading and every player dialog carry an "Internal use only" label,
so a screenshot of either carries it too.

## Sources view

`/scouting` → Sources lists every source the hub reads, what it takes, how, and what the
publisher's own terms say, from `src/scouting/sources.ts` (terms read Dec 17, 2026). Static: no
read, nothing logged, but behind the same membership check, since its event lists map what the hub
holds. `src/scouting/__tests__/sources.test.ts` fails if a source in `SOURCE_LABELS`, an event in
`WBSC_EVENTS` or a cup in `JAPAN_CUPS` is missing from it, so add the entry with the event.

- **Two publishers' terms forbid what the loaders do.** wbsc.org's Terms of Service (updated
  Jul 9, 2024) forbid robots and republishing without written consent; Omyutech's (Mar 27, 2020,
  Article 20) forbid crawling or scraping by anyone using the service. The regional WBSC sites
  publish only a data protection policy, and ven.wbsc.org has no terms of its own. Every
  robots.txt allows the pages read.

## WPBL lines in the hub (Dec 17, 2026)

- **A WPBL line's team is the team that season's games say**, in the order played ("NY, BOS"
  after a mid-season trade), from `wpbl_batting_lines` and `wpbl_pitching_lines`; null when the
  season has no game lines. Never `wpbl_players.team_id`: that is the team today, and every
  offseason move relabeled a past season.
- **A WPBL player's country falls back to their hometown's last part**
  (`scout_hometown_country()`), as an IOC code. An unlisted country gives null: add it there.
- **The list sends only the keys the table sums** (`scout_list_numbers()` in `scout_prospects`),
  with rostered players included, and the 2027 rosters switch filters in the browser. Keep the two
  key lists in that function alike with `battingOf` / `pitchingOf`.

## Notes

Members write notes on a player in the player dialog; every member sees every note, with its
author and time (`scout_notes`).

- **Same lock as the rest.** `scout_player` returns the notes with the lines; `scout_note_add` and
  `scout_note_delete` write. All three log first (`player`, `note`, `note-delete`) and answer a
  refusal with `{"denied": true}`; a bad note (empty, over 2,000 characters, on a player the hub
  no longer shows) comes back as `{"error": ...}`. Both writes answer with the player's notes as
  they now stand, so the dialog also picks up what others wrote meanwhile.
- **The list carries counts, never bodies.** `scout_prospects` sends each person's count of live
  notes (`notes`, counted where `scout_notes_of()` shows them) for the badge on a row; the bodies
  come only with the player, through `scout_player`, which logs the read.
- **No editing; delete is soft.** Only the author or the owner deletes, and the row stays with
  `deleted_at` and `deleted_by`, so the owner can see what was removed and by whom.
- **A note keeps the id it was written on, and follows matches at read time.** A note on an
  Omyutech player who is later matched shows on the hub person they were matched to (marked "On
  <kanji name>"), and goes back with an Undo, the same way their lines do (`scout_notes_of`).
  Rewriting `person_id` on a match would lose where the note came from, so an Undo could not
  send it back. A note cannot be written on a player the list no longer shows.
- **A reload that loses a note's player stops.** The loader rekeys or drops people (a new join, an
  importer dropping someone), and a note on a gone id would vanish with nobody told. So
  `npm run scouting-load` refuses, listing the notes; move each with `update scout_notes set
  person_id = ...`, or pass `--allow-orphan-notes` to load anyway (the notes stay stored and
  return if the id does).

## Adding a source

1. Write a pure transform in `src/scouting/` that turns the source's files into `scout_people` and
   `scout_lines` rows, with a test. Reuse `wpbl:<uuid>` for anyone the WPBL knows.
2. Add it to `scripts/load-scouting.ts` and to `SOURCE_LABELS` in `src/scouting/lines.ts`.
3. Batting keys the summaries read: `g pa ab h doubles triples hr bb hbp sf sh so sb cs r rbi`.
   Pitching: `g gs outs h r er bb hbp so hr bf`. Anything else is kept but not summed.
