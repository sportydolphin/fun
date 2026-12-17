// ─── Local-dev-only scouting data ─────────────────────────────────────────────
// /scouting is members only, and the lock is in the database (docs/SCOUTING_HUB.md): every read
// is a definer RPC that checks membership. So a signed-out visitor on `npm run dev` cannot see the
// real page, and skipping the client's sign-in check would only show "No access".
//
// Instead, in dev and signed out, api.ts answers from here: made-up people and lines in the same
// shapes the RPCs return, so the page, the player dialog, notes and the matcher all draw. Nothing
// here is real and nothing is sent anywhere. api.ts reaches this file only through a dynamic
// import behind `import.meta.env.DEV`, so a production build never contains it.

import type { MatchData, MatchQuestion, NotesResult, PlayerData, ProspectData, ScoutNote } from './api'
import type { ScoutLine, ScoutPerson } from './lines'

/** Deterministic, so the table is the same on every reload. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const FIRST = ['Ava', 'Mia', 'Sofia', 'Hana', 'Yui', 'Camila', 'Emma', 'Lucia', 'Chloe', 'Sakura', 'Valentina', 'Grace', 'Isla', 'Mei', 'Riley', 'Nora', 'Paola', 'Aoi', 'Daniela', 'Kate']
const LAST = ['Tanaka', 'Garcia', 'Smith', 'Rossi', 'Kim', 'Moreno', 'Sato', 'Lopez', 'Brown', 'Chen', 'Herrera', 'Novak', 'Ito', 'Diaz', 'Walker', 'Silva', 'Muller', 'Park', 'Reyes', 'Taylor']
const POSITIONS = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'UT']

/** Each source with the events a person there plays in, and where they come from. */
const SOURCES: { source: string; country: string[]; events: { key: string; season: number; event: string; level: string }[]; teams: string[] }[] = [
  { source: 'wpbl', country: ['USA', 'CAN'], teams: ['Bay', 'Harbor', 'Lakes', 'Summit'],
    events: [{ key: '2026-reg', season: 2026, event: 'WPBL 2026', level: 'Pro' }, { key: '2026-post', season: 2026, event: 'WPBL 2026 postseason', level: 'Pro' }] },
  { source: 'wbsc', country: ['USA', 'JPN', 'CAN', 'AUS', 'TPE'], teams: [],
    events: [{ key: 'wc-2024', season: 2024, event: 'World Cup 2024', level: 'National team' }, { key: 'wc-2018', season: 2018, event: 'World Cup 2018', level: 'National team' }] },
  { source: 'wbsc-americas', country: ['MEX', 'CUB', 'PUR', 'VEN', 'DOM'], teams: [],
    events: [{ key: 'am-2023', season: 2023, event: 'Americas Championship 2023', level: 'National team' }] },
  { source: 'wbsc-asia', country: ['KOR', 'HKG', 'PHI', 'IND'], teams: [],
    events: [{ key: 'as-2023', season: 2023, event: 'Asian Cup 2023', level: 'National team' }, { key: 'as-2025', season: 2025, event: 'Asian Cup 2025', level: 'National team' }] },
  { source: 'wbsc-europe', country: ['NED', 'FRA', 'GBR', 'CZE', 'ITA'], teams: [],
    events: [{ key: 'eu-2024', season: 2024, event: 'European Championship 2024', level: 'National team' }] },
  { source: 'venezuela', country: ['VEN'], teams: ['Caracas', 'Zulia', 'Lara'],
    events: [{ key: 've-2025', season: 2025, event: 'Liga Venezolana 2025', level: 'Domestic' }] },
  { source: 'japan', country: ['JPN'], teams: ['Tokyo', 'Kyoto', 'Saitama', 'Hyogo'],
    events: [{ key: 'jp-2025', season: 2025, event: "Women's Cup 2025", level: 'Amateur' }, { key: 'jp-2026', season: 2026, event: "Women's Cup 2026", level: 'Amateur' }] },
]

const NATIONAL: Record<string, string> = { USA: 'USA', CAN: 'Canada', JPN: 'Japan', AUS: 'Australia', TPE: 'Chinese Taipei', MEX: 'Mexico', CUB: 'Cuba', PUR: 'Puerto Rico', VEN: 'Venezuela', DOM: 'Dominican Republic', KOR: 'Korea', HKG: 'Hong Kong', PHI: 'Philippines', IND: 'India', NED: 'Netherlands', FRA: 'France', GBR: 'Great Britain', CZE: 'Czechia', ITA: 'Italy' }

function build(): { people: ScoutPerson[]; lines: ScoutLine[] } {
  const r = rng(2027)
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1))
  const people: ScoutPerson[] = []
  const lines: ScoutLine[] = []
  for (let i = 0; i < 160; i++) {
    const home = SOURCES[i % SOURCES.length]
    const country = pick(home.country)
    const position = pick(POSITIONS)
    const pitcher = position === 'P' || r() < 0.15
    const hitter = position !== 'P' || r() < 0.2
    const born = int(1994, 2007)
    const exact = home.source !== 'wbsc-asia' && home.source !== 'wbsc-europe'
    const id = home.source === 'wpbl' ? `wpbl:dev-${i}` : home.source === 'japan' ? `omyu:dev-${i}` : `wbsc:dev-${i}`
    people.push({
      id,
      name: `${pick(FIRST)} ${pick(LAST)}`,
      country,
      wpbl_player_id: home.source === 'wpbl' ? `dev-${i}` : null,
      bats: pick(['R', 'L', 'S']),
      throws: pick(['R', 'L']),
      position,
      birth_date: exact ? `${born}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}` : null,
      birth_year: exact ? null : born,
      rostered: r() < 0.25,
    })
    // Their home source, and sometimes a World Cup on top, so some rows sum two sources.
    const sources = home.source !== 'wbsc' && r() < 0.3 ? [home, SOURCES[1]] : [home]
    for (const src of sources) {
      for (const ev of src.events) {
        if (r() < 0.25) continue
        const g = int(3, ev.level === 'Pro' || ev.level === 'Amateur' ? 30 : 9)
        const skill = 0.6 + r() * 0.8
        let batting: ScoutLine['batting'] = null
        if (hitter) {
          const ab = Math.max(1, Math.round(g * (2.6 + r())))
          const h = Math.min(ab, Math.round(ab * (0.18 + 0.16 * skill * r() + 0.04)))
          const doubles = Math.round(h * 0.18 * r()), triples = Math.round(h * 0.05 * r()), hr = Math.round(h * 0.1 * skill * r())
          batting = { g, ab, h, doubles, triples, hr, bb: Math.round(ab * 0.1 * r()), hbp: int(0, 3), sf: int(0, 2), sh: int(0, 2),
            so: Math.round(ab * (0.12 + 0.15 * r())), sb: int(0, 8), cs: int(0, 3), r: Math.round(h * 0.6), rbi: Math.round(h * 0.55) }
        }
        let pitching: ScoutLine['pitching'] = null
        if (pitcher) {
          const pg = Math.max(1, Math.round(g * 0.5))
          const outs = pg * int(6, 15)
          const hits = Math.round(outs * (0.25 + 0.2 / skill * r()))
          const bb = Math.round(outs * (0.06 + 0.1 * r()))
          const er = Math.round((hits + bb) * (0.2 + 0.2 * r()))
          pitching = { g: pg, gs: Math.round(pg * r()), outs, h: hits, r: er + int(0, 3), er, bb, hbp: int(0, 3),
            so: Math.round(outs * (0.2 + 0.3 * skill * r())), hr: int(0, 3), bf: 0 }
        }
        lines.push({
          person_id: id,
          source: src.source,
          event_key: ev.key,
          season: ev.season,
          event: ev.event,
          team: src.teams.length ? pick(src.teams) : (NATIONAL[country] ?? country),
          level: ev.level,
          batting,
          pitching,
          url: null,
        })
      }
    }
  }
  return { people, lines }
}

let data: ReturnType<typeof build> | null = null
const all = () => (data ??= build())

const notes = new Map<string, ScoutNote[]>()
let nextNote = 1
// A few notes to start with, so the list's note badge shows.
for (const [i, body] of ['Quick bat, short swing.', 'Arm plays at short.', 'Saw her in 2025: big power to the pull side.'].entries()) {
  notes.set(`wpbl:dev-${i * 7}`, [{ id: nextNote++, body, author: 'Dev preview', created_at: '2026-12-10T18:00:00Z', can_delete: true, written_on: null }])
}

export const gate = () => ({ state: 'member', name: 'Dev preview', email: 'dev@localhost', canMatch: true } as const)

export function prospects(includeRostered: boolean): ProspectData {
  const { people, lines } = all()
  const shown = includeRostered ? people : people.filter(p => !p.rostered)
  const ids = new Set(shown.map(p => p.id))
  const counts = Object.fromEntries([...notes].filter(([id, xs]) => ids.has(id) && xs.length).map(([id, xs]) => [id, xs.length]))
  return { people: shown, lines: lines.filter(l => ids.has(l.person_id)), notes: counts }
}

export function player(id: string): PlayerData {
  const { people, lines } = all()
  return {
    person: people.find(p => p.id === id) ?? null,
    lines: lines.filter(l => l.person_id === id).sort((a, b) => b.season - a.season),
    notes: notes.get(id) ?? [],
  }
}

export function addNote(personId: string, body: string): NotesResult {
  const xs = notes.get(personId) ?? []
  xs.unshift({ id: nextNote++, body, author: 'Dev preview', created_at: new Date().toISOString(), can_delete: true, written_on: null })
  notes.set(personId, xs)
  return { notes: [...xs] }
}

export function deleteNote(id: number, personId: string): NotesResult {
  const xs = (notes.get(personId) ?? []).filter(n => n.id !== id)
  notes.set(personId, xs)
  return { notes: xs }
}

const answers = new Map<string, string | null>()

export function matches(): MatchData {
  const { people, lines } = all()
  const japan = people.filter(p => p.id.startsWith('omyu:'))
  const hub = people.filter(p => !p.id.startsWith('omyu:')).slice(0, 8)
  const questions: MatchQuestion[] = hub.map((h, i) => {
    const cands = [japan[i % japan.length], japan[(i + 3) % japan.length]]
    const answer = answers.get(h.id) ?? null
    return {
      source: 'japan',
      hub_id: h.id,
      hub_name: h.name,
      hub_birth: h.birth_date,
      // The first candidate shares the hub player's birthday when there is one, as the real
      // matcher's best guesses do.
      candidates: cands.map((c, j) => {
        const same = j === 0 && !!h.birth_date
        return { omyu_id: c.id, omyu_name: c.name, birth_date: same ? h.birth_date! : (c.birth_date ?? '2000-01-01'), teams: ['Tokyo'], same_day: same }
      }),
      answer,
      answered_by: answer ? 'Dev preview' : null,
      answered_at: answer ? new Date().toISOString() : null,
    }
  })
  const ids = new Set(questions.flatMap(q => [q.hub_id, ...q.candidates.map(c => c.omyu_id)]))
  return { questions, people: people.filter(p => ids.has(p.id)), lines: lines.filter(l => ids.has(l.person_id)) }
}

export function answerMatch(hubId: string, answer: string | null): null {
  answers.set(hubId, answer)
  return null
}
