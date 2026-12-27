// Row shapes for the WPBL section: mirror scripts/create_wpbl.sql. Unlike the MLB
// side (StatsAPI-shaped), these are our own Supabase tables, so the types are ours.

import type { WpblPlayerLinks } from './playerLinks'
import type { PlayDetails } from '../league/types'
import type { InternationalEvent } from '../intl/wbsc/international'

export type WpblGameStatus = 'scheduled' | 'live' | 'final'

export interface WpblTeam {
  id: string                 // short slug/abbr, e.g. 'BOS'
  city: string
  name: string               // nickname, 'Hunters'
  abbr: string
  color: string | null
  color_secondary: string | null
  logo_url: string | null
  sort_order: number
  api_id: string | null      // official-feed team id (reconciliation key)
  created_at: string
}

export interface WpblPlayer {
  /** Approved pages elsewhere, copied here from wpbl_player_links by a trigger. */
  links?: WpblPlayerLinks | null
  id: string
  team_id: string | null
  name: string
  position: string | null
  bats: string | null
  throws: string | null
  jersey_number: string | null
  age: number | null
  hometown: string | null
  status: string | null          // 'Signed' | 'Drafted'
  draft_round: number | null
  draft_pick: number | null
  bio: string | null
  /** From the community birthdays doc, or the BDay sheet where the doc is silent
   *  (scripts/ingest-wpbl-birthdays.mjs). Null for the dozen players neither one knows. */
  birth_date: string | null
  /** How much to trust birth_date. Settled: 'doc' (the doc gave a sourced date) and 'sheet'
   *  (the doc does not list them, the sheet agreed with itself). Unsettled, so good for a
   *  star sign and never for a greeting: 'doc-unsettled' (the doc lists them and says the
   *  date is not known) and 'sheet-conflict' (the sheet listed two dates and the zodiac grid
   *  was taken as the tiebreak). Null when there is no date at all. */
  birth_date_source: string | null
  /** Generated in the database from birth_date; null when the date is unknown. */
  zodiac_sign: string | null
  /** Listed height in inches, from scripts/wpbl-heights.json (scripts/set-wpbl-heights.mjs): the
   *  league's own height field is empty. Sizes the batter's strike zone and prints on the player
   *  page. Null for anyone not found; a zone then falls back to the league's typical height. */
  height_in?: number | null
  /** Where height_in came from: a URL or a named roster. */
  height_source?: string | null
  /** 'A' a team, federation or college roster; 'B' the Bullpen wiki alone; 'C' a news story. */
  height_grade?: 'A' | 'B' | 'C' | null
  active: boolean
  api_id: string | null          // official-feed player id (reconciliation key), the current one
  /** Every feed id this player has held. The feed mints a NEW one per team, so a traded
   *  player has more than one and anything keyed on the feed id (pitch tracking) needs all
   *  of them; `api_id` is whichever is current. */
  api_ids: string[]
  /** Game date of the most recent box score that placed her on `team_id`. The ingest only
   *  moves a player forward in time, so re-reading an old game cannot undo a trade. */
  team_as_of: string | null
  created_at: string
  /** Set on a draft pool addition (wpbl_draft_pool_additions), which has no row of its own here:
   *  the league named them for the 2027 draft before they played a WPBL game (src/wpbl/api/pool.ts). */
  pool?: WpblPoolFacts
}

/** What a draft pool addition's page has in place of a WPBL career. */
export interface WpblPoolFacts {
  /** IOC code, when known. */
  country: string | null
  /** The league's announcement. */
  source_url: string | null
  announced_on: string
  /** Their World Cups, as a WPBL player's come from wbsc_world_cup_lines; null when we hold none. */
  world_cup: InternationalEvent[] | null
  /** Their regional national-team events (Americas, Asia, Europe), from the scouting hub's lines;
   *  null when we hold none. */
  regional: InternationalEvent[] | null
}

export type WpblHalf = 'top' | 'bottom'

// One cell of the line score (runs in a given inning), as stored on the game row.
export interface WpblLineScoreEntry { inning: number; runs: number }

// Live game situation, mirrored verbatim from the official feed's boxscore `status`
// object and stored on the game row (wpbl_games.live_state) while a game is in progress.
// Null once the game is scheduled or final.
export interface WpblLiveState {
  complete: boolean
  inning: number
  half: string                // 'top' | 'bottom' | '' (when not in play)
  batting_team_id: string     // feed team id
  outs: number
  balls: number
  strikes: number
  batter_name: string
  pitcher_name: string
  first_base: string          // runner name, '' when empty
  second_base: string
  third_base: string
  bases_occupied: string[]
  bases_loaded: boolean
  away_runs: number
  home_runs: number
}

export interface WpblGame {
  id: string
  game_date: string          // 'YYYY-MM-DD'
  start_time: string | null
  home_team_id: string
  away_team_id: string
  venue: string | null
  status: WpblGameStatus
  home_score: number | null
  away_score: number | null
  innings: number | null
  notes: string | null
  created_at: string
  updated_at: string
  // ─── Official-feed mirror fields (added in add_wpbl_api_ingest.sql). Present once
  // the game has been ingested; older/manual rows may leave them null.
  api_game_id?: string | null
  season_id?: string | null
  game_type?: string | null
  status_detail?: string | null      // verbatim feed status ('Final - Weather Delay')
  counts_in_standings?: boolean | null
  home_hits?: number | null
  away_hits?: number | null
  home_errors?: number | null
  away_errors?: number | null
  home_lob?: number | null
  away_lob?: number | null
  home_line?: WpblLineScoreEntry[] | null
  away_line?: WpblLineScoreEntry[] | null
  live_state?: WpblLiveState | null   // feed situation while in progress; null otherwise
  source_updated_at?: string | null
  // ─── Live-situation columns (added in add_wpbl_live.sql). Present once the game
  // has been touched by the live scorer; the DB defaults them so they are never null.
  live_inning?: number
  live_half?: WpblHalf
  live_outs?: number
  live_balls?: number
  live_strikes?: number
  runner_first?: string | null       // player_id on 1st (null = empty)
  runner_second?: string | null
  runner_third?: string | null
  away_batting_order?: number         // next lineup slot due up for each side
  home_batting_order?: number
  away_pitcher_id?: string | null     // current pitcher for each side
  home_pitcher_id?: string | null
  last_play_at?: string | null
  // ─── NOT A COLUMN. Set by settleGame() in gameOver.ts at the read boundary, on a game the
  // league still calls live whose own state proves it is over. `status` on such a row reads
  // 'final' so that the fifty-odd places testing it do the right thing without knowing this
  // exists; this flag is how the two surfaces that SHOULD know (FeedDelayNote, and anything
  // deciding whether to publish a result outward) tell our call from the league's.
  //
  // It is therefore also absent from both column lists above, and that is not an oversight in
  // the partition they are supposed to form: there is nothing in the table to partition.
  final_by_rule?: boolean
}

// A mirror of one YouTube upload (see scripts/sync-wpbl-youtube.mjs and
// create_wpbl_videos.sql), from the league's channel or from WPBL from Day 1 (`channel_id`,
// see videoChannels.ts). `game_id` is set for a league highlight, a league full-game broadcast or
// a fan condensed game whose title parsed to a known game; null for Shorts, podcasts, features,
// press conferences, compilations, or an unmatched matchup.
export interface WpblVideo {
  video_id: string           // YouTube 11-char id (watch?v=…)
  channel_id: string
  title: string
  published_at: string       // ISO timestamp
  thumbnail_url: string | null
  // highlight / extended / full_game / press / podcast come from the league channel only, condensed
  // from the fan channel only; compilation and other from either.
  kind: 'highlight' | 'extended' | 'full_game' | 'press' | 'podcast' | 'condensed' | 'compilation' | 'other'
  game_id: string | null
  // A vertical YouTube Short. Null when the sync has not been able to tell (see probeIsShort),
  // which every surface reads as "not a Short": a landscape video in a 9:16 box is a worse
  // failure than a Short in a 16:9 one.
  is_short?: boolean | null
  // Where YouTube will play it (contentDetails.regionRestriction), as ISO country codes. At most
  // one is set; both null means everywhere, or not yet checked. Read through playableIn in
  // videoChannels.ts, never directly.
  region_allowed?: string[] | null
  region_blocked?: string[] | null
  // From the Data API (refreshVideoDetails in scripts/sync-wpbl-youtube.mjs). Null until the sync has
  // read it, and a surface draws nothing for a null rather than a zero.
  duration_seconds?: number | null
  view_count?: number | null
  away_hint?: string | null
  home_hint?: string | null
  game_date_hint?: string | null
}

/**
 * One move toward a team's next roster (wpbl_roster_moves), recorded by hand from /admin with the
 * link that announced it. `player_name` stands in only for someone not in wpbl_players yet.
 */
export interface WpblRosterMove {
  id: number
  season: number
  kind: 're-signed' | 'drafted' | 'signed' | 'released' | 'traded'
  player_id: string | null
  player_name: string | null
  /** The team the move is for; on a trade, the team that gets the player. */
  team_id: string
  /** A trade only: the team that gives up this row's player or pick. Null on every other kind (the
   *  table enforces both). */
  from_team_id: string | null
  /** A trade only: shared by every row of one trade (a player-for-player deal is two rows). */
  trade_id: string | null
  /** A traded pick only: the team the pick originally belonged to, which is not `from_team_id` once
   *  a team passes on a pick it acquired. Null on every other row (the table enforces it). */
  pick_team_id: string | null
  draft_round: number | null
  draft_pick: number | null
  announced_on: string
  source_url: string
}

/**
 * What one Short shows (wpbl_video_tags), matched from its title against play-by-play by
 * scripts/wpbl-clip-tags.mjs. `method` is how sure: 'play' pins the at-bat, 'game' the game only,
 * 'player' and 'team' no game at all. The play is (game_id, play_sequence), never a play uuid,
 * which the ingest regenerates on every pass.
 */
export interface WpblVideoTag {
  video_id: string
  game_id: string | null
  play_sequence: number | null
  inning: number | null
  half: 'top' | 'bottom' | string | null
  // The pinned play's event, copied onto the tag so a label needs no play-log read.
  event_type?: string | null
  team_id: string | null
  player_ids: string[]
  method: 'play' | 'game' | 'player' | 'team' | 'manual'
}

/**
 * One independent outlet's recap of one game, held as a LINK.
 *
 * This is Women's Baseball write one per WPBL game and gave us permission to link to them
 * (docs/RECAPS.md). Four fields, and the absence of a fifth is the point: there is nowhere here
 * to put their prose, because the table it mirrors has no column for it. A headline, their own
 * title image, the date and the link is what a link looks like.
 */
export interface WpblGameRecap {
  game_id: string
  url: string
  title: string
  /** Their title image, absolute, on their CDN. Rendered straight into an <img src> so the
   *  bytes stay theirs; pass it through `recapThumb` for the size actually drawn. */
  cover_url: string | null
  published_at: string       // ISO timestamp
  /** Which rule in `matchRecaps` placed this on this game. Diagnostic, never rendered. */
  matched_by: string
}

/**
 * One row of the league's own WEBSITE calendar (`wpbl_site_games`), which is a different
 * publication from the stats feed the rest of this file describes.
 *
 * It exists for the games the stats feed does not have yet: that feed needs two teams before
 * it will carry a row, so it holds nothing for a postseason fixture whose teams are not
 * settled, while the website lists every game, its first-pitch time, its tickets, and for the
 * semifinals which team bats last. Mirrored by `scripts/sync-wpbl-site-calendar.mjs`.
 *
 * NOT A SECOND OPINION on anything the stats feed carries. Scores and box scores are the
 * feed's; a row here is only consulted for a fixture the feed has never published, and stops
 * being consulted the day it does.
 */
export interface WpblSiteGame {
  /** The calendar's own event id (a WordPress post id), so a game that moves date keeps its
   *  row instead of arriving as a duplicate. */
  event_id: number
  /** Central calendar date and Central wall clock, the same two shapes `WpblGame` uses. */
  game_date: string
  start_time: string
  title: string
  status: string
  /** Our own team ids, which are exactly the abbreviations the site publishes. Null while the
   *  league has not named the teams, which is every championship game until the semifinals
   *  finish. */
  home_team_id: string | null
  away_team_id: string | null
  home_score: number | null
  away_score: number | null
  /** Parsed from the event slug, and null for a regular-season game or a slug the parser did
   *  not recognize. The only field that says which series a postseason row belongs to. */
  round: 'semifinal' | 'championship' | null
  series_key: 'A' | 'B' | null
  game_number: number | null
  /** The league's own page for the game, and where it sells tickets to it. Nothing renders
   *  these yet; they are mirrored because the row is cheaper to store whole than to re-fetch. */
  url: string | null
  ticket_url: string | null
}

/** One post from the WPBL reading feed: a mirror of an independent writer's Substack
 *  (scripts/sync-wpbl-substack.ts). Deliberately carries no body text. The feed publishes
 *  the full article, and we store a headline, a dek and a link so every surface sends the
 *  reader to the writer's post rather than standing in for it. */
export interface WpblArticle {
  post_id: number            // Substack's stable numeric post id
  /** Which publication: a key of SOURCES in derive/articles.ts, which is where the credit on
   *  every card comes from. */
  source: string
  slug: string
  url: string                // what every card opens, in a new tab
  title: string
  subtitle: string | null    // her dek
  cover_url: string | null
  published_at: string       // ISO timestamp
  word_count: number | null  // with video_count, drives the "N min read" label
  /** Baseball clips embedded in the post. Null means "not counted", not "none": only posts
   *  still inside the RSS window have a body for the sync to count embeds in. */
  video_count: number | null
  /** Stored for the sync's own filter, and deliberately not read by the browser (see
   *  fetchWpblArticles), so absent on every row the app holds. */
  tags?: string[]
  game_id: string | null     // the game this post recaps, when all the signals agreed
  team_ids: string[]         // clubs the post is ABOUT, not merely mentions
  player_ids: string[]       // rostered players named by full name
}

/** One photograph from the Wikimedia Commons mirror (scripts/sync-wpbl-commons.mjs): the
 *  archive gallery, which is the only WPBL surface that still has something to show once the
 *  league's feed stops.
 *
 *  Only approved rows ever reach the client, enforced in RLS rather than in the query, so a
 *  future caller cannot forget the filter and publish the unreviewed backlog.
 *
 *  Every string here is PLAIN TEXT. Commons serves the description and attribution as HTML
 *  written by whoever uploaded the file, and the sync strips it: nothing on this type may be
 *  rendered as markup. */
export interface WpblPhoto {
  page_id: number            // Commons' stable numeric page id
  title: string              // "File:…", as Commons names it
  description: string | null // Commons' own description, often archive boilerplate
  caption: string | null     // a curator's replacement, shown instead when set
  file_url: string           // 1280px render, for the lightbox
  thumb_url: string          // 500px render, for cards
  width: number | null       // the ORIGINAL's dimensions, for aspect ratio
  height: number | null
  description_url: string    // the Commons file page; the licenses require pointing at it
  artist: string | null      // who took it, where Commons knows
  license_short: string      // "Public domain", "CC BY-SA 4.0"
  license_url: string | null
  date_original: string | null // verbatim from Commons, and unreliable. See the migration
  sort_order: number | null
}

/** A fan-submitted photograph of the current league, tagged by who is in it. This is NOT
 *  WpblPhoto: that is the Commons history gallery. See docs/FAN_PHOTOS.md.
 *
 *  Only approved rows reach the client, enforced in RLS, not in the query, exactly like
 *  WpblPhoto: a caller cannot forget the filter and publish the unreviewed backlog. Every
 *  string is PLAIN TEXT and nothing here is ever rendered as markup.
 *
 *  No team field: a photo's team comes from `game_id`'s box score or from `taken_on`, never
 *  from a subject's current `team_id`, which means "now" and not "then". The contributor's
 *  contact and permission record live in the owner-only wpbl_photo_contributors table; only
 *  the public `credit` is denormalized here, so the browser never reads that table. */
export interface WpblFanPhoto {
  id: string
  card_url: string           // the card render
  full_url: string           // the lightbox render
  width: number | null       // the PUBLISHED render's dimensions, for aspect ratio
  height: number | null
  caption: string | null
  credit: string | null      // denormalized from the contributor
  taken_on: string | null    // curated; EXIF seeds it and does not settle it
  game_id: string | null     // set when the photo is from a known game; drives Game Center
  sort_order: number | null
  category_key: string | null // null is an ordinary fan photograph; see WpblPhotoCategory
  /** Published. Readers only ever receive approved rows (RLS); the owner receives everything, so
   *  the public surfaces check this to show the owner what the audience sees. */
  approved?: boolean
}

/** A gallery category for photos that are not OF someone (a fan's sign, the ballpark), so they
 *  need not pretend to have subjects. One per photo; a photo with none is an ordinary fan photo. */
export interface WpblPhotoCategory {
  key: string
  name: string
  blurb: string | null
  sort_order: number | null
}

/** A non-player subject: a manager, coach, broadcaster, staff member, umpire or mascot
 *  (Gladys the Goose). `key` follows the `mgr:<slug>` convention from awards.ts. `kind`
 *  deliberately has no "place": every tag names a person or a character. */
export interface WpblPhotoFigure {
  key: string
  name: string
  kind: 'mascot' | 'manager' | 'coach' | 'broadcaster' | 'staff' | 'umpire'
  blurb: string | null
  team_id: string | null
}

/** One tag: exactly one of player_id / figure_key / team_id is set (a check constraint enforces
 *  it). A team tag is a team photo, the whole side at once. A tag is public only when its photo
 *  is, gated in RLS on the parent row. */
export interface WpblPhotoSubject {
  id: string
  photo_id: string
  player_id: string | null
  figure_key: string | null
  team_id: string | null
}

/** A photographer and the record that they granted permission. Owner-only: this table has no
 *  public policy at all, so it never reaches a reader; only the denormalized `credit` on the
 *  photo row is public. */
export interface WpblPhotoContributor {
  id: string
  display_name: string
  contact: string | null
  permission_granted_on: string | null
  permission_evidence: string | null
  permission_scope: string | null
  withdrawn_on: string | null
}

export interface WpblBattingLine {
  id: string
  game_id: string
  player_id: string
  team_id: string | null
  batting_order: number | null
  position: string | null
  ab: number
  r: number
  h: number
  doubles: number
  triples: number
  hr: number
  rbi: number
  bb: number
  so: number
  hbp: number
  sb: number
  cs: number
  sf: number                 // sac fly (feed)
  sh: number                 // sac hit / bunt (feed)
  ibb: number                // intentional walk (feed)
  gdp: number                // grounded into DP (feed)
  tb: number                 // total bases (feed-computed)
  lob: number                // left on base (feed)
  sub_out?: boolean          // true = replaced in this slot; active batter is the sub_out=false row
  /** Absent from the bulk season reads, which omit it: nothing in the section reads it and
   *  it is 12% of the payload. The per-game reads still return it. */
  created_at?: string
}

export interface WpblPitchingLine {
  id: string
  game_id: string
  player_id: string
  team_id: string | null
  outs: number               // innings pitched, in outs (3 = 1.0 IP)
  bf: number | null
  h: number
  r: number
  er: number
  bb: number
  so: number
  hr: number
  pitches: number | null
  decision: 'W' | 'L' | 'S' | 'H' | null
  gs: number                 // 1 if this pitcher started (feed)
  hbp: number
  ibb: number
  wp: number                 // wild pitches
  bk: number                 // balks
  strikes: number            // strikes thrown
  doubles: number            // 2B allowed
  triples: number            // 3B allowed
  /** At-bats, sacrifice bunts and sacrifice flies against. Null on a row written before the
   *  columns existed (migration 20261123090000) and not yet backfilled. */
  ab?: number | null
  sh?: number | null
  sf?: number | null
  /** Absent from the bulk season reads, which omit it: nothing in the section reads it and
   *  it is 12% of the payload. The per-game reads still return it. */
  created_at?: string
}

// One player's fielding line for a game (mirrors wpbl_fielding_lines).
export interface WpblFieldingLine {
  id: string
  game_id: string
  player_id: string
  team_id: string | null
  po: number                 // putouts
  a: number                  // assists
  e: number                  // errors
  pb: number                 // passed balls
  sba: number                // stolen bases allowed: the feed charges each to the catcher AND the pitcher (`catcherSteals`)
  ci: number                 // catcher's interference
  dp: number                 // double plays turned
  created_at: string
}

// One pitch-by-pitch event within a play (feed shape).
export interface WpblPitchEvent { sequence: number; code: string; type: string; description: string }

// One play in the official-feed play-by-play (mirrors wpbl_game_plays).
/** How we know a correction. `video` is the strongest and slowest, `derived` is a rule in the
 *  validator concluding it, `external` is a second transcription agreeing, `league` is the
 *  league's own box score contradicting its own play log. See docs/PLAY_VALIDATION.md. */
export type WpblCorrectionSource = 'video' | 'retrowpbl' | 'derived' | 'external' | 'league'

export interface WpblGamePlay {
  id: string
  game_id: string
  sequence: number
  inning: number
  half: WpblHalf
  team_id: string | null             // batting side (slug)
  batter_name: string | null
  batter_id: string | null           // resolved to our player, when matched
  pitcher_name: string | null
  pitcher_id: string | null
  outs: number
  first_base: string | null
  second_base: string | null
  third_base: string | null
  bases_loaded: boolean
  narrative: string
  event_type: string | null
  is_hit: boolean
  is_scoring_play: boolean
  runs_scored: number
  pitch_sequence: string | null
  balls: number
  strikes: number
  fouls: number
  pitch_events: WpblPitchEvent[] | null
  created_at: string
  /** Where this play's account came from, when it is not the league's own feed. Set by
   *  `applyPlayCorrections` and never stored: the mirror row itself is always the feed's.
   *
   *  Without it the page contradicts itself in silence. The league published the whole of New
   *  York's 6th and 7th on Aug 20, 2026 as rows with a pitcher, a pitch sequence and nothing
   *  else, so `fill-wpbl-play-gaps` filled them from RetroWPBL's transcription; a reader counting
   *  two Katherine Murphy singles in the play-by-play against a box score crediting one has no
   *  way to know the second came from somewhere else unless the filled play says so on its own
   *  row. */
  corrected_source?: WpblCorrectionSource | null
}

// The slim projection the game recap reads. buildRecap touches the play log for exactly one
// question, whether there were back-to-back home runs, which needs the batting side, the
// event, the narrative (for classifyPa's reached-on-error case) and the inning to report.
// A finished game's full play rows would ship every pitch of every at-bat for that: about
// 80 KB for a question answered by four columns.
export type WpblRecapPlay = Pick<WpblGamePlay,
  // `game_id` is not read by buildRecap. It is here so the correction overlay can match on
  // (game_id, sequence), which is the feed's identifier for a play; one uuid per row is
  // nothing beside the narrative text this projection already carries.
  'game_id' | 'sequence' | 'inning' | 'team_id' | 'event_type' | 'narrative'
>

/** The slim projection the pitch-code boards read (see derive/pitches.ts).
 *
 *  `pitch_sequence` IS the dataset: it is the same six code letters as `pitch_events`, in a
 *  string instead of an array of objects, and the two agreed on every row in the league that
 *  carried both. Taking the array instead would ship the season's every pitch as JSON for no
 *  extra fact. `narrative` is left out for the same reason: nothing on these boards reads a
 *  play's outcome beyond `event_type`, and the narratives alone are most of the payload.
 *
 *  A row with a `pitch_sequence` is exactly one completed plate appearance. The feed leaves it
 *  null on the baserunning and substitution rows (steals, wild pitches, pickoffs), so counting
 *  every row that has one cannot double-count a pitch across two plays of the same at-bat. */
export type WpblPitchPlay = Pick<WpblGamePlay,
  | 'game_id' | 'sequence' | 'team_id'
  | 'batter_id' | 'batter_name' | 'pitcher_id' | 'pitcher_name'
  | 'event_type' | 'pitch_sequence'
>

/** The slim projection the run-value boards read (see derive/runExpectancy.ts).
 *
 *  The base-out columns are the point: `outs` plus the three bases are the 24 states a run
 *  expectancy table is built over, and they are the state BEFORE the play. `pitch_sequence`
 *  comes along not for its pitches but as the feed's marker for "this row is one completed
 *  plate appearance", which is what separates a row that may be credited to a batter from a
 *  steal, where the column names whoever was standing at the plate instead.
 *
 *  `narrative` is the expensive one and is here on purpose: the worked example on the run-value
 *  board takes one real play through the arithmetic, and a play that could not say what
 *  happened would be a row of numbers. */
export type WpblRunValuePlay = Pick<WpblGamePlay,
  | 'game_id' | 'sequence' | 'inning' | 'half' | 'team_id'
  | 'batter_id' | 'batter_name' | 'pitcher_id' | 'pitcher_name'
  | 'outs' | 'first_base' | 'second_base' | 'third_base'
  | 'event_type' | 'runs_scored' | 'narrative' | 'pitch_sequence'
> & {
  /** RetroWPBL's details on the row that ends a plate appearance (wpbl_play_details, `withDetails`). */
  details?: PlayDetails | null
}

// What a spray chart needs, and nothing else. Outs as well as hits: a flyout is the single
// best-covered category there is for direction (219 of 219 name one), so a chart of hits alone
// would draw a fielding chart with the fielding removed.
export type WpblSprayPlay = Pick<WpblGamePlay,
  | 'game_id' | 'sequence' | 'team_id'
  | 'batter_id' | 'batter_name'
  | 'narrative' | 'event_type' | 'is_hit'
>

// One tracked pitch/hit event, as Game Center's Pitch Data reads it: the columns of
// wpbl_pitch_tracking it uses and four fields out of `raw`, never the payload itself (a live game
// reloads this every few seconds). Names are the roster's spelling, or TrackMan's "Last, First".
export interface WpblGamePitch {
  activity_id: string
  game_id: string
  play_id: string | null
  kind: string | null               // 'pitch', or 'hit' for the pitch put in play
  sequence: number | null
  occurred_at: string | null
  release_speed: number | null
  spin_rate_rpm: number | null
  pitch_type: string | null
  pitcher_name: string | null
  batter_name: string | null
  exit_speed: number | null
  launch_angle: number | null       // degrees, on a batted ball
  distance: number | null           // feet, on a batted ball the radar followed
  side: number | null               // plate location, feet from center, catcher's view (+ right)
  height: number | null             // plate location, feet off the ground
  /** The logged pitch this one is (wpbl_pitch_links, scripts/link-wpbl-pitches.mjs), or null when
   *  the alignment could not place it or the game has not been linked yet. */
  link: WpblPitchLink | null
}

/** Where a tracked pitch sits in the play log: the play's `sequence`, its 1-based place in that
 *  play's `pitch_sequence`, and the scorer's letter there. On a 'conflict' TrackMan read the call
 *  or the batter differently; the letter is the call either way. */
export interface WpblPitchLink {
  play_sequence: number
  pitch_index: number
  code: string
  match: 'exact' | 'nocall' | 'conflict'
}

// The season-wide TrackMan board, read from three views over wpbl_pitch_tracking (migration
// 20261208213618) rather than the rows themselves: a tracked season is about 20k rows, some 7 MB
// of JSON, to draw a few lists. The views only GROUP: attribution (feed id, name, the per-game
// rescue) and the postseason cut stay in tracking.ts, which is why every row keeps its game_id.
// Names are TrackMan's "Last, First" until the api spells them the roster's way.

/** One game with tracking (`wpbl_tracked_games`). `pitches` are the board's: a velocity thrown to
 *  a batter. `batted` is every row carrying an exit velocity or a distance. */
export interface WpblTrackedGame { game_id: string; season: number; pitches: number; batted: number }

/** One pitcher's board pitches in one game, summed (`wpbl_tracking_pitchers`). Id and name are
 *  both null on the unnamed-starter rows the rescue attributes. */
export interface WpblTrackPitcher {
  game_id: string
  season: number
  pitcher_id: string | null         // feed player id (= one of our wpbl_players.api_ids)
  pitcher_name: string | null
  pitches: number
  velo_sum: number
  velo_max: number
  spins: number                     // pitches with a spin reading; the sum and max are over these
  spin_sum: number | null
  spin_max: number | null
  fastballs: number                 // the pitches pitchTypeKey calls a fastball (migration 20261211024617)
  fb_velo_sum: number | null
}

/** One batter's tracked balls in play in one game, summed (`wpbl_tracking_batters`): balls with an
 *  exit velocity the radar did not misread. */
export interface WpblTrackBatter {
  game_id: string
  season: number
  batter_id: string | null
  batter_name: string | null
  balls: number                     // fair balls with an exit speed; fouls are out (migration 20261211044659)
  exit_sum: number
  exit_max: number
  hard: number                      // at or above WPBL_HARD_HIT_MPH
  angles: number                    // fair balls with a launch angle; the sum and bands are over these
  angle_sum: number
  grounders: number                 // under 10 degrees
  liners: number                    // 10 to 25
  flies: number                     // 25 to 50
  popups: number                    // 50 and up
}

/** One pitcher's pitches of one type in one game, summed (`wpbl_tracking_pitch_types`). The
 *  feed's own types only: a pitch it left untyped is not here, estimated or not. */
export interface WpblTrackPitchType {
  game_id: string
  season: number
  pitcher_id: string | null
  pitcher_name: string | null
  pitch_type: string
  pitches: number
  velo_sum: number
  spins: number
  spin_sum: number | null
  breaks: number
  hbreak_sum: number | null         // inches, + toward third base (arm side for a right-hander)
}

/** A row the board lists by itself (`wpbl_tracking_highlights`): among the 12 fastest pitches,
 *  hardest-hit or longest balls of its season and kind of game. */
export interface WpblTrackHighlight {
  activity_id: string
  game_id: string
  season: number
  pitcher_id: string | null
  pitcher_name: string | null
  batter_id: string | null
  batter_name: string | null
  release_speed: number | null      // pitch velocity, mph
  pitch_type: string | null         // feed label (Fastball / Slider / ...), 'Undefined' when unknown
  exit_speed: number | null         // batted-ball exit velocity, mph
  launch_angle: number | null       // degrees
  distance: number | null           // feet
  hit_type: string | null           // GroundBall / FlyBall / LineDrive / ... or 'Undefined'
  fair: boolean                     // false for a foul: listed for its pitch speed, never as a hit
}

export interface WpblTrackingBoardRows {
  games: WpblTrackedGame[]
  pitchers: WpblTrackPitcher[]
  batters: WpblTrackBatter[]
  highlights: WpblTrackHighlight[]
  /** The feed-typed pitches by pitcher, for the league's pitch-type table. Read separately
   *  (fetchWpblTrackingPitchTypes) and absent until then. */
  pitchTypes?: WpblTrackPitchType[]
}

/** The facts about a game that the league's feed does not carry, transcribed by RetroWPBL and
 *  used with permission (mirrors wpbl_game_details; see the migration for why it is its own
 *  table rather than columns on wpbl_games).
 *
 *  ABSENT IS THE NORMAL CASE. The source is one person transcribing by hand and runs several
 *  games behind the schedule, so a null row means "not written up yet", never "no such game".
 *  Every field inside it is nullable for the same reason: a game can be transcribed before its
 *  weather is known. */
export interface WpblGameDetails {
  game_id: string
  retro_game_id: string
  /** Local start time as transcribed ("6:30PM"). Text, not a timestamp: the feed's own start
   *  times are Central and already a documented trap, and a second timezone opinion here
   *  would be a third version of one fact.
   *
   *  NOT SHOWN, deliberately. It matched `wpbl_games.start_time` exactly on all 11 games
   *  checked, including one played through drizzle, so it is the SCHEDULED time rather than
   *  the moment of the first pitch, and we already hold that. Kept because it anchors the
   *  duration and because a future transcription that does record a delayed start would be
   *  told apart by this column disagreeing with ours. */
  first_pitch_local: string | null
  /** Length of game in minutes. The reason this table exists: not derivable from the feed. */
  duration_minutes: number | null
  /** The assignment at first pitch, from the event file's `info` records. Crews move: one
   *  game this season swapped the plate umpire in the 6th, so these four are the START and
   *  `umpire_crew` is who actually worked. */
  ump_home: string | null
  ump_first: string | null
  ump_second: string | null
  ump_third: string | null
  /** Everyone who umpired, starting crew first, names not ids. What the UI shows. */
  umpire_crew: string[] | null
  temp_f: number | null
  wind_dir: string | null    // Retrosheet vocabulary: ltor, rtol, fromcf, tocf, …
  sky: string | null
  precip: string | null
  field_cond: string | null
  park_id: string | null
  park_name: string | null
  source: string
  source_commit: string | null
  synced_at: string
}

// Derived standings row (computed client-side from final games, not stored).
export interface WpblStandingRow {
  team: WpblTeam
  wins: number
  losses: number
  runsFor: number
  runsAgainst: number
  pct: number                                          // win% 0..1 (0 with no games)
  gamesBack: number                                    // games behind the leader (0 = leading)
  streak: { type: 'W' | 'L'; count: number } | null    // current streak, null before any game
  lastTen: { wins: number; losses: number }            // record over the last up-to-10 games
  /** The last up-to-five decisive results, OLDEST FIRST: the sequence `lastTen` collapses
   *  into a count. A 2–3 stretch reads very differently as LLWWL than as WWLLL, and the
   *  five-dot form strip on the Teams cards is the only place that difference shows. */
  recent: ('W' | 'L')[]
}

/** One player's slot + position in one game, from the wpbl_lineup_history view.
 *  `started` is resolved by play sequence when several players share a lineup slot;
 *  see the view's migration for why the box score alone can't answer it. */
export interface WpblLineupHistoryRow {
  game_id: string
  team_id: string | null
  player_id: string
  game_date: string
  game_status: string
  opponent_team_id: string | null
  /** The opposing starter, named rather than just handed, because "vs L" alone reads as if it
   *  might describe a whole staff rather than the one pitcher the card was written for. */
  opp_starter_name: string | null
  opp_starter_throws: string | null
  lineup_spot: number
  position: string | null
  started: boolean
  slot_shared: boolean
}

/** One pitcher's appearance in one game, from the wpbl_pitching_usage view.
 *  `days_rest` is the gap since that pitcher's PREVIOUS outing; null on their first. */
export interface WpblPitchingUsageRow {
  game_id: string
  team_id: string | null
  player_id: string
  game_date: string
  game_status: string
  opponent_team_id: string | null
  started: boolean
  outs: number
  pitches: number | null
  bf: number | null
  er: number
  so: number
  bb: number
  decision: string | null
  days_rest: number | null
}

/** One change inside a revision, as scripts/check-wpbl-drift.mjs recorded it.
 *
 *  A UNION OF FOUR SHAPES sharing `kind`. Either `field` is present, with `before` and `after`
 *  around it, or `change` is, saying a whole line or play appeared or disappeared. Nothing here
 *  is derived at read time: these are the values that were actually in front of the checker on
 *  the night it ran, which is the only night they existed. */
export interface WpblRevisionChange {
  kind: 'game' | 'batting' | 'pitching' | 'play'
  /** Set when a value moved. Column names as we store them (`doubles`, not `2B`). */
  field?: string
  before?: string | number | boolean | null
  after?: string | number | boolean | null
  /** Set instead of `field` when the thing itself came or went. `unidentified` is a feed entry
   *  the league published with no player id, which cannot be matched to anybody: see matchLines. */
  change?: 'added' | 'removed' | 'unidentified'
  /** batting / pitching. The name as WE spell it, and our own player id where we have one. */
  player?: string
  player_id?: string
  /** play. `batter` is the feed's own string on the play, not a resolved player. */
  sequence?: number
  inning?: number
  half?: 'top' | 'bottom'
  batter?: string
}

/** What the league changed about one game after it was final, from wpbl_game_revisions.
 *
 *  Only `kind: 'league'` rows ever reach the browser, and that is enforced by RLS rather than by
 *  the query: a mirror-side fault is our bug, not a scoring change, and rendering it as one would
 *  blame the league's scorer for our mistake.
 *
 *  `changes` is capped (see MAX_CHANGES in the checker) and `change_count` is the true total, so
 *  a wholesale re-score reports honestly instead of quietly showing the first eighty. */
export interface WpblGameRevision {
  id: string
  game_id: string
  kind: 'league'
  /** The league's own stamp, which is what `boxScoreRevision` turns into a day. */
  source_updated_at: string | null
  prior_source_updated_at: string | null
  detected_at: string
  changes: WpblRevisionChange[]
  change_count: number
}
