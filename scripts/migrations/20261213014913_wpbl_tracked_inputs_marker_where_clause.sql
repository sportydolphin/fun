-- The marker's update needs a WHERE clause. Supabase loads pg_safeupdate for API connections, which
-- refuses any UPDATE without one, and that includes an UPDATE run inside a trigger. The previous
-- version (20261212223715) dropped `where changed_at < now()` and left the update bare, so every
-- PostgREST write to the ten tables the trigger watches failed with "UPDATE requires a WHERE clause":
-- the run-environment job's upsert, the ingest and the owner's hand corrections. The session pooler
-- (the migration runner, the hand-run path) does not load safeupdate, which is why it passed there.
--
-- `where id` names the one row by its key (the table holds only id = true), so the update is the same.
-- Take it away and API writes to those tables fail again.
create or replace function public.wpbl_mark_tracked_inputs() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('wpbl.tracked_inputs_marked', true) = 'y' then
    return null;
  end if;
  perform set_config('wpbl.tracked_inputs_marked', 'y', true);
  update public.wpbl_tracked_inputs
    set changed_at = greatest(changed_at + interval '1 microsecond', clock_timestamp())
    where id;
  return null;
end $$;
revoke all on function public.wpbl_mark_tracked_inputs() from public, anon, authenticated;
