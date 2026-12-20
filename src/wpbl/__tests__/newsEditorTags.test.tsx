import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { Editor, EMPTY_DRAFT } from '../news/NewsDesk'
import { mentionToken } from '../news/mentions'
import type { WpblPlayer, WpblTeam } from '../types'

// A player named with @ is a tag already. Tagging the same player again (the tag search, or an
// attached roster move) drew them twice in the editor's Players row.

const P1 = '11111111-1111-4111-8111-111111111111'
const players = [{ id: P1, name: 'Kelsie Whitmore' }] as unknown as WpblPlayer[]
const teams = [{ id: 'BOS', name: 'Boston', city: 'Boston' }] as unknown as WpblTeam[]

function playersRow() {
  const label = screen.getByText('Players')
  return label.nextElementSibling as HTMLElement
}

describe('the editor tag bar', () => {
  it('draws a player named in the text and tagged by hand once', () => {
    const initial = {
      ...EMPTY_DRAFT,
      body: `${mentionToken('player', P1, 'Kelsie Whitmore')} re-signed.`,
      tags: [{ kind: 'player' as const, id: P1 }],
    }
    render(<Editor initial={initial} slug={null} status="draft" owner isMine players={players} teams={teams}
      topics={[]} moves={[]} backLabel="Back" onClose={() => {}} onSaved={() => {}} />)
    expect(within(playersRow()).getAllByText(/Kelsie Whitmore/)).toHaveLength(1)
  })

  it('shows a team named in the text as tagged', () => {
    const initial = { ...EMPTY_DRAFT, body: `${mentionToken('team', 'BOS', 'Boston')} won.` }
    render(<Editor initial={initial} slug={null} status="draft" owner isMine players={players} teams={teams}
      topics={[]} moves={[]} backLabel="Back" onClose={() => {}} onSaved={() => {}} />)
    const chip = screen.getAllByRole('button', { pressed: true }).find(b => b.textContent?.startsWith('Boston'))
    expect(chip).toBeDefined()
  })
})
