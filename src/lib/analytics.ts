import { supabase } from './supabase'
import { createEventQueue, type EventRow } from './eventQueue'

// First-party product analytics. Events go to our own Supabase `events` table
// (scripts/create_events.sql), readable only by the site owner and never shared
// with a third party. This complements Cloudflare Web Analytics: Cloudflare answers
// "how much traffic, to which pages" (cookielessly, at the edge); these events
// answer "what did people actually do" (made a pick, signed in), joined to our own
// user ids. Page views are already covered by Cloudflare, so DON'T log them here.
// (`wpbl_tab_viewed` is not an exception: it records HOW a tab was reached, pill tap
// vs. swipe vs. card link, which is a user action Cloudflare's path counts can't
// distinguish. Don't add a plain view counter beside it.)

export const EVENTS = {
  LOGIN:              'login',               // returning user signed in
  SIGNUP:             'signup',              // brand-new account's first sign-in
  PREDICTION_MADE:    'prediction_made',     // picked a winner for a game (anon or signed-in)
  BOARD_VIEWED:       'board_viewed',        // opened the full predictions board
  GAME_CENTER_OPENED: 'game_center_opened',  // opened a game's detail/box score
  DISCORD_SHOWN:      'discord_shown',       // Discord invite card was rendered (impression)
  DISCORD_JOINED:     'discord_joined',      // clicked "Join" on the Discord invite card
  DISCORD_DISMISSED:  'discord_dismissed',   // clicked the ✕ to dismiss the Discord invite card
  WPBL_GAME_REMINDER_ON:  'wpbl_game_reminder_on',  // opted into a pre-game push for a WPBL game
  WPBL_GAME_REMINDER_OFF: 'wpbl_game_reminder_off', // turned a WPBL game reminder back off
  WPBL_RESIGN_ALERTS_ON:  'wpbl_resign_alerts_on',  // opted into a push for each re-signing
  WPBL_RESIGN_ALERTS_OFF: 'wpbl_resign_alerts_off', // turned re-signing pushes back off
  WPBL_DRAFT_ALERT_ON:    'wpbl_draft_alert_on',    // opted into the push when the draft starts
  WPBL_DRAFT_ALERT_OFF:   'wpbl_draft_alert_off',   // turned the draft start push back off
  WPBL_TAB_VIEWED:        'wpbl_tab_viewed',        // switched WPBL tab — props carry {view, via, from}
  WPBL_PLAYER_OPENED:     'wpbl_player_opened',     // opened a WPBL player page
  NEW_BADGE_SHOWN:        'new_badge_shown',        // a "new here" dot was rendered (impression), props {badge}
  NEW_BADGE_CLICKED:      'new_badge_clicked',      // opened the thing while its dot was showing, props {badge}
  // The reading feed (an independent writer's WPBL coverage). These are the only events in
  // the app that measure traffic we send AWAY from the site, which is the whole point of the
  // feature: it exists to send readers to her. Worth measuring twice over, because it tells
  // us whether the surfaces earn their space AND it is the number worth telling her.
  WPBL_ARTICLE_OPENED:    'wpbl_article_opened',    // clicked through to a post, props {postId, slug, from, minutes}
  WPBL_RECAP_OPENED:      'wpbl_recap_opened',      // clicked through to a This is Women's Baseball recap, props {gameId, url}
  WPBL_READING_SHOWN:     'wpbl_reading_shown',     // Home's latest-post line or /wpbl/reading drew posts, props {count, from}
  WPBL_READING_ARCHIVE:   'wpbl_reading_archive',   // followed Home's "All N posts" link to /wpbl/reading, props {count, from}
  // RETIRED when the three rails folded into one shelf. Kept so the rows already in
  // `events` still have a name here; nothing fires it. Use WPBL_SHELF_COLLAPSED.
  WPBL_READING_COLLAPSED: 'wpbl_reading_collapsed', // retired
  WPBL_AUTHOR_OPENED:     'wpbl_author_opened',     // clicked the byline through to the publication, props {from}
  // The archive gallery (Wikimedia Commons photography). The one WPBL surface that does not
  // need a live game, so these are the numbers that say whether anything on /wpbl holds up
  // after the feed stops on Sep 6. Read them against the season, not within it.
  WPBL_PHOTO_OPENED:      'wpbl_photo_opened',      // opened a photo in the lightbox, props {pageId, from}
  WPBL_PHOTO_SOURCE:      'wpbl_photo_source',      // clicked through to the Commons file page, props {pageId}
  // RETIRED with Home's media shelf (Sep 24, 2026), whose Archive segment they measured; the
  // Commons photos are a category of the fan gallery now. Kept so the rows already in `events`
  // still have a name here. Nothing fires them.
  WPBL_PHOTOS_SHOWN:      'wpbl_photos_shown',      // retired
  WPBL_PHOTOS_GALLERY:    'wpbl_photos_gallery',    // retired
  WPBL_FAN_PHOTO_OPENED:  'wpbl_fan_photo_opened',  // opened a FAN photo (not the Commons archive), props {photoId, from}
  WPBL_FAN_PHOTO_SHARED:  'wpbl_fan_photo_shared',  // copied or shared a fan photo's link, props {photoId}
  // Naming who is in a photo (/wpbl/photos/tag, docs/PHOTO_TAGGING.md). No photo or player ids:
  // what a reader suggests is the database's to keep, not the analytics table's.
  WPBL_PHOTO_TAG_OPENED:    'wpbl_photo_tag_opened',    // opened the tagging page with photos waiting, props {from}
  WPBL_PHOTO_TAG_SUBMITTED: 'wpbl_photo_tag_submitted', // sent names for one photo, props {count, answer: ok|closed|limited|invalid|error}
  WPBL_PHOTO_TAG_SKIPPED:   'wpbl_photo_tag_skipped',   // moved on without naming, props {why: skip|unknown}
  WPBL_PHOTO_TAG_REPORTED:  'wpbl_photo_tag_reported',  // reported a photo, props {reason, answer}
  WPBL_PHOTO_TAG_FINISHED:  'wpbl_photo_tag_finished',  // reached the end of the queue this visit, props {named}
  // Home's media shelf: Reading, Highlights and Archive share one card behind a segmented
  // control, so only the active segment is ever seen. The *_SHOWN events above now fire on
  // segment ACTIVATION rather than on render, which makes them a true impression for the first
  // time (the old rails counted a collapsed card as shown). WPBL_SHELF_SEGMENT is the one that
  // says whether folding three rails into one buried the other two.
  // RETIRED with the shelf itself (Sep 24, 2026), as above.
  WPBL_SHELF_SEGMENT:     'wpbl_shelf_segment',     // retired
  WPBL_SHELF_COLLAPSED:   'wpbl_shelf_collapsed',   // retired
  // The shelf moved to /wpbl/league on Aug 27 and Home keeps one line pointing at it. Both
  // halves are measured because the move is a bet, not a certainty: 575 browsers saw the shelf
  // on Home and 39 clicked it, so this asks whether a link converts better than the thing
  // itself did. If SHOWN is large and OPENED is tiny, the answer is that Home was never the
  // problem and the shelf should come back.
  WPBL_LEAGUE_CARD_SHOWN: 'wpbl_league_card_shown', // Home's league card rendered, once per page load (trackImpression)
  WPBL_LEAGUE_CARD_OPEN:  'wpbl_league_card_open',  // tapped through to /wpbl/league, props {from}
  // Home's season-recap card, which replaces the Next-game card once the season has no games
  // ahead: it is the offseason's one route from Home into /wpbl/season, so both halves are worth
  // knowing separately, same as the league card above.
  WPBL_SEASON_CARD_SHOWN: 'wpbl_season_card_shown', // Home's season-recap card rendered, props {champion}
  WPBL_SEASON_CARD_OPEN:  'wpbl_season_card_open',  // tapped through to /wpbl/season, props {from}
  // The Stats tab, which is the most-viewed surface in the section and was, until these,
  // entirely unmeasured below the tab itself. Its axes (Hitting/Pitching × Season/Tracked,
  // Players/Teams, and Draft) never touch the URL, so Cloudflare cannot see them and the
  // "no page-view counters here" rule above doesn't reach them: `wpbl_tab_viewed` says a
  // reader arrived at Stats and nothing says which of six boards they actually read.
  // The standalone pages, which is where the offseason's readers are: the season recap, the
  // gallery, Scorigami, About the league, Reading and the players index. They carried almost no
  // events, so a reader could spend ten minutes on the recap and leave nothing behind. These are
  // NOT page views (Cloudflare has those, per the rule at the top); they say which PART of a
  // page was reached and used, which no path count can. Three events with a `page` prop rather
  // than a dozen page-specific ones, so a new page joins by passing its name.
  WPBL_PAGE_SECTION_SEEN: 'wpbl_page_section_seen', // a section heading scrolled into view, once per load, props {page, section}
  WPBL_PAGE_OPEN:         'wpbl_page_open',         // followed a game/player/team out of a page, props {page, section, kind}
  WPBL_PAGE_CONTROL:      'wpbl_page_control',      // used a filter, toggle, sort, search or scrubber, props {page, control, value?}
  WPBL_STATS_BOARD:    'wpbl_stats_board',    // a Stats board is on screen, props {side, source, mode, via}
  WPBL_STATS_SORTED:   'wpbl_stats_sorted',   // tapped a column header, props {key, asc, side, mode}
  WPBL_STATS_FILTERED: 'wpbl_stats_filtered', // team chip or Qualified, props {filter, on, teamId?}
  WPBL_DATA_DOWNLOADED: 'wpbl_data_downloaded', // a file on /wpbl/data, props {table: <folder>/<table>, format: csv|json}
  WPBL_STATS_EXPORTED: 'wpbl_stats_exported', // CSV or Copy at a board's foot, props {kind: csv|copy, how: download|share|copy|canceled|failed, side, mode, view, rows}

  // RETIRED when the standalone seeding card folded into the bracket (the seeding race now
  // renders inside PlayoffBracket, which carries wpbl_bracket_shown / wpbl_bracket_team below).
  // Nothing fires these; kept so the rows already in `events` still have a name here.
  WPBL_SEEDING_SHOWN:  'wpbl_seeding_shown',  // retired
  WPBL_SEEDING_TEAM:   'wpbl_seeding_team',   // retired
  // Home's bracket carries its own impression: `wpbl_tab_viewed` says a reader reached Home
  // and nothing else can say whether this card was on screen or under the fold. The Discord
  // card's bounce went unmeasured for exactly that reason when it was retired.
  WPBL_BRACKET_SHOWN:  'wpbl_bracket_shown',  // bracket rendered, props {settled, started, gamesLeft, from}
  WPBL_BRACKET_TEAM:   'wpbl_bracket_team',   // opened a club from the bracket, props {teamId, seed, from}
  WPBL_BRACKET_SERIES: 'wpbl_bracket_series', // opened a series overview, props {round, key, status, from}

  // The bracket pick'em. Both halves are needed and neither implies the other: a strip that
  // nobody was ever shown and one everybody ignored produce the same silence from `cast`
  // alone, and they call for opposite fixes.
  WPBL_PICKEM_SHOWN:   'wpbl_pickem_shown',   // the pick'em button rendered, props {open, answered, from}
  WPBL_PICKEM_OPEN:    'wpbl_pickem_open',    // opened the picking sheet, props {answered, from}
  WPBL_PICKEM_CLEAR:   'wpbl_pickem_clear',   // withdrew picks rather than changing them, props {count}
  WPBL_PICKEM_CAST:    'wpbl_pickem_cast',    // called a series, props {category, choice}
  // RETIRED when the fan-awards ballot took the MVP race's Home slot (Sep 10, 2026). The
  // standalone race card is no longer rendered, so nothing fires these; the ballot's
  // `wpbl_award_shown` is now the denominator for the play-log fetch they used to justify.
  // Kept so the rows already in `events` still have a name here.
  WPBL_MVP_SHOWN:      'wpbl_mvp_shown',      // retired
  WPBL_MVP_PLAYER:     'wpbl_mvp_player',     // retired

  // Highlights, the third segment of Home's media shelf. It shipped with no events at all
  // while Reading and Archive each had an impression, a click-through and an off-site click,
  // which made the one question the shelf exists to answer ("did folding three rails into one
  // bury the other two?") unanswerable: a segment with no denominator cannot be compared to
  // the two that have one. These are the missing third of that set.
  // RETIRED with the shelf (Sep 24, 2026); highlights now sit on the season recap and each game.
  WPBL_HIGHLIGHTS_SHOWN:  'wpbl_highlights_shown',  // retired
  WPBL_HIGHLIGHT_PLAYED:  'wpbl_highlight_played',  // opened the lightbox on a video, props {videoId, kind, from}
  WPBL_VIDEO_ENDED:       'wpbl_video_ended',       // a video played to its end in the site's player, props {videoId, kind}
  WPBL_HIGHLIGHT_YOUTUBE: 'wpbl_highlight_youtube', // clicked out to YouTube from the lightbox, props {videoId}
  // The Watch card on Home and on the season recap. Its own pair rather than a reuse of the
  // highlight events, so the card has a funnel: `wpbl_highlight_played` fires from every video
  // surface and cannot say whether this card earned its place. The page itself is counted as a
  // page view (WpblPage), so SHOWN never fires from /wpbl/watch and stays a pure card denominator.
  WPBL_WATCH_SHOWN:       'wpbl_watch_shown',       // the Watch card drew, props {count, from}
  WPBL_WATCH_OPEN:        'wpbl_watch_open',        // used the Watch card, props {from, action: 'page' | 'play'}

  // A team page opened, from anywhere. `wpbl_seeding_team` and `wpbl_bracket_team` were the
  // only team opens counted, which measured two cards rather than the surface: the Teams grid,
  // the standings table, the Stats table and the header search all reached team pages
  // unmeasured. This is the total, broken down by `from`; the two card events stay because
  // they carry the seed, so a bracket click is deliberately in both. Do not add them together.
  WPBL_TEAM_OPENED:    'wpbl_team_opened',    // opened a team page, props {teamId, from}

  // The header search, which is on screen on every WPBL page and was entirely unmeasured:
  // nothing said how often it was used, how often it found nothing, or whether a typed result
  // or a recent did the work. `wpbl_searched` is the denominator for `wpbl_search_picked`.
  WPBL_SEARCHED:       'wpbl_searched',       // a settled query ran, props {length, players, teams, finder, leaders, compare, q?}; `q` only when nothing answered, a Find, ranking or pair reading included
  WPBL_SEARCH_PICKED:  'wpbl_search_picked',  // chose a row, props {type, id, source: 'result' | 'recent' | 'suggested'}
  // The site's search, which since Oct 2026 is one palette (src/CommandPalette.tsx) opened from
  // the toolbar field, its icon, "/" or Ctrl+K, in both sections. Every open is followed by
  // exactly one `picked` or `dismissed`, so opened = picked + dismissed, give or take an example
  // question (a pick that keeps it open) and a tab closed with it open. The section's own events
  // still fire on a pick underneath these: `wpbl_search_picked`, and `mlb_player_opened` /
  // `mlb_team_opened` from `header_search` or `recent`, so those series run on unbroken.
  COMMAND_PALETTE_OPENED:    'command_palette_opened',    // props {section, via: 'field' | 'icon' | 'slash' | 'shortcut' | 'sheet' | 'url' | 'home'}
  COMMAND_PALETTE_PICKED:    'command_palette_picked',    // props {section, kind: 'club_page' | 'game' | 'matchup' | 'compare' | 'finder' | 'leader' | 'definition' | 'result' | 'recent' | 'suggestion' | 'page' | 'example', rank, typed, top, title, forgiving?, completed?, closest?, related?, chips?}; `title` is the row's own label, since Nov 20, 2026; `completed` since Nov 28, 2026; `closest` (a miss's reading with a word left out) since Dec 1, 2026; `chips` (how many chip edits came before the pick) since Dec 2, 2026
  COMMAND_PALETTE_DISMISSED: 'command_palette_dismissed', // closed with no pick, props {section, typed, shown, q?}; `q` only when the box offered nothing for the text
  COMMAND_PALETTE_RECENTS_CLEARED: 'command_palette_recents_cleared', // props {section}
  COMMAND_PALETTE_LINK_COPIED: 'command_palette_link_copied', // props {section, kind, answer_page?}: the lit row's link copied (its link button or Ctrl+C), since Dec 3, 2026; `answer_page: true` when it was a ranking's /wpbl/ask page (Dec 7, 2026)
  COMMAND_PALETTE_RECENT_REMOVED: 'command_palette_recent_removed', // props {section}: one row out of Recent (its × or Shift+Delete), since Dec 1, 2026
  // A stat question typed as words ("5 strikeouts no walks") and opened on the Find board. Fires
  // beside the palette's own pick, with what the question asked.
  SEARCH_FINDER_PICKED:      'search_finder_picked',      // props {section, side, conditions, clubs, venue, ignored, from: 'palette'}

  // Which Game Center tab gets read. Same argument as `wpbl_stats_board`, which is already
  // here for the same reason: the Recap / Box Score / Play-by-Play / Pitch Data axis never
  // touches the URL, so Cloudflare cannot see it and `game_center_opened` says only that
  // someone arrived. Pitch Data in particular is the newest board in the section and nothing
  // says whether anyone opens it.
  WPBL_GAME_TAB:       'wpbl_game_tab',       // a Game Center tab is on screen, props {tab, via, status, gameId}

  // A two-way player's role tabs. The player page folded its stacked stat blocks into a
  // segmented control on Aug 25, 2026, which trades "the second role is visible" for "the
  // second role is one tap away". Whether anyone takes that tap is the question the change
  // raises, and this is the only place it can be answered.
  // The scoring changelog at the foot of a recap, which is collapsed by default. That default
  // is the question: nearly every game in the season has been revised at some point, so the
  // summary line is on a lot of pages, and whether anyone opens it decides whether this is a
  // feature or a row of chrome.
  WPBL_REVISIONS_OPEN: 'wpbl_revisions_open', // expanded a game's scoring changes, props {gameId, changes}

  // The fan awards ballot (FanVote.tsx and fanVote/). Five categories on Home, one vote each per browser.
  WPBL_AWARD_SHOWN:    'wpbl_award_shown',    // ballot card drew, props {answered, categories}
  WPBL_AWARD_OPEN:     'wpbl_award_open',     // opened the voting sheet, props {answered, from}
  WPBL_AWARD_VOTE:     'wpbl_award_vote',     // cast a vote, props {category, choice}
  WPBL_PLAYER_LINK_OPEN: 'wpbl_player_link_open', // opened a player's page elsewhere, props {playerId, network}
  WPBL_PLAYER_ROLE:    'wpbl_player_role',    // switched role on a player page, props {role, from, playerId}
  // The comparison pages (/wpbl/compare). Worth measuring because the pair is the whole
  // question: these pages are deliberately absent from the sitemap, so which comparisons
  // readers actually build is the only evidence there is about what to link to.
  WPBL_COMPARE_VIEWED: 'wpbl_compare_viewed', // a pair page rendered, props {a, b, season}
  WPBL_COMPARE_OPENED: 'wpbl_compare_opened', // opened the compare tool, props {from, playerId?, pair?}
  // The World Cup table on a WPBL player page, read in April 2027 (ROADMAP-PRIORITIES item 19).
  WPBL_WORLD_CUP_OPENED: 'wpbl_world_cup_opened', // opened a World Cup row (wbsc.org until the section is public), props {playerId, event}
  // Home's Compare card, which took the Leaders board's quadrant and shipped with no telemetry
  // at all: the only card in the feed that could not report whether it was seen or used, the
  // exact silence every other card here carries an impression to avoid. SHOWN is the
  // denominator; the click-throughs go through WPBL_COMPARE_OPENED with `from: 'home'`.
  WPBL_COMPARE_SHOWN:  'wpbl_compare_shown',  // Home compare card rendered, props {hasPair}
  // The offseason Home's player cards (player of the day, birthdays, star sign, hometown), which
  // replaced a page with no player link on it. SHOWN once per card per visit, props {card}; OPEN
  // is a tap on any player in them, props {card, playerId}.
  WPBL_HOME_PLAYERS_SHOWN: 'wpbl_home_players_shown',
  WPBL_HOME_PLAYER_OPEN:   'wpbl_home_player_open',
  // A way out of the leaders and winners cards other than a player: the card's link, a stat's value
  // or a vote share. Props {card, target}, target being 'all' or the stat's or award's id.
  WPBL_HOME_CARD_LINK:     'wpbl_home_card_link',
  // The .ics calendar reminder on Next game. This is the ONLY reminder path most mobile readers
  // have (Web Push is unsupported on most mobile browsers, which is when this row is shown at
  // all), so without it the reminder feature's real usage is invisible: wpbl_game_reminder_on
  // only ever measured the minority who could take the push.
  WPBL_GAME_CALENDAR:  'wpbl_game_calendar',  // downloaded an .ics game reminder, props {gameId}
  // A schedule subscription's app picked, props {app, team, from}: app is apple, google, outlook,
  // google_sent or outlook_sent (a phone sending the link to a computer), or
  // link (copied); team is an id or 'all'. A pick, not a subscription: the calendar app finishes it.
  WPBL_CALENDAR_SUBSCRIBE: 'wpbl_calendar_subscribe',
  // Short share links (/p/<code>, /g/<code>). COPIED fires when someone taps Copy link on a
  // player or game page; OPENED fires when a reader LANDS from one (the edge tags the redirect
  // with ?ref=short and WpblApp reads it). The two are a funnel: how many shares get made, how
  // many get clicked. OPENED is counted client-side on purpose, so it measures human opens and
  // never the crawler fetches that unfurl the card.
  WPBL_SHARE_COPIED:   'wpbl_share_copied',   // copied a short share link, props {kind}
  WPBL_SHARE_OPENED:   'wpbl_share_opened',   // arrived via a short share link, props {kind}
  // A picture shared from a player page (the percentile panel's Share sheet). `action` is what the
  // reader did with it: the OS share sheet, a clipboard copy, or a saved file.
  WPBL_IMAGE_SHARED:   'wpbl_image_shared',   // shared an image, props {kind: percentiles, action: share|copy|save}
  // The MLB section, which until Sep 28, 2026 carried three events (a pick, the pick board, a game
  // opened) and so could not say which of its six tabs or fourteen Home cards anyone used. That
  // is the question the WPBL alignment has to answer before it decides what MLB keeps (see
  // "Aligning with WPBL" in ROADMAP.md). Read through admin_mlb_usage.
  //
  // THE TAB EVENT IS NOT A PAGE VIEW, for the reason the WPBL one is not either. Until Oct 2, 2026
  // every MLB tab was also the same path, `/mlb`, so Cloudflare could not tell them apart at all;
  // they are paths now, but this is still what says how a tab was reached: `via` is a pill tap, or
  // a link from a card.
  MLB_TAB_VIEWED:      'mlb_tab_viewed',      // switched MLB tab, props {view, via: pill|link, from}
  MLB_PLAYER_OPENED:   'mlb_player_opened',   // opened an MLB player, props {playerId, from}
  MLB_TEAM_OPENED:     'mlb_team_opened',     // opened an MLB team, props {teamId, from}
  MLB_STATS_EXPORTED:  'mlb_stats_exported',  // CSV or Copy at the Stats board's foot, props {kind: csv|copy, how, group, view, rows}
  // Short links (/m/<code>), the MLB half of the WPBL pair above: made, and landed from.
  MLB_SHARE_COPIED:    'mlb_share_copied',    // tapped Copy link, props {kind: series|game|player, path}
  MLB_SHARE_OPENED:    'mlb_share_opened',    // arrived via a short link, props {kind}
  // /mlb/compare, WPBL's pair: the tool opened (the player card's chip, the More menu), and a pair
  // page drawn.
  MLB_COMPARE_OPENED:  'mlb_compare_opened',  // opened the compare tool, props {from, playerId?}
  MLB_COMPARE_VIEWED:  'mlb_compare_viewed',  // a pair page rendered, props {a, b, season}
  // A Home card as a pair. SEEN is an impression when the card scrolls into view, not when it
  // renders: MLB Home is one long column on a phone, so "rendered" would be every card on every
  // visit and say nothing about the ones below the fold. USED is the first click anywhere inside
  // the card, once per page load, whatever it opened: one uniform "did anyone touch it" across
  // fourteen cards whose controls have nothing else in common.
  MLB_CARD_SEEN:       'mlb_card_seen',       // a Home card scrolled into view, once per load, props {card}
  MLB_CARD_USED:       'mlb_card_used',       // first click inside a Home card, once per load, props {card}
  // The site's own health, which nothing else here can see: an error screen is drawn only on
  // someone else's device. See lib/staleBuild.ts and AppErrorBoundary.tsx.
  APP_ERROR:           'app_error',           // an error screen was drawn, props {kind: stale|crash, where: app|page|tab, message, build}
  APP_UPDATED:         'app_updated',         // the page moved itself onto a new deploy, props {via: chunk_reload|navigation|boot_reload|boot_button}
  // What a real reader's page load felt like, once per load, sent as the page is left or hidden.
  // See lib/webVitals.ts.
  // The cls_* props name the largest shift: element, heading, its own score, load state, route.
  WEB_VITALS:          'web_vitals',          // props {lcp, fcp, ttfb, inp (ms), cls, device, section, conn, cls_target, cls_label, cls_shift, cls_state, cls_route}
  // Where a page load came from, once per load. NOT A PAGE VIEW, so the rule at the top of this
  // file stands: Cloudflare counts paths, but it cannot say which of our browsers a referrer sent,
  // or whether they went on to do anything, which is what /admin's Sources card reads it for.
  // Only the referrer's HOST is kept, never the URL it came from. See lib/landing.ts.
  LANDED:              'landed',              // props {ref: host|null, utm: utm_source|null, app: installed app, route: landing route}
} as const

// A known event name, or any string (keeps call sites flexible without losing the
// autocomplete/typo protection of the constants above for the common ones).
export type EventName = (typeof EVENTS)[keyof typeof EVENTS] | (string & {})

const SID_KEY = 'sd_analytics_sid'

// A random per-browser id kept in localStorage. It lets us count unique visitors
// and stitch a visitor's events together before they sign in. It is NOT a
// cross-site tracker and is never shared: it's local to this browser and cleared
// when the user clears site data. Falls back to a throwaway value if storage is off.
//
// Exported because the fan awards ballot keys a vote on it (src/wpbl/awardVotes.ts): one
// browser is one ballot whether the voter ever signs in or not. Reading the same key from a
// second module instead would be two ids the day either one changed.
export function sessionId(): string {
  try {
    let sid = localStorage.getItem(SID_KEY)
    if (!sid) { sid = crypto.randomUUID(); localStorage.setItem(SID_KEY, sid) }
    return sid
  } catch {
    return 'no-storage'
  }
}

// Record a product event. Fire-and-forget by design: it is never awaited on a
// user-action path and swallows every error, so analytics can never delay or break
// a user action. Pass `userId` when the caller already has it (skips a session
// lookup); omit it and the current session's user is resolved automatically.
/** Event names already sent as impressions in this page load. Module state, so it lasts exactly
 *  as long as the page does and a reload starts over. */
const impressionsSent = new Set<string>()

/**
 * An IMPRESSION: "this card was on screen", sent once per page load rather than once per mount.
 *
 * Home remounts every time a reader comes back to it from a standalone page, so an impression
 * fired from a mount effect counted one visit several times over. Measured over Sep 11 to 25,
 * 2026, about half of every Home card's repeats landed within 30 minutes of the one before and
 * some 600 within five seconds, which inflated exactly the denominator these events exist to be
 * (the "shown" in shown-versus-opened). Keyed on the event name alone, or on `key` where one
 * event legitimately describes different things on one page.
 */
/**
 * A browser driven by automation (Playwright, the layout sweep, a headless crawler) says so in
 * `navigator.webdriver`. The dev server writes to the production `events` table, so one
 * `npm run sweep` is 160 page loads that would read on /admin as a traffic spike, the same
 * shape as the test-run sessions described in `track`.
 */
function automated(): boolean {
  try { return typeof navigator !== 'undefined' && navigator.webdriver === true } catch { return false }
}

/**
 * A crawler that runs the page's JavaScript says so in its user agent, not in `navigator.webdriver`.
 * Google's renderer keeps no storage between pages, so every page it renders was a new "browser"
 * on /admin: over the 30 days to Nov 10, 2026, 218 browsers did nothing but load one comparison
 * page each and almost none sent a page-speed report, and a day of one-off video pages read as a
 * sixfold traffic spike. Refused here rather than flagged, like the test runs, so no admin_*
 * function needs a filter it could forget. The names are the crawlers that render JavaScript,
 * plus the generic "something-bot/1.0" shape; a phone brand ending in "bot" has no slash after it.
 */
const BOT_AGENT = /[a-z]bot\/|googlebot|bingbot|bingpreview|yandex|baiduspider|duckduckbot|slurp|petalbot|bytespider|applebot|ahrefs|semrush|mj12bot|crawler|spider|headlesschrome|lighthouse|pagespeed|gtmetrix|google-inspectiontool|facebookexternalhit|embedly|prerender/i
export function isBotAgent(ua: string | null | undefined): boolean {
  return !!ua && BOT_AGENT.test(ua)
}
function crawler(): boolean {
  try { return typeof navigator !== 'undefined' && isBotAgent(navigator.userAgent) } catch { return false }
}

/**
 * NOT FROM THE DEV SERVER EITHER, for the reason test runs are refused in `track`: `npm run dev`
 * talks to the production project, so every local session wrote real rows. Over the 14 days to
 * Oct 10, 2026 that was 234 of the 286 `app_error` rows, every one a hot-reload crash against
 * localhost:5173 (a half-saved file, "is not defined"), which buried the readers' crashes under
 * the owner's and padded every session count on /admin. `localStorage.sdDevTrack = '1'` lets a
 * dev build send anyway, for watching a new event arrive; it is read only under DEV, so it does
 * nothing in production.
 */
function devSilenced(): boolean {
  if (!import.meta.env.DEV) return false
  try { return localStorage.getItem('sdDevTrack') !== '1' } catch { return true }
}

/** Every reason a row must not be written: a test run, automation, a crawler, or the dev server. */
export function silenced(): boolean {
  return import.meta.env.MODE === 'test' || automated() || crawler() || devSilenced()
}

export function trackImpression(event: EventName, props: Record<string, unknown> = {}, key = ''): void {
  const id = `${event}|${key}`
  if (impressionsSent.has(id)) return
  impressionsSent.add(id)
  track(event, props)
}

/**
 * `track` for the moment a page is being left, when an ordinary request is canceled with it.
 *
 * A `keepalive` fetch straight to the REST endpoint (postOnExit), because that is the one kind the
 * browser lets outlive the page and supabase-js has no way to ask for it per call. This row is
 * signed out on purpose (`user_id` null): reading the session is async, there is no time left to
 * wait for it, and what this carries (see webVitals.ts) is about the page, not the person. Best
 * effort: a report the browser drops is one missing sample.
 */
export function trackOnExit(event: EventName, props: Record<string, unknown> = {}): void {
  if (silenced()) return
  try {
    // Rides out with whatever the queue still holds, so the exit costs one request, not two.
    events().flushOnExit({
      event: String(event).slice(0, 64), props, path: window.location.pathname,
      user_id: null, session_id: sessionId(),
    })
  } catch {
    /* analytics must never throw */
  }
}

// The reader's access token as last read by `track`, for the exit flush, which has no time to ask
// for it. The insert policy is `user_id is null or user_id = auth.uid()`, so a row naming a reader
// must be sent under that reader's token. Without one, those rows go signed out rather than
// sinking the whole batch on the policy.
let lastToken: string | null = null

function postOnExit(rows: EventRow[]): void {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (!url || !key) return
  const token = lastToken
  const body = token ? rows : rows.map(r => (r.user_id ? { ...r, user_id: null } : r))
  fetch(`${url}/rest/v1/events`, {
    method: 'POST',
    keepalive: true,
    headers: {
      apikey: key, Authorization: `Bearer ${token ?? key}`,
      'Content-Type': 'application/json', Prefer: 'return=minimal',
    },
    body: JSON.stringify(body),
  }).catch(() => {})
}

let queue: ReturnType<typeof createEventQueue> | null = null

const READER_INPUT = ['pointerdown', 'pointermove', 'touchstart', 'wheel', 'keydown'] as const
const READER_AFTER_MS = 10_000

/** Before the page reloads itself (staleBuild.ts): see `dropWaiting` in eventQueue.ts. */
export function dropUnconfirmedEvents(): void { queue?.dropWaiting() }

/** The page's one queue, created on first use with its exit listeners. */
function events(): ReturnType<typeof createEventQueue> {
  if (queue) return queue
  const q = createEventQueue(
    rows => {
      // Normalize the query builder to a real promise so a network rejection can't
      // surface as an unhandled rejection.
      Promise.resolve(supabase.from('events').insert(rows))
        .then(({ error }) => { if (error) console.warn('[analytics] track failed:', error.message) })
        .catch(() => {})
    },
    postOnExit,
    1000,
    true,
  )
  // `visibilitychange` to hidden is the last event a phone reliably delivers (a tab switched
  // away from may never see `pagehide`); `pagehide` covers a desktop closing the tab.
  try {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') q.flushOnExit() })
    window.addEventListener('pagehide', () => q.flushOnExit())
    // What a person does and a crawler does not (eventQueue.ts). `scroll` is left out because the app
    // scrolls itself; `isTrusted` is false for an event a script made.
    const seen = (e?: Event) => {
      if (e && !e.isTrusted) return
      for (const n of READER_INPUT) window.removeEventListener(n, seen, true)
      q.release()
    }
    for (const n of READER_INPUT) window.addEventListener(n, seen, { capture: true, passive: true })
    // Someone reading without touching anything still counts, counted only while the page is in front.
    let front = 0
    const tick = setInterval(() => {
      if (document.visibilityState === 'visible') front += 1000
      if (front >= READER_AFTER_MS) { clearInterval(tick); seen() }
    }, 1000)
  } catch { /* no DOM */ }
  queue = q
  return q
}

export function track(
  event: EventName,
  props: Record<string, unknown> = {},
  userId?: string | null,
): void {
  // NEVER FROM A TEST RUN. Vitest loads the real `.env`, so the client under test is the
  // production one, and every component test that fired an event inserted a real row: a full
  // suite run is ~130 sessions on path "/" with fixture ids like "g1". By Sep 24, 2026 that was
  // 600 of the day's 806 sessions and read as a traffic spike on /admin. MODE is a build-time
  // constant, so this is gone from the production bundle. Tests that care about an event mock
  // this module and never reach here. The dev server is refused for the same reason (`silenced`).
  if (silenced()) return
  try {
    const path = typeof window !== 'undefined' ? window.location.pathname : null

    // Queued, not sent: see eventQueue.ts.
    const write = (uid: string | null) => {
      events().push({ event: String(event).slice(0, 64), props, path, user_id: uid, session_id: sessionId() })
    }

    if (userId !== undefined) {
      write(userId)
    } else {
      // getSession reads the cached local session (no network round-trip).
      supabase.auth.getSession()
        .then(({ data }) => { lastToken = data.session?.access_token ?? null; write(data.session?.user?.id ?? null) })
        .catch(() => {})
    }
  } catch {
    /* analytics must never throw into a user action */
  }
}
