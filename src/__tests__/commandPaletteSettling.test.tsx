// How the box behaves while its answers are still arriving (Nov 10, 2026 audit): a row landing above
// the lit one does not take the highlight from it, a miss on the way to a word keeps the last rows up
// instead of flashing the examples, and an answer kept by its row's link is not asked again.

import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CommandPalette from '../CommandPalette'
import { playerQuestionRows } from '../finderSearch'
import type { PlayerQuestionRow, SearchBridgeState, SearchResultRow } from '../mlb/state/SearchBridgeContext'

vi.mock('../lib/analytics', async importOriginal => ({ ...await importOriginal<typeof import('../lib/analytics')>(), track: vi.fn() }))

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const lit = () => screen.getAllByRole('option').find(o => o.getAttribute('aria-selected') === 'true')

describe('while the answers arrive', () => {
  afterEach(() => cleanup())

  it('keeps the highlight on the row the reader has seen when a row lands above it', async () => {
    const user = userEvent.setup()
    const resolveCompare: SearchBridgeState['resolveCompare'] = async () => ({ title: 'Kelsie Whitmore vs Diana Ibarra', subtitle: 'Seasons side by side', href: '/wpbl/compare/x' })
    // The batter-vs-pitcher row, which leads its group order, arrives well after the comparison.
    const bvp: PlayerQuestionRow = { key: 'player-q-bvp', title: 'Diana Ibarra vs Kelsie Whitmore', subtitle: 'Batting, plate appearances', href: '/wpbl/stats?board=find&q=pa', matchup: true }
    const resolvePlayerQuestion: SearchBridgeState['resolvePlayerQuestion'] = async () => { await sleep(500); return [bvp] }
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false}
      resolveCompare={resolveCompare} resolvePlayerQuestion={resolvePlayerQuestion} />)
    await user.type(screen.getByRole('combobox'), 'whitmore vs ibarra')
    await waitFor(() => expect(lit()).toHaveTextContent('Kelsie Whitmore vs Diana Ibarra'))
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent('Diana Ibarra vs Kelsie Whitmore'), { timeout: 2000 })
    expect(lit()).toHaveTextContent('Kelsie Whitmore vs Diana Ibarra')
  })

  it('keeps the last rows up through a miss until the text settles, and Enter does nothing on them', async () => {
    const user = userEvent.setup()
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false} />)
    await user.type(screen.getByRole('combobox'), 'standings')
    expect(screen.getByRole('option', { name: /Standings/ })).toBeInTheDocument()
    await user.type(screen.getByRole('combobox'), 'qq')
    // Still the last answer, not the suggestions, and no "No match" yet.
    expect(screen.getByRole('option', { name: /Standings/ })).toBeInTheDocument()
    expect(screen.queryByText(/^No match$/)).not.toBeInTheDocument()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('combobox')).toHaveValue('standingsqq')
    expect(await screen.findByText(/^No match$/)).toBeInTheDocument()
    // The page row is gone. An example typed "Standings" would not be the answer that was up, so
    // one is told apart by its description.
    expect(screen.queryByRole('option', { name: n => /^Standings/.test(n) && !/^Standings\s*Page$/.test(n) })).not.toBeInTheDocument()
  })

  // Dec 4, 2026: on a first visit the roster is not read yet, and the box called a player's name a
  // miss, or read "whitmore avg" as the league's average with the name ignored. While the section is
  // still looking it shows neither, and says it is busy.
  it('shows no miss and no closest reading while the section is still looking', async () => {
    const user = userEvent.setup()
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching />)
    await user.type(screen.getByRole('combobox'), 'whitmore avg')
    await sleep(600)
    expect(screen.queryByText(/^No match$/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Ignored:/)).not.toBeInTheDocument()
    expect(screen.getByRole('listbox')).toHaveAttribute('aria-busy', 'true')
  })

  // Dec 7, 2026: the line under the field runs while answers are out, and only then. It is the
  // sighted reader's `aria-busy`; one left behind would say the box is still asking when it is done.
  it('runs the line under the field only while the list is busy', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching />)
    await user.type(screen.getByRole('combobox'), 'standings')
    expect(screen.getByTestId('cmdk-busy')).toBeInTheDocument()
    rerender(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false} />)
    await waitFor(() => expect(screen.getByRole('listbox')).toHaveAttribute('aria-busy', 'false'))
    expect(screen.queryByTestId('cmdk-busy')).not.toBeInTheDocument()
  })

  it('offers no Find reading that leaves out a word while the section is still looking', async () => {
    const user = userEvent.setup()
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching />)
    await user.type(screen.getByRole('combobox'), 'whitmore 2 hit games')
    await sleep(600)
    expect(screen.queryByText(/Ignored:/)).not.toBeInTheDocument()
  })

  // Dec 1, 2026: 10.4% of the prefixes the scorecard typed showed No match, nearly all a word or two
  // past text that had an answer. The answer stays up for those, and Enter opens it.
  it('keeps the answer to the words so far when new words find nothing yet', async () => {
    const user = userEvent.setup()
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false} />)
    await user.type(screen.getByRole('combobox'), 'standings qq')
    await waitFor(() => expect(screen.getByRole('listbox')).toHaveAttribute('data-state', 'carried'), { timeout: 2000 })
    expect(screen.getByRole('option', { name: /Standings/ })).toBeInTheDocument()
    expect(screen.queryByText(/^No match$/)).not.toBeInTheDocument()
    expect(screen.getByRole('listbox')).toHaveAttribute('aria-busy', 'false')
  })

  // "steals of home" and "triple play" read as the last one, and none happened in 2026: the box
  // offered only a closest reading (scorecard, Dec 1, 2026).
  it('answers a play that never happened with its Find question, or with Never', async () => {
    const user = userEvent.setup()
    const none = vi.fn(async () => null)
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false} resolveFirsts={none} />)
    await user.type(screen.getByRole('combobox'), 'steals of home')
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent(/^Steals of home/))
    await user.clear(screen.getByRole('combobox'))
    await user.type(screen.getByRole('combobox'), 'triple play')
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent(/^Last triple playNever/))
  })

  // "sato strikeouts" was asked as "sato strikeouts per inning", and "whitmore home runs" as
  // "whitmore home", at home (scorecard, Dec 1, 2026): a name and a whole stat is asked as typed.
  it('asks a name and a whole stat as typed, never a finish or the words before it', async () => {
    const user = userEvent.setup()
    const ask = vi.fn(async () => [] as PlayerQuestionRow[])
    const found = [
      { key: 'player-1', title: 'Kelsie Whitmore', subtitle: 'P · SF', avatar: { fallbackText: 'K' }, onSelect: () => {} },
      { key: 'player-2', title: 'Ayami Sato', subtitle: 'P · BOS', avatar: { fallbackText: 'A' }, onSelect: () => {} },
    ]
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={found} idle={[]} searching={false} resolvePlayerQuestion={ask} />)
    await user.type(screen.getByRole('combobox'), 'sato strikeouts')
    await waitFor(() => expect(ask).toHaveBeenCalledWith('sato strikeouts'))
    await user.clear(screen.getByRole('combobox'))
    await user.type(screen.getByRole('combobox'), 'whitmore home runs')
    await waitFor(() => expect(ask).toHaveBeenCalledWith('whitmore home runs'))
    await new Promise(r => setTimeout(r, 300))
    expect(ask).not.toHaveBeenCalledWith('sato strikeouts per inning')
    expect(ask).not.toHaveBeenCalledWith('whitmore home runs allowed')
  })

  // A record for the second finish led the ranking for the first (scorecard, Dec 1, 2026).
  it('leads with the likeliest finish of a word, whatever group its row is in', async () => {
    const user = userEvent.setup()
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false} />)
    await user.type(screen.getByRole('combobox'), 'stolen')
    expect(screen.getAllByRole('option')[0]).toHaveTextContent(/^Most stolen bases/)
    await user.clear(screen.getByRole('combobox'))
    await user.type(screen.getByRole('combobox'), 'strike')
    expect(screen.getAllByRole('option')[0]).toHaveTextContent(/^Most strikeouts/)
  })

  // The first Find row answered Never after `wait`: quick, it moves under the rows that happened;
  // late (Nov 30, 2026: 800ms on a matchup), the reader has seen it, so it stays where it is.
  const neverFirst = (wait: number) => vi.fn(async (href: string) => {
    const first = !/pitching|allowed/i.test(decodeURIComponent(href))
    if (first) await sleep(wait)
    return { text: first ? 'Never' : '4 times · last Sep 3', target: null }
  })

  it('moves a row that never happened under the others when its answer comes quickly', async () => {
    const user = userEvent.setup()
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false} resolveFindAnswer={neverFirst(0)} />)
    await user.type(screen.getByRole('combobox'), '2 hits')
    await waitFor(() => expect(screen.getAllByRole('option')[1]).toHaveTextContent('Never'))
  })

  // The row's age was read again on every render, so one moved down at once jumped back up at 400ms.
  it('keeps a moved row where it went when the box draws again later', async () => {
    const user = userEvent.setup()
    const resolveFindAnswer = neverFirst(0)
    const box = (results: SearchResultRow[]) => <CommandPalette open onClose={() => {}} section="wpbl" results={results} idle={[]} searching={false} resolveFindAnswer={resolveFindAnswer} />
    const { rerender } = render(box([]))
    await user.type(screen.getByRole('combobox'), '2 hits')
    await waitFor(() => expect(screen.getAllByRole('option')[1]).toHaveTextContent('Never'))
    await act(() => sleep(500))
    rerender(box([{ key: 'player-1', title: 'Jaida Lee', avatar: { fallbackText: 'J' }, onSelect: () => {} }]))
    await screen.findByText('Jaida Lee')
    expect(screen.getAllByRole('option')[1]).toHaveTextContent('Never')
  })

  it('keeps a player’s record that never happened over the other side’s', async () => {
    const user = userEvent.setup()
    const roster = [{ id: 'jl', name: 'Jaida Lee', hits: true, pitches: true, lean: 'hitting' as const }]
    const ask = async (text: string) => playerQuestionRows('wpbl', text, roster, id => id)
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false} resolvePlayerQuestion={ask}
      resolveFindAnswer={async href => ({ text: !/by=jl/.test(href) ? '4 times · last Sep 3' : /side=pitching/.test(href) ? 'Record 1 · Jaida Lee, Aug 15' : 'Never', target: null })} />)
    await user.type(screen.getByRole('combobox'), 'most hr in a game by jaida lee')
    // As the answers land, not once the list has settled: the old order swapped back on its own.
    await screen.findByText(/Record 1/)
    expect(screen.getAllByRole('option')[0]).toHaveTextContent(/^Jaida Lee: most home runs in a game.*Never/)
  })

  it('leaves a row in place when its Never lands after it has been seen', async () => {
    const user = userEvent.setup()
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false} resolveFindAnswer={neverFirst(700)} />)
    await user.type(screen.getByRole('combobox'), '2 hits')
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent('Never'), { timeout: 2000 })
  })

  it('asks for a Find row’s count once, and keeps it as the text moves on', async () => {
    const user = userEvent.setup()
    const resolveFindAnswer = vi.fn(async () => ({ text: '6 times · last Sep 3', target: null }))
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false} resolveFindAnswer={resolveFindAnswer} />)
    const box = screen.getByRole('combobox')
    await user.type(box, '2 hr')
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent('6 times'))
    const asked = resolveFindAnswer.mock.calls.length
    // Typed on and back: the same rows, so the count is there at once and is not asked again.
    await user.type(box, 'x')
    await user.type(box, '{Backspace}')
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('6 times')
    await act(() => sleep(200))
    expect(resolveFindAnswer.mock.calls.length).toBe(asked)
  })

  // Until Nov 30, 2026 every key took the Compare row away and the answer put it back a beat later.
  it('holds a lookup’s row while the next spelling of the same question is read, and drops it on new text', async () => {
    const user = userEvent.setup()
    const resolveCompare: SearchBridgeState['resolveCompare'] = async (a, b) => {
      await sleep(150)
      return { title: `Kelsie Whitmore vs ${b}`, subtitle: 'Seasons side by side', href: `/wpbl/compare/${b}` }
    }
    // A player row answers every spelling, so the box is never a miss, whose own hold would hide this.
    const whitmore = { key: 'player-1', title: 'Kelsie Whitmore', subtitle: 'CF · SF', avatar: { fallbackText: 'K' }, onSelect: () => {} }
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[whitmore]} idle={[]} searching={false} resolveCompare={resolveCompare} />)
    const box = screen.getByRole('combobox')
    await user.type(box, 'whitmore vs ibarr')
    await screen.findByRole('option', { name: /vs ibarr\b/ })
    await user.type(box, 'a')
    // The answer to "ibarr" stays up until "ibarra" has its own.
    expect(screen.getByRole('option', { name: /vs ibarr\b/ })).toBeInTheDocument()
    await screen.findByRole('option', { name: /vs ibarra\b/ })
    await user.clear(box)
    await user.type(box, 'standings')
    expect(screen.queryByRole('option', { name: /Compare/ })).not.toBeInTheDocument()
  })

  it('spends an Enter on a held row once the row has its own answer', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const resolveCompare: SearchBridgeState['resolveCompare'] = async (a, b) => {
      await sleep(150)
      return { title: `Kelsie Whitmore vs ${b}`, subtitle: 'Seasons side by side', href: `/wpbl/compare/${b}` }
    }
    render(<CommandPalette open onClose={onClose} section="wpbl" results={[]} idle={[]} searching={false} resolveCompare={resolveCompare} />)
    const box = screen.getByRole('combobox')
    await user.type(box, 'whitmore vs ibarr')
    await screen.findByRole('option', { name: /vs ibarr\b/ })
    await user.type(box, 'a{Enter}')
    expect(onClose).not.toHaveBeenCalled()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(window.location.pathname).toBe('/wpbl/compare/ibarra')
  })

  it('opens on what was typed before it was there, and goes on from it', async () => {
    const user = userEvent.setup()
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false} takeTypeahead={() => 'standi'} />)
    const box = screen.getByRole('combobox') as HTMLInputElement
    expect(box.value).toBe('standi')
    expect(screen.getByRole('option', { name: /Standings/ })).toBeInTheDocument()
    await act(() => sleep(0))
    await user.type(box, 'ngs')
    expect(box.value).toBe('standings')
  })
})

// "Standings" on MLB led with Garrett Stallings, a forgiving name match, above the page it named
// (Nov 20, 2026). A page typed by its full name leads, unless someone is called exactly that.
describe('a page typed by its name', () => {
  afterEach(() => cleanup())
  const stallings = { key: 'p1', title: 'Garrett Stallings', subtitle: 'P | MIL', avatar: { kind: 'initials', text: 'GS' }, onSelect: () => {}, forgiving: true } as never

  it('leads over a name that only looks like it', async () => {
    const user = userEvent.setup()
    render(<CommandPalette open onClose={() => {}} section="mlb" results={[stallings]} idle={[]} searching={false} />)
    await user.type(screen.getByRole('combobox'), 'standings')
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent(/^Standings/))
  })

  it('stays under a player whose name it is', async () => {
    const user = userEvent.setup()
    const named = { ...(stallings as object), title: 'Standings' } as never
    render(<CommandPalette open onClose={() => {}} section="mlb" results={[named]} idle={[]} searching={false} />)
    await user.type(screen.getByRole('combobox'), 'standings')
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent(/P \| MIL/))
  })
})

// Dec 2, 2026: the result count is said once the list is final, for a reader who cannot see it.
describe('what a screen reader hears', () => {
  it('says how many results there are, or that there are none, once the list settles', async () => {
    const user = userEvent.setup()
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false} />)
    const status = screen.getByRole('status')
    await user.type(screen.getByRole('combobox'), 'standings')
    await waitFor(() => expect(status.textContent).toMatch(/^\d+ results?$/), { timeout: 2000 })
    await user.clear(screen.getByRole('combobox'))
    await user.type(screen.getByRole('combobox'), 'zzqx')
    await waitFor(() => expect(status).toHaveTextContent(/^No results$/), { timeout: 3000 })
  })
})

// Dec 2, 2026: under a stat answer, the same question at the other grains.
describe('related questions', () => {
  it('offers the single-game record and the team ranking under a season ranking', async () => {
    const user = userEvent.setup()
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false} />)
    await user.type(screen.getByRole('combobox'), 'most home runs')
    await waitFor(() => expect(screen.getByText('Related')).toBeInTheDocument(), { timeout: 2000 })
    const related = screen.getAllByRole('option').filter(o => o.hasAttribute('data-related'))
    expect(related.map(o => o.textContent)).toEqual([expect.stringMatching(/^Most home runs in a game/), expect.stringMatching(/^Most home runs by a team/)])
    expect(screen.getAllByRole('option')[0]).toHaveTextContent(/^Most home runs/)
  })
  it('offers nothing related under a name', async () => {
    const user = userEvent.setup()
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false} />)
    await user.type(screen.getByRole('combobox'), 'standings')
    await waitFor(() => expect(screen.getByRole('option', { name: /Standings/ })).toBeInTheDocument())
    expect(screen.queryByText('Related')).not.toBeInTheDocument()
  })
})
