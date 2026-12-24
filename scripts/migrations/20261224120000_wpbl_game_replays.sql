-- wpbl_game_replays: the notes and the odds of a finished game, for its replay (docs/GAME_REPLAY_PLAN.md).
--
-- WHY STORED. A note's history is every play before it and the odds are fitted on every game, so a browser
-- working out one game downloaded every season's plays and lines. This is one row.
--
-- SHAPE (src/wpbl/derive/storedReplay.ts).
--   notes      the game's live notes, whole
--   odds       [[sequence, P(home wins) before the play], ...]
--   said       {"<game>|<sequence>": "words"}, the earlier plays the notes point back to
--   plays_key  the game's plays when this was made; the site ignores a row whose plays have changed since
--
-- NOT PUBLIC UNTIL PUBLISHED. The notes are the owner's until each game has been watched through, so a
-- reader sees only a row with published_at set. Null it to take a game back.
-- Written by hand with `npm run replays`, which never touches published_at.
create table if not exists public.wpbl_game_replays (
  game_id       uuid primary key references public.wpbl_games(id) on delete cascade,
  notes         jsonb not null,
  odds          jsonb not null,
  said          jsonb not null,
  plays_key     text not null,
  published_at  timestamptz,
  updated_at    timestamptz not null default now()
);

alter table public.wpbl_game_replays enable row level security;

drop policy if exists "Published WPBL replays are public" on public.wpbl_game_replays;
create policy "Published WPBL replays are public" on public.wpbl_game_replays
  for select using (published_at is not null);

drop policy if exists "Owner reads every WPBL replay" on public.wpbl_game_replays;
create policy "Owner reads every WPBL replay" on public.wpbl_game_replays
  for select using (public.is_site_owner());
