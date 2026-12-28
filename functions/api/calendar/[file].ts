// GET /api/calendar/wpbl.ics and /api/calendar/<team>.ics: the schedule as a calendar to subscribe
// to. The file itself is src/wpbl/calendarFeed.ts.
//
// NEVER AN EMPTY CALENDAR. A calendar app replaces what it holds with what it is sent, so a failed
// read answered as "no games" would clear every subscriber's games until its next look, which can
// be a day away. An error makes the app keep what it has and ask again.
import { calendarTeam, scheduleCalendar } from '../../../src/wpbl/calendarFeed'
import { edgeNotFound, readCalendarEdge, type Env } from '../../../src/wpbl/shareEdge'

interface Ctx {
  request: Request
  env: Env
  params: { file?: string | string[] }
}

export async function onRequestGet({ request, env, params }: Ctx): Promise<Response> {
  let read: Awaited<ReturnType<typeof readCalendarEdge>>
  try {
    read = await readCalendarEdge(env)
    if (!read.games.length || !read.teams.length) throw new Error('no schedule')
  } catch {
    return new Response('Schedule unavailable', { status: 503, headers: { 'retry-after': '600', 'cache-control': 'no-store' } })
  }
  const team = calendarTeam(String(params.file ?? ''), read.teams)
  if (team === undefined) return edgeNotFound(request, env)
  return new Response(scheduleCalendar(read.games, read.teams, team), {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': `inline; filename="${(team?.id ?? 'wpbl').toLowerCase()}.ics"`,
      'cache-control': 'public, max-age=900',
      // An address for calendar apps, not a page for a search result.
      'x-robots-tag': 'noindex',
    },
  })
}

/** Some calendar apps ask with HEAD before subscribing; without this they are told 404. */
export async function onRequestHead(context: Ctx): Promise<Response> {
  const res = await onRequestGet(context)
  return new Response(null, { status: res.status, headers: res.headers })
}
