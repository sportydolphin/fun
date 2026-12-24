-- news review in discord
-- Created 2026-12-23. Applied by scripts/migrate.mjs.
--
-- WPBL NOW stories and videos are approved in a private Discord channel (docs/NEWS_DESK.md,
-- "Approval"): one approver, never the author. The rule lives in news_discord_decide() below and
-- not in the bot, so nothing that holds the bot's key can publish a story on its author's say.
--
-- Apply BEFORE the client and the bot that use it: the desk reads news_posts.review_note.
-- Until news_approvers has a row nothing is owed to Discord and the desk works as it did.

-- === who may approve ============================================================================
-- One row per person: the site account an author is compared with, and the Discord account that
-- taps. Added by hand by the owner. Someone in the channel with no row here cannot approve.
create table if not exists public.news_approvers (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  discord_user_id text not null unique check (discord_user_id ~ '^[0-9]{15,22}$'),
  name            text not null check (length(name) between 1 and 60),
  created_at      timestamptz not null default now()
);
alter table public.news_approvers enable row level security;
drop policy if exists "Owner manages approvers" on public.news_approvers;
create policy "Owner manages approvers" on public.news_approvers for all
  using (public.is_site_owner()) with check (public.is_site_owner());

create or replace function public.news_is_approver()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.news_approvers where user_id = auth.uid())
$$;
revoke all on function public.news_is_approver() from public;
grant execute on function public.news_is_approver() to anon, authenticated;

-- === the post ===================================================================================
alter table public.news_posts
  add column if not exists review_round int not null default 0,
  -- Why it came back, shown to its author on the desk. Cleared when it is sent again or published.
  add column if not exists review_note text check (review_note is null or length(review_note) <= 500),
  add column if not exists review_note_by text;

-- An approver opens the full preview from the card, so they read other people's stories in review.
-- Drafts stay their author's.
drop policy if exists "Preview reads posts" on public.news_posts;
create policy "Preview reads posts" on public.news_posts for select using (
  public.is_site_owner()
  or (public.news_can_read() and status = 'published')
  or (author_id = auth.uid() and public.news_is_writer())
  or (status = 'review' and public.news_is_approver())
);

-- === the log and the cards ======================================================================
-- Every decision, append-only. posted_at null is a line the channel is still owed; a decision made
-- in Discord is said there as it happens, so it is born posted.
create table if not exists public.news_review_log (
  id         bigint generated always as identity primary key,
  post_id    uuid not null references public.news_posts (id) on delete cascade,
  round      int not null,
  decision   text not null check (decision in ('approved', 'sent_back', 'override', 'edited')),
  decided_by uuid references auth.users (id) on delete set null,
  via        text not null check (via in ('discord', 'site')),
  note       text,
  posted_at  timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists news_review_log_post on public.news_review_log (post_id);
create index if not exists news_review_log_owed on public.news_review_log (id) where posted_at is null;
alter table public.news_review_log enable row level security;
drop policy if exists "Owner reads the review log" on public.news_review_log;
create policy "Owner reads the review log" on public.news_review_log for select using (public.is_site_owner());

-- The message each round was posted as. post_id is not a foreign key on purpose: a story deleted
-- while in review leaves a card in the channel, and the job needs this row to close it.
-- RLS on with no policies: only the job and the function below touch it.
create table if not exists public.news_review_cards (
  message_id text primary key,
  channel_id text not null,
  post_id    uuid not null,
  round      int not null,
  created_at timestamptz not null default now(),
  closed_at  timestamptz
);
create index if not exists news_review_cards_post on public.news_review_cards (post_id, round);
alter table public.news_review_cards enable row level security;

-- === the decision ===============================================================================
-- Called by the Discord bot (functions/discord/wpbl.ts) and nothing else: service_role only. Who
-- tapped is the Discord id in a request Discord signed. Answers rather than raising for every
-- refusal, so the bot can say why.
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
  select * into who from news_approvers where discord_user_id = p_discord_user;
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
revoke all on function public.news_discord_decide(uuid, int, text, boolean, text) from public, anon, authenticated;
grant execute on function public.news_discord_decide(uuid, int, text, boolean, text) to service_role;

-- === the writer functions =======================================================================
-- 20261220160000's versions, plus the rounds and the log. Same signatures, so grants are kept.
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
    update news_posts set
      review_round = review_round + case when status = 'review' and changed then 1 else 0 end,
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
  end if;
end;
$$;

-- === waking the job =============================================================================
-- The photo-submissions job posts and closes the cards (scripts/lib/newsReviewCards.mjs). A post
-- wakes it on entering review, on an edit there, and on leaving review by any way but Discord,
-- which has already closed its card.
create or replace function public.news_review_nudge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if (new.status = 'review' and (old.status is distinct from 'review' or new.review_round <> old.review_round))
     or (old.status = 'review' and new.status <> 'review') then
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
  after update of status, review_round on public.news_posts
  for each row execute function public.news_review_nudge();

-- What the channel is owed, for the sweep below. False with no approvers: before setup nothing is
-- owed, and the sweep would otherwise start the job every ten minutes for nothing.
create or replace function public.news_review_owed()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from news_approvers) and (
    exists (select 1 from news_review_log where posted_at is null)
    or exists (select 1 from news_posts p where p.status = 'review' and not exists (
      select 1 from news_review_cards c where c.post_id = p.id and c.round = p.review_round))
    or exists (select 1 from news_review_cards c where c.closed_at is null and not exists (
      select 1 from news_posts p where p.id = c.post_id and p.status = 'review' and p.review_round = c.round)))
$$;
revoke all on function public.news_review_owed() from public, anon, authenticated;

-- 20261216054125's sweep, with the cards added to what it checks.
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
     and not public.news_review_owed()
  then return false; end if;
  return public.wpbl_dispatch_workflow('photo-submissions', '', interval '9 minutes');
end;
$fn$;
revoke all on function public.wpbl_photo_submission_sweep() from public, anon, authenticated;
