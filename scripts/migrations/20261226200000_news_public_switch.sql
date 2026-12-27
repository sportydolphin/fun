-- WPBL NOW's launch switch (docs/NEWS_DESK.md, "Launch plan").
--
-- Everything a reader may see already goes through news_can_read(): published posts, their tags and
-- authors, reactions and comments. So one setting inside it is the whole launch, and turning it off
-- again closes the desk to the public at once. The Pages Function reads the same setting to tell a
-- hidden story from a wrong address (src/wpbl/newsEdge.ts).
--
-- Off here. Nothing in the app turns it on: launch does, on purpose.
alter table public.news_settings add column if not exists is_public boolean not null default false;

create or replace function public.news_can_read()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select is_public from public.news_settings), false)
      or public.is_site_owner()
      or exists (select 1 from public.user_roles
                  where user_id = auth.uid() and role in ('tester', 'writer'))
$$;
revoke all on function public.news_can_read() from public;
grant execute on function public.news_can_read() to anon, authenticated;

-- A story lives at /wpbl/news/<slug>, beside the desk at /wpbl/news/desk, so no story may be `desk`.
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
  if base = 'desk' then base := 'desk-story'; end if;
  candidate := base;
  while exists (select 1 from news_posts where slug = candidate and id <> coalesce(p_id, '00000000-0000-0000-0000-000000000000'::uuid)) loop
    n := n + 1;
    candidate := base || '-' || n;
  end loop;
  return candidate;
end;
$$;
revoke all on function public.news_slug_for(text, uuid) from public, anon, authenticated;
