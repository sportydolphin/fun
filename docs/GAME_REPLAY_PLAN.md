# Game replay

**Scoped Dec 21, 2026. Steps 1 to 3 are built: the demo is ready, with the broadcast.** Owner only, in
/admin, until the owner says otherwise. A finished game played back pitch by pitch, with the live notes
arriving as they would have. The same screen is the live
Game Center in 2027.

**To show it:** `/admin?tab=replay&at=b7`, then Space. It plays the bottom of the 7th in about 80 seconds.
Add `&video=1` for the league's broadcast beside it, which plays the half in real time, about 12 minutes.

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
  once reached, and "Final" waits for the last play to finish. `note.public` is never read. The marks
  on the bar do show where top notes are still to come, without saying what they are.
- **Two leaks in step 1, closed with tests on all 40 finals:** a pitch in mid at-bat carried the
  finished play's words, and its win probability counted a steal that had not happened yet.
- **The address** is `?tab=replay&game=<id>&at=b7`: `t` or `b`, the inning, then `.12` for the 12th
  frame of the half.
- **Keys:** Space plays, the arrows step a pitch, Shift and an arrow a play, N goes to the next top
  note, Home and End to either end.
- **Pace:** 2 seconds a pitch, longer on a ball in play and 2.5 more when a note lands.
- **Not on the field:** a fence (the feed has none), a fielder's movement, and the spot of a ball with
  no radar direction, which shades the scorer's zone instead.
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
- **Next, in this order:** Aug 6, Aug 23 and Sep 6 (no outage noted). Aug 20 last: it lost 283 s. All of these play in the US.
- **The video is the clock.** What is on screen is worked out from the video's own time, so an ad, a
  stall or a drag of YouTube's bar cannot separate them.
- **The score waits for the picture**: 1 second after a pitch, 6 or more after a ball in play. A
  substitution or a steal has no time of its own and goes just before the next pitch, late rather than
  early.
- A step or a jump pauses on that moment, and Play starts the video just before it.
- If YouTube will not play, the replay runs on its own timer as before.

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

## Order

1. **Replay model**: the timeline plus pitch locations, batted balls, running player lines, win
   probability and notes as of each frame. Pure functions, tested on all 40 finals: nothing in a frame
   may come from a later play. The notes changes land here. **Built**: `src/wpbl/derive/gameReplay.ts`.
   Its batting and pitching lines match every 2026 box score but for three plays RetroWPBL corrected.
   Pitchers have no earned runs, which are the scorer's ruling after the fact.
2. **The screen**, in /admin: field, at-bat, notes, controls. **Built**: see below.
   **The demo is ready here.**
3. **Broadcast sync**. **Built** for the whole demo game, not only the bottom of the 7th: see below.
4. **After the pitch**: a Replay button on every final. Notes need every earlier game's plays, so
   they are stored per game rather than worked out in each reader's browser.
5. **2027**: the same screen on a live game, replacing the Live tab.

Out of scope: MLB (sunset), 3D, fielders moving to the ball (nothing tracks them).

## Risks

- **Scorer edits.** The league corrects plays, so a note can be withdrawn.
- **Gaps.** Six balls in play in the demo game have no radar direction. Those use the scorer's words
  ("lined out to p") and are drawn as a zone, not a landing spot.
- **"First in WPBL history" is one season old.** True, and the reason to start now.
