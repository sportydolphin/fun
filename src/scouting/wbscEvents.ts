// WBSC's regional women's events and Venezuela's national ones, for the scouting hub
// (docs/SCOUTING_HUB.md). They run on the platform the World Cup import reads (src/intl/wbsc/), so
// each event is a schedule plus one box score per game. Pure: scripts/scouting-wbsc-events.ts
// fetches the pages and scripts/load-scouting.ts writes what this returns.
//
// WBSC's player ids are per event, so the same player is a new id at every event. People are
// joined across events, and to the people already in the hub, by accent-folded name and country;
// anything looser (a second surname one event leaves off) goes to review rather than being merged,
// because two Venezuelan players can share a first name and a surname.

export interface EventSpec {
  host: string
  key: string
  /** The hub's source, one per region; the filter on /scouting lists these. */
  source: EventSource
  level: string
  /** Lines from WBSC's event totals rather than the box scores, for an event whose schedule
   *  leaves out a game its totals count. The box scores still give names and bios. */
  linesFromTotals?: true
}

export type EventSource = 'wbsc-asia' | 'wbsc-americas' | 'wbsc-europe' | 'venezuela'

export const EVENT_SOURCES: readonly EventSource[] = ['wbsc-asia', 'wbsc-americas', 'wbsc-europe', 'venezuela']

const NATIONAL = 'National team'
const asia = (key: string): EventSpec => ({ host: 'www.wbscasia.org', key, source: 'wbsc-asia', level: NATIONAL })
const americas = (key: string): EventSpec => ({ host: 'www.wbscamericas.org', key, source: 'wbsc-americas', level: NATIONAL })
const europe = (key: string): EventSpec => ({ host: 'www.wbsceurope.org', key, source: 'wbsc-europe', level: NATIONAL })
const ven = (key: string, level: string): EventSpec => ({ host: 'ven.wbsc.org', key, source: 'venezuela', level })

export const WBSC_EVENTS: readonly EventSpec[] = [
  // The schedule lists six Hong Kong games and WBSC's totals count seven: a game against Sri Lanka,
  // whose players appear nowhere else, is missing from the schedule and has no box score to find.
  { ...asia('2023-bfa-iii-womens-baseball-asian-cup'), linesFromTotals: true },
  asia('2025-womens-baseball-asian-cup'),
  asia('2025-womens-baseball-asian-cup-Qualifier'),
  americas('2022-womens-baseball-americas-world-cup-qualifier'),
  americas('2025-v-panamericano-de-beisbol-femenino-pan-american-womens-baseball-championship'),
  americas('2026-serie-clasificatoria-de-beisbol-femenino-womens-baseball-qualifying-series-2026'),
  europe('2022-european-womens-baseball-championship'),
  europe('womenseurobaseball25'),
  ven('2022-liga-venezolana-de-beisbol-femenino-lvbf', 'League'),
  ven('2023-xiii-campeonato-nacional-femenino-adultas', 'National championship'),
  ven('2024-xiv-campeonato-nacional-femenino-adultas', 'National championship'),
  ven('2025-xv-campeonato-nacional-femenino-adultas', 'National championship'),
  ven('2026-xvi-campeonato-nacional-femenino-adultas', 'National championship'),
  ven('2024-xxi-juegos-deportivos-nacionales-beisbol-femenino', 'National games'),
  ven('2026-xxii-juegos-deportivos-nacionales-beisbol-femenino', 'National games'),
  ven('2025-viii-campeonato-nacional-femenino-juvenil', 'Youth'),
]

/** Venezuela's events are between states, so the team is a state and the country is fixed. */
const isDomestic = (spec: EventSpec) => spec.source === 'venezuela'

// ── The pages, as far as this reads them ────────────────────────────────────────────────────

export interface BoxPlayer {
  position?: string | null
  dob?: string | null
  bats?: string | null
  throws?: string | null
}

export interface BoxRow {
  playerid: number
  teamid: number
  firstname: string | null
  lastname: string | null
  spot?: number | null
  player?: BoxPlayer | null
  [stat: string]: unknown
}

export interface GameData {
  id: number
  homeid: number
  homelabel: string | null
  homeioc: string | null
  awayid: number
  awaylabel: string | null
  awayioc: string | null
}

/** One box score: `boxScore[teamid][spot]` is the rows that batted in that spot (a list, or one
 *  row), and `boxScore.totals[teamid]` the team's line, which the rows must add up to. */
export interface EventGame { gameData: GameData; boxScore: Record<string, unknown> | null }

/** A row of WBSC's own event stats (`/api/v1/stats/events/<key>/index`): one player's totals. */
export interface StatsRow { link: string; [stat: string]: unknown }

export interface EventFile {
  spec: EventSpec
  name: string
  year: number
  games: EventGame[]
  /** WBSC's own totals, which the summed box scores must equal. */
  stats: { batting: StatsRow[]; pitching: StatsRow[] }
}

// ── One event's players ─────────────────────────────────────────────────────────────────────

export interface Bio { position: string | null; bats: string | null; throws: string | null; birth_year: number | null }

export interface EventPlayer {
  spec: EventSpec
  event: string
  year: number
  /** WBSC's own player id at this event, kept for the report only. */
  playerid: number
  name: string
  country: string
  team: string
  bio: Bio
  batting: Record<string, number> | null
  pitching: Record<string, number> | null
}

const num = (v: unknown): number => {
  const x = typeof v === 'string' ? Number(v) : v
  return typeof x === 'number' && Number.isFinite(x) ? x : 0
}

/** "6.2" innings as outs. WBSC sends it as a string on a row and a number in the totals. */
export function ipOuts(v: unknown): number {
  const s = String(v ?? '0')
  const m = /^(\d+)(?:\.(\d))?$/.exec(s.trim())
  if (!m) return 0
  return Number(m[1]) * 3 + Number(m[2] ?? 0)
}

/** "HANAMOTO" → "Hanamoto", "DE LA CRUZ" → "De La Cruz", "O'NEIL" → "O'Neil". */
export const titleCase = (s: string): string =>
  s.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase())

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
export const rowName = (r: Pick<BoxRow, 'firstname' | 'lastname'>): string =>
  [clean(r.firstname), titleCase(clean(r.lastname))].filter(Boolean).join(' ')

const BAT_KEYS: Readonly<Record<string, string>> = {
  pa: 'pa', ab: 'ab', h: 'h', double: 'doubles', triple: 'triples', hr: 'hr', bb: 'bb', hbp: 'hbp',
  sf: 'sf', sh: 'sh', so: 'so', sb: 'sb', cs: 'cs', r: 'r', rbi: 'rbi', ibb: 'ibb', gdp: 'gdp',
}
const PIT_KEYS: Readonly<Record<string, string>> = {
  pitch_h: 'h', pitch_r: 'r', pitch_er: 'er', pitch_bb: 'bb', pitch_hbp: 'hbp', pitch_so: 'so',
  pitch_hr: 'hr', pitch_bf: 'bf', pitch_win: 'w', pitch_loss: 'l', pitch_save: 'sv', pitch_pitches: 'pitches',
}

/** Every row of one team in one box score. */
function teamRows(box: Record<string, unknown>, team: string): BoxRow[] {
  const spots = box[team]
  if (!spots || typeof spots !== 'object') return []
  return Object.values(spots as Record<string, unknown>).flatMap(v => (Array.isArray(v) ? v : [v])) as BoxRow[]
}

/** A team's rows against its own totals line: what a box score says it holds. A mismatch is a
 *  page that lost a row, which would sink a player's line in silence. */
function checkTotals(rows: readonly BoxRow[], totals: Record<string, unknown> | undefined, where: string): string[] {
  if (!totals) return [`${where}: no totals line`]
  const out: string[] = []
  for (const k of ['ab', 'h', 'hr', 'bb', 'so', 'rbi', 'pitch_h', 'pitch_er', 'pitch_so', 'pitch_bb']) {
    if (!(k in totals)) continue
    const sum = rows.reduce((a, r) => a + num(r[k]), 0)
    if (sum !== num(totals[k])) out.push(`${where}: ${k} adds to ${sum}, totals say ${num(totals[k])}`)
  }
  if ('pitch_ip' in totals) {
    const outs = rows.reduce((a, r) => a + ipOuts(r.pitch_ip), 0)
    if (outs !== ipOuts(totals.pitch_ip)) out.push(`${where}: innings add to ${outs} outs, totals say ${ipOuts(totals.pitch_ip)}`)
  }
  return out
}

const year4 = (dob: string | null | undefined): number | null => {
  const m = /^(\d{4})/.exec(clean(dob))
  const y = m ? Number(m[1]) : NaN
  return y >= 1940 && y <= 2020 ? y : null
}
const orNull = (s: string | null | undefined) => clean(s) || null

/** Box scores whose totals line disagrees with its own rows, checked by hand on WBSC's page. The
 *  rows are what is summed, so these load; any other mismatch stops the load until it is looked at. */
export const KNOWN_FAULTS: ReadonlySet<string> = new Set([
  // Mérida's rows add to 29 at-bats and 33 plate appearances, each row whole; the totals say 30.
  '2022-liga-venezolana-de-beisbol-femenino-lvbf game 97065 Mérida: ab adds to 29, totals say 30',
  // Her box scores add to 1.0 innings and WBSC's event total says 0.2; the game's own totals line
  // agrees with the box score, so the box score stands.
  '2024-xiv-campeonato-nacional-femenino-adultas Wilmarys Guzmán: outs 3, WBSC 2',
])

/** One event's players, each with their batting and pitching summed over the event's games.
 *  `problems` lists every box score that does not add up; the loader refuses the event then. */
export function eventPlayers(file: EventFile): { players: EventPlayer[]; problems: string[] } {
  const { spec } = file
  const problems: string[] = []
  type Acc = { first: BoxRow; team: string; country: string; bat: Record<string, number>; pit: Record<string, number>; batG: Set<number>; pitG: Set<number> }
  const acc = new Map<string, Acc>()
  for (const g of file.games) {
    const box = g.boxScore
    if (!box) continue
    const gd = g.gameData
    const totals = (box.totals ?? {}) as Record<string, Record<string, unknown>>
    for (const [teamId, label, ioc] of [[gd.homeid, gd.homelabel, gd.homeioc], [gd.awayid, gd.awaylabel, gd.awayioc]] as const) {
      const rows = teamRows(box, String(teamId))
      if (!rows.length) { problems.push(`${spec.key} game ${gd.id}: no rows for ${label ?? teamId}`); continue }
      problems.push(...checkTotals(rows, totals[String(teamId)], `${spec.key} game ${gd.id} ${label ?? teamId}`))
      const country = isDomestic(spec) ? 'VEN' : clean(ioc)
      const team = isDomestic(spec) ? clean(label) : clean(ioc)
      if (!country || !team) { problems.push(`${spec.key} game ${gd.id}: team ${teamId} has no code`); continue }
      for (const r of rows) {
        const k = `${teamId}:${r.playerid}`
        let a = acc.get(k)
        if (!a) acc.set(k, a = { first: r, team, country, bat: {}, pit: {}, batG: new Set(), pitG: new Set() })
        for (const [from, to] of Object.entries(BAT_KEYS)) a.bat[to] = (a.bat[to] ?? 0) + num(r[from])
        if (num(r.spot) > 0 || num(r.pa) > 0) a.batG.add(gd.id)
        const outs = ipOuts(r.pitch_ip)
        if (outs > 0 || num(r.pitch_bf) > 0 || num(r.pitch_appear) > 0) {
          a.pitG.add(gd.id)
          a.pit.outs = (a.pit.outs ?? 0) + outs
          a.pit.gs = (a.pit.gs ?? 0) + num(r.pitch_gs)
          for (const [from, to] of Object.entries(PIT_KEYS)) a.pit[to] = (a.pit[to] ?? 0) + num(r[from])
        }
      }
    }
  }
  const players = [...acc.values()].map((a): EventPlayer => {
    const p = a.first.player ?? {}
    return {
      spec, event: file.name, year: file.year, playerid: a.first.playerid, name: rowName(a.first),
      country: a.country, team: a.team,
      bio: { position: orNull(p.position), bats: orNull(p.bats), throws: orNull(p.throws), birth_year: year4(p.dob) },
      batting: a.batG.size ? { g: a.batG.size, ...a.bat } : null,
      pitching: a.pitG.size ? { g: a.pitG.size, ...a.pit } : null,
    }
  })
  if (spec.linesFromTotals) return { players: fromTotals(file, players), problems: problems.filter(p => !KNOWN_FAULTS.has(p)) }
  problems.push(...checkStats(file, players))
  return { players, problems: problems.filter(p => !KNOWN_FAULTS.has(p)) }
}

const statsId = (r: StatsRow) => Number(/\/players\/(\d+)/.exec(r.link)?.[1])
/** `<span class="lastname">HATANAKA</span><br><span class="firstname">Yuria</span>` */
const statsName = (r: StatsRow): string => {
  const h = String(r.name ?? '')
  const part = (c: string) => (new RegExp(`class="${c}">([^<]*)<`).exec(h)?.[1] ?? '').trim()
  return rowName({ firstname: part('firstname'), lastname: part('lastname') })
}

/** Lines from WBSC's event totals (`linesFromTotals`): every player those count, each with the
 *  numbers WBSC's stats page shows. Batters faced are not in them, so they stay the box scores'. */
function fromTotals(file: EventFile, boxed: readonly EventPlayer[]): EventPlayer[] {
  const byId = new Map(boxed.map(p => [p.playerid, p]))
  const out = new Map<number, EventPlayer>()
  const base = (r: StatsRow): EventPlayer => {
    const id = statsId(r)
    const have = out.get(id) ?? byId.get(id)
    if (have) return have
    const code = String(r.teamcode ?? '').trim()
    if (!code) throw new Error(`${file.spec.key}: WBSC's totals have player ${id} with no team`)
    return {
      spec: file.spec, event: file.name, year: file.year, playerid: id, name: statsName(r), country: code, team: code,
      bio: { position: null, bats: null, throws: null, birth_year: null }, batting: null, pitching: null,
    }
  }
  for (const r of file.stats.batting) {
    const p = base(r)
    const bat: Record<string, number> = { g: num(r.g) }
    for (const [theirs, ours] of [...STAT_BAT, ['sf', 'sf'], ['sh', 'sh'], ['cs', 'cs'], ['gdp', 'gdp']] as const) bat[ours] = num(r[theirs])
    bat.pa = bat.ab + bat.bb + bat.hbp + bat.sf + bat.sh
    out.set(p.playerid, { ...p, batting: bat })
  }
  for (const r of file.stats.pitching) {
    const p = base(r)
    const pit: Record<string, number> = {
      g: num(r.pitch_appear), gs: num(r.pitch_gs), outs: ipOuts(r.pitch_ip), r: num(r.pitch_r), hr: num(r.pitch_hr),
      w: num(r.pitch_win), l: num(r.pitch_loss), sv: num(r.pitch_save),
    }
    for (const [theirs, ours] of STAT_PIT) pit[ours] = num(r[theirs])
    if (p.pitching?.bf) pit.bf = p.pitching.bf
    out.set(p.playerid, { ...p, pitching: pit })
  }
  return [...out.values()]
}

const STAT_BAT: ReadonlyArray<[string, string]> = [['ab', 'ab'], ['h', 'h'], ['double', 'doubles'], ['triple', 'triples'], ['hr', 'hr'], ['bb', 'bb'], ['hbp', 'hbp'], ['so', 'so'], ['sb', 'sb'], ['r', 'r'], ['rbi', 'rbi']]
const STAT_PIT: ReadonlyArray<[string, string]> = [['pitch_h', 'h'], ['pitch_er', 'er'], ['pitch_bb', 'bb'], ['pitch_so', 'so'], ['pitch_hbp', 'hbp']]

/** Every player's summed line against WBSC's own event totals: a box score the event page left out,
 *  or one entered twice, shows here and nowhere else. */
function checkStats(file: EventFile, players: readonly EventPlayer[]): string[] {
  const byId = new Map(players.map(p => [p.playerid, p]))
  const out: string[] = []
  const idOf = statsId
  for (const r of file.stats.batting) {
    const p = byId.get(idOf(r))
    if (!p) { out.push(`${file.spec.key}: WBSC has batting for player ${idOf(r)}, the box scores do not`); continue }
    for (const [theirs, ours] of STAT_BAT) {
      if (num(r[theirs]) !== (p.batting?.[ours] ?? 0)) out.push(`${file.spec.key} ${p.name}: ${ours} ${p.batting?.[ours] ?? 0}, WBSC ${num(r[theirs])}`)
    }
  }
  for (const r of file.stats.pitching) {
    const p = byId.get(idOf(r))
    if (!p) { out.push(`${file.spec.key}: WBSC has pitching for player ${idOf(r)}, the box scores do not`); continue }
    if (ipOuts(r.pitch_ip) !== (p.pitching?.outs ?? 0)) out.push(`${file.spec.key} ${p.name}: outs ${p.pitching?.outs ?? 0}, WBSC ${ipOuts(r.pitch_ip)}`)
    for (const [theirs, ours] of STAT_PIT) {
      if (num(r[theirs]) !== (p.pitching?.[ours] ?? 0)) out.push(`${file.spec.key} ${p.name}: pitching ${ours} ${p.pitching?.[ours] ?? 0}, WBSC ${num(r[theirs])}`)
    }
  }
  return out
}

// ── People across events ────────────────────────────────────────────────────────────────────

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
const tokens = (name: string) => fold(name).split(/[^a-z]+/).filter(Boolean)
/** The tokens that name someone: an initial ("Leidiana C Perez") says too little to compare. */
const nameTokens = (name: string) => tokens(name).filter(t => t.length > 1)

/** A name's tokens in order, so "Hatanaka Yuria" and "Yuria Hatanaka" are one key. */
export const nameKey = (name: string): string => [...tokens(name)].sort().join(' ')
const personKey = (country: string | null, name: string) => `${country ?? ''}|${nameKey(name)}`

/** Someone the hub already holds: a World Cup person, or a WPBL player with a known country. */
export interface Candidate { id: string; name: string; country: string | null; wpbl_player_id: string | null; birth_year?: number | null }

export interface PersonRow { id: string; name: string; country: string | null; wpbl_player_id: string | null }
export interface LineRow {
  person_id: string; source: string; event_key: string; season: number; event: string; team: string | null
  level: string; batting: Record<string, number> | null; pitching: Record<string, number> | null; url: string | null
}
export interface BioRow extends Bio { id: string }

export interface Join { name: string; to: string; id: string }

export interface EventRows {
  /** Everyone with a line, new or not. A matched person's name and country are the hub's, not these. */
  people: PersonRow[]
  lines: LineRow[]
  bios: BioRow[]
  /** People who were already in the hub, by id. */
  matched: string[]
  added: string[]
  /** Joined by the looser rule (`looseMatch`), for a person to read down. */
  loose: Join[]
  /** Names the rules could not place: two people either one could be. Each is added as new. */
  ambiguous: string[]
}

const slug = (s: string) => fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export const eventUrl = (spec: EventSpec): string => `https://${spec.host}/en/events/${spec.key}/schedule-and-results`

/** One name's players as people. Birth years more than two apart are two people (Carabobo had a
 *  Milagros Ávila born in 1982 and another born in 2003 in one season); within two they are one
 *  person whose year was keyed differently at one event. A player with no year joins the only
 *  person there is, and stops the load when there are two. */
export function splitByBirthYear(ps: readonly EventPlayer[]): EventPlayer[][] {
  const years = [...new Set(ps.map(p => p.bio.birth_year).filter((y): y is number => y !== null))].sort((a, b) => a - b)
  const bands: number[][] = []
  for (const y of years) {
    const last = bands[bands.length - 1]
    if (last && y - last[0] <= 2) last.push(y)
    else bands.push([y])
  }
  if (bands.length <= 1) return [[...ps]]
  const unknown = ps.find(p => p.bio.birth_year === null)
  if (unknown) throw new Error(`${unknown.name} (${unknown.country}) at ${unknown.spec.key} has no birth year, and two people share the name: place them by hand`)
  return bands.map(b => ps.filter(p => b.includes(p.bio.birth_year as number)))
}

/** The year most events give, the latest event's on a tie. */
const usualYear = (recent: readonly EventPlayer[]): number | null => {
  const count = new Map<number, number>()
  for (const p of recent) if (p.bio.birth_year !== null) count.set(p.bio.birth_year, (count.get(p.bio.birth_year) ?? 0) + 1)
  let best: number | null = null
  for (const p of recent) {
    const y = p.bio.birth_year
    if (y !== null && (best === null || (count.get(y) ?? 0) > (count.get(best) ?? 0))) best = y
  }
  return best
}

const yearsAgree = (a: number | null | undefined, b: number | null | undefined) => a == null || b == null || Math.abs(a - b) <= 2

/** The looser rule, for names one event writes in full and another shortens: the same first name,
 *  at least two names each, and every name of the shorter in the longer ("Abril Amaro" and
 *  "Abril Yosmeily Amaro Rojas"; "Emily Anne Baxter" and "Emily Baxter"). Spanish and Portuguese
 *  names carry a second surname one roster keeps and the next leaves off, and a middle name
 *  comes and goes; a different surname or a different first name is never this. */
export function looseMatch(a: string, b: string): boolean {
  const x = nameTokens(a), y = nameTokens(b)
  if (x.length < 2 || y.length < 2 || x[0] !== y[0]) return false
  const [short, long] = x.length <= y.length ? [x, y] : [y, x]
  return short.every(t => long.includes(t))
}

interface Cluster { key: string; ps: EventPlayer[]; recent: EventPlayer[]; latest: EventPlayer; year: number | null; split: boolean }
interface Target { id: string; name: string; country: string | null; wpbl_player_id: string | null; year: number | null; hub: boolean }

export function eventRows(players: readonly EventPlayer[], candidates: readonly Candidate[], takenIds: ReadonlySet<string>): EventRows {
  const groups = new Map<string, EventPlayer[]>()
  for (const p of players) {
    const k = personKey(p.country, p.name)
    groups.set(k, [...(groups.get(k) ?? []), p])
  }
  const clusters: Cluster[] = []
  for (const [key, group] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    const split = splitByBirthYear(group)
    for (const ps of split) {
      const recent = [...ps].sort((a, b) => b.year - a.year || a.spec.key.localeCompare(b.spec.key))
      clusters.push({ key, ps, recent, latest: recent[0], year: usualYear(recent), split: split.length > 1 })
    }
  }

  const targets: Target[] = candidates.map(c => ({ ...c, year: c.birth_year ?? null, hub: true }))
  const byKey = new Map<string, Target[]>()
  for (const t of targets) byKey.set(personKey(t.country, t.name), [...(byKey.get(personKey(t.country, t.name)) ?? []), t])
  const assigned = new Map<Cluster, Target>()
  const out: EventRows = { people: [], lines: [], bios: [], matched: [], added: [], loose: [], ambiguous: [] }
  const attach = (c: Cluster, t: Target) => {
    assigned.set(c, t)
    t.year ??= c.year
  }

  // 1. The same name and country, and no birth year saying otherwise. A name two people could have
  //    is added as new, and never tried against the looser rule either.
  const unsure = new Set<Cluster>()
  for (const c of clusters) {
    const hits = (byKey.get(c.key) ?? []).filter(t => yearsAgree(t.year, c.year))
    if (hits.length === 1 && !c.split) attach(c, hits[0])
    else if (hits.length && unsure.add(c)) out.ambiguous.push(`${c.latest.name} (${c.latest.country}${c.year ? `, ${c.year}` : ''}): ${hits.map(h => h.id).join(', ')}`)
  }

  // 2. The looser rule, longest names first, so the fullest spelling of a name sets the person the
  //    shorter ones then join. A name it could join to two people joins neither.
  const used = new Set(takenIds)
  const rest = clusters.filter(c => !assigned.has(c))
    .sort((a, b) => nameTokens(b.latest.name).length - nameTokens(a.latest.name).length || a.key.localeCompare(b.key))
  for (const c of rest) {
    const hits = c.split || unsure.has(c) ? [] : targets.filter(t => t.country === c.latest.country && yearsAgree(t.year, c.year) && looseMatch(t.name, c.latest.name))
    if (hits.length === 1) {
      attach(c, hits[0])
      out.loose.push({ name: c.latest.name, to: hits[0].name, id: hits[0].id })
      continue
    }
    if (hits.length > 1) out.ambiguous.push(`${c.latest.name} (${c.latest.country}${c.year ? `, ${c.year}` : ''}): ${hits.map(h => h.id).join(', ')}`)
    const base = `wbsc:${slug(c.latest.country)}-${slug(c.latest.name)}${c.split && c.year ? `-${c.year}` : ''}`
    let id = base
    for (let i = 2; used.has(id); i++) id = `${base}-${i}`
    used.add(id)
    const t: Target = { id, name: c.latest.name, country: c.latest.country, wpbl_player_id: null, year: c.year, hub: false }
    // A person found twice under one name is not a target: a third spelling could be either.
    if (!c.split && !hits.length) targets.push(t)
    attach(c, t)
  }

  // Rows, one person per target, every cluster's lines on it.
  const byTarget = new Map<Target, Cluster[]>()
  for (const c of clusters) {
    const t = assigned.get(c) as Target
    byTarget.set(t, [...(byTarget.get(t) ?? []), c])
  }
  for (const [t, cs] of byTarget) {
    const recent = cs.flatMap(c => c.ps).sort((a, b) => b.year - a.year || a.spec.key.localeCompare(b.spec.key))
    const events = new Set<string>()
    for (const p of recent) {
      if (events.has(p.spec.key)) throw new Error(`${t.name} (${t.id}) has two players at ${p.spec.key}: split them by hand`)
      events.add(p.spec.key)
    }
    out.people.push({ id: t.id, name: t.name, country: t.country, wpbl_player_id: t.wpbl_player_id })
    ;(t.hub ? out.matched : out.added).push(t.id)
    const pick = <K extends keyof Bio>(f: K): Bio[K] => recent.map(p => p.bio[f]).find(v => v !== null) ?? null
    out.bios.push({ id: t.id, position: pick('position'), bats: pick('bats'), throws: pick('throws'), birth_year: usualYear(recent) })
    for (const p of recent) {
      out.lines.push({
        person_id: t.id, source: p.spec.source, event_key: p.spec.key, season: p.year, event: p.event,
        team: p.team, level: p.spec.level, batting: p.batting, pitching: p.pitching, url: eventUrl(p.spec),
      })
    }
  }
  out.people.sort((a, b) => a.id.localeCompare(b.id))
  return out
}

// ── WPBL players as candidates ──────────────────────────────────────────────────────────────

const HOMELAND: Readonly<Record<string, string>> = {
  japan: 'JPN', 'south korea': 'KOR', korea: 'KOR', venezuela: 'VEN', mexico: 'MEX', canada: 'CAN',
  australia: 'AUS', 'puerto rico': 'PUR', curacao: 'CUR', france: 'FRA', cuba: 'CUB',
  'dominican republic': 'DOM', taiwan: 'TPE', 'hong kong': 'HKG', netherlands: 'NED',
  'great britain': 'GBR', england: 'GBR', 'united kingdom': 'GBR', italy: 'ITA', germany: 'GER',
  'czech republic': 'CZE', spain: 'ESP', philippines: 'PHI', india: 'IND', 'new zealand': 'NZL',
}

/** A WPBL hometown's country: the last part when it names one, the USA for "City, ST" or a state. */
export function countryOfHometown(hometown: string | null | undefined): string | null {
  const parts = clean(hometown).split(',').map(s => s.trim()).filter(Boolean)
  if (!parts.length) return null
  const last = fold(parts[parts.length - 1])
  if (HOMELAND[last]) return HOMELAND[last]
  if (parts.length >= 2 && (/^[a-z]{2}$/.test(last) || US_STATES.has(last))) return 'USA'
  return null
}

const US_STATES = new Set([
  'alabama', 'alaska', 'arizona', 'arkansas', 'california', 'colorado', 'connecticut', 'delaware', 'florida', 'georgia',
  'hawaii', 'idaho', 'illinois', 'indiana', 'iowa', 'kansas', 'kentucky', 'louisiana', 'maine', 'maryland',
  'massachusetts', 'michigan', 'minnesota', 'mississippi', 'missouri', 'montana', 'nebraska', 'nevada', 'new hampshire',
  'new jersey', 'new mexico', 'new york', 'north carolina', 'north dakota', 'ohio', 'oklahoma', 'oregon', 'pennsylvania',
  'rhode island', 'south carolina', 'south dakota', 'tennessee', 'texas', 'utah', 'vermont', 'virginia', 'washington',
  'west virginia', 'wisconsin', 'wyoming', 'usa', 'united states',
])
