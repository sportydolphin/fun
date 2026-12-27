// What a player page and the players index say in their first HTML, before any JavaScript runs.
//
// Every URL on the site is served the same index.html, whose fallback <main> is a generic
// description of the site under an <h1> reading "sportydolphin.fun". Google does render the app,
// but rendering is a second, deferred pass that a site with few inbound links waits a long time
// for, and the first pass saw 118 player pages with identical bodies and no mention of the
// player. A search for a player's name found nothing to match. The Pages function fills that
// <main> in from the same reads it already makes for the share card, so the first pass reads a
// page about the player.
//
// Nothing here is visible to a reader: index.html hides `#app > main` until the app fails to
// boot, and React clears #app when it mounts. It is for crawlers, and for the failed-boot screen.
//
// Pure and import-free so it runs at the edge and is unit-tested with the app.

export interface EdgeLink { name: string; path: string }

export interface EdgePlayerPage {
  name: string
  /** "CF · Boston Hunters" */
  subject: string
  /** The season line the share card uses. */
  description: string
  /** Absolute canonical URL of the player page. */
  url: string
  teamName: string
  /** Path of the team's page, or null when the player has no team on record. */
  teamPath: string | null
  /** Absolute share-card URL, or null when none is published. */
  image: string | null
  teammates: EdgeLink[]
  /** The player's approved pages elsewhere. */
  sameAs?: string[]
}

const LEAGUE = "Women's Pro Baseball League"

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const P = 'style="font-size:1.05rem;line-height:1.6;margin:0 0 16px;"'
const SMALL = 'style="font-size:0.9rem;line-height:1.6;margin:0 0 16px;"'
const link = (l: EdgeLink) => `<a href="${escapeHtml(l.path)}">${escapeHtml(l.name)}</a>`

/** Markup inserted after the fallback's <h1>, which the caller retitles with the player's name. */
export function wpblPlayerFallbackHtml(p: EdgePlayerPage): string {
  const team = p.teamPath ? link({ name: p.teamName, path: p.teamPath }) : escapeHtml(p.teamName)
  const parts = [
    `<p ${P}>${escapeHtml(p.subject)}. ${escapeHtml(p.name)} stats for the ${team} of the ${LEAGUE} (WPBL).</p>`,
    `<p ${P}>${escapeHtml(p.description)}</p>`,
  ]
  if (p.teammates.length > 0) {
    parts.push(`<p ${SMALL}>Teammates: ${p.teammates.map(link).join(', ')}.</p>`)
  }
  parts.push(`<p ${SMALL}>${link({ name: 'All WPBL players', path: '/wpbl/players' })} · ${link({ name: 'WPBL stat leaders', path: '/wpbl/stats' })}</p>`)
  return parts.join('')
}

/** A fixed page's first pass: what it holds, and the section's other pages. */
export function routeFallbackHtml(description: string, links: readonly EdgeLink[]): string {
  return `<p ${P}>${escapeHtml(description)}</p>`
    + (links.length ? `<p ${SMALL}>${links.map(link).join(' · ')}</p>` : '')
}

export interface EdgeBatting {
  player_id: string; team_id: string
  ab: number | null; r: number | null; h: number | null; doubles: number | null; triples: number | null
  hr: number | null; rbi: number | null; bb: number | null; so: number | null; sb: number | null
}
export interface EdgePitching {
  player_id: string; team_id: string
  outs: number | null; h: number | null; r: number | null; er: number | null; bb: number | null; so: number | null
}
export interface EdgeGamePage {
  description: string
  /** Away, then home. */
  teams: readonly { id: string; name: string; path: string | null }[]
  /** Null when the lines could not be read, or the game is not over: a live line is wrong by the time
   *  a crawler's copy is read. */
  box: { batting: readonly EdgeBatting[]; pitching: readonly EdgePitching[] } | null
  player: (id: string) => EdgeLink | null
  /** The two teams' other games, oldest first. */
  meetings: readonly EdgeLink[]
}

const some = (n: number | null, label: string) => (n ? [n === 1 ? label : `${n} ${label}`] : [])
const batted = (b: EdgeBatting) => [
  `${b.h ?? 0}-for-${b.ab ?? 0}`,
  ...some(b.doubles, '2B'), ...some(b.triples, '3B'), ...some(b.hr, 'HR'), ...some(b.r, 'R'),
  ...some(b.rbi, 'RBI'), ...some(b.bb, 'BB'), ...some(b.so, 'K'), ...some(b.sb, 'SB'),
].join(', ')
const pitched = (p: EdgePitching) =>
  `${Math.floor((p.outs ?? 0) / 3)}.${(p.outs ?? 0) % 3} IP, ${p.h ?? 0} H, ${p.r ?? 0} R, ${p.er ?? 0} ER, ${p.bb ?? 0} BB, ${p.so ?? 0} K`

/** A game page's first pass: the result, both teams' lines with every player linked, and the pair's
 *  other games. */
export function wpblGameFallbackHtml(g: EdgeGamePage): string {
  const parts = [
    `<p ${P}>${escapeHtml(g.description)}</p>`,
    `<p ${SMALL}>${g.teams.map(t => (t.path ? link({ name: t.name, path: t.path }) : escapeHtml(t.name))).join(' · ')}</p>`,
  ]
  const list = <T extends { player_id: string; team_id: string }>(title: string, rows: readonly T[], line: (r: T) => string) => {
    const items = rows.flatMap(r => {
      const p = g.player(r.player_id)
      return p ? [`<li>${link(p)}: ${escapeHtml(line(r))}</li>`] : []
    })
    if (items.length) parts.push(`<h2>${escapeHtml(title)}</h2><ul ${SMALL}>${items.join('')}</ul>`)
  }
  for (const t of g.box ? g.teams : []) {
    list(`${t.name} batting`, g.box!.batting.filter(b => b.team_id === t.id), batted)
    list(`${t.name} pitching`, g.box!.pitching.filter(b => b.team_id === t.id), pitched)
  }
  if (g.meetings.length) parts.push(`<h2>Season series</h2><ul ${SMALL}>${g.meetings.map(m => `<li>${link(m)}</li>`).join('')}</ul>`)
  parts.push(`<p ${SMALL}>${link({ name: 'WPBL scores and schedule', path: '/wpbl/schedule' })} · ${link({ name: 'WPBL standings', path: '/wpbl/standings' })}</p>`)
  return parts.join('')
}

/** An answer page's first pass: its top three as a list, each linked to the player's page. */
export function wpblAskFallbackHtml(column: string, top: readonly { place: string; name: string; value: string; path: string | null }[]): string {
  const items = top.map(r => `<li>${escapeHtml(r.place)}. ${r.path ? link({ name: r.name, path: r.path }) : escapeHtml(r.name)}, ${escapeHtml(r.value)} ${escapeHtml(column)}</li>`).join('')
  return `<ol style="font-size:1.05rem;line-height:1.6;margin:0 0 16px;list-style:none;padding:0;">${items}</ol>`
    + `<p ${SMALL}>${link({ name: 'WPBL stat leaders', path: '/wpbl/stats' })} · ${link({ name: 'All WPBL players', path: '/wpbl/players' })}</p>`
}

/** The players index's list: every player page reachable by a plain link from one page. */
export function wpblPlayersIndexHtml(players: EdgeLink[]): string {
  const items = [...players].sort((a, b) => a.name.localeCompare(b.name)).map(l => `<li>${link(l)}</li>`).join('')
  return `<ul ${SMALL}>${items}</ul>`
}

/** schema.org for a player page: a ProfilePage about a Person on a team in the league. */
export function wpblPlayerJsonLd(p: EdgePlayerPage, site: string): Record<string, unknown> {
  const team: Record<string, unknown> = {
    '@type': 'SportsTeam',
    name: p.teamName,
    sport: 'Baseball',
    memberOf: { '@type': 'SportsOrganization', name: LEAGUE, alternateName: 'WPBL', sport: 'Baseball' },
  }
  if (p.teamPath) team.url = `${site}${p.teamPath}`
  const person: Record<string, unknown> = {
    '@type': 'Person',
    '@id': `${p.url}#person`,
    name: p.name,
    url: p.url,
    description: p.description,
    memberOf: team,
  }
  if (p.image) person.image = p.image
  if (p.sameAs?.length) person.sameAs = p.sameAs
  return {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    '@id': p.url,
    url: p.url,
    name: `${p.name} stats`,
    isPartOf: { '@id': `${site}/#website` },
    mainEntity: person,
    breadcrumb: {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'WPBL', item: `${site}/wpbl` },
        { '@type': 'ListItem', position: 2, name: 'Players', item: `${site}/wpbl/players` },
        { '@type': 'ListItem', position: 3, name: p.name, item: p.url },
      ],
    },
  }
}

/** The id of the edge's JSON-LD block. src/seo.ts removes it once the reader navigates to a
 *  different path, since the app is a SPA and a block left in <head> outlives its page. */
export const EDGE_JSONLD_ID = 'sd-edge-jsonld'

/** A JSON-LD <script> safe to inline: `<` is escaped so a name can never close the tag. */
export function jsonLdScript(ld: Record<string, unknown>, path: string): string {
  const json = JSON.stringify(ld).replace(/</g, '\\u003c')
  return `<script type="application/ld+json" id="${EDGE_JSONLD_ID}" data-path="${escapeHtml(path)}">${json}</script>`
}
