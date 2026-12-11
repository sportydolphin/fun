-- wpbl_tracking_fills: the batter and pitcher for TrackMan pitches the league sent unnamed.
-- Created 2026-12-11. Applied by scripts/migrate.mjs.
--
-- Three 2026 postseason games (Sep 14, 16, 17) came from `/activity` with every pitch's batter,
-- pitcher and inning missing, so the boards counted none of their 825 pitches.
-- scripts/fill-wpbl-tracking-gaps.mjs works each pitch's at-bat out from the play log; this table
-- holds the answer.
--
-- WHY A TABLE AND A TRIGGER RATHER THAN EDITING `raw`. `wpbl_pitch_tracking` is a mirror of the
-- feed: wpbl-ingest upserts every row, `raw` included, whenever it re-reads a game, and the
-- nightly drift check re-reads games. An edit to `raw` lasts until then. The fill lives here, and
-- a BEFORE trigger lays it into `raw` on every write, so the generated `pitcher_id` and
-- `batter_id`, the views and every reader see it, and no writer has to know it exists.
--
-- THE FEED ALWAYS WINS. Only keys the feed left absent or null are filled, and `raw.filled_keys`
-- lists the ones that were, so the day the league sends names the fill stops applying by itself.
-- A row rewritten onto itself (`set raw = raw`) first drops the keys an earlier fill added, so
-- removing a fill and rewriting the row takes it back out.

create table if not exists public.wpbl_tracking_fills (
  activity_id   text primary key,
  game_id       uuid not null references public.wpbl_games(id) on delete cascade,
  play_sequence integer not null,   -- the play in wpbl_game_plays the pitch was matched to
  inning        integer,
  half          text,
  batter_id     text,               -- a feed id the player holds, as TrackMan's own rows carry
  batter_name   text,               -- "Last, First", as the feed writes it
  pitcher_id    text,
  pitcher_name  text,
  method        text not null,      -- how it was worked out; the script's is 'play-log'
  created_at    timestamptz not null default now()
);

create index if not exists wpbl_tracking_fills_game_idx on public.wpbl_tracking_fills (game_id);

-- Written only by the script, as the database owner. No policy: the browser reads the filled
-- rows through wpbl_pitch_tracking, never this.
alter table public.wpbl_tracking_fills enable row level security;

create or replace function public.wpbl_tracking_fill_raw() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  f public.wpbl_tracking_fills;
  fill jsonb;
  k text;
  v jsonb;
  filled text[] := '{}';
begin
  if new.raw is null then return new; end if;
  -- Take back whatever an earlier fill added, so the fill below starts from the feed's own row.
  if new.raw ? 'filled_keys' then
    new.raw := (new.raw - array(select jsonb_array_elements_text(new.raw->'filled_keys')))
               - 'filled_keys' - 'filled_from';
  end if;

  select * into f from public.wpbl_tracking_fills where activity_id = new.activity_id;
  if not found then return new; end if;

  fill := jsonb_strip_nulls(jsonb_build_object(
    'batter_id', f.batter_id, 'batter_name', f.batter_name,
    'pitcher_id', f.pitcher_id, 'pitcher_name', f.pitcher_name,
    'inning', f.inning, 'half', f.half));
  for k, v in select * from jsonb_each(fill) loop
    if new.raw->k is null or jsonb_typeof(new.raw->k) = 'null' then
      new.raw := jsonb_set(new.raw, array[k], v, true);
      filled := filled || k;
    end if;
  end loop;
  if array_length(filled, 1) > 0 then
    new.raw := new.raw || jsonb_build_object('filled_from', f.method, 'filled_keys', to_jsonb(filled));
  end if;
  return new;
end $$;

-- A trigger function cannot be called on its own, but say so rather than rely on it (CLAUDE.md:
-- a definer function in public is revoked or checks its caller).
revoke all on function public.wpbl_tracking_fill_raw() from public, anon, authenticated;

drop trigger if exists wpbl_tracking_fill_raw on public.wpbl_pitch_tracking;
create trigger wpbl_tracking_fill_raw
  before insert or update of raw on public.wpbl_pitch_tracking
  for each row execute function public.wpbl_tracking_fill_raw();
