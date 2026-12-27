import { useEffect, useState } from 'react'
import { Box, Typography } from '@mui/material'
import { NotificationsActiveOutlined, NotificationsNoneOutlined } from '@mui/icons-material'
import { useAuth } from '../AuthContext'
import { filterChipSx } from '../ui/filterChipBase'
import { ICON_SIZE, TYPE_SCALE } from './ui'
import { getCachedDraftPref, fetchDraftPref, setDraftPref } from './reminders'
import { pushSupported } from '../lib/push'
import { track, EVENTS } from '../lib/analytics'

/**
 * One push when the draft starts (user_preferences.notify_wpbl_draft), the switch Settings calls
 * "Draft start". A button of its own because the Roster moves switch also brings every re-signing
 * and trade. Signed out it opens sign-in: a push subscription belongs to an account.
 */
export function DraftStartAlert({ source = 'draft', label = 'Notify me when it starts' }: {
  /** Which page it was pressed on, for the event. */
  source?: 'draft' | 'home' | 'rosters'
  /** Away from the draft page "it" has nothing to point at. */
  label?: string
}) {
  const { user, openAuthDialog } = useAuth()
  const [on, setOn] = useState(() => (user ? getCachedDraftPref() : false))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setError(null)
    if (!user) { setOn(false); return }
    setOn(getCachedDraftPref())
    let cancelled = false
    fetchDraftPref(user.id).then(pref => { if (!cancelled && pref !== null) setOn(pref) })
    return () => { cancelled = true }
    // Keyed on the account, not the object, which Supabase replaces on every token refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  const press = async () => {
    if (busy) return
    // Before sign-in, or a reader would make an account to be told their browser cannot.
    if (!on && !pushSupported()) { setError('Notifications aren’t supported on this browser.'); return }
    if (!user) { openAuthDialog('signin'); return }
    const next = !on
    setBusy(true); setError(null)
    const failed = await setDraftPref(user.id, next)
    setBusy(false)
    if (failed) { setError(failed); return }
    setOn(next)
    track(next ? EVENTS.WPBL_DRAFT_ALERT_ON : EVENTS.WPBL_DRAFT_ALERT_OFF, { source }, user.id)
  }

  const Icon = on ? NotificationsActiveOutlined : NotificationsNoneOutlined
  return (
    <Box>
      <Box component="button" type="button" aria-pressed={on} aria-disabled={busy} onClick={() => void press()}
        sx={{ ...filterChipSx(on), display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
        <Icon aria-hidden sx={{ fontSize: ICON_SIZE.sm }} />
        {label}
      </Box>
      {error && <Typography role="alert" sx={{ mt: 0.75, color: 'error.main', fontSize: TYPE_SCALE.meta }}>{error}</Typography>}
    </Box>
  )
}
