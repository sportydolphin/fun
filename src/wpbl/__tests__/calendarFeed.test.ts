import { afterEach, describe, expect, it, vi } from 'vitest'
import { onRequestGet, onRequestHead } from '../../../functions/api/calendar/[file]'
import { calendarLinks, calendarTeam, foldLine, scheduleCalendar, type CalendarGame } from '../calendarFeed'

const teams = [
  { id: 'BOS', city: 'Boston', name: 'Hunters' }, { id: 'LA', city: 'Los Angeles', name: 'Queens' },
  { id: 'SF', city: 'San Francisco', name: 'Firebells' },
]
const game = (over: Partial<CalendarGame> = {}): CalendarGame => ({
  id: 'aaaaaaaa-0000-0000-0000-000000000000', game_date: '2027-08-07', start_time: '6:30 PM', home_team_id: 'BOS', away_team_id: 'LA',
  venue: 'Robin Roberts Stadium, Springfield', status: 'scheduled', status_detail: null, home_score: null, away_score: null,
  game_type: 'regular', counts_in_standings: true, live_state: null, updated_at: '2027-03-01T12:00:00.123+00:00', ...over,
})
const unfold = (s: string) => s.replace(/\r\n /g, '')

describe('the calendar file', () => {
  it('gives a timed game its instant, three hours, and an escaped venue', () => {
    const ics = unfold(scheduleCalendar([game()], teams, null))
    expect(ics).toContain('DTSTART:20270807T233000Z\r\nDTEND:20270808T023000Z\r\nSUMMARY:Queens at Hunters\r\n')
    expect(ics).toContain('LOCATION:Robin Roberts Stadium\\, Springfield\r\n')
    expect(ics).toContain('DTSTAMP:20270301T120000Z\r\n')
    expect(ics).toMatch(/^BEGIN:VCALENDAR\r\n[\s\S]*END:VCALENDAR\r\n$/)
  })
  it('makes a game with no time an all-day event, over a month end too', () => {
    expect(scheduleCalendar([game({ game_date: '2027-08-31', start_time: null })], teams, null))
      .toContain('DTSTART;VALUE=DATE:20270831\r\nDTEND;VALUE=DATE:20270901\r\n')
  })
  it('keeps a result out of the title, and marks the postseason', () => {
    const ics = unfold(scheduleCalendar([game({ status: 'final', home_score: 3, away_score: 5, game_type: 'postSeason' })], teams, null))
    expect(ics).toContain('SUMMARY:Queens at Hunters (Postseason)\r\n')
    expect(ics).toContain('DESCRIPTION:Final: Queens 5\\, Hunters 3\\nhttps://sportydolphin.fun/wpbl/games/')
  })
  it('takes a postponed game off, and never one that was played', () => {
    const off = scheduleCalendar([game({ status_detail: 'Postponed' })], teams, null)
    expect(off).toContain('STATUS:CANCELLED')
    expect(off).toContain('SUMMARY:Postponed: Queens at Hunters')
    expect(scheduleCalendar([game({ status: 'final', status_detail: 'Postponed' })], teams, null)).toContain('STATUS:CONFIRMED')
  })
  it('holds only a team\'s own games in its calendar', () => {
    const rows = [game(), game({ id: 'bbbbbbbb-0000-0000-0000-000000000000', away_team_id: 'SF' })]
    expect(scheduleCalendar(rows, teams, teams[1]).match(/BEGIN:VEVENT/g)).toHaveLength(1)
    expect(scheduleCalendar(rows, teams, null).match(/BEGIN:VEVENT/g)).toHaveLength(2)
    expect(scheduleCalendar(rows, teams, teams[1])).toContain('X-WR-CALNAME:Los Angeles Queens')
  })
  it('folds at 75 bytes without splitting a character', () => {
    const line = `SUMMARY:${'é'.repeat(80)}`
    const folded = foldLine(line)
    for (const l of folded.split('\r\n')) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75)
    expect(unfold(folded)).toBe(line)
  })
})

describe('the addresses', () => {
  it('reads back every file it offers', () => {
    for (const id of [null, ...teams.map(t => t.id)]) {
      const file = calendarLinks(id).https.split('/').pop()!
      expect(calendarTeam(file, teams)?.id ?? null).toBe(id)
    }
    for (const f of ['', 'wpbl', 'ny.ics', 'a/b.ics', 'bos.ics.txt']) expect(calendarTeam(f, teams)).toBeUndefined()
  })
  it('hands Google the webcal address', () => {
    expect(new URL(calendarLinks('BOS').google).searchParams.get('cid')).toBe('webcal://sportydolphin.fun/api/calendar/bos.ics')
  })
})

describe('the Pages Function', () => {
  const env = { VITE_SUPABASE_URL: 'https://db.test', VITE_SUPABASE_ANON_KEY: 'anon' }
  const ask = (file: string, games: unknown, status = 200) => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      new Response(JSON.stringify(String(url).includes('wpbl_teams') ? teams : games), { status })))
    return { request: new Request(`https://sportydolphin.fun/api/calendar/${file}`), env, params: { file } }
  }
  afterEach(() => { vi.unstubAllGlobals() })

  it('serves a calendar, and its headers to HEAD', async () => {
    const res = await onRequestGet(ask('bos.ics', [game()]))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/calendar; charset=utf-8')
    expect(await res.text()).toContain('X-WR-CALNAME:Boston Hunters')
    expect((await onRequestHead(ask('bos.ics', [game()]))).status).toBe(200)
  })
  // Either answered as a calendar would clear every subscriber's games.
  it('answers an error, never an empty calendar', async () => {
    expect((await onRequestGet(ask('wpbl.ics', []))).status).toBe(503)
    expect((await onRequestGet(ask('wpbl.ics', [game()], 500))).status).toBe(503)
  })
  it('answers 404 for a team that does not exist', async () => {
    expect((await onRequestGet(ask('xyz.ics', [game()]))).status).toBe(404)
  })
})
