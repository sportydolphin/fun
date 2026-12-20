-- WPBL NOW reactions (docs/NEWS_DESK.md, "Comments"): one tap, signed in, a count per kind. The
-- recommendation chose these over on-site comments, which need a moderator reading every one.
--
-- The browser never reads who reacted: the table has RLS on and no policies, and every read and
-- write goes through the two definer functions below. A reader list would show which tester
-- reacted to what, which nobody asked to publish.
--
-- Both functions answer only for a published post the caller may read. While the desk is a tester
-- preview that is news_can_read(); the launch migration that opens news_posts to everyone must
-- open these two as well, or reactions stay tester-only on a public story.

create table if not exists public.news_reactions (
  post_id    uuid not null references public.news_posts (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  -- The set is fixed here and in src/wpbl/news/reactionTally.ts; a new kind is a migration.
  kind       text not null check (kind in ('like', 'love', 'fire', 'clap')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id, kind)
);
create index if not exists news_reactions_user on public.news_reactions (user_id);
alter table public.news_reactions enable row level security;

-- Counts for each post, and which of them the caller gave. Nothing for a post the caller cannot
-- read, so the function is no way around the preview gate.
create or replace function public.news_reaction_counts(p_post_ids uuid[])
returns table (post_id uuid, kind text, n integer, mine boolean)
language sql
stable
security definer
set search_path = public
as $$
  select r.post_id, r.kind, count(*)::integer, coalesce(bool_or(r.user_id = auth.uid()), false)
    from public.news_reactions r
    join public.news_posts p on p.id = r.post_id
   where r.post_id = any (p_post_ids)
     and p.status = 'published'
     and public.news_can_read()
   group by r.post_id, r.kind
$$;
revoke all on function public.news_reaction_counts(uuid[]) from public;
grant execute on function public.news_reaction_counts(uuid[]) to anon, authenticated;

-- One tap: adds the caller's reaction of that kind, or takes it back. Returns the post's counts
-- afterward, so the button shows the database's number rather than a guess.
create or replace function public.news_toggle_reaction(p_post_id uuid, p_kind text)
returns table (post_id uuid, kind text, n integer, mine boolean)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if auth.uid() is null then
    raise exception 'Sign in to react';
  end if;
  if not public.news_can_read() or not exists (
    select 1 from public.news_posts where id = p_post_id and status = 'published'
  ) then
    raise exception 'No such story';
  end if;

  delete from public.news_reactions r
   where r.post_id = p_post_id and r.user_id = auth.uid() and r.kind = p_kind;
  if not found then
    insert into public.news_reactions (post_id, user_id, kind) values (p_post_id, auth.uid(), p_kind);
  end if;

  return query select * from public.news_reaction_counts(array[p_post_id]);
end;
$$;
revoke all on function public.news_toggle_reaction(uuid, text) from public, anon;
grant execute on function public.news_toggle_reaction(uuid, text) to authenticated;
