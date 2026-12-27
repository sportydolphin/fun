import { useCallback, useEffect, useMemo, useState } from 'react'
import { Autocomplete, Box, Button, TextField, Typography } from '@mui/material'
import { CARD_BORDER, TYPE_SCALE } from './ui'
import { fetchWpblAllPlayers } from './api'
import { approvePlayerLinks, readPlayerLinkRows, refusePlayerLink, setPlayerLink } from './api/playerLinks'
import { cleanPlayerLink, LINK_LABELS, LINK_NETWORKS, playerLinkName, type LinkNetwork } from './playerLinks'
import type { PlayerLinkRow } from './derive/playerLinkSync'
import type { WpblPlayer } from './types'

// /admin → Rosters → Player links: what the daily sync proposed (scripts/sync-wpbl-player-links.ts),
// and the owner's own entries. Nothing proposed is public until approved here, because a mistyped
// handle is usually a real account belonging to somebody else.

const toReview = (r: PlayerLinkRow) => !r.manual && r.proposed_url != null && r.proposed_url !== r.reviewed_url

const Outside = ({ url }: { url: string }) => (
  <Box component="a" href={url} target="_blank" rel="noopener noreferrer" sx={{ color: 'primary.main', overflowWrap: 'anywhere' }}>
    {playerLinkName(url)}
  </Box>
)

function LinkField({ playerId, network, row, onSaved }: {
  playerId: string; network: LinkNetwork; row: PlayerLinkRow | undefined; onSaved: (ok: boolean) => void
}) {
  const [text, setText] = useState(row?.url ?? '')
  const [busy, setBusy] = useState(false)
  const url = cleanPlayerLink(network, text)
  const bad = text.trim() !== '' && !url
  const save = async (next: string | null) => {
    setBusy(true)
    const ok = await setPlayerLink(playerId, network, next)
    setBusy(false)
    onSaved(ok)
  }
  return (
    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
      <TextField size="small" label={LINK_LABELS[network]} value={text} onChange={e => setText(e.target.value)} error={bad} sx={{ flex: 1, minWidth: 0 }} />
      <Button variant="outlined" disabled={busy || !url || url === row?.url} onClick={() => void save(url)}>Save</Button>
      <Button disabled={busy || !row || (row.manual && !row.url)} onClick={() => void save(null)}>Hide</Button>
    </Box>
  )
}

export default function AdminPlayerLinks() {
  const [rows, setRows] = useState<PlayerLinkRow[] | null>(null)
  const [players, setPlayers] = useState<WpblPlayer[] | null>(null)
  const [picked, setPicked] = useState<WpblPlayer | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const load = useCallback(() => readPlayerLinkRows().then(setRows), [])
  useEffect(() => {
    void load()
    void fetchWpblAllPlayers().then(p => setPlayers([...p].sort((a, b) => a.name.localeCompare(b.name))))
  }, [load])

  const done = (ok: boolean) => { setError(!ok); if (ok) void load() }
  const run = async (write: Promise<boolean>) => { setBusy(true); done(await write); setBusy(false) }

  const groups = useMemo(() => (players ?? []).flatMap(player => {
    const own = LINK_NETWORKS.flatMap(n => (rows ?? []).filter(r => r.player_id === player.id && r.network === n && toReview(r)))
    return own.length ? [{ player, own }] : []
  }), [players, rows])
  const review = groups.flatMap(g => g.own)
  const problems = (rows ?? []).filter(r => r.problem && !r.manual)
  const nameOf = (id: string) => players?.find(p => p.id === id)?.name ?? id

  return (
    <Box sx={{ border: '1px solid', borderColor: CARD_BORDER, borderRadius: 2, p: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 0.75, pb: 1 }}>
        <Typography sx={{ flex: 1, fontSize: TYPE_SCALE.title, fontWeight: 700 }}>Player links</Typography>
        {review.length > 0 && (
          <Button variant="outlined" disabled={busy} onClick={() => void run(approvePlayerLinks(review))}>Approve all ({review.length})</Button>
        )}
      </Box>
      {error && <Typography sx={{ px: 0.75, pb: 1, color: 'error.main', fontSize: TYPE_SCALE.body }}>Not saved. The console has the reason.</Typography>}
      {rows == null || players == null
        ? <Typography sx={{ px: 0.75, py: 1, fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>Loading</Typography>
        : (
          <>
            {review.length === 0 && <Typography sx={{ px: 0.75, pb: 1, fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>Nothing to review</Typography>}
            {groups.map(({ player, own }) => (
              <Box key={player.id} sx={{ px: 0.75, py: 0.75, borderTop: '1px solid', borderColor: 'divider' }}>
                <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700 }}>{player.name}</Typography>
                {own.map(r => (
                  <Box key={r.network} sx={{ display: 'flex', alignItems: 'center', gap: 1, fontSize: TYPE_SCALE.body }}>
                    <Box sx={{ width: '5.5rem', flexShrink: 0, color: 'text.secondary' }}>{LINK_LABELS[r.network]}</Box>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Outside url={r.proposed_url!} />
                      {r.url && <Box component="span" sx={{ color: 'text.secondary' }}> (now <Outside url={r.url} />)</Box>}
                    </Box>
                    <Button size="small" disabled={busy} aria-label={`Approve ${player.name}, ${LINK_LABELS[r.network]}`} onClick={() => void run(approvePlayerLinks([r]))}>Approve</Button>
                    <Button size="small" disabled={busy} aria-label={`Refuse ${player.name}, ${LINK_LABELS[r.network]}`} onClick={() => void run(refusePlayerLink(r))}>Refuse</Button>
                  </Box>
                ))}
              </Box>
            ))}
            {problems.length > 0 && (
              <Box sx={{ px: 0.75, py: 1, borderTop: '1px solid', borderColor: 'divider', fontSize: TYPE_SCALE.body }}>
                <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700 }}>Not an account</Typography>
                {problems.map(r => (
                  <Box key={`${r.player_id}|${r.network}`} sx={{ overflowWrap: 'anywhere' }}>
                    {nameOf(r.player_id)} · {LINK_LABELS[r.network]} · <Box component="span" sx={{ color: 'text.secondary' }}>{r.problem}</Box>
                  </Box>
                ))}
              </Box>
            )}
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, px: 0.75, py: 1, borderTop: '1px solid', borderColor: 'divider' }}>
              <Autocomplete size="small" options={players} value={picked} getOptionLabel={p => p.name} getOptionKey={p => p.id}
                isOptionEqualToValue={(a, b) => a.id === b.id} onChange={(_, p) => setPicked(p)}
                renderInput={params => <TextField {...params} label="Edit a player" />} />
              {picked && LINK_NETWORKS.map(n => {
                const row = rows.find(r => r.player_id === picked.id && r.network === n)
                return <LinkField key={`${picked.id}|${n}|${row?.url}|${row?.manual}`} playerId={picked.id} network={n} row={row} onSaved={done} />
              })}
            </Box>
          </>
        )}
    </Box>
  )
}
