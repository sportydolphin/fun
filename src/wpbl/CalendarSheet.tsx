// Subscribing to a schedule: the button, and the sheet that offers the calendar apps. On Scores and on
// a team's full schedule. The addresses are calendarLinks (calendarFeed.ts), served by
// functions/api/calendar, so nothing here answers in `npm run dev`.
import { useState, type ReactNode } from 'react'
import { Box, Typography } from '@mui/material'
import { Apple, CalendarMonthOutlined, Check, ErrorOutlined, Google, Link as LinkIcon, Microsoft } from '@mui/icons-material'
import { ModalShell, TYPE_SCALE, ICON_SIZE, INNER_BORDER, FOCUS_RING, TAPPABLE, pressable } from './ui'
import { HeaderChipLabel, HEADER_ICON_SX, headerChipSx } from '../ui/headerBar'
import { filterChipSx } from '../ui/filterChipBase'
import { copyLabel, useCopyLink } from '../ui/CopyLinkButton'
import { FilterSelect } from '../ui/FilterChip'
import { InfoDot } from '../ui/InfoDot'
import { track, EVENTS } from '../lib/analytics'
import { calendarLinks } from './calendarFeed'
import { calendarDevice } from './calendarDevice'
import type { WpblGame, WpblTeam } from './types'

const ROW_SX = {
  display: 'flex', alignItems: 'center', gap: 1.25, width: '100%', minHeight: 48, px: 1,
  color: 'text.primary', textDecoration: 'none',
  '&:not(:last-child)': { borderBottom: '1px solid', borderColor: INNER_BORDER },
} as const
const LINK_ROW_SX = { ...TAPPABLE, ...FOCUS_RING, ...ROW_SX, cursor: 'pointer' } as const
const APP_ICON_SX = { fontSize: ICON_SIZE.md, flexShrink: 0, color: 'text.secondary' } as const
const NAME_SX = { flex: 1, fontSize: TYPE_SCALE.title, fontWeight: 700 } as const

interface Props {
  teams: readonly WpblTeam[]
  /** The whole schedule, to say when next season's has not come out. */
  games: readonly WpblGame[]
  /** The team the sheet opens on; null is the league. */
  teamId: string | null
  from: 'scores' | 'team'
}

export default function CalendarButton(props: Props) {
  const [open, setOpen] = useState(false)
  // Drawn as what it sits among: Scores' filter chips, or a sheet header's controls.
  const icon = <CalendarMonthOutlined aria-hidden sx={HEADER_ICON_SX} />
  return (
    <>
      <Box {...pressable(() => setOpen(true))} aria-haspopup="dialog" aria-label="Subscribe to the schedule"
        sx={props.from === 'scores' ? { ...filterChipSx(false), gap: 0.5 } : { ...headerChipSx, ...FOCUS_RING }}>
        {props.from === 'scores' ? <>{icon}Calendar</> : <HeaderChipLabel icon={icon}>Calendar</HeaderChipLabel>}
      </Box>
      {open && <CalendarSheet {...props} onClose={() => setOpen(false)} />}
    </>
  )
}

function CalendarSheet({ teams, games, teamId, from, onClose }: Props & { onClose: () => void }) {
  const [picked, setPicked] = useState(teamId ?? 'all')
  const [device] = useState(calendarDevice)
  const links = calendarLinks(picked === 'all' ? null : picked)
  const count = (app: string) => track(EVENTS.WPBL_CALENDAR_SUBSCRIBE, { app, team: picked, from })
  const { state, copy } = useCopyLink(links.https, () => count('link'))
  // Only what works here. A webcal: link does nothing where no app takes it (Android, most Windows).
  // Google and Outlook add a calendar by its address on a computer, not in their phone apps, so a
  // phone sends itself their link instead (SendRow).
  const phone = device === 'ios' || device === 'android'
  const web = [
    { key: 'google', label: 'Google Calendar', href: links.google, icon: <Google aria-hidden sx={APP_ICON_SX} /> },
    { key: 'outlook', label: 'Outlook', href: links.outlook, icon: <Microsoft aria-hidden sx={APP_ICON_SX} /> },
  ]
  const apps: { key: string; label: string; href: string; icon: ReactNode }[] = [
    ...(device === 'ios' || device === 'mac' ? [{ key: 'apple', label: 'Apple Calendar', href: links.webcal, icon: <Apple aria-hidden sx={APP_ICON_SX} /> }] : []),
    ...(phone ? [] : web),
  ]
  const last = games.reduce((d, g) => (g.game_date > d ? g.game_date : d), '')
  const nextSeason = last && games.every(g => g.status === 'final') ? Number(last.slice(0, 4)) + 1 : null
  return (
    <ModalShell eyebrow="Subscribe to schedule" onClose={onClose} maxWidth={400} zIndex={1700} sheet>
      <Box sx={{ px: 2, pt: 1.5, pb: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
          <FilterSelect ariaLabel="Team" value={picked} active={picked !== 'all'} fitChoice
            options={[{ value: 'all', label: 'All teams' }, ...teams.map(t => ({ value: t.id, label: t.city }))]}
            onChange={setPicked} />
          <InfoDot label="About the calendar"
            text="A subscription: games are added and moved in your calendar as the schedule changes. How often it updates is up to the calendar app, up to a day in Google Calendar." />
          {nextSeason && (
            <Typography sx={{ ml: 'auto', fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>{nextSeason} games: not announced</Typography>
          )}
        </Box>
        {apps.map(a => (
          <Box key={a.key} component="a" href={a.href} onClick={() => count(a.key)}
            {...(a.href.startsWith('https:') ? { target: '_blank', rel: 'noopener' } : {})} sx={LINK_ROW_SX}>
            {a.icon}
            <Typography sx={NAME_SX}>{a.label}</Typography>
          </Box>
        ))}
        {phone && web.map(a => (
          <SendRow key={a.key} label={a.label} url={a.href} icon={a.icon} onSent={() => count(`${a.key}_sent`)} />
        ))}
        <Box {...pressable(copy)} sx={{ ...LINK_ROW_SX, color: state === 'copied' ? 'var(--wpbl-accent-fg)' : state === 'failed' ? 'error.main' : 'text.primary' }}>
          {state === 'copied' ? <Check aria-hidden sx={{ fontSize: ICON_SIZE.md }} />
            : state === 'failed' ? <ErrorOutlined aria-hidden sx={{ fontSize: ICON_SIZE.md }} />
            : <LinkIcon aria-hidden sx={APP_ICON_SX} />}
          <Typography aria-live="polite" sx={NAME_SX}>{copyLabel(state)}</Typography>
        </Box>
      </Box>
    </ModalShell>
  )
}

/** A phone's row for an app that only subscribes on a computer: the share menu, holding that app's own
 *  "add this calendar" link. Never the .ics address, which a computer downloads as a file, a copy that
 *  never updates. Copies the link where the browser has no share menu. */
function SendRow({ label, url, icon, onSent }: { label: string; url: string; icon: ReactNode; onSent: () => void }) {
  const { state, copy } = useCopyLink(url, onSent)
  const send = () => {
    if (typeof navigator.share !== 'function') { copy(); return }
    // A dismissed menu rejects with AbortError: the reader changing their mind. Any other refusal copies.
    navigator.share({ title: `WPBL schedule: ${label}`, url }).then(onSent, (e: unknown) => {
      if ((e as Error | undefined)?.name !== 'AbortError') copy()
    })
  }
  return (
    <Box {...pressable(send)} sx={LINK_ROW_SX}>
      {icon}
      <Typography sx={NAME_SX}>{label}</Typography>
      <Typography aria-live="polite" sx={{ fontSize: TYPE_SCALE.meta, color: state === 'failed' ? 'error.main' : 'text.secondary' }}>
        {state === 'idle' ? 'Send to computer' : copyLabel(state)}
      </Typography>
    </Box>
  )
}
