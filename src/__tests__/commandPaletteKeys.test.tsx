// The box's own keys and its live row: Tab completes the lit row's name, "?" lists what the search
// understands, and a team playing right now leads with its game.

import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CommandPalette, { PALETTE_EXAMPLES, soleClub } from '../CommandPalette'
import { gameRow } from '../lib/gameRow'
import type { SearchBridgeState, SearchResultRow } from '../mlb/state/SearchBridgeContext'

vi.mock('../lib/analytics', async importOriginal => ({ ...await importOriginal<typeof import('../lib/analytics')>(), track: vi.fn() }))

const row = (key: string, title: string): SearchResultRow => ({ key, title, subtitle: 'sub', avatar: { fallbackText: title[0] }, onSelect: vi.fn() })
const box = (props: { results?: SearchResultRow[]; resolveGames?: SearchBridgeState['resolveGames']; resolveSlate?: SearchBridgeState['resolveSlate'] } = {}) => render(
  <CommandPalette open onClose={() => {}} section="wpbl" results={props.results ?? []} idle={[]} searching={false} resolveGames={props.resolveGames} resolveSlate={props.resolveSlate} />)

describe('the search box keys', () => {
  afterEach(() => cleanup())

  it('completes the lit row into the box on Tab, ready for more', async () => {
    const user = userEvent.setup()
    box({ results: [row('player-1', 'Kelsie Whitmore')] })
    await user.type(screen.getByRole('combobox'), 'whit')
    await user.keyboard('{Tab}')
    expect(screen.getByRole('combobox')).toHaveValue('Kelsie Whitmore ')
    expect(screen.getByRole('combobox')).toHaveFocus()
  })

  it('lists everything it understands for "?"', async () => {
    const user = userEvent.setup()
    box()
    await user.type(screen.getByRole('combobox'), '?')
    for (const heading of ['Players', 'Rankings', 'Records', 'Games and plays', 'Teams', 'Terms and pages']) expect(screen.getByRole('group', { name: heading })).toBeInTheDocument()
    expect(screen.getAllByRole('option')).toHaveLength(PALETTE_EXAMPLES.wpbl.length)
  })

  it('puts a team playing right now above everything else', async () => {
    const user = userEvent.setup()
    const resolveGames = vi.fn(async () => [{ title: 'SF 3 at NY 2', subtitle: 'Live · Bottom 6', href: '/wpbl/games/x', live: true }])
    box({ resolveGames })
    await user.type(screen.getByRole('combobox'), 'Firebells')
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent('SF 3 at NY 2Live · Bottom 6'))
    expect(screen.getByText('Live now')).toBeInTheDocument()
  })

  // The lookup answers an off day with a note, which under a team's name alone led the box all winter.
  it('leads with the team, not "No game", on a day the team does not play', async () => {
    const user = userEvent.setup()
    const resolveGames = vi.fn(async () => [{ title: 'No game', subtitle: 'SF · Nov 30, 2026', href: '/wpbl/schedule', note: true }])
    box({ resolveGames, results: [row('team-SF', 'San Francisco Firebells')] })
    await user.type(screen.getByRole('combobox'), 'Firebells')
    await waitFor(() => expect(resolveGames).toHaveBeenCalled())
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('San Francisco Firebells')
    expect(screen.queryByText('No game')).not.toBeInTheDocument()
  })

  it('puts one question asked at several grains under one heading, each row its grain', async () => {
    const user = userEvent.setup()
    const q = (grain: string) => ({ key: `pq-${grain}`, title: `Kelsie Whitmore vs Hunters (${grain})`, subtitle: 'Pitching lines', href: `/wpbl/stats?board=find&g=${grain}`, matchup: false })
    const resolvePlayerQuestion = vi.fn(async () => [q('pitching games'), q('batting games')])
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false} resolvePlayerQuestion={resolvePlayerQuestion} />)
    await user.type(screen.getByRole('combobox'), 'whitmore vs hunters')
    await waitFor(() => expect(screen.getByText('Kelsie Whitmore vs Hunters')).toBeInTheDocument())
    const [first, second] = screen.getAllByRole('option')
    expect(first).toHaveTextContent(/^Pitching games/)
    expect(second).toHaveTextContent(/^Batting games/)
    expect(first).toHaveAccessibleName('Kelsie Whitmore vs Hunters (pitching games), Find · Pitching lines')
  })

  it('opens the games of the day for "live", a game under way first', async () => {
    const user = userEvent.setup()
    const resolveSlate = vi.fn(async () => [
      { title: 'SF 3 at NY 2', subtitle: 'Live · Bottom 6', href: '/wpbl/games/a', live: true },
      { title: 'BOS at LA', subtitle: 'Scheduled · Jun 1, 2027', href: '/wpbl/games/b' },
    ])
    box({ resolveSlate })
    await user.type(screen.getByRole('combobox'), 'live')
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent('SF 3 at NY 2'))
    expect(screen.getAllByRole('option')[1]).toHaveTextContent('BOS at LA')
    expect(screen.getByText('Today')).toBeInTheDocument()
    expect(resolveSlate).toHaveBeenCalledWith(expect.objectContaining({ day: 'today' }))
  })

  it('names Opening Day when "today" has no games', async () => {
    const user = userEvent.setup()
    const resolveSlate = vi.fn(async () => [{ title: 'Opening Day 2027', subtitle: 'Date not announced · No games today', href: '/wpbl/schedule', note: true }])
    box({ resolveSlate })
    await user.type(screen.getByRole('combobox'), 'today')
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent('Opening Day 2027'))
  })

  it('offers the closest reading of a miss, naming the word it left out', async () => {
    const user = userEvent.setup()
    box()
    await user.type(screen.getByRole('combobox'), 'best whiff rate')
    await waitFor(() => expect(screen.getByText('Closest')).toBeInTheDocument())
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('Ignored: best')
  })

  it('leads the empty box with the games under way', () => {
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false}
      liveNow={[{ title: 'SF 3 at NY 2', subtitle: 'Live · Bottom 6', href: '/wpbl/games/a', live: true }]} />)
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('SF 3 at NY 2Live · Bottom 6')
    expect(screen.getByText('Live now')).toBeInTheDocument()
  })

  it('takes one recent out with its ×, or Shift+Delete on the lit row', async () => {
    const user = userEvent.setup()
    const onRemove = vi.fn()
    const idle = [{ label: 'Recent', kind: 'recent' as const, rows: [row('player-1', 'Kelsie Whitmore'), row('player-2', 'Ayami Sato')], onRemove }]
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={idle} searching={false} />)
    await user.click(screen.getByText('Ayami Sato').closest('[role=option]')!.querySelector('.cmdk-remove') as HTMLElement)
    expect(onRemove).toHaveBeenLastCalledWith('player-2')
    const lit = screen.getAllByRole('option').find(o => o.getAttribute('aria-selected') === 'true')!
    await user.keyboard('{Shift>}{Delete}{/Shift}')
    expect(onRemove).toHaveBeenLastCalledWith(lit.textContent?.includes('Whitmore') ? 'player-1' : 'player-2')
  })

  it('puts where a player is in a live game on the answer line of the row', async () => {
    const user = userEvent.setup()
    box({ results: [{ ...row('player-1', 'Kelsie Whitmore'), live: 'At bat · Bottom 6, 1-2' }] })
    await user.type(screen.getByRole('combobox'), 'whit')
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('Kelsie WhitmoreAt bat · Bottom 6, 1-2sub')
  })
})

describe('the live row pieces', () => {
  it('says where a live game is instead of its day', () => {
    expect(gameRow({ away: 'SF', home: 'NY', awayScore: 3, homeScore: 2, state: 'live', date: '2026-09-09', href: '/g', inning: 'Bottom 6' }))
      .toEqual({ title: 'SF 3 at NY 2', subtitle: 'Live · Bottom 6', href: '/g', live: true })
    expect(gameRow({ away: 'SF', home: 'NY', awayScore: 3, homeScore: 2, state: 'final', date: '2026-09-09', href: '/g' }).live).toBeUndefined()
  })
  it('gives a game still to come today its first pitch', () => {
    const at = { away: 'SF', home: 'NY', awayScore: null, homeScore: null, state: 'scheduled' as const, href: '/g', time: '7:05 PM', today: '2027-06-01' }
    expect(gameRow({ ...at, date: '2027-06-01' }).subtitle).toBe('Today · 7:05 PM')
    expect(gameRow({ ...at, date: '2027-06-03' }).subtitle).toBe('Scheduled · Jun 3, 2027 · 7:05 PM')
    expect(gameRow({ ...at, state: 'final', awayScore: 6, homeScore: 4, date: '2027-06-01' }).subtitle).toBe('Final · Today')
  })
  it('reads a team and nothing more', () => {
    const clubs = [{ id: 'sf', names: ['SF', 'Firebells', 'San Francisco'] }]
    expect(soleClub('Firebells', clubs)).toEqual(['sf'])
    expect(soleClub('the firebells score', clubs)).toEqual(['sf'])
    expect(soleClub('Firebells roster', clubs)).toBeNull()
  })
})

// A stat answers from its first letters (completeQuestion), as a name always has (Nov 28, 2026).
describe('a question finished as it is typed', () => {
  afterEach(() => cleanup())

  it('ranks the finished stat before the phrase is whole, and Tab writes the phrase', async () => {
    const user = userEvent.setup()
    box()
    await user.type(screen.getByRole('combobox'), 'inher')
    const ranking = screen.getByRole('option', { name: /Most inherited runners/ })
    expect(ranking).toHaveAttribute('href', expect.stringContaining('sort=ir'))
    expect(screen.queryByText('Suggestions')).not.toBeInTheDocument()
    await user.keyboard('{Tab}')
    expect(screen.getByRole('combobox')).toHaveValue('inherited runners ')
  })

  it('puts a player the letters match before a finished question', async () => {
    const user = userEvent.setup()
    box({ results: [row('player-1', 'Stephanie Example')] })
    await user.type(screen.getByRole('combobox'), 'ste')
    const options = screen.getAllByRole('option')
    expect(options[0]).toHaveTextContent('Stephanie Example')
    expect(options.some(o => /stolen bases/i.test(o.textContent ?? ''))).toBe(true)
  })

  it('keeps the typed text when it already answers', async () => {
    const user = userEvent.setup()
    box()
    await user.type(screen.getByRole('combobox'), 'most strikeouts')
    expect(screen.queryByRole('option', { name: /looking/i })).not.toBeInTheDocument()
  })

  // "home" is also the start of "home runs", but "at home" is a place Find read whole (Dec 6, 2026).
  it('keeps a place typed whole after a team', async () => {
    const user = userEvent.setup()
    box()
    await user.type(screen.getByRole('combobox'), 'hunters at home')
    expect(screen.getAllByRole('option')[0]).toHaveTextContent(/Hunters record at home/)
    expect(screen.queryByRole('option', { name: /team home runs/i })).not.toBeInTheDocument()
  })
})

describe('a question finished as it is typed, beside names', () => {
  afterEach(() => cleanup())

  it('defines a term from its first letters when asked what it is', async () => {
    const user = userEvent.setup()
    box()
    await user.type(screen.getByRole('combobox'), 'what is inher')
    expect(screen.getByRole('option', { name: /IR: Inherited runners/ })).toBeInTheDocument()
  })

  it('finishes nothing while a matched name is being typed after other words', async () => {
    const user = userEvent.setup()
    box({ results: [row('player-1', 'Kelsie Whitmore')] })
    await user.type(screen.getByRole('combobox'), 'kelsie wh')
    expect(screen.queryByRole('option', { name: /WHIP/ })).not.toBeInTheDocument()
  })
})

// The finish Tab writes, shown in gray after the letters (Nov 29, 2026).
describe('the finished phrase in the box', () => {
  afterEach(() => cleanup())

  it('shows the rest of the phrase after what was typed, and Tab writes it', async () => {
    const user = userEvent.setup()
    box()
    await user.type(screen.getByRole('combobox'), 'inh')
    expect(screen.getByTestId('cmdk-ghost').lastChild).toHaveTextContent('erited runners')
    await user.keyboard('{Tab}')
    expect(screen.getByRole('combobox')).toHaveValue('inherited runners ')
  })

  it('shows nothing when the lit row is a name, which Tab rewrites rather than extends', async () => {
    const user = userEvent.setup()
    box({ results: [row('player-1', 'Stephanie Example')] })
    await user.type(screen.getByRole('combobox'), 'ste')
    expect(screen.queryByTestId('cmdk-ghost')).not.toBeInTheDocument()
  })

  it('reads a stat typed past as the longer phrase, not the stat inside it', async () => {
    const user = userEvent.setup()
    box()
    await user.type(screen.getByRole('combobox'), 'walk-of')
    expect(screen.getAllByRole('option')[0]).toHaveTextContent(/Walk-offs/)
    expect(screen.queryByRole('option', { name: /Most walks/ })).not.toBeInTheDocument()
  })
})

// Nov 29, 2026: "most" showed the WAR leaders, and "first h" and "qualified" only the examples.
describe('lead words, firsts and rules', () => {
  afterEach(() => cleanup())

  it('does not read "most" alone as most valuable player', async () => {
    const user = userEvent.setup()
    box()
    await user.type(screen.getByRole('combobox'), 'most')
    expect(screen.queryByRole('option', { name: /WAR/ })).not.toBeInTheDocument()
  })

  it('asks the firsts reader about the finish of "first h"', async () => {
    const user = userEvent.setup()
    const resolveFirsts = vi.fn(async () => [{ key: 'f1', title: 'First home run', detail: 'A. Example · May 30, 2026', href: '/wpbl/games/x#play-3', open: () => {} }])
    render(<CommandPalette open onClose={() => {}} section="wpbl" results={[]} idle={[]} searching={false} resolveFirsts={resolveFirsts} />)
    await user.type(screen.getByRole('combobox'), 'first h')
    expect(await screen.findByRole('option', { name: /First home run/ })).toBeInTheDocument()
    expect(resolveFirsts).toHaveBeenCalledWith(expect.objectContaining({ kinds: ['hr'] }))
    await user.keyboard('{Tab}')
    expect(screen.getByRole('combobox')).toHaveValue('first home run ')
  })

  it('answers a rule in the words a reader uses for it', async () => {
    const user = userEvent.setup()
    box()
    await user.type(screen.getByRole('combobox'), 'qualified')
    const rule = screen.getByRole('option', { name: /missing from the leaderboard/ })
    expect(rule).toHaveAttribute('href', '/wpbl/glossary')
  })

  // Dec 5, 2026 audit: "firebells l" was No match on the way to the last game, an example the empty box offers.
  it('asks the last game of a team from the first letter of "last"', async () => {
    const user = userEvent.setup()
    const resolveGames = vi.fn(async () => [{ title: 'LA 2 at SF 0', subtitle: 'Final · Sep 22, 2026', href: '/wpbl/games/y' }])
    box({ resolveGames })
    await user.type(screen.getByRole('combobox'), 'firebells l')
    await waitFor(() => expect(resolveGames).toHaveBeenCalledWith(expect.objectContaining({ when: 'last' })))
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent('LA 2 at SF 0'))
  })

  // And one letter that names nothing yet keeps the empty box rather than saying No match.
  it('keeps the empty box under one letter that finds nothing', async () => {
    const user = userEvent.setup()
    box()
    await user.type(screen.getByRole('combobox'), 'x')
    await new Promise(r => setTimeout(r, 600))
    expect(screen.queryByText('No match')).not.toBeInTheDocument()
    expect(screen.getByText('Suggestions')).toBeInTheDocument()
  })
})
