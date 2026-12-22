-- wpbl_play_details.scorer_notes: RetroWPBL's own remarks on a play, word for word.
--
-- WHY. The scorers wrote down what a box score cannot hold ("Jumping catch by the LF to secure the out"),
-- as comments in their event files. Those land in wpbl_retro_records, which has no public read on purpose,
-- so the resolver copies the ones about the play, as it does for `fielding`.
--
-- PUBLIC, LIKE THE REST OF THIS TABLE: anyone can read it, although the replay is owner-only. Anything that
-- shows one quotes it unedited and credits RetroWPBL.
--
-- SHAPE. [{"row": 42, "text": "..."}, {"before": 57, "after": 2, "text": "..."}]
--   row     the league's row the note is about, which may be a steal ahead of this plate appearance.
--   before  for a note on a stoppage or a substitution: the row it came ahead of, with `after` of that
--           batter's pitches already thrown.
--   text    as written; "\n" where the file starts a new comment.
-- Null where there are none.
alter table public.wpbl_play_details add column if not exists scorer_notes jsonb;

comment on column public.wpbl_play_details.scorer_notes is
  'RetroWPBL''s remarks on the play, word for word: [{row, text} or {before, after, text}]. Credit RetroWPBL '
  'wherever one is shown. Null where there are none. Written by resolve-wpbl-retro.';
