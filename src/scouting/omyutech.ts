// Japan's women's cups on Omyutech, for the scouting hub (docs/SCOUTING_HUB.md). Pure:
// scripts/lib/omyutechFetch.ts fetches the files, scripts/load-scouting.ts writes what this returns.
//
// Names are kanji, as Omyutech gives them, with no romanization: a machine reading of a given name
// is wrong often enough to join two people who are not one. So a Japanese player here is joined to
// a romanized person in the hub (a World Cup or WPBL player) only when a matcher has answered the
// question `japanJoinQuestions` asks (scout_matches; the hub's readers apply the answer); across
// Omyutech's own cups a player is the same kanji name with the same birthday.

export interface JapanCup { cupId: string; event: string; season: number; league?: true }

// The Premier Venus League's cup already counts its interleague games (交流戦, a cup of its own):
// load the league cup only, never both, or those games count twice.
export const JAPAN_CUPS: readonly JapanCup[] = [
  { cupId: '20260002150', event: "All-Japan Women's Championship 2026", season: 2026 },
  { cupId: '20250000993', event: "All-Japan Women's Adult Team Championship 2025", season: 2025 },
  { cupId: '20260022217', event: "All-Japan Women's Adult Team Championship 2026", season: 2026 },
  { cupId: '20250024851', event: 'Premier Venus League 2025', season: 2025, league: true },
  { cupId: '20260007467', event: 'Premier Venus League 2026', season: 2026, league: true },
]

export const JAPAN_SOURCE = 'japan'

/** A row of json/teamStats.action's `batStats` or `pitchStats`. `playerId` -1 is the team. */
export interface OmyuStatRow { playerId: number; playerName: string | null; [stat: string]: unknown }

/** A player in json/teamPersons.action's `players`. */
export interface OmyuPerson {
  id: number
  name: string | null
  birthday?: string | null
  defensePosition?: string | null
  bHand?: string | null
  pHand?: string | null
}

export interface OmyuTeam {
  cup: JapanCup
  teamId: string
  teamName: string
  /** The team page's "(高校硬式・女子・岩手)". */
  category: string
  stats: { batStats?: OmyuStatRow[] | null; pitchStats?: OmyuStatRow[] | null }
  persons: { players?: OmyuPerson[] | null }
}

export interface JapanBio { position: string | null; bats: string | null; throws: string | null; birth_date: string | null }

export interface JapanPlayer {
  cup: JapanCup
  playerId: number
  name: string
  team: string
  level: string
  bio: JapanBio
  batting: Record<string, number> | null
  pitching: Record<string, number> | null
}

const num = (v: unknown): number => {
  const x = typeof v === 'string' ? Number(v) : v
  return typeof x === 'number' && Number.isFinite(x) ? x : 0
}
const clean = (s: string | null | undefined) => (s ?? '').replace(/[\s\u3000]+/g, ' ').trim()

/** "2008年05月04日" → "2008-05-04". */
export function isoBirthday(s: string | null | undefined): string | null {
  const m = /^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(clean(s))
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (y < 1940 || y > 2020 || mo < 1 || mo > 12 || d < 1 || d > 31) return null
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** A team's level from its category: 高校 a high school, 大学 a university, 中学 a junior high,
 *  anything else (a company or independent team) an adult team. */
export function levelOf(category: string): string {
  if (category.includes('高校')) return 'High school'
  if (category.includes('大学')) return 'University'
  if (category.includes('中学')) return 'Junior high'
  return 'Adult'
}

const POSITIONS: Readonly<Record<string, string>> = { Pitcher: 'P', Catcher: 'C', Infielder: 'IF', Outfielder: 'OF' }
const HANDS = new Set(['L', 'R', 'B'])
const hand = (s: string | null | undefined) => (HANDS.has(clean(s)) ? clean(s) : null)

// dobNum is doubles and dbNum hit by pitch (死球, "dead ball"), not the other way round: with them
// so, every 2026 Venus League batter's plate appearances and total bases add up, and with them
// swapped hardly any do.
const BAT: ReadonlyArray<[string, string]> = [
  ['gameNum', 'g'], ['paNum', 'pa'], ['atbatNum', 'ab'], ['hitsNum', 'h'], ['dobNum', 'doubles'], ['trbNum', 'triples'],
  ['hrNum', 'hr'], ['bbNum', 'bb'], ['dbNum', 'hbp'], ['soNum', 'so'], ['sbNum', 'sb'], ['csNum', 'cs'],
  ['sfNum', 'sf'], ['shNum', 'sh'], ['runsNum', 'r'], ['rbiNum', 'rbi'],
]
const PIT: ReadonlyArray<[string, string]> = [
  ['gameNum', 'g'], ['startNum', 'gs'], ['hits_allowed', 'h'], ['runsAllowed', 'r'], ['earnedRuns', 'er'],
  ['fourBall', 'bb'], ['deadBall', 'hbp'], ['earnedStrikeouts', 'so'], ['hrAllowed', 'hr'], ['batterNum', 'bf'],
  ['winNum', 'w'], ['lossNum', 'l'], ['saveNum', 'sv'],
]
const outsOf = (r: OmyuStatRow) => num(r.pitchInning) * 3 + num(r.pitchInningfraction)
const pick = (r: OmyuStatRow, keys: ReadonlyArray<[string, string]>) => Object.fromEntries(keys.map(([from, to]) => [to, num(r[from])]))

/** One team's players at one cup, and every way its numbers fail to add up: the players' rows
 *  against the team row, a pitcher's games against their total, and a batter's plate appearances
 *  and total bases against their parts.
 *
 *  These are Omyutech's own disagreements, reported rather than refused: a Venus League team's row
 *  counts players its player list no longer shows (players who left during the season, as far as
 *  can be told), and a few pitchers' games differ from their totals by an out or two. Each player's
 *  line is Omyutech's own total for them, which is what its stats pages show. */
export function teamPlayers(t: OmyuTeam): { players: JapanPlayer[]; problems: string[] } {
  const where = `${t.cup.cupId} ${t.teamName}`
  const problems: string[] = []
  const bat = t.stats.batStats ?? []
  const pit = t.stats.pitchStats ?? []
  const persons = new Map((t.persons.players ?? []).map(p => [p.id, p]))
  const players = new Map<number, JapanPlayer>()
  const level = levelOf(t.category)
  const base = (r: OmyuStatRow): JapanPlayer => {
    const have = players.get(r.playerId)
    if (have) return have
    const p = persons.get(r.playerId)
    const name = clean(p?.name) || clean(r.playerName)
    const made: JapanPlayer = {
      cup: t.cup, playerId: r.playerId, name, team: t.teamName, level,
      bio: {
        position: POSITIONS[clean(p?.defensePosition)] ?? null, bats: hand(p?.bHand), throws: hand(p?.pHand),
        birth_date: isoBirthday(p?.birthday),
      },
      batting: null, pitching: null,
    }
    players.set(r.playerId, made)
    return made
  }

  const sum = (rows: OmyuStatRow[], f: (r: OmyuStatRow) => number) => rows.reduce((a, r) => a + f(r), 0)
  const batRows = bat.filter(r => r.playerId > 0)
  const batTeam = bat.find(r => r.playerId === -1)
  for (const r of batRows) {
    const p = base(r)
    if (p.batting) { problems.push(`${where}: ${p.name} has two batting rows`); continue }
    const b = pick(r, BAT)
    const parts = b.ab + b.bb + b.hbp + b.sf + b.sh
    // One more is catcher's interference, a plate appearance that is none of the parts.
    if (b.pa !== parts && b.pa !== parts + 1) problems.push(`${where}: ${p.name} has ${b.pa} plate appearances and ${parts} in parts`)
    const tb = b.h + b.doubles + 2 * b.triples + 3 * b.hr
    if ('tbNum' in r && tb !== num(r.tbNum)) problems.push(`${where}: ${p.name}'s hits make ${tb} total bases, the row says ${num(r.tbNum)}`)
    p.batting = b
  }
  if (batRows.length) {
    if (!batTeam) problems.push(`${where}: no team batting row`)
    else for (const [from, to] of BAT.filter(([, k]) => k !== 'g')) {
      const s = sum(batRows, r => num(r[from]))
      if (s !== num(batTeam[from])) problems.push(`${where}: batting ${to} adds to ${s}, the team row says ${num(batTeam[from])}`)
    }
  }

  // A pitcher's first row is their total; the rows after it, until the next pitcher, are their games.
  const pitTeam = pit.find(r => r.playerId === -1)
  const totals: OmyuStatRow[] = []
  for (let i = 0; i < pit.length; i++) {
    const r = pit[i]
    if (r.playerId <= 0) continue
    if (i > 0 && pit[i - 1].playerId === r.playerId) continue
    const games: OmyuStatRow[] = []
    for (let j = i + 1; j < pit.length && pit[j].playerId === r.playerId; j++) games.push(pit[j])
    totals.push(r)
    const p = base(r)
    if (p.pitching) { problems.push(`${where}: ${p.name} has two pitching totals`); continue }
    p.pitching = { ...pick(r, PIT), outs: outsOf(r) }
    if (games.length && (sum(games, outsOf) !== outsOf(r) || sum(games, g => num(g.batterNum)) !== num(r.batterNum))) {
      problems.push(`${where}: ${p.name}'s games add to ${sum(games, outsOf)} outs and ${sum(games, g => num(g.batterNum))} batters, the total says ${outsOf(r)} and ${num(r.batterNum)}`)
    }
  }
  if (totals.length) {
    if (!pitTeam) problems.push(`${where}: no team pitching row`)
    else {
      for (const [from, to] of PIT.filter(([, k]) => !['g', 'gs', 'w', 'l', 'sv'].includes(k))) {
        const s = sum(totals, r => num(r[from]))
        if (s !== num(pitTeam[from])) problems.push(`${where}: pitching ${to} adds to ${s}, the team row says ${num(pitTeam[from])}`)
      }
      if (sum(totals, outsOf) !== outsOf(pitTeam)) problems.push(`${where}: outs add to ${sum(totals, outsOf)}, the team row says ${outsOf(pitTeam)}`)
    }
  }
  for (const p of players.values()) if (!p.name) problems.push(`${where}: player ${p.playerId} has no name`)
  return { players: [...players.values()], problems }
}

// ── People ──────────────────────────────────────────────────────────────────────────────────

/** "田中 璃奈" and "田中璃奈" are one name: Omyutech spaces family and given names, mostly. */
export const kanjiKey = (name: string) => name.normalize('NFKC').replace(/\s+/g, '')

/** Players from abroad are spelled in Latin letters, a new way at each cup: "Claire O Sullivan",
 *  "O＇Sullivan Claire". Only the letters are compared. */
const lettersOf = (name: string) => name.normalize('NFKC').toLowerCase().replace(/[^a-z]/g, '')
const isLatin = (name: string) => /^[a-z]/.test(kanjiKey(name).toLowerCase())

/** Omyutech players from abroad known to be someone the hub holds, joined by the loader. The matcher
 *  cannot do it: its questions are for players from Japan, and one answer is one Omyutech person,
 *  where Claire O'Sullivan is three. `names` are letters only, in each order seen. A birthday that
 *  disagrees is someone else; one Omyutech leaves out (Elodie's) joins on the name. The owner
 *  approved all six on Dec 25, 2026: Claire on the birthday, the two Korean players on the birth
 *  year, and Elodie, Abbey Kelly and Elise Berger on the name alone. */
export interface JapanJoin { names: readonly string[]; birth_date: string; hub_id: string; name: string; country: string }
export const JAPAN_JOINS: readonly JapanJoin[] = [
  { names: ['claireosullivan', 'osullivanclaire'], birth_date: '1995-02-13', hub_id: 'wpbl:ea0925c9-1c81-44e5-9c86-fe0f12650161', name: "Claire O'Sullivan", country: 'AUS' },
  { names: ['elodieosullivan', 'osullivanelodie'], birth_date: '1993-07-29', hub_id: 'wpbl:8b89cdf1-9510-4518-8bee-83bf205711b3', name: "Elodie O'Sullivan", country: 'AUS' },
  { names: ['kellyabbey', 'abbeykelly'], birth_date: '1998-09-22', hub_id: 'wbsc:abbey-kelly', name: 'Abbey Kelly', country: 'AUS' },
  { names: ['elisemarieberger', 'eliseberger', 'bergerelise'], birth_date: '2005-08-02', hub_id: 'wbsc:elise-berger', name: 'Elise Berger', country: 'USA' },
  { names: ['leeyujin', 'yujinlee'], birth_date: '2006-03-18', hub_id: 'wbsc:yujin-lee', name: 'Yujin Lee', country: 'KOR' },
  { names: ['jungdaeun', 'daeunjung'], birth_date: '2008-09-16', hub_id: 'wbsc:daeun-jung', name: 'Daeun Jung', country: 'KOR' },
]
const joinOf = (p: JapanPerson, joins: readonly JapanJoin[]) =>
  joins.find(j => isLatin(p.name) && j.names.includes(lettersOf(p.name)) && (p.birth_date === null || p.birth_date === j.birth_date))

interface JapanRowPerson { id: string; name: string; country: string | null; wpbl_player_id: string | null }
export interface JapanRows {
  people: JapanRowPerson[]
  /** The people the joins hang lines on: another source's people, never renamed. */
  known: JapanRowPerson[]
  lines: {
    person_id: string; source: string; event_key: string; season: number; event: string; team: string | null
    level: string; batting: Record<string, number> | null; pitching: Record<string, number> | null; url: string | null
  }[]
  bios: { id: string; position: string | null; bats: string | null; throws: string | null; birth_date: string | null }[]
}

export interface JapanPerson { id: string; name: string; birth_date: string | null; players: JapanPlayer[] }

/** One person per kanji name and birthday. A player whose birthday one cup left out joins the
 *  only person of that name; with two, the load stops. */
export function japanPeople(players: readonly JapanPlayer[]): JapanPerson[] {
  const byName = new Map<string, JapanPlayer[]>()
  for (const p of players) byName.set(kanjiKey(p.name), [...(byName.get(kanjiKey(p.name)) ?? []), p])
  const out: JapanPerson[] = []
  for (const [key, ps] of [...byName].sort(([a], [b]) => a.localeCompare(b))) {
    const days = [...new Set(ps.map(p => p.bio.birth_date).filter((d): d is string => !!d))].sort()
    const unknown = ps.filter(p => !p.bio.birth_date)
    if (days.length > 1 && unknown.length) throw new Error(`${ps[0].name} at ${unknown[0].cup.cupId} has no birthday, and two people share the name: place them by hand`)
    const groups = days.length ? days.map(d => ps.filter(p => p.bio.birth_date === d || (days.length === 1 && !p.bio.birth_date))) : [ps]
    for (const g of groups) {
      const day = g.find(p => p.bio.birth_date)?.bio.birth_date ?? null
      // The id has the birthday or, without one, the first Omyutech id: either way, stable from load to load.
      const id = `omyu:${day ? day.replace(/-/g, '') : `p${Math.min(...g.map(p => p.playerId))}`}-${key}`
      const recent = [...g].sort((a, b) => b.cup.season - a.cup.season || b.cup.cupId.localeCompare(a.cup.cupId))
      const cups = new Set<string>()
      for (const p of recent) {
        if (cups.has(p.cup.cupId)) throw new Error(`${p.name} (${id}) has two players at cup ${p.cup.cupId}: split them by hand`)
        cups.add(p.cup.cupId)
      }
      out.push({ id, name: recent[0].name, birth_date: day, players: recent })
    }
  }
  return out
}

export const cupUrl = (cup: JapanCup) => `https://baseball.omyutech.com/CupHomePageMain.action?cupId=${cup.cupId}`

/** A romanized Japanese person the hub already holds (World Cup, WBSC events, WPBL). */
export interface HubPerson {
  id: string; name: string; wpbl_player_id: string | null
  birth_year: number | null; birth_date: string | null; bats: string | null; throws: string | null
}

/** Every Omyutech person under their own id, matched or not: an answer is applied when the hub
 *  reads (scout_all_lines), so taking one back needs no reload. The exception is `joins`, whose
 *  lines go straight to the person the hub holds. A Latin-letter name is a player from abroad whose country
 *  Omyutech does not give, so it is left empty rather than called Japan. */
export function japanRows(people: readonly JapanPerson[], joins: readonly JapanJoin[] = JAPAN_JOINS): JapanRows {
  const out: JapanRows = { people: [], known: [], lines: [], bios: [] }
  const joinedCups = new Set<string>()
  for (const p of people) {
    const join = joinOf(p, joins)
    const id = join?.hub_id ?? p.id
    const wpblId = id.startsWith('wpbl:') ? id.slice('wpbl:'.length) : null
    if (join) {
      for (const x of p.players) {
        const at = `${id} ${x.cup.cupId}`
        if (joinedCups.has(at)) throw new Error(`${join.name} has two players at cup ${x.cup.cupId}: split them by hand`)
        joinedCups.add(at)
      }
      if (!out.known.some(k => k.id === id)) out.known.push({ id, name: join.name, country: join.country, wpbl_player_id: wpblId })
    } else {
      out.people.push({ id, name: p.name, country: isLatin(p.name) ? null : 'JPN', wpbl_player_id: null })
    }
    const first = <K extends keyof JapanBio>(f: K): JapanBio[K] => p.players.map(x => x.bio[f]).find(v => v !== null) ?? null
    // The WPBL's own bio wins; a WBSC person's gaps (a full birthday, hands) are worth filling.
    if (!wpblId) out.bios.push({ id, position: first('position'), bats: first('bats'), throws: first('throws'), birth_date: p.birth_date })
    for (const x of p.players) {
      out.lines.push({
        person_id: id, source: JAPAN_SOURCE, event_key: `omyu-${x.cup.cupId}`, season: x.cup.season, event: x.cup.event,
        team: x.team, level: x.cup.league ? `League (${x.level.toLowerCase()})` : x.level, batting: x.batting, pitching: x.pitching, url: cupUrl(x.cup),
      })
    }
  }
  return out
}

/** One question for the owner per romanized Japanese person in the hub: which of these Omyutech
 *  people, if any, is them. `answer` is an `omyu:` id, "none", or null until answered. A WPBL
 *  player's candidates share their full birthday; anyone else's share the birth year, and bats and
 *  throws wherever both sides give them. Same-day candidates come first. */
export interface JoinQuestion {
  hub_id: string
  hub_name: string
  hub_birth: string
  answer: string | null
  candidates: { omyu_id: string; omyu_name: string; birth_date: string; teams: string[]; same_day: boolean }[]
}

export function japanJoinQuestions(people: readonly JapanPerson[], hub: readonly HubPerson[], previous: readonly JoinQuestion[]): JoinQuestion[] {
  const prev = new Map(previous.map(q => [q.hub_id, q]))
  const agree = (a: string | null, b: string | null) => a === null || b === null || a === b
  const out: JoinQuestion[] = []
  for (const h of hub) {
    const candidates: JoinQuestion['candidates'] = []
    for (const p of people) {
      // A player from abroad is never a player from Japan, whatever the birthday.
      if (!p.birth_date || isLatin(p.name)) continue
      const sameDay = h.birth_date === p.birth_date
      if (h.birth_date ? !sameDay : h.birth_year !== Number(p.birth_date.slice(0, 4))) continue
      const bio = (f: 'bats' | 'throws') => p.players.map(x => x.bio[f]).find(v => v !== null) ?? null
      if (!agree(bio('bats'), h.bats) || !agree(bio('throws'), h.throws)) continue
      candidates.push({ omyu_id: p.id, omyu_name: p.name, birth_date: p.birth_date, teams: [...new Set(p.players.map(x => x.team))], same_day: sameDay })
    }
    const old = prev.get(h.id)
    if (!candidates.length && !old) continue
    candidates.sort((a, b) => Number(b.same_day) - Number(a.same_day) || a.omyu_id.localeCompare(b.omyu_id))
    // An answer stands while its person is still a candidate; "none" stands until someone new turns up.
    const known = new Set(old?.candidates.map(c => c.omyu_id))
    const answer = old?.answer === 'none' ? (candidates.every(c => known.has(c.omyu_id)) ? 'none' : null)
      : old?.answer && candidates.some(c => c.omyu_id === old.answer) ? old.answer : null
    out.push({ hub_id: h.id, hub_name: h.name, hub_birth: h.birth_date ?? String(h.birth_year), answer, candidates })
  }
  return out.sort((a, b) => Number(b.candidates[0]?.same_day ?? false) - Number(a.candidates[0]?.same_day ?? false) || a.hub_name.localeCompare(b.hub_name))
}

/** Omyutech people the hub hides until their question is answered: those born the same day as a
 *  WPBL player. Shown on their own, a player on a 2027 roster would appear as a prospect under their
 *  kanji name, which the roster exclusion exists to prevent. The readers apply this
 *  (`scout_held()`); the loader counts it. */
export const heldOf = (qs: readonly JoinQuestion[]): Set<string> =>
  new Set(qs.filter(q => q.answer === null && q.hub_id.startsWith('wpbl:')).flatMap(q => q.candidates.filter(c => c.same_day).map(c => c.omyu_id)))
