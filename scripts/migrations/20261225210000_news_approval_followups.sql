-- news approval follow-ups
-- Created 2026-12-25. Applied by scripts/migrate.mjs.
--
-- What docs/NEWS_DESK.md ("Approval") was missing before WPBL NOW goes public: a transaction swapped
-- under a story in review kept its old approval, a live story could change transaction or come down
-- without the channel hearing, and only the owner could take a story down.
--
-- Apply BEFORE the client, the bot and the job that use it: all three read what this adds.

-- === the post and the log =======================================================================
-- When a published story's words last changed, for "Updated Jan 5" beside the byline. updated_at
-- cannot say it: a tag or a publish moves that too. A fix in the first ten minutes is not marked.
alter table public.news_posts add column if not exists edited_at timestamptz;

-- The log outlives its story. With the cascade, unpublishing and then deleting a story took the
-- line the channel was still owed with it. The title is kept for the same reason.
alter table public.news_review_log add column if not exists title text;
alter table public.news_review_log drop constraint if exists news_review_log_post_id_fkey;
update public.news_review_log l set title = p.title from public.news_posts p where p.id = l.post_id and l.title is null;
alter table public.news_review_log drop constraint if exists news_review_log_decision_check;
alter table public.news_review_log add constraint news_review_log_decision_check
  check (decision in ('approved', 'sent_back', 'override', 'edited', 'attached', 'unpublished', 'taken_down'));

create or replace function public.news_review_log_title()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  new.title := coalesce(new.title, (select title from public.news_posts where id = new.post_id));
  return new;
end;
$fn$;
revoke all on function public.news_review_log_title() from public, anon, authenticated;
drop trigger if exists news_review_log_title on public.news_review_log;
create trigger news_review_log_title before insert on public.news_review_log
  for each row execute function public.news_review_log_title();

-- A line the channel is owed wakes the job now. The status trigger only covers a story entering or
-- leaving review, so a live story's edit or takedown waited for the ten-minute sweep.
create or replace function public.news_review_log_nudge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  begin
    perform public.wpbl_dispatch_workflow('photo-submissions', '', interval '1 minute');
  exception when others then
    raise warning 'news_review_log_nudge: %', sqlerrm;
  end;
  return null;
end;
$fn$;
revoke all on function public.news_review_log_nudge() from public, anon, authenticated;
drop trigger if exists news_review_log_nudge on public.news_review_log;
create trigger news_review_log_nudge after insert on public.news_review_log
  for each row when (new.posted_at is null) execute function public.news_review_log_nudge();

-- === the writer functions =======================================================================
-- 20261223210000's versions, plus the transactions, edited_at and the unpublish line. Same
-- signatures, so grants are kept.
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
    if not is_owner and (post.author_id <> me or post.status = 'published') then
      raise exception 'news_save_post: not yours to edit' using errcode = '42501';
    end if;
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
    -- Every send is a new round: a card from an earlier send can never approve this one.
    review_round = review_round + case when p_status = 'review' and post.status <> 'review' then 1 else 0 end,
    review_note = case when p_status = 'draft' then review_note end,
    review_note_by = case when p_status = 'draft' then review_note_by end,
    updated_at = now()
  where id = p_id;
  if p_status = 'published' and post.status <> 'published' then
    insert into news_post_revisions (post_id, title, dek, body, saved_by)
    values (post.id, post.title, post.dek, post.body, me);
    -- The owner publishing someone else's story is the second pair of eyes; publishing their own
    -- is the one way around it, so it is logged under its own name and said in the channel.
    insert into news_review_log (post_id, round, decision, decided_by, via, posted_at)
    values (post.id, post.review_round, case when post.author_id = me then 'override' else 'approved' end, me, 'site',
            case when exists (select 1 from news_approvers) then null else now() end);
  elsif p_status <> 'published' and post.status = 'published' then
    insert into news_review_log (post_id, round, decision, decided_by, via, posted_at)
    values (post.id, post.review_round, 'unpublished', me, 'site',
            case when exists (select 1 from news_approvers) then null else now() end);
  end if;
end;
$$;

-- Hang a post on a transaction, or take it off. Its own function because a writer may do this to
-- their own LIVE story, which news_save_post refuses them: the words were approved and do not
-- change. The players and teams come from the transaction, so a live story gains no other tag here.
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
  if not public.is_site_owner() and post.author_id <> me then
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
revoke all on function public.news_attach(uuid, bigint, uuid, boolean) from public, anon;
grant execute on function public.news_attach(uuid, bigint, uuid, boolean) to authenticated;

-- === taking a story down ========================================================================
-- From Discord, by any approver, the author included: taking down is the safe direction, and the
-- one person awake may be the one who wrote it. Back to draft with the note, so it needs a new
-- approval to return.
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
  select * into who from news_approvers where discord_user_id = p_discord_user;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_approver'); end if;
  select * into post from news_posts where id = p_post for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'gone'); end if;
  if post.status <> 'published' then
    return jsonb_build_object('ok', false, 'reason', 'not_live', 'status', post.status);
  end if;
  if clean_note is null then return jsonb_build_object('ok', false, 'reason', 'no_note'); end if;

  update news_posts set status = 'draft', review_note = clean_note, review_note_by = who.name,
    updated_at = now() where id = post.id;
  insert into news_review_log (post_id, round, decision, decided_by, via, note, posted_at)
  values (post.id, post.review_round, 'taken_down', who.user_id, 'discord', clean_note, now());
  return jsonb_build_object('ok', true, 'title', post.title, 'slug', post.slug, 'by', who.name, 'note', clean_note,
    'author_discord', (select discord_user_id from news_approvers where user_id = post.author_id),
    'author', (select display_name from news_authors where user_id = post.author_id));
end;
$$;
revoke all on function public.news_discord_take_down(uuid, text, text) from public, anon, authenticated;
grant execute on function public.news_discord_take_down(uuid, text, text) to service_role;
