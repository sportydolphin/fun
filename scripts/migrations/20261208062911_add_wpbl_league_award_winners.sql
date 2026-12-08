-- wpbl_league_award_winners: who won each of the league's own awards, picked from /admin.
--
-- WHY A TABLE. The winners lived in src/wpbl/leagueAwards.ts, so naming one meant an edit, a pull
-- request and a 17-minute CI run on the morning the league posted it, five mornings running
-- (Dec 7 to 11, 2026). The awards themselves (ids, titles, reveal days) stay in that file: they are
-- the league's published schedule and never change. Only the answer moved here.
--
-- One row per award per season. A row is written the day the league reveals it and never before:
-- Home draws an award with no row as its title and date, so a guess saved early publishes as fact.
-- team_id is the team the winner played the season for, which the roster's team_id may no longer
-- be. source_url is optional, unlike a roster move: the reveal is one public post the awards page
-- already links.
--
-- Public read (every reader sees the same rows, so it is on the edge cache's slow list); writes are
-- the owner's alone, the same footing as wpbl_roster_moves.

create table if not exists public.wpbl_league_award_winners (
  season      integer not null check (season between 2026 and 2100),
  award_id    text not null check (award_id ~ '^[a-z0-9-]+$'),
  player_id   uuid not null references public.wpbl_players(id),
  team_id     text references public.wpbl_teams(id),
  source_url  text check (source_url ~ '^https://'),
  updated_at  timestamptz not null default now(),
  primary key (season, award_id)
);

alter table public.wpbl_league_award_winners enable row level security;

drop policy if exists "WPBL league award winners are public" on public.wpbl_league_award_winners;
create policy "WPBL league award winners are public" on public.wpbl_league_award_winners
  for select using (true);

drop policy if exists "Owner writes WPBL league award winners" on public.wpbl_league_award_winners;
create policy "Owner writes WPBL league award winners" on public.wpbl_league_award_winners
  for all using (public.is_site_owner()) with check (public.is_site_owner());

-- The one winner named while it was still a constant.
insert into public.wpbl_league_award_winners (season, award_id, player_id, team_id)
values (2026, 'dpoy', '030a471e-8821-481c-a1e1-aa3f3789e46e', 'LA') -- Ashton Lansdell
on conflict (season, award_id) do nothing;

-- ─── Extend wpbl_merge_players to repoint award winners ──────────────────────────
-- MUST ship with the table: wpbl_merge_players hand-lists every table that holds a player id, and
-- the foreign key above would make a merge of a winner fail outright. Copied from the live
-- definition with one block added (no collision is possible: the key is the award, not the
-- player). `create or replace` keeps its grants (postgres and service_role only).
CREATE OR REPLACE FUNCTION public.wpbl_merge_players(keep uuid, dupe uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if keep = dupe then
    raise exception 'wpbl_merge_players: keep and dupe are the same row (%)', keep;
  end if;
  if not exists (select 1 from wpbl_players where id = keep) then
    raise exception 'wpbl_merge_players: keep row % does not exist', keep;
  end if;
  if not exists (select 1 from wpbl_players where id = dupe) then
    raise exception 'wpbl_merge_players: dupe row % does not exist', dupe;
  end if;

  delete from wpbl_batting_lines d
   where d.player_id = dupe
     and exists (select 1 from wpbl_batting_lines k where k.player_id = keep and k.game_id = d.game_id);
  delete from wpbl_pitching_lines d
   where d.player_id = dupe
     and exists (select 1 from wpbl_pitching_lines k where k.player_id = keep and k.game_id = d.game_id);
  delete from wpbl_fielding_lines d
   where d.player_id = dupe
     and exists (select 1 from wpbl_fielding_lines k where k.player_id = keep and k.game_id = d.game_id);

  update wpbl_batting_lines  set player_id = keep where player_id = dupe;
  update wpbl_pitching_lines set player_id = keep where player_id = dupe;
  update wpbl_fielding_lines set player_id = keep where player_id = dupe;

  update wpbl_game_plays set batter_id  = keep where batter_id  = dupe;
  update wpbl_game_plays set pitcher_id = keep where pitcher_id = dupe;

  update wpbl_games set home_pitcher_id = keep where home_pitcher_id = dupe;
  update wpbl_games set away_pitcher_id = keep where away_pitcher_id = dupe;
  update wpbl_games set runner_first    = keep where runner_first    = dupe;
  update wpbl_games set runner_second   = keep where runner_second   = dupe;
  update wpbl_games set runner_third    = keep where runner_third    = dupe;

  delete from wpbl_discord_birthday_posts d
   where d.player_id = dupe
     and exists (select 1 from wpbl_discord_birthday_posts k
                  where k.player_id = keep and k.birthday_on = d.birthday_on);
  update wpbl_discord_birthday_posts set player_id = keep where player_id = dupe;

  -- Unique on (player_id, game_id, from_team_id, to_team_id) since the Sep 1 dedupe, so
  -- re-pointing the duplicate's rows can now COLLIDE with the kept player's: both logging the
  -- same move out of the same box score is precisely what a mergeable pair looks like. Same
  -- shape as the birthday block above, and for the same reason: an unmergeable pair is worse
  -- than losing a log line that says what a surviving line already says.
  delete from wpbl_player_team_changes d
   where d.player_id = dupe
     and exists (select 1 from wpbl_player_team_changes k
                  where k.player_id = keep
                    and k.game_id is not distinct from d.game_id
                    and k.from_team_id is not distinct from d.from_team_id
                    and k.to_team_id = d.to_team_id);
  update wpbl_player_team_changes set player_id = keep where player_id = dupe;

  -- Photo tags are unique on (photo_id, player_id): if both rows tag the same photo, drop the
  -- duplicate before repointing, the same shape as the box-score lines above. Miss this block
  -- and a merge orphans every fan photo of the merged player.
  delete from wpbl_photo_subjects d
   where d.player_id = dupe
     and exists (select 1 from wpbl_photo_subjects k where k.player_id = keep and k.photo_id = d.photo_id);
  update wpbl_photo_subjects set player_id = keep where player_id = dupe;

  update wpbl_articles
     set player_ids = (select array_agg(distinct x) from unnest(array_replace(player_ids, dupe, keep)) x)
   where player_ids @> array[dupe];

  -- Clip tags hold players in an array, like wpbl_articles above. Miss this and a merge leaves
  -- the merged player's clips pointing at a row that no longer exists: gone from the player page
  -- and the clips filter until the next --relink rebuilds them, and a manual tag never comes back.
  update wpbl_video_tags
     set player_ids = (select array_agg(distinct x) from unnest(array_replace(player_ids, dupe, keep)) x)
   where player_ids @> array[dupe];

  delete from wpbl_photo_tag_suggestions d
   where d.player_id = dupe
     and exists (select 1 from wpbl_photo_tag_suggestions k
                  where k.player_id = keep and k.photo_id = d.photo_id and k.suggester_key = d.suggester_key);
  update wpbl_photo_tag_suggestions set player_id = keep where player_id = dupe;

  -- Unique on (season, kind, player_id): both rows recorded as re-signed is what a mergeable pair
  -- looks like, so drop the duplicate's copy before repointing, as with the photo tags above.
  delete from wpbl_roster_moves d
   where d.player_id = dupe
     and exists (select 1 from wpbl_roster_moves k
                  where k.player_id = keep and k.season = d.season and k.kind = d.kind)
     -- Trades are not unique per player and season: the duplicate's is another trade, so it moves.
     and d.kind <> 'traded';
  update wpbl_roster_moves set player_id = keep where player_id = dupe;

  -- WPBL NOW tags, unique on (post_id, kind, target): a story tagging both rows keeps one tag.
  -- Miss this and every story about the merged player drops off their page.
  delete from news_post_tags d
   where d.player_id = dupe
     and exists (select 1 from news_post_tags k where k.player_id = keep and k.post_id = d.post_id);
  update news_post_tags set player_id = keep where player_id = dupe;

  update wpbl_league_award_winners set player_id = keep where player_id = dupe;

  update wpbl_players k
     set api_ids = (select coalesce(array_agg(distinct a), '{}'::text[])
                      from unnest(k.api_ids || d.api_ids || array[k.api_id, d.api_id]) a
                     where a is not null and a <> ''),
         position          = coalesce(k.position,          d.position),
         bats              = coalesce(k.bats,              d.bats),
         throws            = coalesce(k.throws,            d.throws),
         jersey_number     = coalesce(k.jersey_number,     d.jersey_number),
         age               = coalesce(k.age,               d.age),
         hometown          = coalesce(k.hometown,          d.hometown),
         bio               = coalesce(k.bio,               d.bio),
         birth_date        = coalesce(k.birth_date,        d.birth_date),
         birth_date_source = coalesce(k.birth_date_source, d.birth_date_source),
         draft_round       = coalesce(k.draft_round,       d.draft_round),
         draft_pick        = coalesce(k.draft_pick,        d.draft_pick)
    from wpbl_players d
   where k.id = keep and d.id = dupe;

  delete from wpbl_players where id = dupe;
end;
$function$
;
