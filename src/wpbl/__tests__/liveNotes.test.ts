import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FIRST_KINDS, findFirsts } from '../../league/firsts'
import { plateAppearanceLines } from '../../league/inningLines'
import { noteOrder, PUBLIC_BAR, PUBLIC_CAP, type LiveNote } from '../../league/liveNotes'
import { wpblLiveNotes, readWpblPlay, notePostText, postedButGone } from '../derive/liveNotes'
import { WPBL_LEAGUE } from '../league'
import { countsInStandings } from '../season'
import { applyPlayCorrections, type WpblPlayCorrection } from '../playCorrections'
import type { WpblGame, WpblGamePlay } from '../types'

// Every 2026 game, from the frozen season files in archive/ (in git, so no .env).
const DIR = join(__dirname, '..', '..', '..', 'archive')
const read = <T,>(f: string): T => JSON.parse(readFileSync(join(DIR, f), 'utf8'))
const games = read<WpblGame[]>('wpbl-2026/wpbl_games.json')
const plays = applyPlayCorrections(read<WpblGamePlay[]>('wpbl-2026/wpbl_game_plays.json'),
  read<WpblPlayCorrection[]>('wpbl-2026/wpbl_play_corrections.json'))
type Line = { game_id: string; player_id: string; team_id: string | null; position?: string | null }
const lines = [...read<Line[]>('wpbl-2026/wpbl_batting_lines.json'), ...read<Line[]>('wpbl-2026/wpbl_pitching_lines.json')]
const players = read<{ id: string; name: string }[]>('wpbl/wpbl_players.json')
const teams = read<{ id: string; city: string | null; name: string }[]>('wpbl/wpbl_teams.json')

const input = { games, plays, lines, players, teams }
const notes = wpblLiveNotes(input)
const all = [...notes.values()].flat()
const when = (g: WpblGame) => `${g.game_date} ${g.start_time ?? ''}`
const order = new Map([...games].sort((a, b) => (when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : a.id < b.id ? -1 : 1)).map((g, i) => [g.id, i]))

describe('live notes: the 2026 season replayed', () => {
  it('walks every game with plays', () => {
    expect(notes.size).toBe(new Set(plays.map(p => p.game_id)).size)
    expect(all.length).toBeGreaterThan(1000)
  })

  // The notes count with the same kinds and tests the firsts do, so the two cannot disagree about
  // which play was the league's first of anything.
  it("puts each league first on the play Find's firsts name", () => {
    const pas = plateAppearanceLines(WPBL_LEAGUE, plays, games)
    const firsts = findFirsts(pas, games, FIRST_KINDS.map(k => k.kind), when, plays)
    expect(firsts.length).toBeGreaterThan(20)
    for (const f of firsts) {
      const n = all.find(x => x.lens === 'league' && x.kind === f.kind && x.nth === 1)
      expect(n, f.kind).toBeDefined()
      expect([n!.game_id, n!.sequence], f.kind).toEqual([f.game_id, f.sequence])
    }
  })

  it('names each note once', () => {
    for (const [gid, list] of notes) {
      const keys = list.map(n => n.key)
      expect(new Set(keys).size, gid).toBe(keys.length)
    }
  })

  it('cites only plays from before the note', () => {
    for (const n of all) {
      for (const b of n.before) {
        const earlierGame = order.get(b.game_id)! < order.get(n.game_id)!
        const earlierPlay = b.game_id === n.game_id && b.sequence != null && n.sequence != null && b.sequence < n.sequence
        expect(earlierGame || earlierPlay, `${n.key} cites ${b.game_id}|${b.sequence}`).toBe(true)
      }
    }
  })

  it('writes plain text', () => {
    for (const n of all) {
      const text = `${n.text} ${n.detail ?? ''}`
      expect(text, n.key).not.toMatch(/undefined|NaN|null|Unknown|—/)
      expect(n.score).toBeGreaterThanOrEqual(0)
      expect(n.score).toBeLessThanOrEqual(100)
    }
  })

  it('shows readers only the top few, never a replaced note', () => {
    for (const list of notes.values()) {
      const shown = list.filter(n => n.public)
      expect(shown.length).toBeLessThanOrEqual(PUBLIC_CAP)
      for (const n of shown) {
        expect(n.score).toBeGreaterThanOrEqual(PUBLIC_BAR)
        expect(n.superseded).toBe(false)
      }
    }
  })

  it('knows the season by its known moments', () => {
    const text = (id: string) => (notes.get(games.find(g => g.id.startsWith(id))!.id) ?? []).map(n => n.text)
    expect(text('42a5249c')).toContain('First walk-off in WPBL history')
    // The only one-pitcher staff and the only zero on a scoreboard in 2026 were both the final day.
    expect(text('cfa6c463')).toEqual(expect.arrayContaining(['First complete game in WPBL history', 'First shutout in WPBL history']))
    expect(all.filter(n => n.text === 'First shutout in WPBL history')).toHaveLength(1)
    expect(all.some(n => n.kind.startsWith('dp:') && n.lens === 'crew')).toBe(true)
    expect(all.some(n => n.kind.startsWith('ofa:') && n.lens === 'league')).toBe(true)
  })

  // MLB keeps game streaks to the regular season, and a playoff game counted would also put four
  // teams' series into a league-wide "longest" that no regular-season run could match.
  it('keeps game streaks out of the postseason', () => {
    const byId = new Map(games.map(g => [g.id, g]))
    const game = all.filter(n => /^streak(?:-end)?:(?:hit|ob|hr|win|loss)$/.test(n.kind))
    expect(game.length).toBeGreaterThan(20)
    for (const n of game) expect(countsInStandings(byId.get(n.game_id)!), n.key).toBe(true)
  })

  it('shows one moment once, by its most specific kind', () => {
    const last = (notes.get(games.find(g => g.id.startsWith('cfa6c463'))!.id) ?? []).filter(n => n.public)
    expect(last.filter(n => /shutout|complete game/.test(n.text)).map(n => n.text)).toEqual(['First complete-game shutout in WPBL history'])
  })

  it('credits a pickoff to the fielder who threw it', () => {
    const chain = all.find(n => n.kind.startsWith('pk:2') && n.lens === 'league')!
    const mine = all.find(n => n.kind === 'pk' && n.lens === 'player' && n.game_id === chain.game_id && n.sequence === chain.sequence)!
    const row = plays.find(p => p.game_id === chain.game_id && p.sequence === chain.sequence)!
    expect(mine.players[0]).not.toBe(row.pitcher_id)
    const crew = all.find(n => n.kind === chain.kind && n.lens === 'crew' && n.game_id === chain.game_id && n.sequence === chain.sequence)!
    expect(mine.players[0]).toBe(crew.players[0])
  })

  it("counts each team's wins in its own history only", () => {
    const firsts = all.filter(n => n.kind === 'win' && n.nth === 1 && n.lens === 'club')
    expect(firsts).toHaveLength(teams.length)
    expect(all.some(n => n.kind === 'win' && n.lens === 'league')).toBe(false)
  })

  // A live game is the same walk with fewer plays: whatever a page showed mid-game, the finished
  // game shows too, on the same play. Streaks of plate appearances in a row are the exception, since
  // a run still going is only marked where the log stops.
  it('says the same thing live as after the final', () => {
    const finals = games.filter(g => g.status === 'final')
    for (const g of [finals[3], finals[17], finals[33]]) {
      const rows = plays.filter(p => p.game_id === g.id)
      const cut = rows[Math.floor(rows.length / 2)].sequence
      const live = wpblLiveNotes({
        ...input,
        games: games.map(x => (x.id === g.id ? { ...x, status: 'live' } : x)),
        plays: plays.filter(p => p.game_id !== g.id || p.sequence <= cut),
      }).get(g.id)!
      const done = new Map(notes.get(g.id)!.map(n => [n.key, n]))
      const comparable = (n: LiveNote) => n.category !== 'streak' && !n.kind.endsWith('walkoff') && n.lens !== 'game'
      expect(live.filter(comparable).length).toBeGreaterThan(5)
      for (const n of live.filter(comparable)) {
        expect(done.get(n.key)?.sequence, `${g.id.slice(0, 8)} ${n.key}`).toBe(n.sequence)
      }
    }
  })
})

const feed = (list: LiveNote[]) => list.filter(n => n.feed).sort(noteOrder)
const gameNotes = (id: string) => notes.get(games.find(g => g.id.startsWith(id))!.id)!

describe('the running feed', () => {
  // The point of it: what a reader sees mid-game cannot depend on how the game ends, so a replay's
  // feed is the live one's. One cut a game, at a different point in each. The notes of the last play
  // are left out: a run of strikeouts is marked where it stops, and the cut stops it.
  it.each(games.filter(g => notes.has(g.id)).map((g, i) => [`${g.game_date} ${g.id.slice(0, 8)}`, g, i] as const))('%s half played is the start of the finished one', (_, g, i) => {
    const rows = plays.filter(p => p.game_id === g.id).sort((a, b) => a.sequence - b.sequence)
    const cut = rows[Math.floor(rows.length * (0.2 + 0.7 * ((i * 7) % 40) / 40))].sequence
    const past = games.filter(x => order.get(x.id)! <= order.get(g.id)!)
    const ids = new Set(past.map(x => x.id))
    const live = wpblLiveNotes({
      ...input,
      games: past.map(x => (x.id === g.id ? { ...x, status: 'live' } : x)),
      plays: plays.filter(p => ids.has(p.game_id) && (p.game_id !== g.id || p.sequence <= cut)),
    }).get(g.id)!
    const upTo = (l: LiveNote[]) => feed(l).filter(n => n.shows !== 'final' && n.sequence! < cut).map(n => n.key)
    expect(upTo(live)).toEqual(upTo(notes.get(g.id)!))
  })

  it("keeps an early note a later one outranks", () => {
    const streak = gameNotes('42a5249c').find(n => n.text.startsWith('Kelsie Whitmore: hit in 10 straight games'))!
    expect([streak.feed, streak.public]).toEqual([true, false])
  })

  it('says the odds against a team, and the win that beat them', () => {
    const texts = feed(gameNotes('42a5249c')).map(n => [n.text, n.detail])
    expect(texts).toContainEqual(['San Francisco: down 5 after 6 innings', 'Teams down 5 or more after 6 in WPBL history: 0–13'])
    expect(texts).toContainEqual(['San Francisco: first win from 5 or more down after 6 innings in WPBL history', 'Teams down 5 or more after 6 before: 0–13'])
  })

  it('leaves the odds out of what sums a finished game up', () => {
    expect(all.filter(n => n.public && n.kind === 'situation:behind')).toEqual([])
  })

  it('is a companion, not a ticker', () => {
    const sizes = [...notes.values()].map(l => feed(l).length)
    const mean = sizes.reduce((a, b) => a + b, 0) / sizes.length
    expect(mean).toBeGreaterThan(8)
    expect(mean).toBeLessThan(18)
  })
})

describe('readWpblPlay', () => {
  it('reads double plays, throw chains and errors off the scorer\'s words', () => {
    expect(readWpblPlay('Andreanne Leblanc grounded into double play 2b to ss to 1b (1-2 BKK); Ayaka Yamamoto out on the play.'))
      .toEqual({ chains: [{ what: 'dp', base: null, chain: ['2b', 'ss', '1b'], how: null }], errors: [] })
    expect(readWpblPlay('Hyeonah Kim out at second c to ss to 3b to 2b, picked off.').chains)
      .toEqual([{ what: 'out', base: 'second', chain: ['c', 'ss', '3b', '2b'], how: 'pk' }])
    expect(readWpblPlay('Elodie Ciamarro out at second c to ss, caught stealing.').chains[0].how).toBe('cs')
    expect(readWpblPlay('Jua Park singled to left field, RBI (0-1 K); Skylar Kaplan advanced to third, out at home lf to 3b to c; Andreanne Leblanc scored.').chains)
      .toEqual([{ what: 'out', base: 'home', chain: ['lf', '3b', 'c'], how: null }])
    expect(readWpblPlay('Mo\'ne Davis reached first on an error by cf (0-1 K).').errors).toEqual(['cf'])
  })
})

describe('posting a note', () => {
  const record = all.find(n => n.category === 'record' && n.detail)!
  const rare = all.find(n => n.category === 'rare' && n.detail)!
  const url = 'https://sportydolphin.fun/wpbl/games/x#play-4'

  it("keeps the history line for a record and drops a rare note's date", () => {
    expect(notePostText(record, url)).toBe(`${record.text}\n${record.detail}\n\n${url}`)
    expect(notePostText(rare, url)).toBe(`${rare.text}\n\n${url}`)
  })

  it('fits Bluesky and never cuts the link', () => {
    const long = { ...record, text: 'x'.repeat(400) }
    const text = notePostText(long, url)
    expect(text.length).toBeLessThanOrEqual(300)
    expect(text.endsWith(url)).toBe(true)
  })

  it('flags a post the engine no longer produces', () => {
    const list = notes.get(record.game_id)!
    const posts = [
      { note_key: record.key, game_id: record.game_id },
      { note_key: 'gone|after|a|correction', game_id: record.game_id },
      { note_key: 'other|game', game_id: 'someone-else' },
    ]
    expect(postedButGone(posts, record.game_id, list).map(p => p.note_key)).toEqual(['gone|after|a|correction'])
  })
})
