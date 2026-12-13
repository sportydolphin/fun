-- The marker must move past whatever the job last read, whenever a write it did not see commits.
-- The first version set it to now() only `where changed_at < now()`. now() is when the WRITING
-- transaction began, so a long one (a drift repair) that began before a shorter one committed its own
-- mark would find the marker already ahead and skip it, then commit data the job never saw with
-- nothing hiding the rows.
--
-- Now each writing transaction moves the marker once, to the later of the clock and one microsecond
-- past the marker as it stands. The update waits on the row lock and then reads the latest committed
-- value, so the new mark is always past any the job could have read before this commit. The
-- transaction-local setting keeps a bulk write to one update of the marker, not one per row.
create or replace function public.wpbl_mark_tracked_inputs() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('wpbl.tracked_inputs_marked', true) = 'y' then
    return null;
  end if;
  perform set_config('wpbl.tracked_inputs_marked', 'y', true);
  update public.wpbl_tracked_inputs
    set changed_at = greatest(changed_at + interval '1 microsecond', clock_timestamp());
  return null;
end $$;
revoke all on function public.wpbl_mark_tracked_inputs() from public, anon, authenticated;
