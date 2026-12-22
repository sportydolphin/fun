import { supabase } from '../../lib/supabase'
import { writeSeed } from '../seed'
import { rosterSpeller } from '../feedNames'
import { trustedExit, trustedSpin } from '../trackingReadings'
import { fetchWpblAllPlayers } from './players'
import { trackedSeasonsCurrent } from '../derive/trackedSeasonsVersion'
import type { TrackedSeasonRow } from '../derive/trackedSeasonRow'
import type { SeasonScope } from '../season'
import type { CatcherThrow, FieldedBall } from '../derive/trackedFielding'
import type { ReplayBall, ScorerNote } from '../derive/gameReplay'
import type { PlayRecord } from '../derive/playFielding'
import type { BetweenPitches } from '../liveField'
import type {
  WpblGamePitch, WpblTrackedGame, WpblTrackPitcher, WpblTrackBatter, WpblTrackHighlight, WpblTrackingBoardRows,
  WpblTrackPitchType, WpblPitchLink,
} from '../types'
import {
  safe, once, isList, seeded, isFreshSlow, keyedCache, emptyList, fetchAllPaged, numOrNull, readCurrent, type TableReader,
} from './core'

// TrackMan: which games carry it, the season board, one game's pitches and one pitcher's.
//
// SIZED FOR A TRACKED SEASON. 2026 had 766 rows from two games until Dec 8, 2026, then 10,849 from
// all 40; a tracked 2027 is about 380 events a game, some 20k rows. So nothing here reads wpbl_pitch_tracking whole: the list of tracked games
// and the board come from views that group it on the server (migration 20261208213618), each read
// one season at a time, and the two per-game and per-pitcher reads are filtered on indexed columns.

/**
 * The roster's spelling of a TrackMan name, the way the play log leaves api/plays.ts. TrackMan
 * writes "Saki, Emi"; a name the roster knows comes back as the roster writes it ("Emi Saiki"),
 * anything else exactly as the feed sent it. Every reader flips a name with `fmtFeedName`, which
 * leaves a name with no comma alone, so both shapes print right.
 */
async function trackSpeller(): Promise<(raw: string | null) => string | null> {
  const spell = rosterSpeller(await fetchWpblAllPlayers())
  return raw => {
    if (!raw) return raw
    const [last, first] = raw.split(',').map(s => s.trim())
    const flat = first ? `${first} ${last}` : raw
    const name = spell(flat)
    return name === flat ? raw : name
  }
}

/** A season, or null for every season the league has played. */
export type WpblTrackScope = number | null
const scopeKey = (season: WpblTrackScope) => (season == null ? 'all' : String(season))

// Just the distinct game ids that carry tracking, for Home's "new tracking batch" banner.
export let trackedGameIdsCache: { data: string[]; at: number } | null = null

export const seedTrackedIds = () => seeded<string[]>('trackedGameIds', trackedGameIdsCache, isList, data => { trackedGameIdsCache = { data, at: 0 } })

export function getCachedWpblTrackedGameIds(): string[] | null { seedTrackedIds(); return trackedGameIdsCache?.data ?? null }

const pitchLocsCache = keyedCache('pitchLocs', readWpblPitcherLocations, emptyList)

/** Every tracked pitch by one pitcher. Takes the feed ids as ONE comma-joined string rather
 *  than an array, because that string is the cache key and an array would be a new object on
 *  every render. PlayerDetail already holds exactly this string for the same reason. */
export const fetchWpblPitcherLocations = pitchLocsCache.fetch

export const getCachedWpblPitcherLocations = pitchLocsCache.get

// How many games carry TrackMan data, from the watcher's one-row snapshot
// (`wpbl_tracking_watch`, refreshed daily by scripts/watch-wpbl-tracking.mjs). One row and one
// integer, so the Stats tab can decide whether to offer the Tracked board BEFORE reading the board
// that would answer the same question. Null when the row has never been written, which callers
// should read as "unknown", not "none".
let trackedGamesCache: { data: number | null; at: number } | null = null

export function fetchWpblTrackedGameCount(): Promise<number | null> {
  if (isFreshSlow(trackedGamesCache)) return Promise.resolve(trackedGamesCache!.data)
  return once('trackedGameCount', async () => {
    const rows = await safe<{ tracked_game_count: number | null }[]>('fetchWpblTrackedGameCount', () =>
      supabase.from('wpbl_tracking_watch').select('tracked_game_count').limit(1), [])
    const data = rows.length > 0 ? rows[0].tracked_game_count ?? 0 : null
    trackedGamesCache = { data, at: Date.now() }
    return data
  })
}

// ─── The season board ─────────────────────────────────────────────────────────

// Four views, each one row per group rather than per pitch. On the 2026 rows they are 16 KB where
// the rows were 277 KB, and they grow with games and pitchers rather than with pitches.
const BOARD_GAMES = 'game_id,season,pitches,batted'
const BOARD_PITCHERS = 'game_id,season,pitcher_id,pitcher_name,pitches,velo_sum,velo_max,spins,spin_sum,spin_max,fastballs,fb_velo_sum'
const BOARD_BATTERS = 'game_id,season,batter_id,batter_name,balls,exit_sum,exit_max,hard,angles,angle_sum,' +
  'grounders,liners,flies,popups'
const BOARD_HIGHLIGHTS = 'activity_id,game_id,season,pitcher_id,pitcher_name,batter_id,batter_name,' +
  'release_speed,pitch_type,exit_speed,launch_angle,distance,hit_type,fair'

const boardCache = new Map<string, { data: WpblTrackingBoardRows; at: number }>()

export function getCachedWpblTrackingBoard(season: WpblTrackScope): WpblTrackingBoardRows | null {
  return boardCache.get(scopeKey(season))?.data ?? null
}

/** One view, every row of one season (or of every season), paged in a stable order. */
function readView<T>(label: string, view: string, select: string, order: string[], season: WpblTrackScope): Promise<T[]> {
  return fetchAllPaged<T>(label, (from, to) => {
    let q = supabase.from(view).select(select)
    if (season != null) q = q.eq('season', season)
    for (const col of order) q = q.order(col, { ascending: true, nullsFirst: false })
    return q.range(from, to) as unknown as PromiseLike<{ data: T[] | null; error: unknown }>
  })
}

/**
 * The TrackMan board for one season, or for every season (`null`). Grouped on the server and
 * decided here: `aggregateTracking` in tracking.ts attributes each group and drops the postseason,
 * and the surface still cuts what it is handed (`useWpblSeason`), which is free on rows that are
 * already one season.
 */
export function fetchWpblTrackingBoard(season: WpblTrackScope): Promise<WpblTrackingBoardRows> {
  const key = scopeKey(season)
  const held = boardCache.get(key)
  if (isFreshSlow(held ?? null)) return Promise.resolve(held!.data)
  return once(`trackingBoard:${key}`, async () => {
    const [games, pitchers, batters, highlights, spell] = await Promise.all([
      readView<Record<string, unknown>>('fetchWpblTrackingBoard', 'wpbl_tracked_games', BOARD_GAMES, ['game_id'], season),
      readView<Record<string, unknown>>('fetchWpblTrackingBoard', 'wpbl_tracking_pitchers', BOARD_PITCHERS,
        ['game_id', 'pitcher_id', 'pitcher_name'], season),
      readView<Record<string, unknown>>('fetchWpblTrackingBoard', 'wpbl_tracking_batters', BOARD_BATTERS,
        ['game_id', 'batter_id', 'batter_name'], season),
      readView<Record<string, unknown>>('fetchWpblTrackingBoard', 'wpbl_tracking_highlights', BOARD_HIGHLIGHTS,
        ['activity_id'], season),
      trackSpeller(),
    ])
    const str = (v: unknown) => (v == null ? null : String(v))
    const data: WpblTrackingBoardRows = {
      games: games.map((d): WpblTrackedGame => ({
        game_id: String(d.game_id), season: Number(d.season),
        pitches: numOrNull(d.pitches) ?? 0, batted: numOrNull(d.batted) ?? 0,
      })),
      pitchers: pitchers.map((d): WpblTrackPitcher => ({
        game_id: String(d.game_id), season: Number(d.season),
        pitcher_id: str(d.pitcher_id), pitcher_name: spell(str(d.pitcher_name)),
        pitches: numOrNull(d.pitches) ?? 0,
        velo_sum: numOrNull(d.velo_sum) ?? 0, velo_max: numOrNull(d.velo_max) ?? 0,
        spins: numOrNull(d.spins) ?? 0, spin_sum: numOrNull(d.spin_sum), spin_max: numOrNull(d.spin_max),
        fastballs: numOrNull(d.fastballs) ?? 0, fb_velo_sum: numOrNull(d.fb_velo_sum),
      })),
      batters: batters.map((d): WpblTrackBatter => ({
        game_id: String(d.game_id), season: Number(d.season),
        batter_id: str(d.batter_id), batter_name: spell(str(d.batter_name)),
        balls: numOrNull(d.balls) ?? 0, exit_sum: numOrNull(d.exit_sum) ?? 0, exit_max: numOrNull(d.exit_max) ?? 0,
        hard: numOrNull(d.hard) ?? 0, angles: numOrNull(d.angles) ?? 0, angle_sum: numOrNull(d.angle_sum) ?? 0,
        grounders: numOrNull(d.grounders) ?? 0, liners: numOrNull(d.liners) ?? 0,
        flies: numOrNull(d.flies) ?? 0, popups: numOrNull(d.popups) ?? 0,
      })),
      highlights: highlights.map((d): WpblTrackHighlight => ({
        activity_id: String(d.activity_id), game_id: String(d.game_id), season: Number(d.season),
        pitcher_id: str(d.pitcher_id), pitcher_name: spell(str(d.pitcher_name)),
        batter_id: str(d.batter_id), batter_name: spell(str(d.batter_name)),
        release_speed: numOrNull(d.release_speed), pitch_type: str(d.pitch_type),
        exit_speed: numOrNull(d.exit_speed), launch_angle: numOrNull(d.launch_angle),
        distance: numOrNull(d.distance), hit_type: str(d.hit_type), fair: d.fair !== false,
      })),
    }
    // Last-good: a transient empty must not clobber a board that drew.
    if (data.games.length > 0 || !held) boardCache.set(key, { data, at: Date.now() })
    return data
  })
}

// ─── The league's pitch types ─────────────────────────────────────────────────

const PITCH_TYPES_SELECT = 'game_id,season,pitcher_id,pitcher_name,pitch_type,pitches,velo_sum,spins,spin_sum,breaks,hbreak_sum'
const pitchTypesCache = new Map<string, { data: WpblTrackPitchType[]; at: number }>()

export function getCachedWpblTrackingPitchTypes(season: WpblTrackScope): WpblTrackPitchType[] | null {
  return pitchTypesCache.get(scopeKey(season))?.data ?? null
}

/** Every pitcher's pitch types for one season (`wpbl_tracking_pitch_types`), for the board's
 *  league table. Its own read rather than part of the board's, since only the pitching side of the
 *  Tracking board draws it and the player page reads the board too. */
export function fetchWpblTrackingPitchTypes(season: WpblTrackScope): Promise<WpblTrackPitchType[]> {
  const key = scopeKey(season)
  const held = pitchTypesCache.get(key)
  if (isFreshSlow(held ?? null)) return Promise.resolve(held!.data)
  return once(`trackingPitchTypes:${key}`, async () => {
    const [rows, spell] = await Promise.all([
      readView<Record<string, unknown>>('fetchWpblTrackingPitchTypes', 'wpbl_tracking_pitch_types', PITCH_TYPES_SELECT,
        ['game_id', 'pitcher_id', 'pitcher_name', 'pitch_type'], season),
      trackSpeller(),
    ])
    const str = (v: unknown) => (v == null ? null : String(v))
    const data = rows.map((d): WpblTrackPitchType => ({
      game_id: String(d.game_id), season: Number(d.season),
      pitcher_id: str(d.pitcher_id), pitcher_name: spell(str(d.pitcher_name)), pitch_type: String(d.pitch_type),
      pitches: numOrNull(d.pitches) ?? 0, velo_sum: numOrNull(d.velo_sum) ?? 0,
      spins: numOrNull(d.spins) ?? 0, spin_sum: numOrNull(d.spin_sum),
      breaks: numOrNull(d.breaks) ?? 0, hbreak_sum: numOrNull(d.hbreak_sum),
    }))
    if (data.length > 0 || !held) pitchTypesCache.set(key, { data, at: Date.now() })
    return data
  })
}

// ─── One batter's balls in play ───────────────────────────────────────────────

/** One fair ball a batter hit, from the radar. Fouls are not here (`fair` in
 *  wpbl_tracking_events), and the exit speed is the events view's, with the misreads out. */
export interface WpblContactBall {
  game_id: string
  season: number
  exit: number
  launch: number | null             // degrees
  distance: number | null           // feet
  spray: number | null              // degrees from center field, negative toward third base
}

async function readWpblBatterContact(idsKey: string): Promise<WpblContactBall[]> {
  const ids = idsKey ? idsKey.split(',') : []
  if (ids.length === 0) return []
  const rows = await fetchAllPaged<Record<string, unknown>>('fetchWpblBatterContact', (from, to) =>
    supabase.from('wpbl_tracking_events').select('activity_id,game_id,season,exit_speed,launch_angle,distance,spray_angle')
      .in('batter_id', ids).gt('exit_speed', 0).eq('fair', true)
      .order('activity_id', { ascending: true })
      .range(from, to) as unknown as
      PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>)
  return rows.map(d => ({
    game_id: String(d.game_id), season: Number(d.season), exit: numOrNull(d.exit_speed) ?? 0,
    launch: numOrNull(d.launch_angle), distance: numOrNull(d.distance), spray: numOrNull(d.spray_angle),
  }))
}

const contactCache = keyedCache('batterContact', readWpblBatterContact, emptyList)

/** Every fair ball one batter hit, under every feed id the player has held (the same comma-joined key as
 *  `fetchWpblPitcherLocations`, for the same reason). */
export const fetchWpblBatterContact = contactCache.fetch
export const getCachedWpblBatterContact = contactCache.get

/**
 * Just the distinct game ids that carry tracking, for Home's "new tracking batch" banner, which
 * reduces them to a set (`useNewTrackingBatch` in home/TrackingBanner.tsx). One row a game from
 * `wpbl_tracked_games`, where it used to page every tracking row's game_id: 20 requests at a
 * tracked season's 20k rows, for a set of about 60. Every season, since the banner asks only
 * whether any game is new, and a few hundred ids fit one page for years.
 */
export function fetchWpblTrackedGameIds(): Promise<string[]> {
  if (isFreshSlow(trackedGameIdsCache)) return Promise.resolve(trackedGameIdsCache!.data)
  return once('trackedGameIds', async () => {
    const rows = await fetchAllPaged<{ game_id: string }>('fetchWpblTrackedGameIds', (from, to) =>
      supabase.from('wpbl_tracked_games').select('game_id')
        .order('game_id', { ascending: true })
        .range(from, to) as unknown as
        PromiseLike<{ data: { game_id: string }[] | null; error: unknown }>)
    const ids = [...new Set(rows.map(r => String(r.game_id)))]
    // Last-good, like the board above: a transient empty must not clobber a good set.
    if (ids.length > 0) writeSeed('trackedGameIds', ids)
    if (ids.length > 0 || trackedGameIdsCache == null) trackedGameIdsCache = { data: ids, at: Date.now() }
    return ids
  })
}

// ─── One game, one pitcher ────────────────────────────────────────────────────

/** What Pitch Data and the play-by-play read: the columns they use and a few fields of the payload, never `raw` itself,
 *  which a live game would otherwise ship whole every few seconds. The launch angle is read only to
 *  test the exit speed (`trustedExit`). */
const GAME_PITCH_SELECT = 'activity_id,game_id,play_id,kind,sequence,occurred_at,release_speed,spin_rate_rpm,' +
  'pitch_type,pitcher_name:raw->>pitcher_name,batter_name:raw->>batter_name,exit_speed:raw->>exit_speed,' +
  'launch_angle:raw->>launch_angle_deg,distance:raw->>distance,side:raw->>plate_location_side,height:plate_location_height,' +
  // Its place in the play log, embedded through the link's key on activity_id: one row or none.
  'link:wpbl_pitch_links(play_sequence,pitch_index,code,match)'

/** The embedded link, which PostgREST sends as an object on a one-to-one key and as a list on an
 *  older server, so either is read. */
function readLink(v: unknown): WpblPitchLink | null {
  const r = (Array.isArray(v) ? v[0] : v) as Record<string, unknown> | null | undefined
  const seq = numOrNull(r?.play_sequence), at = numOrNull(r?.pitch_index)
  if (!r || seq == null || at == null || typeof r.code !== 'string') return null
  const match = r.match === 'exact' || r.match === 'nocall' || r.match === 'conflict' ? r.match : 'conflict'
  return { play_sequence: seq, pitch_index: at, code: r.code, match }
}

/** TrackMan pitch/hit tracking for one game (chronological), names spelled the roster's way, with
 *  the radar's misreads dropped the way the board's views drop them (trackingReadings.ts). */
export async function fetchWpblGameTracking(gameId: string): Promise<WpblGamePitch[]> {
  const [rows, spell] = await Promise.all([
    safe<Record<string, unknown>[]>('fetchWpblGameTracking', () =>
      supabase.from('wpbl_pitch_tracking').select(GAME_PITCH_SELECT).eq('game_id', gameId)
        .order('occurred_at', { ascending: true }) as unknown as
        PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>,
      []),
    trackSpeller(),
  ])
  const str = (v: unknown) => (v == null ? null : String(v))
  return rows.map(d => ({
    activity_id: String(d.activity_id), game_id: String(d.game_id), play_id: str(d.play_id),
    kind: str(d.kind), sequence: numOrNull(d.sequence), occurred_at: str(d.occurred_at),
    release_speed: numOrNull(d.release_speed), spin_rate_rpm: trustedSpin(numOrNull(d.spin_rate_rpm)),
    pitch_type: str(d.pitch_type), pitcher_name: spell(str(d.pitcher_name)),
    batter_name: spell(str(d.batter_name)),
    exit_speed: trustedExit(numOrNull(d.exit_speed), numOrNull(d.launch_angle)),
    launch_angle: numOrNull(d.launch_angle), distance: numOrNull(d.distance),
    side: numOrNull(d.side), height: numOrNull(d.height),
    link: readLink(d.link),
  }))
}

// One tracked pitch's plate location + label, for a pitcher's location map. Coordinates
// are in feet from the plate: `side` 0 = center (catcher's view, + toward the plot's
// right), `height` 0 = ground. Both are present for 100% of tracked pitches.
export interface WpblPitchLoc {
  game_id: string
  pitch_type: string | null
  release_speed: number | null
  side: number | null
  height: number | null
  spin: number | null               // trustedSpin: a doubled reading is null
  hbreak: number | null             // inches; + toward third base, so arm side for a right-hander
  vbreak: number | null             // inches, TOTAL break: gravity's drop is in it (see inducedBreak)
  extension: number | null          // feet in front of the rubber at release
  /** The batter's feed id, for the batter's own zone (zoneGeometry's `toZoneHeight`). */
  batter_feed_id: string | null
  /** Its play in the log (`wpbl_pitch_links`): the play's `sequence` in this game, and the pitch's
   *  1-based place in that play's `pitch_sequence`. Null for a pitch the linker could not place. */
  play_sequence: number | null
  pitch_index: number | null
}

// Every tracked pitch thrown by one pitcher. Empty for non-pitchers and for players the feed has
// no id for. `pitcher_id` is a column generated from the payload and indexed with `kind`, so this
// is an index scan however many seasons the table holds.
//
// Takes EVERY feed id the player has held, not just the current one. The tracking rows are
// keyed on the feed's player id, and the feed mints a new id per team, so reading only
// `api_id` would show a traded pitcher's work for their new team and silently nothing before
// it, which looks exactly like a pitcher who has not thrown much rather than like a bug.
// Paginated past PostgREST's 1000-row default so it holds up as the season fills in.
async function readWpblPitcherLocations(idsKey: string): Promise<WpblPitchLoc[]> {
  const ids = idsKey ? idsKey.split(',') : []
  if (ids.length === 0) return []
  const SELECT = 'game_id,batter_id,release_speed,pitch_type,spin_rate_rpm,side:raw->>plate_location_side,height:plate_location_height,' +
    'hbreak:raw->>horizontal_break,vbreak:vertical_break,extension,' +
    // Its place in the play log, for results by pitch type: one row or none on activity_id.
    'link:wpbl_pitch_links(play_sequence,pitch_index,code,match)'
  const rows = await fetchAllPaged<Record<string, unknown>>('fetchWpblPitcherLocations', (from, to) =>
    supabase.from('wpbl_pitch_tracking').select(SELECT)
      .eq('kind', 'pitch').in('pitcher_id', ids)
      // Deterministic order, or Postgres is free to hand the same row to two pages and skip
      // another (see the paging note in CLAUDE.md). activity_id is the table's natural key.
      .order('activity_id', { ascending: true })
      .range(from, to) as unknown as
      PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>)
  return rows.map(d => ({
    game_id: String(d.game_id),
    pitch_type: (d.pitch_type as string) ?? null,
    release_speed: numOrNull(d.release_speed),
    side: numOrNull(d.side),
    height: numOrNull(d.height),
    spin: trustedSpin(numOrNull(d.spin_rate_rpm)),
    hbreak: numOrNull(d.hbreak),
    vbreak: numOrNull(d.vbreak),
    extension: numOrNull(d.extension),
    batter_feed_id: d.batter_id == null ? null : String(d.batter_id),
    ...linkPlace(readLink(d.link)),
  }))
}

const linkPlace = (l: WpblPitchLink | null) =>
  ({ play_sequence: l?.play_sequence ?? null, pitch_index: l?.pitch_index ?? null })

// ─── The pitch explorer ───────────────────────────────────────────────────────

/** One tracked pitch as /wpbl/pitches reads it: the location card's fields, plus who threw it, who
 *  faced it and how hard it came off the bat, so the page can filter on either player and say what
 *  became of the ball. */
export interface WpblExplorerPitchRow extends WpblPitchLoc {
  activity_id: string
  /** The FEED's ids, which `api_ids` maps to players. A linked pitch's play names our own. */
  pitcher_feed_id: string | null
  /** trustedExit: a ball driven into the ground reads null. */
  exit_speed: number | null
  launch_angle: number | null
  /** When TrackMan saw it, ISO: the order pitches are stepped through in. */
  occurred_at: string | null
  /** The half-inning by TrackMan, for a pitch the linker could not place: whose pitcher it was. */
  half: 'top' | 'bottom' | null
  /** TrackMan called it `BallIntentional`: kept out of Zone% and Chase% (derive/discipline.ts). */
  intentional: boolean
}

/** Whose pitches a read is for: the ones a pitcher threw, the ones a batter saw, every pitch in
 *  the league (the baseline and a team's view, read only when one is asked for), or every pitch of
 *  the games named (one season's, for the Tracked board's discipline cards). */
export type WpblExplorerRole = 'pitcher' | 'batter' | 'league' | 'games'

// THE SAME INDEXED READ AS THE PLAYER CARD'S, on `pitcher_id` or `batter_id` (both generated from
// the payload and indexed), for every feed id each chosen player has held. A selection is a few
// players, so this is a few hundred rows to a couple of thousand; the page never asks for the whole
// table, which is what keeps "every pitcher at once" out of it.
const EXPLORER_SELECT = 'activity_id,game_id,pitcher_id,batter_id,release_speed,pitch_type,spin_rate_rpm,' +
  'side:raw->>plate_location_side,height:plate_location_height,hbreak:raw->>horizontal_break,vbreak:vertical_break,' +
  'extension,exit:raw->>exit_speed,la:raw->>launch_angle_deg,at:raw->>occurred_at,half:raw->>half,decision:raw->>strike_zone_decision,' +
  'link:wpbl_pitch_links(play_sequence,pitch_index,code,match)'

/** `key` is `<role>:<feed ids, comma-joined>`, the cache key, so one string names the read. */
async function readWpblExplorerPitches(key: string): Promise<WpblExplorerPitchRow[]> {
  const [role, idsKey = ''] = key.split(':')
  const ids = idsKey ? idsKey.split(',') : []
  const league = role === 'league'
  if (!league && (ids.length === 0 || (role !== 'pitcher' && role !== 'batter' && role !== 'games'))) return []
  // A season is read by its games, the way the umpire board's called pitches are: the table has no
  // season column, and "every pitch" grows by a season's worth each year while one season does not.
  const column = role === 'pitcher' ? 'pitcher_id' : role === 'batter' ? 'batter_id' : 'game_id'
  const rows = await fetchAllPaged<Record<string, unknown>>('fetchWpblExplorerPitches', (from, to) => {
    const q = supabase.from('wpbl_pitch_tracking').select(EXPLORER_SELECT).eq('kind', 'pitch')
    return (league ? q : q.in(column, ids))
      .order('activity_id', { ascending: true })
      .range(from, to) as unknown as
      PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>
  // EVERY PITCH IS ELEVEN PAGES (10,849 in Dec 2026), each joined to its link, and one after another
  // they kept a team's view on its skeleton for several seconds. Six at a time is two round trips.
  // A few players' pitches fit a page or two, where a speculative second request would be wasted.
  }, league || role === 'games' ? 6 : 1)
  const str = (v: unknown) => (v == null ? null : String(v))
  return rows.map(d => {
    const la = numOrNull(d.la)
    return {
      activity_id: String(d.activity_id),
      game_id: String(d.game_id),
      pitcher_feed_id: str(d.pitcher_id),
      batter_feed_id: str(d.batter_id),
      pitch_type: (d.pitch_type as string) ?? null,
      release_speed: numOrNull(d.release_speed),
      side: numOrNull(d.side),
      height: numOrNull(d.height),
      spin: trustedSpin(numOrNull(d.spin_rate_rpm)),
      hbreak: numOrNull(d.hbreak),
      vbreak: numOrNull(d.vbreak),
      extension: numOrNull(d.extension),
      exit_speed: trustedExit(numOrNull(d.exit), la),
      launch_angle: la,
      occurred_at: str(d.at),
      half: d.half === 'top' || d.half === 'bottom' ? d.half : null,
      intentional: d.decision === 'BallIntentional',
      ...linkPlace(readLink(d.link)),
    }
  })
}

const explorerCache = keyedCache('explorerPitches', readWpblExplorerPitches, emptyList)

/** Every tracked pitch thrown by (`pitcher`) or to (`batter`) the players whose feed ids are given. */
export const fetchWpblExplorerPitches = (role: WpblExplorerRole, feedIdsKey: string) =>
  explorerCache.fetch(`${role}:${feedIdsKey}`)
export const getCachedWpblExplorerPitches = (role: WpblExplorerRole, feedIdsKey: string) =>
  explorerCache.get(`${role}:${feedIdsKey}`)

/** Every tracked pitch of these games, keyed on the sorted ids so one season is one read however
 *  many surfaces ask. */
export const fetchWpblGamesPitches = (gameIds: readonly string[]) =>
  explorerCache.fetch(`games:${[...gameIds].sort().join(',')}`)
export const getCachedWpblGamesPitches = (gameIds: readonly string[]) =>
  explorerCache.get(`games:${[...gameIds].sort().join(',')}`)

/** Where a few tracked pitches sit in the play log (`wpbl_pitch_links`), by activity id: the game and
 *  the play's sequence. For the board's batted balls, whose outcome is the play's. A pitch the linker
 *  could not place is absent. */
export async function fetchWpblPitchPlaces(ids: readonly string[]): Promise<Map<string, { game_id: string; play_sequence: number }>> {
  const out = new Map<string, { game_id: string; play_sequence: number }>()
  if (ids.length === 0) return out
  const rows = await safe<Record<string, unknown>[]>('fetchWpblPitchPlaces', () =>
    supabase.from('wpbl_pitch_links').select('activity_id,game_id,play_sequence').in('activity_id', [...ids]) as unknown as
      PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>, [])
  for (const r of rows) {
    const seq = numOrNull(r.play_sequence)
    if (seq != null) out.set(String(r.activity_id), { game_id: String(r.game_id), play_sequence: seq })
  }
  return out
}

// ─── Every priced ball in play, for expected stats ────────────────────────────

/** A radar reading of a ball in play, tied to its play: the input to derive/expectedStats.ts. */
export interface WpblPricedBallRow { game_id: string; play_sequence: number; exit: number; launch: number }

async function readWpblPricedBalls(): Promise<WpblPricedBallRow[]> {
  // From the link (code P: the pitch the scorer wrote as put in play), embedding the events view's
  // reading, which already drops the radar's misread exit speeds and foul balls. Every season and
  // both kinds of game, since the model is fit to all of them (expectedStats.ts says why). About
  // 1,800 rows a season, 15 KB a page gzipped.
  const rows = await fetchAllPaged<Record<string, unknown>>('fetchWpblPricedBalls', (from, to) =>
    supabase.from('wpbl_pitch_links')
      .select('game_id,play_sequence,e:wpbl_tracking_events!inner(exit:exit_speed,launch:launch_angle)')
      .eq('code', 'P').eq('e.fair', true).gt('e.exit_speed', 0).not('e.launch_angle', 'is', null)
      .order('activity_id', { ascending: true })
      .range(from, to) as unknown as
      PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>)
  const out: WpblPricedBallRow[] = []
  for (const r of rows) {
    const e = (Array.isArray(r.e) ? r.e[0] : r.e) as Record<string, unknown> | null | undefined
    const exit = numOrNull(e?.exit), launch = numOrNull(e?.launch), seq = numOrNull(r.play_sequence)
    if (exit == null || launch == null || seq == null || exit <= 0) continue
    out.push({ game_id: String(r.game_id), play_sequence: seq, exit, launch })
  }
  return out
}

const pricedCache = keyedCache('pricedBalls', readWpblPricedBalls, emptyList)

/** Every tracked ball in play the league has, each with its play. */
export const fetchWpblPricedBalls = () => pricedCache.fetch('all')

// ─── The radar's fielding: balls with hang time, and the catchers' throws ────────

async function readWpblFieldedBalls(): Promise<FieldedBall[]> {
  // The balls the scorer wrote as put in play, with where each came down and how long it was up
  // (derive/trackedFielding.ts). Every season and both kinds of game: the catch model is fit to all
  // of them. Fair only, as the priced balls are; a foul caught for an out is fair here.
  const rows = await fetchAllPaged<Record<string, unknown>>('fetchWpblFieldedBalls', (from, to) =>
    supabase.from('wpbl_pitch_links')
      .select('game_id,play_sequence,e:wpbl_tracking_events!inner(spray:spray_angle,distance,hang:hang_time,launch:launch_angle)')
      .eq('code', 'P').eq('e.fair', true).gt('e.hang_time', 0).not('e.spray_angle', 'is', null)
      .not('e.distance', 'is', null).not('e.launch_angle', 'is', null)
      .order('activity_id', { ascending: true })
      .range(from, to) as unknown as
      PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>)
  const out: FieldedBall[] = []
  for (const r of rows) {
    const e = (Array.isArray(r.e) ? r.e[0] : r.e) as Record<string, unknown> | null | undefined
    const seq = numOrNull(r.play_sequence), spray = numOrNull(e?.spray), distance = numOrNull(e?.distance)
    const hang = numOrNull(e?.hang), launch = numOrNull(e?.launch)
    if (seq == null || spray == null || distance == null || hang == null || launch == null) continue
    out.push({ game_id: String(r.game_id), play_sequence: seq, spray, distance, hang, launch })
  }
  return out
}

/** One game's balls in play as the radar saw them, each on its play: what the replay draws. */
export async function fetchWpblGameBalls(gameId: string): Promise<ReplayBall[]> {
  const rows = await safe<Record<string, unknown>[]>('fetchWpblGameBalls', () =>
    supabase.from('wpbl_pitch_links')
      .select('play_sequence,e:wpbl_tracking_events!inner(spray:spray_angle,distance,hang:hang_time,launch:launch_angle,exit:exit_speed)')
      .eq('game_id', gameId).eq('code', 'P') as unknown as
      PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>, [])
  return rows.flatMap(r => {
    const e = (Array.isArray(r.e) ? r.e[0] : r.e) as Record<string, unknown> | null | undefined
    const seq = numOrNull(r.play_sequence)
    if (seq == null || !e) return []
    return [{
      play_sequence: seq, spray: numOrNull(e.spray), distance: numOrNull(e.distance), hang: numOrNull(e.hang),
      launch: numOrNull(e.launch), exit: numOrNull(e.exit),
    }]
  })
}

/** One game's plays as RetroWPBL scored them: who fielded each ball, the throws, and how it was hit. */
export function fetchWpblGameFielding(gameId: string): Promise<PlayRecord[]> {
  return safe<PlayRecord[]>('fetchWpblGameFielding', () =>
    supabase.from('wpbl_play_details').select('play_sequence:sequence,type:batted_ball,bunt,location,fielding')
      .eq('game_id', gameId) as unknown as PromiseLike<{ data: PlayRecord[] | null; error: unknown }>, [])
}

/** One game's throws, runners' plays and runners going, on their pitch, by plate appearance. Apart from
 *  `fetchWpblGameFielding`, which the public Game Center reads and has no use for these. */
export async function fetchWpblGameBetween(gameId: string): Promise<Map<number, BetweenPitches>> {
  const rows = await safe<{ sequence: number; between_pitches: BetweenPitches }[]>('fetchWpblGameBetween', () =>
    supabase.from('wpbl_play_details').select('sequence,between_pitches').eq('game_id', gameId).not('between_pitches', 'is', null) as unknown as
      PromiseLike<{ data: { sequence: number; between_pitches: BetweenPitches }[] | null; error: unknown }>, [])
  return new Map(rows.map(r => [r.sequence, r.between_pitches]))
}
/** RetroWPBL's remarks on one game's plays, word for word. Credit RetroWPBL on each one shown. */
export async function fetchWpblGameScorerNotes(gameId: string): Promise<ScorerNote[]> {
  const rows = await safe<{ scorer_notes: ScorerNote[] }[]>('fetchWpblGameScorerNotes', () =>
    supabase.from('wpbl_play_details').select('scorer_notes').eq('game_id', gameId).not('scorer_notes', 'is', null).order('sequence') as unknown as
      PromiseLike<{ data: { scorer_notes: ScorerNote[] }[] | null; error: unknown }>, [])
  return rows.flatMap(r => r.scorer_notes)
}
const fieldedCache = keyedCache('fieldedBalls', readWpblFieldedBalls, emptyList)
/** Every tracked ball in play with its landing and hang time, each with its play. */
export const fetchWpblFieldedBalls = () => fieldedCache.fetch('all')

async function readWpblCatcherThrows(): Promise<CatcherThrow[]> {
  // Every throw the radar timed from the plate, on the pitch it followed. About 160 a season.
  const rows = await fetchAllPaged<Record<string, unknown>>('fetchWpblCatcherThrows', (from, to) =>
    supabase.from('wpbl_pitch_links')
      .select('game_id,play_sequence,pitch_index,e:wpbl_tracking_events!inner(pop:pop_time,exchange:exchange_time)')
      .not('e.pop_time', 'is', null)
      .order('activity_id', { ascending: true })
      .range(from, to) as unknown as
      PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>)
  const out: CatcherThrow[] = []
  for (const r of rows) {
    const e = (Array.isArray(r.e) ? r.e[0] : r.e) as Record<string, unknown> | null | undefined
    const seq = numOrNull(r.play_sequence), idx = numOrNull(r.pitch_index)
    if (seq == null || idx == null) continue
    out.push({ game_id: String(r.game_id), play_sequence: seq, pitch_index: idx, pop: numOrNull(e?.pop), exchange: numOrNull(e?.exchange) })
  }
  return out
}
const throwsCache = keyedCache('catcherThrows', readWpblCatcherThrows, emptyList)
/** Every throw the radar timed from the plate, each with its pitch. */
export const fetchWpblCatcherThrows = () => throwsCache.fetch('all')

// ─── Called pitches, for the umpire board ─────────────────────────────────────

/** One ball or called strike the radar located, with who was batting. `code` is the scorer's letter
 *  at that place in the play (`wpbl_pitch_links`), so the call is the play log's, not TrackMan's. */
export interface WpblCalledPitch {
  game_id: string
  code: 'K' | 'B'
  /** The feed's batter id, which `api_ids` maps to a player. */
  batter_id: string | null
  side: number
  height: number
  /** The play and the 1-based place in its `pitch_sequence`, for the count and the batting team. */
  play_sequence: number
  pitch_index: number
}

async function readWpblCalledPitches(gamesKey: string): Promise<WpblCalledPitch[]> {
  const games = gamesKey ? gamesKey.split(',') : []
  if (games.length === 0) return []
  // From the link, which carries the call, embedding its pitch (many to one on activity_id).
  // The intentional ball is the umpire's by rule, not by zone, so it is left out here.
  const rows = await fetchAllPaged<Record<string, unknown>>('fetchWpblCalledPitches', (from, to) =>
    supabase.from('wpbl_pitch_links')
      .select('activity_id,game_id,play_sequence,pitch_index,code,t:wpbl_pitch_tracking(batter_id,side:raw->>plate_location_side,height:plate_location_height,decision:raw->>strike_zone_decision)')
      .in('game_id', games).in('code', ['K', 'B'])
      .order('activity_id', { ascending: true })
      .range(from, to) as unknown as
      PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>)
  const out: WpblCalledPitch[] = []
  for (const r of rows) {
    const t = (Array.isArray(r.t) ? r.t[0] : r.t) as Record<string, unknown> | null | undefined
    const side = numOrNull(t?.side), height = numOrNull(t?.height)
    if (!t || side == null || height == null || t.decision === 'BallIntentional') continue
    out.push({
      game_id: String(r.game_id), code: r.code === 'K' ? 'K' : 'B',
      batter_id: t.batter_id == null ? null : String(t.batter_id), side, height,
      play_sequence: Number(r.play_sequence), pitch_index: Number(r.pitch_index),
    })
  }
  return out
}

const calledCache = keyedCache('calledPitches', readWpblCalledPitches, emptyList)

/** Every located ball and called strike in these games. Keyed on the sorted, comma-joined game ids,
 *  so a season's read is one request set however many surfaces ask (board, game card, search). */
export const fetchWpblCalledPitches = (gameIds: readonly string[]) => calledCache.fetch([...gameIds].sort().join(','))
export const getCachedWpblCalledPitches = (gameIds: readonly string[]) => calledCache.get([...gameIds].sort().join(','))

// One player's tracked figures, percentiles and pitch-group splits, every season and slice, from
// `wpbl_tracked_seasons` (scripts/compute-wpbl-tracked-seasons.ts). A few rows by an index, in
// place of the season's pitches and play log. Shown only while `current`: the marker beside them
// says whether any input has changed since the job read it (the migration explains the marker).
export interface WpblTrackedSeasonsRead { rows: StoredTrackedRow[]; current: boolean }
type StoredTrackedRow = TrackedSeasonRow & { version: number; inputs_at: string }
const trackedSeasonsCache = keyedCache('trackedSeasons', readWpblTrackedSeasons, r => r.rows.length === 0)
function readWpblTrackedSeasons(playerId: string): Promise<WpblTrackedSeasonsRead> {
  return readCurrent(from => readWpblTrackedSeasonsFrom(from, playerId), r => r.current || r.rows.length === 0)
}
async function readWpblTrackedSeasonsFrom(from: TableReader, playerId: string): Promise<WpblTrackedSeasonsRead> {
  const [rows, marker] = await Promise.all([
    safe<StoredTrackedRow[]>('fetchWpblTrackedSeasons', () =>
      from('wpbl_tracked_seasons').select('season,scope,player_id,role,stats,splits,zones,version,inputs_at')
        .eq('player_id', playerId)
        .order('season', { ascending: true }).order('scope', { ascending: true }).order('role', { ascending: true }) as unknown as
        PromiseLike<{ data: StoredTrackedRow[] | null; error: unknown }>,
      []),
    safe<{ changed_at: string }[]>('fetchWpblTrackedInputs', () =>
      from('wpbl_tracked_inputs').select('changed_at').limit(1) as unknown as
        PromiseLike<{ data: { changed_at: string }[] | null; error: unknown }>,
      []),
  ])
  return { rows, current: trackedSeasonsCurrent(rows, marker[0]?.changed_at ?? null) }
}
export const fetchWpblTrackedSeasons = trackedSeasonsCache.fetch
export const getCachedWpblTrackedSeasons = trackedSeasonsCache.get

// Every player's tracked figures for one season and slice, for the Players table's Tracked view.
// About a hundred rows, paged anyway because the view means all of them. Without `splits`: the
// table draws none of them, and they are most of a row's size. Shown only while current, as the
// player page's are, so the table and the page a click away never disagree.
export interface WpblTrackedBoardRead { rows: TrackedSeasonRow[]; current: boolean }
type StoredBoardRow = TrackedSeasonRow & { version: number; inputs_at: string }
const trackedBoardCache = keyedCache('trackedBoard', readWpblTrackedBoard, r => r.rows.length === 0)
function readWpblTrackedBoard(key: string): Promise<WpblTrackedBoardRead> {
  return readCurrent(table => readWpblTrackedBoardFrom(table, key), r => r.current || r.rows.length === 0)
}
async function readWpblTrackedBoardFrom(table: TableReader, key: string): Promise<WpblTrackedBoardRead> {
  const [season, scope] = key.split(':')
  const [rows, marker] = await Promise.all([
    fetchAllPaged<StoredBoardRow>('fetchWpblTrackedBoard', (from, to) =>
      table('wpbl_tracked_seasons').select('season,scope,player_id,role,stats,version,inputs_at')
        .eq('season', Number(season)).eq('scope', scope)
        .order('role', { ascending: true }).order('player_id', { ascending: true })
        .range(from, to) as unknown as PromiseLike<{ data: StoredBoardRow[] | null; error: unknown }>),
    safe<{ changed_at: string }[]>('fetchWpblTrackedInputs', () =>
      table('wpbl_tracked_inputs').select('changed_at').limit(1) as unknown as
        PromiseLike<{ data: { changed_at: string }[] | null; error: unknown }>,
      []),
  ])
  return { rows, current: trackedSeasonsCurrent(rows, marker[0]?.changed_at ?? null) }
}
const boardKey = (season: number, scope: SeasonScope) => `${season}:${scope}`
export const fetchWpblTrackedBoard = (season: number, scope: SeasonScope) => trackedBoardCache.fetch(boardKey(season, scope))
export const getCachedWpblTrackedBoard = (season: number, scope: SeasonScope) => trackedBoardCache.get(boardKey(season, scope))

