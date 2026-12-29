import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { UnitsProvider } from '../../UnitsContext'
import { applyPlayCorrections, type WpblPlayCorrection } from '../playCorrections'
import { placeKey, storeReplay, type StoredReplay } from '../derive/storedReplay'
import { wpblLiveNotes } from '../derive/liveNotes'
import { gameWinProb, winProbModel } from '../derive/winProbability'
import { inRosterSpelling } from '../feedNames'
import { WPBL_REPLAYS } from '../routes'
import type { WpblGame, WpblGamePlay, WpblRunValuePlay } from '../types'

// The replay's screen, on the frozen 2026 season. The model under it is pinned by gameReplay.test.ts;
// this pins what the screen shows WHEN: nothing about the ending in the picker, the score behind the
// ball until the play is over, and "Final" on the last frame alone.

const DIR = join(__dirname, '..', '..', '..', 'archive')
const read = <T,>(f: string): T => JSON.parse(readFileSync(join(DIR, f), 'utf8'))
const games = read<WpblGame[]>('wpbl-2026/wpbl_games.json')
const plays = applyPlayCorrections(read<WpblGamePlay[]>('wpbl-2026/wpbl_game_plays.json'),
  read<WpblPlayCorrection[]>('wpbl-2026/wpbl_play_corrections.json'))
type Line = { game_id: string }
const batting = read<Line[]>('wpbl-2026/wpbl_batting_lines.json')
const pitching = read<Line[]>('wpbl-2026/wpbl_pitching_lines.json')
const players = read<unknown[]>('wpbl/wpbl_players.json')
const teams = read<unknown[]>('wpbl/wpbl_teams.json')
const details = read<{ game_id: string; sequence: number; between_pitches: unknown; scorer_notes: { row?: number; text: string }[] | null }[]>('wpbl-2026/wpbl_play_details.json')

/** What the stored table answers, and how many times the season was read. */
const db = { stored: null as StoredReplay | null, seasonReads: 0, notesReads: 0, edited: false, spelled: false }

vi.mock('../api', async importOriginal => ({
  ...await importOriginal<typeof import('../api')>(),
  fetchWpblSchedule: async () => games,
  fetchWpblPlayLog: async () => { db.seasonReads++; return plays },
  fetchWpblGameReplay: async () => { db.notesReads++; return db.stored },
  fetchWpblAllLines: async () => ({ batting, pitching }),
  fetchWpblAllPlayers: async () => players,
  fetchWpblTeams: async () => teams,
  fetchWpblGamePlays: async (id: string) => (db.spelled ? inRosterSpelling(plays, players as { name: string }[]) : plays).filter(p => p.game_id === id).sort((a, b) => a.sequence - b.sequence)
    .map((p, i) => (db.edited && i === 0 ? { ...p, narrative: `${p.narrative} (edited)` } : p)),
  fetchWpblGameLines: async (id: string) => ({ batting: batting.filter(l => l.game_id === id), pitching: pitching.filter(l => l.game_id === id) }),
  fetchWpblGameTracking: async () => [],
  fetchWpblGameBalls: async () => [],
  fetchWpblGameFielding: async () => [],
  fetchWpblGameBetween: async (id: string) => new Map(details.filter(d => d.game_id === id && d.between_pitches).map(d => [d.sequence, d.between_pitches])),
  fetchWpblCatcherThrows: async () => [],
  fetchWpblGameScorerNotes: async (id: string) => { db.notesReads++; return details.flatMap(d => (d.game_id === id ? d.scorer_notes ?? [] : [])) },
}))

const { default: AdminReplay } = await import('../replay/AdminReplay')
const { default: ReplayPage } = await import('../replay/ReplayPage')

const moment = () => Number(screen.getByRole('slider', { name: 'Moment' }).getAttribute('aria-valuenow') ?? (screen.getByRole('slider', { name: 'Moment' }) as HTMLInputElement).value)
const last = () => Number((screen.getByRole('slider', { name: 'Moment' }) as HTMLInputElement).max)
const score = () => screen.getByRole('table').textContent!
const key = (k: string, more = {}) => fireEvent.keyDown(document.body, { key: k, ...more })
const open = async (search: string) => {
  window.history.replaceState(null, '', `/admin${search}`)
  render(<UnitsProvider><AdminReplay /></UnitsProvider>)
  // Not findBy: its polling would wait on the fake clock.
  await act(async () => { await vi.advanceTimersByTimeAsync(50) })
}

/** YouTube's player, whose clock the test sets. */
const yt = { time: 0, seeks: [] as number[], state: (_: number) => {} }
class FakePlayer {
  constructor(_: HTMLElement, o: { events: { onReady: () => void; onStateChange: (e: { data: number }) => void } }) {
    yt.state = data => o.events.onStateChange({ data })
    setTimeout(o.events.onReady, 0)
  }
  playVideo() { yt.state(1) }
  pauseVideo() { yt.state(2) }
  seekTo(s: number) { yt.time = s; yt.seeks.push(s) }
  setPlaybackRate() {}
  getCurrentTime() { return yt.time }
  destroy() {}
}

beforeEach(() => { vi.useFakeTimers(); db.stored = null; db.seasonReads = 0; db.notesReads = 0; db.edited = false; db.spelled = false })
afterEach(() => { vi.useRealTimers() })

describe('/admin, Replay', () => {
  it('shows the same ending from a stored game without reading the season, and reads it when the plays have changed', async () => {
    const DEMO = '42a5249c-0307-46e4-8783-214a67988e14'
    const game = games.find(g => g.id === DEMO)!
    const all = plays as unknown as WpblRunValuePlay[]
    const own = all.filter(p => p.game_id === DEMO)
    const playOf = new Map(all.map(p => [placeKey(p), p]))
    const notes = wpblLiveNotes({ games, plays: all, lines: [...batting, ...pitching] as never, players: players as never, teams: teams as never })
    const row = storeReplay({ gameId: DEMO, plays: own, notes: notes.get(DEMO)!, winProb: gameWinProb(winProbModel(all, games), own, game), playOf: p => playOf.get(placeKey(p)) })
    const ending = async () => {
      await open('?tab=replay&at=b7')
      key('End')
      await act(async () => { await vi.advanceTimersByTimeAsync(20000) })
      const text = document.body.textContent
      cleanup()
      return text
    }
    const worked = await ending()
    expect(db.seasonReads).toBe(1)
    db.stored = row
    expect(await ending()).toBe(worked)
    expect(db.seasonReads).toBe(1)
    db.stored = { ...row, plays_key: 'edited', notes: [] }
    expect(await ending()).toBe(worked)
    expect(db.seasonReads).toBe(2)
  })

  it('lists every final and gives no score away', async () => {
    await open('?tab=replay')
    const options = within(screen.getByLabelText('Game')).getAllByRole('option').map(o => o.textContent!)
    expect(options).toHaveLength(40)
    for (const o of options) expect(o).toMatch(/^[A-Z][a-z]+ \d+, 2026 · [A-Z]+ at [A-Z]+( · Postseason)?$/)
    expect(options.some(o => o.startsWith('Aug 30, 2026 · NY at SF'))).toBe(true)
    expect(moment()).toBe(0)
    expect(document.body.textContent).not.toMatch(/Final|walk-off/)
  })

  it('opens on the moment in the address and steps by key', async () => {
    await open('?tab=replay&at=b7')
    const start = moment()
    expect(start).toBeGreaterThan(200)
    key('ArrowRight')
    expect(moment()).toBe(start + 1)
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(window.location.search).toContain('at=b7.2')
    key('ArrowLeft')
    expect(moment()).toBe(start)
    key('n')
    expect(moment()).toBeGreaterThan(start + 1)
    key('Home')
    expect(moment()).toBe(0)
  })

  it('keeps the score behind the last play until it is over, then says Final', async () => {
    await open('?tab=replay&at=b7')
    key('End')
    key('ArrowLeft')
    expect(moment()).toBe(last() - 1)
    const before = score()
    const notes = document.querySelectorAll('[data-note]').length
    key('ArrowRight')
    expect(moment()).toBe(last())
    expect(score()).toBe(before)
    expect(document.querySelectorAll('[data-note]')).toHaveLength(notes)
    expect(document.body.textContent).not.toMatch(/Final|homered|walk-off/)
    await act(async () => { await vi.advanceTimersByTimeAsync(6000) })
    expect(score()).toMatch(/Final/)
    expect(score()).not.toBe(before)
    expect(document.body.textContent).toMatch(/First walk-off in WPBL history/)
    expect(document.body.textContent).not.toMatch(/unearned/)
  })

  it('follows the broadcast, and the score waits for the picture', async () => {
    window.YT = { Player: FakePlayer } as unknown as Window['YT']
    await open('?tab=replay&at=b7.33&video=1')
    expect(score()).toMatch(/Final/)
    const slam = moment()
    await act(async () => { await vi.advanceTimersByTimeAsync(50) })
    key(' ')
    const videoAt = async (s: number) => { yt.time = s; await act(async () => { await vi.advanceTimersByTimeAsync(150) }) }
    // Cued before the pitch, so the slam has not happened again yet.
    expect(yt.seeks[yt.seeks.length - 1]).toBeGreaterThan(0)
    await videoAt(yt.time)
    expect(moment()).toBeLessThan(slam)
    expect(score()).not.toMatch(/Final/)
    const thrown = yt.time + 2.5
    // No radar times in this mock, so each frame has the two seconds of one with none.
    await videoAt(thrown + 1)
    expect(moment()).toBe(slam)
    expect(document.body.textContent).not.toMatch(/Final|homered|walk-off/)
    await videoAt(thrown + 3)
    expect(score()).toMatch(/Final/)
    // An ad reports the start of the file: the screen stays where it was sent.
    key('ArrowLeft')
    key(' ')
    await videoAt(0)
    expect(moment()).toBe(slam - 1)
    expect(window.location.search).toContain('video=1')
  })

  // Aug 7 is blocked on YouTube in the US, so it runs off a file. jsdom's video plays nothing: the test is its clock.
  it('follows a video file, and a drag of its own bar', async () => {
    const el = HTMLMediaElement.prototype
    const spies = [vi.spyOn(el, 'play'), vi.spyOn(el, 'pause'), vi.spyOn(el, 'load')] as const
    spies[0].mockImplementation(async function (this: HTMLMediaElement) { this.dispatchEvent(new Event('playing')) })
    spies[1].mockImplementation(function (this: HTMLMediaElement) { this.dispatchEvent(new Event('pause')) })
    spies[2].mockImplementation(() => {})
    try {
      await open('?tab=replay&game=034d04aa-77de-4eda-9218-80be303b14a6&at=b3&video=1')
      const video = document.querySelector('video')!
      expect(decodeURIComponent(video.src)).toMatch(/2026\.08\.07.*\.mp4$/)
      let time = 0
      Object.defineProperty(video, 'currentTime', { configurable: true, get: () => time, set: (s: number) => { time = s; video.dispatchEvent(new Event('seeked')) } })
      const from = moment()
      expect(from).toBeGreaterThan(0)
      // It opens on the play that was asked for, and the replay's own seek does not let go of it.
      await act(async () => { fireEvent(video, new Event('loadedmetadata')); await vi.advanceTimersByTimeAsync(300) })
      expect(time).toBeGreaterThan(0)
      expect(moment()).toBe(from)
      key(' ')
      expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy()
      const cue = time
      time = cue + 20
      // Still sent to the cue: a time far from it is not believed until the video has been there.
      await act(async () => { await vi.advanceTimersByTimeAsync(150) })
      expect(moment()).toBe(from)
      time = cue + 1
      await act(async () => { await vi.advanceTimersByTimeAsync(150) })
      time = cue + 20
      await act(async () => { await vi.advanceTimersByTimeAsync(150) })
      const on = moment()
      expect(on).toBeGreaterThan(from)
      // Paused on another frame, then the video's own bar is dragged on: the reader's place wins.
      key('ArrowLeft')
      await act(async () => { await vi.advanceTimersByTimeAsync(300) })
      expect(moment()).toBe(on - 1)
      await act(async () => { video.currentTime = cue + 60 })
      expect(moment()).toBeGreaterThan(on)
      // A file that will not play hands over to the timer, with a way to it.
      await act(async () => { fireEvent.error(video) })
      expect(screen.getByRole('link', { name: /Open the video/ }).getAttribute('href')).toBe(video.src)
      cleanup()
      expect(video.hasAttribute('src')).toBe(false)
    } finally { spies.forEach(s => s.mockRestore()) }
  })

  // Aug 30: Benites goes on Lahners's third ball and steals third. The league's log has it before the first.
  it('has a runner going on the pitch, and the steal after it', async () => {
    await open('?tab=replay&at=t1.14')
    expect(screen.getByText('Runner going')).toBeTruthy()
    expect(document.querySelector('[data-going="2"]')).toBeTruthy()
    expect(within(screen.getByRole('list', { name: 'Pitches' })).getAllByRole('listitem')).toHaveLength(3)
    key('ArrowRight')
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(screen.getAllByText('Denae Benites stole third').length).toBeGreaterThan(0)
    expect(document.querySelector('[data-going]')).toBeNull()
  })

  it('quotes a scorer once the play is over, and credits RetroWPBL', async () => {
    await open('?tab=replay')
    expect(screen.queryByRole('figure')).toBeNull()
    for (let i = 0; i < 12 && !screen.queryByRole('figure'); i++) key('ArrowRight', { shiftKey: true })
    const note = screen.getByRole('figure')
    const said = within(note).getByRole('blockquote').textContent!
    expect(details.some(d => d.scorer_notes?.some(n => `“${n.text.replaceAll('\n', '')}”` === said.replaceAll('\n', '')))).toBe(true)
    expect(within(note).getByRole('link', { name: 'RetroWPBL' }).getAttribute('href')).toMatch(/RetroWPBL$/)
  })

  it('plays through on its own and stops at the end', async () => {
    // The last few pitches: the whole half is slow to draw 33 times on a busy machine.
    await open('?tab=replay&at=b7.28')
    key(' ')
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy()
    for (let i = 0; i < 40 && !screen.queryByRole('button', { name: 'Play' }); i++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    }
    expect(moment()).toBe(last())
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
  })
})

describe('on a phone', () => {
  const desktop = window.matchMedia
  beforeEach(() => {
    window.matchMedia = ((q: string) => ({
      matches: /max-width/.test(q), media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
  })
  afterEach(() => { window.matchMedia = desktop })
  const phone = () => document.querySelector('[data-replay-phone]')!
  const runs = () => ['away', 'home'].map(s => document.querySelector(`[data-score=${s}]`)!.textContent).join('-')

  it('draws the odds no further than the moment on screen', async () => {
    await open('')
    const points = () => (document.querySelector('[data-odds] [data-line]')?.getAttribute('d') ?? '').split('L').length
    expect(points()).toBeLessThan(3)
    key('End')
    expect(points()).toBeGreaterThan(200)
    key('Home')
    expect(points()).toBeLessThan(3)
  })

  it('says Final, and the final score, on the last frame alone', async () => {
    await open('')
    expect(runs()).toBe('0-0')
    expect(within(phone() as HTMLElement).queryByText('Final')).toBeNull()
    key('End')
    expect(within(phone() as HTMLElement).getByText('Final')).toBeInTheDocument()
  })

  it('puts the play before under a pitch, and never one still to come', async () => {
    await open('')
    const before = () => document.querySelector('[data-last-play]')?.textContent ?? null
    expect(before()).toBeNull()
    let played: string | null = null, seen = 0
    for (let i = 0; i < 40; i++) {
      key('ArrowRight')
      await act(async () => { await vi.advanceTimersByTimeAsync(20000) })
      const last = before()
      if (last) { seen++; expect(last).toBe(`Last play ${played}`) }
      else played = document.querySelector('[data-play]')!.textContent
    }
    expect(seen).toBeGreaterThan(5)
    // Forty pitches: about a second alone, over the usual five in a full run, and a timeout here fails every test after it.
  }, 20000)

  it('opens the line score, the notes and the settings', async () => {
    await open('')
    expect(screen.queryByRole('table')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Line score' }))
    expect(screen.getByRole('table')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(within(screen.getByRole('dialog', { name: 'Playback' })).getByText('Next note')).toBeInTheDocument()
  })

  it('enlarges the strike zone, and Escape closes that before full screen', async () => {
    await open('')
    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }))
    fireEvent.click(screen.getByRole('button', { name: 'Strike zone' }))
    expect(screen.getByRole('region', { name: 'Strike zone' })).toBeInTheDocument()
    key('Escape')
    expect(screen.queryByRole('region', { name: 'Strike zone' })).toBeNull()
    expect(phone()).toHaveAttribute('data-replay-phone', 'full')
  })

  it('goes full screen on the same boxes, and Escape closes it', async () => {
    await open('')
    const box = phone()
    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }))
    expect(phone()).toBe(box)
    expect(box).toHaveAttribute('data-replay-phone', 'full')
    vi.useRealTimers()
    await act(async () => { key('Escape'); await new Promise<void>(r => window.addEventListener('popstate', () => r(), { once: true })) })
    expect(box).toHaveAttribute('data-replay-phone', 'page')
  })

  it('draws the whole field under the broadcast on a phone with the room, and a small one without', async () => {
    let height = 330
    const spies = [
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(375),
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => height),
    ]
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    try {
      window.YT = { Player: FakePlayer } as unknown as Window['YT']
      await open('?video=1')
      const field = () => document.querySelector('[data-field]')
      expect(field()).toHaveAttribute('data-field', 'small')
      const full = async () => { await act(async () => { fireEvent.click(screen.getByRole('button', { name: /full screen/i })) }) }
      await full()
      expect(field()).toHaveAttribute('data-field', 'whole')
      expect(field()!.querySelector('[aria-label="Pitches"]')).not.toBeNull()
      vi.useRealTimers()
      await act(async () => { key('Escape'); await new Promise<void>(r => window.addEventListener('popstate', () => r(), { once: true })) })
      height = 180
      await full()
      expect(field()).toHaveAttribute('data-field', 'small')
    } finally {
      spies.forEach(s => s.mockRestore())
      vi.unstubAllGlobals()
    }
  })
})

describe('the public page', () => {
  const realTimeout = globalThis.setTimeout
  const oddsOnFile = (id: string): Pick<StoredReplay, 'odds' | 'plays_key'> => JSON.parse(readFileSync(join(__dirname, '..', 'replay', 'odds', `${id}.json`), 'utf8'))
  const PATH = '/wpbl/replay/2026-08-30-heights-at-firebells'
  const openPage = async (search = '') => {
    // As the site reads them, which is what the odds on file were made against.
    db.spelled = true
    window.history.replaceState(null, '', PATH + search)
    render(<UnitsProvider><ReplayPage path={PATH} onNavigate={to => window.history.pushState(null, '', to)} /></UnitsProvider>)
    // The odds file is a real import, which the fake clock cannot hurry on a busy machine.
    for (let i = 0; i < 200 && last() < 2; i++) {
      await act(async () => { await new Promise(done => realTimeout(done, 10)); await vi.advanceTimersByTimeAsync(10) })
    }
    expect(last()).toBeGreaterThan(200)
  }

  // Written from the live tables, which hold corrections made since the archive was frozen.
  it('has odds on file for every play, close to what the frozen season gives', () => {
    const season = plays as unknown as WpblRunValuePlay[], model = winProbModel(season, games)
    for (const { gameId } of Object.values(WPBL_REPLAYS)) {
      const { points } = gameWinProb(model, season.filter(p => p.game_id === gameId), games.find(g => g.id === gameId)!)
      const { odds } = oddsOnFile(gameId)
      expect(odds.map(o => o[0])).toEqual(points.map(p => p.play.sequence))
      points.forEach((p, i) => expect(Math.abs(p.before - odds[i][1])).toBeLessThan(0.02))
    }
  })

  it('plays the game to its end with no note on it, and never asks for one', async () => {
    await openPage('?at=b7')
    const start = moment()
    expect(start).toBeGreaterThan(0)
    key('n')
    expect(moment()).toBe(start)
    key('End')
    await act(async () => { await vi.advanceTimersByTimeAsync(6000) })
    expect(score()).toMatch(/Final/)
    expect(document.querySelector('[data-note], blockquote')).toBeNull()
    expect(document.body.textContent).not.toMatch(/First walk-off|Top notes|Next note|RetroWPBL/)
    expect(document.body.textContent).toMatch(/SF 100%/)
    expect(db.notesReads + db.seasonReads).toBe(0)
  })

  it('goes on without odds when the plays have changed, and still never reads the season', async () => {
    db.edited = true
    await openPage('?at=b7')
    expect(document.body.textContent).not.toMatch(/(SF|NY) \d+%/)
    expect(db.seasonReads).toBe(0)
  })

  it('stops behind the box score, which has the keys', async () => {
    await openPage('?at=b7')
    key(' ')
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: 'Box score' }))
    expect(window.location.pathname).toBe('/wpbl/games/2026-08-30-heights-at-firebells')
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
    const at = moment()
    key('ArrowRight')
    expect(moment()).toBe(at)
  })

  it('keeps the moment in the address, and writes to no other page', async () => {
    await openPage('?at=b7')
    key('ArrowRight')
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    expect(window.location.search).toBe('?at=b7.2')
    key('ArrowRight')
    window.history.pushState(null, '', '/wpbl/games/x')
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    expect(window.location.search).toBe('')
  })
})

describe('the bar', () => {
  const marked = () => [...document.querySelectorAll('.MuiSlider-markLabel')].map(m => m.textContent)
  it('is marked where each inning starts', async () => {
    await open('?tab=replay')
    expect(marked()).toEqual(['1', '2', '3', '4', '5', '6', '7'])
  })

  it('marks an extra inning only once the replay is in it', async () => {
    const extra = games.find(g => g.status === 'final' && plays.some(p => p.game_id === g.id && p.inning === 8))!
    await open(`?tab=replay&game=${extra.id}`)
    expect(marked()).toHaveLength(7)
    key('End')
    expect(marked().length).toBeGreaterThan(7)
  })
})
