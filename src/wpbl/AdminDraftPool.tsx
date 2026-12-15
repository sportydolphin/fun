import { useCallback, useEffect, useState } from 'react'
import { Autocomplete, Box, Button, TextField, Typography } from '@mui/material'
import { CARD_BORDER, TYPE_SCALE } from './ui'
import { readWpblPoolAdditions, type WpblPoolAdditionRow } from './api/pool'
import { deleteWpblPoolAddition, readRegionalPeople, readWbscShelf, saveWpblPoolAddition, type RegionalPerson, type WbscShelfPerson } from './api/poolAdmin'

// /admin → Rosters → Draft pool: the league's additions to the 2027 draft pool. The Instagram watcher
// adds each one it can read on its own (scripts/watch-wpbl-instagram.mjs); this is for the rest, and
// for what a post does not say: the position, or which World Cup player a shared name is. The
// National team player is the scouting hub's person whose regional events the page shows; a new row
// takes the one with its exact name on its own, and clearing it here means nobody. Saving
// publishes at once (the player page, the Rosters card, search), within the edge cache's window.

const todayEt = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' })

const personLabel = <T extends { name: string; country: string | null }>(p: T): string => `${p.name}${p.country ? ` (${p.country})` : ''}`

function AdditionForm({ row, shelf, regional, onSaved }: {
  row: WpblPoolAdditionRow | null
  shelf: WbscShelfPerson[]
  regional: RegionalPerson[]
  onSaved: () => void
}) {
  const [name, setName] = useState(row?.name ?? '')
  const [position, setPosition] = useState(row?.position ?? '')
  const [person, setPerson] = useState<WbscShelfPerson | null>(() => shelf.find(p => p.person_id === row?.wbsc_person_id) ?? null)
  const [hub, setHub] = useState<RegionalPerson | null>(() => regional.find(p => p.id === row?.scout_person_id) ?? null)
  const [source, setSource] = useState(row?.source_url ?? '')
  const [day, setDay] = useState(row?.announced_on ?? todayEt())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const sourceOk = source === '' || /^https:\/\/\S+$/.test(source.trim())
  const save = async () => {
    setBusy(true); setError(null)
    const ok = await saveWpblPoolAddition({
      name: name.trim(), position: position.trim() || null, wbsc_person_id: person?.person_id ?? null,
      // A new row with nobody picked is left to the database's own exact-name match.
      ...(row || hub ? { scout_person_id: hub?.id ?? null } : {}),
      source_url: source.trim() || null, announced_on: day,
    }, row?.id)
    setBusy(false)
    if (!ok) { setError('Not saved. The console has the reason.'); return }
    if (!row) { setName(''); setPosition(''); setPerson(null); setHub(null); setSource('') }
    onSaved()
  }
  const remove = async () => {
    if (!row) return
    setBusy(true); setError(null)
    const ok = await deleteWpblPoolAddition(row.id)
    setBusy(false)
    if (!ok) { setError('Not removed. The console has the reason.'); return }
    onSaved()
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, px: 0.75, py: 1, borderTop: '1px solid', borderColor: 'divider' }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        <TextField size="small" label="Name" value={name} onChange={e => setName(e.target.value)} sx={{ flex: '1 1 180px' }} />
        <TextField size="small" label="Position" value={position} onChange={e => setPosition(e.target.value)} sx={{ width: 110 }} />
        <TextField size="small" type="date" label="Announced" value={day} onChange={e => setDay(e.target.value)}
          slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 160 }} />
      </Box>
      <Autocomplete size="small" options={shelf} value={person} getOptionLabel={personLabel}
        isOptionEqualToValue={(a, b) => a.person_id === b.person_id} onChange={(_, p) => setPerson(p)}
        renderInput={params => <TextField {...params} label="World Cup player" />} />
      <Autocomplete size="small" options={regional} value={hub} getOptionLabel={personLabel}
        isOptionEqualToValue={(a, b) => a.id === b.id} onChange={(_, p) => setHub(p)}
        renderInput={params => <TextField {...params} label="National team player" />} />
      <TextField size="small" label="Source link" value={source} onChange={e => setSource(e.target.value)}
        placeholder="https://" error={!sourceOk} />
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Button variant="outlined" disabled={busy || !name.trim() || !sourceOk || !day} onClick={save}>{row ? 'Save' : 'Add'}</Button>
        {row && <Button disabled={busy} onClick={remove}>Remove</Button>}
      </Box>
      {error && <Typography sx={{ color: 'error.main', fontSize: TYPE_SCALE.body }}>{error}</Typography>}
    </Box>
  )
}

export default function AdminDraftPool() {
  const [rows, setRows] = useState<WpblPoolAdditionRow[] | null>(null)
  const [shelf, setShelf] = useState<WbscShelfPerson[] | null>(null)
  const [regional, setRegional] = useState<RegionalPerson[] | null>(null)
  const load = useCallback(() => { void readWpblPoolAdditions().then(setRows) }, [])
  useEffect(() => {
    load()
    void readWbscShelf().then(s => setShelf([...s].sort((a, b) => a.name.localeCompare(b.name))))
    void readRegionalPeople().then(r => setRegional([...r].sort((a, b) => a.name.localeCompare(b.name))))
  }, [load])

  return (
    <Box sx={{ border: '1px solid', borderColor: CARD_BORDER, borderRadius: 2, p: 1 }}>
      <Typography sx={{ fontSize: TYPE_SCALE.title, fontWeight: 700, px: 0.75, pb: 1 }}>Draft pool additions</Typography>
      {rows == null || shelf == null || regional == null
        ? <Typography sx={{ px: 0.75, py: 1, fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>Loading</Typography>
        : (
          <>
            {rows.map(r => <AdditionForm key={`${r.id}:${r.wbsc_person_id}:${r.scout_person_id}:${r.position}`} row={r} shelf={shelf} regional={regional} onSaved={load} />)}
            <AdditionForm key={`new:${rows.length}`} row={null} shelf={shelf} regional={regional} onSaved={load} />
          </>
        )}
    </Box>
  )
}
