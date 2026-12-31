-- A mention in a WPBL NOW story follows the player when their row changes.
--
-- The body holds the id (`@[Name](player:<uuid>)`) and the tags hold it again. wpbl_merge_players and
-- the draft pool's hand join repoint news_post_tags only. The text kept the old id, news_save_post
-- then refused every later save of that story with "no player <uuid>", and the name stopped linking.
--
-- A trigger rather than two more blocks in those two places: whatever repoints a tag next is covered.
-- `updated_at` stays as it was. A writer with the story open still holds the old id, and their save is
-- refused for that reason rather than for someone else's edit.

create or replace function public.news_mention_follows_tag()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update news_posts
     set body = replace(body, '](player:' || old.player_id || ')', '](player:' || new.player_id || ')')
   where id = new.post_id
     and strpos(body, '](player:' || old.player_id || ')') > 0;
  return null;
end;
$$;
revoke all on function public.news_mention_follows_tag() from public, anon, authenticated;

drop trigger if exists news_mention_follows_tag on public.news_post_tags;
create trigger news_mention_follows_tag
  after update of player_id on public.news_post_tags
  for each row
  when (old.player_id is distinct from new.player_id and old.player_id is not null and new.player_id is not null)
  execute function public.news_mention_follows_tag();
