import { useCallback, useEffect, useMemo, useState } from 'react'
import { Box, Button, FormControlLabel, MenuItem, Switch, TextField, Typography } from '@mui/material'
import { TYPE_SCALE } from './ui/card'
import { rowStripe } from './ui/tableRows'
import { fetchScoutAccess, saveScoutMatcher, saveScoutMember, type ScoutLogRow, type ScoutMember } from './scouting/api'
import { deviceOf } from './scouting/device'
import { InfoDot } from './ui/InfoDot'

// /admin → Scouting: who may open /scouting, and every read anyone made of it (docs/SCOUTING_HUB.md).
// "New" marks the first time a reader came from that country on that browser: a member on a new
// device, or a password someone else is using, shows up there first. Refused reads are the ones to
// look at: a signed-in account that is not a member, or a call with no account at all.

const RANGES = [7, 30, 90, 365]

const cell = {
  px: 1, py: 0.6, fontSize: TYPE_SCALE.meta, textAlign: 'left', whiteSpace: 'nowrap',
  borderBottom: '1px solid', borderColor: 'outline',
} as const
const head = { ...cell, fontWeight: 700, color: 'text.secondary' } as const

const when = (iso: string | null) => (iso
  ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  : '—')

function Heading({ children }: { children: React.ReactNode }) {
  return <Typography component="h2" sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 800, mt: 3, mb: 1 }}>{children}</Typography>
}

export default function AdminScouting() {
  const [days, setDays] = useState(30)
  const [members, setMembers] = useState<ScoutMember[] | null>(null)
  const [log, setLog] = useState<ScoutLogRow[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [onlyFlags, setOnlyFlags] = useState(false)

  const load = useCallback(async () => {
    try {
      const d = await fetchScoutAccess(days)
      setMembers(d.members)
      setLog(d.log)
      setErr(null)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }, [days])
  useEffect(() => { void load() }, [load])

  const save = async (e: string, n: string, active: boolean) => {
    try {
      await saveScoutMember(e, n, active)
      await load()
      return true
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x))
      return false
    }
  }
  const setMatcher = async (e: string, on: boolean) => {
    try {
      await saveScoutMatcher(e, on)
      await load()
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x))
    }
  }
  const add = async () => {
    if (await save(email, name, true)) { setEmail(''); setName('') }
  }

  const rows = useMemo(() => (onlyFlags ? log.filter(r => !r.allowed || r.first_seen) : log), [log, onlyFlags])
  const refused = log.filter(r => !r.allowed).length

  return (
    <Box sx={{ maxWidth: 1180 }}>
      {err && <Typography sx={{ color: 'error.main', fontSize: TYPE_SCALE.body, mb: 1 }}>{err}</Typography>}

      <Heading>Members <InfoDot label="Members" text="A member signs up on the site with this email, or with Google on it, and confirms it. Access ends at their next read when the switch is off. Matcher: answers the Matches questions on /scouting, which join a Japanese player to one the hub already holds. Needs access too." /></Heading>
      <Box sx={{ border: '1px solid', borderColor: 'outline', borderRadius: 2, overflowX: 'auto', bgcolor: 'background.paper' }}>
        <Box component="table" sx={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead><tr>
            {['Name', 'Email', 'Account', 'Last read', `Reads (${days}d)`, 'Access', 'Matcher'].map(h => <Box key={h} component="th" sx={head}>{h}</Box>)}
          </tr></thead>
          <tbody>
            {(members ?? []).map((m, i) => (
              <Box component="tr" key={m.email} sx={rowStripe(i)}>
                <Box component="td" sx={cell}>{m.name}</Box>
                <Box component="td" sx={cell}>{m.email}</Box>
                <Box component="td" sx={cell}>{m.has_account ? 'Yes' : 'Not yet'}</Box>
                <Box component="td" sx={cell}>{when(m.last_seen)}</Box>
                <Box component="td" sx={cell}>{m.reads}</Box>
                <Box component="td" sx={{ ...cell, py: 0 }}>
                  <Switch size="small" checked={m.active} onChange={e => void save(m.email, m.name, e.target.checked)}
                    slotProps={{ input: { 'aria-label': `${m.active ? 'Remove' : 'Restore'} access for ${m.name}` } }} />
                </Box>
                <Box component="td" sx={{ ...cell, py: 0 }}>
                  <Switch size="small" checked={m.can_match} onChange={e => void setMatcher(m.email, e.target.checked)}
                    slotProps={{ input: { 'aria-label': `Matcher for ${m.name}` } }} />
                </Box>
              </Box>
            ))}
            {members && !members.length && (
              <tr><Box component="td" colSpan={7} sx={{ ...cell, color: 'text.secondary' }}>No members</Box></tr>
            )}
          </tbody>
        </Box>
      </Box>
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 1.5, alignItems: 'center' }}>
        <TextField size="small" label="Name" value={name} onChange={e => setName(e.target.value)} />
        <TextField size="small" label="Email" type="email" value={email} onChange={e => setEmail(e.target.value)} sx={{ width: '18rem' }} />
        <Button variant="contained" size="small" onClick={() => void add()} disabled={!name.trim() || !/.+@.+\..+/.test(email.trim())}>Add</Button>
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mt: 3, mb: 1 }}>
        <Typography component="h2" sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 800 }}>Access log</Typography>
        <TextField size="small" select value={days} onChange={e => setDays(Number(e.target.value))} aria-label="Range" sx={{ width: '7rem' }}>
          {RANGES.map(d => <MenuItem key={d} value={d}>{d} days</MenuItem>)}
        </TextField>
        <FormControlLabel control={<Switch size="small" checked={onlyFlags} onChange={e => setOnlyFlags(e.target.checked)} />}
          label={<Typography sx={{ fontSize: TYPE_SCALE.body }}>New and refused only</Typography>} />
        <Typography sx={{ fontSize: TYPE_SCALE.body, color: refused ? 'error.main' : 'text.secondary' }}>
          {refused} refused
        </Typography>
      </Box>
      <Box sx={{ border: '1px solid', borderColor: 'outline', borderRadius: 2, overflowX: 'auto', bgcolor: 'background.paper' }}>
        <Box component="table" sx={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead><tr>
            {['When', 'Who', 'Result', 'View', 'Player or detail', 'Where', 'Device', 'IP'].map(h => <Box key={h} component="th" sx={head}>{h}</Box>)}
          </tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <Box component="tr" key={r.id} sx={rowStripe(i)}>
                <Box component="td" sx={cell}>{when(r.at)}</Box>
                <Box component="td" sx={cell}>{r.email ?? 'No account'}</Box>
                <Box component="td" sx={{ ...cell, color: r.allowed ? 'text.primary' : 'error.main', fontWeight: r.allowed ? 400 : 700 }}>
                  {r.allowed ? 'Allowed' : 'Refused'}
                </Box>
                <Box component="td" sx={cell}>{r.view}</Box>
                <Box component="td" sx={{ ...cell, maxWidth: '16rem', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.subject ?? ''}</Box>
                <Box component="td" sx={cell}>{r.country ?? '—'}</Box>
                <Box component="td" sx={cell} title={r.user_agent ?? ''}>
                  {deviceOf(r.user_agent)}
                  {r.first_seen && <Box component="span" sx={{ ml: 0.75, px: 0.6, borderRadius: 999, border: '1px solid', borderColor: 'warning.main', color: 'warning.main', fontWeight: 700 }}>New</Box>}
                </Box>
                <Box component="td" sx={cell}>{r.ip ?? '—'}</Box>
              </Box>
            ))}
            {!rows.length && (
              <tr><Box component="td" colSpan={8} sx={{ ...cell, color: 'text.secondary' }}>No reads</Box></tr>
            )}
          </tbody>
        </Box>
      </Box>
    </Box>
  )
}
