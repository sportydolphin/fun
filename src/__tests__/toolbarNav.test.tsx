import { useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ToolbarNav } from '../ToolbarNav'
import { publishSectionNav } from '../sectionNav'

// The toolbar lights a tab on the click, ahead of the section's own switch to it.

const lit = () => screen.getAllByRole('link').filter(a => a.getAttribute('aria-current') === 'page').map(a => a.textContent)
const publish = (active: string) => publishSectionNav({
  section: 'wpbl', active, onSelect: () => {},
  tabs: [{ key: 'schedule', label: 'Scores', href: '/wpbl/schedule' }, { key: 'stats', label: 'Stats', href: '/wpbl/stats' }],
})
function Bar() {
  const [path] = useState('/wpbl/stats')
  return <ToolbarNav section="wpbl" path={path} />
}

afterEach(() => act(() => publishSectionNav(null)))

describe('ToolbarNav', () => {
  it('lights the clicked tab at once, and gives it back when Back comes before the switch', () => {
    act(() => publish('stats'))
    render(<Bar />)
    expect(lit()).toEqual(['Stats'])
    fireEvent.click(screen.getByText('Scores'))
    expect(lit()).toEqual(['Scores'])
    // The section never left Stats, so it has nothing new to publish.
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')) })
    expect(lit()).toEqual(['Stats'])
  })
})
