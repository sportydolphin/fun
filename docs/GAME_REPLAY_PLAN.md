# Game replay

**Scoped Dec 21, 2026. Steps 1 to 3 are built: the demo is ready, with the broadcast.** Every game is in
/admin, for the owner only. One is public (below). A finished game played back pitch by pitch, with the live notes
arriving as they would have. The same screen is the live
Game Center in 2027.

**To show it:** `/admin?tab=replay&at=b7`, then Space. It plays the bottom of the 7th in about 80 seconds.
Add `&video=1` for the league's broadcast beside it, which plays the half in real time, about 12 minutes.

## The public page (Dec 24, 2026)

`/wpbl/replay/2026-08-30-heights-at-firebells`, with `?at=b7&video=1` for the bottom of the 7th on the
broadcast. Linked from nowhere, noindex and out of the sitemap: the owner sends it to people.

- **No notes**, the live ones or the scorers' (owner). The stored row holding the live ones stays closed,
  so the odds are a small file, `src/wpbl/replay/odds/<game id>.json`.
  `npm run replays -- --odds-files` writes it. If the league changes a play of the game, the page shows no
  odds until it is written again.
- **A game is public by being on `WPBL_REPLAYS`** (`src/wpbl/routes.ts`) with its two lines in
  `public/_redirects` and its odds file. Any other address is a 404.
- **The bar is marked by inning**, here and in /admin, where top notes used to be marked. A mark could not
  say what it was, and a run of them late gave away that something was coming. An extra inning is marked
  once the replay is in it.

## The demo game: Aug 30, SF 11, NY 9

- Bottom of the 7th, San Francisco down 9-4. The notes engine's line there: **teams down 5 or more
  after 6 were 0-13**.
- Whitmore is walked on purpose with two outs, Leguizamon singles, and Andréanne Leblanc hits a grand
  slam on a full count. Notes: first walk-off in WPBL history, first career home run and grand slam,
  seven runs to tie the inning record.
- The half is about 10 minutes of real time (first pitch 8:52 PM, slam 9:02 PM Central).
- 276 pitches have a location, all but a handful, and 49 of 55 balls in play have a direction
  and a distance. The slam: 88 mph, 347 ft.
- The league's own broadcast, the league's highlights and the condensed cut all play in the US.
- Weak spot: under half its pitches have a pitch type, so an unnamed pitch shows speed only.

Backup: Sep 3, NY 18, LA 7 (first back-to-back home runs, most runs in a game, 351 pitches
typed). More records, no drama.

## What exists

| Piece | State |
|---|---|
| Pitch-by-pitch timeline: count, outs, bases, runner moves, nine fielders | Built, tested on all 40 finals, never drawn (`src/wpbl/liveField.ts`) |
| Notes | Built (`src/league/liveNotes.ts`), shown only in /admin |
| Pitch location, speed, batted balls | In the database for all 40 games, tied to plays by `wpbl_pitch_links` |
| Win probability by play, zone drawing, field drawing | Built (`winProbability.ts`, `PitchZone.tsx`, `SprayChart.tsx`) |
| Dev replay of a final as live | Dev only, a play at a time, and its player lines show the final's totals |
| Live tab | One moment, no motion, no pitch location |

So the work is the drawing, the player, and joining these. The dev replay is not the base: it fakes
the live feed, where this reads the timeline directly.

## The screen

- **Field**: runners move, the ball travels to where the radar put it, fielders by name.
- **At-bat**: the zone with each pitch as it lands, speed, type, count, batter and pitcher with their
  lines *at that moment*, added up from the plays so far.
- **Notes**: each arrives on its play, newest on top, with the earlier plays that prove it one tap away.
  A switch between **Top notes** (what fans see) and **All notes** (what a broadcaster sees).
- **Score, line score and win probability**, all up to the current pitch.
- **Controls**: play, pause, step by pitch or play, speed, jump to an inning or the next top note, and
  a bar with a mark at each note. The link carries the moment, so a demo opens on the bottom of the 7th.
- **Pace**: compressed by default, about 2 seconds a pitch and longer on a note. Real time only with
  the broadcast.
- Phone: field, at-bat, notes in one column, controls pinned.

**With the broadcast.** TrackMan stamps every pitch, so the league's own video can drive the replay:
the video plays and the field and notes follow it. A whole game drifts (docs/PLAY_VIDEO_PLAN.md) and
Aug 30's published start does not fit its video, but one half needs only one or two offsets set by
hand. The video sits beside the replay, never under it.

## The screen as built (Dec 21, 2026)

`src/wpbl/replay/`, opened from /admin → Replay (`AdminReplay.tsx`). The rules that do not need a
screen (steps, pacing, the address) are in `src/wpbl/derive/replayPlayer.ts`.

- **Nothing shows early.** While a play is still moving, the score, count, notes, event line and odds
  stay on the frame before it. The picker has no scores, extra innings appear in the inning list only
  once reached, and "Final" waits for the last play to finish. `note.public` is never read. The bar
  is marked by inning.
- **Two leaks in step 1, closed with tests on all 40 finals:** a pitch in mid at-bat carried the
  finished play's words, and its win probability counted a steal that had not happened yet.
- **The address** is `?tab=replay&game=<id>&at=b7`: `t` or `b`, the inning, then `.12` for the 12th
  frame of the half.
- **Keys:** Space plays, the arrows step a pitch, Shift and an arrow a play, N goes to the next top
  note, Home and End to either end.
- **Pace:** 2 seconds a pitch, longer on a ball in play and 2.5 more when a note lands.
- **The ball's whole path** (`src/wpbl/derive/ballPath.ts`). The radar stops at the first bounce, so a
  single up the middle used to end at the mound. Now dots run to where it came down, and dashes run on
  in the same direction to the usual depth of the fielder the scorer names. Of 2,067 balls in 2026, 517
  end where the radar saw them land, 1,187 end at a fielder in the radar's direction, and 333 have no
  usable direction, so they go to the middle of the scorer's zone, which is shaded.
- **Not on the field:** a fence. The feed has none.
- Reduced motion draws each frame where it ends up.

## With the broadcast (Dec 21, 2026)

`src/wpbl/derive/broadcastSync.ts` (the timing) and `src/wpbl/replay/useBroadcast.ts` (the player).

- **One offset fits all of Aug 30.** The video's second zero is 23:29:56.9 UTC. Ten pitches from the 1st
  to the 7th were watched against it and each was at its release within about half a second. YouTube's
  published start did not fit, but the stream itself dropped nothing.
- **A game is added to `BROADCASTS` only after the same check**, first inning to last. A stream that lost
  footage gets a `drop` for each loss: the last pitch before it and the seconds.
- **Sep 3, NY at LA, is the second game** (Dec 21, 2026). Its zero is 23:29:59.2 UTC and it holds from the
  1st to Foxx's walk in the bottom of the 7th, where the stream lost 6 seconds. RetroWPBL has no comment
  there. So a game with no outage noted still has to be checked, but most of one can sit on a single zero.
- **The check can skip around.** Lost footage only ever moves the picture one way, so two pitches that
  agree mean nothing was lost between them. Only a stretch whose ends disagree needs a closer look.
- **Games to leave out**, from RetroWPBL's comments (`wpbl_retro_records`, `kind = 'com'`): Sep 14 (29
  outages, and YouTube's copy was edited afterward), Aug 8 BOS at NY (8 cuts), Sep 19 (2 cuts). All three
  are blocked in the US anyway.
- **Aug 13, BOS at NY, is the third game** (Dec 21, 2026). Its zero is 23:29:05 UTC. The stream lost 17
  seconds in the top of the 5th, between Kim's double and Padgham's first pitch, during a pitching
  change. RetroWPBL has no comment there either.
- **Every other broadcast that plays in the US was added on Dec 23, 2026**: Aug 2, 6, 9, 16, 20, 23, 27 and
  Sep 6. Aug 20, 23, 27 and Sep 6 sit on one zero. A play the stream lost is in `skip`, so it gets no clip.
- **The video is the clock.** What is on screen is worked out from the video's own time, so an ad, a
  stall or a drag of YouTube's bar cannot separate them.
- **The score waits for the picture**: 1 second after a pitch, 6 to 15 after a ball in play, by how far
  the runners went. A
  substitution or a steal has no time of its own and goes just before the next pitch, late rather than
  early.
- A step or a jump pauses on that moment, and Play starts the video just before it.
- If the video will not play, the replay runs on its own timer as before.

### The 29 games blocked in the US (Dec 28, 2026)

archive.org has all 40 full broadcasts (`WPBL-2026-season`, 720p, no region block). A game's `source` is a YouTube
id or a `file` there, played in a plain video element (`filePlayer.ts`) behind the same methods as YouTube's.

- **For the owner only.** The league blocks these games in the US and has not said the site may show them. A test
  keeps a file off the public replays, and `npm run video-marks` skips one, so Watch does not offer it.
- **39 of the 40 files are as long as YouTube's to the second**, and Aug 30's zero fits its file unchanged. Sep 14's
  is 29 minutes longer, because YouTube's copy was cut.
- **All 29 are timed** (Dec 28, 2026), so every 2026 game has its video in the admin replay. 19 sit on one zero
  with nothing lost. Ten lost footage, from one loss to Aug 1's eight.
- **They were timed by the picture.** A script matched the pitcher's delivery against every tracked pitch, so
  each loss shows as a step and the zero is good to about a tenth of a second. The count on the screen,
  where there was one, was then read against the log: about 13 pitches a game and on both sides of the losses.
- **Four are rougher.** Aug 5's radar times wander, about a quarter of them by more than a second. Aug 8, BOS at
  NY, and Sep 14 lost their picture at times (Sep 14 for about 50 pitches). On Sep 17 the radar missed 45
  pitches, which the replay places just before the next one it has.
- **A video can take up to about 50 seconds to open**: the browser reads the file's whole index first (8 to 24 MB,
  Aug 1's the largest) at archive.org's speed.
- **If they go public**, the files move to R2 (about 83 GB for the 29): archive.org serves them all off one
  machine, at 3 to 7 Mbps for a video that needs up to 3.3, and the uploader can take them down.

## What changed in the notes (Dec 21, 2026)

1. **A running feed beside the top four** (`feed` on a note, `pickFeed`). The top four are chosen from
   the whole game, so a replay showing them would know the ending: Whitmore's 10-game hitting streak in
   the 1st lost its place to the 7th. The feed judges each play on what came before it. Cut at every
   play of every 2026 game (3,667 cuts), it was the finished game's feed every time.
2. **Long odds score higher**: "0-13" went from 41 to 64 and is in the feed. Its payoff is a new note,
   "first win from 5 or more down after 6 innings".
3. **About 13 notes a game in the feed**, where the top list has two. The demo game has 12, spread from
   the 1st to the last swing. `npm run notes -- <game> --feed` prints one.
4. **A bug found on the way:** during a live game any go-ahead hit in a home half would have been called
   a walk-off until the next play landed. Only a final can name one now.

## Throws and the rest of the play (Dec 22, 2026)

RetroWPBL's Chadwick fields (`wpbl_retro_events`) have no public read, so the resolver stores what the
replay needs on `wpbl_play_details`, which anyone can read. Built, in the first of three pull requests:

- **The column**: `fielding`, on 2,030 of 2,898 plate appearances. Who fielded the ball, the fielders
  credited on each out in order, and who threw one away and to which base.
- **One reading, `playFielding` (`src/wpbl/derive/playFielding.ts`), drives the words and the drawing**,
  so they cannot disagree. Steals and pickoffs have no RetroWPBL row, so theirs is the feed's own words
  ("out at third c to ss to 3b"). 683 plays have a throw or a run to the bag: 648 and 35.
- **Where the accounts disagree the league's words stay and no throw is drawn: 32 plays.** On 21 the two
  name a different first fielder, mostly on hits; on 5 the runners do not match the credits, on 3 the
  chain does not, on 2 the order cannot be told and on 1 the fielder who took it was not covering the base.
  `gameReplay.test.ts` holds the count.
- **The drawing** is `src/wpbl/derive/fieldMotion.ts`: the fielder to the ball, the receiver to the base,
  a runner put out to the base it happened at, a throwing error 28 feet past it.
- **The ball** takes RetroWPBL's type (2,094) and its hit location (173) before the launch angle and the
  verbs. A landing the radar followed still wins.
- **The words** are the public play-by-play's engine, `parsePlay`, with RetroWPBL's fielders and ball
  type as an optional input: "grounded out, shortstop to first", "singled to left on a line drive". 1,154
  plays read richer. Without the input nothing changes, which a digest of every 2026 play holds. The
  replay never says "unearned", and "walk-off" only on the last play.
- **The public play-by-play says the same** (Dec 22, 2026), on finals only: `sentencesByPlay` hands Game
  Center the reading the replay uses, and `gameReplay.test.ts` holds the two to the same words on all 40
  finals. The win probability readout and the live game's last play keep the league's plain words, and so
  do the 32 plays where the accounts differ. The same change took the count out of 38 sentences with a foul
  tip ("singled to center, 2 RBI (1-2 TFFB)").

**Checked against the broadcast on Dec 22, 2026**: a 6-4-3, a runner thrown out at home on a single, a
sacrifice fly, two doubles, and three throwing errors (from third, right field and shortstop). A caught
stealing was checked without video, since no synced game has one. Every play used to settle after six
seconds, which gave away a throw home that took 9.7 and a run from first that took 10.5. Now each runner
and each throw from the outfield has its own length (`runSeconds` in `replayPlayer.ts`), rounded up. The
ball's estimated ends were right on the seven balls watched, two of them at the wall.

| Recorded | Worked out | Not recorded anywhere |
|---|---|---|
| Who fielded it, who threw to whom, and in what order | Where on the field each stood, and the way they went | How hard a throw was |
| The base a runner was put out at | When each throw and runner got there | A fielder's real route |
| Who threw one away, and usually to which base | How far past the base it went | An outfielder's throw in on a clean hit |
| Ball type; hit location on 173 | Where a ball ended after its first bounce | The fence |

## Between the pitches (Dec 22, 2026)

The second pull request. The league's log puts a steal ahead of the plate appearance it interrupted, with
no count, so the replay used to run it before the first pitch. RetroWPBL's pitch string says which pitch.

- **The column**: `between_pitches` on `wpbl_play_details`, on 409 plate appearances. Each throw and each
  runners' play with the pitches thrown before it, and the pitches a runner was going on.
- **On the field**: 248 throws over, 94 of them in no league row; 123 pitches with a runner going; and the
  radar's time on 33 throws to second. The figures here before (323 and 256) counted a string again for
  each play inside it.
- **Who was going is never said**, only that somebody was. With one runner on (75 pitches) that runner is
  drawn off the base, with dashes to the next. With more, the words say it and nobody moves: the steal that
  would tell is a later play.
- **A throw over** goes from the mound or the plate to the base in dashes. Who took it is not recorded, so
  no fielder moves.
- **The time on a steal** is shown only where the radar and RetroWPBL's string put the throw on the same
  pitch: 33 of the 36 throws that were a lone steal of second. The radar timed 158 throws in all; the rest
  are pickoffs, throws after strikeouts and throws it is not clear about.
- **On the broadcast** a steal on a pitch somebody was going on now starts with that pitch, not just before
  the next one. Watched on Dec 22, 2026: Lee on Aug 13, Benites on Aug 30 and Saiki on Sep 3, each safe on
  the field as or just after the picture showed it.
- **The at-bat card** no longer lists the last batter's pitches when a runner is put out for the third out.
- **On the broadcast a throw over is late**: nobody timed one, so it goes up just before the next pitch, the
  latest it can have been. On Aug 13 the first is up as the next pitch is thrown.

**Not placed, 10 plate appearances**: in 8 the two accounts have a different number of plays or throws, in
one the string changed after the steal, and in one the pitches shown are the league's. What the strings do
have is kept; an unmatched league row stays where the log has it. `npm run retro-resolve -- --dry-run` lists
them.

**Missing**: eight at-bats cut short by a runner's third out. RetroWPBL has their 19 pitches, 4 throws and 6
pitches with a runner going, but they are on no plate appearance's row, so the replay goes straight to the out.

| Recorded | Worked out | Not recorded anywhere |
|---|---|---|
| The pitch each throw, steal and wild pitch came on | How far a runner had got when the pitch arrived | Which runner was going, with two on |
| The base thrown to, and from the pitcher or catcher | How long the throw and the runner took on screen | Who took a throw over |
| The radar's time on 33 throws to second | | How hard any throw was |

## The scorers' notes (Dec 22, 2026)

The third pull request. RetroWPBL's scorers wrote down what a box score cannot hold, and the owner approved
showing it: under the play, word for word, with RetroWPBL's name and link on every one. Nothing parses them.

- **Which comments**: the files hold 961. All were read: the 867 that start with "$" are about the baseball,
  and the other 94 about the scoring of it (outages, pitches taken from the league's log, ejection records).
  Only the 867 are used.
- **Which play**: a comment follows the record it is about. 745 notes come out of the 867, since a long one
  runs over several records; 741 are placed. After a substitution, a stoppage or the lineups it is about what
  came before the next play, and goes up with the next pitch.
- **The column**: `scorer_notes` on `wpbl_play_details`, on 724 plate appearances.
- **When**: at the end of its play, since most say how it came out. The replay waits longer on one, by its length.
- **A line break** is the file's, at 94 characters. A line that starts in lower case is joined to the one above;
  no word or mark is changed.

**Not placed, 4**, where the league has no row for the play or has a different number of them: Aug 8 (two),
Aug 13 and Aug 16. `npm run retro-resolve -- --dry-run` lists them.

**Two say what came later**: the ejections on Aug 20 and Sep 4 end with the suspension that followed. No play
is given away, and cutting them would be editing.

## Order

1. **Replay model**: the timeline plus pitch locations, batted balls, running player lines, win
   probability and notes as of each frame. Pure functions, tested on all 40 finals: nothing in a frame
   may come from a later play. The notes changes land here. **Built**: `src/wpbl/derive/gameReplay.ts`.
   Its batting and pitching lines match every 2026 box score but for three plays RetroWPBL corrected.
   Pitchers have no earned runs, which are the scorer's ruling after the fact.
2. **The screen**, in /admin: field, at-bat, notes, controls. **Built**: see below.
   **The demo is ready here.**
3. **Broadcast sync**. **Built** for the whole demo game, not only the bottom of the 7th: see below.
4. **For readers**, starting with the 11 games whose broadcast is timed (Dec 24, 2026), in two parts:
   1. **Stored notes and odds**, so a browser reads one row and not every season's plays. **Built**:
      `wpbl_game_replays`, written by `npm run replays` for every game in `BROADCASTS`. Run it again after
      any final's plays change. A row is the owner's alone until its `published_at` is set.
   2. **The page**: an address per game, a Replay button on those finals, the phone, the loading state,
      accessibility and a share preview with no score. The table joins the edge cache here. Aug 30 is
      published first, then each of the others once it has been watched through.
   The layout, agreed Dec 24, 2026, comes before the page:
   1. **The phone on one screen. Built** (`ReplayPhone.tsx`), in `/admin`: a score strip that opens the line
      score, the strike zone and the last pitch in the field's foul corners, one line of pitches, the odds
      drawn behind the slider up to the moment on screen, everything else under Notes and More. A tap
      enlarges the zone, with every pitch's type and speed: in the corner it is cropped close and pins a
      wild pitch to its edge. Checked on every moment of the 11 timed games at six sizes (Dec 24, 2026): two in
      three are a lone pitch, so its box also holds the play before, and a play too long for it opens in full. With the
      broadcast on, a smaller field stays under the video (the whole field, with the zone and the pitches in
      its corners, on a tall phone in full screen), and nothing is ever drawn over the video.
   2. **Full screen and a phone on its side. Built**: the same boxes in another arrangement, because the
      broadcast starts over if its frame moves. An iPhone gives full screen to videos alone, so there it
      covers the page. The screen stays on while it plays.
   3. **The desktop on one screen. Built** (Dec 25, 2026, `desktopStage.ts`): every box is sized to the window,
      with the player's bar at its foot in one row. The replay is wider than the page's column where the
      window is. The win probability has a card where there is room, and is drawn behind the bar where there is
      not. With the broadcast on, the video takes the height the at-bat leaves. Checked on every moment of
      Aug 30 at nine sizes from 1024 to 2560 wide, and at Large text on two. A window too small for it scrolls, as before.
5. **2027**: the same screen on a live game, replacing the Live tab.

Out of scope: MLB (sunset), 3D.

## Risks

- **Scorer edits.** The league corrects plays, so a note can be withdrawn.
- **Gaps.** Six balls in play in the demo game have no radar direction. Those use the scorer's words
  ("lined out to p") and are drawn to a shaded zone, not a landing spot.
- **"First in WPBL history" is one season old.** True, and the reason to start now.
