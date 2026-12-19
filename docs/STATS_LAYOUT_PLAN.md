# Stats tab layout: plan

Where a new stat or board goes on WPBL's Stats tab, and the moves that make the tab follow that rule.
Agreed Dec 17, 2026, when pitcher tempo raised the question of where boards like it belong.

## The rule: a stat's home is its shape

| Shape | Home | What it gets |
|---|---|---|
| A season figure per player or team | A column in a Players/Teams view | Sort, qualifying bar, team filter, CSV, a Leaders card, Find |
| One event: a pitch, a ball, a game | Bests, under a grain switch (Game, Pitch, Batted ball) | The record book, share cards |
| A shape of its own: a grid, a chart, a subject that is not a player | Analysis | Its own layout |
| About one player or one game | The player page or the game page | Not on Stats |

The data source does not decide the home: a TrackMan figure is a column like any other. A view
splits when it stops fitting a desktop, about 14 columns, the rule Standard and Advanced follow.
The player page's percentile panel takes only what its own sections list (`panelSections.ts`).

## Where it stands (Dec 17, 2026)

- Board row: Leaders, Players, Teams, Bests, Find, Analysis.
- Analysis: Tracked (when offered), Run value, Charts, Pitch by pitch, Draft, Umpires. (Tracked
  retired in step 3, Draft moved to the season page in step 4.)
- Players and Teams views: Standard, Advanced, Relief, Situational, Win Prob, Tracked.

Problems this plan closes:

1. Analysis takes anything that is not a season table, so it grows with every idea, the way the
   board row did before it was cut from ten.
2. Two things are called Tracked: a view of columns and a board of lists.
3. Leaders, Find and Bests use no TrackMan figure, so a stat in the Tracked view never becomes a
   Leaders card or a Find question.
4. The Tracked board's fastest pitches and longest balls are single events, which is Bests' job,
   and Pitch by pitch repeats rates the Advanced view carries.

## Order of work

One pull request each, in this order.

1. **Pitcher tempo, as columns (v1.393.0).** Tempo and Tempo On on Pitching's Tracked view, for
   players and teams, stored in `wpbl_tracked_seasons` (`derive/tempo.ts` has what is timed and why).
   Gates measured with `npm run tracking-reliability`. Not on the percentile panel (owner, Dec 17).
2. **Leaders and Find learn the Tracked columns (v1.394.0).** Leaders has Standard and Tracked views
   (`cols=tracked`); Tracked is a card for each ranked column of the Tracked view, ranked by that
   column's own gate. Tempo's card is "Tempo", quickest first. Find asks the same columns of a whole
   season (`FinderOptions.stored`, `src/wpbl/finderStored.ts`), under a Tracked heading; a cut that
   recounts the season (home, a span, a hand, a situation) drops them, said with a way back. The
   stored stats with no Tracked column (Barrel%, xERA, Extension and the rest) stay off both until
   they get one (owner, Dec 17).
3. **Bests grains, and the Tracked board retired (v1.396.0).** Bests has a grain switch: Game, and
   the side's tracked event, Pitch on Pitching (`cols=pitch`) and Batted ball on Hitting
   (`cols=ball`). Pitch ranks the fastest and the quickest pitches (`tempoGaps`); Batted ball the
   hardest-hit and longest balls and, from the stored balls, the highest-xBA outs and lowest-xBA hits
   (`BestsTracked.tsx`). The expected-stats cards split by the rule above: those two ball lists are
   single events, so Bests; the wOBA − xwOBA list became a stored figure (`wobaGap`, version 10),
   a Tracked view column, a Leaders card and a Find field (owner, Dec 19). The pitch-type table is
   on Pitch by pitch's Pitching side (`PitchTypesCard.tsx`). The Tracked board is gone; an old
   `?board=tracked` link and Home's tracking banner open the Players board's Tracked view.
4. **Analysis trimmed to four (v1.399.0).** Draft is a section of the season page (a question asked once
   per season), both sides at once; an old `?board=draft` link opens that page (`readPath` in
   App.tsx). Pitch by pitch drops the boards that are Advanced columns: Strike rate (STR%), Contact
   rate (the other side of Whiff%) and Pitches per PA (P/PA). It keeps its header, SwStr%, both
   putaway boards and the pitch-type table. The board never had a count grid (that is Run value's),
   so there was none to keep. The pitch explorer link sits at its foot, owner-only while the
   explorer is.

## Where later ideas land

| Idea | Home |
|---|---|
| Batter tempo | A column on Hitting's Tracked view |
| A game's pace | The game page's recap |
| Velocity by inning, pitch mix by count, similar pitches | The player page |
| Hot and cold zones | The matchups page and series previews |
| Barrel zone | Analysis › Charts |
| Expected against actual runs | A Teams view column, and the recap |
| Sequencing | Analysis › Pitch by pitch |
