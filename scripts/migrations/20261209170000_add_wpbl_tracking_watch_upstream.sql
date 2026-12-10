-- wpbl_tracking_watch.upstream_ready_games: how many stored finals with no tracking rows the
-- league's /activity route answered with data, as of the last alert.
--
-- WHY THE WATCHER NEEDS TO ASK THE LEAGUE, NOT JUST OUR TABLE. The ingest reopens a final for
-- TrackMan only while it is under 21 days old, so once the season is over nothing would ever pull
-- a late batch into wpbl_pitch_tracking, and a watcher reading only that table stays quiet forever.
-- The count is the watermark for that second question: alert when it grows, stay quiet while the
-- same games sit waiting for a backfill, so a twice-daily job does not repeat itself.

alter table public.wpbl_tracking_watch
  add column if not exists upstream_ready_games int not null default 0;
