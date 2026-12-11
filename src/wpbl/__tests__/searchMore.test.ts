import { describe, expect, it } from 'vitest'
import { clipsByPlay, clubRuns, firstPitchMinutes, gameRecord, matchClips, parseAwardAsk, parseLeagueAwardAsk, parseGameDetailAsk, parseGameRecord, parseStandingsAsk, parseStreakAsk, parseVideoAsk, playerRuns } from '../searchMore'
import type { WpblBattingLine, WpblGame, WpblVideo, WpblVideoTag } from '../types'

// Three questions the search box reads with the section's own data: clips, a game's records and
// streaks. The words are pinned here, and so is what each one counts (Nov 11, 2026).

const CLUBS = [
  { id: 'BOS', names: ['BOS', 'Boston', 'Hunters', 'Boston Hunters'] },
  { id: 'LA', names: ['LA', 'Los Angeles', 'Queens', 'Los Angeles Queens'] },
]

const game = (id: string, date: string, home: string, away: string, hs: number, as: number, over: Partial<WpblGame> = {}): WpblGame => ({
  id, game_date: date, start_time: null, home_team_id: home, away_team_id: away, venue: null, status: 'final',
  home_score: hs, away_score: as, innings: 7, notes: null, created_at: '', updated_at: '', ...over,
})

describe('the words', () => {
  it('reads a clip by player, team, opponent, play and year, and leaves a bare "videos" and a first alone', () => {
    expect(parseVideoAsk('geldenhuis home run video', CLUBS)).toEqual({ season: null, kind: 'hr', who: 'geldenhuis' })
    expect(parseVideoAsk('hunters vs queens highlights', CLUBS)).toEqual({ teamId: 'BOS', oppId: 'LA', season: null })
    expect(parseVideoAsk('walk-off clips', CLUBS)).toEqual({ season: null, kind: 'walkoff' })
    for (const t of ['videos', 'watch', 'video of the first hunters double', 'hunters doubles']) expect(parseVideoAsk(t, CLUBS), t).toBeNull()
  })

  it('reads a game record for the league, a team, an opponent and a year', () => {
    expect(parseGameRecord('longest game', CLUBS)).toEqual({ measure: 'longest', season: null })
    expect(parseGameRecord("hunters' biggest loss", CLUBS)).toEqual({ measure: 'loss', teamId: 'BOS', season: null })
    expect(parseGameRecord('highest-scoring game vs queens 2026', CLUBS)).toEqual({ measure: 'highest', oppId: 'LA', season: 2026 })
    // The league's biggest loss is its biggest win; a word nothing places is no question.
    expect(parseGameRecord('biggest loss', CLUBS)?.measure).toBe('win')
    for (const t of ['longest game whitmore', 'most runs in a game', 'blowouts']) expect(parseGameRecord(t, CLUBS), t).toBeNull()
  })

  it('reads a team\'s streaks and a player\'s, and leaves the league\'s longest hitting streak to Find', () => {
    expect(parseStreakAsk('hunters streak', CLUBS)).toEqual({ kind: 'club', teamId: 'BOS', type: null, longest: false, season: null })
    expect(parseStreakAsk('longest winning streak', CLUBS)).toEqual({ kind: 'club', type: 'W', longest: true, season: null })
    expect(parseStreakAsk('whitmore hitting streak', CLUBS)).toEqual({ kind: 'player', who: 'whitmore', type: 'hit', season: null })
    expect(parseStreakAsk('whitmore streak', CLUBS)).toEqual({ kind: 'player', who: 'whitmore', type: null, season: null })
    expect(parseStreakAsk('active hitting streaks', CLUBS)).toEqual({ kind: 'player', type: 'hit', season: null })
    for (const t of ['longest hitting streak', 'hitting streaks']) expect(parseStreakAsk(t, CLUBS), t).toBeNull()
    expect(parseStreakAsk('whitmore longest hit streak', CLUBS)).toEqual({ kind: 'player', who: 'whitmore', type: 'hit', season: null, longest: true })
  })
})

describe('a game\'s records', () => {
  const games = [
    game('a', '2026-08-01', 'BOS', 'LA', 9, 1),
    game('b', '2026-08-02', 'LA', 'BOS', 3, 2, { innings: 9 }),
    game('c', '2026-08-03', 'LA', 'BOS', 8, 0),
    // A semifinal: never a record, like every other season total.
    game('p', '2026-09-10', 'BOS', 'LA', 20, 0, { game_type: 'Semifinal' }),
  ]

  it('holds the postseason out and keeps every game tied', () => {
    expect(gameRecord({ measure: 'win', season: null }, games)).toEqual({ games: [games[0], games[2]], value: 8 })
    expect(gameRecord({ measure: 'longest', season: null }, games)).toEqual({ games: [games[1]], value: 9 })
  })

  it('reads a team\'s own wins and losses', () => {
    expect(gameRecord({ measure: 'win', teamId: 'BOS', season: null }, games)!.games.map(g => g.id)).toEqual(['a'])
    expect(gameRecord({ measure: 'loss', teamId: 'BOS', season: null }, games)!.games.map(g => g.id)).toEqual(['c'])
    expect(gameRecord({ measure: 'lowest', season: null }, games)).toMatchObject({ value: 5 })
  })

  // "extra inning games" found nothing (search scorecard, Dec 1, 2026): every game past regulation.
  it('lists every extra-inning game, latest first, and reads the words for them', () => {
    expect(parseGameRecord('extra inning games', CLUBS)).toEqual({ measure: 'extra', season: null })
    expect(parseGameRecord('hunters games that went to extras', CLUBS)).toEqual({ measure: 'extra', teamId: 'BOS', season: null })
    const more = [...games, game('d', '2026-08-04', 'BOS', 'LA', 4, 3, { innings: 8 })]
    expect(gameRecord({ measure: 'extra', season: null }, more)).toEqual({ games: [more[4], more[1]], value: 2 })
  })
})

describe('streaks', () => {
  it('runs each team\'s wins and losses in the order played, the postseason out', () => {
    const games = [
      game('1', '2026-08-01', 'BOS', 'LA', 2, 1), game('2', '2026-08-02', 'BOS', 'LA', 2, 1),
      game('3', '2026-08-03', 'LA', 'BOS', 5, 1), game('p', '2026-09-10', 'BOS', 'LA', 9, 0, { game_type: 'Postseason' }),
    ]
    const { current, all } = clubRuns(games, 2026)
    expect(current.get('BOS')).toMatchObject({ type: 'L', count: 1 })
    expect(current.get('LA')).toMatchObject({ type: 'W', count: 1 })
    expect(all.filter(r => r.teamId === 'BOS').map(r => `${r.type}${r.count}`)).toEqual(['W2', 'L1'])
  })

  // The record books' rule, which Find's streaks keep: a game walked every time neither extends a
  // hitting streak nor ends it.
  it('counts a player\'s streak through a game with no at-bat', () => {
    const line = (game_id: string, ab: number, h: number, bb = 0): WpblBattingLine =>
      ({ game_id, player_id: 'p', ab, h, bb, hbp: 0, sf: 0, sh: 0 }) as WpblBattingLine
    const lines = [line('1', 3, 1), line('2', 0, 0, 3), line('3', 4, 2), line('4', 3, 0), line('5', 2, 1)]
    const when = (l: { game_id: string }) => `2026-08-0${l.game_id}`
    const hit = playerRuns(lines, when, 'hit')
    expect(hit.longest).toEqual({ count: 2, from: '2026-08-01', to: '2026-08-03' })
    expect(hit.current).toEqual({ count: 1, from: '2026-08-05', to: '2026-08-05' })
    expect(playerRuns(lines, when, 'ob').longest.count).toBe(3)
  })
})

describe('clips', () => {
  const video = (id: string, at: string, game_id: string | null = null): WpblVideo =>
    ({ video_id: id, channel_id: 'c', title: id, published_at: at, thumbnail_url: null, kind: 'highlight', game_id }) as WpblVideo
  const tag = (video_id: string, over: Partial<WpblVideoTag>): WpblVideoTag =>
    ({ video_id, game_id: null, play_sequence: null, inning: null, half: null, team_id: null, player_ids: [], method: 'play', ...over })
  const games = [game('g1', '2026-08-01', 'BOS', 'LA', 3, 2)]
  const videos = [video('hr', '2026-08-02'), video('k', '2026-08-03'), video('recap', '2026-08-04', 'g1')]
  const tags = new Map([
    ['hr', tag('hr', { game_id: 'g1', play_sequence: 4, event_type: 'home_run', team_id: 'BOS', player_ids: ['ann'] })],
    ['k', tag('k', { game_id: 'g1', play_sequence: 9, event_type: 'strikeout', team_id: 'LA', player_ids: ['bo', 'ace'] })],
  ])

  it('finds a team\'s plays and games, a player\'s clips and a kind, newest first', () => {
    const ids = (ask: Parameters<typeof matchClips>[0], who: string[] | null = null) => matchClips(ask, videos, tags, games, who, null).map(c => c.video.video_id)
    expect(ids({ teamId: 'BOS', season: null })).toEqual(['recap', 'hr'])
    expect(ids({ season: null }, ['ann'])).toEqual(['hr'])
    expect(ids({ season: null, kind: 'hr' })).toEqual(['hr'])
    expect(ids({ season: 2025 })).toEqual([])
  })

  it('keys each pinned clip by its play', () => {
    expect([...clipsByPlay(videos, tags).keys()]).toEqual(['g1|4', 'g1|9'])
  })
})

describe('standings questions', () => {
  const ask = (t: string) => parseStandingsAsk(t, CLUBS)
  // The Nov 20, 2026 probe: each offered nothing, or MLB's charts.
  it('reads the best and worst, home and road, run differential and the expected record', () => {
    expect(ask('best record')).toEqual({ measure: 'record', pick: 'best', season: null })
    expect(ask('worst record 2026')).toEqual({ measure: 'record', pick: 'worst', season: 2026 })
    expect(ask('road records')).toEqual({ measure: 'road', pick: null, season: null })
    expect(ask('best home record')).toEqual({ measure: 'home', pick: 'best', season: null })
    expect(ask('best run differential')).toEqual({ measure: 'rundiff', pick: 'best', season: null })
    expect(ask('pythagorean record')).toEqual({ measure: 'pythag', pick: null, season: null })
    expect(ask('hunters run differential')).toEqual({ measure: 'rundiff', pick: null, teamId: 'BOS', season: null })
    expect(ask('games remaining')).toEqual({ measure: 'remaining', pick: null, season: null })
  })
  // The Dec 6, 2026 probe: a team's record opened its page with no figure, "games back" finished "back"
  // into backwards strikeouts, and "best team" found nothing.
  it("reads a team's record, games back, and the best and worst team", () => {
    expect(ask('queens record')).toEqual({ measure: 'record', pick: null, teamId: 'LA', season: null })
    expect(ask('hunters wins and losses')).toEqual({ measure: 'record', pick: null, teamId: 'BOS', season: null })
    expect(ask('hunters games back')).toEqual({ measure: 'gb', pick: null, teamId: 'BOS', season: null })
    expect(ask('games behind')).toEqual({ measure: 'gb', pick: null, season: null })
    expect(ask('best team')).toEqual({ measure: 'record', pick: 'best', season: null })
    expect(ask('who is the worst team')).toEqual({ measure: 'record', pick: 'worst', season: null })
  })
  it("leaves Find's team records and other questions alone", () => {
    for (const t of ['hunters home record', 'hunters record vs queens', 'record in one-run games', 'records', '3rd inning', 'most hr record'])
      expect(ask(t), t).toBeNull()
  })
})


// The Dec 6, 2026 probe of 258 phrasings: each of these led with a player whose name held the word,
// or with the innings record, though RetroWPBL's transcriptions answer them.
describe('game details questions', () => {
  it('reads time, weather, day or night, umpires and the park', () => {
    expect(parseGameDetailAsk('longest game by time', CLUBS)).toEqual({ kind: 'duration', pick: 'long', season: null })
    expect(parseGameDetailAsk('quickest game', CLUBS)).toEqual({ kind: 'duration', pick: 'short', season: null })
    expect(parseGameDetailAsk('how long are games', CLUBS)).toEqual({ kind: 'duration', pick: null, season: null })
    expect(parseGameDetailAsk('weather', CLUBS)).toEqual({ kind: 'temp', pick: null, season: null })
    expect(parseGameDetailAsk('hottest game 2026', CLUBS)).toEqual({ kind: 'temp', pick: 'hot', season: 2026 })
    expect(parseGameDetailAsk('Hunters night games', CLUBS)).toEqual({ kind: 'daynight', pick: 'night', teamId: 'BOS', season: null })
    expect(parseGameDetailAsk('umpires', CLUBS)).toEqual({ kind: 'umpires', season: null })
    expect(parseGameDetailAsk('ballpark', CLUBS)).toEqual({ kind: 'park', season: null })
  })
  it('reads the size of the zone before the crew', () => {
    expect(parseGameDetailAsk('biggest strike zone', CLUBS)).toEqual({ kind: 'zone', pick: 'big', season: null })
    expect(parseGameDetailAsk('which umpire has the biggest strike zone?', CLUBS)).toEqual({ kind: 'zone', pick: 'big', season: null })
    expect(parseGameDetailAsk('tightest zone 2026', CLUBS)).toEqual({ kind: 'zone', pick: 'small', season: 2026 })
    expect(parseGameDetailAsk('ump scorecards', CLUBS)).toEqual({ kind: 'zone', pick: null, season: null })
    expect(parseGameDetailAsk('umpire scorecard', CLUBS)).toEqual({ kind: 'zone', pick: null, season: null })
    expect(parseGameDetailAsk('Hunters strike zone', CLUBS)).toEqual({ kind: 'zone', pick: null, teamId: 'BOS', season: null })
    // The crew's own question is unchanged, and the zone's filler words do not loosen the others.
    expect(parseGameDetailAsk('home plate umpires', CLUBS)).toEqual({ kind: 'umpires', season: null })
    expect(parseGameDetailAsk('who has the longest game by time', CLUBS)).toBeNull()
    expect(parseGameDetailAsk('Sato strike zone', CLUBS)).toBeNull()
  })
  it('reads graded calls before the zone and the crew', () => {
    expect(parseGameDetailAsk('most accurate umpire', CLUBS)).toEqual({ kind: 'calls', pick: 'best', season: null })
    expect(parseGameDetailAsk('worst umpire 2026', CLUBS)).toEqual({ kind: 'calls', pick: 'worst', season: 2026 })
    expect(parseGameDetailAsk('umpire accuracy', CLUBS)).toEqual({ kind: 'calls', pick: null, season: null })
    expect(parseGameDetailAsk('missed calls', CLUBS)).toEqual({ kind: 'calls', pick: null, season: null })
  })
  it('leaves a name, a stat beside the words and an opponent to the other readers', () => {
    expect(parseGameDetailAsk('jua park', CLUBS)).toBeNull()
    expect(parseGameDetailAsk('ela day', CLUBS)).toBeNull()
    expect(parseGameDetailAsk('hr in night games', CLUBS)).toBeNull()
    expect(parseGameDetailAsk('Hunters night games vs Queens', CLUBS)).toBeNull()
  })
  it('takes the longest game by time from the innings record', () => {
    // The innings record still reads its own words; the detail reader is asked first for the time.
    expect(parseGameRecord('longest game', CLUBS)?.measure).toBe('longest')
  })
  it('reads a first pitch as minutes, 5 p.m. on being night', () => {
    expect(firstPitchMinutes('7:30PM')).toBe(19 * 60 + 30)
    expect(firstPitchMinutes('1:00PM')).toBe(13 * 60)
    expect(firstPitchMinutes('12:05PM')).toBe(12 * 60 + 5)
    expect(firstPitchMinutes('TBD')).toBeNull()
  })
})

describe('extra innings alone', () => {
  it('lists the games, and leaves a stat in extras to Find', () => {
    expect(parseGameRecord('extra innings', CLUBS)?.measure).toBe('extra')
    expect(parseGameRecord('hunters extra innings', CLUBS)).toEqual({ measure: 'extra', teamId: 'BOS', oppId: undefined, season: null })
    expect(parseGameRecord('hr in extra innings', CLUBS)).toBeNull()
  })
})

describe('award questions', () => {
  it('names the fan award the majors name theirs for', () => {
    expect(parseAwardAsk('mvp')).toBe('mvp')
    expect(parseAwardAsk('who won mvp?')).toBe('mvp')
    expect(parseAwardAsk('gold glove')).toBe('glove')
    expect(parseAwardAsk('cy young 2026')).toBe('pitcher')
    expect(parseAwardAsk('rookie of the year')).toBe('rookie')
  })
  it('leaves a stat beside the word to the rankings', () => {
    expect(parseAwardAsk('mvp race war')).toBeNull()
    expect(parseAwardAsk('whitmore mvp')).toBeNull()
  })
})

describe('parseLeagueAwardAsk', () => {
  it('names the league award a question asks about', () => {
    expect(parseLeagueAwardAsk('who won mvp?')).toBe('mvp')
    expect(parseLeagueAwardAsk('dpoy')).toBe('dpoy')
    expect(parseLeagueAwardAsk('defensive player of the year 2026')).toBe('dpoy')
    expect(parseLeagueAwardAsk('offensive player of the year')).toBe('opoy')
    expect(parseLeagueAwardAsk('wpbl legacy award')).toBe('legacy')
    expect(parseLeagueAwardAsk('cy young')).toBe('poy')
    // Typed ahead: the box answers before the last letter.
    expect(parseLeagueAwardAsk('dpo')).toBe('dpoy')
    expect(parseLeagueAwardAsk('legac')).toBe('legacy')
  })
  it('leaves a question about something else alone', () => {
    expect(parseLeagueAwardAsk('whitmore mvp')).toBeNull()
    expect(parseLeagueAwardAsk('legacy of the queens')).toBeNull()
  })
})
