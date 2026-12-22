import { useEffect, useState } from 'react'
import { Box } from '@mui/material'
import { TYPE_SCALE, FOCUS_RING, hoverOnly } from '../ui'
import { useAuth } from '../../AuthContext'
import { fetchNewsReactions, toggleNewsReaction } from '../api/news'
import { REACTIONS, tallyFor, toggled, type ReactionKind, type ReactionTally } from './reactionTally'

// A story's reaction buttons: one tap adds the reader's, a second takes it back. Signed out, a tap
// opens sign-in, since the database counts only signed-in readers.

export function Reactions({ postId }: { postId: string }) {
  const { user, openAuthDialog } = useAuth()
  const [tally, setTally] = useState<Record<ReactionKind, ReactionTally> | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    setTally(null)
    fetchNewsReactions([postId]).then(rows => { if (live) setTally(tallyFor(rows, postId)) })
    // Who is signed in changes which buttons read as pressed.
    return () => { live = false }
  }, [postId, user?.id])

  const tap = async (kind: ReactionKind) => {
    if (!user) { openAuthDialog('signin'); return }
    if (!tally || busy) return
    const before = tally
    setTally(toggled(tally, kind))
    setBusy(true)
    const rows = await toggleNewsReaction(postId, kind)
    setBusy(false)
    setTally(rows ? tallyFor(rows, postId) : before)
  }

  return (
    <Box role="group" aria-label="Reactions" sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 3 }}>
      {REACTIONS.map(r => {
        const t = tally?.[r.kind]
        const on = !!t?.mine
        return (
          <Box key={r.kind} component="button" type="button" onClick={() => { void tap(r.kind) }}
            aria-pressed={on} aria-label={t ? `${r.label}, ${t.n}` : r.label} title={r.label}
            sx={{
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 0.5, minWidth: '3.5rem', px: 1.25, py: 0.375, borderRadius: 999,
              border: '1px solid', borderColor: on ? 'var(--wpbl-accent-solid)' : 'outline',
              bgcolor: on ? 'action.selected' : 'transparent', color: 'text.primary', font: 'inherit',
              fontSize: TYPE_SCALE.meta, fontWeight: 800, cursor: 'pointer',
              ...hoverOnly({ bgcolor: 'action.hover' }), ...FOCUS_RING,
            }}>
            <span aria-hidden>{r.emoji}</span>
            {/* No zero: a new story opened on a row of four of them. The button is as wide without a
                count as with one digit, so the row does not shift when the counts land. */}
            {!!t?.n && <Box component="span" aria-hidden sx={{ fontVariantNumeric: 'tabular-nums' }}>{t.n}</Box>}
          </Box>
        )
      })}
    </Box>
  )
}
