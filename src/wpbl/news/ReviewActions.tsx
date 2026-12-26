import { useState } from 'react'
import { Box, Button, TextField, Typography } from '@mui/material'
import { TYPE_SCALE } from '../ui'
import { setNewsStatus, type NewsStatus, type NewsStory } from '../api/news'

// What someone with the WPBL NOW role can decide about a post from its own page, where they have just
// read it: the same three as the card in Discord (docs/NEWS_DESK.md, "Approval"). Nobody approves
// their own. Sending back needs a note; taking down does not, since it has to be quick.

export function ReviewActions({ story, isMine, onDone }: { story: NewsStory; isMine: boolean; onDone: () => void }) {
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const live = story.status === 'published'
  if (!live && (story.status !== 'review' || isMine)) return null

  const set = async (status: NewsStatus) => {
    setBusy(true); setError(null)
    // The version on screen: words changed since are not what this person read.
    const r = await setNewsStatus(story.id, status, note.trim() || null, story.updated_at)
    setBusy(false)
    if (!r.ok) { setError(r.error ?? 'Save failed'); return }
    onDone()
  }

  const name = live ? 'Take down' : 'Send back'
  return (
    <Box sx={{ mb: 2.5, display: 'grid', gap: 1, justifyItems: 'start' }}>
      {asking ? (
        <>
          <TextField label={live ? 'Note (optional)' : 'What needs to change'} value={note} size="small" fullWidth multiline autoFocus
            onChange={e => setNote(e.target.value)} slotProps={{ htmlInput: { maxLength: 500 } }} />
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button variant="contained" color={live ? 'error' : 'primary'} disabled={busy || (!live && !note.trim())} onClick={() => set('draft')}>{name}</Button>
            <Button disabled={busy} onClick={() => { setAsking(false); setError(null) }}>Cancel</Button>
          </Box>
        </>
      ) : (
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {!live && <Button variant="contained" disabled={busy} onClick={() => set('published')}>Approve</Button>}
          <Button variant="outlined" color={live ? 'error' : 'primary'} disabled={busy} onClick={() => setAsking(true)}>{name}</Button>
        </Box>
      )}
      {error && <Typography role="alert" sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, color: 'error.main' }}>{error}</Typography>}
    </Box>
  )
}
