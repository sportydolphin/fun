-- news writers keep their own byline
-- Created 2026-12-06. Applied by scripts/migrate.mjs.
--
-- A writer sets up and edits their own news_authors row from the desk, so granting the `writer`
-- role on /admin → Users is the whole of onboarding. news_save_post refuses an account with no
-- author row, since every story needs a byline. Definer and caller-checked: it only ever writes
-- the caller's own row, and only for a writer (or the owner).
create or replace function public.news_save_my_author(p_display_name text, p_bio text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.news_is_writer() then
    raise exception 'news_save_my_author: not a writer' using errcode = '42501';
  end if;
  insert into news_authors (user_id, display_name, bio)
  values (auth.uid(), trim(p_display_name), nullif(trim(coalesce(p_bio, '')), ''))
  on conflict (user_id) do update
    set display_name = excluded.display_name, bio = excluded.bio;
end;
$$;
revoke all on function public.news_save_my_author(text, text) from public, anon;
grant execute on function public.news_save_my_author(text, text) to authenticated;
