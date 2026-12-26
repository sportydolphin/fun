import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Autocomplete, Box, Button, FormControlLabel, MenuItem, Switch, TextField, Typography } from '@mui/material'
import { CARD_BORDER, TYPE_SCALE } from './ui'
import { fetchWpblAllPlayers, fetchDraftLive, readWpblRosterMoves, saveDraftLive, saveWpblRosterMove, deleteWpblRosterMove, ROSTER_MOVES_CHANGED_EVENT } from './api'
import { confirmMoveDelete } from './news/confirmMoveDelete'
import AdminDraftAlert from './AdminDraftAlert'
import { useRecordedMoves } from './useRosterMoves'
import { useForegroundInterval } from '../lib/foregroundInterval'
import { draftBoard, type BoardCell } from './draftBoard'
import { joinMoves, moveSubject } from './rosterMoveNames'
import { moveChoices, resolveTyped, type Choice } from './rosterMoveChoices'
import { CLUB_CITIES, DRAFT_POOL_RETURNING, ROSTER_SEASON } from './offseason2027'
import type { WpblPlayer, WpblRosterMove } from './types'

// /admin → Draft: the 40 picks, entered as they are announced. Trades, signings and releases stay
// under Rosters; a pick traded there changes who is on the clock here.
//
// MADE FOR THE KEYBOARD: the pick is the first one still open and the team is whoever holds it, so a
// pick is a few letters, Enter for the player and Enter to record. A NAME NOBODY HAS NEEDS THE
// BUTTON: Enter would turn a typo into a new person on the public board.

/** How soon a failed read is asked again: on draft night nobody should have to reload. */
const RETRY_MS = 5_000

const POOL_IDS = new Set(DRAFT_POOL_RETURNING.map(r => r.id))
const todayEt = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
const slotLabel = (c: BoardCell) =>
  `#${c.overall} ${CLUB_CITIES[c.holder] ?? c.holder}, round ${c.round}, pick ${c.pick}${c.holder === c.original ? '' : ` (from ${c.original})`}`

export default function AdminDraftConsole() {
  const recorded = useRecordedMoves(RETRY_MS)
  const [players, setPlayers] = useState<WpblPlayer[]>([])
  const [live, setLive] = useState<boolean | null>(null)
  const [slot, setSlot] = useState<number | null>(null)
  const [typed, setTyped] = useState('')
  const [option, setOption] = useState<Choice | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const [day, setDay] = useState(todayEt)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = () => {
    if (!players.length) void fetchWpblAllPlayers().then(p => { if (p.length) setPlayers(p) })
    if (live == null) void fetchDraftLive().then(v => setLive(was => was ?? v))
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once on opening; the interval asks again
  useEffect(load, [])
  useForegroundInterval(load, !players.length || live == null ? RETRY_MS : null)

  const moves = useMemo(() => joinMoves(recorded ?? [], players), [recorded, players])
  const board = useMemo(() => draftBoard(moves, players), [moves, players])
  const open = board.cells.filter(c => !c.taken)
  const cell = open.find(c => c.overall === slot) ?? board.next
  const choices = useMemo(() => {
    const pool = new Set(players.filter(p => p.pool || POOL_IDS.has(p.id)).map(p => p.id))
    const rank = (c: Choice) => (pool.has(c.key) ? 0 : 1)
    return cell ? moveChoices('drafted', cell.holder, moves, players).sort((a, b) => rank(a) - rank(b)) : []
  }, [cell, moves, players])

  const picks = useMemo(() => moves
    .filter(m => m.season === ROSTER_SEASON && m.kind === 'drafted')
    .sort((a, b) => b.id - a.id), [moves])
  // The night's picks share one link, so the last pick's stands until another is typed.
  const source = (link ?? picks[0]?.source_url ?? '').trim()
  const sourceOk = /^https:\/\/\S+$/.test(source)
  // Not before both reads are in: an empty board would offer the first pick again, and everyone
  // would be a new name.
  const loaded = recorded != null && players.length > 0
  const { chosen: matched, taken, named } = resolveTyped(loaded ? typed : '', choices, moves, players)
  // Two players can share a name: the one picked from the list wins over the first with it.
  const chosen = option && option.name === typed ? option : matched
  const ready = loaded && !!cell && sourceOk && !!day && !busy

  const save = async () => {
    if (!ready || !(chosen || named)) return
    setBusy(true); setError(null)
    const ok = await saveWpblRosterMove({
      season: ROSTER_SEASON, kind: 'drafted', team_id: cell.holder, from_team_id: null, trade_id: null, pick_team_id: null,
      ...moveSubject(chosen?.playerId ?? null, chosen?.name ?? typed, players),
      draft_round: cell.round, draft_pick: cell.pick, announced_on: day, source_url: source,
    })
    if (ok) { setTyped(''); setOption(null); setSlot(null) } else {
      // Another console may have filled the slot, or the save landed and its answer was lost: what is
      // recorded now says which, and moves this one on to the pick still open.
      const now = await readWpblRosterMoves(true)
      const filled = now?.some(m => m.season === ROSTER_SEASON && m.kind === 'drafted' && m.draft_round === cell.round && m.draft_pick === cell.pick)
      if (filled) window.dispatchEvent(new Event(ROSTER_MOVES_CHANGED_EVENT))
      setError(filled ? `#${cell.overall} is already recorded` : 'Not saved. The console has the reason.')
    }
    setBusy(false)
  }
  const submit = (e: FormEvent) => { e.preventDefault(); if (chosen) void save() }
  const remove = async (id: number) => {
    setBusy(true); setError(null)
    if (!await confirmMoveDelete(id, moves ?? [])) { setBusy(false); return }
    const ok = await deleteWpblRosterMove(id)
    setBusy(false)
    if (!ok) setError('Not removed. The console has the reason.')
  }
  const toggle = async (on: boolean) => {
    setBusy(true); setError(null)
    const ok = await saveDraftLive(on)
    setBusy(false)
    if (ok) setLive(on); else setError('Live switch not saved. The console has the reason.')
  }

  const nameOf = (m: WpblRosterMove) => players.find(p => p.id === m.player_id)?.name ?? m.player_name
  return (
    <Box sx={{ border: '1px solid', borderColor: CARD_BORDER, borderRadius: 2, p: 1.5, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
        <Typography component="h2" sx={{ fontSize: TYPE_SCALE.title, fontWeight: 700 }}>
          {ROSTER_SEASON} draft: {recorded == null ? '—' : board.cells.length - open.length} of {board.cells.length} picks
        </Typography>
        <FormControlLabel label="Live" sx={{ mr: 0 }}
          control={<Switch checked={live ?? false} disabled={live == null || busy} onChange={(_, on) => void toggle(on)} />} />
      </Box>
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 1.5 }}>
        <TextField size="small" label="Source link" value={link ?? picks[0]?.source_url ?? ''} onChange={e => setLink(e.target.value)}
          placeholder="https://" sx={{ flex: 1 }} error={source !== '' && !sourceOk} />
        <TextField size="small" label="Announced" type="date" value={day} onChange={e => setDay(e.target.value)}
          slotProps={{ inputLabel: { shrink: true } }} />
      </Box>
      {recorded != null && !cell ? <Typography sx={{ fontSize: TYPE_SCALE.body }}>All picks recorded</Typography> : (
        <Box component="form" onSubmit={submit} sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: { sm: 'flex-start' }, gap: 1.5 }}>
          <TextField select size="small" label="Pick" value={recorded != null && cell ? cell.overall : ''} sx={{ minWidth: 230 }}
            onChange={e => setSlot(Number(e.target.value))}>
            {open.map(c => <MenuItem key={c.overall} value={c.overall}>{slotLabel(c)}</MenuItem>)}
          </TextField>
          {/* Not `freeSolo`: with it Enter takes the letters typed over the player highlighted. */}
          <Autocomplete autoHighlight clearOnBlur={false} noOptionsText="No players" size="small" sx={{ flex: 1 }} options={choices} value={option} inputValue={typed}
            getOptionLabel={o => o.name} getOptionKey={o => o.key}
            isOptionEqualToValue={(a, b) => a.key === b.key}
            onInputChange={(_, v) => setTyped(v)} onChange={(_, v) => setOption(v)}
            renderInput={params => <TextField {...params} label="Player" error={taken}
              helperText={taken ? 'Already on a roster' : named ? 'New name' : undefined} />} />
          {named && !chosen
            ? <Button variant="outlined" disabled={!ready} onClick={() => void save()}>Record new name</Button>
            : <Button type="submit" variant="contained" disabled={!ready || !chosen}>Record pick</Button>}
        </Box>
      )}
      {error && <Typography role="alert" sx={{ color: 'error.main', fontSize: TYPE_SCALE.body }}>{error}</Typography>}
      <AdminDraftAlert />
      {picks.map(m => {
        const c = board.cells.find(x => x.round === m.draft_round && x.pick === m.draft_pick)
        return (
          <Box key={m.id} sx={{ display: 'flex', alignItems: 'center', gap: 1, borderTop: '1px solid', borderColor: 'divider', pt: 0.75 }}>
            <Typography sx={{ flex: 1, minWidth: 0, fontSize: TYPE_SCALE.body }}>
              #{c?.overall} {CLUB_CITIES[m.team_id] ?? m.team_id}: {nameOf(m)}
            </Typography>
            <Button size="small" disabled={busy} aria-label={`Remove ${nameOf(m)}`} onClick={() => void remove(m.id)}>Remove</Button>
          </Box>
        )
      })}
    </Box>
  )
}
