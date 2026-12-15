import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import type { NotesResult, ScoutNote } from '../api'

// Notes are shared between members, so what is pinned is the wiring: a note goes out trimmed and
// the list becomes what the database answers (other members' notes included), a refusal is shown
// rather than swallowed, only deletable notes offer Delete, and a note that followed a match says
// which player it was written on. Made-up players throughout.

const note = (over: Partial<ScoutNote>): ScoutNote => ({
  id: 1, body: 'Quick hands', author: 'Ana', created_at: '2026-12-15T18:00:00Z', can_delete: false, written_on: null, ...over,
})

const addNote = vi.fn(async (..._a: unknown[]): Promise<NotesResult> => ({
  notes: [note({ id: 3, body: 'Strong arm', author: 'Owner', can_delete: true }), note({ id: 2, body: 'Seen in Panama', author: 'Bea' })],
}))
const deleteNote = vi.fn(async (..._a: unknown[]): Promise<NotesResult> => ({ notes: [] }))
vi.mock('../api', () => ({
  addNote: (...a: unknown[]) => addNote(...a),
  deleteNote: (...a: unknown[]) => deleteNote(...a),
}))

const { default: Notes } = await import('../Notes')

beforeEach(() => { addNote.mockClear(); deleteNote.mockClear() })

describe('Notes', () => {
  it('sends a trimmed note and shows the notes the database answers with', async () => {
    render(<Notes personId="wbsc:pan-lia-vega" notes={[]} />)
    expect(screen.getByText('No notes')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: '  Strong arm  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }))
    await waitFor(() => expect(addNote).toHaveBeenCalledWith('wbsc:pan-lia-vega', 'Strong arm'))
    expect(await screen.findByText('Seen in Panama')).toBeTruthy()
    expect((screen.getByLabelText('Note') as HTMLTextAreaElement).value).toBe('')
    expect(screen.getAllByRole('button', { name: /^Delete note/ })).toHaveLength(1)
  })

  it('shows a refusal and keeps the draft', async () => {
    addNote.mockResolvedValueOnce({ error: 'No access.' })
    render(<Notes personId="wbsc:pan-lia-vega" notes={[]} />)
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Strong arm' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }))
    expect((await screen.findByRole('alert')).textContent).toBe('No access.')
    expect((screen.getByLabelText('Note') as HTMLTextAreaElement).value).toBe('Strong arm')
  })

  it('deletes a note and names the player a moved note was written on', async () => {
    render(<Notes personId="wbsc:pan-lia-vega" notes={[note({ id: 7, can_delete: true, written_on: '青木 花' })]} />)
    expect(screen.getByText(/On 青木 花/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^Delete note by Ana/ }))
    await waitFor(() => expect(deleteNote).toHaveBeenCalledWith(7, 'wbsc:pan-lia-vega'))
    expect(await screen.findByText('No notes')).toBeTruthy()
  })

  it('is drawn empty and disabled while the player loads', () => {
    render(<Notes personId="wbsc:pan-lia-vega" notes={null} />)
    expect(screen.queryByText('No notes')).toBeNull()
    expect((screen.getByLabelText('Note') as HTMLTextAreaElement).disabled).toBe(true)
  })
})
