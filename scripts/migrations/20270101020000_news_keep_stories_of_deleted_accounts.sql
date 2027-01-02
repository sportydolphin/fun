-- A writer can delete their account, and their published stories stay, without a byline.
--
-- news_posts.author_id was required and held its news_authors row in place, so the sign-in of anyone who
-- had written a story could not be deleted: the delete-account function cleared every other table and
-- then failed on the last step. Their drafts and stories in review go with the account (the function
-- deletes them first); a published one keeps its text and tags and loses its author.

alter table public.news_posts alter column author_id drop not null;
alter table public.news_posts drop constraint if exists news_posts_author_id_fkey;
alter table public.news_posts add constraint news_posts_author_id_fkey
  foreign key (author_id) references public.news_authors (user_id) on delete set null;

-- Same as before but for the comparison. `<>` against no author is null, which refused nobody: a story
-- with no author, once taken down, could have been deleted by any signed-in account.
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
  if not public.is_site_owner() and (auth.uid() is null or post.author_id is distinct from auth.uid()) then
    raise exception 'news_delete_post: not allowed' using errcode = '42501';
  end if;
  delete from news_posts where id = p_id;
end;
$$;
revoke all on function public.news_delete_post(uuid) from public, anon;
grant execute on function public.news_delete_post(uuid) to authenticated;
