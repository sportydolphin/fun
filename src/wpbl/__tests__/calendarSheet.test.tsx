import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import CalendarButton from '../CalendarSheet'
import { calendarDevice } from '../calendarDevice'
import { calendarLinks } from '../calendarFeed'
import type { WpblGame, WpblTeam } from '../types'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9)'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
const teams = [{ id: 'BOS', city: 'Boston', name: 'Hunters', abbr: 'BOS' }, { id: 'LA', city: 'Los Angeles', name: 'Queens', abbr: 'LA' }] as WpblTeam[]
const games = (status: string) => [{ id: 'g', game_date: '2026-09-22', status }] as WpblGame[]

const open = (ua: string, status = 'final') => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua)
  render(<CalendarButton teams={teams} games={games(status)} teamId="BOS" from="scores" />)
  fireEvent.click(screen.getByRole('button', { name: 'Subscribe to the schedule' }))
  return screen.queryAllByRole('link').map(a => a.textContent)
}
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('the calendar sheet', () => {
  it('links only the apps that can subscribe on this device', () => {
    expect(open(IPHONE)).toEqual(['Apple Calendar']); cleanup()
    expect(open(MAC)).toEqual(['Apple Calendar', 'Google Calendar', 'Outlook']); cleanup()
    expect(open(WINDOWS)).toEqual(['Google Calendar', 'Outlook']); cleanup()
    expect(open(ANDROID)).toEqual([])
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy()
    expect(screen.getAllByText('Send to computer')).toHaveLength(2)
  })
  it("sends a computer the app's own add link, not the file", async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    try {
      open(ANDROID)
      fireEvent.click(screen.getByRole('button', { name: /Google Calendar/ }))
      expect(share.mock.calls[0][0].url).toBe(calendarLinks('BOS').google)
      fireEvent.click(screen.getByRole('button', { name: /Outlook/ }))
      expect(share.mock.calls[1][0].url).toBe(calendarLinks('BOS').outlook)
    } finally { delete (navigator as { share?: unknown }).share }
  })
  it('copies the link where there is no share menu', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    open(ANDROID)
    fireEvent.click(screen.getByRole('button', { name: /Google Calendar/ }))
    expect(await screen.findByText('Copied')).toBeTruthy()
    expect(writeText).toHaveBeenCalledWith(calendarLinks('BOS').google)
  })
  it('follows the team picked', () => {
    open(MAC)
    const href = () => screen.getByRole('link', { name: 'Apple Calendar' }).getAttribute('href')
    expect(href()).toBe('webcal://sportydolphin.fun/api/calendar/bos.ics')
    fireEvent.change(screen.getByRole('combobox', { name: 'Team' }), { target: { value: 'all' } })
    expect(href()).toBe('webcal://sportydolphin.fun/api/calendar/wpbl.ics')
  })
  it('says the next schedule is not out only while it is not', () => {
    open(MAC)
    expect(screen.getByText('2027 games: not announced')).toBeTruthy(); cleanup()
    open(MAC, 'scheduled')
    expect(screen.queryByText(/not announced/)).toBeNull()
  })
  it('knows an iPad from a Mac', () => {
    expect(calendarDevice({ userAgent: MAC, maxTouchPoints: 5 })).toBe('ios')
    expect(calendarDevice({ userAgent: MAC, maxTouchPoints: 0 })).toBe('mac')
  })
})
