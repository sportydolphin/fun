import { useMemo, useState } from 'react'
import { Box, TextField, Typography } from '@mui/material'
import { TeamBadge, TYPE_SCALE, FOCUS_RING, hoverOnly } from '../ui'
import { moveLabel, type Transaction } from '../offseason2027'
import type { WpblPlayer, WpblTeam } from '../types'
import { transactionMatches, transactionNames } from './attach'
import { newsDay } from './ui'

// The editor's roster-move picker. Was a row of chips holding the 16 newest moves by day and surname
// only ("Nov 21 · Zettlemoyer"), with no team and no way to reach an older one. Now every move, searchable by
// player, team or kind, each row drawn as the feed draws it, the attached ones on top.

const SHOWN = 8

export function TransactionPicker({ all, isOn, onToggle, players, teams, disabled }: {
  all: readonly Transaction[]
  isOn: (t: Transaction) => boolean
  onToggle: (t: Transaction) => void
  players: WpblPlayer[] | null
  teams: readonly WpblTeam[]
  disabled: boolean
}) {
  const [q, setQ] = useState('')
  const [more, setMore] = useState(false)
  const byId = useMemo(() => new Map((players ?? []).map(p => [p.id, p])), [players])
  const on = all.filter(isOn)
  const rest = all.filter(t => !isOn(t) && transactionMatches(t, q, byId, teams))
  const shown = more || q.trim() ? rest : rest.slice(0, SHOWN)
  return (
    <Box sx={{ mb: 1.5 }}>
      {on.length > 0 && (
        <Box component="ul" aria-label="Attached" sx={{ listStyle: 'none', p: 0, m: 0, mb: 1 }}>
          {on.map(t => <PickRow key={t.key} t={t} on disabled={disabled} onToggle={onToggle} byId={byId} teams={teams} />)}
        </Box>
      )}
      {!disabled && (
        <>
          <TextField label="Find a move" placeholder="Player, team or kind" value={q} onChange={e => setQ(e.target.value)}
            size="small" fullWidth sx={{ maxWidth: '28rem', mb: 0.5 }} />
          <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
            {shown.length === 0
              ? <Typography component="li" sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', py: 1 }}>No moves</Typography>
              : shown.map(t => <PickRow key={t.key} t={t} on={false} disabled={disabled} onToggle={onToggle} byId={byId} teams={teams} />)}
          </Box>
          {!more && !q.trim() && rest.length > SHOWN && (
            <Box component="button" type="button" onClick={() => setMore(true)} sx={{
              all: 'unset', cursor: 'pointer', mt: 0.5, fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'var(--wpbl-accent-fg)', ...FOCUS_RING,
            }}>
              All {rest.length} moves
            </Box>
          )}
        </>
      )}
    </Box>
  )
}

function PickRow({ t, on, disabled, onToggle, byId, teams }: {
  t: Transaction; on: boolean; disabled: boolean; onToggle: (t: Transaction) => void
  byId: Map<string, WpblPlayer>; teams: readonly WpblTeam[]
}) {
  const first = t.legs[0]
  const team = teams.find(x => x.id === (first.kind === 'pick' ? first.to : first.move.team_id))
  const sub = t.trade ? 'Trade' : moveLabel(first.move)
  return (
    <Box component="li" sx={{ borderTop: '1px solid', borderColor: 'divider', '&:first-of-type': { borderTop: 0 } }}>
      <Box component="button" type="button" disabled={disabled} aria-pressed={on} onClick={() => onToggle(t)} sx={{
        all: 'unset', boxSizing: 'border-box', width: '100%', display: 'flex', alignItems: 'center', gap: 1,
        py: 0.75, px: 0.75, borderRadius: 1.5, cursor: disabled ? 'default' : 'pointer',
        ...(disabled ? {} : hoverOnly({ bgcolor: 'action.hover' })), ...FOCUS_RING,
      }}>
        <Box aria-hidden sx={{
          width: '1.25rem', height: '1.25rem', flexShrink: 0, borderRadius: 1, border: '2px solid',
          borderColor: on ? 'var(--wpbl-accent-solid)' : 'text.secondary', bgcolor: on ? 'var(--wpbl-accent-solid)' : 'transparent',
          color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: TYPE_SCALE.caption, fontWeight: 900,
        }}>{on ? '✓' : ''}</Box>
        {team ? <TeamBadge team={team} size={22} /> : <Box sx={{ width: '1.375rem', flexShrink: 0 }} />}
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography noWrap sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700 }}>{transactionNames(t, byId)}</Typography>
          <Typography noWrap sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>{sub}</Typography>
        </Box>
        <Typography sx={{ flexShrink: 0, fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary' }}>{newsDay(t.announced_on)}</Typography>
      </Box>
    </Box>
  )
}
