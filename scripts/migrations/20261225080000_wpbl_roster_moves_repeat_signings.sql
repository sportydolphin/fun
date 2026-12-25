-- wpbl_roster_moves: a player can be signed, or released, more than once in an offseason.
--
-- WHY. The index allowed one row of a kind per player per season, exempting only trades. In free
-- agency a player can sign, be released and sign again, and the second signing was refused on save:
-- the site would have gone on showing the player as released.
--
-- A re-signing and a draft pick still happen once. A signing or release is refused only as the same
-- move entered twice: same player, team and day. That now covers a player recorded by name too,
-- which nothing checked before.

drop index if exists public.wpbl_roster_moves_one_per_player;
create unique index wpbl_roster_moves_one_per_player
  on public.wpbl_roster_moves (season, kind, player_id)
  where player_id is not null and kind in ('re-signed', 'drafted');

create unique index if not exists wpbl_roster_moves_one_per_player_team_day
  on public.wpbl_roster_moves (season, kind, team_id, announced_on, (coalesce(player_id::text, lower(trim(player_name)))))
  where kind in ('signed', 'released');

-- wpbl_merge_players dropped the duplicate's move by the old rule, which would now delete a real
-- second signing. Copied from the live definition with that one block changed; `create or replace`
-- keeps its grants (postgres and service_role only).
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

  -- Both rows recorded as re-signed is what a mergeable pair looks like, so drop the duplicate's copy
  -- before repointing, as with the photo tags above. The same test as the two unique indexes: a
  -- signing or release is a copy only on the same team and day, or a merge would lose the second one.
  -- Trades are not unique per player and season: the duplicate's is another trade, so it moves.
  delete from wpbl_roster_moves d
   where d.player_id = dupe
     and d.kind <> 'traded'
     and exists (select 1 from wpbl_roster_moves k
                  where k.player_id = keep and k.season = d.season and k.kind = d.kind
                    and (d.kind in ('re-signed', 'drafted')
                         or (k.team_id = d.team_id and k.announced_on = d.announced_on)));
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
