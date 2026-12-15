import { useEffect, useMemo, useState } from 'react'
import {
  Box, Button, Dialog, DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem, Switch,
  TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material'
import { CloseRounded, FileDownloadOutlined } from '@mui/icons-material'
import { useAuth } from '../AuthContext'
import { NameText } from '../ui/NameText'
import { InfoDot } from '../ui/InfoDot'
import { TYPE_SCALE, ICON_SIZE } from '../ui/card'
import { rowStripe, stickyCellStripe } from '../ui/tableRows'
import { countryName } from '../intl/countries'
import { fetchProspects, fetchScoutGate, fetchScoutPlayer, noteExport, type Gate, type PlayerData, type ProspectData } from './api'
import {
  avg, battingOf, bbPct, era, fixed2, ip, kPct, obp, pct, pitchingOf, rate3, slg, summarize, toCsv, whip, ageOf,
  SOURCE_LABELS, type ScoutLine,
} from './lines'
import { columnsFor, filterRows, sortRows, type Filters, type Role } from './table'
import Matcher from './Matcher'
import Notes from './Notes'

type View = 'players' | 'matches'

// /scouting: stats on every player off a 2027 WPBL roster, for the few people the owner lets in
// (docs/SCOUTING_HUB.md). The route is hidden and noindex, but none of that is the lock: every
// read is a definer RPC that checks membership and writes the access log first (api.ts).

const PAGE = 100
const SINCE = [2004, 2010, 2016, 2018, 2022, 2023, 2024, 2026]
const MAX_W = 1180

const cellSx = {
  px: 1, py: 0.75, fontSize: TYPE_SCALE.body, whiteSpace: 'nowrap', textAlign: 'right',
  borderBottom: '1px solid', borderColor: 'outline',
} as const
const headSx = { ...cellSx, fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary', bgcolor: 'background.paper' } as const

function Shell({ children }: { children: React.ReactNode }) {
  return <Box sx={{ maxWidth: MAX_W, mx: 'auto', px: { xs: 1.5, sm: 3 }, pb: 6 }}>{children}</Box>
}

function Title({ sub, info }: { sub?: string; info?: boolean }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1.5, flexWrap: 'wrap', mb: 2 }}>
      <Typography component="h1" sx={{ fontSize: TYPE_SCALE.page, fontWeight: 800 }}>
        Scouting{info && <> <InfoDot label="Totals" text="Every player off a 2027 WPBL roster. Totals add every line in every source. ERA is per 7 innings for every source. Age is on June 1, 2027, or the age reached in 2027 when the source gives only a birth year." /></>}
      </Typography>
      {sub && <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>{sub}</Typography>}
    </Box>
  )
}

function Notice({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <Box sx={{ border: '1px solid', borderColor: 'outline', borderRadius: 2, p: 2.5, bgcolor: 'background.paper', maxWidth: 560 }}>
      <Typography sx={{ fontSize: TYPE_SCALE.title, fontWeight: 700, mb: 1 }}>{title}</Typography>
      {children}
    </Box>
  )
}

export default function ScoutingPage() {
  const { user, loading, openAuthDialog } = useAuth()
  const [gate, setGate] = useState<Gate | null>(null)
  const [gateErr, setGateErr] = useState(false)
  const [view, setView] = useState<View>('players')
  const [open, setOpen] = useState<string | null>(null)
  const uid = user?.id ?? null

  useEffect(() => {
    setGate(null)
    setGateErr(false)
    if (!uid) return
    let live = true
    fetchScoutGate().then(g => { if (live) setGate(g) }, () => { if (live) setGateErr(true) })
    return () => { live = false }
  }, [uid])

  if (!loading && !user) {
    return (
      <Shell>
        <Title />
        <Notice title="Sign in">
          <Typography sx={{ fontSize: TYPE_SCALE.body, mb: 2 }}>Members only.</Typography>
          <Button variant="contained" onClick={() => openAuthDialog('signin')}>Sign in</Button>
        </Notice>
      </Shell>
    )
  }
  if (gateErr) return <Shell><Title /><Notice title="Could not load">Try again in a minute.</Notice></Shell>
  if (gate?.state === 'denied') {
    return (
      <Shell>
        <Title />
        <Notice title="No access">
          <Typography sx={{ fontSize: TYPE_SCALE.body }}>
            {gate.email ? `${gate.email} is not on the list.` : 'This account has no confirmed email.'} Ask the site owner to add it.
          </Typography>
        </Notice>
      </Shell>
    )
  }
  const member = gate?.state === 'member' ? gate : null
  const nav = member?.canMatch ? (
    <ToggleButtonGroup size="small" exclusive value={view} onChange={(_, v: View | null) => v && setView(v)} aria-label="View" sx={{ mb: 1.5 }}>
      <ToggleButton value="players">Players</ToggleButton>
      <ToggleButton value="matches">Matches</ToggleButton>
    </ToggleButtonGroup>
  ) : null
  if (member?.canMatch && view === 'matches') {
    return (
      <Shell>
        <Title sub={member.name} />
        {nav}
        <Matcher me={member.name} onOpenPlayer={setOpen} />
        {open && <PlayerDialog id={open} onClose={() => setOpen(null)} />}
      </Shell>
    )
  }
  return <Hub member={member} nav={nav} />
}

function Hub({ member, nav }: { member: { name: string } | null; nav: React.ReactNode }) {
  const [data, setData] = useState<ProspectData | null>(null)
  const [failed, setFailed] = useState(false)
  const [withRostered, setWithRostered] = useState(false)
  const [filters, setFilters] = useState<Filters>({ role: 'hitters', query: '', source: 'all', since: 2023, min: 20 })
  const [sortKey, setSortKey] = useState('ops')
  const [flip, setFlip] = useState(false)
  const [shown, setShown] = useState(PAGE)
  const [open, setOpen] = useState<string | null>(null)
  const ready = member !== null

  useEffect(() => {
    if (!ready) return
    let live = true
    setData(null)
    fetchProspects(withRostered).then(d => { if (live) { setData(d); setFailed(d === null) } }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [ready, withRostered])

  const summaries = useMemo(() => (data ? summarize(data.people, data.lines) : []), [data])
  const columns = columnsFor(filters.role)
  const sortCol = columns.find(c => c.key === sortKey) ?? columns.find(c => c.key === (filters.role === 'hitters' ? 'ops' : 'era'))!
  const rows = useMemo(() => sortRows(filterRows(summaries, filters), sortCol, flip), [summaries, filters, sortCol, flip])

  const set = (patch: Partial<Filters>) => { setFilters(f => ({ ...f, ...patch })); setShown(PAGE) }
  const setRole = (role: Role) => {
    set({ role, min: role === 'hitters' ? 20 : 10 })
    setSortKey(role === 'hitters' ? 'ops' : 'era')
    setFlip(false)
  }
  const sortBy = (key: string) => {
    if (key === sortKey) setFlip(x => !x)
    else { setSortKey(key); setFlip(false) }
  }

  const exportCsv = async () => {
    if (!(await noteExport(`${filters.role}, ${rows.length} rows`).catch(() => false))) return
    const stamp = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
    const csv = toCsv([
      [`Exported by ${member?.name ?? ''} on ${stamp} from sportydolphin.fun/scouting. Private.`],
      ['Player', ...columns.map(c => c.label)],
      ...rows.map(s => [s.person.name, ...columns.map(c => c.show(s))]),
    ])
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: `scouting-${filters.role}.csv` })
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <Shell>
      <Title info sub={data ? `${summaries.length} players${member?.name ? ` · ${member.name}` : ''}` : ' '} />
      {nav}
      <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center', mb: 1.5 }}>
        <ToggleButtonGroup size="small" exclusive value={filters.role} onChange={(_, v: Role | null) => v && setRole(v)} aria-label="Role">
          <ToggleButton value="hitters">Hitters</ToggleButton>
          <ToggleButton value="pitchers">Pitchers</ToggleButton>
        </ToggleButtonGroup>
        <TextField size="small" label="Search" value={filters.query} onChange={e => set({ query: e.target.value })} sx={{ width: '14rem' }} />
        <TextField size="small" select label="Source" value={filters.source} onChange={e => set({ source: e.target.value })} sx={{ width: '11rem' }}>
          <MenuItem value="all">All</MenuItem>
          {Object.entries(SOURCE_LABELS).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
        </TextField>
        <TextField size="small" select label="Played since" value={filters.since} onChange={e => set({ since: Number(e.target.value) })} sx={{ width: '8rem' }}>
          {SINCE.map(y => <MenuItem key={y} value={y}>{y}</MenuItem>)}
        </TextField>
        <TextField size="small" type="number" label={filters.role === 'hitters' ? 'Min PA' : 'Min IP'} value={filters.min}
          onChange={e => set({ min: Math.max(0, Number(e.target.value) || 0) })} sx={{ width: '6.5rem' }} slotProps={{ htmlInput: { min: 0 } }} />
        <FormControlLabel control={<Switch checked={withRostered} onChange={e => setWithRostered(e.target.checked)} />}
          label={<Typography sx={{ fontSize: TYPE_SCALE.body }}>2027 rosters</Typography>} />
        <Button size="small" startIcon={<FileDownloadOutlined />} onClick={exportCsv} disabled={!data || !rows.length}>CSV</Button>
      </Box>

      {failed ? <Notice title="Could not load">Try again in a minute.</Notice> : (
        <Box sx={{ overflowX: 'auto', border: '1px solid', borderColor: 'outline', borderRadius: 2, bgcolor: 'background.paper' }}>
          <Box component="table" sx={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead>
              <tr>
                <Box component="th" sx={{ ...headSx, textAlign: 'left', position: 'sticky', left: 0, zIndex: 1 }}>Player</Box>
                {columns.map(c => (
                  <Box key={c.key} component="th" sx={{ ...headSx, textAlign: c.text ? 'left' : 'right', p: 0 }}
                    aria-sort={c.key === sortCol.key ? ((c.asc ? !flip : flip) ? 'ascending' : 'descending') : undefined}>
                    <Box component="button" type="button" onClick={() => sortBy(c.key)} sx={{
                      all: 'unset', cursor: 'pointer', display: 'block', px: 1, py: 0.75, width: '100%', boxSizing: 'border-box',
                      textAlign: 'inherit', color: c.key === sortCol.key ? 'text.primary' : 'inherit',
                      '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
                    }}>{c.label}</Box>
                  </Box>
                ))}
              </tr>
            </thead>
            <tbody>
              {(data ? rows.slice(0, shown) : []).map((s, i) => (
                <Box component="tr" key={s.person.id} sx={rowStripe(i)}>
                  <Box component="td" sx={{ ...cellSx, textAlign: 'left', position: 'sticky', left: 0, ...stickyCellStripe(i) }}>
                    <Box component="button" type="button" onClick={() => setOpen(s.person.id)} sx={{
                      all: 'unset', cursor: 'pointer', display: 'block', width: { xs: '8.5rem', sm: '12rem' }, color: 'primary.main', fontWeight: 600,
                      '&:hover': { textDecoration: 'underline' },
                      '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' },
                    }}>
                      <NameText name={s.person.name} component="span" sx={{ fontSize: TYPE_SCALE.body, fontWeight: 600, display: 'block' }} />
                    </Box>
                  </Box>
                  {columns.map(c => (
                    <Box key={c.key} component="td" sx={{ ...cellSx, textAlign: c.text ? 'left' : 'right' }}>{c.show(s)}</Box>
                  ))}
                </Box>
              ))}
              {!data && Array.from({ length: 12 }, (_, i) => (
                <tr key={i}>
                  <Box component="td" colSpan={columns.length + 1} sx={{ ...cellSx }}>&nbsp;</Box>
                </tr>
              ))}
              {data && !rows.length && (
                <tr><Box component="td" colSpan={columns.length + 1} sx={{ ...cellSx, textAlign: 'left', color: 'text.secondary' }}>No players</Box></tr>
              )}
            </tbody>
          </Box>
        </Box>
      )}
      {data && rows.length > shown && (
        <Box sx={{ mt: 1.5 }}><Button onClick={() => setShown(n => n + PAGE)}>Show more ({rows.length - shown})</Button></Box>
      )}
      {open && <PlayerDialog id={open} onClose={() => setOpen(null)} />}
    </Shell>
  )
}

function PlayerDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const [d, setD] = useState<PlayerData | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    fetchScoutPlayer(id).then(x => { if (live) { setD(x); setFailed(x === null) } }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [id])

  const person = d?.person
  const bat = (d?.lines ?? []).filter(l => battingOf(l))
  const pit = (d?.lines ?? []).filter(l => pitchingOf(l))
  const facts = person ? [
    countryName(person.country),
    person.position,
    person.bats || person.throws ? `B/T ${person.bats ?? '?'}/${person.throws ?? '?'}` : null,
    ageOf(person, 2027) !== null ? `Age ${ageOf(person, 2027)} in 2027` : null,
    !person.birth_date && person.birth_year ? `Born ${person.birth_year}` : null,
    person.rostered ? 'On a 2027 roster' : null,
  ].filter(Boolean).join(' · ') : ''

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="lg" aria-labelledby="scout-player-title">
      <DialogTitle id="scout-player-title" sx={{ pr: 6 }}>
        <Typography component="span" sx={{ fontSize: TYPE_SCALE.display, fontWeight: 800, display: 'block' }}>{person?.name ?? ' '}</Typography>
        <Typography component="span" sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', display: 'block' }}>{facts || ' '}</Typography>
        <IconButton onClick={onClose} aria-label="Close" sx={{ position: 'absolute', right: 8, top: 8 }}>
          <CloseRounded sx={{ fontSize: ICON_SIZE.md }} />
        </IconButton>
      </DialogTitle>
      <DialogContent>
        {failed && <Typography sx={{ fontSize: TYPE_SCALE.body }}>Could not load.</Typography>}
        {bat.length > 0 && <LineTable title="Batting" lines={bat} kind="bat" />}
        {pit.length > 0 && <LineTable title="Pitching" lines={pit} kind="pit" />}
        {!failed && <Notes key={d ? 'loaded' : 'loading'} personId={id} notes={d ? (d.notes ?? []) : null} />}
      </DialogContent>
    </Dialog>
  )
}

const BAT_HEAD = ['G', 'PA', 'AVG', 'OBP', 'SLG', '2B', '3B', 'HR', 'BB', 'SO', 'SB']
const PIT_HEAD = ['G', 'GS', 'IP', 'ERA', 'WHIP', 'K%', 'BB%', 'H', 'SO', 'BB']

function LineTable({ title, lines, kind }: { title: string; lines: ScoutLine[]; kind: 'bat' | 'pit' }) {
  const head = kind === 'bat' ? BAT_HEAD : PIT_HEAD
  return (
    <Box sx={{ mt: 2 }}>
      <Typography component="h2" sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 800, mb: 1 }}>{title}</Typography>
      <Box sx={{ overflowX: 'auto', border: '1px solid', borderColor: 'outline', borderRadius: 2 }}>
        <Box component="table" sx={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead><tr>
            {['Year', 'Event', 'Team', 'Level'].map(h => <Box key={h} component="th" sx={{ ...headSx, textAlign: 'left' }}>{h}</Box>)}
            {head.map(h => <Box key={h} component="th" sx={headSx}>{h}</Box>)}
          </tr></thead>
          <tbody>
            {lines.map((l, i) => {
              const cells = kind === 'bat' ? batCells(l) : pitCells(l)
              return (
                <Box component="tr" key={`${l.source}:${l.event_key}`} sx={rowStripe(i)}>
                  <Box component="td" sx={{ ...cellSx, textAlign: 'left' }}>{l.season}</Box>
                  <Box component="td" sx={{ ...cellSx, textAlign: 'left' }}>
                    {l.url
                      ? <Box component="a" href={l.url} target="_blank" rel="noopener noreferrer" sx={{ color: 'primary.main' }}>{l.event}</Box>
                      : l.event}
                  </Box>
                  <Box component="td" sx={{ ...cellSx, textAlign: 'left' }}>{l.team ?? '—'}</Box>
                  <Box component="td" sx={{ ...cellSx, textAlign: 'left' }}>{l.level}</Box>
                  {cells.map((c, j) => <Box key={j} component="td" sx={cellSx}>{c}</Box>)}
                </Box>
              )
            })}
          </tbody>
        </Box>
      </Box>
    </Box>
  )
}

function batCells(l: ScoutLine): string[] {
  const b = battingOf(l)!
  return [b.g, b.pa].map(String).concat([rate3(avg(b)), rate3(obp(b)), rate3(slg(b))], [b.d, b.t, b.hr, b.bb, b.so, b.sb].map(String))
}

function pitCells(l: ScoutLine): string[] {
  const p = pitchingOf(l)!
  return [String(p.g), String(p.gs), ip(p.outs), fixed2(era(p)), fixed2(whip(p)), pct(kPct(p)), pct(bbPct(p)), String(p.h), String(p.so), String(p.bb)]
}
