# Every play, on video

**Step 1 is built for all 11 broadcasts that play in the US, owner only (Dec 23, 2026)**: Watch on 807 of their
815 plate appearances (3,042 pitches): Aug 2, 6, 9, 13, 16, 20, 23, 27 and 30, Sep 3 and Sep 6. The WPBL from Day 1 channel gave permission on Dec 22 to use
its videos any way we like, and has no edit lists, so its condensed cuts are marked by hand.

## As built (Dec 22, 2026)

- **Storage**: `wpbl_video_marks`, a row a video. A mark holds the second of every pitch and the second the play
  is over, with the batter and pitch letters it was made against; `clipsOf` drops one that no longer matches.
- **`npm run video-marks`** writes the rows for every game in `BROADCASTS` (`broadcastSync.ts`). Run it after
  adding a game there, or after the league edits one of those finals.
- **Watch** in the play-by-play opens the last pitch and its result, with the whole at-bat, each pitch and the
  plays either side a press away. `ClipPlayer.tsx` is apart from `YouTubePlayer`, so a clip never saves a place
  in the broadcast or marks it watched.
- **The gate** is `useIsAdmin` in `PlayClips.tsx`. The table itself is public, like the scorers' notes.
- **The ends are worked out, not watched**: the replay's settle time and two seconds, and 28 seconds for a home
  run, which has the batter near home. Watched to the end: a double play, a double, a relay to third,
  two grand slams, a runner out at home. Watch more before opening it to readers.
- **Eight plate appearances have no clip.** The stream lost two: Robinson's groundout in the bottom of the 6th
  on Aug 2 and Studer's fly ball in the top of the 5th on Aug 9. The other six (five on Aug 2, one on Aug 6)
  have no radar time on their last pitch. On Aug 2 those include Jorge, Day-Bédard and Kaplan in the top of
  the 3rd, whose pitches were tracked but which `link-wpbl-pitches` pairs with the new pitcher's warmups.
- **Not yet**: steals and wild pitches (no clock of their own), an address for a clip, reels.

## What was measured

| Source | Games | Plays in the US | Shape |
|---|---|---|---|
| Condensed cuts (WPBL from Day 1, `kind = 'condensed'`) | 40 of 40 | All 40 | 14 to 24 min, about 15 s per plate appearance |
| Full broadcasts (`kind = 'full_game'`) | 40 of 40 | 11 of 40 | About 2 h 45 min, livestreams |

**The condensed cuts are the better source.** They play everywhere, and they already show only the
last pitch and what followed. In the Aug 13 cut, sampled through the first eight batters, seven were
seen and in order, a hit by pitch and two foul outs included; the eighth fell between samples. Not
yet known: whether every cut has every plate appearance.

**A condensed cut cannot be timed by formula.** The edits throw the clock away, so each plate
appearance needs its start marked once.

**A full broadcast nearly can.** TrackMan stamps each pitch (`occurred_at`) and YouTube publishes the
stream's start (`liveStreamingDetails.actualStartTime`, already requested by `sync-wpbl-youtube`).

- 2,843 of the 2,855 plate appearances with a logged pitch sequence have a linked, timed pitch, and
  the times never run backward in any of the 40 games.
- Aug 13: the picture ran about 7 s behind the formula in the 1st and the 5th.
- Aug 20 (checked Dec 23, eighty pitches): one zero holds from the first pitch to the last. Its video is 283 s
  shorter than its published times, but none of that is during play. An earlier note here said it drifted.
- Losses during play: Aug 2 four (64 s in all), Aug 6 two (35 s), Aug 9 one (10 s), Aug 16 one (20 s). None on
  Aug 20, Aug 23, Aug 27 or Sep 6.
- So an offset is a fact about a stretch of a game, not about a game. It needs marks at several
  points, and more wherever two neighbors disagree.
- Sep 3 (checked Dec 21): one start fits from the 1st to the bottom of the 7th, then 6 s are lost between
  two pitches. RetroWPBL has no comment there.
- **RetroWPBL marks the outages it saw**, beside the play (`wpbl_retro_records`, `kind = 'com'`): Sep 14 has
  29, Aug 8 BOS at NY 8, Sep 19 2, and Aug 2, Aug 5 and Aug 9 one missing play each. They say where, not
  how long, and miss drops between pitches (Aug 6, Sep 3).
- Sep 14's video is shorter than its pitches (19 min missing at least), and Aug 1 and Aug 30 have
  a published start or end that does not fit the video. Check those three by hand.

**Steals, wild pitches and passed balls have no linked pitch** (229 plays with caught stealing). They
can only come from the full broadcasts, placed between two timed pitches.

## Design

**Storage: one row per video, not per play.** `wpbl_video_marks`: `video_id` (key), `game_id`, `marks`
jsonb (`[play sequence, start second]` in order; a mark's end is the next one's start unless it
carries its own), `checked_at`. 40 rows is one small read for a reel across the season, where a row
per play would be about 2,900 and hit PostgREST's 1,000-row cap. Every reader sees it alike, so it
joins the edge cache's table list. Written only by an owner-checked function.

Each mark also stores the batter and event it was made against. The league edits finals, and a
renumbered play would silently point at the wrong at-bat; a check compares them and drops a mark that
no longer matches.

**Marking: a tab in /admin.** The video beside the game's plate appearances. One key marks the next
one, one says "not in the cut", one steps back; arrows nudge by half a second. Resumes where it
stopped. All 40 cuts are about 13 hours of video at normal speed, less at 1.5x.

**Player: a clip mode in `YouTubePlayer`.** It loads whole videos and saves progress today. It needs a
start and an end, a seek inside the same video rather than a reload, and no watched or resume state
for a clip. The plain-embed fallback takes `start` and `end` in its address.

**Reels play in game order.** Loading another video can bring an ad, and a seek inside one did not
in testing, so a reel stays in a game until it is done with it.

**Copy:** "Watch" on a play, "Watch all 22" on a list. The channel's credit stays on every clip, as on
the Watch page. A play with no mark, or whose video is gone or blocked, has no button.

## Next (Dec 23, 2026)

Every broadcast that plays in the US is timed. The marking tool is for the other 29 games, from their
condensed cuts.

## Order

1. **The marks and the tool**, owner only: the table, the admin tab, clip mode. Then mark two games.
   **Decide here:** go on if at least 95% of plate appearances are in the cut and a game takes no
   longer than its video.
2. **Game Center**: Watch on each play of a marked game. Works with any number of games marked.
3. **Reels**: Find's plate appearance lists, player pages (home runs, hits, a pitcher's strikeouts)
   and search answers, shareable by the Find link. Waits for all 40, or says how many it has.
4. **Full broadcasts by formula**: offsets per stretch, the runners' plays, and the whole at-bat
   rather than its last pitch. In the US that is 11 games, so it is mostly for readers abroad, and
   only somebody abroad can check the other 29.

**2027:** the marks need doing after each game, about the length of its cut, for as long as the
channel makes them. If the league's broadcasts are open in the US, step 4 becomes the main source.

## Risks

- **It rests on one fan channel** showing the league's footage. If the channel stops or its videos are
  taken down, the buttons go with them. Ask its owner first: they may have edit lists, which would
  replace the marking, and every view goes to them.
- **No downloading and no machine reading of the video.** YouTube's terms bar both without permission,
  so marks come from a person watching, or from the channel's owner.
- **Ads** between games in a reel, which the site cannot control.
