-- wpbl_video_marks: where each plate appearance is on a video, so a play can be watched by itself.
--
-- ONE ROW PER VIDEO, NOT PER PLAY: a game's plays are one small read, and a reel across a season is 40 rows
-- where a row per play would be about 2,900, past PostgREST's 1,000-row cap.
--
-- SHAPE. marks = [{"seq": 57, "batter": "<player id>", "pitches": "BBFBP", "at": [812.4, ...], "end": 841.0}]
--   seq      the play's sequence in its game. Never a play's uuid: the ingest reinserts a game's plays.
--   batter, pitches  what the mark was made against. The league renumbers a final's plays when it edits one,
--            and the site drops a mark that no longer matches (src/wpbl/derive/playClips.ts).
--   at       the second of the video each pitch is let go, null where the radar did not time it.
--   end      the second the play is over.
--
-- PUBLIC, though the Watch buttons that read it are the owner's for now: it holds times on a public video.
-- Written by hand with `npm run video-marks`.
create table if not exists public.wpbl_video_marks (
  video_id    text primary key references public.wpbl_videos(video_id) on delete cascade,
  game_id     uuid not null references public.wpbl_games(id) on delete cascade,
  marks       jsonb not null,
  updated_at  timestamptz not null default now()
);

create index if not exists wpbl_video_marks_game_idx on public.wpbl_video_marks (game_id);

alter table public.wpbl_video_marks enable row level security;

drop policy if exists "WPBL video marks are public" on public.wpbl_video_marks;
create policy "WPBL video marks are public" on public.wpbl_video_marks for select using (true);
