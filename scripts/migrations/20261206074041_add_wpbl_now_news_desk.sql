-- add wpbl now news desk
-- Created 2026-12-06. Applied by scripts/migrate.mjs.
--
-- WPBL NOW, the site's own news desk (docs/NEWS_DESK.md). Phase 1 is a TESTER PREVIEW: every
-- story, tag and author is readable only by the owner, testers and writers. The client hides the
-- pages from everyone else too, but that gate is cosmetic (src/lib/roles.ts): the anon key ships
-- in the bundle, so without the read policies below any story would be one dev-tools query away
-- from the public before launch. Launch is a later migration that replaces `news_can_read()` in
-- the policies with plain `status = 'published'`.
--
-- WRITES GO THROUGH DEFINER FUNCTIONS, not table policies. A save is a post and its tags together
-- (a story whose tags lag its text drops off a player's page), publishing also files a revision,
-- and a writer may touch only their own unpublished work. Each function checks the caller first
-- and is revoked from anon, since Supabase grants EXECUTE to anon on every new function
-- (scripts/migrations/CLAUDE.md). This is the browser's own write path, as the award ballot's
-- writer function is: no fourth path.

-- === the writer role ==========================================================================
-- Granted from /admin → Users like the others. Writers get `tester` as well, so they see the
-- preview their own stories live in.
alter table public.user_roles drop constraint if exists user_roles_known;
alter table public.user_roles add constraint user_roles_known
  check (role in ('collaborator', 'moderator', 'tester', 'writer'));

-- Who may read the desk while it is a preview. Security definer so it can read user_roles for the
-- caller without depending on that table's own policies; it only ever answers for auth.uid().
create or replace function public.news_can_read()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_site_owner()
      or exists (select 1 from public.user_roles
                  where user_id = auth.uid() and role in ('tester', 'writer'))
$$;
revoke all on function public.news_can_read() from public;
grant execute on function public.news_can_read() to anon, authenticated;

create or replace function public.news_is_writer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_site_owner()
      or exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'writer')
$$;
revoke all on function public.news_is_writer() from public;
grant execute on function public.news_is_writer() to anon, authenticated;

-- === topics =====================================================================================
-- A short fixed list the owner keeps, so topic filters stay useful. Free-text tags drift into
-- "draft", "Draft" and "2027 draft" and stop filtering anything.
create table if not exists public.news_topics (
  slug  text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text not null check (length(label) between 1 and 40),
  sort  int  not null default 0
);
alter table public.news_topics enable row level security;
drop policy if exists "Anyone reads topics" on public.news_topics;
create policy "Anyone reads topics" on public.news_topics for select using (true);
drop policy if exists "Owner manages topics" on public.news_topics;
create policy "Owner manages topics" on public.news_topics for all
  using (public.is_site_owner()) with check (public.is_site_owner());

insert into public.news_topics (slug, label, sort) values
  ('transactions', 'Transactions', 10), ('draft', 'Draft', 20), ('combine', 'Combine', 30),
  ('free-agency', 'Free agency', 40), ('trades', 'Trades', 50), ('injuries', 'Injuries', 60),
  ('previews', 'Previews', 70), ('features', 'Features', 80), ('international', 'International', 90),
  ('video', 'Video', 100)
on conflict (slug) do nothing;

-- === authors ===================================================================================
-- The byline. The bio is written in the third person so it never reads as the site speaking
-- (docs/READING.md §1 has the time that went wrong).
create table if not exists public.news_authors (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (length(display_name) between 1 and 60),
  bio          text check (bio is null or length(bio) <= 280),
  photo_url    text check (photo_url is null or photo_url ~ '^https://'),
  created_at   timestamptz not null default now()
);
alter table public.news_authors enable row level security;
drop policy if exists "Preview reads authors" on public.news_authors;
create policy "Preview reads authors" on public.news_authors for select using (public.news_can_read());
drop policy if exists "Owner manages authors" on public.news_authors;
create policy "Owner manages authors" on public.news_authors for all
  using (public.is_site_owner()) with check (public.is_site_owner());

-- === posts =====================================================================================
create table if not exists public.news_posts (
  id           uuid primary key default gen_random_uuid(),
  -- Fixed once published, so a shared link never breaks when a headline is edited.
  slug         text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 80),
  kind         text not null default 'story' check (kind in ('story', 'note', 'video')),
  title        text not null check (length(title) between 1 and 140),
  dek          text check (dek is null or length(dek) <= 280),
  -- Markdown with @-mention tokens, drawn by src/wpbl/news/markdown.tsx into React elements.
  -- Never rendered as HTML.
  body         text not null default '' check (length(body) <= 40000),
  cover_url    text check (cover_url is null or cover_url ~ '^https://'),
  author_id    uuid not null references public.news_authors (user_id),
  status       text not null default 'draft' check (status in ('draft', 'review', 'published')),
  published_at timestamptz,
  -- Shown on the story when set: a correction is said out loud, never made in silence.
  correction   text check (correction is null or length(correction) <= 500),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (status <> 'published' or published_at is not null)
);
create index if not exists news_posts_published on public.news_posts (published_at desc) where status = 'published';
create index if not exists news_posts_author on public.news_posts (author_id);
alter table public.news_posts enable row level security;
-- Testers see what is published; a writer also sees their own drafts; the owner sees everything.
drop policy if exists "Preview reads posts" on public.news_posts;
create policy "Preview reads posts" on public.news_posts for select using (
  public.is_site_owner()
  or (public.news_can_read() and status = 'published')
  or (author_id = auth.uid() and public.news_is_writer())
);

-- === tags ======================================================================================
-- One row per thing a story is about. Exactly one target column is set, the one its kind names,
-- the same shape wpbl_roster_moves uses for a traded pick. No foreign keys into the wpbl tables:
-- the ingest owns those rows, and a key here would make its deletes fail. wpbl_merge_players
-- repoints player tags instead (below), as it does for every other table that names a player.
create table if not exists public.news_post_tags (
  id        bigint generated always as identity primary key,
  post_id   uuid not null references public.news_posts (id) on delete cascade,
  kind      text not null check (kind in ('player', 'team', 'game', 'move', 'trade', 'video', 'topic')),
  player_id uuid,
  team_id   text,
  game_id   uuid,
  move_id   bigint,
  trade_id  uuid,
  video_id  text,
  topic     text references public.news_topics (slug) on update cascade,
  target    text generated always as (coalesce(player_id::text, team_id, game_id::text, move_id::text,
                                               trade_id::text, video_id, topic)) stored,
  check (num_nonnulls(player_id, team_id, game_id, move_id, trade_id, video_id, topic) = 1),
  check (case kind
    when 'player' then player_id is not null when 'team'  then team_id  is not null
    when 'game'   then game_id   is not null when 'move'  then move_id  is not null
    when 'trade'  then trade_id  is not null when 'video' then video_id is not null
    else topic is not null end),
  unique (post_id, kind, target)
);
create index if not exists news_post_tags_player on public.news_post_tags (player_id) where player_id is not null;
create index if not exists news_post_tags_team   on public.news_post_tags (team_id)   where team_id is not null;
create index if not exists news_post_tags_topic  on public.news_post_tags (topic)     where topic is not null;
alter table public.news_post_tags enable row level security;
-- A tag is visible exactly when its post is: the subquery runs under the caller's own policies.
drop policy if exists "Tags follow their post" on public.news_post_tags;
create policy "Tags follow their post" on public.news_post_tags for select
  using (exists (select 1 from public.news_posts p where p.id = post_id));

-- === revisions =================================================================================
-- Append-only: every published version, so a correction never erases what was said. Owner reads.
create table if not exists public.news_post_revisions (
  id         bigint generated always as identity primary key,
  post_id    uuid not null references public.news_posts (id) on delete cascade,
  title      text not null,
  dek        text,
  body       text not null,
  correction text,
  saved_by   uuid,
  saved_at   timestamptz not null default now()
);
alter table public.news_post_revisions enable row level security;
drop policy if exists "Owner reads revisions" on public.news_post_revisions;
create policy "Owner reads revisions" on public.news_post_revisions for select using (public.is_site_owner());

-- === writer functions ==========================================================================

-- A slug from a headline, unique against every other post.
create or replace function public.news_slug_for(p_title text, p_id uuid)
returns text
language plpgsql
stable
set search_path = public
as $$
declare
  base text := left(trim(both '-' from regexp_replace(lower(p_title), '[^a-z0-9]+', '-', 'g')), 60);
  candidate text;
  n int := 1;
begin
  base := trim(both '-' from base);
  if base = '' then base := 'story'; end if;
  candidate := base;
  while exists (select 1 from news_posts where slug = candidate and id <> coalesce(p_id, '00000000-0000-0000-0000-000000000000'::uuid)) loop
    n := n + 1;
    candidate := base || '-' || n;
  end loop;
  return candidate;
end;
$$;
revoke all on function public.news_slug_for(text, uuid) from public, anon, authenticated;

-- Create or update a post and replace its tags, in one transaction. p_tags is a JSON array of
-- {"kind": "...", "id": "..."}. A writer may save only their own post, and only while it is not
-- published; the owner may save any post, and saving a published one files a revision.
-- Returns the post's id.
create or replace function public.news_save_post(
  p_id uuid, p_kind text, p_title text, p_dek text, p_body text, p_cover_url text,
  p_correction text, p_tags jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  is_owner boolean := public.is_site_owner();
  post news_posts%rowtype;
  t jsonb;
  k text;
  v text;
begin
  if me is null or not public.news_is_writer() then
    raise exception 'news_save_post: not a writer' using errcode = '42501';
  end if;
  if not exists (select 1 from news_authors where user_id = me) then
    raise exception 'news_save_post: no author profile for this account' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_tags, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_tags, '[]'::jsonb)) > 60 then
    raise exception 'news_save_post: tags must be an array of at most 60';
  end if;

  if p_id is null then
    insert into news_posts (slug, kind, title, dek, body, cover_url, author_id, correction)
    values (public.news_slug_for(p_title, null), coalesce(p_kind, 'story'), p_title, nullif(p_dek, ''),
            coalesce(p_body, ''), nullif(p_cover_url, ''), me, case when is_owner then nullif(p_correction, '') end)
    returning * into post;
  else
    select * into post from news_posts where id = p_id for update;
    if not found then raise exception 'news_save_post: no post %', p_id; end if;
    if not is_owner and (post.author_id <> me or post.status = 'published') then
      raise exception 'news_save_post: not yours to edit' using errcode = '42501';
    end if;
    update news_posts set
      kind = coalesce(p_kind, kind),
      title = p_title,
      dek = nullif(p_dek, ''),
      body = coalesce(p_body, ''),
      cover_url = nullif(p_cover_url, ''),
      -- The slug follows the headline until the story is published, then never moves.
      slug = case when status = 'published' then slug else public.news_slug_for(p_title, id) end,
      correction = case when is_owner then nullif(p_correction, '') else correction end,
      updated_at = now()
    where id = p_id
    returning * into post;
    if post.status = 'published' then
      insert into news_post_revisions (post_id, title, dek, body, correction, saved_by)
      values (post.id, post.title, post.dek, post.body, post.correction, me);
    end if;
  end if;

  delete from news_post_tags where post_id = post.id;
  for t in select * from jsonb_array_elements(coalesce(p_tags, '[]'::jsonb)) loop
    k := t->>'kind';
    v := t->>'id';
    if v is null or v = '' then continue; end if;
    case k
      when 'player' then
        if not exists (select 1 from wpbl_players where id = v::uuid) then
          raise exception 'news_save_post: no player %', v;
        end if;
        insert into news_post_tags (post_id, kind, player_id) values (post.id, k, v::uuid) on conflict do nothing;
      when 'team'  then insert into news_post_tags (post_id, kind, team_id)  values (post.id, k, v)         on conflict do nothing;
      when 'game'  then insert into news_post_tags (post_id, kind, game_id)  values (post.id, k, v::uuid)   on conflict do nothing;
      when 'move'  then insert into news_post_tags (post_id, kind, move_id)  values (post.id, k, v::bigint) on conflict do nothing;
      when 'trade' then insert into news_post_tags (post_id, kind, trade_id) values (post.id, k, v::uuid)   on conflict do nothing;
      when 'video' then insert into news_post_tags (post_id, kind, video_id) values (post.id, k, v)         on conflict do nothing;
      when 'topic' then insert into news_post_tags (post_id, kind, topic)    values (post.id, k, v)         on conflict do nothing;
      else raise exception 'news_save_post: unknown tag kind %', k;
    end case;
  end loop;

  return post.id;
end;
$$;
revoke all on function public.news_save_post(uuid, text, text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.news_save_post(uuid, text, text, text, text, text, text, jsonb) to authenticated;

-- Move a post along: a writer sends their own draft to review (or pulls it back to draft); only
-- the owner publishes or unpublishes. Publishing files the first revision.
create or replace function public.news_set_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  is_owner boolean := public.is_site_owner();
  post news_posts%rowtype;
begin
  if p_status not in ('draft', 'review', 'published') then
    raise exception 'news_set_status: unknown status %', p_status;
  end if;
  select * into post from news_posts where id = p_id for update;
  if not found then raise exception 'news_set_status: no post %', p_id; end if;
  if not is_owner then
    if me is null or post.author_id <> me or not public.news_is_writer()
       or post.status = 'published' or p_status = 'published' then
      raise exception 'news_set_status: not allowed' using errcode = '42501';
    end if;
  end if;
  update news_posts set
    status = p_status,
    published_at = case when p_status = 'published' then coalesce(published_at, now()) else published_at end,
    updated_at = now()
  where id = p_id;
  if p_status = 'published' and post.status <> 'published' then
    insert into news_post_revisions (post_id, title, dek, body, correction, saved_by)
    values (post.id, post.title, post.dek, post.body, post.correction, me);
  end if;
end;
$$;
revoke all on function public.news_set_status(uuid, text) from public, anon;
grant execute on function public.news_set_status(uuid, text) to authenticated;

-- A writer deletes their own unpublished post; the owner any. Published stories are unpublished,
-- not deleted, so the revisions stay.
create or replace function public.news_delete_post(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  post news_posts%rowtype;
begin
  select * into post from news_posts where id = p_id for update;
  if not found then return; end if;
  if post.status = 'published' then
    raise exception 'news_delete_post: unpublish it first' using errcode = '42501';
  end if;
  if not public.is_site_owner() and (auth.uid() is null or post.author_id <> auth.uid()) then
    raise exception 'news_delete_post: not allowed' using errcode = '42501';
  end if;
  delete from news_posts where id = p_id;
end;
$$;
revoke all on function public.news_delete_post(uuid) from public, anon;
grant execute on function public.news_delete_post(uuid) to authenticated;

-- === merges repoint news tags ==================================================================
-- Copied from production's definition (matches 20261124221454) with one block added before the
-- final delete. Without it a merge leaves the merged player's tags pointing at a row that no
-- longer exists, and every story about them drops off their page.
create or replace function public.wpbl_merge_players(keep uuid, dupe uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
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
$function$;
