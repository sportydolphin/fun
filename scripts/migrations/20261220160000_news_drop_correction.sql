-- WPBL NOW drops the correction note (Dec 20, 2026). Stories are edited in place now, so a fix is
-- an edit; the owner chose that over a "Correction:" line on the story. Every published version
-- still lands in news_post_revisions, so the original wording is not lost.
--
-- Apply AFTER the client that stops sending p_correction is live: the build before it selects
-- news_posts.correction and calls news_save_post with p_correction, and both fail once this runs.
-- Nothing is lost: no post or revision held a correction when this was written.

-- The old signature goes rather than sitting beside the new one: two overloads would make
-- PostgREST's choice by argument names ambiguous. A dropped function gets Supabase's default
-- grants back on re-create, hence the revoke below.
drop function if exists public.news_save_post(uuid, text, text, text, text, text, text, jsonb, jsonb);

create or replace function public.news_save_post(
  p_id uuid, p_kind text, p_title text, p_dek text, p_body text, p_cover_url text,
  p_tags jsonb, p_sources jsonb default null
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
    insert into news_posts (slug, kind, title, dek, body, cover_url, author_id, sources)
    values (public.news_slug_for(p_title, null), coalesce(p_kind, 'story'), p_title, nullif(p_dek, ''),
            coalesce(p_body, ''), nullif(p_cover_url, ''), me,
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
      sources = coalesce(clean_sources, sources),
      updated_at = now()
    where id = p_id
    returning * into post;
    if post.status = 'published' then
      insert into news_post_revisions (post_id, title, dek, body, saved_by)
      values (post.id, post.title, post.dek, post.body, me);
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
revoke all on function public.news_save_post(uuid, text, text, text, text, text, jsonb, jsonb) from public, anon;
grant execute on function public.news_save_post(uuid, text, text, text, text, text, jsonb, jsonb) to authenticated;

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
    insert into news_post_revisions (post_id, title, dek, body, saved_by)
    values (post.id, post.title, post.dek, post.body, me);
  end if;
end;
$$;
revoke all on function public.news_set_status(uuid, text) from public, anon;
grant execute on function public.news_set_status(uuid, text) to authenticated;

alter table public.news_posts drop column if exists correction;
alter table public.news_post_revisions drop column if exists correction;
