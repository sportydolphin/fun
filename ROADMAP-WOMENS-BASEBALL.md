# The World Cup on WPBL pages

> **The site is the WPBL** (owner, Dec 24, 2026). This file was the plan for a site covering all of
> women's baseball (Oct 15 to Dec 24, 2026): a World Cup section, a league list, the AAGPBL and other
> leagues. That plan is dropped. Its last full version, with the unreleased World Cup pages it
> describes, is commit `6657629c`.

## The rule

A World Cup or national-team stat is on the site when it says something about a WPBL player. The
competition has no pages, search results, standings or player pages of its own.

Why: one league covered fully is worth more to its readers than several covered in part. The World
Cup rows on WPBL player pages were opened 4 times, in 3 visits, between Nov 13 and Dec 24, 2026.

## What stays

- **WPBL player pages**: a player's World Cups (`wbsc_world_cup_lines`, public since Nov 13) and
  regional national-team events (`wbsc_regional_lines`), each row opening the event on wbsc.org.
- **Draft pool pages**: the same, from the addition's own row. For a player with no WPBL game they may
  be the only stats there are.
- **Projections** (/admin) and the **scouting hub** (members only), which read the wider World Cup data.
- **The importer** ([docs/WBSC_INGEST.md](docs/WBSC_INGEST.md)) and its files in `archive/wbsc/`, which
  all of the above are built from. `--site` still writes every player's file, because the scouting
  hub loads them.

## Permission

- **Implied permission** (owner, Nov 2, 2026). WBSC was asked in October and no reply is recorded, so
  its stats are shown on the footing the WPBL feed is on, unless WBSC objects. No notice is sent (owner,
  Nov 13): WBSC can reach the owner through Corrections on the Data sources page.
- **The terms we keep**: credit and link wbsc.org, never its video, photos, marks or scorer's sentences.
- **No WBSC data in git.** The repository is public, and its history cannot be taken back.
- **On a "no"**: empty `wbsc_world_cup_lines`, `wbsc_regional_lines` and `wbsc_person_world_cups`, null
  `world_cup` and `regional` on `wpbl_draft_pool_additions`, purge the edge cache, and delete
  `.wbsc-cache/` and `archive/wbsc/` (ARCHITECTURE, the database section).

## The 2027 Finals (Jul 19 to 25, Rockford)

- After the last game: import the Finals, link their players to WPBL players by hand (`--propose`,
  `--confirm`), then `--international` and `--upload`.
- To consider: one card during the event, the WPBL players there and how each is doing. No standings,
  bracket or pages for anyone else.
