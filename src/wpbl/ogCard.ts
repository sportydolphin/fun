// The words on a shared player link's preview card: the title, the season line, and the
// headshot path an unfurler (iMessage, Slack, Discord, X) shows when someone pastes a
// player's link.
//
// This lives under src/ rather than beside its only caller (the Cloudflare Pages function
// in functions/wpbl/) for two reasons: it is pure, so it can be unit-tested with the rest
// of the app instead of only by deploying, and it keeps the card's phrasing next to the
// aggregation it describes, so a change to how the player page reads (see PlayerDetail)
// has an obvious second place to follow.
import { sumBatting, sumPitching, plateAppearances, fmtRate, fmtTwo } from './stats'
import { currentSeasonOnly, cardSeason, type WpblDatedSeasonGame } from './season'
import { slugifyName } from './slug'
// From src/league, not constants.ts, which the Pages function must never import: it pulls in
// the team logos through import.meta.glob, which only Vite understands.
import { outsToIp } from '../league/innings'
import { displayPosition, leadsWithPitching, playedPosition } from './positions'
import type { WpblBattingLine, WpblPitchingLine, WpblLiveState } from './types'

// Only the columns the card needs. The Pages function selects exactly these, so a preview
// costs four narrow reads rather than whole box-score rows.
// `position` is here for the card's subject line rather than for any stat: it is what the
// player has actually been playing, which the roster does not always agree with.
// `game_id` is not shown anywhere on the card. It is here because the season line has to
// exclude postseason games, and a box-score line carries nothing else that says which game
// it belongs to.
export type WpblCardBatting = Pick<WpblBattingLine, 'game_id' | 'ab' | 'r' | 'h' | 'doubles' | 'triples' | 'hr' | 'rbi' | 'bb' | 'so' | 'hbp' | 'sb' | 'cs' | 'sf' | 'sh'>
  & Partial<Pick<WpblBattingLine, 'position'>>
// `bf` and `gs` are on this narrow list for the role rule rather than for anything the card
// prints: leadsWithPitching needs both to tell a shortstop who starts games on the mound from
// one who mopped up an inning. Drop either from the Pages function's select (see
// functions/wpbl/index.ts) and the rule silently falls back to the filed position.
export type WpblCardPitching = Pick<WpblPitchingLine, 'game_id' | 'outs' | 'h' | 'r' | 'er' | 'bb' | 'so' | 'hr' | 'decision' | 'bf' | 'gs'>
export interface WpblCardPlayer { id: string; name: string; position: string | null }

export interface WpblPlayerCard {
  title: string          // <title>: the browser tab and the search result
  ogTitle: string        // the unfurl's bold first line
  subject: string        // "CF · Boston Hunters": the position and team, for the edge-rendered page
  description: string
  cardPath: string       // /cards/<slug>.webp, published by the build; may not exist
}

export function wpblPlayerCard(
  player: WpblCardPlayer,
  teamName: string,
  batting: WpblCardBatting[],
  pitching: WpblCardPitching[],
  games: WpblDatedSeasonGame[],
): WpblPlayerCard {
  // A middot, not a comma: position codes are themselves comma-joined for a two-way
  // player ("RHP, UTL"), and "RHP, UTL, San Francisco Firebells" reads as one long list.
  const subject = [displayPosition(player.position, batting, games).label, teamName].filter(Boolean).join(' · ')
  return {
    title: wpblPlayerTitle(player.name, cardSeason(games)),
    ogTitle: `${player.name} · ${subject}`,
    subject,
    description: describeSeason(player, teamName, batting, pitching, games),
    cardPath: `/cards/${slugifyName(player.name)}.webp`,
  }
}

/** A player page's <title>, in one place for the edge and the app. They used to differ, so the HTML
 *  Google read first and the page it rendered afterwards disagreed about what the page was called,
 *  and "Lexi Hastings stats" matched neither as well as it matches this. */
export function wpblPlayerTitle(name: string, season: number | null): string {
  return `${name} Stats ${season != null ? `${season} ` : ''}| WPBL | sportydolphin.fun`
}

/** A draft pool addition's description: no WPBL season to tell, so what the page holds. Shared by
 *  the edge and the app, as the title is. */
export function wpblPoolDescription(name: string, country: string | null, worldCup: boolean): string {
  const from = country ? ` (${country})` : ''
  return worldCup
    ? `${name}${from}, in the 2027 WPBL Draft pool: Women's Baseball World Cup batting and pitching stats.`
    : `${name}${from}, in the 2027 WPBL Draft pool.`
}

// The season line, told the way the player page tells it: lead with the skill the player is
// actually here for. The rule itself is `leadsWithPitching` in positions.ts, shared with the
// page and the Discord card, so a starter who also takes at-bats unfurls as a pitcher and
// unfurls that way everywhere.
function describeSeason(
  player: WpblCardPlayer,
  teamName: string,
  allBatting: WpblCardBatting[],
  allPitching: WpblCardPitching[],
  games: WpblDatedSeasonGame[],
): string {
  // This season's lines only: the read is every game the player has played. See currentSeasonOnly.
  const batting = currentSeasonOnly(allBatting, games)
  const pitching = currentSeasonOnly(allPitching, games)
  // Zero-PA rows (a pinch-runner who scored, a defensive sub) would otherwise read as an
  // 0-for-0 game, the same reason the player page drops them.
  const batted = batting.filter(l => l.ab + l.bb + l.hbp + l.sf + l.sh > 0)
  // Both sides summed up front, because the role rule needs a number from each of them.
  const bt = sumBatting(batted as WpblBattingLine[], games)
  // ERA here is the league's per-9, always, and this function deliberately has no way to ask
  // for anything else. The reader of an unfurled card did not open the site and never chose a
  // basis; what they DID do is see a number somewhere that came from the league.
  const pt = sumPitching(pitching as WpblPitchingLine[], games)
  // Regular-season production, not raw line count: the lines include postseason rows but the
  // sums above drop them, so a side whose only appearance was in the playoffs is not a season to
  // describe and must not push a line of zeroes. Same fix as the player page.
  const hasBatting = plateAppearances(bt) > 0
  const hasPitching = pt.outs > 0 || pt.bf > 0
  const pitcherFirst = leadsWithPitching({
    position: player.position, played: playedPosition(player.position, batting, games), hasBatting, hasPitching,
    gs: pt.gs, bf: pt.bf, pa: plateAppearances(bt),
  })

  const tail = 'Full stat line, game log, and fielding.'
  if (pitcherFirst) {
    const record = pt.w || pt.l ? `${pt.w}–${pt.l}, ` : ''
    const saves = pt.s ? `, ${pt.s} SV` : ''
    return `${record}${fmtTwo(pt.era)} ERA and ${fmtTwo(pt.whip)} WHIP with ${pt.so} K in ${outsToIp(pt.outs)} IP over ${plural(pt.g, 'game')}${saves}. ${tail}`
  }
  if (hasBatting) {
    const t = bt
    const slash = `${fmtRate(t.avg)}/${fmtRate(t.obp)}/${fmtRate(t.slg)}`
    // A hitter with no homers and no RBI is described by what they did do, rather than by
    // two zeroes: an 0-for-3 card shouldn't read "with 0 HR and 0 RBI".
    const power = [t.hr ? `${t.hr} HR` : '', t.rbi ? `${t.rbi} RBI` : ''].filter(Boolean).join(' and ')
    const body = power ? `with ${power}` : `going ${t.h}-for-${t.ab}`
    return `${slash} ${body} in ${plural(t.g, 'game')}. ${tail}`
  }
  // Drafted, or on the roster but yet to appear. Still worth a real card.
  const role = player.position ? `${player.position} for the ${teamName}` : `On the ${teamName} roster`
  return `${role}. WPBL stats, game log, and bio, updated after every game.`
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

// ─── Compare cards ─────────────────────────────────────────────────────────────
//
// The same job for /wpbl/compare/<a>-vs-<b>. Compare was the fifth most-visited page in the
// section over the two weeks to Oct 10, 2026, and a shared pair unfurled as the site's generic
// card, which says nothing about either player. A pair is the thing people argue about, so the
// card names both and gives each one line, by the same role rule as the player card.

export interface WpblCompareSide {
  player: WpblCardPlayer
  /** Short team name, "San Francisco": two full names do not fit one description. */
  team: string | null
  /** The team's id ("SF"), for the pair art. Today's team, as the player card's is. */
  teamId: string | null
  batting: WpblCardBatting[]
  pitching: WpblCardPitching[]
}

export interface WpblCompareCard {
  title: string; ogTitle: string; description: string
  /** /cards/compare-<a>-<b>.webp, the team-pair art in the link's order, or null when either
   *  player has no team. Drawn by scripts/make-wpbl-share-cards.py under the same name. */
  cardPath: string | null
}

/** The pair art's path. Lowercased team ids, first player's team first, matching the script. */
export function compareCardPath(a: string | null, b: string | null): string | null {
  const ok = (id: string | null): id is string => !!id && /^[A-Za-z]+$/.test(id)
  return ok(a) && ok(b) ? `/cards/compare-${a.toLowerCase()}-${b.toLowerCase()}.webp` : null
}

/** One player's season in a phrase: ".312/.400/.500, 4 HR" or "3-1, 2.10 ERA, 40 K". Null for a
 *  player with no regular-season line yet, who is then named without numbers. */
export function seasonHeadline(
  player: WpblCardPlayer,
  allBatting: WpblCardBatting[],
  allPitching: WpblCardPitching[],
  games: WpblDatedSeasonGame[],
): string | null {
  const batting = currentSeasonOnly(allBatting, games)
  const pitching = currentSeasonOnly(allPitching, games)
  const batted = batting.filter(l => l.ab + l.bb + l.hbp + l.sf + l.sh > 0)
  const bt = sumBatting(batted as WpblBattingLine[], games)
  const pt = sumPitching(pitching as WpblPitchingLine[], games)
  const hasBatting = plateAppearances(bt) > 0
  const hasPitching = pt.outs > 0 || pt.bf > 0
  if (leadsWithPitching({
    position: player.position, played: playedPosition(player.position, batting, games), hasBatting, hasPitching,
    gs: pt.gs, bf: pt.bf, pa: plateAppearances(bt),
  })) {
    const record = pt.w || pt.l ? `${pt.w}–${pt.l}, ` : ''
    return `${record}${fmtTwo(pt.era)} ERA, ${pt.so} K`
  }
  if (!hasBatting) return null
  const slash = `${fmtRate(bt.avg)}/${fmtRate(bt.obp)}/${fmtRate(bt.slg)}`
  return bt.hr ? `${slash}, ${bt.hr} HR` : slash
}

export function wpblCompareCard(a: WpblCompareSide, b: WpblCompareSide, games: WpblDatedSeasonGame[]): WpblCompareCard {
  const season = cardSeason(games)
  const yr = season != null ? `${season} ` : ''
  const side = (s: WpblCompareSide) => {
    const line = seasonHeadline(s.player, s.batting, s.pitching, games)
    const who = s.team ? `${s.player.name} (${s.team})` : s.player.name
    return line ? `${who}: ${line}` : who
  }
  return {
    // The page's own title (Compare.tsx), so a search result and an unfurl agree.
    title: `${a.player.name} vs ${b.player.name}: ${yr}WPBL stats compared | sportydolphin.fun`,
    ogTitle: `${a.player.name} vs ${b.player.name}`,
    description: `${side(a)}. ${side(b)}. Their ${yr}seasons side by side.`,
    cardPath: compareCardPath(a.teamId, b.teamId),
  }
}

// ─── Game cards ────────────────────────────────────────────────────────────────
//
// The same job for /wpbl/games/<slug>. No generated art: the player cards are worth their
// pipeline because a face is the thing people share, and a box score is not. The site's
// default 1200x630 cover carries these, so the words are the whole card.

export interface WpblCardGame {
  id: string
  game_date: string
  home_team_id: string
  away_team_id: string
  status: string | null
  home_score: number | null
  away_score: number | null
  /** Read for one reason: settleGames() in gameOver.ts calls a game the league left sitting at
   *  "In Progress" so the unfurl serves the result rather than the preview. Not rendered. */
  live_state?: WpblLiveState | null
  final_by_rule?: boolean
}

export interface WpblCardTeam { id: string; city: string; name: string }

export interface WpblGameCard {
  title: string
  ogTitle: string
  description: string
}

/** 'Aug 23, 2026' from '2026-08-23', parsed by hand rather than through Date.
 *  `game_date` is a plain calendar date with no zone, and handing it to the Date
 *  constructor reads it as UTC midnight, which renders as the day BEFORE anywhere west of
 *  Greenwich. A share card that names the wrong day is worse than one that names none. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function wpblCardDate(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date ?? ''))
  if (!m) return ''
  const month = MONTHS[Number(m[2]) - 1]
  return month ? `${month} ${Number(m[3])}, ${m[1]}` : ''
}

export function wpblGameCard(game: WpblCardGame, teams: readonly WpblCardTeam[]): WpblGameCard {
  const club = (id: string) => teams.find(t => t.id === id) ?? null
  const home = club(game.home_team_id)
  const away = club(game.away_team_id)
  const homeNick = home?.name ?? game.home_team_id
  const awayNick = away?.name ?? game.away_team_id
  const homeFull = home ? `${home.city} ${home.name}` : game.home_team_id
  const awayFull = away ? `${away.city} ${away.name}` : game.away_team_id
  const when = wpblCardDate(game.game_date)
  const dateTail = when ? `, ${when}` : ''

  const final = game.status === 'final'
    && typeof game.home_score === 'number' && typeof game.away_score === 'number'

  if (!final) {
    // Scheduled, or in progress. A live game's score changes minute to minute and an unfurl
    // is cached by whoever fetched it, so a card claiming 3-1 in the fourth would still be
    // saying that a week later. The matchup is the part that stays true.
    const title = `${awayNick} at ${homeNick}${dateTail}: WPBL preview | sportydolphin.fun`
    return {
      title,
      ogTitle: `${awayNick} at ${homeNick}${dateTail}`,
      description:
        `${awayFull} at ${homeFull}${dateTail} in the Women's Pro Baseball League. `
        + 'Live score, lineups, box score and play-by-play.',
    }
  }

  // Winner first, which is how a result is spoken and how every scoreboard prints it.
  const homeWon = (game.home_score as number) > (game.away_score as number)
  const winNick = homeWon ? homeNick : awayNick
  const loseNick = homeWon ? awayNick : homeNick
  const winFull = homeWon ? homeFull : awayFull
  const loseFull = homeWon ? awayFull : homeFull
  const hi = Math.max(game.home_score as number, game.away_score as number)
  const lo = Math.min(game.home_score as number, game.away_score as number)
  const tied = hi === lo

  const line = tied ? `${awayNick} ${lo}, ${homeNick} ${hi}` : `${winNick} ${hi}, ${loseNick} ${lo}`
  return {
    title: `${line}${dateTail}: WPBL box score | sportydolphin.fun`,
    ogTitle: `${line}${dateTail}`,
    description: tied
      ? `${awayFull} and ${homeFull} finished ${hi}–${lo}${dateTail}. Full box score, play-by-play and win probability.`
      : `${winFull} beat the ${loseFull} ${hi}–${lo}${dateTail} in the Women's Pro Baseball League. `
        + 'Full box score, play-by-play and win probability.',
  }
}

// ─── A video ──────────────────────────────────────────────────────────────────

export interface WpblCardVideo {
  video_id: string
  title: string
  kind: string
  is_short: boolean | null
  thumbnail_url: string | null
}

const VIDEO_KIND_WORD: Record<string, string> = {
  highlight: 'Highlights', condensed: 'A condensed game', full_game: 'A full game', compilation: 'A compilation',
  press: 'A press conference', podcast: 'A podcast episode',
}

/**
 * A shared video's card: its title, and its own poster.
 *
 * YOUTUBE'S POSTER RATHER THAN 1200x630 ART, the one exception to the rule in functions/CLAUDE.md, for
 * the reason that rule exists. Bluesky center-crops to 1.91:1, which ruined a square headshot; the same
 * crop takes 6% off the top and bottom of a 16:9 poster, and a Short's poster is the vertical frame
 * centered in 16:9, so its face survives. Generating art for 470 videos, posted several a week, would
 * be a job and a store for a picture YouTube already serves.
 *
 * Only the 1280x720 poster the sync stores, because the size tags must tell the truth: without one the
 * site's default cover stands, which is still a correct image.
 */
export function wpblVideoCard(video: WpblCardVideo): {
  title: string; ogTitle: string; description: string; image: string | null; imageSize?: { width: number; height: number }; imageAlt: string
} {
  const what = video.is_short === true ? 'A clip' : VIDEO_KIND_WORD[video.kind] ?? 'A video'
  const large = video.thumbnail_url?.includes('maxresdefault') ? video.thumbnail_url : null
  return {
    title: `${video.title} | WPBL video | sportydolphin.fun`,
    ogTitle: video.title,
    description: `${what} from the Women's Pro Baseball League: ${video.title}`,
    image: large,
    ...(large ? { imageSize: { width: 1280, height: 720 } } : null),
    imageAlt: video.title,
  }
}

export interface WpblCardPhoto {
  id: string
  full_url: string
  width: number | null
  height: number | null
  caption: string | null
  credit: string | null
}

/** The widest a photo may be off 1.91:1 and still be its own card: a 3:2 shot loses a fifth of
 *  its height to Bluesky's center crop, which keeps its subject. */
const PHOTO_CARD_MIN_ASPECT = 1.45

/**
 * A fan photo's link card: the caption, or a plain label, and the photographer's credit.
 *
 * THE PHOTO ITSELF ONLY WHEN IT IS LANDSCAPE, the video card's exception and for the same reason
 * (functions/CLAUDE.md): Bluesky center-crops to 1.91:1, which takes a portrait phone shot down to
 * a band across someone's middle. A portrait or square photo keeps the site's default cover. The
 * stored dimensions are the published render's, so the size tags tell the truth.
 */
export function wpblPhotoCard(photo: WpblCardPhoto): {
  title: string; ogTitle: string; description: string; image: string | null; imageSize?: { width: number; height: number }; imageAlt: string
} {
  const label = photo.caption?.trim() || 'WPBL photo'
  const wide = photo.width && photo.height && photo.width / photo.height >= PHOTO_CARD_MIN_ASPECT
    ? { width: photo.width, height: photo.height } : null
  return {
    title: `${label} | WPBL photos | sportydolphin.fun`,
    ogTitle: label,
    description: photo.credit
      ? `A photo from the Women's Pro Baseball League by ${photo.credit}.`
      : "A photo from the Women's Pro Baseball League.",
    image: wide ? photo.full_url : null,
    ...(wide ? { imageSize: wide } : null),
    imageAlt: label,
  }
}
