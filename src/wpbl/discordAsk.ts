// The Discord bot's /ask: a ranking question in words ("most home runs", "lowest ERA Hunters
// playoffs") answered with the top five.
//
// THE SITE'S OWN ANSWER, NOT A SECOND ONE. The words are read by the answer pages' reader
// (ask.ts, which is the search box's parser), and the ranking is the stats table's
// (storedBoard.ts) over the season's stored rows, so a reply can never disagree with the page it
// links to. No LLM anywhere: a question the parser cannot read gets examples, not a guess.
//
// Pure, beside discordPlayerCard.ts for the same reason: functions/discord/wpbl.ts cannot be
// imported by a test without a request context, and what is posted to a public channel is worth
// testing. It runs in that Pages Function, so nothing here may reach ./api or ./constants.
import { askClubs, askLeaderAsk, askSlugFor, askTitle, askWords, readAskWords, type AskPreviews, type WpblAskLeader } from './ask'
import { storedWpblBoard, wpblLeaderTop } from './storedBoard'
import { LEAGUE_ROW, PLAYER_SEASONS_VERSION, viewPlayerSeasons, type WpblPlayerSeasonRow } from './derive/playerSeasons'
import { currentSeason } from './season'
import { ERA_BASIS_CANONICAL, fmtTwo } from './stats'
import { sanitize, type DiscordReply } from './discordPlayerCard'
import type { WpblGame, WpblPlayer, WpblTeam } from './types'

const SITE = 'https://sportydolphin.fun'

/** Discord's caps: 25 suggestions, 100 characters for a suggestion's label and its value. */
const MAX_CHOICES = 25
const MAX_CHOICE = 100

/** How many places a reply lists. */
const TOP_N = 5

/** Every schedule column the board reads: the season, the regular/postseason split, and the
 *  decided finals the qualifying bar counts. */
export const ASK_GAME_COLUMNS = 'id,game_type,counts_in_standings,game_date,status,home_team_id,away_team_id,home_score,away_score'

export type AskGame = Pick<WpblGame, 'id' | 'game_type' | 'counts_in_standings' | 'game_date' | 'status' | 'home_team_id' | 'away_team_id' | 'home_score' | 'away_score'>
/** A roster row as the bot caches it. Ranking reads a player's id, name and team only. */
export type AskPlayer = Pick<WpblPlayer, 'id' | 'name' | 'team_id'>

const YEAR = /\b(?:19|20)\d{2}\b/

/**
 * What the words ask, or null. The answer pages need a year in the words; a reader in Discord
 * means this season when they leave it out, so a question with no year is read again with the
 * current one (the newest season with a final, as every card the bot posts pins to).
 */
export function readAsk(text: string, teams: readonly WpblTeam[], games: readonly AskGame[]): WpblAskLeader | null {
  const words = text.trim().toLowerCase()
  if (!words) return null
  const clubs = askClubs(teams)
  const direct = readAskWords(words, clubs)
  if (direct || YEAR.test(words)) return direct
  const season = currentSeason(games as WpblGame[])
  return season == null ? null : readAskWords(`${words} ${season}`, clubs)
}

/**
 * Whether a season's stored rows can be ranked: written by this version of the job, none missing,
 * and both league rows there. Deliberately NOT the stamp check the site makes
 * (`playerSeasonsCurrent`): a stale stamp means a game went final since the job last ran, and the
 * site then rebuilds from the lines, which the edge cannot afford. A reply a game behind is fine;
 * rows of another version are a different shape and are not.
 */
export function askRowsUsable(rows: readonly WpblPlayerSeasonRow[]): boolean {
  if (rows.length === 0) return false
  const n = rows[0].season_rows
  return rows.length === n
    && rows.every(r => r.version === PLAYER_SEASONS_VERSION && r.season_rows === n)
    && (['regular', 'postseason'] as const).every(s => rows.some(r => r.player_id === LEAGUE_ROW && r.scope === s))
}

const teamName = (teams: readonly WpblTeam[]) => (id: string) => teams.find(t => t.id === id)?.name ?? null

/** The page a reply links to: the answer page when the reading has one, else the Stats board. */
function askLink(ask: WpblAskLeader, teams: readonly WpblTeam[]): string {
  const slug = askSlugFor(ask, askClubs(teams))
  return slug ? `${SITE}/wpbl/ask/${slug}` : `${SITE}/wpbl/stats`
}

function embedColor(team: WpblTeam | undefined): number | undefined {
  const hex = (team?.color ?? '').replace('#', '').trim()
  return /^[0-9a-f]{6}$/i.test(hex) ? parseInt(hex, 16) : undefined
}

/** The answer: the ranking's title, its top five as the stats table orders them, and the link. */
export function buildAskReply(
  ask: WpblAskLeader,
  data: { teams: WpblTeam[]; games: AskGame[]; players: AskPlayer[]; rows: WpblPlayerSeasonRow[] },
): DiscordReply {
  const title = askTitle(ask, teamName(data.teams))
  // The board reads only id, name and team_id off a player (rankedRows, boardTeamOf), and only
  // the columns in ASK_GAME_COLUMNS off a game, so the narrow rows stand in for whole ones.
  const players = data.players as WpblPlayer[]
  const games = data.games as WpblGame[]
  const board = storedWpblBoard({
    season: ask.season, schedule: games, players, teams: data.teams,
    // The league's own basis, as every card the bot posts: a channel reads it beside the league's numbers.
    fmtEra: fmtTwo, eraBasis: ERA_BASIS_CANONICAL, scope: ask.post ? 'postseason' : 'regular',
  }, viewPlayerSeasons(data.rows, players))
  const top = wpblLeaderTop(askLeaderAsk(ask), players, board, TOP_N)
  if (!top) return ephemeral(`No data: ${title}.`)
  const team = ask.teamId ? data.teams.find(t => t.id === ask.teamId) : undefined
  return {
    allowed_mentions: { parse: [] },
    embeds: [{
      title,
      url: askLink(ask, data.teams),
      color: embedColor(team),
      description: top.rows.map(r => `${r.place}. ${r.name} · **${r.value}** ${top.column}`).join('\n'),
      footer: { text: 'WPBL · sportydolphin.fun' },
    }],
  }
}

/** Words that read as no ranking. Ephemeral: a miss is between the reader and the bot. */
export function buildAskMissReply(text: string): DiscordReply {
  return ephemeral([
    `No ranking matched **${sanitize(text)}**.`,
    '',
    'Try:',
    ...ASK_EXAMPLES.map(e => `• ${e}`),
  ].join('\n'))
}

/** Read by the tests, so an example that stops parsing fails there rather than in a channel. */
export const ASK_EXAMPLES = ['most home runs', 'lowest ERA Hunters', 'most strikeouts playoffs']

function ephemeral(content: string): DiscordReply {
  return { allowed_mentions: { parse: [] }, content, flags: 64 }
}

// ─── Suggestions while typing ─────────────────────────────────────────────────

/**
 * Suggestions for what has been typed: the typed words' own reading first, then every indexed answer
 * page whose title holds each typed word. A team, the playoffs or the other order are not in that
 * list (they are slices of the pages in it), so the first row is what offers them.
 *
 * The pages come from the build's previews file (`WPBL_ASK_PREVIEWS_PATH`) and never from
 * `askIndexedPages`: that is about a hundred parses, 17ms cold, over a Pages Function's CPU budget on
 * a keystroke. A page's value is its slug's words, which read back as its ranking by construction
 * (askSlugFor), so a picked suggestion always parses.
 */
export function askChoices(
  text: string,
  teams: readonly WpblTeam[],
  games: readonly AskGame[],
  previews: AskPreviews | null,
): { name: string; value: string }[] {
  const season = currentSeason(games as WpblGame[])
  const pages = previews && previews.season === season
    ? Object.entries(previews.pages).flatMap(([slug, p]) => p.title ? [{ title: p.title, value: askWords(slug) }] : [])
    : []
  const words = text.trim().toLowerCase()
  const out: { name: string; value: string }[] = []
  const reading = words ? readAsk(words, teams, games) : null
  if (reading) out.push({ name: askTitle(reading, teamName(teams)), value: words })
  const tokens = words.split(/\s+/).filter(Boolean)
  for (const p of pages) {
    if (out.length >= MAX_CHOICES) break
    if (out.some(o => o.name === p.title)) continue
    const hay = `${p.title} ${p.value}`.toLowerCase()
    if (tokens.every(t => hay.includes(t))) out.push({ name: p.title, value: p.value })
  }
  return out.map(o => ({ name: o.name.slice(0, MAX_CHOICE), value: o.value.slice(0, MAX_CHOICE) }))
}
