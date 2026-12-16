-- news sources, draft pool tags and review alerts
-- Created 2026-12-16. Applied by scripts/migrate.mjs.
--
-- Three fixes to WPBL NOW from the Dec 15, 2026 audit (docs/NEWS_DESK.md):
--
-- 1. A story may tag a 2027 draft pool player. Those players live in wpbl_draft_pool_additions,
--    not wpbl_players (that migration says why), but they ride in the client's player list, so
--    the desk's @ picker offers them, and news_save_post refused every save that named one
--    ("no player <id>"). The draft is most of the news until the combine. A tag on a pool row
--    keeps its id when that player reaches the feed and gets a wpbl_players row; whoever joins
--    the two (by hand until the January newcomers work) repoints news_post_tags as
--    wpbl_merge_players does, or the stories drop off the player's page.
--
-- 2. Sources. The desk is facts only: what the league, a team or a player published, or a named
--    person said on the record. A story now carries the links it rests on, drawn under the body.
--    Optional (the owner's call, Dec 15): nothing refuses a story without one. A roster move
--    already has its own source_url (the league's or a team's Instagram post when there was one),
--    and the story page shows that beside these, so a writeup never retypes it.
--
-- 3. The owner hears when a writer sends a story for review, through the same push job and the
--    same wake as fan photos (20261113200000_photo_submission_notifications.sql). A queue nobody
--    is told about is a queue nobody opens, and the writers are outside partners.
--
-- Also: a story's address stays fixed once it has EVER been published. It followed the headline
-- whenever the status was not `published`, so unpublishing a story to fix it and editing the
-- headline broke every link already shared.

alter table public.news_posts
  add column if not exists sources jsonb not null default '[]'::jsonb,
  add column if not exists owner_notified_at timestamptz;
alter table public.news_posts drop constraint if exists news_posts_sources_shape;
alter table public.news_posts add constraint news_posts_sources_shape
  check (jsonb_typeof(sources) = 'array' and jsonb_array_length(sources) <= 10);

-- The old signature goes: a second overload would make PostgREST's choice by argument names
-- ambiguous. p_sources defaults to null, which keeps the stored sources, so a tab still on the
-- previous build saves exactly as it did.
drop function if exists public.news_save_post(uuid, text, text, text, text, text, text, jsonb);

create or replace function public.news_save_post(
  p_id uuid, p_kind text, p_title text, p_dek text, p_body text, p_cover_url text,
  p_correction text, p_tags jsonb, p_sources jsonb default null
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
  clean_sources jsonb;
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

  -- Each source is {"url": "https://...", "label": "..."}; the label is optional, and the page
  -- names the site from the address when it is missing. Only https: the url becomes an href.
  if p_sources is not null then
    if jsonb_typeof(p_sources) <> 'array' or jsonb_array_length(p_sources) > 10 then
      raise exception 'news_save_post: sources must be an array of at most 10';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('url', trim(s->>'url'), 'label', nullif(trim(coalesce(s->>'label', '')), ''))), '[]'::jsonb)
      into clean_sources
      from jsonb_array_elements(p_sources) s
     where coalesce(trim(s->>'url'), '') <> '';
    if exists (select 1 from jsonb_array_elements(clean_sources) s
                where s->>'url' !~ '^https://[^\s]+$' or length(s->>'url') > 500 or length(coalesce(s->>'label', '')) > 80) then
      raise exception 'news_save_post: a source must be an https:// address (500 characters at most) with a label of 80 at most';
    end if;
  end if;

  if p_id is null then
    insert into news_posts (slug, kind, title, dek, body, cover_url, author_id, correction, sources)
    values (public.news_slug_for(p_title, null), coalesce(p_kind, 'story'), p_title, nullif(p_dek, ''),
            coalesce(p_body, ''), nullif(p_cover_url, ''), me, case when is_owner then nullif(p_correction, '') end,
            coalesce(clean_sources, '[]'::jsonb))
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
      -- The slug follows the headline until the story is first published, then never moves, even
      -- after an unpublish: a link shared while it was live must keep working when it returns.
      slug = case when published_at is not null then slug else public.news_slug_for(p_title, id) end,
      correction = case when is_owner then nullif(p_correction, '') else correction end,
      sources = coalesce(clean_sources, sources),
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
        -- A rostered player, or a draft pool addition the feed has not met yet (point 1 above).
        if not exists (select 1 from wpbl_players where id = v::uuid)
           and not exists (select 1 from wpbl_draft_pool_additions where id = v::uuid) then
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
revoke all on function public.news_save_post(uuid, text, text, text, text, text, text, jsonb, jsonb) from public, anon;
grant execute on function public.news_save_post(uuid, text, text, text, text, text, text, jsonb, jsonb) to authenticated;

-- As before, plus: each send to review clears owner_notified_at, so a story pulled back to draft
-- and sent again is announced again.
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
    owner_notified_at = case when p_status = 'review' and post.status <> 'review' then null else owner_notified_at end,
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

-- === the owner hears about the review queue =====================================================
-- The photo job's wake, reused: scripts/notify-photo-submissions.mjs reads this queue too. A failed
-- wake is a warning, never an error, so it cannot undo the writer's send; the sweep retries.
create or replace function public.news_review_nudge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if new.status = 'review' and old.status is distinct from 'review' then
    begin
      perform public.wpbl_dispatch_workflow('photo-submissions', '', interval '1 minute');
    exception when others then
      raise warning 'news_review_nudge: %', sqlerrm;
    end;
  end if;
  return null;
end;
$fn$;
revoke all on function public.news_review_nudge() from public, anon, authenticated;

drop trigger if exists news_review_nudge on public.news_posts;
create trigger news_review_nudge
  after update of status on public.news_posts
  for each row execute function public.news_review_nudge();

create index if not exists news_posts_owner_unnotified
  on public.news_posts (updated_at) where status = 'review' and owner_notified_at is null;

-- 20261113200000's sweep, with the review queue added to what it checks.
create or replace function public.wpbl_photo_submission_sweep()
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if not exists (select 1 from public.wpbl_photo_submissions where status = 'pending' and owner_notified_at is null)
     and not exists (select 1 from public.wpbl_photo_submissions
                      where status in ('approved', 'rejected') and fan_notified_at is null
                        and decided_at > now() - interval '7 days')
     and not exists (select 1 from public.news_posts where status = 'review' and owner_notified_at is null)
  then return false; end if;
  return public.wpbl_dispatch_workflow('photo-submissions', '', interval '9 minutes');
end;
$fn$;
revoke all on function public.wpbl_photo_submission_sweep() from public, anon, authenticated;
