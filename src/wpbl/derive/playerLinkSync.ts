// What the daily link sync writes (scripts/sync-wpbl-player-links.ts): the league website's player
// records and the Bullpen pages already on file, set against the stored rows. Pure, so the rules
// about what a reader may see are tested without a database.

import { cleanPlayerLink, type LinkNetwork } from '../playerLinks'

/** One of the league website's `wpbl_player` records. */
export interface LeaguePlayerRecord { link: string; title: { rendered: string }; acf: Record<string, unknown> }

export interface LinkPerson { id: string; name: string; feedIds: string[] }

export interface PlayerLinkRow {
  player_id: string
  network: LinkNetwork
  url: string | null
  manual: boolean
  proposed_url: string | null
  reviewed_url: string | null
  problem: string | null
}

const SOCIAL_FIELDS = [
  ['instagram', 'instagram_account'], ['x', 'twitter_account'], ['tiktok', 'tiktok_account'], ['youtube', 'youtube_account'],
] as const satisfies readonly (readonly [LinkNetwork, string])[]

/** The league's networks. Bullpen comes from our own file; Wikipedia only from the owner. */
const LEAGUE_NETWORKS: readonly LinkNetwork[] = [...SOCIAL_FIELDS.map(f => f[0]), 'league']

const nameKey = (s: string) => s.replace(/&#8217;|&#8216;|&#039;/g, "'").normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}]/gu, '')

/**
 * Throws when the records stopped looking like themselves. The league's fields have changed shape in
 * silence before, and read as empty that would take every player's links down.
 */
export function checkLeagueRecords(records: readonly LeaguePlayerRecord[], stored: readonly PlayerLinkRow[]): void {
  if (records.length < 100) throw new Error(`the league website returned ${records.length} players, expected 100 or more`)
  for (const [, field] of SOCIAL_FIELDS) {
    const bad = records.find(r => {
      const v = r.acf?.[field]
      return v === undefined || !(v === null || v === false || typeof v === 'string')
    })
    if (bad) throw new Error(`${field} is missing or not text on ${bad.link}`)
  }
  const now = records.reduce((n, r) => n + SOCIAL_FIELDS.filter(([, f]) => r.acf[f]).length, 0)
  const before = stored.filter(r => r.network !== 'league' && LEAGUE_NETWORKS.includes(r.network) && (r.proposed_url || r.problem)).length
  if (now < before / 2) throw new Error(`the league website lists ${now} social accounts, down from ${before}`)
}

export interface LinkPlan {
  /** Rows to write, only the ones that changed. */
  rows: PlayerLinkRow[]
  /** League records with a social account that match nobody on the site. */
  unmatched: string[]
}

export function planPlayerLinks(
  records: readonly LeaguePlayerRecord[],
  people: readonly LinkPerson[],
  bullpen: Readonly<Record<string, string>>,
  stored: readonly PlayerLinkRow[],
): LinkPlan {
  const byFeedId = new Map(people.flatMap(p => p.feedIds.map(id => [id, p] as const)))
  const byName = new Map<string, LinkPerson | null>()
  // A name two people share matches neither.
  for (const p of people) byName.set(nameKey(p.name), byName.has(nameKey(p.name)) ? null : p)

  const wanted = new Map<string, { proposed: string | null; problem: string | null }>()
  const key = (id: string, network: LinkNetwork) => `${id}|${network}`
  const want = (id: string, network: LinkNetwork, raw: string) => {
    const proposed = cleanPlayerLink(network, raw)
    wanted.set(key(id, network), { proposed, problem: proposed ? null : raw.trim() })
  }

  const found = new Set<string>()
  const unmatched: string[] = []
  for (const r of records) {
    const socials = SOCIAL_FIELDS.flatMap(([network, field]) => {
      const v = r.acf[field]
      return typeof v === 'string' && v.trim() ? [[network, v] as const] : []
    })
    const person = byFeedId.get(String(r.acf.stats_player_id ?? '')) ?? byName.get(nameKey(r.title.rendered))
    if (!person || found.has(person.id)) {
      if (socials.length > 0) unmatched.push(r.title.rendered)
      continue
    }
    found.add(person.id)
    for (const [network, v] of socials) want(person.id, network, v)
    want(person.id, 'league', r.link)
  }
  for (const [name, url] of Object.entries(bullpen)) {
    const person = byName.get(nameKey(name))
    if (person) want(person.id, 'bullpen', url)
  }

  const held = new Map(stored.map(r => [key(r.player_id, r.network), r]))
  // An address approved for a player stays approved when the player's row changes id: a pool
  // addition the feed picks up, or two rows merged.
  const approved = new Set(stored.filter(r => r.url && r.url === r.reviewed_url).map(r => `${r.network}|${r.url}`))
  const rows: PlayerLinkRow[] = []
  for (const [k, w] of wanted) {
    const [player_id, network] = k.split('|') as [string, LinkNetwork]
    const cur = held.get(k)
    if (cur) {
      if (cur.proposed_url !== w.proposed || cur.problem !== w.problem) rows.push({ ...cur, proposed_url: w.proposed, problem: w.problem })
      continue
    }
    const known = w.proposed && approved.has(`${network}|${w.proposed}`) ? w.proposed : null
    rows.push({ player_id, network, url: known, manual: false, proposed_url: w.proposed, reviewed_url: known, problem: w.problem })
  }
  // Taken off the source, so taken off the site: a player may have asked. Not when the player's whole
  // record went missing, which says nothing about their accounts.
  for (const r of stored) {
    if (wanted.has(key(r.player_id, r.network)) || !(r.proposed_url || r.problem)) continue
    if (LEAGUE_NETWORKS.includes(r.network) ? !found.has(r.player_id) : r.network !== 'bullpen') continue
    rows.push({ ...r, url: r.manual ? r.url : null, proposed_url: null, reviewed_url: null, problem: null })
  }
  return { rows, unmatched }
}
