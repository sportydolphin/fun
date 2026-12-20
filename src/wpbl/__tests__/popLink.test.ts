import { describe, expect, it } from 'vitest'
import { popLinkFromEntry } from '../app/snapshot'
import { WPBL_EXPAND_STATE } from '../routes'
import playerOverlaySource from '../PlayerOverlayHost.tsx?raw'
import gameOverlaySource from '../GameOverlayHost.tsx?raw'

// WpblApp stays mounted once visited, so a player or game address pushed from a standalone page
// reaches it as a popstate with no snapshot, long after its cold-load reads of the address are spent.
// Until Dec 2026 an Expanded player drew Home under the player's address and an Expanded game opened
// as the panel without its board. popLinkFromEntry is the decision; these pin it.

const GAME = '/wpbl/games/2026-09-22-queens-at-firebells'
const PLAYER = '/wpbl/players/molly-paddison'

describe('popLinkFromEntry', () => {
  it('opens a game from a search row as the panel', () => {
    expect(popLinkFromEntry({}, GAME, '')).toEqual({ kind: 'game', slug: '2026-09-22-queens-at-firebells', page: false, tab: null })
  })

  it("opens an Expanded game as the full page, on the overlay's board", () => {
    expect(popLinkFromEntry({ [WPBL_EXPAND_STATE]: true }, GAME, '?tab=box'))
      .toEqual({ kind: 'game', slug: '2026-09-22-queens-at-firebells', page: true, tab: 'box' })
  })

  it("opens a player's address, which only Expand pushes bare", () => {
    expect(popLinkFromEntry({ [WPBL_EXPAND_STATE]: true }, PLAYER, '')).toEqual({ kind: 'player', slug: 'molly-paddison' })
    expect(popLinkFromEntry({}, PLAYER, '')).toEqual({ kind: 'player', slug: 'molly-paddison' })
  })

  it('leaves an entry the section pushed, and a tab, to the snapshot path', () => {
    expect(popLinkFromEntry({ wpbl: { view: 'home' } }, PLAYER, '')).toBeNull()
    expect(popLinkFromEntry({}, '/wpbl/standings', '')).toBeNull()
    expect(popLinkFromEntry(null, '/wpbl', '')).toBeNull()
  })
})

describe('overlay Expand', () => {
  // Without the mark a game opens as the panel, the same as a search row.
  it('marks its navigation as Expand in both overlays', () => {
    expect(playerOverlaySource).toMatch(/onExpand=\{[^}]*navigate\([^)]*\), \{ \[WPBL_EXPAND_STATE\]: true \}\)/)
    expect(gameOverlaySource).toMatch(/onExpand=\{[\s\S]*?\{ \[WPBL_EXPAND_STATE\]: true \}\)\}/)
  })
})
