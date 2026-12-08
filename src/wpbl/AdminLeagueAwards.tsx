import { useEffect, useMemo, useState } from 'react'
import { Autocomplete, Box, Button, MenuItem, TextField, Typography } from '@mui/material'
import { CARD_BORDER, TYPE_SCALE } from './ui'
import { fetchWpblAllPlayers, fetchWpblTeams } from './api'
import { clearWpblLeagueAwardWinner, saveWpblLeagueAwardWinner } from './api/leagueAwards'
import { LEAGUE_AWARDS_SEASON, leagueAwardResults, revealLabel, type LeagueAwardResult } from './leagueAwards'
import { useLeagueAwardWinners } from './useLeagueAwards'
import { club2026 } from './offseason2027'
import type { WpblPlayer, WpblTeam } from './types'

// /admin → Awards: name each of the league's awards the morning it is revealed. Saving publishes
// at once (Home's card, /wpbl/awards, the winner's player page, search); no pull request.
//
// THE TEAM IS THE ONE THEY WON IT FOR. It starts on the player's 2026 team, which an offseason
// trade may have changed since, and can be set by hand for anyone the 2026 rosters do not list.

function AwardRow({ award, players, teams, source }: {
  award: LeagueAwardResult
  players: WpblPlayer[]
  teams: WpblTeam[]
  source: string
}) {
  // Opens on the recorded winner; the parent's key remounts the row when the read changes it.
  const [pick, setPick] = useState<WpblPlayer | null>(() => players.find(p => p.id === award.winner) ?? null)
  const [team, setTeam] = useState(award.teamId ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const choose = (p: WpblPlayer | null) => {
    setPick(p)
    setTeam(p ? club2026(p.id) ?? p.team_id ?? '' : '')
  }
  const dirty = (pick?.id ?? null) !== award.winner || (team || null) !== award.teamId
  const save = async () => {
    if (!pick) return
    setBusy(true); setError(null)
    const ok = await saveWpblLeagueAwardWinner({
      season: LEAGUE_AWARDS_SEASON, award_id: award.id, player_id: pick.id, team_id: team || null,
      source_url: /^https:\/\/\S+$/.test(source.trim()) ? source.trim() : null,
    })
    setBusy(false)
    if (!ok) setError('Not saved. The console has the reason.')
  }
  const clear = async () => {
    setBusy(true); setError(null)
    const ok = await clearWpblLeagueAwardWinner(LEAGUE_AWARDS_SEASON, award.id)
    setBusy(false)
    if (!ok) setError('Not removed. The console has the reason.')
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, px: 0.75, py: 1, borderTop: '1px solid', borderColor: 'divider' }}>
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
        <Typography sx={{ flex: 1, minWidth: 0, fontSize: TYPE_SCALE.body, fontWeight: 700 }}>{award.title}</Typography>
        <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>{revealLabel(award.revealOn)}</Typography>
      </Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
        <Autocomplete size="small" sx={{ flex: '1 1 220px' }} options={players} value={pick}
          getOptionLabel={p => p.name} isOptionEqualToValue={(a, b) => a.id === b.id}
          onChange={(_, p) => choose(p)}
          renderInput={params => <TextField {...params} label="Winner" />} />
        <TextField select size="small" label="Team" value={team} onChange={e => setTeam(e.target.value)} sx={{ minWidth: 150 }}>
          <MenuItem value="">None</MenuItem>
          {teams.map(t => <MenuItem key={t.id} value={t.id}>{t.city}</MenuItem>)}
        </TextField>
        <Button variant="outlined" disabled={busy || !pick || !dirty} onClick={save}>Save</Button>
        <Button disabled={busy || !award.winner} onClick={clear}>Clear</Button>
      </Box>
      {error && <Typography sx={{ color: 'error.main', fontSize: TYPE_SCALE.body }}>{error}</Typography>}
    </Box>
  )
}

export default function AdminLeagueAwards() {
  const [teams, setTeams] = useState<WpblTeam[]>([])
  const [players, setPlayers] = useState<WpblPlayer[]>([])
  const [source, setSource] = useState('')
  const { read } = useLeagueAwardWinners()

  useEffect(() => {
    Promise.all([fetchWpblTeams(), fetchWpblAllPlayers()]).then(([t, p]) => {
      setTeams([...t].sort((a, b) => a.sort_order - b.sort_order))
      setPlayers([...p].sort((a, b) => a.name.localeCompare(b.name)))
    })
  }, [])
  const results = useMemo(() => (read ? leagueAwardResults(read) : []), [read])

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <TextField size="small" label="Source link (optional)" value={source} onChange={e => setSource(e.target.value)}
        placeholder="https://" error={source !== '' && !/^https:\/\/\S+$/.test(source.trim())} />
      <Box sx={{ border: '1px solid', borderColor: CARD_BORDER, borderRadius: 2, p: 1 }}>
        <Typography sx={{ fontSize: TYPE_SCALE.title, fontWeight: 700, px: 0.75, pb: 1 }}>
          {LEAGUE_AWARDS_SEASON} WPBL Awards
        </Typography>
        {read == null || players.length === 0
          ? <Typography sx={{ px: 0.75, py: 1, fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>Loading</Typography>
          : results.map(a => <AwardRow key={`${a.id}:${a.winner}:${a.teamId}`} award={a} players={players} teams={teams} source={source} />)}
      </Box>
    </Box>
  )
}
