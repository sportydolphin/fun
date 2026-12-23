-- wpbl_roster_moves: a draft pick is one player, and a player is one pick.
--
-- WHY. Nothing stopped two rows from claiming the same round and pick. The draft board draws the last
-- one it reads, so a pick entered twice on draft night would show one player and quietly drop the
-- other. The one-per-player index does not help either: it covers players with an id, and most of a
-- draft class has none yet, only a name.
--
-- A drafted row must also say which pick it was, because a row without one is on no board.
--
-- No drafted row exists yet (checked Dec 23, 2026), so nothing here can fail on old data.

create unique index if not exists wpbl_roster_moves_one_per_pick
  on public.wpbl_roster_moves (season, draft_round, draft_pick) where kind = 'drafted';

create unique index if not exists wpbl_roster_moves_one_pick_per_name
  on public.wpbl_roster_moves (season, lower(trim(player_name))) where kind = 'drafted' and player_id is null;

alter table public.wpbl_roster_moves drop constraint if exists wpbl_roster_moves_drafted_names_its_pick;
alter table public.wpbl_roster_moves add constraint wpbl_roster_moves_drafted_names_its_pick
  check (kind <> 'drafted' or (draft_round is not null and draft_pick is not null));
