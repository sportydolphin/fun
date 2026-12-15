-- Shared notes on the scouting hub's players (docs/SCOUTING_HUB.md, "Notes"): any member writes a
-- note on a player, every member sees it with its author and time.
--
-- Same lock as every scout_* table: RLS on and no policy, and every read and write is a definer
-- function that calls scout_log first and answers a refusal with {"denied": true}. A note is a
-- member's opinion of a player, the most private thing the hub holds.
--
-- WHY A NOTE KEEPS THE ID IT WAS WRITTEN ON and the readers move it, as they move lines: a matcher's
-- answer can hide the person a note was written on (scout_all_people drops a matched omyu: player),
-- and can be taken back. Rewriting person_id on a match would lose where the note came from, so an
-- Undo could not send it back. Here a note on a matched player shows on the person they were
-- matched to, marked with the name it was written on, and goes back with an Undo.
--
-- WHY DELETES ARE SOFT: notes are shared, so one member removing what another wrote should leave a
-- trace for the owner. Only the author or the owner can delete; nobody can edit (delete and write
-- again), so what was read is what was written.

create table if not exists public.scout_notes (
  id bigint generated always as identity primary key,
  person_id text not null check (person_id ~ '^(wpbl|wbsc|omyu):'),
  body text not null check (btrim(body) <> '' and char_length(body) <= 2000),
  author_email text not null,
  author_name text not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by text
);
alter table public.scout_notes enable row level security;
create index if not exists scout_notes_person on public.scout_notes (person_id) where deleted_at is null;

-- One person's notes, newest first: those written on them and on anyone matched to them.
create or replace function public.scout_notes_of(p_id text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', n.id, 'body', n.body, 'created_at', n.created_at,
    'author', coalesce((select m.name from public.scout_members m where m.email = n.author_email), n.author_name),
    'can_delete', n.author_email = public.scout_caller_email() or public.is_site_owner(),
    'written_on', case when n.person_id <> p_id then (select sp.name from public.scout_people sp where sp.id = n.person_id) end
  ) order by n.created_at desc, n.id desc), '[]'::jsonb)
  from public.scout_notes n
  where n.deleted_at is null
    and (n.person_id = p_id or n.person_id in (select j.from_id from public.scout_matched() j where j.to_id = p_id))
$$;
revoke all on function public.scout_notes_of(text) from public, anon, authenticated;

-- One player's page, now with the notes. Still one call, so the log says which players were opened.
create or replace function public.scout_player(p_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.scout_log('player', p_id) then
    return jsonb_build_object('denied', true);
  end if;
  return jsonb_build_object(
    'person', (select to_jsonb(p) from public.scout_all_people() p where p.id = p_id),
    'lines', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'person_id', l.person_id, 'source', l.source, 'event_key', l.event_key, 'season', l.season,
        'event', l.event, 'team', l.team, 'level', l.level, 'url', l.url,
        'batting', public.scout_numbers(l.batting), 'pitching', public.scout_numbers(l.pitching)
      ) order by l.season desc, l.event), '[]'::jsonb)
      from public.scout_all_lines() l where l.person_id = p_id
    ),
    'notes', public.scout_notes_of(p_id)
  );
end
$$;
revoke all on function public.scout_player(text) from public;
grant execute on function public.scout_player(text) to anon, authenticated;

-- Write a note on a player the hub shows. Answers with the player's notes, so the page also shows
-- what others wrote meanwhile. A bad note comes back as {"error": ...}, never an exception, which
-- would roll back the log row.
create or replace function public.scout_note_add(p_person_id text, p_body text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_email text := public.scout_caller_email();
begin
  if not public.scout_log('note', p_person_id) then
    return jsonb_build_object('denied', true);
  end if;
  if v_body = '' then
    return jsonb_build_object('error', 'The note is empty.');
  end if;
  if char_length(v_body) > 2000 then
    return jsonb_build_object('error', 'Notes are 2,000 characters at most.');
  end if;
  -- Only a person the hub shows now: a matched player's id is gone from the list, and a note on it
  -- would land on the person they were matched to, which the writer did not pick.
  if not exists (select 1 from public.scout_all_people() p where p.id = p_person_id) then
    return jsonb_build_object('error', 'This player is gone from the hub. Reload the page.');
  end if;
  insert into public.scout_notes (person_id, body, author_email, author_name)
  values (p_person_id, v_body, coalesce(v_email, 'unknown'),
          coalesce((select m.name from public.scout_members m where m.email = v_email),
                   case when public.is_site_owner() then 'Owner' end, v_email, 'Unknown'));
  return jsonb_build_object('ok', true, 'notes', public.scout_notes_of(p_person_id));
end
$$;
revoke all on function public.scout_note_add(text, text) from public;
grant execute on function public.scout_note_add(text, text) to anon, authenticated;

-- Delete a note: its author or the owner. p_person_id is the player whose page is open, so the
-- answer is that page's notes.
create or replace function public.scout_note_delete(p_id bigint, p_person_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_author text;
begin
  if not public.scout_log('note-delete', left(p_id::text || ' on ' || coalesce(p_person_id, ''), 200)) then
    return jsonb_build_object('denied', true);
  end if;
  select author_email into v_author from public.scout_notes where id = p_id and deleted_at is null;
  if not found then
    return jsonb_build_object('error', 'This note is gone. Reload the page.');
  end if;
  if v_author is distinct from public.scout_caller_email() and not public.is_site_owner() then
    return jsonb_build_object('error', 'Only its author can delete a note.');
  end if;
  update public.scout_notes set deleted_at = now(), deleted_by = public.scout_caller_email() where id = p_id;
  return jsonb_build_object('ok', true, 'notes', public.scout_notes_of(p_person_id));
end
$$;
revoke all on function public.scout_note_delete(bigint, text) from public;
grant execute on function public.scout_note_delete(bigint, text) to anon, authenticated;
