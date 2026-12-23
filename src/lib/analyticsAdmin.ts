import { supabase } from './supabase'
import { sessionId } from './analytics'
import { EMPTY_MISS_DIGEST, type MissDigestData } from './searchMissDigest'

// Owner-only read side of the `events` table, for the /admin dashboard.
//
// Every number here comes from a `security definer` RPC (scripts/migrations/
// 20260816195705_add_admin_analytics_rpcs.sql), never from a table read. Two reasons, and
// both are load-bearing:
//
//   * `events` is RLS'd to the site owner, and several of the growth counts read tables
//     that are RLS'd to *own rows only* (push_subscriptions, user_preferences). Counting
//     those from the browser would return the owner's own devices and report a site with
//     one user.
//   * The RPC re-checks public.is_site_owner() itself, so the privacy boundary is one
//     server-side check rather than a client that promises not to ask.
//
// Every fetch degrades to an empty shape and a console warning rather than throwing, so a
// machine that hasn't run the migration renders an empty panel instead of a blank route.

export type LeagueFilter = 'all' | 'wpbl' | 'mlb'

export interface DayPoint  { date: string; events: number; browsers: number; users: number }
export interface WindowTotals {
  events: number; browsers: number; users: number; signed_in_browsers: number
}
export interface Overview {
  tz: string
  days_back: number
  league: LeagueFilter
  /** First event ever recorded: lets the UI admit a range reaches back before the data. */
  first_event: string | null
  series: DayPoint[]
  totals: WindowTotals
  prev: WindowTotals
  /** Fixed today / 7-day / 30-day browser counts, unaffected by the range chip. */
  active: { today: number; week: number; month: number }
}

export interface EventCount {
  event: string
  events: number; browsers: number; users: number
  prev_events: number; prev_browsers: number
}

export interface TabStat    { view: string; via: string; events: number; browsers: number }
// The Stats tab's own axes. `board` is "<source> <side>" ('season hitting', 'tracked
// pitching') or the bare 'draft', which sits on neither axis.
export interface StatsBoard  { board: string; mode: string; events: number; browsers: number }
export interface StatsVia    { via: string; events: number; browsers: number }
export interface StatsSort   { key: string; side: string; asc: boolean; events: number; browsers: number }
export interface StatsFilter { filter: string; on: boolean; events: number; browsers: number }
export interface StatsBoards { boards: StatsBoard[]; via: StatsVia[]; sorts: StatsSort[]; filters: StatsFilter[] }
// How readers reach the section's three destinations. `dest` is 'player' | 'team' | 'game';
// `from` is the surface it was opened from, or '—' for rows written before the prop existed.
export interface EntrySource { dest: string; from: string; events: number; browsers: number }
export interface GameTabStat { tab: string; via: string; status: string; events: number; browsers: number }
export interface EntryPoints { sources: EntrySource[]; game_tabs: GameTabStat[] }

// The header search. `empty` is the searches that matched nothing, and `missed` is what those
// readers actually typed: the only place any typed text is stored (see analytics.ts).
export interface SearchTotals { searched: number; searched_browsers: number; empty: number; picked: number; picked_browsers: number }
export interface SearchPick   { type: string; source: string; events: number; browsers: number }
export interface SearchMiss   { q: string; events: number; browsers: number }
export interface SearchStats  { totals: SearchTotals; picks: SearchPick[]; missed: SearchMiss[] }

// The search palette, both sections (admin_search_palette). Every open ends in one pick that left
// it (`picked`, examples excluded) or one `dismissed`, so the two are the open's outcomes.
export interface PaletteSection {
  section: string
  opened: number; opened_browsers: number
  picked: number; picked_browsers: number
  dismissed: number; dismissed_typed: number; dismissed_empty: number
  recents_cleared: number
}
export interface PaletteVia    { section: string; via: string; events: number; browsers: number }
export interface PalettePick   {
  section: string; kind: string; events: number; browsers: number; avg_rank: number | null; top: number; typed: number
  /** Picks of a row only the typo fallback found. Absent until 20261014194835 runs. */
  forgiving?: number
  /** Picks of a row that answered a question finished from what was typed. Absent until 20261129140000 runs. */
  completed?: number
}
export interface PaletteFinder { section: string; side: string; events: number; browsers: number; clubs: number; ignored: number }
/** Text the box offered nothing for. Absent until 20261014183000_add_palette_missed_queries.sql runs. */
export interface PaletteMiss   { section: string; q: string; events: number; browsers: number }
export interface PaletteStats {
  sections: PaletteSection[]
  via: PaletteVia[]
  picks: PalettePick[]
  finder: PaletteFinder[]
  missed?: PaletteMiss[]
  wpbl_questions: { events: number; browsers: number }
}

export interface TopPlayer  { player_id: string; name: string; team_id: string | null; opens: number; browsers: number }
export interface DiscordFunnel { impressions: number; shown: number; joined: number; dismissed: number }
export interface Growth {
  signups: Array<{ date: string; signups: number }>
  signups_window: number
  total_users: number; deleted_users: number
  push_users: number; push_devices: number
  notify_game_start: number; notify_picks: number; notify_wpbl_all: number
  game_reminder_users: number; game_reminder_rows: number
}

// The standalone pages (season recap, gallery, Scorigami, ...): what readers reach and use
// there. See admin_wpbl_page_usage. `browsers` is the lead number for all three lists.
export interface PageSection { page: string; section: string; events: number; browsers: number }
export interface PageOpen    { page: string; section: string; kind: string; events: number; browsers: number }
export interface PageControl { page: string; control: string; events: number; browsers: number }
export interface PageUsage   { sections: PageSection[]; opens: PageOpen[]; controls: PageControl[] }
export const EMPTY_PAGE_USAGE: PageUsage = { sections: [], opens: [], controls: [] }

// The MLB section: which Home cards are seen and used, how tabs are reached, where players and
// teams are opened from. See admin_mlb_usage. Card numbers are browsers on both sides.
export interface MlbCardUse { card: string; seen: number; used: number }
export interface MlbTabUse  { view: string; via: string; events: number; browsers: number }
export interface MlbOpenUse { kind: 'player' | 'team'; from: string; events: number; browsers: number }
export interface MlbUsage   { cards: MlbCardUse[]; tabs: MlbTabUse[]; opens: MlbOpenUse[] }
export const EMPTY_MLB_USAGE: MlbUsage = { cards: [], tabs: [], opens: [] }

/** Readable names for the MLB Home card ids TrackedCard sends. A report board reads as its id. */
export const MLB_CARD_LABELS: Record<string, string> = {
  scoreboard: 'Scoreboard', live_drama: 'Happening now', team_card: 'Your team',
  team_picker: 'Pick your team', followed_players: 'Your players', predictions: 'Predictions',
  standings: 'Standings snapshot', survivor: 'Streak Survivor', standouts: 'Single-game standout',
  roster_moves: 'Roster moves', milestones: 'Milestone watch', on_fire: 'On fire', ice_cold: 'Ice cold',
  bracket: 'Postseason bracket',
}
export function mlbCardLabel(card: string): string {
  if (MLB_CARD_LABELS[card]) return MLB_CARD_LABELS[card]
  return card.startsWith('report_') ? `Report: ${prettyId(card.slice('report_'.length))}` : prettyId(card)
}

// ─── the event catalog, as the dashboard reads it ─────────────────────────────
//
// WHY THIS EXISTS. The Events card listed every name in `events` ranked by volume: 52 of them in
// a week, headed by six impressions that fire on their own whenever Home draws, with retired
// names and zeros in the tail. The actions worth reading sat under all of it. This says, per
// name, what it is to a reader of /admin: a plain label, the area it belongs to, and whether it
// is something a person DID ('action'), something a surface fired on its own ('impression'), or
// a name nothing fires any more ('retired'). Impressions are read as the first half of a pair
// (HOME_FUNNELS below) rather than as counts, and retired names only in the raw list.
//
// A name missing here still shows, under "Other", with its raw spelling: a new event is visible
// the day it ships and gets a label when someone gets to it, rather than vanishing.

export type EventKind = 'action' | 'impression' | 'retired'
export interface EventInfo { label: string; group: string; kind: EventKind }

const A = (label: string, group: string): EventInfo => ({ label, group, kind: 'action' })
const I = (label: string, group: string): EventInfo => ({ label, group, kind: 'impression' })
const R = (label: string, group: string): EventInfo => ({ label, group, kind: 'retired' })

/** Area order on the card. */
export const EVENT_GROUPS = [
  'Games', 'Players & teams', 'Stats', 'Pages', 'Home', 'Search & sharing',
  'Reading & photos', 'Awards & picks', 'Accounts', 'MLB', 'Site health', 'Other',
] as const

export const EVENT_INFO: Record<string, EventInfo> = {
  game_center_opened:     A('Opened a game', 'Games'),
  wpbl_game_tab:          A('Game Center tab shown', 'Games'),
  wpbl_revisions_open:    A("Read a game's scoring changes", 'Games'),
  wpbl_game_calendar:     A('Added a game to a calendar', 'Games'),
  wpbl_game_reminder_on:  A('Turned a game reminder on', 'Games'),
  wpbl_game_reminder_off: A('Turned a game reminder off', 'Games'),
  wpbl_resign_alerts_on:  A('Turned roster move alerts on', 'Players & teams'),
  wpbl_resign_alerts_off: A('Turned roster move alerts off', 'Players & teams'),

  wpbl_player_opened:     A('Opened a player', 'Players & teams'),
  wpbl_team_opened:       A('Opened a team', 'Players & teams'),
  wpbl_player_role:       A('Switched hitting / pitching on a player', 'Players & teams'),
  wpbl_compare_opened:    A('Opened Compare', 'Players & teams'),
  wpbl_world_cup_opened:  A('Opened a World Cup row', 'Players & teams'),
  wpbl_compare_viewed:    A('Viewed a comparison', 'Players & teams'),

  wpbl_tab_viewed:        A('Switched tab', 'Stats'),
  wpbl_stats_board:       A('Stats board on screen', 'Stats'),
  wpbl_stats_sorted:      A('Sorted a stats column', 'Stats'),
  wpbl_stats_filtered:    A('Filtered stats', 'Stats'),
  wpbl_data_downloaded:   A('Downloaded a data file', 'Stats'),
  wpbl_stats_exported:    A('Exported a stats board', 'Stats'),

  wpbl_page_section_seen: A('Reached a section of a page', 'Pages'),
  wpbl_page_open:         A('Left a page for a game, player or team', 'Pages'),
  wpbl_page_control:      A('Used a control on a page', 'Pages'),

  wpbl_league_card_shown: I('League card shown', 'Home'),
  wpbl_league_card_open:  A('Opened the league card', 'Home'),
  wpbl_season_card_shown: I('Season card shown', 'Home'),
  wpbl_season_card_open:  A('Opened the season recap from Home', 'Home'),
  wpbl_bracket_shown:     I('Bracket shown', 'Home'),
  wpbl_bracket_series:    A('Opened a series from the bracket', 'Home'),
  wpbl_bracket_team:      A('Opened a team from the bracket', 'Home'),
  wpbl_compare_shown:     I('Compare card shown', 'Home'),
  wpbl_home_players_shown: I('Player card shown', 'Home'),
  wpbl_home_player_open:  A('Opened a player from a Home card', 'Home'),
  wpbl_home_card_link:    A('Opened a link on a Home season card', 'Home'),
  discord_shown:          I('Discord invite shown', 'Home'),
  discord_joined:         A('Joined the Discord', 'Home'),
  discord_dismissed:      A('Dismissed the Discord invite', 'Home'),
  new_badge_shown:        I('"New" dot shown', 'Home'),
  new_badge_clicked:      A('Opened something with a "new" dot', 'Home'),

  wpbl_searched:          A('Searched', 'Search & sharing'),
  wpbl_search_picked:     A('Picked a search result', 'Search & sharing'),
  command_palette_opened:    A('Opened the search', 'Search & sharing'),
  command_palette_picked:    A('Picked a row in the search', 'Search & sharing'),
  command_palette_dismissed: A('Closed the search without a pick', 'Search & sharing'),
  command_palette_recents_cleared: A('Cleared recent searches', 'Search & sharing'),
  command_palette_recent_removed: A('Removed one recent search', 'Search & sharing'),
  command_palette_link_copied: A('Copied a search result link', 'Search & sharing'),
  search_finder_picked:      A('Opened a typed stat question on Find', 'Search & sharing'),
  wpbl_share_copied:      A('Copied a share link', 'Search & sharing'),
  wpbl_share_opened:      A('Arrived from a share link', 'Search & sharing'),
  wpbl_image_shared:      A('Shared a percentiles image', 'Search & sharing'),

  wpbl_reading_shown:     I('Reading shown', 'Reading & photos'),
  wpbl_reading_archive:   A('Opened all posts', 'Reading & photos'),
  wpbl_article_opened:    A('Opened a post', 'Reading & photos'),
  wpbl_recap_opened:      A('Opened an outside game recap', 'Reading & photos'),
  wpbl_author_opened:     A("Opened the writer's site", 'Reading & photos'),
  wpbl_fan_photo_opened:  A('Opened a fan photo', 'Reading & photos'),
  wpbl_fan_photo_shared:  A('Shared a fan photo', 'Reading & photos'),
  wpbl_photo_tag_opened:    A('Opened photo tagging', 'Reading & photos'),
  wpbl_photo_tag_submitted: A('Named who is in a photo', 'Reading & photos'),
  wpbl_photo_tag_skipped:   A('Skipped a photo to tag', 'Reading & photos'),
  wpbl_photo_tag_reported:  A('Reported a photo', 'Reading & photos'),
  wpbl_photo_tag_finished:  A('Finished the photos to tag', 'Reading & photos'),
  wpbl_photo_opened:      A('Opened an archive photo', 'Reading & photos'),
  wpbl_photo_source:      A("Opened a photo's source", 'Reading & photos'),
  wpbl_highlight_played:  A('Played a highlight', 'Reading & photos'),
  wpbl_video_ended:       A('Watched a video to its end', 'Reading & photos'),
  wpbl_highlight_youtube: A('Opened a highlight on YouTube', 'Reading & photos'),
  wpbl_watch_shown:       I('Watch card shown', 'Reading & photos'),
  wpbl_watch_open:        A('Used the Watch card', 'Reading & photos'),

  wpbl_award_shown:       I('Fan awards shown', 'Awards & picks'),
  wpbl_award_open:        A('Opened fan awards', 'Awards & picks'),
  wpbl_award_vote:        A('Voted in fan awards', 'Awards & picks'),
  wpbl_pickem_shown:      I("Pick'em shown", 'Awards & picks'),
  wpbl_pickem_open:       A("Opened the pick'em", 'Awards & picks'),
  wpbl_pickem_cast:       A('Made a series pick', 'Awards & picks'),
  wpbl_pickem_clear:      A('Withdrew series picks', 'Awards & picks'),

  login:                  A('Signed in', 'Accounts'),
  signup:                 A('Created an account', 'Accounts'),

  prediction_made:        A('Made a prediction', 'MLB'),
  board_viewed:           A('Opened the predictions board', 'MLB'),
  mlb_tab_viewed:         A('Switched MLB tab', 'MLB'),
  mlb_player_opened:      A('Opened an MLB player', 'MLB'),
  mlb_team_opened:        A('Opened an MLB team', 'MLB'),
  mlb_stats_exported:     A('Exported the MLB stats board', 'MLB'),
  mlb_share_copied:       A('Copied an MLB link', 'MLB'),
  mlb_compare_opened:     A('Opened MLB Compare', 'MLB'),
  mlb_compare_viewed:     A('Viewed an MLB comparison', 'MLB'),
  mlb_share_opened:       A('Arrived from an MLB short link', 'MLB'),
  mlb_card_used:          A('Used an MLB Home card', 'MLB'),
  // Read per card, against mlb_card_used, by the "MLB: what gets used" card (admin_mlb_usage).
  mlb_card_seen:          I('MLB Home card seen', 'MLB'),

  // Not things anyone chose to do, but filed as actions so they surface in "What people do", which
  // is the card that is read. The area only appears when one of them has happened.
  app_error:              A('Saw an error screen', 'Site health'),
  app_updated:            A('Moved onto a new version of the site', 'Site health'),
  // One per page load, carrying timings rather than a choice. Read by the Page speed card through
  // admin_web_vitals, never as a count.
  web_vitals:             I('Page speed report', 'Site health'),
  // One per page load, carrying where it came from. Read by Sources and Today, never as a count.
  landed:                 I('Arrived on the site', 'Site health'),

  wpbl_reading_collapsed: R('Reading collapsed', 'Reading & photos'),
  wpbl_photos_shown:      R('Archive shown on Home', 'Reading & photos'),
  wpbl_photos_gallery:    R('Opened the archive gallery', 'Reading & photos'),
  wpbl_shelf_segment:     R('Switched Home shelf segment', 'Home'),
  wpbl_shelf_collapsed:   R('Collapsed Home shelf', 'Home'),
  wpbl_highlights_shown:  R('Highlights shown on Home', 'Home'),
  wpbl_seeding_shown:     R('Seeding race shown', 'Home'),
  wpbl_seeding_team:      R('Opened a team from the seeding race', 'Home'),
  wpbl_mvp_shown:         R('MVP race shown', 'Home'),
  wpbl_mvp_player:        R('Opened a player from the MVP race', 'Home'),
}

export function eventInfo(name: string): EventInfo {
  return EVENT_INFO[name] ?? { label: prettyEvent(name), group: 'Other', kind: 'action' }
}

export interface ActionRow { event: string; label: string; events: number; browsers: number; prev_browsers: number }
export interface ActionGroup { group: string; rows: ActionRow[]; browsers: number }

/**
 * The "What people do" card: every ACTION with any activity in the window, grouped by area and
 * ranked by browsers. Impressions and retired names are left out (they are in the raw list), and
 * so are zero rows, which the RPC returns for events that only fired in the previous window.
 */
export function groupActions(events: EventCount[]): ActionGroup[] {
  const by = new Map<string, ActionRow[]>()
  for (const e of events) {
    const info = eventInfo(e.event)
    if (info.kind !== 'action' || e.events === 0) continue
    const rows = by.get(info.group) ?? []
    rows.push({ event: e.event, label: info.label, events: e.events, browsers: e.browsers, prev_browsers: e.prev_browsers })
    by.set(info.group, rows)
  }
  return EVENT_GROUPS
    .filter(g => by.has(g))
    .map(g => {
      const rows = by.get(g)!.sort((a, b) => b.browsers - a.browsers || b.events - a.events)
      return { group: g, rows, browsers: Math.max(...rows.map(r => r.browsers)) }
    })
}

/**
 * Home's cards as "saw it, then used it", in browsers. Each impression is only half a number:
 * 820 browsers seeing the bracket means nothing until you know how many opened a series from it.
 * Browsers rather than events on both sides, because impressions fired once per MOUNT until
 * Sep 25, 2026, so their event counts are inflated for any window reaching back past it, while a
 * browser is a browser either way.
 *
 * `used` is the action that says the card worked, counted only for a browser that also saw the
 * card in the range, and only from the card itself where the event says where it came from
 * (`from`). Counted against every browser that fired it, the Compare card read 220% (11 of 5) on
 * Nov 12, 2026: all 11 opened Compare from a player page, the More menu or a matchup. The counting
 * is `admin_home_funnels`, which takes this list as its argument.
 */
export const HOME_FUNNELS: Array<{ label: string; seen: string; used: string[]; from?: string[]; verb: string }> = [
  { label: 'Fan awards',   seen: 'wpbl_award_shown',       used: ['wpbl_award_open'],                             verb: 'opened it' },
  { label: 'Bracket',      seen: 'wpbl_bracket_shown',     used: ['wpbl_bracket_series', 'wpbl_bracket_team'],    verb: 'opened a series or team' },
  { label: 'Season card',  seen: 'wpbl_season_card_shown', used: ['wpbl_season_card_open'],                       verb: 'opened the recap' },
  { label: 'League card',  seen: 'wpbl_league_card_shown', used: ['wpbl_league_card_open'],                       verb: 'opened it' },
  { label: 'Compare card', seen: 'wpbl_compare_shown',     used: ['wpbl_compare_opened'], from: ['home'],      verb: 'opened Compare' },
  { label: 'Player cards', seen: 'wpbl_home_players_shown', used: ['wpbl_home_player_open'],                     verb: 'opened a player' },
  { label: 'Latest post',  seen: 'wpbl_reading_shown',     used: ['wpbl_article_opened', 'wpbl_reading_archive'], verb: 'opened a post' },
  { label: 'Watch card',   seen: 'wpbl_watch_shown',       used: ['wpbl_watch_open'],                             verb: 'played a clip or opened Watch' },
  { label: 'Discord',      seen: 'discord_shown',          used: ['discord_joined'],                              verb: 'joined' },
]

export interface FunnelRow { label: string; verb: string; seen: number; used: number }
/** One funnel as `admin_home_funnels` counts it, keyed by its impression event. */
export interface HomeFunnelCount { seen: string; seen_browsers: number; used_browsers: number }

export function buildFunnels(counts: HomeFunnelCount[]): FunnelRow[] {
  const by = new Map(counts.map(c => [c.seen, c]))
  return HOME_FUNNELS
    .map(f => ({ label: f.label, verb: f.verb, seen: by.get(f.seen)?.seen_browsers ?? 0, used: by.get(f.seen)?.used_browsers ?? 0 }))
    .filter(r => r.seen > 0)
}

export function fetchHomeFunnels(days: number, tz: string, me: MeFilter = EVERYONE): Promise<HomeFunnelCount[]> {
  const funnels = HOME_FUNNELS.map(f => ({ seen: f.seen, used: f.used, ...(f.from ? { from: f.from } : {}) }))
  return callRpc('admin_home_funnels', { days_back: days, tz, funnels, ...me }, [])
}

/** Readable names for the page ids and the snake_case section / control ids the pages send. */
export const PAGE_LABELS: Record<string, string> = {
  season: 'Season recap', photos: 'Photos', scorigami: 'Scorigami', league: 'About the league',
  reading: 'Reading', watch: 'Watch', players: 'All players', standings: 'Standings tab',
}
export function prettyId(id: string): string {
  const s = id.replace(/_/g, ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

// ─── pure helpers (unit-tested; keep them free of supabase and React) ─────────

/**
 * Percent change from `prev` to `curr`, or null when there is nothing to compare against.
 *
 * Null rather than 0 or Infinity when `prev` is 0: "up ∞%" from a standing start is noise,
 * and "0%" would claim flat where the truth is unknown. The caller renders "new" instead.
 */
export function deltaPct(curr: number, prev: number): number | null {
  if (!prev) return null
  return ((curr - prev) / prev) * 100
}

/**
 * "+12%" / "−4%" / "×153" / "—". Rounds to whole percent; anything under 0.5% reads as flat.
 *
 * Past 10x growth the percent stops being readable: a surface instrumented mid-window has a
 * near-zero baseline, so `deltaPct` divides by it and the chip reads "+15207%", which is not
 * "up a lot" but "brand new" (the bracket card the day the fan-awards ballot got shared). A
 * multiple is honest and bounded where a five-digit percent is just noise the reader has been
 * told to ignore. Only positive deltas reach here: a loss floors at −100%.
 */
export function formatDelta(pct: number | null): string {
  if (pct == null) return '—'
  const r = Math.round(pct)
  if (r === 0) return '0%'
  if (r >= 1000) return `×${Math.round(1 + pct / 100)}`
  return `${r > 0 ? '+' : '−'}${Math.abs(r)}%`
}

/** Compact counts for tiles: 1234 → "1.2k". Below 1000 stays exact. */
export function formatCount(n: number): string {
  if (n < 1000) return String(n)
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return `${Math.round(n / 1000)}k`
}

/**
 * A share as a percent string, with the denominator guarded.
 *
 * One decimal below 10% because the interesting rates here (Discord joins ~8%, signed-in
 * share ~4%) all live down there, and rounding them to whole percent throws away the
 * movement you're watching for.
 */
export function formatShare(part: number, whole: number): string {
  if (!whole) return '—'
  const pct = (part / whole) * 100
  return pct < 10 ? `${pct.toFixed(1)}%` : `${Math.round(pct)}%`
}

/**
 * Trim leading all-zero days off a series.
 *
 * The events table starts 2026-08-05, so a 90-day range would otherwise render two and a
 * half months of flat line before the data begins, a chart that says "we were quiet"
 * where the truth is "we weren't measuring". Only *leading* zeros go: a zero day inside
 * the data is real and must stay (that's the whole reason the SQL gap-fills).
 */
export function trimLeadingEmpty<T extends { events: number }>(series: T[]): T[] {
  const first = series.findIndex(d => d.events > 0)
  return first <= 0 ? series : series.slice(first)
}

// The admin pages and their tests import it from here.
export { shortDate } from './format'

/** `wpbl_player_opened` → "Wpbl player opened", so the events table reads as prose. */
export function prettyEvent(name: string): string {
  const s = name.replace(/_/g, ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/**
 * Map a series onto an SVG polyline, given the drawing box.
 *
 * Returns the point list plus the peak, so the caller can label the y-axis with a real
 * number. A flat or empty series would divide by zero on the y scale: it pins to the
 * bottom of the box instead of producing NaN coordinates that silently erase the path.
 */
export function seriesPoints(
  values: number[],
  w: number, h: number, pad = 0,
): { points: string; max: number } {
  const max = Math.max(0, ...values)
  if (values.length === 0) return { points: '', max: 0 }
  const inner = h - pad * 2
  const step = values.length > 1 ? w / (values.length - 1) : 0
  const points = values
    .map((v, i) => {
      const x = values.length > 1 ? i * step : w / 2
      const y = pad + (max > 0 ? inner - (v / max) * inner : inner)
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
  return { points, max }
}

/** The browser's IANA zone, so the day buckets line up with the owner's own calendar. */
export function localTz(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

// ─── RPC wrappers ─────────────────────────────────────────────────────────────

const EMPTY_TOTALS: WindowTotals = { events: 0, browsers: 0, users: 0, signed_in_browsers: 0 }

export const EMPTY_OVERVIEW: Overview = {
  tz: 'UTC', days_back: 30, league: 'all', first_event: null,
  series: [], totals: EMPTY_TOTALS, prev: EMPTY_TOTALS,
  active: { today: 0, week: 0, month: 0 },
}

export const EMPTY_STATS_BOARDS: StatsBoards = { boards: [], via: [], sorts: [], filters: [] }

export const EMPTY_ENTRY_POINTS: EntryPoints = { sources: [], game_tabs: [] }

export const EMPTY_SEARCH: SearchStats = {
  totals: { searched: 0, searched_browsers: 0, empty: 0, picked: 0, picked_browsers: 0 },
  picks: [], missed: [],
}

export const EMPTY_PALETTE: PaletteStats = {
  sections: [], via: [], picks: [], finder: [], missed: [], wpbl_questions: { events: 0, browsers: 0 },
}

export const EMPTY_GROWTH: Growth = {
  signups: [], signups_window: 0, total_users: 0, deleted_users: 0,
  push_users: 0, push_devices: 0, notify_game_start: 0, notify_picks: 0,
  notify_wpbl_all: 0, game_reminder_users: 0, game_reminder_rows: 0,
}

/**
 * Whether the counts leave out the owner's own browsers: every browser ever signed in as the owner,
 * plus the ids sent here (this browser, which a signed-out tab would otherwise count). On by default
 * and remembered per browser, one choice for the whole of /admin. The owner was 14% of all events and
 * 40% of WPBL searches over the 30 days to Dec 22, 2026.
 */
export interface MeFilter { exclude_me: boolean; me_sessions: string[] }
const EVERYONE: MeFilter = { exclude_me: false, me_sessions: [] }
export const meFilter = (excludeMe: boolean): MeFilter =>
  excludeMe ? { exclude_me: true, me_sessions: [sessionId()] } : EVERYONE

// The Search tab's key from before the choice covered the whole page, so a saved one still holds.
const EXCLUDE_KEY = 'sdAdminSearchExcludeMe'
export function readExcludeMe(): boolean {
  try { return localStorage.getItem(EXCLUDE_KEY) !== '0' } catch { return true }
}
export function writeExcludeMe(v: boolean) {
  try { localStorage.setItem(EXCLUDE_KEY, v ? '1' : '0') } catch { /* private window: the default holds */ }
}

// One call shape for all seven. The RPCs return jsonb, so supabase hands back the parsed
// object directly and there's nothing to unwrap.
async function callRpc<T>(fn: string, args: Record<string, unknown>, fallback: T): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) {
    console.warn(`[analytics-admin] ${fn} failed:`, error.message)
    return fallback
  }
  return (data as T) ?? fallback
}

export function fetchOverview(days: number, tz: string, league: LeagueFilter, me: MeFilter = EVERYONE): Promise<Overview> {
  return callRpc('admin_analytics_overview', { days_back: days, tz, league, ...me }, EMPTY_OVERVIEW)
}

export function fetchEventCounts(days: number, tz: string, league: LeagueFilter, me: MeFilter = EVERYONE): Promise<EventCount[]> {
  return callRpc('admin_event_counts', { days_back: days, league, tz, ...me }, [])
}

export function fetchTabStats(days: number, tz: string, me: MeFilter = EVERYONE): Promise<TabStat[]> {
  return callRpc('admin_wpbl_tab_stats', { days_back: days, tz, ...me }, [])
}

export function fetchStatsBoards(days: number, tz: string, me: MeFilter = EVERYONE): Promise<StatsBoards> {
  return callRpc('admin_wpbl_stats_boards', { days_back: days, tz, ...me }, EMPTY_STATS_BOARDS)
}

export function fetchEntryPoints(days: number, tz: string, me: MeFilter = EVERYONE): Promise<EntryPoints> {
  return callRpc('admin_wpbl_entry_points', { days_back: days, tz, ...me }, EMPTY_ENTRY_POINTS)
}

export function fetchSearchStats(days: number, tz: string, me: MeFilter = EVERYONE, lim = 25): Promise<SearchStats> {
  return callRpc('admin_wpbl_search', { days_back: days, tz, lim, ...me }, EMPTY_SEARCH)
}

export function fetchPaletteStats(days: number, tz: string, me: MeFilter = EVERYONE): Promise<PaletteStats> {
  return callRpc('admin_search_palette', { days_back: days, tz, ...me }, EMPTY_PALETTE)
}

export function fetchTopPlayers(days: number, tz: string, me: MeFilter = EVERYONE, lim = 10): Promise<TopPlayer[]> {
  return callRpc('admin_top_players', { days_back: days, lim, tz, ...me }, [])
}

/**
 * NOT in `fetchAnalytics`. The Discord card was removed from /admin on Aug 25, 2026: the promo
 * it measured came off Home on Aug 19, so its impressions and dismissals are frozen while joins
 * keep accruing from the footer link, and the rates drift toward nonsense. Kept because the RPC
 * and the history behind it are still real and someone may want them once. Re-adding it to the
 * bundle puts a round trip back on every load of the page for a number that cannot move.
 * @public kept on purpose, for the reason above, so the dead-code check passes over it.
 */
export function fetchDiscordFunnel(days: number, tz: string): Promise<DiscordFunnel> {
  return callRpc('admin_discord_funnel', { days_back: days, tz },
    { impressions: 0, shown: 0, joined: 0, dismissed: 0 })
}

export function fetchPageUsage(days: number, tz: string, me: MeFilter = EVERYONE): Promise<PageUsage> {
  return callRpc('admin_wpbl_page_usage', { days_back: days, tz, ...me }, EMPTY_PAGE_USAGE)
}

export function fetchMlbUsage(days: number, tz: string, me: MeFilter = EVERYONE): Promise<MlbUsage> {
  return callRpc('admin_mlb_usage', { days_back: days, tz, ...me }, EMPTY_MLB_USAGE)
}

// ─── Page speed (admin_web_vitals) ─────────────────────────────────────────────
// Real readers' page loads, one `web_vitals` event each (src/lib/webVitals.ts). A null device or
// section is the rollup over all of them, computed server-side because percentiles do not add.

export type VitalKey = 'lcp' | 'inp' | 'cls' | 'fcp' | 'ttfb'
export interface WebVitalsRow {
  device: string | null
  section: string | null
  loads: number
  lcp_p75: number | null; inp_p75: number | null; cls_p75: number | null; fcp_p75: number | null; ttfb_p75: number | null
  lcp_good: number | null; inp_good: number | null; cls_good: number | null; fcp_good: number | null; ttfb_good: number | null
}
/** One element that was the largest layout shift of loads over CLS 0.1, on one route. `route` is
 *  where the reader was when it moved, not where they landed; `after_load` is the share of those
 *  shifts that came once the page had finished loading, which the layout sweep cannot see. */
export interface LayoutShiftRow {
  section: string; device: string; route: string; target: string; label: string | null
  loads: number; shift_p50: number | null; after_load: number | null
}
/** `over` counts every load past 0.1, `named` the ones that carry an element (none before
 *  Oct 11, 2026). */
export interface LayoutShifts { over: number; named: number; rows: LayoutShiftRow[] }
/** The visits that used the search box (Dec 2, 2026), by device and over all of them (`device`
 *  null): the p75 of each visit's slowest box interaction, the share at or under 200ms, and the
 *  share whose page INP was the box. */
export interface SearchBoxSpeedRow { device: string | null; visits: number; inp_p75: number | null; good: number | null; page_inp_box: number | null }
export interface WebVitals { rows: WebVitalsRow[]; shifts?: LayoutShifts; box?: SearchBoxSpeedRow[] }
export const EMPTY_WEB_VITALS: WebVitals = { rows: [] }

/** Google's own lines: at or under the first is "good", over the second is "poor". The same ones
 *  Search Console grades on, so this card and that report can be read side by side. */
export const VITAL_LINES: Record<VitalKey, [number, number]> = {
  lcp: [2500, 4000], inp: [200, 500], cls: [0.1, 0.25], fcp: [1800, 3000], ttfb: [800, 1800],
}
export type VitalRating = 'good' | 'needs work' | 'poor'
export function vitalRating(key: VitalKey, v: number | null): VitalRating | null {
  if (v == null) return null
  const [good, poor] = VITAL_LINES[key]
  return v <= good ? 'good' : v > poor ? 'poor' : 'needs work'
}
/** "2.4s", "180ms", "0.04". */
export function formatVital(key: VitalKey, v: number | null): string {
  if (v == null) return '—'
  if (key === 'cls') return v.toFixed(2)
  return v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}ms`
}

export function fetchWebVitals(days: number, tz: string, me: MeFilter = EVERYONE): Promise<WebVitals> {
  return callRpc('admin_web_vitals', { days_back: days, tz, ...me }, EMPTY_WEB_VITALS)
}

export function fetchGrowth(days: number, tz: string): Promise<Growth> {
  return callRpc('admin_growth', { days_back: days, tz }, EMPTY_GROWTH)
}

// ─── engaged: did something beyond arriving ───────────────────────────────────

/**
 * Events that fire because a page loaded, not because the reader chose anything. Each is an action
 * in EVENT_INFO (it is one on the cards that read it), but a browser whose only rows are these did
 * nothing: a comparison page drawing itself, a video page "playing" on arrival, the Stats tab's
 * first board, a game's first tab. `event:via` (or `event:from`) names one value of an event.
 * Over the 30 days to Nov 10, 2026 the first two alone were 300 browsers that never touched a thing.
 */
export const ARRIVALS = [
  'wpbl_compare_viewed', 'mlb_compare_viewed',
  'wpbl_highlight_played:link',
  'wpbl_stats_board:open', 'wpbl_stats_board:return', 'wpbl_stats_board:link',
  'wpbl_game_tab:open',
  'wpbl_share_opened', 'mlb_share_opened',
  'app_updated', 'app_error',
] as const

/**
 * Everything that does NOT make a browser engaged: every impression and retired name, plus the
 * arrivals above. Sent to admin_audience, admin_briefing and admin_traffic_sources, which also
 * treat any `*_shown` / `*_seen` name as passive (retired impressions are still in the rows).
 */
export const PASSIVE_EVENTS: string[] = [
  ...Object.entries(EVENT_INFO).filter(([, i]) => i.kind !== 'action').map(([n]) => n),
  ...ARRIVALS,
]

// ─── today ───────────────────────────────────────────────────────────────────

export interface LandingSource { ref: string | null; utm: string | null; app: boolean; browsers: number }
export interface Briefing {
  tz: string
  date: string | null
  browsers: number
  /** First seen today (since the 90-day history line). */
  new: number
  engaged: number
  events: number
  /** The last seven whole days, `from` to `to`, and the seven before them. */
  week: { from: string | null; to: string | null; browsers: number; prev: number }
  /** Browsers by this clock time on each of the last seven days, and their median. */
  pace: { median: number | null; days: number[] | null }
  errors: { today: number; today_browsers: number; last_message: string | null; build: string | null; on_build: number | null }
  sources: LandingSource[]
  /** First `landed` row: null until the deploy that records them. */
  sources_since: string | null
}
export const EMPTY_BRIEFING: Briefing = {
  tz: 'UTC', date: null, browsers: 0, new: 0, engaged: 0, events: 0,
  week: { from: null, to: null, browsers: 0, prev: 0 },
  pace: { median: null, days: null },
  errors: { today: 0, today_browsers: 0, last_message: null, build: null, on_build: null },
  sources: [], sources_since: null,
}

export function fetchBriefing(tz: string, build: string | null, me: MeFilter = EVERYONE): Promise<Briefing> {
  return callRpc('admin_briefing', { tz, passive: PASSIVE_EVENTS, build, ...me }, EMPTY_BRIEFING)
}

// ─── new, returning, engaged ─────────────────────────────────────────────────

export interface AudienceTotals { browsers: number; new: number; engaged: number }
export interface Cohort { week: string; new: number; back: number; engaged: number }
export interface Audience {
  tz: string
  /** The oldest raw row: "first seen" means first seen since this date. */
  history_from: string | null
  totals: AudienceTotals
  prev: AudienceTotals
  cohorts: Cohort[]
}
const EMPTY_AUDIENCE_TOTALS: AudienceTotals = { browsers: 0, new: 0, engaged: 0 }
export const EMPTY_AUDIENCE: Audience = {
  tz: 'UTC', history_from: null, totals: EMPTY_AUDIENCE_TOTALS, prev: EMPTY_AUDIENCE_TOTALS, cohorts: [],
}

export function fetchAudience(days: number, tz: string, league: LeagueFilter, me: MeFilter = EVERYONE): Promise<Audience> {
  return callRpc('admin_audience', { days_back: days, tz, league, passive: PASSIVE_EVENTS, ...me }, EMPTY_AUDIENCE)
}

// ─── where loads come from ───────────────────────────────────────────────────

export interface SourceRow { ref: string | null; utm: string | null; app: boolean; loads: number; browsers: number; new: number; engaged: number }
export interface RouteRow { route: string; loads: number; browsers: number; engaged: number }
export interface TrafficSources { since: string | null; sources: SourceRow[]; routes: RouteRow[] }
export const EMPTY_TRAFFIC_SOURCES: TrafficSources = { since: null, sources: [], routes: [] }

export function fetchTrafficSources(days: number, tz: string, me: MeFilter = EVERYONE): Promise<TrafficSources> {
  return callRpc('admin_traffic_sources', { days_back: days, tz, passive: PASSIVE_EVENTS, ...me }, EMPTY_TRAFFIC_SOURCES)
}

// Hosts (and Android app packages, which arrive as the host of `android-app://`), and utm_source
// values, by the name a person would give them. Matched on the host or any parent domain, so
// `l.instagram.com` and `google.co.uk` find theirs. Anything unlisted shows as itself.
const SOURCE_NAMES: Array<[RegExp, string]> = [
  // Google's own apps before Google: their packages end in `google.android.<app>`.
  [/^com\.google\.android\.gm$|^gmail$/, 'Gmail'],
  [/(^|\.)youtube\.com$|^youtu\.be$|^com\.google\.android\.youtube$|^youtube$/, 'YouTube'],
  [/(^|\.)google\.[a-z.]+$|^com\.google\.android\.googlequicksearchbox$|^google$/, 'Google'],
  [/(^|\.)bing\.com$|^bing$/, 'Bing'],
  [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo'],
  [/(^|\.)yahoo\.[a-z.]+$/, 'Yahoo'],
  [/(^|\.)ecosia\.org$/, 'Ecosia'],
  [/(^|\.)brave\.com$/, 'Brave Search'],
  [/^(t\.co|x\.com|twitter\.com|mobile\.twitter\.com|x|twitter)$/, 'X'],
  [/(^|\.)instagram\.com$|^com\.instagram\.android$|^(instagram|ig)$/, 'Instagram'],
  [/(^|\.)facebook\.com$|^com\.facebook\.katana$|^(facebook|fb)$/, 'Facebook'],
  [/(^|\.)threads\.(net|com)$|^threads$/, 'Threads'],
  [/(^|\.)reddit\.com$|^com\.reddit\.frontpage$|^reddit$/, 'Reddit'],
  [/(^|\.)bsky\.app$|^(bluesky|bsky)$/, 'Bluesky'],
  [/(^|\.)discord(app)?\.com$|^com\.discord$|^discord$/, 'Discord'],
  [/(^|\.)tiktok\.com$|^tiktok$/, 'TikTok'],
  [/(^|\.)linkedin\.com$|^lnkd\.in$|^linkedin$/, 'LinkedIn'],
  [/(^|\.)chatgpt\.com$|^chat\.openai\.com$|^chatgpt(\.com)?$/, 'ChatGPT'],
  [/(^|\.)perplexity\.ai$/, 'Perplexity'],
  [/(^|\.)claude\.ai$/, 'Claude'],
]
const knownSource = (s: string | null) => (s ? SOURCE_NAMES.find(([re]) => re.test(s))?.[1] ?? null : null)

/**
 * One `landed` row's source as a name. A tagged link (`utm_source`) outranks the referrer, since
 * it says which post it was; this site's own short links are `short`. No referrer is the installed
 * app when it opened as one, and "Direct" otherwise (typed, a bookmark, or a link that hides it).
 */
export function sourceLabel(ref: string | null, utm: string | null, app: boolean): string {
  if (utm === 'short') return 'Short links'
  if (utm) return knownSource(utm) ?? knownSource(ref) ?? utm
  if (ref === 'self') return SELF_SOURCE
  if (ref) return knownSource(ref) ?? ref
  return app ? 'Installed app' : 'Direct'
}

export interface SourceGroup { label: string; loads: number; browsers: number; new: number; engaged: number }

/**
 * Rows merged by name, busiest first. Browsers are SUMMED across the hosts under one name, so a
 * browser that came from google.com and google.ca in one window counts twice; across the hosts of
 * one engine that is rare enough to accept rather than send the names to the database.
 */
export function groupSources(rows: Array<LandingSource & Partial<SourceRow>>): SourceGroup[] {
  const m = new Map<string, SourceGroup>()
  for (const r of rows) {
    const label = sourceLabel(r.ref, r.utm, r.app)
    const g = m.get(label) ?? { label, loads: 0, browsers: 0, new: 0, engaged: 0 }
    g.loads += r.loads ?? 0; g.browsers += r.browsers; g.new += r.new ?? 0; g.engaged += r.engaged ?? 0
    m.set(label, g)
  }
  return [...m.values()].sort((a, b) => b.browsers - a.browsers || a.label.localeCompare(b.label))
}

// The label of a load that came from this site's own pages: a link opened in a new tab, or a reload.
export const SELF_SOURCE = 'This site'

/**
 * Whether the window before a range is wholly recorded. Raw rows go at 90 days, so the 90 days before
 * a 90-day range hold only the scraps on the edge, and the change against them read "×16" and "+721%"
 * on Dec 22, 2026. The first recorded day is itself partial, so the window has to start after it.
 */
export function previousRecorded(firstEvent: string | null, days: number, now = new Date()): boolean {
  if (!firstEvent) return true
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days * 2 - 1))
  return start.getTime() > new Date(`${firstEvent}T00:00:00`).getTime()
}

/**
 * The actions most visitors took, across every area. Leaves out the site's own housekeeping and any
 * event that can also fire on arrival (ARRIVALS): a count by name cannot tell the board a reader chose
 * from the one that was open when the page drew, and it led the list.
 */
export function topActions(events: EventCount[], n: number): ActionRow[] {
  return groupActions(events)
    .filter(g => g.group !== 'Site health')
    .flatMap(g => g.rows)
    .filter(r => !ARRIVALS.some(a => a.split(':')[0] === r.event))
    .sort((a, b) => b.browsers - a.browsers || b.events - a.events)
    .slice(0, n)
}

// ─── since launch ────────────────────────────────────────────────────────────

/** `events_daily`'s all-events rows: true distinct browsers per UTC day, back to the first event. */
export function fetchDailyTrend(league: LeagueFilter): Promise<DayPoint[]> {
  return callRpc('admin_daily_trend', { section: league }, [])
}

/** A trailing mean over `n` days, null until there are `n` to average. */
export function rollingMean(values: number[], n = 7): Array<number | null> {
  let sum = 0
  return values.map((v, i) => {
    sum += v
    if (i >= n) sum -= values[i - n]
    return i >= n - 1 ? sum / n : null
  })
}

export interface AnalyticsBundle {
  overview: Overview
  events: EventCount[]
  tabs: TabStat[]
  statsBoards: StatsBoards
  entryPoints: EntryPoints
  search: SearchStats
  palette: PaletteStats
  players: TopPlayer[]
  growth: Growth
  pages: PageUsage
  vitals: WebVitals
  mlb: MlbUsage
  audience: Audience
  sources: TrafficSources
  funnels: HomeFunnelCount[]
}

/**
 * Everything the dashboard needs, in one round of parallel calls.
 *
 * `Promise.all` is safe here precisely because each wrapper swallows its own error: one
 * unavailable RPC yields an empty section, not a rejected bundle that blanks the page.
 */
export function fetchAnalytics(
  days: number, league: LeagueFilter, tz = localTz(), me: MeFilter = EVERYONE,
): Promise<AnalyticsBundle> {
  return Promise.all([
    fetchOverview(days, tz, league, me),
    fetchEventCounts(days, tz, league, me),
    fetchTabStats(days, tz, me),
    fetchStatsBoards(days, tz, me),
    fetchEntryPoints(days, tz, me),
    fetchSearchStats(days, tz, me),
    fetchTopPlayers(days, tz, me),
    fetchGrowth(days, tz),
    fetchPageUsage(days, tz, me),
    fetchWebVitals(days, tz, me),
    fetchMlbUsage(days, tz, me),
    fetchPaletteStats(days, tz, me),
    fetchAudience(days, tz, league, me),
    fetchTrafficSources(days, tz, me),
    fetchHomeFunnels(days, tz, me),
  ]).then(([overview, events, tabs, statsBoards, entryPoints, search, players, growth, pages, vitals, mlb, palette, audience, sources, funnels]) => ({
    overview, events, tabs, statsBoards, entryPoints, search, players, growth, pages, vitals, mlb, palette, audience, sources, funnels,
  }))
}

// ─── The Search tab (admin_search_log) ────────────────────────────────────────
// What people search for and whether the box answered, as one call. One finished search is one
// open of the box ending in a pick that left it or a close after typing; an open closed with
// nothing typed is counted in `opened` and nowhere else.

export type SearchResult = 'picked' | 'closed' | 'nothing'
export type SearchSection = 'all' | 'wpbl' | 'mlb'

export interface SearchLogRow {
  at: string
  section: string
  result: SearchResult
  kind: string | null
  /** The picked row's label. Null on a close, and on picks before Nov 20, 2026 that were not a
   *  WPBL player or team. */
  title: string | null
  /** What was typed, kept only when the box offered nothing for it. */
  q: string | null
  player_id: string | null
  team_id: string | null
  typed: number | null
  rank: number | null
  shown: number | null
  top: boolean
  forgiving: boolean
  /** Answered a question finished from what was typed ("inh" read as "inherited runners"). */
  completed?: boolean
  /** A short hash of the browser id, enough to follow one reader down the list. */
  browser: string
  me: boolean
  /** The account that searched, or null when no single account is known for the browser. */
  user: string | null
  /** Searched signed out: `user` is the only account ever signed in on this browser. Absent until
   *  20261221180000 runs. */
  user_inferred?: boolean
}

/** `users` on each list is absent until 20261221180000 runs. */
export interface SearchLog {
  excluded_browsers: number
  totals: {
    opened: number; opened_browsers: number; searches: number; browsers: number
    picked: number; closed: number; nothing: number; top_row: number; forgiving: number
    /** Absent until 20261129140000 runs. */
    completed?: number
    /** Picks from the Related group. Absent until 20261202200231 runs. */
    related?: number
    avg_rank: number | null; avg_typed: number | null
  }
  daily: Array<{ day: string; picked: number; closed: number; nothing: number }>
  kinds: Array<{ section: string; kind: string; events: number; browsers: number; avg_rank: number | null; top: number }>
  players: Array<{ id: string; name: string; team_id: string | null; events: number; browsers: number; last_at: string; users?: string[] }>
  picks: Array<{ section: string; kind: string; title: string; events: number; browsers: number; last_at: string; users?: string[] }>
  missed: Array<{ section: string; q: string; events: number; browsers: number; last_at: string; users?: string[] }>
  recent: SearchLogRow[]
}

export const EMPTY_SEARCH_LOG: SearchLog = {
  excluded_browsers: 0,
  totals: { opened: 0, opened_browsers: 0, searches: 0, browsers: 0, picked: 0, closed: 0, nothing: 0, top_row: 0, forgiving: 0, avg_rank: null, avg_typed: null },
  daily: [], kinds: [], players: [], picks: [], missed: [], recent: [],
}

/** `meSessions` is this browser's own id: it is the owner's even on a visit that never signed in. */
export function fetchSearchLog(days: number, tz: string, excludeMe: boolean, section: SearchSection, meSessions: string[] = [], lim = 500): Promise<SearchLog> {
  return callRpc('admin_search_log', { days_back: days, tz, exclude_me: excludeMe, me_sessions: meSessions, lim, sect: section }, EMPTY_SEARCH_LOG)
}

/** The weekly misses digest (`admin_search_misses`): each week's text that found nothing, with the
 *  first week each phrasing ever missed. Grouped in the browser by `src/lib/searchMissDigest.ts`. */
export function fetchSearchMisses(weeks: number, tz: string, excludeMe: boolean, section: SearchSection, meSessions: string[] = []): Promise<MissDigestData> {
  return callRpc('admin_search_misses', { weeks_back: weeks, tz, exclude_me: excludeMe, me_sessions: meSessions, sect: section }, EMPTY_MISS_DIGEST)
}

/** What the palette's `kind` means, as the Search tab labels it. */
export const SEARCH_KIND_LABELS: Record<string, string> = {
  result: 'Player or team', recent: 'Recent', suggestion: 'Suggested', page: 'Page', finder: 'Find',
  leader: 'Ranking', team_rank: 'Team ranking', record: 'Record', first: 'First', compare: 'Compare',
  matchup: 'Matchup', game: 'Game', club_page: 'Team page', definition: 'Definition', action: 'Setting',
  other_section: 'Other section',
}

export const searchKindLabel = (k: string | null | undefined): string => (k && SEARCH_KIND_LABELS[k]) || (k ?? '—')

/** Answered over finished searches: a pick that left the box. */
export function answerRate(t: SearchLog['totals']): number | null {
  return t.searches > 0 ? t.picked / t.searches : null
}
