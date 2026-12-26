-- news comments
-- Created 2026-12-26. Applied by scripts/migrate.mjs.
--
-- Comments on WPBL NOW stories and videos (docs/NEWS_DESK.md, "Comments"). A comment appears at once:
-- the filter below refuses the worst, every comment is posted to a private Discord channel, and
-- whoever holds the role removes it or blocks its author there or on the site. Nothing waits for
-- approval.
--
-- THE BROWSER NEVER READS THE COMMENT TABLES. Every one has RLS on and no policies, and the definer
-- functions below answer for it: a row holds its author's user id and, once removed, words that
-- were taken down on purpose. Like the reactions, they answer only for a published post the caller
-- may read, which is news_can_read() until launch.
--
-- Apply BEFORE the client, the bot and the job that use it.

-- === tables =====================================================================================
alter table public.news_posts add column if not exists comments_off boolean not null default false;

-- One row. The switch for every post at once.
create table if not exists public.news_settings (
  id          boolean primary key default true check (id),
  comments_on boolean not null default true
);
insert into public.news_settings (id) values (true) on conflict (id) do nothing;
alter table public.news_settings enable row level security;
drop policy if exists "Anyone reads the settings" on public.news_settings;
create policy "Anyone reads the settings" on public.news_settings for select using (true);

create table if not exists public.news_comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.news_posts (id) on delete cascade,
  -- One level: a reply's parent is never itself a reply (news_comment_add).
  parent_id  uuid references public.news_comments (id) on delete cascade,
  -- Null once the account is deleted, and news_comment_touch() then clears the words.
  user_id    uuid references auth.users (id) on delete set null,
  body       text not null check (length(body) <= 1000),
  -- held: two readers reported it and nobody with the role has looked yet.
  status     text not null default 'visible' check (status in ('visible', 'held', 'removed', 'deleted')),
  -- Reports since someone with the role last looked. Keep sets it back to 0 and checked_at.
  reports    int not null default 0,
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  -- The message in Discord, how many reports have been said there, and since when it has been behind
  -- this row (null when it is not). The job clears it.
  discord_message_id text,
  discord_channel_id text,
  discord_reports    int not null default 0,
  discord_due_at     timestamptz default now()
);
create index if not exists news_comments_post on public.news_comments (post_id, created_at);
create index if not exists news_comments_parent on public.news_comments (parent_id);
create index if not exists news_comments_user on public.news_comments (user_id, created_at desc);
create index if not exists news_comments_due on public.news_comments (discord_due_at) where discord_due_at is not null;
alter table public.news_comments enable row level security;

create table if not exists public.news_comment_reports (
  comment_id uuid not null references public.news_comments (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);
create index if not exists news_comment_reports_user on public.news_comment_reports (user_id, created_at);
alter table public.news_comment_reports enable row level security;

create table if not exists public.news_comment_blocks (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  blocked_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.news_comment_blocks enable row level security;

-- Every decision, append-only. No words and no foreign key to the comment, so it outlives both.
create table if not exists public.news_comment_log (
  id         bigint generated always as identity primary key,
  comment_id uuid not null,
  action     text not null check (action in ('remove', 'keep', 'block', 'unblock')),
  decided_by uuid references auth.users (id) on delete set null,
  via        text not null check (via in ('discord', 'site')),
  created_at timestamptz not null default now()
);
create index if not exists news_comment_log_comment on public.news_comment_log (comment_id, id desc);
alter table public.news_comment_log enable row level security;

-- === keeping Discord in step ====================================================================
create or replace function public.news_comment_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- The account is gone, by /delete-account or from the dashboard: its words go with it. Here and
  -- not in the edge function, so no way of deleting an account can leave them.
  if new.user_id is null then new.status := 'deleted'; end if;
  if new.status = 'deleted' then new.body := ''; end if;
  if new.status is distinct from old.status or new.reports <> old.reports then
    -- Deleted before it was ever posted: there is no message to correct.
    new.discord_due_at := case when new.status <> 'deleted' or new.discord_message_id is not null then now() end;
  end if;
  return new;
end;
$$;
revoke all on function public.news_comment_touch() from public, anon, authenticated;
drop trigger if exists news_comment_touch on public.news_comments;
create trigger news_comment_touch before update on public.news_comments
  for each row execute function public.news_comment_touch();

-- Wakes the photo-submissions job, as a story sent for review does. A failure is a warning: a
-- missed wake must not undo a reader's comment, and the sweep below retries.
create or replace function public.news_comment_nudge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.discord_due_at is not null then
    begin
      perform public.wpbl_dispatch_workflow('photo-submissions', '', interval '1 minute');
    exception when others then
      raise warning 'news_comment_nudge: %', sqlerrm;
    end;
  end if;
  return null;
end;
$$;
revoke all on function public.news_comment_nudge() from public, anon, authenticated;
drop trigger if exists news_comment_nudge on public.news_comments;
create trigger news_comment_nudge after insert or update of user_id, status, reports, discord_due_at on public.news_comments
  for each row execute function public.news_comment_nudge();

-- The net under the one-minute gate, every minute: a comment is live while nobody has seen it, so it
-- cannot wait for the ten-minute sweep. Only for its first ten minutes behind, or a job that
-- cannot post (a bot shut out of the channel) would be started every minute for ever; after that the
-- ten-minute sweep has it.
create or replace function public.news_comment_sweep()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.news_comments where discord_due_at > now() - interval '10 minutes')
  then return false; end if;
  return public.wpbl_dispatch_workflow('photo-submissions', '', interval '1 minute');
end;
$$;
revoke all on function public.news_comment_sweep() from public, anon, authenticated;

-- 20261223210000's sweep, with comments added to what it checks. A day back at most, for the reason
-- above.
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
     and not exists (select 1 from public.news_comments where discord_due_at > now() - interval '1 day')
  then return false; end if;
  return public.wpbl_dispatch_workflow('photo-submissions', '', interval '9 minutes');
end;
$fn$;
revoke all on function public.wpbl_photo_submission_sweep() from public, anon, authenticated;

select cron.schedule('news-comments-sweep', '* * * * *', $$ select public.news_comment_sweep(); $$);

-- === the filter =================================================================================
-- Why a comment is refused: 'link', 'language', or null. The only copy: the form shows what this
-- says, so there is no second list to keep in step.
--
-- WHOLE WORDS, unlike the username filter (20260916120000), whose input has no spaces and which
-- matches inside a word. Run over sentences that would refuse "Scunthorpe" and join "push it" into a
-- banned word. Each word is folded the way usernames are (sh1t, b!tch, f.u.c.k), and single letters
-- in a row are read as one word (f u c k).
create or replace function public.news_comment_problem(p_body text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  t text;
  tok text;
  piece text;
  w text;
  run text := '';
  words text[] := '{}';
  -- Each letter may repeat (fuuuck). The endings are the ones people add.
  bad constant text := '^(m+o+t+h+e+r+)?('
    || 'f+u+c+k+|s+h+i+t+|b+i+t+c+h+|b+a+s+t+a+r+d+|c+u+n+t+|a+s+s+h+o+l+e+|d+u+m+b+a+s+s+|j+a+c+k+a+s+s+'
    || '|d+i+c+k+h+e+a+d+|w+a+n+k+e+r+|t+w+a+t+|p+r+i+c+k+|p+u+s+s+y+|p+u+s+s+i+e+|w+h+o+r+e+|s+l+u+t+'
    || '|n+i+g+g+e+r+|n+i+g+g+a+|f+a+g+g+o+t+|f+a+g+|r+e+t+a+r+d+|k+i+k+e+|c+h+i+n+k+|g+o+o+k+'
    || '|c+o+o+n+|w+e+t+b+a+c+k+|t+r+a+n+n+y+|t+r+a+n+n+i+e+|s+h+e+m+a+l+e+|t+i+t+t+i+e+|t+i+t+s+|b+o+o+b+'
    || '|m+i+l+f+|p+o+r+n+|n+u+d+e+s+|o+n+l+y+f+a+n+s+|r+a+p+e+|r+a+p+i+n+g+|r+a+p+i+s+t+'
    || ')(s|es|ed|er|ers|y|ty|ing|in|head|heads|face|hole|bag|show|ish)?$';
  -- Whole on their own: with an ending, "spic" would refuse "spicy".
  bad_whole constant text := '^(s+p+i+c+s*|k+y+s+)$';
begin
  -- Accents off, and the characters that draw nothing, which would otherwise split a word unseen.
  t := lower(regexp_replace(normalize(coalesce(p_body, ''), NFKD), '[\u0300-\u036f\u00ad\u200b-\u200f\u2060\ufeff]', '', 'g'));

  if t ~ '://|\mwww\.|[a-z0-9-]\.(com|net|org|info|biz|xyz|io|gg|ly|ru)\M' then
    return 'link';
  end if;

  foreach tok in array regexp_split_to_array(t, '\s+') loop
    -- The word without its closing punctuation first: "!" folds to an i, and "shit!" is not "shiti".
    tok := regexp_replace(tok, '^[^a-z0-9@$]+|[^a-z0-9@$]+$', '', 'g');
    -- A number is a number: folded, 8008 is a word.
    continue when tok !~ '[a-z]';
    w := public.normalize_for_profanity(tok);
    if length(w) = 1 then
      run := run || w;
    else
      words := array_append(words, run); run := '';
    end if;
    words := array_append(words, w);
    foreach piece in array regexp_split_to_array(tok, '[^a-z0-9@$!+|]+') loop
      if piece ~ '[a-z]' then words := array_append(words, public.normalize_for_profanity(piece)); end if;
    end loop;
  end loop;
  words := array_append(words, run);

  foreach w in array words loop
    if w ~ bad or w ~ bad_whole then return 'language'; end if;
  end loop;

  if regexp_replace(t, '[^a-z]+', ' ', 'g') ~ '\m(kill (yourself|your self|urself|her|him|them)|go die|hope (you|u|she|he|they) dies?)\M' then
    return 'language';
  end if;
  return null;
end;
$$;
revoke all on function public.news_comment_problem(text) from public, anon, authenticated;

-- === who may ====================================================================================
create or replace function public.news_comments_open(p_post uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select comments_on from news_settings), false)
     and exists (select 1 from news_posts where id = p_post and status = 'published' and not comments_off)
$$;
revoke all on function public.news_comments_open(uuid) from public, anon, authenticated;

-- The signed-in caller's username, or the reason they may not write. Everything a reader does with a
-- comment other than deleting their own goes through this.
create or replace function public.news_comment_caller()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  my_name text;
begin
  if me is null then raise exception 'Sign in to comment'; end if;
  if not news_can_read() then raise exception 'No such story'; end if;
  if not user_is_active() or exists (select 1 from news_comment_blocks where user_id = me) then
    raise exception 'This account cannot comment';
  end if;
  select username into my_name from usernames where user_id = me::text;
  if my_name is null then raise exception 'Set a username in Settings to comment'; end if;
  return my_name;
end;
$$;
revoke all on function public.news_comment_caller() from public, anon, authenticated;

-- === reading ====================================================================================
-- One post's comments, oldest first, with what the caller may do. A comment that is not up is a
-- line without its words, and only where replies would otherwise hang from nothing; whoever holds
-- the role sees it, since they are the ones who can put it back.
create or replace function public.news_comments_for(p_post uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  staff boolean := news_is_writer();
begin
  if not news_can_read() or not exists (select 1 from news_posts where id = p_post and status = 'published') then
    return null;
  end if;
  return jsonb_build_object(
    'open', news_comments_open(p_post),
    'site_on', coalesce((select comments_on from news_settings), false),
    'staff', staff,
    'username', (select username from usernames where user_id = me::text),
    'blocked', exists (select 1 from news_comment_blocks where user_id = me),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id, 'parent_id', c.parent_id, 'created_at', c.created_at,
          'status', case when staff or c.status in ('visible', 'deleted') then c.status else 'removed' end,
          'body', case when c.status = 'visible' or (staff and c.status <> 'deleted') then c.body end,
          'username', case when c.status = 'visible' or (staff and c.status <> 'deleted') then coalesce(u.username, 'Reader') end,
          'mine', coalesce(c.user_id = me, false),
          'reported', exists (select 1 from news_comment_reports r where r.comment_id = c.id and r.user_id = me),
          'author_blocked', staff and exists (select 1 from news_comment_blocks b where b.user_id = c.user_id)
        ) order by c.created_at, c.id)
      from news_comments c left join usernames u on u.user_id = c.user_id::text
      where c.post_id = p_post
        and (c.status = 'visible' or (staff and c.status <> 'deleted')
             or exists (select 1 from news_comments k where k.parent_id = c.id and k.status = 'visible'))
    ), '[]'::jsonb));
end;
$$;
revoke all on function public.news_comments_for(uuid) from public;
grant execute on function public.news_comments_for(uuid) to anon, authenticated;

-- === writing ====================================================================================
create or replace function public.news_comment_add(p_post uuid, p_parent uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  staff boolean := news_is_writer();
  words text;
  why text;
  up news_comments%rowtype;
  new_id uuid;
begin
  perform news_comment_caller();
  if not news_comments_open(p_post) then raise exception 'Comments are off'; end if;

  -- Trimmed, and three or more line breaks are two.
  words := btrim(regexp_replace(replace(coalesce(p_body, ''), E'\r', ''), '\s*\n\s*\n\s*', E'\n\n', 'g'), E' \n\t');
  if words = '' then raise exception 'Write something first'; end if;
  if length(words) > 1000 then raise exception 'Comments are up to 1,000 characters'; end if;
  why := news_comment_problem(words);
  if why = 'link' then raise exception 'Links are not allowed in comments'; end if;
  if why = 'language' then raise exception 'That language is not allowed in comments'; end if;

  if p_parent is not null then
    select * into up from news_comments where id = p_parent and post_id = p_post and parent_id is null;
    if not found or up.status <> 'visible' then raise exception 'That comment is no longer there'; end if;
  end if;

  -- One at a time per person, or two sent together would each find the other missing.
  perform pg_advisory_xact_lock(hashtextextended('news_comment:' || me::text, 0));
  if not staff then
    -- Deleted ones count, or deleting would reset the limit.
    if exists (select 1 from news_comments where user_id = me and created_at > now() - interval '30 seconds') then
      raise exception 'One comment every 30 seconds. Try again in a moment.';
    end if;
    if (select count(*) from news_comments where user_id = me and created_at > now() - interval '1 day') >= 20 then
      raise exception 'That is 20 comments today, the daily limit';
    end if;
  end if;
  -- The same words twice: on one story whatever they are, on two only when long, since "Congrats!"
  -- is said more than once a day.
  if exists (select 1 from news_comments where user_id = me and created_at > now() - interval '1 day'
                and lower(body) = lower(words) and (post_id = p_post or length(words) > 40)) then
    raise exception 'You already posted that';
  end if;

  insert into news_comments (post_id, parent_id, user_id, body) values (p_post, p_parent, me, words)
  returning id into new_id;
  return new_id;
end;
$$;
revoke all on function public.news_comment_add(uuid, uuid, text) from public, anon;
grant execute on function public.news_comment_add(uuid, uuid, text) to authenticated;

-- A person's own, at any time, blocked or not and with comments off or on.
create or replace function public.news_comment_delete(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update news_comments set status = 'deleted' where id = p_id and user_id = auth.uid() and status <> 'deleted';
  if not found then raise exception 'That comment is no longer there'; end if;
end;
$$;
revoke all on function public.news_comment_delete(uuid) from public, anon;
grant execute on function public.news_comment_delete(uuid) to authenticated;

-- The second report hides it. Reports from before someone with the role kept it do not count again.
create or replace function public.news_comment_report(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  c news_comments%rowtype;
begin
  perform news_comment_caller();
  select * into c from news_comments where id = p_id for update;
  if not found or c.status not in ('visible', 'held') then raise exception 'That comment is no longer there'; end if;
  if c.user_id = me then raise exception 'That comment is yours'; end if;
  if (select count(*) from news_comment_reports where user_id = me and created_at > now() - interval '1 day') >= 20 then
    raise exception 'That is 20 reports today, the daily limit';
  end if;
  insert into news_comment_reports (comment_id, user_id) values (p_id, me) on conflict do nothing;
  if not found then return; end if;
  update news_comments set reports = reports + 1,
    status = case when reports + 1 >= 2 then 'held' else status end where id = p_id;
end;
$$;
revoke all on function public.news_comment_report(uuid) from public, anon;
grant execute on function public.news_comment_report(uuid) to authenticated;

-- === deciding ===================================================================================
-- What the site and Discord both do. Callers check the role; nobody else can reach this.
create or replace function public.news_comment_decide(p_id uuid, p_action text, p_actor uuid, p_via text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c news_comments%rowtype;
begin
  select * into c from news_comments where id = p_id for update;
  if not found or c.status = 'deleted' then return jsonb_build_object('ok', false, 'reason', 'gone'); end if;
  if p_action = 'remove' then
    update news_comments set status = 'removed', reports = 0, discord_reports = 0, checked_at = now() where id = p_id;
  elsif p_action = 'keep' then
    update news_comments set status = 'visible', reports = 0, discord_reports = 0, checked_at = now() where id = p_id;
  elsif p_action = 'block' then
    -- Someone who runs the page is not blocked from it by a tap: the owner takes the role away first.
    if news_has_role(c.user_id) then return jsonb_build_object('ok', false, 'reason', 'has_role'); end if;
    insert into news_comment_blocks (user_id, blocked_by) values (c.user_id, p_actor) on conflict (user_id) do nothing;
    update news_comments set status = 'removed', reports = 0, discord_reports = 0, checked_at = now()
     where user_id = c.user_id and status in ('visible', 'held') and (id = p_id or created_at > now() - interval '7 days');
  elsif p_action = 'unblock' then
    delete from news_comment_blocks where user_id = c.user_id;
    update news_comments set discord_due_at = now() where id = p_id;
  else
    raise exception 'Unknown action %', p_action;
  end if;
  insert into news_comment_log (comment_id, action, decided_by, via) values (p_id, p_action, p_actor, p_via);
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.news_comment_decide(uuid, text, uuid, text) from public, anon, authenticated;

create or replace function public.news_comment_moderate(p_id uuid, p_action text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb;
begin
  if auth.uid() is null or not news_is_writer() then raise exception 'Not allowed'; end if;
  r := news_comment_decide(p_id, p_action, auth.uid(), 'site');
  if r ->> 'reason' = 'has_role' then raise exception 'That person has the WPBL NOW role'; end if;
  if not (r ->> 'ok')::boolean then raise exception 'That comment is no longer there'; end if;
end;
$$;
revoke all on function public.news_comment_moderate(uuid, text) from public, anon;
grant execute on function public.news_comment_moderate(uuid, text) to authenticated;

-- What a comment's message in Discord says, for the job and for the bot's answer to a tap: one read,
-- so the two never draw it differently.
create or replace function public.news_comment_card(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', c.id, 'status', c.status, 'reports', c.reports, 'body', c.body, 'created_at', c.created_at,
    'username', coalesce(u.username, 'Reader'), 'title', p.title, 'slug', p.slug,
    'reply_to', (select coalesce(pu.username, 'Reader') from news_comments k
                   left join usernames pu on pu.user_id = k.user_id::text where k.id = c.parent_id),
    'blocked', exists (select 1 from news_comment_blocks b where b.user_id = c.user_id),
    'by', (select coalesce(a.name, n.display_name, 'the owner') from news_comment_log l
             left join news_approvers a on a.user_id = l.decided_by
             left join news_authors n on n.user_id = l.decided_by
            where l.comment_id = c.id order by l.id desc limit 1))
    from news_comments c join news_posts p on p.id = c.post_id left join usernames u on u.user_id = c.user_id::text
   where c.id = p_id
$$;
revoke all on function public.news_comment_card(uuid) from public, anon, authenticated;

-- A tap in Discord: service_role only, and who tapped is the Discord id in a request Discord signed.
create or replace function public.news_discord_comment(p_id uuid, p_discord_user text, p_action text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  who uuid;
  r jsonb;
begin
  select a.user_id into who from news_approvers a where a.discord_user_id = p_discord_user and news_has_role(a.user_id);
  if who is null then return jsonb_build_object('ok', false, 'reason', 'not_approver'); end if;
  r := news_comment_decide(p_id, p_action, who, 'discord');
  if not (r ->> 'ok')::boolean then return r; end if;
  -- The bot redraws this message in its answer. A block's other comments stay due, for the job.
  update news_comments set discord_due_at = null where id = p_id;
  return r || jsonb_build_object('card', news_comment_card(p_id));
end;
$$;
revoke all on function public.news_discord_comment(uuid, text, text) from public, anon, authenticated;
grant execute on function public.news_discord_comment(uuid, text, text) to service_role;

-- === the switches ===============================================================================
-- Off stops new comments and leaves the ones there. No post is every post.
create or replace function public.news_comments_switch(p_on boolean, p_post uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not news_is_writer() then raise exception 'Not allowed'; end if;
  if p_post is null then
    update news_settings set comments_on = p_on where id;
  else
    -- updated_at stays: it is the version an open editor checks, and the words did not change.
    update news_posts set comments_off = not p_on where id = p_post;
    if not found then raise exception 'No such story'; end if;
  end if;
end;
$$;
revoke all on function public.news_comments_switch(boolean, uuid) from public, anon;
grant execute on function public.news_comments_switch(boolean, uuid) to authenticated;
