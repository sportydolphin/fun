-- /admin's Page speed card reports the search box (Dec 2, 2026).
--
-- Since this release a `web_vitals` event from a visit that used the search box carries the box's
-- slowest interaction (`box_inp`, input to next paint by the browser's Event Timing) and how many
-- took a frame or more (`box_slow`), and the page's INP names its element (`inp_target`, "search
-- box" when the box was the worst). The speed sweep times the box on CI's machine; this is what
-- readers' phones say. Times and counts only, never the text.
--
-- `box` holds, by device and over all of them, the visits that typed in the box, the p75 of their
-- slowest box interaction, the share at or under Google's 200ms line, and the share whose page INP
-- was the box. Everything else is unchanged from 20261011034520, the owner check first.

create or replace function public.admin_web_vitals(
  days_back int  default 30,
  tz        text default 'UTC'
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  zone      text := public.admin_safe_tz(tz);
  win_start timestamptz;
  result    jsonb;
  shifts    jsonb;
  box       jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_web_vitals: not authorized' using errcode = '42501';
  end if;

  days_back := least(greatest(coalesce(days_back, 30), 1), 365);
  win_start := (((now() at time zone zone)::date - (days_back - 1))::timestamp) at time zone zone;

  with v as (
    select
      props->>'device'  as device,
      props->>'section' as section,
      nullif(props->>'lcp',  '')::numeric as lcp,
      nullif(props->>'inp',  '')::numeric as inp,
      nullif(props->>'cls',  '')::numeric as cls,
      nullif(props->>'fcp',  '')::numeric as fcp,
      nullif(props->>'ttfb', '')::numeric as ttfb
    from public.events
    where event = 'web_vitals' and created_at >= win_start
  ),
  g as (
    select
      device, section,
      grouping(device) as all_devices, grouping(section) as all_sections,
      count(*) as loads,
      percentile_cont(0.75) within group (order by lcp)  as lcp_p75,
      percentile_cont(0.75) within group (order by inp)  as inp_p75,
      percentile_cont(0.75) within group (order by cls)  as cls_p75,
      percentile_cont(0.75) within group (order by fcp)  as fcp_p75,
      percentile_cont(0.75) within group (order by ttfb) as ttfb_p75,
      avg((lcp  <= 2500)::int) filter (where lcp  is not null) as lcp_good,
      avg((inp  <= 200)::int)  filter (where inp  is not null) as inp_good,
      avg((cls  <= 0.1)::int)  filter (where cls  is not null) as cls_good,
      avg((fcp  <= 1800)::int) filter (where fcp  is not null) as fcp_good,
      avg((ttfb <= 800)::int)  filter (where ttfb is not null) as ttfb_good
    from v
    group by grouping sets ((device, section), (device), ())
  )
  select jsonb_build_object('rows', coalesce(jsonb_agg(jsonb_build_object(
    'device',   case when all_devices  = 1 then null else coalesce(device,  '—') end,
    'section',  case when all_sections = 1 then null else coalesce(section, '—') end,
    'loads',    loads,
    'lcp_p75',  round(lcp_p75),  'inp_p75', round(inp_p75),  'cls_p75', round(cls_p75::numeric, 3),
    'fcp_p75',  round(fcp_p75),  'ttfb_p75', round(ttfb_p75),
    'lcp_good', round(lcp_good, 3), 'inp_good', round(inp_good, 3), 'cls_good', round(cls_good, 3),
    'fcp_good', round(fcp_good, 3), 'ttfb_good', round(ttfb_good, 3)
  ) order by all_devices desc, device, all_sections desc, section), '[]'::jsonb))
  into result
  from g;

  with s as (
    select
      coalesce(props->>'section', '—')   as section,
      coalesce(props->>'device',  '—')   as device,
      coalesce(props->>'cls_route', '—') as route,
      props->>'cls_target'               as target,
      props->>'cls_label'                as label,
      props->>'cls_state'                as state,
      nullif(props->>'cls', '')::numeric       as cls,
      nullif(props->>'cls_shift', '')::numeric as shift
    from public.events
    where event = 'web_vitals' and created_at >= win_start
      and nullif(props->>'cls', '')::numeric > 0.1
  ),
  ranked as (
    select section, device, route, target,
           mode() within group (order by label) as label,
           count(*) as loads,
           percentile_cont(0.5) within group (order by shift) as shift_p50,
           avg((state = 'complete')::int) as after_load
    from s
    where target is not null
    group by section, device, route, target
    order by count(*) desc, sum(cls) desc
    limit 12
  )
  select jsonb_build_object(
    'over',  (select count(*) from s),
    'named', (select count(*) from s where target is not null),
    'rows',  coalesce((select jsonb_agg(jsonb_build_object(
      'section', section, 'device', device, 'route', route, 'target', target, 'label', label,
      'loads', loads, 'shift_p50', round(shift_p50::numeric, 3), 'after_load', round(after_load, 3)
    ) order by loads desc) from ranked), '[]'::jsonb)
  ) into shifts;

  -- The search box (src/lib/webVitals.ts): the visits that typed in it, by device and over all of
  -- them. `box_inp` is each visit's slowest interaction in the box, so its p75 is read as INP is.
  -- `page_inp_box` is the share of those visits whose page INP was the box itself.
  with b as (
    select props->>'device' as device,
           nullif(props->>'box_inp', '')::numeric as box_inp,
           (props->>'inp_target') = 'search box' as page_inp_box
    from public.events
    where event = 'web_vitals' and created_at >= win_start and props ? 'box_inp'
  ),
  bg as (
    select device, grouping(device) as all_devices, count(*) as visits,
           percentile_cont(0.75) within group (order by box_inp) as inp_p75,
           avg((box_inp <= 200)::int) as good,
           avg(page_inp_box::int) as page_inp_box
    from b
    group by grouping sets ((device), ())
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'device', case when all_devices = 1 then null else coalesce(device, '—') end,
    'visits', visits, 'inp_p75', round(inp_p75), 'good', round(good, 3), 'page_inp_box', round(page_inp_box, 3)
  ) order by all_devices desc, device), '[]'::jsonb)
  into box
  from bg;

  return result || jsonb_build_object('shifts', shifts, 'box', box);
end;
$$;

revoke all    on function public.admin_web_vitals(int, text) from public;
grant execute on function public.admin_web_vitals(int, text) to authenticated;
