// The schedule as a calendar a reader subscribes to: /api/calendar/wpbl.ics for the league,
// /api/calendar/<team id>.ics for one team. Built here, served by functions/api/calendar, so it
// touches no Vite assets: team names come from the team rows, never from constants.ts.
//
// A SUBSCRIPTION IS A MIRROR, which is what makes it different from the one-game download on Home.
// The calendar app re-reads the address on its own and replaces everything it held, so a moved game
// moves, and an answer with no games in it EMPTIES the reader's calendar. The function therefore
// answers an error, never an empty calendar, when it cannot read the schedule.

import { gameStartMs } from '../../shared/gameTime.js'
import { cleanSchedule } from './gameOver'
import { isPostseasonGame } from './season'
import { wpblGameSlug } from './routes'
import type { WpblGame } from './types'

/** Always production's: an address copied from a preview deployment would die with it. */
const HOST = 'sportydolphin.fun'

export type CalendarGame = Pick<WpblGame,
  'id' | 'game_date' | 'start_time' | 'home_team_id' | 'away_team_id' | 'venue' | 'status' | 'status_detail'
  | 'home_score' | 'away_score' | 'game_type' | 'counts_in_standings' | 'live_state' | 'updated_at'>
export interface CalendarTeam { id: string; city: string; name: string }

export const LEAGUE_CALENDAR = 'wpbl'

/** The addresses one calendar is offered at. `teamId` null is the league's. */
export function calendarLinks(teamId: string | null) {
  const address = `${HOST}/api/calendar/${(teamId ?? LEAGUE_CALENDAR).toLowerCase()}.ics`
  const https = `https://${address}`
  // webcal: is what makes a phone or a Mac offer to subscribe; over https it downloads a file.
  const webcal = `webcal://${address}`
  return {
    https,
    webcal,
    google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`,
    outlook: `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(https)}`,
  }
}

/** The calendar a file name asks for: a team, the league (null), or nothing (undefined, a 404). */
export function calendarTeam<T extends CalendarTeam>(file: string, teams: readonly T[]): T | null | undefined {
  const id = /^([a-z0-9]+)\.ics$/i.exec(file)?.[1].toLowerCase()
  if (!id) return undefined
  return id === LEAGUE_CALENDAR ? null : teams.find(t => t.id.toLowerCase() === id)
}

const GAME_MS = 3 * 60 * 60 * 1000
const stamp = (ms: number) => `${new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`
const day = (date: string) => date.replace(/-/g, '')
const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
const text = (s: string) => s.replace(/\\/g, '\\\\').replace(/([;,])/g, '\\$1').replace(/\r?\n/g, '\\n')

/** A line may hold 75 bytes; the rest continues on lines opening with a space (RFC 5545, 3.1). */
export function foldLine(line: string): string {
  const bytes = new TextEncoder()
  let out = ''
  let width = 0
  for (const ch of line) {
    const n = bytes.encode(ch).length
    if (width + n > 75) { out += '\r\n '; width = 1 }
    out += ch
    width += n
  }
  return out
}

/** The feed files a game that is off as `scheduled`, with the reason only in its own words. Said in
 *  the title too: apps differ on whether a canceled event is hidden, struck through or left as it was. */
const offWord = (g: CalendarGame): string | null => {
  const why = g.status === 'scheduled' ? g.status_detail ?? '' : ''
  return /cancel/i.test(why) ? 'Canceled' : /postpone/i.test(why) ? 'Postponed' : null
}

function gameEvent(g: CalendarGame, teams: readonly CalendarTeam[], games: readonly CalendarGame[]): string[] {
  const team = (id: string) => teams.find(t => t.id === id)
  const away = team(g.away_team_id)
  const home = team(g.home_team_id)
  const off = offWord(g)
  const url = `https://${HOST}/wpbl/games/${wpblGameSlug(g, teams, games)}`
  const start = gameStartMs(g.game_date, g.start_time)
  // The result stays out of the title: a calendar shows titles to someone who has not watched yet.
  const result = g.status === 'final' && g.away_score != null && g.home_score != null
    ? `Final: ${away?.name ?? 'Away'} ${g.away_score}, ${home?.name ?? 'Home'} ${g.home_score}\n` : ''
  return [
    'BEGIN:VEVENT',
    // The game's own id, so a game the league moves is the same event on a new day.
    `UID:wpbl-${g.id}@sportydolphin`,
    `DTSTAMP:${stamp(Date.parse(g.updated_at))}`,
    ...(start != null
      ? [`DTSTART:${stamp(start)}`, `DTEND:${stamp(start + GAME_MS)}`]
      : [`DTSTART;VALUE=DATE:${day(g.game_date)}`, `DTEND;VALUE=DATE:${day(nextDay(g.game_date))}`]),
    `SUMMARY:${text(`${off ? `${off}: ` : ''}${away?.name ?? 'TBD'} at ${home?.name ?? 'TBD'}${isPostseasonGame(g) ? ' (Postseason)' : ''}`)}`,
    ...(g.venue ? [`LOCATION:${text(g.venue)}`] : []),
    `DESCRIPTION:${text(result + url)}`,
    `URL:${url}`,
    `STATUS:${off ? 'CANCELLED' : 'CONFIRMED'}`,
    // A game is not a meeting: it must not mark the reader busy.
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
  ]
}

/** The whole file. `team` null is every game in the league. */
export function scheduleCalendar(rows: CalendarGame[], teams: readonly CalendarTeam[], team: CalendarTeam | null): string {
  const games = cleanSchedule(rows)
  const own = team ? games.filter(g => g.home_team_id === team.id || g.away_team_id === team.id) : games
  const name = team ? `${team.city} ${team.name}` : 'WPBL'
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//sportydolphin//WPBL//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `NAME:${text(name)}`, `X-WR-CALNAME:${text(name)}`,
    // How often to look again, in the standard's spelling and in Outlook's. Google keeps its own time.
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H',
    ...own.flatMap(g => gameEvent(g, teams, games)),
    'END:VCALENDAR',
  ].map(foldLine).join('\r\n') + '\r\n'
}
