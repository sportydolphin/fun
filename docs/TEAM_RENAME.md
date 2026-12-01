# Team rename: the code names

The copy says "team" everywhere since v1.287.1 (Nov 30, 2026), and `src/test/houseRules.ts` fails
the old word in any comment, sentence, label or doc. What it does not touch is code: about 2,400
identifiers across 206 files still say `club`. This is the plan to rename every one of them.

**When:** after the redesign merges to `main`, in one pull request on a quiet day with no other
branch open. Every open worktree conflicts with it (about 15 on Nov 30, the redesign worst of all),
so it waits for them rather than making each one rebase through it.

## What changes

Every identifier with the word in it, by the mapping `club` → `team`, `clubs` → `teams`, `Club` →
`Team`, `CLUB` → `TEAM`, compounds included (`byClub` → `byTeam`, `ClubBadge` → `TeamBadge`).
`clubhouse` and `clubbed` are other words and stay.

Files, renamed with their imports:

- `src/ui/ClubBadge.tsx` → `TeamBadge.tsx`
- `src/mlb/clubNicknames.ts` → `teamNicknames.ts`
- `src/wpbl/__tests__/clubPreview.test.ts` → `teamPreview.test.ts`
- `src/wpbl/__tests__/seasonClubs.test.ts` → `seasonTeams.test.ts`

Every name, with its count on Nov 30:

`club` 718, `clubs` 388, `byClub` 161, `CLUBS` 80, `clubName` 47, `WPBL_FINDER_CLUBS` 35,
`seasonClubs` 30, `Club` 30, `clubId` 28, `FinderClubAlias` 26, `clubOf` 25, `MLB_CLUBS` 25,
`setClub` 24, `clubAbbr` 23, `mlbClubById` 21, `CLUB_CITIES` 19, `withSeasonClubs` 15, `isRealClub`
15, `ClubBadge` 15, `sectionClubs` 14, `clubLines` 14, `clubWords` 13, `parseClubPage` 12,
`fieldingClub` 12, `clubRow` 12, `club2026` 12, `decodeFinderByClub` 11, `clubPageSuggestions` 11,
`clubFieldingInningLines` 11, `CLUB_BAND` 11, `storedSeasonClubs` 10, `matchesClubNickname` 10,
`clubsNamed` 10, `clubLabel` 10, `chartsClub` 10, `clubOnly` 9, `clubHint` 9, `MLB_FINDER_CLUBS` 9,
`ClubRun` 9, `ClubRecord` 9, `soleClub` 8, `parseClubScope` 8, `clubRows` 8, `clubPoints` 8,
`clubIds` 8, `clubFieldInnings` 8, `Clubs` 8, `ClubPagePart` 8, `clubSeason` 7, `clubPlays` 7,
`clubGames` 7, `CLUB_WORDS` 7, `CLUB_KEY` 7, `takeClubs` 6, `clubsOn` 6, `clubinning` 6,
`clubColors` 6, `activeClub` 6, `ClubBoard` 6, `CLUB_NAMES_2026` 6, `wpblClubPreview` 5,
`setFieldingClub` 5, `pickClub` 5, `liveClub` 5, `club_page` 5, `clubRuns` 5, `CLUB` 5,
`fromLinesClubs` 4, `fetchClubGames` 4, `clubseason` 4, `clubless` 4, `clubColor` 4, `clubChips` 4,
`ClubLine` 4, `CLUB_SEASON_TOKEN` 4, `CLUB_RUNNER_EVENTS` 4, `CLUB_INNING_TOKEN` 4, `CLUB_FIELDS` 4,
`setClubs` 3, `setChartsClub` 3, `rosterClubName` 3, `perClub` 3, `parseClubRecord` 3, `onClub` 3,
`clubTotals` 3, `clubSeen` 3, `clubOptions` 3, `clubNamed` 3, `clubEyebrow` 3, `clubCards` 3,
`clubBadge` 3, `clubAvatar` 3, `SKELETON_CLUB_CHIPS` 3, `MlbClub` 3, `ClubSide` 3, `ClubReturning`
3, `ClubPageSuggestion` 3, `ClubGame` 3, `ClubChip` 3, `ClubCell` 3, `ClubBox` 3, `CLUB_TOKEN` 3,
`CLUB_TABLE` 3, `CLUB_ROW` 3, `CLUB_RECORD` 3, `CLUB_OPTIONS` 3, `CLUB_NAME` 3, `CLUB_HEAD` 3,
`CLUB_COLORS_KEY` 3, `writeClubColors` 2, `topClub` 2, `setClubsOn` 2, `setClubLines` 2,
`setClubColorsState` 2, `setClubColors` 2, `readClubColors` 2, `pitClub` 2, `pastClub` 2,
`oncePerClub` 2, `clubsIn` 2, `clubStreakRows` 2, `clubRecordRows` 2, `clubRe` 2, `clubProp` 2,
`clubPointsFor` 2, `clubPages` 2, `clubNicknames` 2, `clubMeta` 2, `clubMentions` 2, `clubGame` 2,
`clubFullName` 2, `clubAsOf` 2, `batClub` 2, `PIT_CLUB_COLUMNS` 2, `MLB_CLUB_NICKNAMES` 2,
`HIT_CLUB_COLUMNS` 2, `FLD_CLUB_COLUMNS` 2, `Clubname` 2, `ClubTotals` 2, `ClubShareInput` 2,
`ClubName` 2, `CLUB_STREAK` 2, `CLUB_SHELVES` 2, `CLUB_SEASON_KEYS` 2, `CLUB_SEASON_COLUMNS` 2,
`CLUB_RATES` 2, `CLUB_PAGE_WORDS` 2, `CLUB_KEYS` 2, `CLUB_IN_PROSE` 2, `CLUB_IN_CODE` 2,
`CLUB_FROM_MIGRATION` 2, `CLUB_FIRSTS` 2, `CLUB_FEATS` 2, `wpbl_scorigami_club_colors` 1,
`useClubChipsFit` 1, `club_colors` 1, `clubKey` 1, `adopted_club_ids` 1

## What does not change

Values that are stored, shared or typed keep the word, because renaming them breaks something live:

- **Analytics.** The palette's `clubs` event prop and the `club_page` pick kind are in `events`,
  and the `admin_search_palette` RPCs read `props->>'clubs'`. Renaming the TypeScript property that
  carries them is fine only if the value written stays `clubs`.
- **Find's grain tokens** `club`, `clubinning` and `clubseason` in the `q=` of every shared Find
  link. New links may write a new token only if the old three still decode.
- **`FinderPer`'s `'club'` value** and the other string unions (`NoteLens`, `PickKind`,
  `eventAudit`'s `who`), unless every reader is checked; a value is not prose and the house rules
  already allow it.
- **`CLUB_COLORS_KEY`** (`wpbl_scorigami_club_colors`), the Scorigami toggle in `localStorage`:
  rename the constant, keep the key, or a reader's setting resets.
- **The search words.** `club` and `clubs` stay in the lists a typed question is read against
  (`CommandPalette.tsx`'s synonyms, `finderParse.ts`'s filler words), since readers still type them.
- **Applied migrations**, which are history.
- **`shared/*.js` with a `.d.ts` beside it**: rename both halves together, or neither.

## How

Not a find-and-replace. `club` and `team` already live side by side in 315 of the 525 files that
have either, so a text swap would turn `const club = teams.get(team)` into a variable that shadows
the one it reads, which typechecks and is wrong.

1. A script over TypeScript's language service renames one declaration at a time
   (`findRenameLocations`), so every reference moves with it and nothing else does.
2. Before each rename it asks the checker whether the new name already resolves at any of the
   symbol's references (`resolveName`), or the property's type already has it. If so it skips that
   symbol and lists it; those are renamed by hand with a name that says what they hold.
3. Anything in the list above under "does not change" is on the script's skip list.
4. Then typecheck, lint, the full test suite, `npm run sweep`, and a read of the diff for any
   string value that moved.
5. Last, extend the house rules to fail `club` in an identifier too, with the stored values above
   as its allow list, so the word cannot come back in code either.
