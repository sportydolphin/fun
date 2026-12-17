import { useState } from 'react'
import { Box, Button, TextField, Typography } from '@mui/material'
import { TYPE_SCALE } from '../ui/card'
import { addNote, deleteNote, type NotesResult, type ScoutNote } from './api'

// A player's shared notes, in the player dialog (docs/SCOUTING_HUB.md, "Notes"). Every member sees
// every note with its author and time. Writing and deleting go through RPCs that log first, and
// each answers with the player's notes as they now stand, so the list also picks up what other
// members wrote since the dialog opened.

const MAX = 2000

const stamp = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })

/** `notes` is null while the player loads, and the section is drawn empty. The dialog keys this on
 *  the load, so the loaded notes arrive as fresh state. */
/** `onChange` hears the count after each write, so the list's note badge keeps up. */
export default function Notes({ personId, notes: initial, onChange }: { personId: string; notes: ScoutNote[] | null; onChange?: (count: number) => void }) {
  const [notes, setNotes] = useState<ScoutNote[] | null>(initial)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const run = async (write: () => Promise<NotesResult>, after?: () => void) => {
    setBusy(true)
    setErr(null)
    try {
      const r = await write()
      if ('error' in r) setErr(r.error)
      else { setNotes(r.notes); onChange?.(r.notes.length); after?.() }
    } catch {
      setErr('Could not save.')
    } finally {
      setBusy(false)
    }
  }

  const body = draft.trim()
  return (
    <Box component="section" aria-labelledby="scout-notes-title" sx={{ mt: 3 }}>
      <Typography id="scout-notes-title" component="h2" sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 800, mb: 1 }}>Notes</Typography>
      <Box component="form" onSubmit={e => { e.preventDefault(); if (body) void run(() => addNote(personId, body), () => setDraft('')) }}
        sx={{ display: 'flex', flexDirection: 'column', gap: 1, mb: 2 }}>
        <TextField label="Note" multiline minRows={2} value={draft} disabled={notes === null}
          onChange={e => setDraft(e.target.value.slice(0, MAX))}
          helperText={draft.length > MAX - 200 ? `${draft.length} / ${MAX}` : 'Shared with every member'} />
        <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
          <Button type="submit" variant="contained" size="small" disabled={busy || !body || notes === null}>Add note</Button>
          {err && <Typography role="alert" sx={{ fontSize: TYPE_SCALE.body, color: 'error.main' }}>{err}</Typography>}
        </Box>
      </Box>
      {notes?.length === 0 && <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>No notes</Typography>}
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {(notes ?? []).map(n => (
          <Box component="li" key={n.id} sx={{ borderTop: '1px solid', borderColor: 'outline', py: 1.25 }}>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'baseline', flexWrap: 'wrap' }}>
              <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700 }}>{n.author}</Typography>
              <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>
                {[stamp(n.created_at), n.written_on ? `On ${n.written_on}` : null].filter(Boolean).join(' · ')}
              </Typography>
              {n.can_delete && (
                <Button size="small" disabled={busy} onClick={() => void run(() => deleteNote(n.id, personId))} sx={{ ml: 'auto' }}
                  aria-label={`Delete note by ${n.author}, ${stamp(n.created_at)}`}>Delete</Button>
              )}
            </Box>
            <Typography sx={{ fontSize: TYPE_SCALE.body, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', mt: 0.25 }}>{n.body}</Typography>
          </Box>
        ))}
      </Box>
    </Box>
  )
}
