-- news one role
-- Created 2026-12-26. Applied by scripts/migrate.mjs.
--
-- WPBL NOW has one role (docs/NEWS_DESK.md, "The role"): whoever holds it writes, approves, edits and
-- takes down, on the site and in Discord. It was three grants, and taking the role away left a person
-- still able to approve from Discord. The stored value stays `writer`, so a client from before this
-- keeps working while the new one deploys.
--
-- What did not change: nobody approves their own post, a draft is its author's until it is sent, and
-- "Publish without approval" is the owner's.
--
-- Apply BEFORE the client that uses it: the client sends p_seen and p_note.

-- === who holds it ===============================================================================
-- By user id, for the functions the bot calls: there is no signed-in user in those, so the owner
-- holds the role as a row like anyone else.
create or replace function public.news_has_role(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from user_roles where user_id = p_user and role = 'writer')
$$;
revoke all on function public.news_has_role(uuid) from public, anon, authenticated;

insert into public.user_roles (user_id, role, note)
select user_id, 'writer', 'WPBL NOW' from public.news_approvers
on conflict (user_id, role) do nothing;

-- news_approvers is now only which Discord account is whose. The role decides, here and in Discord.
create or replace function public.news_is_approver()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.news_is_writer()
$$;

-- Never granted to anyone; this role covers it.
alter table public.user_roles drop constraint if exists user_roles_known;
alter table public.user_roles add constraint user_roles_known
  check (role in ('collaborator', 'tester', 'writer'));

-- === two people on one post =====================================================================
-- More than one person may now change a post, so a write says which version it was made from and is
-- refused when that is not the current one. Null, from a client that sends none, is not checked.
create or replace function public.news_check_seen(p_now timestamptz, p_seen timestamptz)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_seen is not null and p_seen is distinct from p_now then
    raise exception 'Someone else changed this post. Reload to see it.' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function public.news_check_seen(timestamptz, timestamptz) from public, anon, authenticated;

-- === the writer functions =======================================================================
-- 20261225210000's versions with the role's rules. Two gain an argument, and a second signature
-- beside the old one would make the old client's call ambiguous, so the old ones are dropped.
drop function if exists public.news_save_post(uuid, text, text, text, text, text, jsonb, jsonb);
create or replace function public.news_save_post(
  p_id uuid, p_kind text, p_title text, p_dek text, p_body text, p_cover_url text,
  p_tags jsonb, p_sources jsonb default null, p_seen timestamptz default null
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
  changed boolean;
  moved boolean;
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
    if not is_owner and post.author_id <> me and post.status = 'draft' then
      raise exception 'news_save_post: not yours to edit' using errcode = '42501';
    end if;
    perform public.news_check_seen(post.updated_at, p_seen);
    -- What the card shows. An approval covers the version on its card, so a change here while the
    -- story is in review starts a new round and the old card's buttons stop working.
    changed := (post.kind, post.title, post.dek, post.body, post.cover_url, post.sources)
      is distinct from (coalesce(p_kind, post.kind), p_title, nullif(p_dek, ''), coalesce(p_body, ''),
                        nullif(p_cover_url, ''), coalesce(clean_sources, post.sources));
    -- The transactions it hangs on are on the card too, and decide where it shows. Other tags are not.
    moved := array(select g.kind || ':' || coalesce(g.move_id::text, g.trade_id::text) from news_post_tags g
                    where g.post_id = p_id and g.kind in ('move', 'trade') order by 1)
      is distinct from
      array(select distinct (e->>'kind') || ':' || lower(e->>'id') from jsonb_array_elements(coalesce(p_tags, '[]'::jsonb)) e
             where e->>'kind' in ('move', 'trade') and coalesce(e->>'id', '') <> '' order by 1);
    update news_posts set
      review_round = review_round + case when status = 'review' and (changed or moved) then 1 else 0 end,
      edited_at = case when changed and now() > published_at + interval '10 minutes' then now() else edited_at end,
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
      if changed then
        insert into news_review_log (post_id, round, decision, decided_by, via, posted_at)
        values (post.id, post.review_round, 'edited', me, 'site',
                case when exists (select 1 from news_approvers) then null else now() end);
      end if;
      if moved then
        insert into news_review_log (post_id, round, decision, decided_by, via, posted_at)
        values (post.id, post.review_round, 'attached', me, 'site',
                case when exists (select 1 from news_approvers) then null else now() end);
      end if;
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
revoke all on function public.news_save_post(uuid, text, text, text, text, text, jsonb, jsonb, timestamptz) from public, anon;
grant execute on function public.news_save_post(uuid, text, text, text, text, text, jsonb, jsonb, timestamptz) to authenticated;

drop function if exists public.news_set_status(uuid, text);
create or replace function public.news_set_status(
  p_id uuid, p_status text, p_note text default null, p_seen timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  is_owner boolean := public.is_site_owner();
  post news_posts%rowtype;
  mine boolean;
  what text;
  clean_note text := nullif(left(trim(coalesce(p_note, '')), 500), '');
  my_name text;
begin
  if p_status not in ('draft', 'review', 'published') then
    raise exception 'news_set_status: unknown status %', p_status;
  end if;
  if me is null or not public.news_is_writer() then
    raise exception 'news_set_status: not allowed' using errcode = '42501';
  end if;
  select * into post from news_posts where id = p_id for update;
  if not found then raise exception 'news_set_status: no post %', p_id; end if;
  mine := post.author_id = me;
  if post.status = p_status then return; end if;
  -- Before the version check on purpose: a take-down must land even when the post just changed.
  if not (post.status = 'published' and p_status = 'draft') then
    perform public.news_check_seen(post.updated_at, p_seen);
  end if;

  if not is_owner and not coalesce(case
    when post.status = 'review' and p_status = 'published' then not mine
    when post.status = 'review' and p_status = 'draft' then true
    when post.status = 'draft' and p_status = 'review' then mine
    when post.status = 'published' and p_status = 'draft' then true
  end, false) then
    raise exception 'news_set_status: not allowed' using errcode = '42501';
  end if;
  -- Sending someone's work back without saying why leaves them nothing to act on.
  if post.status = 'review' and p_status = 'draft' and not mine and clean_note is null then
    raise exception 'A note is needed.';
  end if;

  what := case
    when p_status = 'published' then case when mine then 'override' else 'approved' end
    when post.status = 'published' then 'taken_down'
    when post.status = 'review' and not mine then 'sent_back'
  end;
  my_name := coalesce((select name from news_approvers where user_id = me),
                      (select display_name from news_authors where user_id = me), 'an editor');
  update news_posts set
    status = p_status,
    published_at = case when p_status = 'published' then coalesce(published_at, now()) else published_at end,
    owner_notified_at = case when p_status = 'review' then null else owner_notified_at end,
    -- Every send is a new round: a card from an earlier send can never approve this one.
    review_round = review_round + case when p_status = 'review' then 1 else 0 end,
    review_note = case when what in ('sent_back', 'taken_down') then clean_note end,
    review_note_by = case when what in ('sent_back', 'taken_down') then my_name end,
    updated_at = now()
  where id = p_id;
  if p_status = 'published' then
    insert into news_post_revisions (post_id, title, dek, body, saved_by)
    values (post.id, post.title, post.dek, post.body, me);
  end if;
  if what is not null then
    insert into news_review_log (post_id, round, decision, decided_by, via, note, posted_at)
    values (post.id, post.review_round, what, me, 'site', clean_note,
            case when exists (select 1 from news_approvers) then null else now() end);
  end if;
end;
$$;
revoke all on function public.news_set_status(uuid, text, text, timestamptz) from public, anon;
grant execute on function public.news_set_status(uuid, text, text, timestamptz) to authenticated;

-- Any post but someone else's draft.
create or replace function public.news_attach(p_id uuid, p_move bigint, p_trade uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  post news_posts%rowtype;
  legs bigint[];
  touched int;
begin
  if me is null or not public.news_is_writer() then
    raise exception 'news_attach: not a writer' using errcode = '42501';
  end if;
  if (p_move is null) = (p_trade is null) then
    raise exception 'news_attach: one move or one trade';
  end if;
  select * into post from news_posts where id = p_id for update;
  if not found then raise exception 'news_attach: no post %', p_id; end if;
  if not public.is_site_owner() and post.author_id <> me and post.status = 'draft' then
    raise exception 'news_attach: not yours' using errcode = '42501';
  end if;
  legs := array(select m.id from wpbl_roster_moves m where m.id = p_move or m.trade_id = p_trade);

  if p_on then
    if cardinality(legs) = 0 then raise exception 'news_attach: no such transaction'; end if;
    insert into news_post_tags (post_id, kind, move_id, trade_id)
    values (p_id, case when p_trade is null then 'move' else 'trade' end, p_move, p_trade) on conflict do nothing;
    get diagnostics touched = row_count;
    insert into news_post_tags (post_id, kind, player_id)
      select distinct p_id, 'player', m.player_id from wpbl_roster_moves m where m.id = any (legs) and m.player_id is not null
      on conflict do nothing;
    insert into news_post_tags (post_id, kind, team_id)
      select distinct p_id, 'team', m.team_id from wpbl_roster_moves m where m.id = any (legs)
      on conflict do nothing;
    -- A transaction deleted and entered again has a new id. The old tag names nothing now.
    delete from news_post_tags g where g.post_id = p_id and (
      (g.kind = 'move' and not exists (select 1 from wpbl_roster_moves m where m.id = g.move_id))
      or (g.kind = 'trade' and not exists (select 1 from wpbl_roster_moves m where m.trade_id = g.trade_id)));
  else
    delete from news_post_tags g where g.post_id = p_id
      and (g.trade_id = p_trade or g.move_id = p_move or g.move_id = any (legs));
    get diagnostics touched = row_count;
  end if;
  if touched = 0 then return; end if;

  update news_posts set updated_at = now(),
    review_round = review_round + case when status = 'review' then 1 else 0 end
  where id = p_id;
  if post.status = 'published' then
    insert into news_review_log (post_id, round, decision, decided_by, via, posted_at)
    values (p_id, post.review_round, 'attached', me, 'site',
            case when exists (select 1 from news_approvers) then null else now() end);
  end if;
end;
$$;

-- === from Discord ===============================================================================
-- Same as before, but the tap counts only while its account holds the role. A take-down needs no
-- note: it has to be quick, and the log says who.
create or replace function public.news_discord_decide(
  p_post uuid, p_round int, p_discord_user text, p_approve boolean, p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  who news_approvers%rowtype;
  post news_posts%rowtype;
  author_discord text;
  clean_note text := nullif(left(trim(coalesce(p_note, '')), 500), '');
begin
  select a.* into who from news_approvers a where a.discord_user_id = p_discord_user and public.news_has_role(a.user_id);
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_approver'); end if;
  select * into post from news_posts where id = p_post for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'gone'); end if;
  if post.status <> 'review' then
    return jsonb_build_object('ok', false, 'reason', 'not_in_review', 'status', post.status);
  end if;
  if post.review_round <> p_round then return jsonb_build_object('ok', false, 'reason', 'stale'); end if;
  if post.author_id = who.user_id then return jsonb_build_object('ok', false, 'reason', 'own_story'); end if;
  if not p_approve and clean_note is null then return jsonb_build_object('ok', false, 'reason', 'no_note'); end if;

  if p_approve then
    update news_posts set status = 'published', published_at = coalesce(published_at, now()),
      review_note = null, review_note_by = null, updated_at = now() where id = post.id;
    insert into news_post_revisions (post_id, title, dek, body, saved_by)
    values (post.id, post.title, post.dek, post.body, who.user_id);
  else
    update news_posts set status = 'draft', review_note = clean_note, review_note_by = who.name,
      updated_at = now() where id = post.id;
  end if;
  insert into news_review_log (post_id, round, decision, decided_by, via, note, posted_at)
  values (post.id, p_round, case when p_approve then 'approved' else 'sent_back' end, who.user_id, 'discord',
          case when not p_approve then clean_note end, now());
  -- The bot redraws the card it was tapped on in its answer to Discord.
  update news_review_cards set closed_at = now() where post_id = post.id and round = p_round and closed_at is null;

  select discord_user_id into author_discord from news_approvers where user_id = post.author_id;
  return jsonb_build_object('ok', true, 'title', post.title, 'slug', post.slug, 'by', who.name,
    'note', case when not p_approve then clean_note end, 'author_discord', author_discord,
    'author', (select display_name from news_authors where user_id = post.author_id));
end;
$$;

create or replace function public.news_discord_take_down(p_post uuid, p_discord_user text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  who news_approvers%rowtype;
  post news_posts%rowtype;
  clean_note text := nullif(left(trim(coalesce(p_note, '')), 500), '');
begin
  select a.* into who from news_approvers a where a.discord_user_id = p_discord_user and public.news_has_role(a.user_id);
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_approver'); end if;
  select * into post from news_posts where id = p_post for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'gone'); end if;
  if post.status <> 'published' then
    return jsonb_build_object('ok', false, 'reason', 'not_live', 'status', post.status);
  end if;

  update news_posts set status = 'draft', review_note = clean_note, review_note_by = who.name,
    updated_at = now() where id = post.id;
  insert into news_review_log (post_id, round, decision, decided_by, via, note, posted_at)
  values (post.id, post.review_round, 'taken_down', who.user_id, 'discord', clean_note, now());
  return jsonb_build_object('ok', true, 'title', post.title, 'slug', post.slug, 'by', who.name, 'note', clean_note,
    'author_discord', (select discord_user_id from news_approvers where user_id = post.author_id),
    'author', (select display_name from news_authors where user_id = post.author_id));
end;
$$;
