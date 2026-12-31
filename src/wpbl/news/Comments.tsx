import { useCallback, useEffect, useRef, useState } from 'react'
import { Box, Button, TextField, Typography } from '@mui/material'
import { TYPE_SCALE, FOCUS_RING, hoverOnly } from '../ui'
import { useAuth } from '../../AuthContext'
import {
  addNewsComment, deleteNewsComment, fetchNewsComments, moderateNewsComment, reportNewsComment, switchNewsComments,
  type CommentResult, type NewsComment, type NewsThread,
} from '../api/newsComments'

// A story's comments (docs/NEWS_DESK.md, "Comments"): the last thing on its page, so the list landing
// moves nothing above it. Every rule (who may write, the filter, the limits) is the database's, and
// what it refuses is shown in its own words.

const MAX = 1000

export function Comments({ postId }: { postId: string }) {
  const { user, openAuthDialog } = useAuth()
  const [thread, setThread] = useState<NewsThread | null | undefined>(undefined)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const latest = useRef(0)

  const load = useCallback(async () => {
    const mine = ++latest.current
    const t = await fetchNewsComments(postId).catch(() => undefined)
    if (mine !== latest.current) return
    // A failed re-read keeps the list that is up.
    if (t === undefined) { setState(s => (s === 'ready' ? s : 'failed')); return }
    setThread(t); setState('ready')
  }, [postId])
  // Who is signed in changes which comments are theirs and what they may do. The next read for this
  // post outranks one still out, and leaving the page outranks them all.
  useEffect(() => {
    const reads = latest
    load()
    return () => { reads.current++ }
  }, [load, user?.id])

  if (state === 'ready' && !thread) return null
  const comments = thread?.comments ?? []
  const up = comments.filter(c => c.status === 'visible').length
  // A deleted comment is sent only while a visible reply hangs on it, so a reported reply can arrive
  // without its parent. It stands on its own then: whoever rules on it needs its buttons.
  const ids = new Set(comments.map(c => c.id))
  const top = comments.filter(c => !c.parent_id || !ids.has(c.parent_id))

  return (
    <Box component="section" aria-labelledby="comments" sx={{ mt: 4 }}>
      <Box sx={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: 1.5, mb: 1 }}>
        <Typography id="comments" component="h2" sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 800 }}>
          Comments{up > 0 ? ` (${up})` : ''}
        </Typography>
        {thread?.staff && thread.site_on && (
          <Act label={thread.open ? 'Turn off' : 'Turn on'} run={() => switchNewsComments(!thread.open, postId)} onDone={load} />
        )}
      </Box>
      {state === 'loading' && <Line>Loading</Line>}
      {state === 'failed' && <Line>Comments did not load. <TextButton onClick={() => { setState('loading'); load() }}>Try again</TextButton></Line>}
      {thread && (
        <>
          {!thread.open ? <Line>Comments are off</Line>
            : !user && !thread.username ? <Button variant="outlined" onClick={() => openAuthDialog('signin')}>Sign in to comment</Button>
              : thread.blocked ? <Line>This account cannot comment</Line>
                : !thread.username ? <Line>Set a username in Settings to comment</Line>
                  : <Composer label="Comment" postId={postId} parentId={null} onPosted={load} />}
          {top.length === 0 ? <Box sx={{ mt: 1.5 }}><Line>No comments</Line></Box> : (
            <Box component="ol" sx={{ listStyle: 'none', m: 0, mt: 2, p: 0, display: 'grid', gap: 2 }}>
              {top.map(c => {
                const replies = comments.filter(r => r.parent_id === c.id)
                const canReply = thread.open && !!thread.username && !thread.blocked && c.status === 'visible' && !c.parent_id
                return (
                  <Box component="li" key={c.id} sx={{ minWidth: 0 }}>
                    <Comment c={c} staff={thread.staff} onDone={load} onReply={canReply ? () => setReplyTo(replyTo === c.id ? null : c.id) : undefined} />
                    {(replies.length > 0 || replyTo === c.id) && (
                      <Box sx={{ ml: 1, pl: 1.75, mt: 1.5, borderLeft: '2px solid', borderColor: 'outline', display: 'grid', gap: 1.5 }}>
                        {replies.length > 0 && (
                          <Box component="ol" aria-label="Replies" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: 1.5 }}>
                            {replies.map(r => <Box component="li" key={r.id} sx={{ minWidth: 0 }}><Comment c={r} staff={thread.staff} onDone={load} /></Box>)}
                          </Box>
                        )}
                        {canReply && replyTo === c.id && (
                          <Composer label={`Reply to ${c.username}`} postId={postId} parentId={c.id} autoFocus
                            onPosted={() => { setReplyTo(null); load() }} onCancel={() => setReplyTo(null)} />
                        )}
                      </Box>
                    )}
                  </Box>
                )
              })}
            </Box>
          )}
        </>
      )}
    </Box>
  )
}

const Line = ({ children }: { children: React.ReactNode }) =>
  <Typography component="div" sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>{children}</Typography>

function TextButton({ children, onClick, disabled, expanded }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; expanded?: boolean }) {
  return (
    <Box component="button" type="button" onClick={onClick} disabled={disabled} aria-expanded={expanded} sx={{
      p: 0, py: 0.25, border: 0, bgcolor: 'transparent', font: 'inherit', fontSize: TYPE_SCALE.meta, fontWeight: 700,
      color: 'text.secondary', cursor: 'pointer', ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING,
    }}>{children}</Box>
  )
}

/** One action: asks first where it cannot be undone from here, and says why it was refused. */
function Act({ label, confirm, run, onDone }: { label: string; confirm?: string; run: () => Promise<CommentResult>; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const go = async () => {
    if (confirm && !window.confirm(confirm)) return
    setBusy(true); setError(null)
    const r = await run()
    setBusy(false)
    if (r.ok) onDone(); else setError(r.error ?? 'Save failed')
  }
  return (
    <>
      <TextButton onClick={go} disabled={busy}>{label}</TextButton>
      {error && <Typography component="span" role="alert" sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'error.main' }}>{error}</Typography>}
    </>
  )
}

const STATE: Record<Exclude<NewsComment['status'], 'visible'>, string> = { held: 'Hidden after reports', removed: 'Removed', deleted: 'Deleted' }

function Comment({ c, staff, onDone, onReply }: { c: NewsComment; staff: boolean; onDone: () => void; onReply?: () => void }) {
  const when = new Date(c.created_at)
  const act = (action: Parameters<typeof moderateNewsComment>[1]) => () => moderateNewsComment(c.id, action)
  return (
    <>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 1, alignItems: 'baseline', fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>
        {c.username && <Box component="span" sx={{ fontSize: TYPE_SCALE.body, fontWeight: 800, color: 'text.primary' }}>{c.username}</Box>}
        <time dateTime={c.created_at}>{when.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</time>
        {c.status !== 'visible' && <Box component="span" sx={{ fontWeight: 700 }}>{STATE[c.status]}</Box>}
        {c.author_blocked && <Box component="span" sx={{ fontWeight: 700 }}>Author blocked</Box>}
      </Box>
      {c.body && <Typography sx={{ fontSize: TYPE_SCALE.title, lineHeight: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.body}</Typography>}
      {c.status !== 'deleted' && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 1.75, alignItems: 'baseline' }}>
          {onReply && <TextButton onClick={onReply}>Reply</TextButton>}
          {c.mine && c.status === 'visible' && <Act label="Delete" confirm="Delete this comment?" run={() => deleteNewsComment(c.id)} onDone={onDone} />}
          {!c.mine && !staff && c.status === 'visible' && (c.reported
            ? <Box component="span" sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>Reported</Box>
            : <ReportButton id={c.id} onDone={onDone} />)}
          {staff && c.status !== 'visible' && <Act label={c.status === 'held' ? 'Keep' : 'Restore'} run={act('keep')} onDone={onDone} />}
          {staff && !c.mine && c.status !== 'removed' && <Act label="Remove" run={act('remove')} onDone={onDone} />}
          {staff && !c.mine && (c.author_blocked
            ? <Act label="Unblock" run={act('unblock')} onDone={onDone} />
            : <Act label="Block" confirm={`Block ${c.username}? Their comments from the last 7 days are removed too.`} run={act('block')} onDone={onDone} />)}
        </Box>
      )}
    </>
  )
}

function ReportButton({ id, onDone }: { id: string; onDone: () => void }) {
  const { user, openAuthDialog } = useAuth()
  if (!user) return <TextButton onClick={() => openAuthDialog('signin')}>Report</TextButton>
  return <Act label="Report" confirm="Report this comment?" run={() => reportNewsComment(id)} onDone={onDone} />
}

function Composer({ label, postId, parentId, autoFocus, onPosted, onCancel }: {
  label: string; postId: string; parentId: string | null; autoFocus?: boolean; onPosted: () => void; onCancel?: () => void
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const post = async () => {
    setBusy(true); setError(null)
    const r = await addNewsComment(postId, parentId, text)
    setBusy(false)
    // What was typed stays when it is refused, so it can be fixed and sent again.
    if (!r.ok) { setError(r.error ?? 'Save failed'); return }
    setText('')
    onPosted()
  }
  return (
    <Box component="form" onSubmit={e => { e.preventDefault(); post() }} sx={{ display: 'grid', gap: 1, justifyItems: 'start' }}>
      <TextField label={label} value={text} onChange={e => setText(e.target.value)} size="small" fullWidth multiline minRows={2} autoFocus={autoFocus}
        slotProps={{ htmlInput: { maxLength: MAX } }} helperText={text.length > MAX - 100 ? `${MAX - text.length} left` : undefined} />
      {error && <Typography role="alert" sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, color: 'error.main' }}>{error}</Typography>}
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Button type="submit" variant="contained" disabled={busy || !text.trim()}>Post</Button>
        {onCancel && <Button onClick={onCancel} disabled={busy}>Cancel</Button>}
      </Box>
    </Box>
  )
}
