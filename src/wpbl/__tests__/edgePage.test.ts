import { describe, it, expect } from 'vitest'
import { wpblGameFallbackHtml, wpblPlayerFallbackHtml, wpblPlayerJsonLd, wpblPlayersIndexHtml, jsonLdScript, escapeHtml, EDGE_JSONLD_ID, type EdgePlayerPage } from '../edgePage'

const SITE = 'https://sportydolphin.fun'
const page: EdgePlayerPage = {
  name: 'Denae Benites',
  subject: 'C · New York Heights',
  description: '.300/.400/.500 with 2 HR and 9 RBI in 12 games. Full stat line, game log, and fielding.',
  url: `${SITE}/wpbl/players/denae-benites`,
  teamName: 'New York Heights',
  teamPath: '/wpbl/teams/heights',
  image: `${SITE}/cards/denae-benites.webp?v=abc`,
  teammates: [{ name: 'Val Perez', path: '/wpbl/players/val-perez' }],
}

describe('wpblPlayerFallbackHtml', () => {
  it('names the player, the team and the league, with the season line, in plain links', () => {
    const html = wpblPlayerFallbackHtml(page)
    expect(html).toContain('Denae Benites stats for the <a href="/wpbl/teams/heights">New York Heights</a>')
    expect(html).toContain("Women's Pro Baseball League (WPBL)")
    expect(html).toContain(page.description)
    expect(html).toContain('<a href="/wpbl/players/val-perez">Val Perez</a>')
    expect(html).toContain('<a href="/wpbl/players">All WPBL players</a>')
  })

  it('escapes what comes from the database', () => {
    const html = wpblPlayerFallbackHtml({ ...page, name: '<b>x</b>', teamPath: null, teammates: [] })
    expect(html).not.toContain('<b>')
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(html).not.toContain('Teammates')
  })
})

describe('wpblPlayerJsonLd', () => {
  it('lists approved pages elsewhere as sameAs, and leaves the key out with none', () => {
    const person = (sameAs?: string[]) => (wpblPlayerJsonLd({ ...page, sameAs }, SITE) as { mainEntity: Record<string, unknown> }).mainEntity
    expect(person(['https://x.com/a']).sameAs).toEqual(['https://x.com/a'])
    expect(person([])).not.toHaveProperty('sameAs')
  })

  it('is a ProfilePage about a Person on a team in the league, with breadcrumbs', () => {
    const ld = wpblPlayerJsonLd(page, SITE) as Record<string, any>
    expect(ld['@type']).toBe('ProfilePage')
    expect(ld.isPartOf).toEqual({ '@id': `${SITE}/#website` })
    expect(ld.mainEntity['@type']).toBe('Person')
    expect(ld.mainEntity.name).toBe('Denae Benites')
    expect(ld.mainEntity.image).toBe(page.image)
    expect(ld.mainEntity.memberOf).toMatchObject({ '@type': 'SportsTeam', name: 'New York Heights', url: `${SITE}/wpbl/teams/heights` })
    expect(ld.mainEntity.memberOf.memberOf.alternateName).toBe('WPBL')
    expect(ld.breadcrumb.itemListElement.map((i: { item: string }) => i.item))
      .toEqual([`${SITE}/wpbl`, `${SITE}/wpbl/players`, page.url])
  })
})

describe('jsonLdScript', () => {
  it('can never be closed early by a name, and carries the path seo.ts checks', () => {
    const tag = jsonLdScript({ name: '</script><script>alert(1)</script>' }, '/wpbl/players/x')
    expect(tag.match(/<\/script>/g)).toHaveLength(1)
    expect(tag).toContain(`id="${EDGE_JSONLD_ID}"`)
    expect(tag).toContain('data-path="/wpbl/players/x"')
    expect(JSON.parse(tag.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, '')).name).toBe('</script><script>alert(1)</script>')
  })
})

describe('wpblPlayersIndexHtml', () => {
  it('links every player, alphabetically', () => {
    const html = wpblPlayersIndexHtml([{ name: 'Zoe A', path: '/wpbl/players/zoe-a' }, { name: 'Amy B', path: '/wpbl/players/amy-b' }])
    expect(html.indexOf('Amy B')).toBeLessThan(html.indexOf('Zoe A'))
    expect(html).toContain('<a href="/wpbl/players/zoe-a">Zoe A</a>')
  })
})

describe('escapeHtml', () => {
  it('escapes attribute and text metacharacters', () => {
    expect(escapeHtml(`a&b<c>"d`)).toBe('a&amp;b&lt;c&gt;&quot;d')
  })
})

describe('a game page before the app runs', () => {
  const bat = (player_id: string, team_id: string, over = {}) =>
    ({ player_id, team_id, ab: 4, r: 1, h: 2, doubles: 0, triples: 0, hr: 1, rbi: 2, bb: 0, so: 1, sb: 0, ...over })
  const page = {
    description: 'Boston Hunters beat the Los Angeles Queens 5–2.',
    teams: [{ id: 'q', name: 'Los Angeles Queens', path: '/wpbl/teams/queens' }, { id: 'h', name: 'Boston Hunters', path: '/wpbl/teams/hunters' }],
    player: (id: string) => (id === 'gone' ? null : { name: `Player ${id}`, path: `/wpbl/players/${id}` }),
    meetings: [{ name: 'Hunters 3, Queens 1', path: '/wpbl/games/other' }],
  }

  it('lists each team’s lines under that team, with every player linked', () => {
    const html = wpblGameFallbackHtml({ ...page, box: {
      batting: [bat('a', 'h'), bat('b', 'q', { hr: 0, h: 0, r: 0, rbi: 0, so: 0 }), bat('gone', 'q')],
      pitching: [{ player_id: 'c', team_id: 'h', outs: 20, h: 5, r: 2, er: 1, bb: 0, so: 7 }],
    } })
    expect(html).toContain('<a href="/wpbl/players/a">Player a</a>: 2-for-4, HR, R, 2 RBI, K')
    expect(html).toContain('Player c</a>: 6.2 IP, 5 H, 2 R, 1 ER, 0 BB, 7 K')
    expect(html.indexOf('Los Angeles Queens batting')).toBeLessThan(html.indexOf('Boston Hunters batting'))
    expect(html).not.toContain('Los Angeles Queens pitching')
    expect(html).toContain('<a href="/wpbl/games/other">Hunters 3, Queens 1</a>')
  })

  it('stands without the box score', () => {
    const html = wpblGameFallbackHtml({ ...page, box: null })
    expect(html).toContain('5–2')
    expect(html).not.toContain('batting')
  })
})
