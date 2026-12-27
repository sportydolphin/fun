// Cloudflare Pages function for /wpbl and its tabs. Rewrites the page's Open Graph tags
// when the URL carries a ?player=<id> deep link, so a pasted player link unfurls as that
// player rather than as the site's one generic card.
//
// It has to cover `/wpbl/*`, not just `/wpbl` (see public/_routes.json). A player modal
// hangs off whichever tab you opened it from, so once the tabs became real paths the
// commonest share links of all (a player opened from the Stats leaders or a Teams roster,
// living at /wpbl/stats?player=…) stopped invoking this and silently fell back to the
// generic card. Nothing about the page looked wrong; only the unfurl did.
//
// Why this can't live in the app: unfurlers (iMessage, Slack, Discord, X) fetch the HTML
// and never run JS, so src/seo.ts, which sets its tags after React mounts, is invisible
// to them. Every URL on the site therefore serves the single static card baked into
// index.html. This fills in the player's name, team, and season line at the edge, before
// the HTML leaves Cloudflare.
//
// It is deliberately unable to break the page: missing env, a slow database, or an
// unexpected shape all return the untouched asset response. The SPA boots and opens the
// player modal exactly as before either way. This only changes what a crawler reads.
// The card's wording lives in src/wpbl/ogCard.ts, where it is unit-tested.
import { wpblPlayerCard, wpblPlayerTitle, wpblPoolDescription, type WpblCardBatting, type WpblCardPitching, type WpblPlayerCard } from '../../src/wpbl/ogCard'
import type { WpblDatedSeasonGame } from '../../src/wpbl/season'
import { askClubs, askDescription, askIndexed, askSlugFor, askTitle, readAskSlug, WPBL_ASK_PREVIEWS_PATH, type AskPreviews, type WpblAskLeader } from '../../src/wpbl/ask'
// The slug rules come from the app's own module rather than being restated here. Two
// implementations of "what is this player's URL" is precisely the drift that src/wpbl/slug.ts
// was split out to prevent, and the failure mode is silent: the edge would 404 a player the
// app happily links to. routes.ts imports nothing but slug.ts, so it is safe at the edge.
import {
  wpblPlayerSlug, wpblPlayerSlugFromPath, findWpblPlayerBySlug, type WpblSluggable,
  wpblGameSlug, wpblGameSlugFromPath, findWpblGameBySlug,
  wpblCompareSlugFromPath, findWpblComparePair, WPBL_COMPARE_BASE, wpblCompareCanonicalPath,
  wpblWatchVideoIdFromPath, wpblWatchVideoPath, WPBL_WATCH_PAGE,
  wpblAskSlugFromPath, WPBL_ASK_BASE, wpblAskPath,
  wpblPhotoIdFromPath, wpblPhotoPath, WPBL_PHOTOS_PAGE, isWpblPhotoTagPage, isWpblPhotoSubmitPage,
  wpblReplayFromPath, wpblReplayTags, WPBL_REPLAY_BASE,
  wpblTeamPath, isWpblPlayersIndex, WPBL_PLAYERS_INDEX,
} from '../../src/wpbl/routes'
import { wpblGameFallbackHtml, wpblPlayerFallbackHtml, wpblPlayerJsonLd, wpblPlayersIndexHtml, wpblAskFallbackHtml, jsonLdScript, type EdgeBatting, type EdgeLink, type EdgePitching } from '../../src/wpbl/edgePage'
import { playerLinkList, type WpblPlayerLinks } from '../../src/wpbl/playerLinks'
import { wpblGameCard, wpblCompareCard, wpblVideoCard, wpblPhotoCard, type WpblCardGame, type WpblCardTeam, type WpblCardVideo, type WpblCardPhoto, type WpblCompareSide } from '../../src/wpbl/ogCard'
// The roster/schedule reads, SITE and Env live in shareEdge so this handler and the short-link
// resolvers (functions/p, functions/g) cannot drift on how they read the same two tables.
// The tag rewrite is shared with the MLB section's function (src/lib/ogTags.ts).
import { rewriteOgTags, rewriteEdgeBody } from '../../src/lib/ogTags'
import { rewriteRoute } from '../../src/routeEdge'
import { readRosterEdge, readScheduleEdge, SITE, DATA_TIMEOUT_MS, type Env, type EdgePlayer } from '../../src/wpbl/shareEdge'
import { slugifyName } from '../../src/wpbl/slug'
import { countryName } from '../../src/intl/countries'
import { NEWS_DESK_PAGE, NEWS_PAGE, NEWS_RSS_PATH, NEWS_SITEMAP_PATH, isNewsSlug, newsStoryPath, newsStorySlugFromPath } from '../../src/wpbl/news/paths'
import { EDGE_NEWS_SELECT, RSS_ITEMS, newsCard, newsCardPlayer, newsFallbackHtml, newsJsonLd, newsPoster, newsRss, newsSitemap, type EdgeNewsRow } from '../../src/wpbl/newsEdge'

interface Ctx {
  request: Request
  env: Env
  next: () => Promise<Response>
}

// A shared link's ?player= is a wpbl_players UUID. Anything else (a stale link, a probe)
// goes straight through to the untouched page, unqueried.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Legacy `?view=` value → the path that replaced it. Spelled out here rather than imported
// from src/wpbl/routes.ts because it has to include the values that are NO LONGER views:
// `tracking` folded into Stats back when Tracking stopped being its own tab, and a link
// carrying it must still land somewhere real rather than 301 to a 404.
const LEGACY_VIEW_PATHS: Record<string, string> = {
  home: '/wpbl',
  schedule: '/wpbl/schedule',
  standings: '/wpbl/standings',
  stats: '/wpbl/stats',
  teams: '/wpbl/teams',
  tracking: '/wpbl/stats',
}

export async function onRequestGet(context: Ctx): Promise<Response> {
  const { request, env, next } = context
  const url = new URL(request.url)

  // The section's tabs were `/wpbl?view=standings` until Aug 21, 2026 and are now real
  // paths. Fold the old spelling onto the new one so the links already in the wild keep
  // working and hand their ranking signal over: shared URLs, push-notification payloads
  // (shared/notifications.js), and anything a reader bookmarked. 301 rather than a rewrite
  // because there should be one URL per tab and this says which one won.
  //
  // Anything else on the query (?game=, ?player=) rides along untouched: a link can name
  // both a tab and an open modal, and dropping the modal here would quietly break every
  // shared game link that also carried a view.
  //
  // Matched at the section ROOT only, which is the only place the legacy form ever existed.
  // That guard is load-bearing rather than tidy: this handler serves the whole tab subtree
  // now, and `?view=tracking` is deliberately carried through the redirect (see below), so
  // without it /wpbl/stats?view=tracking would redirect to itself, forever.
  const legacyView = url.pathname === '/wpbl' ? url.searchParams.get('view') : null
  if (legacyView !== null && LEGACY_VIEW_PATHS[legacyView] !== undefined) {
    const to = new URL(url)
    to.pathname = LEGACY_VIEW_PATHS[legacyView]
    // `tracking` is the one value that keeps its param. It is not a tab any more, so the
    // path it maps to (/wpbl/stats) cannot express it: dropping it would land the reader on
    // Stats but not on the Tracked board they actually asked for. Every other value is fully
    // described by the path, so carrying it on would just be a duplicate of the URL.
    if (legacyView !== 'tracking') to.searchParams.delete('view')
    return Response.redirect(to.toString(), 301)
  }

  // ── Game pages ──────────────────────────────────────────────────────────────
  //
  // Canonical form is /wpbl/games/<date>-<away>-at-<home>; ?game=<uuid> is the spelling
  // Game Center shipped with and the one still sitting in shared links, push payloads and
  // the Discord bot's posts.
  const gameSlug = wpblGameSlugFromPath(url.pathname)
  const legacyGameId = url.searchParams.get('game')

  // Same guard, same reason, as the players directory below: public/_redirects has to route
  // this subtree with a wildcard because the valid slugs are the schedule, and Cloudflare's
  // `*` matches across slashes. Without this /wpbl/games/a/b answers 200 with the app shell.
  // /wpbl/games itself has no index and is not routed at all, so it 404s on its own.
  if (gameSlug === null && url.pathname.replace(/\/+$/, '').startsWith('/wpbl/games/')) {
    return notFound(context)
  }

  if (gameSlug !== null) {
    let schedule: { games: WpblCardGame[]; teams: WpblCardTeam[] }
    try {
      schedule = await readScheduleEdge(env)
    } catch {
      // Database unreachable. Same standing rule as the roster read: a page that renders
      // beats a 404 on a game that exists.
      return next()
    }
    const game = findWpblGameBySlug(gameSlug, schedule.games, schedule.teams)
    if (!game) return notFound(context)
    return withGameCard(context, game, schedule)
  }

  // ── Game replays ────────────────────────────────────────────────────────────
  // A short list in routes.ts, so nothing is looked up; any other address has no rule and 404s by itself.
  const replay = wpblReplayFromPath(url.pathname)
  if (replay) {
    const page = await next()
    if (!(page.headers.get('content-type') || '').includes('text/html')) return page
    const tags = wpblReplayTags(replay), canonical = `${SITE}${WPBL_REPLAY_BASE}/${replay.slug}`
    return rewriteEdgeBody(rewriteOgTags(page, { ...tags, url: canonical, image: null, imageAlt: '', ogType: 'article' }), { canonical, noindex: true, h1: tags.ogTitle })
  }

  // ── WPBL NOW ────────────────────────────────────────────────────────────────
  const news = await newsResponse(context, url)
  if (news) return news

  // ── Photo pages ─────────────────────────────────────────────────────────────
  //
  // /wpbl/photos/<uuid>, the video pages' twin: a wildcard in public/_redirects, so anything else
  // under /wpbl/photos/ that is not one of its two named siblings 404s here, and an id naming no
  // published photo does too. RLS hands the anon key approved rows only, so an unpublished photo's
  // id is a 404 like a typo.
  const photoId = wpblPhotoIdFromPath(url.pathname)
  if (photoId === null && url.pathname.replace(/\/+$/, '').startsWith(`${WPBL_PHOTOS_PAGE}/`)
    && !isWpblPhotoTagPage(url.pathname) && !isWpblPhotoSubmitPage(url.pathname)) {
    return notFound(context)
  }
  if (photoId !== null) {
    let row: WpblCardPhoto | null
    try {
      row = await readPhotoEdge(photoId, env)
    } catch {
      return next()
    }
    if (!row) return notFound(context)
    const page = await next()
    if (!(page.headers.get('content-type') || '').includes('text/html')) return page
    return rewriteOgTags(page, { ...wpblPhotoCard(row), url: `${SITE}${wpblPhotoPath(row.id)}`, ogType: 'article' })
  }

  // ── Video pages ─────────────────────────────────────────────────────────────
  //
  // /wpbl/watch/<YouTube id>, a wildcard in public/_redirects for the usual reason: the valid ids are
  // the table. Same soft-404 guard, and the same standing rule that an unreachable database serves
  // the page rather than a 404 on a video that exists.
  const watchVideoId = wpblWatchVideoIdFromPath(url.pathname)
  if (watchVideoId === null && url.pathname.replace(/\/+$/, '').startsWith(`${WPBL_WATCH_PAGE}/`)) {
    return notFound(context)
  }
  if (watchVideoId !== null) {
    let row: WpblCardVideo | null
    try {
      row = await readWatchVideoEdge(watchVideoId, env)
    } catch {
      return next()
    }
    if (!row) return notFound(context)
    return withVideoCard(context, row)
  }

  // ── Answer pages ────────────────────────────────────────────────────────────
  //
  // /wpbl/ask/<the question in words>, a wildcard in public/_redirects because the valid slugs are
  // every ranking the parser reads with a year. The same soft-404 guard as the pages above: a path
  // that is not a slug, words that ask no ranking, or a season with no final is a real 404 here,
  // before the rewrite would serve the shell with a 200. The parser is the app's own
  // (src/wpbl/ask.ts), so the edge and the page cannot disagree about what an address asks; the
  // team names come from the database because wpbl/constants.ts carries the logos.
  const askSlug = wpblAskSlugFromPath(url.pathname)
  if (askSlug === null && url.pathname.replace(/\/+$/, '').startsWith(`${WPBL_ASK_BASE}/`)) {
    return notFound(context)
  }
  if (askSlug !== null) {
    let schedule: Awaited<ReturnType<typeof readScheduleEdge>>
    try {
      schedule = await readScheduleEdge(env)
    } catch {
      return next() // a page that renders beats a 404 on an address that may well be valid
    }
    const ask = readAskSlug(askSlug, askClubs(schedule.teams))
    // A season is on record once it has a final, as `seasonsOnRecord` decides in the app.
    const onRecord = !!ask && schedule.games.some(g => g.status === 'final' && g.game_date.startsWith(`${ask.season}-`))
    if (!onRecord) return notFound(context)
    return withAskCard(context, ask, askSlug, schedule)
  }

  // ── Comparison pages ────────────────────────────────────────────────────────
  //
  // /wpbl/compare/<a>-vs-<b>. Two jobs here, and the subtree is routed with a wildcard in
  // public/_redirects for the same reason the two above are: the valid slugs are the roster
  // squared and cannot be enumerated in that file.
  //
  // FIRST, the same soft-404 guard. Cloudflare's `*` matches across slashes, so without this
  // every /wpbl/compare/a/b answers 200 with the app shell, and a pair naming nobody is an
  // indexable page about two players who do not exist. There are 13,000 ways to misspell one
  // of these URLs and only 6,903 real ones.
  //
  // SECOND, resolve the pair so a slug naming nobody 404s instead of rendering an empty page.
  // It no longer 301s the reversed order onto the alphabetical one: both orders are real URLs
  // now, so the reader's chosen order survives a shared link and a reload, and the near-duplicate
  // is handled instead by the rel=canonical the page declares (Compare.tsx / seo.ts), which is
  // where that job belongs. Both spellings point at the same alphabetical canonical, so they are
  // one page to a search engine without either being refused.
  const compareSlug = wpblCompareSlugFromPath(url.pathname)
  if (compareSlug === null && url.pathname.replace(/\/+$/, '').startsWith(`${WPBL_COMPARE_BASE}/`)) {
    return notFound(context)
  }
  if (compareSlug !== null) {
    let roster: WpblSluggable[]
    try {
      roster = await readRosterEdge(env)
    } catch {
      // Database unreachable. Same standing rule as everywhere else in this file: a page that
      // renders beats a 404 on a comparison that is perfectly valid.
      return next()
    }
    const pair = findWpblComparePair(compareSlug, roster)
    // Not a pair. That is either one player (the picker with a slot filled, which is a real
    // state and renders) or nobody, which is a 404 like any other slug naming nobody.
    if (!pair) {
      if (!findWpblPlayerBySlug(compareSlug, roster)) return notFound(context)
      return next()
    }
    return withCompareCard(context, pair, roster)
  }

  // ── Player pages ────────────────────────────────────────────────────────────
  //
  // Canonical form is /wpbl/players/<slug>; ?player=<uuid> is the legacy spelling that
  // shared links, the Discord bot's /player command and old bookmarks still carry.
  const slug = wpblPlayerSlugFromPath(url.pathname)
  const legacyPlayerId = url.searchParams.get('player')

  // Anything under /wpbl/players/ that is not a single slug segment: /wpbl/players/a/b,
  // /wpbl/players//, and so on. The slug parser rightly refuses to read these as a player,
  // but refusing is not enough on its own: public/_redirects has to route this directory
  // with a wildcard (the valid slugs live in the database and cannot be enumerated there),
  // and Cloudflare's `*` matches across slashes. So without this the fall-through would hand
  // back the app shell with a 200, which is the soft 404 all of this exists to prevent.
  // Trailing slashes are stripped first so that /wpbl/players/ reads as the index (which
  // _redirects 301s onto /wpbl/players) rather than as an empty slug, which this would
  // otherwise turn into a 404 on a page that exists.
  if (slug === null && url.pathname.replace(/\/+$/, '').startsWith('/wpbl/players/')) {
    return notFound(context)
  }

  if (slug !== null) {
    let player: EdgePlayer | null
    try {
      player = findWpblPlayerBySlug(slug, await readRosterEdge(env))
    } catch {
      // Database unreachable. Fall through and let the SPA try: a page that renders is a
      // better outcome than a 404 on a player who exists, and this file's standing rule is
      // that it must never be the reason something breaks.
      return next()
    }
    // A slug that names nobody is a real 404, not the app shell with an empty modal. Without
    // this, /wpbl/players/anything would answer 200 and the whole soft-404 problem that
    // public/_redirects exists to close would reopen one directory down.
    if (!player) return notFound(context)
    if (player.pool) return withPoolCard(context, player, player.pool, url)
    return withCard(context, player.id, url)
  }

  // The players index: the one page that links every player page, so it says so in its first
  // HTML too. Without this the links exist only once the app has rendered, and a crawler that
  // has not rendered yet sees no path from here to any player.
  if (isWpblPlayersIndex(url.pathname) && !legacyPlayerId) {
    let links: EdgeLink[] | null = null
    try {
      const roster = await readRosterEdge(env)
      links = roster.map(p => ({ name: p.name, path: `${WPBL_PLAYERS_INDEX}/${wpblPlayerSlug(p, roster)}` }))
    } catch { /* the page stands without the list */ }
    const page = await next()
    if (!links) return rewriteRoute(page, url, SITE)
    // The list goes in second, so it lands under the heading and above the page's own text.
    return rewriteEdgeBody(rewriteRoute(page, url, SITE), { afterH1: wpblPlayersIndexHtml(links) })
  }

  if (legacyPlayerId && UUID_RE.test(legacyPlayerId)) {
    // Hand the old URL's ranking signal to the new one. Best-effort: if the roster read
    // fails we simply serve the page as before rather than bouncing the reader nowhere.
    try {
      const roster = await readRosterEdge(env)
      const player = roster.find(p => p.id === legacyPlayerId)
      if (player) {
        const to = new URL(url)
        to.pathname = `/wpbl/players/${wpblPlayerSlug(player, roster)}`
        to.searchParams.delete('player')
        return Response.redirect(to.toString(), 301)
      }
    } catch { /* fall through to the un-redirected page */ }
    return withCard(context, legacyPlayerId, url)
  }

  // Deliberately last. A reader who opened a player FROM a game holds
  // /wpbl/players/<slug>?game=<uuid>, where the PLAYER owns the page and the game is state
  // laid on top of it; redirecting that to the game would throw away the page they shared.
  // Everything with a player in it has already returned above, so reaching here means the
  // game is the only thing this URL names.
  if (legacyGameId && UUID_RE.test(legacyGameId)) {
    try {
      const schedule = await readScheduleEdge(env)
      const game = schedule.games.find(g => g.id === legacyGameId)
      if (game) {
        const to = new URL(url)
        to.pathname = `/wpbl/games/${wpblGameSlug(game, schedule.teams, schedule.games)}`
        to.searchParams.delete('game')
        return Response.redirect(to.toString(), 301)
      }
    } catch { /* fall through to the un-redirected page */ }
  }

  return rewriteRoute(await next(), url, SITE)
}

/** One video's row, or null when no video has this id. Throws when the database cannot say. */
async function readWatchVideoEdge(videoId: string, env: Env): Promise<WpblCardVideo | null> {
  const base = env.VITE_SUPABASE_URL || env.SUPABASE_URL
  const key = env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY
  if (!base || !key) throw new Error('no supabase binding')
  const res = await fetch(`${base.replace(/\/+$/, '')}/rest/v1/wpbl_videos?select=video_id,title,kind,is_short,thumbnail_url&video_id=eq.${encodeURIComponent(videoId)}&limit=1`, {
    headers: { apikey: key, authorization: `Bearer ${key}`, accept: 'application/json' },
    signal: AbortSignal.timeout(DATA_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`postgrest ${res.status}`)
  return ((await res.json()) as WpblCardVideo[])[0] ?? null
}

/** One published photo's row, or null when none has this id. Throws when the database cannot say. */
async function readPhotoEdge(photoId: string, env: Env): Promise<WpblCardPhoto | null> {
  const base = env.VITE_SUPABASE_URL || env.SUPABASE_URL
  const key = env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY
  if (!base || !key) throw new Error('no supabase binding')
  const res = await fetch(`${base.replace(/\/+$/, '')}/rest/v1/wpbl_fan_photos?select=id,full_url,width,height,caption,credit&approved=eq.true&id=eq.${encodeURIComponent(photoId)}&limit=1`, {
    headers: { apikey: key, authorization: `Bearer ${key}`, accept: 'application/json' },
    signal: AbortSignal.timeout(DATA_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`postgrest ${res.status}`)
  return ((await res.json()) as WpblCardPhoto[])[0] ?? null
}

/** Fetch the page, then rewrite its Open Graph tags to describe this video. */
async function withVideoCard(context: Ctx, row: WpblCardVideo): Promise<Response> {
  const page = await context.next()
  if (!(page.headers.get('content-type') || '').includes('text/html')) return page
  return rewriteOgTags(page, {
    ...wpblVideoCard(row),
    url: `${SITE}${wpblWatchVideoPath(row.video_id)}`,
    ogType: 'video.other',
  })
}

/** Fetch the page, then rewrite its Open Graph tags to describe this game. */
async function withGameCard(
  context: Ctx,
  game: WpblCardGame,
  schedule: { games: WpblCardGame[]; teams: WpblCardTeam[] },
): Promise<Response> {
  // Read beside the page, not after it, and only for a game that is over.
  const [page, box] = await Promise.all([context.next(), game.status === 'final' ? readBoxEdge(game.id, context.env) : null])
  if (!(page.headers.get('content-type') || '').includes('text/html')) return page

  const card = wpblGameCard(game, schedule.teams)
  const pathOf = (g: WpblCardGame) => `/wpbl/games/${wpblGameSlug(g, schedule.teams, schedule.games)}`
  const pair = new Set([game.home_team_id, game.away_team_id])
  const canonical = `${SITE}${pathOf(game)}`
  return rewriteEdgeBody(rewriteOgTags(page, {
    ...card,
    // Canonical, not the URL as requested: a trailing slash or an old ?game= spelling must
    // not become the identity an unfurler or a crawler records for this page.
    url: canonical,
    // No per-game art, so index.html's default cover stays in place untouched. That is a
    // deliberate omission rather than a gap to fill later: a face is what people share, a
    // box score is not, and a generated image per game would be 41 of them a season for a
    // card nobody looks at.
    image: null,
    imageAlt: '',
    ogType: 'article',
  }), {
    canonical,
    h1: card.ogTitle,
    afterH1: wpblGameFallbackHtml({
      description: card.description,
      teams: [game.away_team_id, game.home_team_id].map(id => {
        const t = schedule.teams.find(x => x.id === id)
        return { id, name: t ? `${t.city} ${t.name}` : id, path: t ? wpblTeamPath(t, schedule.teams) : null }
      }),
      box,
      player: id => {
        const p = box?.roster.find(x => x.id === id)
        return p && box ? { name: p.name, path: `${WPBL_PLAYERS_INDEX}/${wpblPlayerSlug(p, box.roster)}` } : null
      },
      meetings: schedule.games
        .filter(g => g.id !== game.id && pair.has(g.home_team_id) && pair.has(g.away_team_id) && g.game_date.slice(0, 4) === game.game_date.slice(0, 4))
        .sort((a, b) => a.game_date.localeCompare(b.game_date))
        .map(g => ({ name: wpblGameCard(g, schedule.teams).ogTitle, path: pathOf(g) })),
    }),
  })
}

/** A finished game's lines and the names on them, or null: the page stands without them. */
async function readBoxEdge(gameId: string, env: Env): Promise<{ batting: EdgeBatting[]; pitching: EdgePitching[]; roster: WpblSluggable[] } | null> {
  try {
    const [batting, pitching, roster] = await Promise.all([
      readAnon<EdgeBatting>(env, `wpbl_batting_lines?select=player_id,team_id,ab,r,h,doubles,triples,hr,rbi,bb,so,sb&game_id=eq.${gameId}&order=batting_order`),
      readAnon<EdgePitching>(env, `wpbl_pitching_lines?select=player_id,team_id,outs,h,r,er,bb,so&game_id=eq.${gameId}&order=gs.desc,outs.desc`),
      readRosterEdge(env),
    ])
    return { batting, pitching, roster }
  } catch {
    return null
  }
}

/**
 * An answer page with its title, description, canonical and robots filled in, and for a page in the
 * indexed set its top three in the description and the first-pass HTML. The three come from the
 * build (`WPBL_ASK_PREVIEWS_PATH`, written daily by scripts/build-ask-previews.ts), never from a
 * board built here; a page outside the file, or a file that cannot be read, gets the title alone.
 * The robots rule is `askIndexed`, the one the page and the sitemap use.
 */
async function withAskCard(
  context: Ctx,
  ask: WpblAskLeader,
  slug: string,
  schedule: { games: WpblCardGame[]; teams: WpblCardTeam[] },
): Promise<Response> {
  const canonicalSlug = askSlugFor(ask, askClubs(schedule.teams))
  // The newest year with a final, as `currentSeason` decides in the app, by the date the way the
  // on-record check above reads it.
  const finals = schedule.games.filter(g => g.status === 'final').map(g => Number(g.game_date.slice(0, 4)))
  // A variant spelling is indexable too, with the canonical naming the page (AskPage says why).
  const indexed = askIndexed(ask, finals.length ? Math.max(...finals) : null)
  const [page, previews] = await Promise.all([context.next(), indexed ? readAskPreviews(context) : Promise.resolve(null)])
  if (!(page.headers.get('content-type') || '').includes('text/html')) return page
  const preview = previews && previews.season === ask.season && canonicalSlug ? previews.pages[canonicalSlug] ?? null : null
  const title = askTitle(ask, id => schedule.teams.find(t => t.id === id)?.name ?? null)
  const canonical = `${SITE}${wpblAskPath(canonicalSlug ?? slug)}`
  return rewriteEdgeBody(rewriteOgTags(page, {
    title: `${title} | WPBL | sportydolphin.fun`,
    ogTitle: title,
    description: askDescription(title, preview?.top ?? []),
    url: canonical,
    image: null,
    imageAlt: '',
    ogType: 'article',
  }), {
    canonical,
    noindex: !indexed,
    h1: title,
    ...(preview ? { afterH1: wpblAskFallbackHtml(preview.column, preview.top) } : {}),
  })
}

/** The previews file from the build, or null when it cannot be read. */
async function readAskPreviews(context: Ctx): Promise<AskPreviews | null> {
  try {
    const url = new URL(context.request.url)
    url.pathname = WPBL_ASK_PREVIEWS_PATH
    url.search = ''
    const res = await context.env.ASSETS?.fetch(new Request(url.toString()))
    return res?.ok ? (await res.json()) as AskPreviews : null
  } catch {
    return null
  }
}

/** Fetch the page, then rewrite its Open Graph tags to describe this pair. Any failure in the
 *  reads leaves the page exactly as it was, like every other card in this file. */
async function withCompareCard(context: Ctx, pair: [WpblSluggable, WpblSluggable], roster: WpblSluggable[]): Promise<Response> {
  const page = await context.next()
  if (!(page.headers.get('content-type') || '').includes('text/html')) return page
  let sides: [WpblCompareSide, WpblCompareSide] | null
  let games: WpblDatedSeasonGame[] = []
  try {
    ({ sides, games } = await resolveCompare(pair, context.env))
  } catch {
    sides = null
  }
  if (!sides) return page
  const card = wpblCompareCard(sides[0], sides[1], games)
  const url = new URL(context.request.url)
  return rewriteOgTags(page, {
    ...card,
    // The alphabetical spelling, which both orders declare as their rel=canonical.
    url: `${SITE}${wpblCompareCanonicalPath(pair[0], pair[1], roster)}`,
    // The team-pair art, checked present first like a player's card; without it the site's
    // default cover stays, which is still a correct 1200x630 image.
    image: card.cardPath ? await cardUrl(card.cardPath, context.env, url) : null,
    imageAlt: `${sides[0].player.name} vs ${sides[1].player.name}`,
    ogType: 'article',
  })
}

/** Fetch the page, then rewrite its Open Graph tags to describe this player. */
async function withCard(context: Ctx, playerId: string, url: URL): Promise<Response> {
  const page = await context.next()
  if (!(page.headers.get('content-type') || '').includes('text/html')) return page

  let card: Resolved | null
  try {
    card = await resolvePlayer(playerId, context.env, url)
  } catch {
    card = null // stale id, database hiccup, timeout: the static card is a fine fallback
  }
  if (!card) return page
  const profile = {
    name: card.name, subject: card.subject, description: card.description, url: card.url,
    teamName: card.teamName, teamPath: card.teamPath, image: card.image, teammates: card.teammates,
    sameAs: card.sameAs,
  }
  return rewriteEdgeBody(rewriteOgTags(page, { ...card, ogType: 'profile' }), {
    canonical: card.url,
    jsonLdScript: jsonLdScript(wpblPlayerJsonLd(profile, SITE), new URL(card.url).pathname),
    h1: card.name,
    afterH1: wpblPlayerFallbackHtml(profile),
  })
}

/** A draft pool addition's tags: no WPBL card to read, so the name and what the page holds. */
async function withPoolCard(context: Ctx, player: WpblSluggable, pool: NonNullable<EdgePlayer['pool']>, url: URL): Promise<Response> {
  const page = await context.next()
  if (!(page.headers.get('content-type') || '').includes('text/html')) return page
  const canonical = `${SITE}${url.pathname.replace(/\/+$/, '')}`
  const description = wpblPoolDescription(player.name, pool.country ? countryName(pool.country) : null, pool.worldCup)
  return rewriteEdgeBody(rewriteOgTags(page, {
    title: wpblPlayerTitle(player.name, null), ogTitle: `${player.name} · 2027 Draft pool`, description,
    url: canonical, image: null, imageAlt: null, ogType: 'profile',
  }), { canonical, h1: player.name })
}

/** One read as the public, or a throw when the database cannot say. */
async function readAnon<T>(env: Env, query: string): Promise<T[]> {
  const base = env.VITE_SUPABASE_URL || env.SUPABASE_URL
  const key = env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY
  if (!base || !key) throw new Error('no supabase binding')
  const res = await fetch(`${base.replace(/\/+$/, '')}/rest/v1/${query}`, {
    headers: { apikey: key, authorization: `Bearer ${key}`, accept: 'application/json' },
    signal: AbortSignal.timeout(DATA_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`postgrest ${res.status}`)
  return (await res.json()) as T[]
}

const newsIsPublic = async (env: Env) =>
  (await readAnon<{ is_public: boolean }>(env, 'news_settings?select=is_public&limit=1'))[0]?.is_public === true

const readNews = (env: Env, query: string, select = EDGE_NEWS_SELECT) =>
  readAnon<EdgeNewsRow>(env, `news_posts?select=${select}&status=eq.published&${query}`)

/**
 * Everything under /wpbl/news, or null for a path that is not the news desk's.
 *
 * The anon key reads no story until launch, so a story it cannot read is one of two things, and
 * `news_settings.is_public` says which: hidden (serve the page, noindexed, and let the reader's own
 * sign-in decide) or not there (a real 404). An unreachable database serves the page, as everywhere
 * in this file.
 */
async function newsResponse(context: Ctx, url: URL): Promise<Response | null> {
  const { env, next } = context
  const path = url.pathname.replace(/\/+$/, '')

  if (path === NEWS_RSS_PATH || path === NEWS_SITEMAP_PATH) {
    const rss = path === NEWS_RSS_PATH
    let rows: EdgeNewsRow[]
    try {
      const [open, all] = await Promise.all([
        newsIsPublic(env),
        // PostgREST answers 1000 rows at most, far past what one season of stories reaches.
        rss ? readNews(env, `order=published_at.desc,id&limit=${RSS_ITEMS}`)
          : readNews(env, 'order=published_at.desc,id&limit=1000', 'slug,published_at,edited_at'),
      ])
      if (!open) return notFound(context)
      rows = all
    } catch {
      // Not an empty feed, which a reader takes as every story withdrawn.
      return new Response('Unavailable', { status: 503, headers: { 'content-type': 'text/plain', 'retry-after': '300' } })
    }
    return new Response(rss ? newsRss(rows, SITE) : newsSitemap(rows, SITE), {
      headers: { 'content-type': rss ? 'application/rss+xml; charset=utf-8' : 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=600' },
    })
  }

  // The preview's spelling, still in shared links. Only a story the public can read moves: a draft's
  // address is this one for good.
  const old = path === NEWS_PAGE ? url.searchParams.get('story') : null
  if (old !== null && isNewsSlug(old)) {
    try {
      if ((await readNews(env, `slug=eq.${old}&limit=1`, 'slug')).length === 0) return next()
    } catch {
      return next()
    }
    const to = new URL(url)
    to.pathname = newsStoryPath(old)
    to.searchParams.delete('story')
    // 302: a browser keeps a 301, and after a takedown it would send the story's writer to a 404.
    return Response.redirect(to.toString(), 302)
  }

  if (path === NEWS_DESK_PAGE || !path.startsWith(`${NEWS_PAGE}/`)) return null
  const slug = newsStorySlugFromPath(path)
  if (slug === null) return notFound(context)

  let row: EdgeNewsRow | undefined
  let open: boolean
  try {
    const [rows, isPublic] = await Promise.all([readNews(env, `slug=eq.${slug}&limit=1`), newsIsPublic(env)])
    row = rows[0]
    open = isPublic
  } catch {
    return next()
  }
  if (open && !row) return notFound(context)
  const page = await next()
  if (!(page.headers.get('content-type') || '').includes('text/html')) return page
  if (!open || !row) return rewriteEdgeBody(page, { noindex: true })

  const canonical = `${SITE}${newsStoryPath(row.slug)}`
  const { image, imageSize } = await newsImage(row, env, url)
  return rewriteEdgeBody(rewriteOgTags(page, { ...newsCard(row), url: canonical, image, imageSize }), {
    canonical, h1: row.title, afterH1: newsFallbackHtml(row), jsonLdScript: jsonLdScript(newsJsonLd(row, SITE, image), newsStoryPath(row.slug)),
  })
}

/** A story's share image: its video's poster, else the share card of the one player it is about,
 *  else null for the site's own cover. */
async function newsImage(row: EdgeNewsRow, env: Env, url: URL): Promise<{ image: string | null; imageSize?: { width: number; height: number } }> {
  try {
    const poster = newsPoster(row)
    // Asked first: YouTube has no large poster for some videos, and the size tags must tell the truth.
    if (poster && (await fetch(poster, { method: 'HEAD', signal: AbortSignal.timeout(DATA_TIMEOUT_MS) })).ok) {
      return { image: poster, imageSize: { width: 1280, height: 720 } }
    }
    const id = newsCardPlayer(row)
    const player = id && (await readAnon<{ name: string }>(env, `wpbl_players?select=name&id=eq.${id}&limit=1`))[0]
    return { image: player ? await cardUrl(`/cards/${slugifyName(player.name)}.webp`, env, url) : null }
  } catch {
    return { image: null }
  }
}

/** The site's real 404 page, with a real 404 status. */
async function notFound(context: Ctx): Promise<Response> {
  const url = new URL(context.request.url)
  url.pathname = '/404.html'
  url.search = ''
  const page = await context.env.ASSETS?.fetch(new Request(url.toString(), { headers: context.request.headers }))
  if (!page) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } })
  return new Response(page.body, { status: 404, headers: page.headers })
}

// ─── Data ──────────────────────────────────────────────────────────────────────
//
// The roster and schedule reads moved to src/wpbl/shareEdge.ts so the short-link resolvers
// share them; `resolvePlayer` below keeps its own reads because it fetches the four extra
// tables a player card needs (batting, pitching, and the season games for the season line),
// which nothing else wants.

interface PlayerRow { id: string; name: string; position: string | null; team_id: string | null; links?: WpblPlayerLinks | null }
interface TeamRow { id: string; city: string; name: string }
interface Resolved extends WpblPlayerCard {
  url: string; image: string | null; imageAlt: string
  name: string; teamName: string; teamPath: string | null; teammates: EdgeLink[]; sameAs: string[]
}


/** The two players' rows, teams and lines in one round of parallel reads: a pair costs the same
 *  number of requests as one player, the lines filtered with `in.(a,b)` and split here. */
async function resolveCompare(
  pair: [WpblSluggable, WpblSluggable],
  env: Env,
): Promise<{ sides: [WpblCompareSide, WpblCompareSide] | null; games: WpblDatedSeasonGame[] }> {
  const base = env.VITE_SUPABASE_URL || env.SUPABASE_URL
  const key = env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY
  if (!base || !key) return { sides: null, games: [] }
  const ids = pair.map(p => p.id)
  if (!ids.every(id => UUID_RE.test(id))) return { sides: null, games: [] }

  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), DATA_TIMEOUT_MS)
  const read = async <T>(query: string): Promise<T[]> => {
    const res = await fetch(`${base.replace(/\/+$/, '')}/rest/v1/${query}`, {
      headers: { apikey: key, authorization: `Bearer ${key}`, accept: 'application/json' },
      signal: abort.signal,
    })
    if (!res.ok) throw new Error(`postgrest ${res.status}`)
    return (await res.json()) as T[]
  }
  const inIds = `in.(${ids.join(',')})`
  type Line<T> = T & { player_id: string }
  let players: PlayerRow[], teams: TeamRow[], games: WpblDatedSeasonGame[]
  let batting: Line<WpblCardBatting>[], pitching: Line<WpblCardPitching>[]
  try {
    [players, teams, batting, pitching, games] = await Promise.all([
      read<PlayerRow>(`wpbl_players?select=id,name,position,team_id&id=${inIds}`),
      read<TeamRow>('wpbl_teams?select=id,city,name'),
      read<Line<WpblCardBatting>>(`wpbl_batting_lines?select=player_id,game_id,position,ab,r,h,doubles,triples,hr,rbi,bb,so,hbp,sb,cs,sf,sh&player_id=${inIds}`),
      read<Line<WpblCardPitching>>(`wpbl_pitching_lines?select=player_id,game_id,outs,h,r,er,bb,so,hr,decision,bf,gs&player_id=${inIds}`),
      read<WpblDatedSeasonGame>('wpbl_games?select=id,game_type,counts_in_standings,game_date,status'),
    ])
  } finally {
    clearTimeout(timer)
  }
  const side = (id: string): WpblCompareSide | null => {
    const player = players.find(p => p.id === id)
    if (!player) return null
    return {
      player,
      team: teams.find(t => t.id === player.team_id)?.city ?? null,
      teamId: player.team_id,
      batting: batting.filter(l => l.player_id === id),
      pitching: pitching.filter(l => l.player_id === id),
    }
  }
  const a = side(ids[0]), b = side(ids[1])
  return { sides: a && b ? [a, b] : null, games }
}

async function resolvePlayer(playerId: string, env: Env, url: URL): Promise<Resolved | null> {
  const base = env.VITE_SUPABASE_URL || env.SUPABASE_URL
  const key = env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY
  if (!base || !key) return null

  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), DATA_TIMEOUT_MS)
  const read = async <T>(query: string): Promise<T[]> => {
    const res = await fetch(`${base.replace(/\/+$/, '')}/rest/v1/${query}`, {
      headers: { apikey: key, authorization: `Bearer ${key}`, accept: 'application/json' },
      signal: abort.signal,
    })
    if (!res.ok) throw new Error(`postgrest ${res.status}`)
    return (await res.json()) as T[]
  }

  let players: PlayerRow[], teams: TeamRow[], batting: WpblCardBatting[], pitching: WpblCardPitching[]
  let games: WpblDatedSeasonGame[]
  try {
    [players, teams, batting, pitching, games] = await Promise.all([
      // The whole roster rather than this one player: og:url below needs to know whether
      // the name is unique before it can name the canonical slug, and 118 rows of four short
      // columns is not worth a second round trip to avoid.
      read<PlayerRow>('wpbl_players?select=id,name,position,team_id,links'),
      read<TeamRow>('wpbl_teams?select=id,city,name'),
      read<WpblCardBatting>(`wpbl_batting_lines?select=game_id,position,ab,r,h,doubles,triples,hr,rbi,bb,so,hbp,sb,cs,sf,sh&player_id=eq.${playerId}`),
      read<WpblCardPitching>(`wpbl_pitching_lines?select=game_id,outs,h,r,er,bb,so,hr,decision,bf,gs&player_id=eq.${playerId}`),
      // Three narrow columns over ~40 rows, so the card's season line can leave the
      // postseason out the same way every other surface does.
      read<WpblDatedSeasonGame>('wpbl_games?select=id,game_type,counts_in_standings,game_date,status'),
    ])
  } finally {
    clearTimeout(timer)
  }

  const roster = players
  const player = roster.find(p => p.id === playerId)
  if (!player) return null
  const team = teams.find(t => t.id === player.team_id)
  const teamName = team ? `${team.city} ${team.name}` : 'the WPBL'

  const card = wpblPlayerCard(player, teamName, batting, pitching, games)
  return {
    ...card,
    // og:url must be the canonical player page, not the URL that happened to be requested.
    // It used to point at ?player=<uuid>, which is now a 301 to this: an unfurler following
    // og:url would take a needless hop, and a search engine reading it would be told the
    // page's own identity is a redirect. `roster` is already in hand from slug resolution
    // upstream, so the uniqueness check costs nothing here.
    url: `${SITE}/wpbl/players/${wpblPlayerSlug(player, roster)}`,
    image: await cardUrl(card.cardPath, env, url),
    imageAlt: `${player.name}, ${teamName}`,
    name: player.name,
    teamName,
    teamPath: team ? wpblTeamPath(team, teams) : null,
    sameAs: playerLinkList(player.links).map(l => l.url),
    // The current roster, which is what "teammates" means on a page read today.
    teammates: team
      ? roster.filter(p => p.team_id === team.id && p.id !== player.id)
        .map(p => ({ name: p.name, path: `${WPBL_PLAYERS_INDEX}/${wpblPlayerSlug(p, roster)}` }))
        .sort((a, b) => a.name.localeCompare(b.name))
      : [],
  }
}

// The 1200x630 share card published at a stable path by
// scripts/vite-plugin-wpbl-images.mjs. Confirmed present before we point at it: an
// unmatched path falls through to the SPA's index.html with a 200, and aiming og:image at
// a page of HTML is worse than shipping no image at all. The check is answered by
// Cloudflare's own asset store, not the network.
//
// THE VERSION IS THE FILE'S ETAG. The path is stable and cached for a week, by Cloudflare and by
// every unfurler that keys on the image URL, so without it a regenerated card (a new photo, a new
// team) keeps unfurling as the old one until that week runs out.
async function cardUrl(path: string, env: Env, url: URL): Promise<string | null> {
  // No binding to check against (a local runner, a future platform change): point at it
  // anyway rather than drop the image for every player.
  let version = ''
  if (env.ASSETS) {
    try {
      const res = await env.ASSETS.fetch(new Request(`${url.origin}${path}`, { method: 'HEAD' }))
      if (!res.ok || !(res.headers.get('content-type') || '').startsWith('image/')) return null
      const tag = (res.headers.get('etag') || '').replace(/^W\//, '').replace(/[^a-z0-9]/gi, '').slice(0, 10)
      if (tag) version = `?v=${tag}`
    } catch {
      return null
    }
  }
  // Absolute and canonical: unfurlers resolve og:image against the origin they fetched,
  // and a link may be pasted from a deploy-preview host.
  return `${SITE}${path}${version}`
}
