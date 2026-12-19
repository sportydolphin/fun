import { useEffect, useMemo, useState } from 'react'
import {
  Box, Button, Dialog, DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem, Switch,
  TextField, Typography,
} from '@mui/material'
import { ArrowDownwardRounded, ArrowUpwardRounded, CloseRounded, StickyNote2Outlined } from '@mui/icons-material'
import { useAuth } from '../AuthContext'
import { NameText } from '../ui/NameText'
import { InfoDot } from '../ui/InfoDot'
import { PageTabs } from '../ui/PageTabs'
import { PillGroup } from '../ui/PillGroup'
import { TYPE_SCALE, ICON_SIZE } from '../ui/card'
import { rowStripe, stickyCellStripe } from '../ui/tableRows'
import { countryName } from '../intl/countries'
import { fetchProspects, fetchScoutGate, fetchScoutPlayer, setScoutPreview, type Gate, type PlayerData, type ProspectData } from './api'
import {
  avg, battingOf, bbPct, era, fixed2, ip, kPct, obp, pct, pitchingOf, rate3, slg, summarize, whip, ageOf,
  sumBatting, sumPitching, SOURCE_LABELS, ERA_INNINGS, type Batting, type Pitching, type ScoutLine,
} from './lines'
import {
  activeFilters, defaultMin, filterRows, metaLine, sortRows, tableColumnsFor, DEFAULT_SINCE, type Filters, type Role,
} from './table'
import Matcher from './Matcher'
import Notes from './Notes'
import Sources from './SourcesView'
import { SOURCES_READ_ON } from './sources'

type View = 'players' | 'matches' | 'sources'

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
/** The narrowest a stat column may be, wide enough for its widest value: three-digit counts take the
 *  default, rates and percentages more. */
const COLUMN_FLOOR: Record<string, string> = {
  avg: '3.5rem', obp: '3.5rem', slg: '3.5rem', ops: '3.75rem', ip: '3.5rem', era: '3.5rem', whip: '3.5rem', kpct: '3.75rem', bbpct: '3.75rem',
}
const headSx = { ...cellSx, fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary', bgcolor: 'background.paper' } as const

function Shell({ children }: { children: React.ReactNode }) {
  return <Box sx={{ maxWidth: MAX_W, mx: 'auto', px: { xs: 1.5, sm: 3 }, pb: 6 }}>{children}</Box>
}

function Title({ sub, info }: { sub?: string; info?: boolean }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1.5, flexWrap: 'wrap', mb: 2 }}>
      {/* The dot beside the heading, not in it: its tap target reaches 10px past the dot, and inside
          the h1 that hung past the heading's box (the layout sweep's "spills", Dec 17, 2026). */}
      <Typography component="h1" sx={{ fontSize: TYPE_SCALE.page, fontWeight: 800 }}>Scouting</Typography>
      <InternalBadge />
      {info && <InfoDot label="Totals" text={`Every player off a 2027 WPBL roster. Totals add every line in every source. ERA is per ${ERA_INNINGS} innings for every source. Age is on June 1, 2027, or the age reached in 2027 when the source gives only a birth year.`} />}
      {/* Its own line on a phone, held open before the name arrives: beside the heading, a long
          name wrapped under it on landing and pushed the page down 31px (layout sweep, Dec 19, 2026). */}
      {sub && <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', flexBasis: { xs: '100%', sm: 'auto' } }}>{sub}</Typography>}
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
  // Local dev, signed out: show the page on made-up data instead of the sign-in wall (api.ts).
  const preview = import.meta.env.DEV && !loading && !user
  setScoutPreview(preview)

  useEffect(() => {
    setGate(null)
    setGateErr(false)
    if (!uid && !preview) return
    let live = true
    fetchScoutGate().then(g => { if (live) setGate(g) }, () => { if (live) setGateErr(true) })
    return () => { live = false }
  }, [uid, preview])

  if (!loading && !user && !preview) {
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
  // Drawn while the membership check is in flight too, so the page under it does not drop a row
  // when it lands. Matches is last: it is there only for matchers, and a tab that comes and goes
  // at the end moves nothing after it.
  const nav = (
    <PageTabs mb={2} value={view} onChange={v => setView(v as View)} options={[
      { value: 'players', label: 'Players' },
      { value: 'sources', label: 'Sources' },
      ...(member?.canMatch ? [{ value: 'matches', label: 'Matches' }] : []),
    ]} />
  )
  if (member && view === 'sources') {
    return (
      <Shell>
        <Title sub={`Terms read ${SOURCES_READ_ON}`} />
        {nav}
        <Sources />
      </Shell>
    )
  }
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
  const [filters, setFilters] = useState<Filters>({ role: 'hitters', query: '', source: 'all', since: DEFAULT_SINCE, min: defaultMin('hitters') })
  const [sortKey, setSortKey] = useState('ops')
  const [flip, setFlip] = useState(false)
  const [shown, setShown] = useState(PAGE)
  const [open, setOpen] = useState<string | null>(null)
  const ready = member !== null

  // One read, rostered players included, and the switch filters it here: the switch used to fetch
  // the whole list again (about 150 KB compressed) on every flip, and blank the table meanwhile.
  useEffect(() => {
    if (!ready) return
    let live = true
    setData(null)
    fetchProspects(true).then(d => { if (live) { setData(d); setFailed(d === null) } }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [ready])

  const all = useMemo(() => (data ? summarize(data.people, data.lines) : []), [data])
  const summaries = useMemo(() => (withRostered ? all : all.filter(s => !s.person.rostered)), [all, withRostered])
  const columns = tableColumnsFor(filters.role)
  const sortCol = columns.find(c => c.key === sortKey) ?? columns.find(c => c.key === (filters.role === 'hitters' ? 'ops' : 'era'))!
  const rows = useMemo(() => sortRows(filterRows(summaries, filters), sortCol, flip), [summaries, filters, sortCol, flip])

  const set = (patch: Partial<Filters>) => { setFilters(f => ({ ...f, ...patch })); setShown(PAGE) }
  const setRole = (role: Role) => {
    set({ role, min: defaultMin(role) })
    setSortKey(role === 'hitters' ? 'ops' : 'era')
    setFlip(false)
  }
  const sortBy = (key: string) => {
    if (key === sortKey) setFlip(x => !x)
    else { setSortKey(key); setFlip(false) }
  }

  const active = activeFilters(filters, withRostered)
  const reset = () => {
    setFilters({ role: filters.role, query: '', source: 'all', since: DEFAULT_SINCE, min: defaultMin(filters.role) })
    setWithRostered(false)
    setShown(PAGE)
  }
  const noteCounts = data?.notes ?? {}

  return (
    <Shell>
      <Title info sub={member?.name ?? '\u00a0'} />
      {nav}
      <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center', mb: 1.5 }}>
        <PillGroup mb={0} value={filters.role} onChange={v => setRole(v as Role)}
          options={[{ value: 'hitters', label: 'Hitters' }, { value: 'pitchers', label: 'Pitchers' }]} />
        <TextField size="small" label="Search" value={filters.query} onChange={e => set({ query: e.target.value })} sx={{ width: { xs: '100%', sm: '13rem' } }} />
        <TextField size="small" select label="Source" value={filters.source} onChange={e => set({ source: e.target.value })} sx={{ width: '10.5rem' }}>
          <MenuItem value="all">All</MenuItem>
          {Object.entries(SOURCE_LABELS).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
        </TextField>
        <TextField size="small" select label="Played since" value={filters.since} onChange={e => set({ since: Number(e.target.value) })} sx={{ width: '7.5rem' }}>
          {SINCE.map(y => <MenuItem key={y} value={y}>{y}</MenuItem>)}
        </TextField>
        <TextField size="small" type="number" label={filters.role === 'hitters' ? 'Min PA' : 'Min IP'} value={filters.min}
          onChange={e => set({ min: Math.max(0, Number(e.target.value) || 0) })} sx={{ width: '6rem' }} slotProps={{ htmlInput: { min: 0 } }} />
        <FormControlLabel sx={{ mr: 0 }} control={<Switch checked={withRostered} onChange={e => { setWithRostered(e.target.checked); setShown(PAGE) }} />}
          label={<Typography sx={{ fontSize: TYPE_SCALE.body }}>2027 rosters</Typography>} />
      </Box>

      {/* The count and what is filtering it: one line, so the table under it starts in
          the same place whatever the filters are. */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', minHeight: '2.25rem', mb: 1 }}>
        <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700 }}>
          {data ? `${rows.length} ${rows.length === 1 ? 'player' : 'players'}` : ' '}
        </Typography>
        {active.length > 0 && (
          <>
            <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>{active.join(' · ')}</Typography>
            <Button size="small" onClick={reset}>Reset</Button>
          </>
        )}
      </Box>

      {failed ? <Notice title="Could not load">Try again in a minute.</Notice> : (
        // From md up the box is capped at the screen under the pinned toolbar and scrolls both ways,
        // so its header stays in view and a column that does not fit (Large text at 900px) scrolls
        // rather than being cut off. On a phone it only scrolls sideways: a box that also scrolls
        // down inside a page that scrolls down is a trap for a thumb.
        <Box sx={{
          overflow: { xs: 'auto hidden', md: 'auto' },
          maxHeight: { md: 'calc(100dvh - var(--app-header-h, 0px) - 1rem)' },
          border: '1px solid', borderColor: 'outline', borderRadius: 2, bgcolor: 'background.paper',
        }}>
          <Box component="table" sx={{ borderCollapse: 'separate', borderSpacing: 0, width: '100%' }}>
            <Box component="thead" sx={{ position: { md: 'sticky' }, top: 0, zIndex: 2 }}>
              <tr>
                {/* The Player column takes all the spare width and each stat column holds a floor
                    that fits its numbers, so the columns sit where they will before the list lands.
                    Left to share the slack by content, every column moved when real numbers replaced
                    the placeholders (layout sweep at 760 and 960px, Dec 2026). */}
                <Box component="th" sx={{ ...headSx, textAlign: 'left', position: 'sticky', left: 0, zIndex: 1, width: '100%' }}>Player</Box>
                {columns.map(c => {
                  const on = c.key === sortCol.key
                  const ascending = c.asc ? !flip : flip
                  return (
                    <Box key={c.key} component="th" sx={{ ...headSx, textAlign: c.text ? 'left' : 'right', p: 0, minWidth: COLUMN_FLOOR[c.key] ?? '2.75rem' }}
                      aria-sort={on ? (ascending ? 'ascending' : 'descending') : undefined}>
                      <Box component="button" type="button" onClick={() => sortBy(c.key)} sx={{
                        all: 'unset', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: c.text ? 'flex-start' : 'flex-end',
                        gap: 0.25, px: 1, py: 0.75, width: '100%', boxSizing: 'border-box',
                        color: on ? 'text.primary' : 'inherit',
                        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
                      }}>
                        {on && (ascending
                          ? <ArrowUpwardRounded aria-hidden sx={{ fontSize: '0.9em' }} />
                          : <ArrowDownwardRounded aria-hidden sx={{ fontSize: '0.9em' }} />)}
                        {c.label}
                      </Box>
                    </Box>
                  )
                })}
              </tr>
            </Box>
            <tbody>
              {(data ? rows.slice(0, shown) : []).map((s, i) => {
                const notes = noteCounts[s.person.id] ?? 0
                return (
                  <Box component="tr" key={s.person.id} sx={rowStripe(i)}>
                    <Box component="td" sx={{ ...cellSx, textAlign: 'left', position: 'sticky', left: 0, py: 0.5, ...stickyCellStripe(i) }}>
                      <Box component="button" type="button" onClick={() => setOpen(s.person.id)} sx={{
                        all: 'unset', cursor: 'pointer', display: 'block', width: { xs: '10rem', sm: '15rem' },
                        '&:hover .scout-name': { textDecoration: 'underline' },
                        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' },
                      }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                          <NameText name={s.person.name} component="span" className="scout-name"
                            sx={{ fontSize: TYPE_SCALE.body, fontWeight: 600, color: 'primary.main', display: 'block', minWidth: 0 }} />
                          {notes > 0 && (
                            <Box component="span" aria-label={`${notes} ${notes === 1 ? 'note' : 'notes'}`} sx={{
                              display: 'inline-flex', alignItems: 'center', gap: 0.25, flexShrink: 0,
                              fontSize: TYPE_SCALE.meta, color: 'text.secondary',
                            }}>
                              <StickyNote2Outlined aria-hidden sx={{ fontSize: '1em' }} />{notes}
                            </Box>
                          )}
                        </Box>
                        <Typography component="span" sx={{
                          display: 'block', fontSize: TYPE_SCALE.meta, color: 'text.secondary',
                          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                        }}>{metaLine(s)}</Typography>
                      </Box>
                    </Box>
                    {columns.map(c => (
                      <Box key={c.key} component="td" sx={{ ...cellSx, textAlign: c.text ? 'left' : 'right', color: c.key === sortCol.key ? 'text.primary' : undefined, fontWeight: c.key === sortCol.key ? 700 : undefined }}>{c.show(s)}</Box>
                    ))}
                  </Box>
                )
              })}
              {!data && Array.from({ length: 12 }, (_, i) => (
                <Box component="tr" key={i} sx={rowStripe(i)}>
                  {/* The loaded row's cells, empty: the name cell's fixed-width box and its two lines,
                      and one cell per column holding a stat's width. A single cell across the table
                      left the Player column as narrow as its header, and every column moved 215px
                      when the list landed (the layout sweep at 960px, Dec 17, 2026). */}
                  <Box component="td" sx={{ ...cellSx, textAlign: 'left', position: 'sticky', left: 0, py: 0.5, ...stickyCellStripe(i) }}>
                    <Box sx={{ width: { xs: '10rem', sm: '15rem' } }}>
                      <Typography component="span" noWrap sx={{ fontSize: TYPE_SCALE.body, fontWeight: 600, display: 'block' }}>&nbsp;</Typography>
                      <Typography component="span" sx={{ display: 'block', fontSize: TYPE_SCALE.meta }}>&nbsp;</Typography>
                    </Box>
                  </Box>
                  {columns.map(c => (
                    <Box key={c.key} component="td" aria-hidden sx={{ ...cellSx, textAlign: c.text ? 'left' : 'right', visibility: 'hidden' }}>{c.text ? '' : '0'}</Box>
                  ))}
                </Box>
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
      {open && <PlayerDialog id={open} onClose={() => setOpen(null)}
        onNotes={n => setData(d => (d ? { ...d, notes: { ...(d.notes ?? {}), [open]: n } } : d))} />}
    </Shell>
  )
}

function PlayerDialog({ id, onClose, onNotes }: { id: string; onClose: () => void; onNotes?: (count: number) => void }) {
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
  const sources = [...new Set((d?.lines ?? []).map(l => l.source))]

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="lg" aria-labelledby="scout-player-title">
      <DialogTitle id="scout-player-title" sx={{ pr: 6 }}>
        <Typography component="span" sx={{ fontSize: TYPE_SCALE.display, fontWeight: 800, display: 'block' }}>{person?.name ?? ' '}</Typography>
        <Typography component="span" sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', display: 'block' }}>{facts || ' '}</Typography>
        <Box component="span" sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 1, minHeight: '1.6rem' }}>
          <InternalBadge />
          {sources.map(src => <SourceBadge key={src} source={src} />)}
        </Box>
        <IconButton onClick={onClose} aria-label="Close" sx={{ position: 'absolute', right: 8, top: 8 }}>
          <CloseRounded sx={{ fontSize: ICON_SIZE.md }} />
        </IconButton>
      </DialogTitle>
      <DialogContent>
        {failed && <Typography sx={{ fontSize: TYPE_SCALE.body }}>Could not load.</Typography>}
        {bat.length > 0 && <LineTable title="Batting" lines={bat} kind="bat" />}
        {pit.length > 0 && <LineTable title="Pitching" lines={pit} kind="pit" />}
        {!failed && <Notes key={d ? 'loaded' : 'loading'} personId={id} notes={d ? (d.notes ?? []) : null} onChange={onNotes} />}
      </DialogContent>
    </Dialog>
  )
}

const BAT_HEAD = ['G', 'PA', 'AVG', 'OBP', 'SLG', '2B', '3B', 'HR', 'BB', 'SO', 'SB']
const PIT_HEAD = ['G', 'GS', 'IP', 'ERA', 'WHIP', 'K%', 'BB%', 'H', 'SO', 'BB']

/** A source's name in a small outlined box: the dialog's header, one per source the player has
 *  lines in. */
// On the page heading and on every player dialog, so a screenshot of either carries it. Two
// publishers' terms forbid republishing what the hub holds (sources.ts): the label tells a reader
// it is not theirs to pass on. Full-contrast text and border, so it never reads as decoration.
function InternalBadge() {
  return (
    <Box component="span" sx={{
      fontSize: TYPE_SCALE.meta, fontWeight: 700, lineHeight: 1.4, px: 0.75, py: 0.1, alignSelf: 'center',
      border: '1px solid', borderColor: 'text.primary', borderRadius: 1, color: 'text.primary', whiteSpace: 'nowrap',
    }}>Internal use only</Box>
  )
}

function SourceBadge({ source }: { source: string }) {
  return (
    <Box component="span" sx={{
      fontSize: TYPE_SCALE.meta, fontWeight: 600, lineHeight: 1.4, px: 0.75, py: 0.1,
      border: '1px solid', borderColor: 'outline', borderRadius: 1, color: 'text.secondary', whiteSpace: 'nowrap',
    }}>{SOURCE_LABELS[source] ?? source}</Box>
  )
}

function LineTable({ title, lines, kind }: { title: string; lines: ScoutLine[]; kind: 'bat' | 'pit' }) {
  const head = kind === 'bat' ? BAT_HEAD : PIT_HEAD
  // The same sums the list shows, so a row in the list and the dialog's total agree.
  const total = kind === 'bat'
    ? (() => { const b = sumBatting(lines.map(battingOf).filter((x): x is Batting => x !== null)); return b && batCells(b) })()
    : (() => { const p = sumPitching(lines.map(pitchingOf).filter((x): x is Pitching => x !== null)); return p && pitCells(p) })()
  return (
    <Box sx={{ mt: 2 }}>
      <Typography component="h2" sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 800, mb: 1 }}>{title}</Typography>
      <Box sx={{ overflowX: 'auto', border: '1px solid', borderColor: 'outline', borderRadius: 2 }}>
        <Box component="table" sx={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead><tr>
            {['Year', 'Event', 'Source', 'Team', 'Level'].map(h => <Box key={h} component="th" sx={{ ...headSx, textAlign: 'left' }}>{h}</Box>)}
            {head.map(h => <Box key={h} component="th" sx={headSx}>{h}</Box>)}
          </tr></thead>
          <tbody>
            {lines.map((l, i) => {
              const cells = kind === 'bat' ? batCells(battingOf(l)!) : pitCells(pitchingOf(l)!)
              return (
                <Box component="tr" key={`${l.source}:${l.event_key}`} sx={rowStripe(i)}>
                  <Box component="td" sx={{ ...cellSx, textAlign: 'left' }}>{l.season}</Box>
                  <Box component="td" sx={{ ...cellSx, textAlign: 'left' }}>
                    {l.url
                      ? <Box component="a" href={l.url} target="_blank" rel="noopener noreferrer" sx={{ color: 'primary.main' }}>{l.event}</Box>
                      : l.event}
                  </Box>
                  <Box component="td" sx={{ ...cellSx, textAlign: 'left' }}>{SOURCE_LABELS[l.source] ?? l.source}</Box>
                  <Box component="td" sx={{ ...cellSx, textAlign: 'left' }}>{l.team ?? '—'}</Box>
                  <Box component="td" sx={{ ...cellSx, textAlign: 'left' }}>{l.level}</Box>
                  {cells.map((c, j) => <Box key={j} component="td" sx={cellSx}>{c}</Box>)}
                </Box>
              )
            })}
          </tbody>
          {total && lines.length > 1 && (
            <tfoot>
              <tr>
                <Box component="th" scope="row" colSpan={5} sx={{ ...cellSx, textAlign: 'left', fontWeight: 700, borderBottom: 0 }}>Total</Box>
                {total.map((c, j) => <Box key={j} component="td" sx={{ ...cellSx, fontWeight: 700, borderBottom: 0 }}>{c}</Box>)}
              </tr>
            </tfoot>
          )}
        </Box>
      </Box>
    </Box>
  )
}

function batCells(b: Batting): string[] {
  return [b.g, b.pa].map(String).concat([rate3(avg(b)), rate3(obp(b)), rate3(slg(b))], [b.d, b.t, b.hr, b.bb, b.so, b.sb].map(String))
}

function pitCells(p: Pitching): string[] {
  return [String(p.g), String(p.gs), ip(p.outs), fixed2(era(p)), fixed2(whip(p)), pct(kPct(p)), pct(bbPct(p)), String(p.h), String(p.so), String(p.bb)]
}
