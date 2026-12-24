import { useEffect, useState } from 'react'
import { Box, Button, Typography } from '@mui/material'
import { TYPE_SCALE } from './ui'
import { fetchDraftAlert, sendDraftAlert, type DraftAlert } from './api'
import { useForegroundInterval } from '../lib/foregroundInterval'

// /admin → Draft: the one push that says the draft has started. Apart from the Live switch, which is
// turned on early and in a rehearsal.

const POLL_MS = 5_000
/** A run that has not answered by now never started: GitHub was down, or the token expired. */
const GIVE_UP_MS = 5 * 60_000

type Run = 'idle' | 'sending' | 'lost' | 'done'
export function alertRun(asked: string | null, finished: string | null, now: number): Run {
  if (!asked) return 'idle'
  if (finished && Date.parse(finished) >= Date.parse(asked)) return 'done'
  return now - Date.parse(asked) < GIVE_UP_MS ? 'sending' : 'lost'
}

const runText = (run: Run, note: string | null) =>
  run === 'sending' ? 'Sending' : run === 'lost' ? 'No answer from the job' : run === 'done' ? note : null
const readers = (n: number) => `${n} ${n === 1 ? 'reader' : 'readers'}`

export default function AdminDraftAlert() {
  const [alert, setAlert] = useState<DraftAlert | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = async () => {
    const a = await fetchDraftAlert()
    setNow(Date.now())
    if (a) setAlert(a)
  }
  useEffect(() => { void load() }, [])
  const all = alertRun(alert?.requested_at ?? null, alert?.finished_at ?? null, now)
  const test = alertRun(alert?.test_requested_at ?? null, alert?.test_finished_at ?? null, now)
  useForegroundInterval(() => { void load() }, all === 'sending' || test === 'sending' ? POLL_MS : null)

  const send = async (toMe: boolean) => {
    setBusy(true); setError(null); setConfirming(false)
    if (!await sendDraftAlert(toMe)) setError('Not sent. Wait a minute between sends.')
    await load()
    setBusy(false)
  }

  const sent = !!alert?.announced_at
  const status = [
    runText(all, alert?.note ?? null) ?? (alert ? `${readers(alert.waiting)} to notify` : null),
    runText(test, alert?.test_note ?? null) && `To me: ${runText(test, alert?.test_note ?? null)}`,
  ].filter(Boolean)
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, borderTop: '1px solid', borderColor: 'divider', pt: 1.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography component="h3" sx={{ flex: 1, minWidth: 140, fontSize: TYPE_SCALE.body, fontWeight: 700 }}>Draft start notification</Typography>
        <Button size="small" disabled={!alert || busy || test === 'sending'} onClick={() => void send(true)}>Send to me</Button>
        {confirming ? (
          <>
            <Button size="small" onClick={() => setConfirming(false)}>Cancel</Button>
            <Button size="small" variant="contained" disabled={busy} onClick={() => void send(false)}>Send to {readers(alert?.waiting ?? 0)}</Button>
          </>
        ) : (
          <Button size="small" variant="outlined" disabled={!alert || busy || sent || all === 'sending'} onClick={() => setConfirming(true)}>
            {sent ? 'Sent' : all === 'idle' ? 'Notify readers' : 'Retry'}
          </Button>
        )}
      </Box>
      {status.map(s => <Typography key={s} sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>{s}</Typography>)}
      {error && <Typography role="alert" sx={{ color: 'error.main', fontSize: TYPE_SCALE.body }}>{error}</Typography>}
    </Box>
  )
}
