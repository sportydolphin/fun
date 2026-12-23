import { pressable } from './ui/interaction'
import React, { useEffect, useState } from 'react'
import { edge } from './ui/card'
import {
  Dialog, DialogTitle, DialogContent, IconButton,
  Box, Typography, Divider, CircularProgress, Button,
} from '@mui/material'
import { Close, Check, Undo, DeleteOutlined, MailOutlined } from '@mui/icons-material'
import { supabase } from './lib/supabase'
import { isSubscribed } from './lib/push'
import { fetchFeedback, setFeedbackHandled, deleteFeedback, FeedbackRow } from './lib/feedback'
import { UsersPanel } from './AdminUsers'
import { AwardsPanel } from './AdminAwards'
import { HEARTBEAT_CHECKS, INGEST_STALE_OFFSEASON_MS, nearGameWindow } from '../shared/adminHealth'
import type { Heartbeat, HeartbeatCheck } from '../shared/adminHealth'
import { typePx } from './ui/scale'

// ─── Types ────────────────────────────────────────────────────────────────────

interface PayrollRow { updated_at: string; season: number }

// ─── Helpers ──────────────────────────────────────────────────────────────────

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const h = Math.floor(diff / 3_600_000)
  if (h < 1)  return 'just now'
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

// Minute-precision relative time: the WPBL feed cron runs every ~2 min, so hour-grained
// timeAgo would read "just now" almost always and hide whether the mirror is actually live.
function timeAgoMin(iso: string): string {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000)
  if (m < 1)  return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`
}

// ─── Status pills ─────────────────────────────────────────────────────────────
//
// Four pipelines report health here and each used to rebuild the same pill markup with its
// own color literals, which is how three of them ended up with subtly different padding.
// One primitive renders the pill; each pipeline contributes a pure `Status`. Pure because
// the thresholds ARE the feature: a job that quietly stopped still looking healthy is the
// failure mode, so they are unit-tested rather than eyeballed.

export type Tone = 'ok' | 'warn' | 'bad' | 'idle'
export interface Status { tone: Tone; label: string }

const TONE: Record<Tone, string> = {
  ok:   '#22c55e',
  warn: '#f97316',
  bad:  '#ef4444',
  idle: '#94a3b8',
}

// The pill's words on a light page. The dark-mode colors above are bright enough to read on near
// black and nowhere near 4.5:1 on white (the green is about 2.2:1), so light mode writes the same
// four tones a step darker.
const TONE_TEXT_LIGHT: Record<Tone, string> = {
  ok:   '#15803d',
  warn: '#c2410c',
  bad:  '#b91c1c',
  idle: '#475569',
}

export function StatusPill({ tone, label, title }: Status & { title?: string }) {
  const color = TONE[tone]
  return (
    <Box title={title} sx={{
      display: 'inline-flex', alignItems: 'center', gap: 0.5, flexShrink: 0, whiteSpace: 'nowrap',
      px: 1, py: 0.25, borderRadius: 999,
      bgcolor: `${color}18`, border: '1px solid', borderColor: edge(color),
    }}>
      <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: color }} />
      <Typography sx={{ fontSize: '0.68rem', fontWeight: 700, color: theme => theme.palette.mode === 'light' ? TONE_TEXT_LIGHT[tone] : color }}>{label}</Typography>
    </Box>
  )
}

/** Payrolls refresh daily; 26h rather than 24 so a cron that slips an hour isn't amber. */
export function payrollStatus(updatedAt: string): Status {
  const ageH = (Date.now() - new Date(updatedAt).getTime()) / 3_600_000
  return ageH < 26 ? { tone: 'ok', label: 'Fresh' } : { tone: 'warn', label: 'Stale' }
}

// WPBL feed-mirror ingest health, consolidated here from the WPBL home header. Cron runs
// ~every 2 min near a game and every 6 hours away from one: green = fresh + clean, amber =
// stale (three missed runs near a game, one missed run away from one) or per-game errors on
// the last run, red = the last run failed outright.
// `nearGame` false is the only thing that relaxes it, the same rule the pager applies, so a
// failed read of the schedule leaves the chip strict rather than green on a dead job.
// `errors` is optional because `ingestStatus` reads only the count and the freshness, so the
// health tests build rows without it; the Health group renders it when the select supplies it.
interface WpblRunRow { ran_at: string; ok: boolean; mode: string | null; games: number; boxscores: number; error_count: number; errors?: string[] | null }
export function ingestStatus(run: WpblRunRow, nearGame?: boolean): Status {
  const maxAgeMs = nearGame === false ? INGEST_STALE_OFFSEASON_MS : 6 * 60_000
  const stale = Date.now() - new Date(run.ran_at).getTime() > maxAgeMs
  if (!run.ok) return { tone: 'bad', label: 'Failed' }
  if (run.error_count > 0) return { tone: 'warn', label: 'Errors' }
  return stale ? { tone: 'warn', label: 'Stale' } : { tone: 'ok', label: 'Fresh' }
}

// Nightly play-by-play validation health. The counts matter less than the freshness: the job
// deliberately never fails on findings (most are known and are not going anywhere), so the
// only thing that needs attention here is the run going missing.
//
// Stale at 26h rather than 24: the schedule is daily and GitHub's cron is best-effort, so a
// run that slips an hour under load is not worth an amber chip.
export interface WpblValidationRow { ran_at: string; ok: boolean; new_findings: number; total_findings: number }
export function validationStatus(run: WpblValidationRow): Status {
  const stale = Date.now() - new Date(run.ran_at).getTime() > 26 * 60 * 60_000
  if (!run.ok) return { tone: 'bad', label: 'Failed' }
  if (stale) return { tone: 'warn', label: 'Stale' }
  return run.new_findings > 0
    ? { tone: 'warn', label: `${run.new_findings} new` }
    : { tone: 'ok', label: 'Clean' }
}

// TrackMan publishing health. Unlike the two above this is not about OUR job failing: the
// watcher runs nightly and will keep reporting whatever it finds. It is about the LEAGUE,
// which published pitch tracking for two games of 2026, stopped, and published the other 38 at
// once on Dec 8-10, 2026.
//
// So "behind" is the normal state and is deliberately not red. Red would train the eye to
// ignore this row over the weeks it is expected to sit there. What earns attention is the
// good news: green when the feed has caught up with the schedule, which is the thing the
// Home teaser card used to be watching for before it hid itself permanently.
export interface WpblTrackingRow {
  last_tracked_game_date: string | null
  tracked_game_count: number
  last_final_game_date: string | null
  last_checked_at: string | null
  last_advanced_at: string | null
}
export function trackingStatus(row: WpblTrackingRow): Status {
  const lagDays = row.last_tracked_game_date && row.last_final_game_date
    ? Math.round((Date.parse(row.last_final_game_date + 'T00:00:00Z')
                - Date.parse(row.last_tracked_game_date + 'T00:00:00Z')) / 86_400_000)
    : null
  // Stale at 50h, not 26 like the nightly validator: this is a daily job whose findings do
  // not change for weeks, so one missed run is not worth flagging.
  const watcherStale = !row.last_checked_at || Date.now() - Date.parse(row.last_checked_at) > 50 * 60 * 60_000
  if (watcherStale) return { tone: 'warn', label: 'Watcher stale' }
  if (lagDays == null) return { tone: 'idle', label: 'No data' }
  return lagDays <= 0
    ? { tone: 'ok', label: 'Current' }
    : { tone: 'idle', label: `${lagDays}d behind` }
}

/** Kept as a component because a test renders it directly. */
export function WpblValidationChip({ run }: { run: WpblValidationRow }) {
  return <StatusPill {...validationStatus(run)} />
}

// A generic cron_heartbeats-backed job (the drift checker today; the push and recap senders
// next). Takes a PRESENT beat: a missing row is the caller's IDLE, exactly as the pipelines
// above do it. `maxAgeMs` null means the job's cadence is not predictable enough to call stale,
// so only an outright failure shows red (see HEARTBEAT_CHECKS in shared/adminHealth.js).
export function heartbeatStatus(beat: Heartbeat, check: HeartbeatCheck): Status {
  if (!beat.ok) return { tone: 'bad', label: 'Failed' }
  if (check.maxAgeMs != null && Date.now() - Date.parse(beat.ran_at) > check.maxAgeMs) {
    return { tone: 'warn', label: 'Stale' }
  }
  return { tone: 'ok', label: 'Fresh' }
}

// ─── Stat row ─────────────────────────────────────────────────────────────────

export function StatRow({ label, value, sub }: { label: React.ReactNode; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', py: 0.9 }}>
      <Box>
        <Typography sx={{ fontSize: '0.82rem', fontWeight: 600 }}>{label}</Typography>
        {sub && <Typography sx={{ fontSize: '0.68rem', color: 'text.disabled', mt: 0.1 }}>{sub}</Typography>}
      </Box>
      <Box sx={{ textAlign: 'right' }}>{value}</Box>
    </Box>
  )
}

// ─── Section header ───────────────────────────────────────────────────────────

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Box sx={{ mb: 2.5 }}>
      <Typography sx={{ fontSize: '0.65rem', fontWeight: 800, letterSpacing: typePx(1.2), textTransform: 'uppercase', color: 'text.disabled', mb: 1 }}>
        {title}
      </Typography>
      <Box sx={{ borderRadius: 2, border: '1px solid', borderColor: 'outline', overflow: 'hidden' }}>
        {children}
      </Box>
    </Box>
  )
}

// ─── Quick link button ────────────────────────────────────────────────────────

export function QuickLink({ label, href, emoji }: { label: string; href: string; emoji: string }) {
  return (
    <Box
      component="a" href={href} target="_blank" rel="noopener noreferrer"
      sx={{
        display: 'flex', alignItems: 'center', gap: 1.25,
        px: 1.5, py: 1.1, textDecoration: 'none',
        '&:hover': { bgcolor: 'action.hover' },
        '&:not(:last-child)': { borderBottom: '1px solid', borderColor: 'divider' },
      }}
    >
      <Typography sx={{ fontSize: '1rem', lineHeight: 1 }}>{emoji}</Typography>
      <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: 'text.primary' }}>{label}</Typography>
      <Typography sx={{ ml: 'auto', fontSize: '0.72rem', color: 'text.disabled' }}>↗</Typography>
    </Box>
  )
}

// ─── Test-notification section ──────────────────────────────────────────────
// Fires the send-test-push edge function, which pushes a test notification to
// the current user's own devices regardless of whether there are games today.

function TestNotificationSection() {
  const [subscribedHere, setSubscribedHere] = useState<boolean | null>(null)
  const [status, setStatus] = useState<'idle' | 'sending' | 'done' | 'error'>('idle')
  const [msg, setMsg]       = useState('')

  useEffect(() => {
    isSubscribed().then(setSubscribedHere).catch(() => setSubscribedHere(false))
  }, [])

  const sendTest = async () => {
    setStatus('sending'); setMsg('')
    const { data, error } = await supabase.functions.invoke('send-test-push')
    if (error) {
      let m = 'Send failed. Is the send-test-push function deployed with VAPID secrets set?'
      try {
        const body = await (error as { context?: Response }).context?.json?.()
        if (body?.error) m = body.error
      } catch { /* keep default */ }
      setMsg(m); setStatus('error')
      return
    }
    const sent = (data as { sent?: number })?.sent ?? 0
    const devices = (data as { devices?: number })?.devices ?? 0
    setMsg(sent > 0
      ? `Sent to ${sent}/${devices} device(s). Check your notifications.`
      : `No device accepted the push (0/${devices}). Your subscription may be stale. Toggle reminders off and back on in Settings.`)
    setStatus(sent > 0 ? 'done' : 'error')
  }

  return (
    <Section title="Notifications">
      <Box sx={{ p: 1.5 }}>
        <Button
          fullWidth variant="outlined"
          onClick={sendTest}
          disabled={status === 'sending'}
          sx={{ textTransform: 'none', fontWeight: 700 }}
        >
          {status === 'sending' ? 'Sending…' : '🔔 Send test notification to me'}
        </Button>
        {subscribedHere === false && status === 'idle' && (
          <Typography sx={{ fontSize: '0.68rem', color: 'text.disabled', mt: 0.75, lineHeight: 1.4 }}>
            This device isn’t subscribed. Turn on “Push on this device” in Settings, Notifications. The test still reaches every other subscribed device.
          </Typography>
        )}
        {msg && (
          <Typography sx={{
            fontSize: '0.72rem', mt: 0.75, lineHeight: 1.4,
            color: status === 'error' ? 'error.main' : 'success.main',
          }}>
            {msg}
          </Typography>
        )}
      </Box>
    </Section>
  )
}

// ─── Feedback section ─────────────────────────────────────────────────────────
// The owner's queue for footer "Send feedback" submissions. RLS scopes reads/edits
// to the owner (scripts/create_feedback.sql), so this only ever shows data to them.

function FeedbackRowItem({ row, busy, onToggleHandled, onDelete }: {
  row:             FeedbackRow
  busy:            boolean
  onToggleHandled: () => void
  onDelete:        () => void
}) {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const handled = row.handled_at != null

  return (
    <Box sx={{ px: 1.5, py: 1.1, opacity: handled ? 0.55 : 1 }}>
      {/* Message */}
      <Typography sx={{
        fontSize: '0.82rem', lineHeight: 1.4, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
        textDecoration: handled ? 'line-through' : 'none',
      }}>
        {row.message}
      </Typography>

      {/* Meta: when · where · who */}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.75, mt: 0.5 }}>
        <Typography sx={{ fontSize: '0.66rem', color: 'text.disabled', whiteSpace: 'nowrap' }}>
          {timeAgo(row.created_at)}
        </Typography>
        {row.path && (
          <Typography sx={{ fontSize: '0.66rem', color: 'text.disabled', fontFamily: 'monospace', wordBreak: 'break-all' }}>
            {row.path}
          </Typography>
        )}
        {row.email && (
          <Box
            component="a" href={`mailto:${row.email}?subject=${encodeURIComponent('Re: your feedback on sportydolphin.fun')}`}
            sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.3, fontSize: '0.66rem', color: 'primary.main', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}
          >
            <MailOutlined sx={{ fontSize: '0.8rem' }} />
            {row.email}
          </Box>
        )}
      </Box>

      {/* Actions */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.75 }}>
        <Button
          size="small" variant="text" disabled={busy}
          onClick={onToggleHandled}
          startIcon={handled ? <Undo sx={{ fontSize: '0.9rem' }} /> : <Check sx={{ fontSize: '0.9rem' }} />}
          sx={{ textTransform: 'none', fontSize: '0.7rem', fontWeight: 700, minWidth: 0, py: 0.2 }}
        >
          {handled ? 'Reopen' : 'Mark handled'}
        </Button>
        <Box sx={{ ml: 'auto' }}>
          {confirmDelete ? (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <Button size="small" variant="text" disabled={busy} onClick={onDelete}
                sx={{ textTransform: 'none', fontSize: '0.7rem', fontWeight: 800, color: 'error.main', minWidth: 0, py: 0.2 }}>
                Delete?
              </Button>
              <Button size="small" variant="text" onClick={() => setConfirmDelete(false)}
                sx={{ textTransform: 'none', fontSize: '0.7rem', color: 'text.disabled', minWidth: 0, py: 0.2 }}>
                Cancel
              </Button>
            </Box>
          ) : (
            <IconButton size="small" aria-label="Delete" disabled={busy} onClick={() => setConfirmDelete(true)} sx={{ color: 'text.disabled' }}>
              <DeleteOutlined sx={{ fontSize: '1rem' }} />
            </IconButton>
          )}
        </Box>
      </Box>
    </Box>
  )
}

function FeedbackModal({ open, onClose, onChanged }: {
  open:       boolean
  onClose:    () => void
  onChanged?: () => void   // fired after a mark/delete so the admin panel's count refreshes
}) {
  const [rows, setRows]       = useState<FeedbackRow[] | null>(null)
  const [busyId, setBusyId]   = useState<string | null>(null)
  const [showHandled, setShowHandled] = useState(false)

  useEffect(() => {
    if (!open) return
    setRows(null)
    setShowHandled(false)
    fetchFeedback().then(setRows).catch(() => setRows([]))
  }, [open])

  const toggleHandled = async (row: FeedbackRow) => {
    const next = row.handled_at == null
    setBusyId(row.id)
    const ok = await setFeedbackHandled(row.id, next)
    if (ok) {
      setRows(prev => prev?.map(r => r.id === row.id ? { ...r, handled_at: next ? new Date().toISOString() : null } : r) ?? null)
      onChanged?.()
    }
    setBusyId(null)
  }

  const remove = async (row: FeedbackRow) => {
    setBusyId(row.id)
    const ok = await deleteFeedback(row.id)
    if (ok) { setRows(prev => prev?.filter(r => r.id !== row.id) ?? null); onChanged?.() }
    setBusyId(null)
  }

  const openCount    = rows?.filter(r => r.handled_at == null).length ?? 0
  const visible      = (rows ?? []).filter(r => showHandled || r.handled_at == null)
  const handledCount = (rows?.length ?? 0) - openCount

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth
      slotProps={{ paper: { sx: { borderRadius: 3 } } }}>

      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pb: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography sx={{ fontSize: '1rem', fontWeight: 800 }}>📮 Feedback</Typography>
          {rows && openCount > 0 && (
            <Box sx={{ px: 1, py: 0.2, borderRadius: 999, bgcolor: 'primary.main' }}>
              <Typography sx={{ fontSize: '0.6rem', fontWeight: 800, color: '#fff', letterSpacing: typePx(0.5) }}>
                {openCount} NEW
              </Typography>
            </Box>
          )}
        </Box>
        <IconButton size="small" aria-label="Close" onClick={onClose} sx={{ color: 'text.secondary' }}>
          <Close sx={{ fontSize: '1.1rem' }} />
        </IconButton>
      </DialogTitle>

      <Divider />

      <DialogContent sx={{ p: 0 }}>
        {rows === null ? (
          <Box sx={{ textAlign: 'center', py: 5 }}>
            <CircularProgress size={24} />
          </Box>
        ) : rows.length === 0 ? (
          <Box sx={{ px: 2, py: 3, textAlign: 'center' }}>
            <Typography sx={{ fontSize: '0.85rem', color: 'text.disabled' }}>
              No feedback yet.
            </Typography>
          </Box>
        ) : (
          <>
            {visible.length === 0 ? (
              <Box sx={{ px: 2, py: 3, textAlign: 'center' }}>
                <Typography sx={{ fontSize: '0.85rem', color: 'text.disabled' }}>
                  Nothing new.
                </Typography>
              </Box>
            ) : visible.map((r, i) => (
              <React.Fragment key={r.id}>
                {i > 0 && <Divider />}
                <FeedbackRowItem
                  row={r}
                  busy={busyId === r.id}
                  onToggleHandled={() => toggleHandled(r)}
                  onDelete={() => remove(r)}
                />
              </React.Fragment>
            ))}
            {handledCount > 0 && (
              <Box sx={{ borderTop: '1px solid', borderColor: 'divider' }}>
                <Button fullWidth size="small" variant="text" onClick={() => setShowHandled(s => !s)}
                  sx={{ textTransform: 'none', fontSize: '0.72rem', color: 'text.disabled', py: 0.8 }}>
                  {showHandled ? 'Hide handled' : `Show handled (${handledCount})`}
                </Button>
              </Box>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

// ─── Users section ────────────────────────────────────────────────────────────
// The roster lives in AdminUsers.tsx: it is two layouts, a sort, a filter set and a role
// menu, and folding that back in here would put a third of this file inside one modal.

// ─── Pipeline health ──────────────────────────────────────────────────────────
//
// The four background jobs whose state the owner has to be able to see: the WPBL feed
// mirror, the league's TrackMan publishing, the nightly scoring check, and MLB payrolls.
//
// These used to be four one-row Sections buried under seven analytics cards, which put the
// only urgent thing on the page furthest from the top. They are one card now, and
// `HealthStrip` puts the same four states in the header so a dead pipeline is visible from
// whichever group is open.

export interface OpsHealth {
  payroll:     PayrollRow | null
  ingest:      WpblRunRow | null
  /** Whether a game is close enough for the two-minute cadence. Undefined until read, or if the read failed. */
  nearGame?:   boolean
  validation:  WpblValidationRow | null
  tracking:    WpblTrackingRow | null
  predictions: number | null
  /** One row per generic heartbeat-backed job (cron_heartbeats), keyed by `job`. */
  heartbeats:  Heartbeat[]
  loading:     boolean
  /** Re-read every table. Wired to the page's refresh button, which used to reload the
      analytics half and silently leave the pipeline states as they were. */
  reload:      () => void
}

/**
 * One read of every operational table, shared by the header strip and the Health group.
 *
 * Lifted out of the old panel component so the strip can render without the group it
 * summarizes being mounted: the whole point is that it shows on the Audience tab too.
 */
export function useOpsHealth(): OpsHealth {
  const [state, setState] = useState<Omit<OpsHealth, 'loading' | 'reload'>>({
    payroll: null, ingest: null, validation: null, tracking: null, predictions: null, heartbeats: [],
  })
  const [loading, setLoading] = useState(true)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    let live = true
    const window = nearGameWindow(Date.now())
    Promise.all([
      // Most-recent payroll update per season
      supabase.from('team_payrolls')
        .select('season, updated_at')
        .order('updated_at', { ascending: false })
        .limit(1),

      // Total prediction count
      supabase.from('game_predictions')
        .select('*', { count: 'exact', head: true }),

      // Most-recent WPBL feed-mirror ingest run (health/freshness). `errors` too, not just the
      // count: an amber "N errors" chip the owner then has to open the SQL editor to explain is
      // the exact round trip this page exists to remove, and the postseason "unmapped team" trap
      // is the one that logs ok:true and is only ever visible here.
      supabase.from('wpbl_ingest_runs')
        .select('ran_at, ok, mode, games, boxscores, error_count, errors')
        .order('ran_at', { ascending: false })
        .limit(1),

      // Most-recent play-by-play validation pass
      supabase.from('wpbl_pbp_validation_runs')
        .select('ran_at, ok, new_findings, total_findings')
        .order('ran_at', { ascending: false })
        .limit(1),

      // How far the league's TrackMan publishing has got. A single row, written nightly by
      // scripts/watch-wpbl-tracking.mjs; empty until that job has run once.
      supabase.from('wpbl_tracking_watch')
        .select('last_tracked_game_date, tracked_game_count, last_final_game_date, last_checked_at, last_advanced_at')
        .limit(1),

      // The generic per-job heartbeats (drift checker today; more to come). One row per job.
      supabase.from('cron_heartbeats').select('job, ran_at, ok, detail'),

      // Which cadence the ingest is on, so its chip judges it against the right one.
      supabase.from('wpbl_games')
        .select('id', { count: 'exact', head: true })
        .gte('game_date', window.from)
        .lte('game_date', window.to),
    ]).then(([pr, pc, wp, wv, wt, hb, ng]) => {
      if (!live) return
      setState({
        payroll:     (((pr.data ?? [])[0]) ?? null) as PayrollRow | null,
        predictions: pc.count ?? 0,
        ingest:      (((wp.data ?? [])[0]) ?? null) as WpblRunRow | null,
        nearGame:    ng.error ? undefined : (ng.count ?? 0) > 0,
        validation:  (((wv.data ?? [])[0]) ?? null) as WpblValidationRow | null,
        tracking:    (((wt.data ?? [])[0]) ?? null) as WpblTrackingRow | null,
        heartbeats:  ((hb.data ?? []) as Heartbeat[]),
      })
    }).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [nonce])

  return { ...state, loading, reload: React.useCallback(() => setNonce(n => n + 1), []) }
}

/**
 * Every pipeline's state as one row, in the order they matter.
 *
 * A pipeline with no row yet is 'idle' and never 'ok': "not yet run" and "ran and was fine"
 * are different answers, and collapsing them is how a job that never started reads green.
 */
const IDLE: Status = { tone: 'idle', label: 'Not yet run' }

export function healthStatuses(h: OpsHealth): Array<Status & { key: string; name: string }> {
  const beats = new Map(h.heartbeats.map(b => [b.job, b]))
  return [
    { key: 'ingest',   name: 'Ingest',   ...(h.ingest     ? ingestStatus(h.ingest, h.nearGame)  : IDLE) },
    { key: 'trackman', name: 'TrackMan', ...(h.tracking   ? trackingStatus(h.tracking)          : IDLE) },
    { key: 'scoring',  name: 'Scoring',  ...(h.validation ? validationStatus(h.validation)      : IDLE) },
    { key: 'payrolls', name: 'Payrolls', ...(h.payroll    ? payrollStatus(h.payroll.updated_at) : IDLE) },
    // The generic heartbeat jobs (drift checker today), so a silent death shows in the strip too.
    ...HEARTBEAT_CHECKS.map(c => {
      const b = beats.get(c.job)
      return { key: c.job, name: c.label, ...(b ? heartbeatStatus(b, c) : IDLE) }
    }),
  ]
}

/** The pipelines that need a look, and how many of the rest are fine or have not run yet. */
export function healthSummary(h: OpsHealth) {
  const all = healthStatuses(h)
  const problems = all.filter(s => s.tone === 'warn' || s.tone === 'bad')
  const idle = all.filter(s => s.tone === 'idle').length
  return { problems, idle, ok: all.length - problems.length - idle, worst: problems.some(s => s.tone === 'bad') ? 'bad' as const : problems.length ? 'warn' as const : 'ok' as const }
}

/**
 * Pipeline health in one line, above whichever group is open.
 *
 * Above every group so a dead pipeline never waits on a scroll to be noticed. It names only what
 * needs a look and counts the rest: eighteen name-and-pill pairs took half of a phone's first
 * screen to say "fine" sixteen times (Nov 12, 2026). Clicking it opens the Health group.
 */
export function HealthStrip({ health, onOpen }: { health: OpsHealth; onOpen: () => void }) {
  const s = health.loading ? null : healthSummary(health)
  const counts = s ? [s.ok ? `${s.ok} fresh` : '', s.idle ? `${s.idle} not run yet` : ''].filter(Boolean).join(' · ') : ''
  return (
    <Box
      component="button" type="button" onClick={onOpen}
      aria-label={s?.problems.length ? `Pipelines: ${s.problems.map(p => `${p.name} ${p.label}`).join(', ')}. Open Health` : 'Pipelines: all fine. Open Health'}
      sx={{
        all: 'unset', boxSizing: 'border-box', width: '100%', cursor: 'pointer',
        display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 1, rowGap: 0.75,
        minHeight: 42, px: 1.25, py: 0.75, mb: 2, borderRadius: 2,
        border: '1px solid', borderColor: 'outline', bgcolor: 'background.paper',
        '&:hover': { bgcolor: 'action.hover' },
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
      }}
    >
      <Typography sx={{ fontSize: '0.72rem', fontWeight: 800, color: 'text.secondary', letterSpacing: typePx(0.6), textTransform: 'uppercase' }}>
        Pipelines
      </Typography>
      {s && (s.problems.length === 0
        ? <StatusPill tone="ok" label="All fine" />
        : s.problems.map(st => (
          <Box key={st.key} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
            <Typography sx={{ fontSize: '0.72rem', fontWeight: 700 }}>{st.name}</Typography>
            <StatusPill tone={st.tone} label={st.label} />
          </Box>
        )))}
      <Typography sx={{ ml: 'auto', fontSize: '0.7rem', color: 'text.secondary', display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
        {counts}
        <Box component="span" aria-hidden sx={{ fontSize: '0.9rem', lineHeight: 1 }}>›</Box>
      </Typography>
    </Box>
  )
}

/**
 * The Health group: one card, one row per pipeline, with when it last ran and what it found.
 *
 * Problems first, healthy jobs folded. Replaced four separate Sections that spent four headers and four borders on four single
 * lines, in an order that put the every-two-minutes job below the once-a-day ones.
 */
export function HealthGroup({ health, children }: { health: OpsHealth; children?: React.ReactNode }) {
  const { payroll, ingest, nearGame, validation, tracking, heartbeats, loading } = health
  const [showFine, setShowFine] = useState(false)
  if (loading) {
    return (
      <Section title="Pipelines">
        <Box sx={{ textAlign: 'center', py: 4 }}><CircularProgress size={24} /></Box>
      </Section>
    )
  }
  const rows: Array<{ label: string; status: Status; sub: React.ReactNode }> = [
    // The feed mirror runs every two minutes, so it leads. When the last run logged errors, the
    // messages themselves go here, not just the count: a run that reports ok:true while pushing
    // "unmapped team" into its errors array is the one failure mode this table exists to catch.
    { label: 'WPBL ingest', status: ingest ? ingestStatus(ingest, nearGame) : IDLE, sub: ingest ? (
      <>
        {`${ingest.mode ?? '—'} · ${ingest.games} games, ${ingest.boxscores} boxscores · ${timeAgoMin(ingest.ran_at)}${ingest.error_count > 0 ? ` · ${ingest.error_count} error(s)` : ''}`}
        {ingest.errors && ingest.errors.length > 0 && (
          <Box component="span" sx={{ display: 'block', mt: 0.3, color: 'warning.main', fontSize: '0.66rem', wordBreak: 'break-word' }}>
            {ingest.errors.slice(0, 4).join(' · ')}
            {ingest.errors.length > 4 ? ` · +${ingest.errors.length - 4} more` : ''}
          </Box>
        )}
      </>
    ) : 'No ingest runs logged yet.' },
    // Not our job failing: this one watches for the LEAGUE's radar publishing to resume.
    { label: 'TrackMan publishing', status: tracking ? trackingStatus(tracking) : IDLE, sub: tracking?.last_tracked_game_date
              ? `Through ${tracking.last_tracked_game_date} · ${tracking.tracked_game_count} game${tracking.tracked_game_count === 1 ? '' : 's'} · checked ${timeAgoMin(tracking.last_checked_at ?? '')}`
              : tracking
                ? 'The league has published none of it yet.'
                : 'Nightly at 08:30 UTC. Nothing recorded yet.' },
    // Stale is the state that matters here; findings are expected and mostly known.
    { label: 'Scoring check', status: validation ? validationStatus(validation) : IDLE, sub: validation
              ? `${validation.total_findings} open · ${timeAgoMin(validation.ran_at)}`
              : 'Nightly at 08:00 UTC. Nothing recorded yet.' },
    { label: 'MLB payrolls', status: payroll ? payrollStatus(payroll.updated_at) : IDLE, sub: payroll
              ? `${payroll.season} season · updated ${timeAgo(payroll.updated_at)}`
              : 'No payroll data. Run npm run payrolls' },
    // The crons that write cron_heartbeats. A job with no row yet reads "Not yet run", not green.
    ...HEARTBEAT_CHECKS.map(c => {
      const b = heartbeats.find(x => x.job === c.job)
      return {
        label: c.label,
        status: b ? heartbeatStatus(b, c) : IDLE,
        sub: b ? `${b.detail ?? '—'} · ${timeAgoMin(b.ran_at)}` : 'Nothing recorded yet.',
      }
    }),
  ]
  // What needs a look first, then what has never run, then the rest behind one press: nineteen rows
  // in a fixed order put the one amber pill wherever its job happened to sit (Dec 22, 2026).
  const problems = rows.filter(r => r.status.tone === 'bad' || r.status.tone === 'warn')
    .sort((a, b) => Number(b.status.tone === 'bad') - Number(a.status.tone === 'bad'))
  const idle = rows.filter(r => r.status.tone === 'idle')
  const fine = rows.filter(r => r.status.tone === 'ok')
  const draw = (list: typeof rows) => list.map(r => <StatRow key={r.label} label={r.label} sub={r.sub} value={<StatusPill {...r.status} />} />)
  return (
    <>
      <Section title="Needs attention">
        <Box sx={{ px: 1.5 }}>
          {problems.length ? draw(problems) : <Typography sx={{ fontSize: '0.82rem', color: 'text.secondary', py: 1.1 }}>Nothing</Typography>}
        </Box>
      </Section>
      <Section title="Pipelines">
        <Box sx={{ px: 1.5 }}>
          {draw(idle)}
          {fine.length > 0 && (
            <Box {...pressable(() => setShowFine(v => !v))} aria-expanded={showFine} sx={{
              py: 1.1, fontSize: '0.82rem', fontWeight: 700, color: 'primary.main', cursor: 'pointer',
              '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
            }}>
              {showFine ? 'Hide' : 'Show'} {fine.length} running normally
            </Box>
          )}
          {showFine && draw(fine)}
        </Box>
      </Section>

      {children}

      <Section title="Quick Links">
        <QuickLink emoji="🔄" label="GitHub Actions: run workflows" href="https://github.com/sportydolphin/fun/actions" />
        <QuickLink emoji="☁️" label="Cloudflare Pages: deploys" href="https://dash.cloudflare.com/ffbac30453d122b1e45cbd885857b100/pages/view/fun" />
        <QuickLink emoji="🗄️" label="Supabase Dashboard" href="https://supabase.com/dashboard" />
        <QuickLink emoji="📦" label="GitHub Repository" href="https://github.com/sportydolphin/fun" />
      </Section>
    </>
  )
}

// ─── Tools ────────────────────────────────────────────────────────────────────

/** A row that opens a drill-down modal. Feedback and Users had a copy each. */
function DrillRow({ emoji, label, badge, onClick }: {
  emoji: string; label: string; badge?: React.ReactNode; onClick: () => void
}) {
  return (
    <Box
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick() } }}
      sx={{
        display: 'flex', alignItems: 'center', gap: 1.25, px: 1.5, py: 1.1,
        cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' },
      }}
    >
      <Typography sx={{ fontSize: '1rem', lineHeight: 1 }}>{emoji}</Typography>
      <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: 'text.primary' }}>{label}</Typography>
      <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1 }}>
        {badge}
        <Typography sx={{ fontSize: '0.9rem', color: 'text.disabled' }}>›</Typography>
      </Box>
    </Box>
  )
}

/** Feedback not yet handled, for the Today card. Null until read. The owner's select policy is
 *  what lets this count every row rather than the reader's own. */
export function useOpenFeedback(): number | null {
  const [n, setN] = useState<number | null>(null)
  useEffect(() => {
    let live = true
    Promise.resolve(supabase.from('feedback').select('*', { count: 'exact', head: true }).is('handled_at', null))
      .then(({ count }) => { if (live) setN(count ?? 0) })
      .catch(() => {})
    return () => { live = false }
  }, [])
  return n
}

// The things the owner *does*: fire a test push, work the feedback queue, manage users. This began as a maxWidth="xs" dialog off the account menu, then
// became the whole operational half of one long page; the freshness reads moved to
// HealthGroup above, so what is left here is only the actions. Feedback and Users stay
// modals: they are drill-downs opened FROM the page, not competing with it.
export function AdminTools() {
  const [userCount, setUserCount] = useState<number | null>(null)
  const [usersOpen, setUsersOpen] = useState(false)
  const [awardsOpen, setAwardsOpen] = useState(false)
  const [feedbackNew, setFeedbackNew]   = useState<number | null>(null)
  const [feedbackOpen, setFeedbackOpen] = useState(false)

  // Summary counts for the clickable rows. Split out so each modal can refresh just its own
  // count after an action, without re-running the whole panel load.
  const loadFeedbackCount = React.useCallback(() => {
    supabase.from('feedback')
      .select('*', { count: 'exact', head: true })
      .is('handled_at', null)
      .then(({ count }) => setFeedbackNew(count ?? 0))
  }, [])

  // Active (non-deactivated) users. Filters out is_deleted, falling back to a plain count if
  // that column isn't migrated yet.
  const loadUserCount = React.useCallback(async () => {
    const r = await supabase.from('usernames')
      .select('*', { count: 'exact', head: true })
      .eq('is_deleted', false)
    if (r.error) {
      const all = await supabase.from('usernames').select('*', { count: 'exact', head: true })
      setUserCount(all.count ?? 0)
    } else {
      setUserCount(r.count ?? 0)
    }
  }, [])

  useEffect(() => {
    loadFeedbackCount()
    loadUserCount()
  }, [loadFeedbackCount, loadUserCount])

  return (
    <>
      <Box>
        <Section title="Queues">
          <DrillRow
            emoji="📮"
            label="View feedback"
            onClick={() => setFeedbackOpen(true)}
            badge={feedbackNew != null && feedbackNew > 0 ? (
              <Box sx={{ px: 1, py: 0.2, borderRadius: 999, bgcolor: 'primary.main' }}>
                <Typography sx={{ fontSize: '0.6rem', fontWeight: 800, color: '#fff', letterSpacing: typePx(0.5) }}>
                  {feedbackNew} NEW
                </Typography>
              </Box>
            ) : undefined}
          />
          <Box sx={{ height: '1px', bgcolor: 'divider' }} />
          {/* The ballot from the other side: every category including the ones nobody is being
              asked, people rather than answers, and how far down the sheet they got. The
              reader-facing tally cannot say any of that. See AdminAwards.tsx. */}
          <DrillRow
            emoji="🗳️"
            label="Fan awards"
            onClick={() => setAwardsOpen(true)}
          />
          <Box sx={{ height: '1px', bgcolor: 'divider' }} />
          <DrillRow
            emoji="👥"
            label="Manage users"
            onClick={() => setUsersOpen(true)}
            badge={userCount != null ? (
              <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: 'text.secondary' }}>
                {userCount}
              </Typography>
            ) : undefined}
          />
        </Section>

        <TestNotificationSection />

      </Box>

      <FeedbackModal
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        onChanged={loadFeedbackCount}
      />

      <AwardsPanel open={awardsOpen} onClose={() => setAwardsOpen(false)} />

      <UsersPanel
        open={usersOpen}
        onClose={() => setUsersOpen(false)}
        onChanged={loadUserCount}
      />
    </>
  )
}
