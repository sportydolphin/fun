# Scouting hub

`/scouting`: stats on every player who is not on a 2027 WPBL roster, for the few people the
owner lets in. Private and non-commercial; World Cup data is cleared for use here.

## Who gets in

- **One account per person.** A member signs up on the site as anyone does (email and password,
  or Google) with the email the owner added in `/admin` → Scouting. Membership is that email in
  `scout_members` with `active = true`; turning the switch off ends access at the next read.
- The email must be confirmed (`auth.users.email_confirmed_at`), so nobody can sign up with a
  member's address and walk in. The site owner is always a member.
- **The route is not the lock.** It is noindex, disallowed in robots.txt, not in the sitemap and
  not in `src/lib/edgeTables.ts`, but all of that only keeps it out of sight. The lock is in the
  database: the four tables have RLS on and no policies, and every read is a `security definer`
  RPC that checks `is_scout()`.

## The access log

Every scouting RPC calls `scout_log(view, subject)` before it answers, allowed or not, so the log
holds every read of every page and every refusal. A row is the time, the account (if any), the
view (`open`, `list`, `player`, `export`), what was read, and the IP, country and user agent
from Cloudflare's request headers.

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

- People are keyed `wpbl:<uuid>` for anyone the WPBL knows, so their league and World Cup lines
  hang from one person, and `wbsc:<slug>` for everyone else.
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

## Adding a source

1. Write a pure transform in `src/scouting/` that turns the source's files into `scout_people` and
   `scout_lines` rows, with a test. Reuse `wpbl:<uuid>` for anyone the WPBL knows.
2. Add it to `scripts/load-scouting.ts` and to `SOURCE_LABELS` in `src/scouting/lines.ts`.
3. Batting keys the summaries read: `g pa ab h doubles triples hr bb hbp sf sh so sb cs r rbi`.
   Pitching: `g gs outs h r er bb hbp so hr bf`. Anything else is kept but not summed.

Next: Japan from Omyutech's `teamPersons.action` JSON: the All-Japan Women's Championship, the
women's amateur team championship (cups 20250000993 and 20260022217) and the Women's Premier Venus
League (the Premier cup only, never added to the interleague cup it already includes), then
shared notes.
