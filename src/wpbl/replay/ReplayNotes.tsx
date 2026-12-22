import { useMemo, useState } from 'react'
import { Box, Typography } from '@mui/material'
import type { LiveNote, NotePlace } from '../../league/liveNotes'
import { shortDate } from '../../lib/format'
import { FilterChip } from '../../ui/FilterChip'
import { Chevron, TYPE_SCALE } from '../../ui/card'
import { INSET_FOCUS_RING, TAPPABLE, pressable } from '../../ui/interaction'
import { WPBL_TEAMS } from '../constants'
import { notesAt, type GameReplay } from '../derive/gameReplay'
import { parsePlay } from '../derive/playByPlay'
import { wpblGamePath } from '../routes'
import type { WpblGame, WpblRunValuePlay, WpblTeam } from '../types'

const mark = (n: LiveNote) => (n.inning == null ? '' : `${n.half === 'top' ? '▲' : '▼'}${n.inning}`)

/** The notes up at a moment, newest first, each opening onto the earlier plays that prove it. */
export function ReplayNotes({ replay, gameId, at, top, onTop, onOpen, games, teams, plays }: {
  replay: GameReplay | null
  gameId: string
  /** The last frame that has finished moving. */
  at: number
  /** Top notes only, what fans see, or every note, what a broadcaster would. */
  top: boolean
  onTop: (top: boolean) => void
  /** A note was opened, so somebody is reading: the player pauses. */
  onOpen: () => void
  games: WpblGame[]
  teams: WpblTeam[]
  plays: readonly WpblRunValuePlay[]
}) {
  const [open, setOpen] = useState<string | null>(null)
  const notes = replay ? notesAt(replay, at, top) : []
  const playOf = useMemo(() => new Map(plays.map(p => [`${p.game_id}|${p.sequence}`, p])), [plays])
  const gameOf = useMemo(() => new Map(games.map(g => [g.id, g])), [games])
  const abbr = (id: string) => WPBL_TEAMS[id]?.abbr ?? id

  const proof = (b: NotePlace) => {
    const g = gameOf.get(b.game_id)
    const play = b.sequence == null ? undefined : playOf.get(`${b.game_id}|${b.sequence}`)
    // An earlier game's score is known by now. This game's is the ending.
    const score = g && g.id !== gameId ? `${abbr(g.away_team_id)} ${g.away_score}, ${abbr(g.home_team_id)} ${g.home_score}` : 'This game'
    const said = play?.narrative ? parsePlay(play.narrative.replace(/\s*\(\d-\d[^)]*\)/, ''), play.batter_name ?? null) : null
    return {
      href: g ? `${wpblGamePath(g, teams, games)}${b.sequence == null ? '' : `#play-${b.sequence}`}` : undefined,
      text: said ? [said.who, said.what].filter(Boolean).join(' ') : score,
    }
  }

  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 1.5, py: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
        <Typography component="h2" sx={{ mr: 'auto', fontSize: TYPE_SCALE.title, fontWeight: 800 }}>Notes</Typography>
        <FilterChip active={top} onClick={() => onTop(true)}>Top notes</FilterChip>
        <FilterChip active={!top} onClick={() => onTop(false)}>All notes</FilterChip>
      </Box>
      {replay && notes.length === 0 && (
        <Typography sx={{ px: 1.5, py: 1.25, fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>No notes yet</Typography>
      )}
      {notes.map(({ note: n, from }, i) => {
        const isOpen = open === n.key
        const more = n.beforeTotal - n.before.length
        const row = { display: 'flex', gap: 1, px: 1.5, py: 1, alignItems: 'baseline' } as const
        const body = (
          <>
            <Typography component="span" sx={{ width: '1.7rem', flexShrink: 0, fontSize: TYPE_SCALE.meta, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{mark(n)}</Typography>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: n.feed ? 700 : 500, lineHeight: 1.4 }}>{n.text}</Typography>
              {n.detail && <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', lineHeight: 1.4 }}>{n.detail}</Typography>}
            </Box>
            {n.before.length > 0 && <Chevron open={isOpen} />}
          </>
        )
        return (
          <Box key={n.key} data-note={n.key} sx={{
            borderTop: i ? '1px solid' : 'none', borderColor: 'divider',
            // Just in. styles.css stops the slide for a reader who asked for less motion.
            ...(from === at ? {
              bgcolor: 'action.selected', boxShadow: 'inset 3px 0 0 var(--wpbl-accent-fg)',
              '@keyframes replay-note': { from: { transform: 'translateY(-0.5rem)', opacity: 0 }, to: { transform: 'none', opacity: 1 } },
              animation: 'replay-note 320ms ease-out',
            } : {}),
          }}>
            {n.before.length > 0
              ? (
                <Box {...pressable(() => { if (!isOpen) onOpen(); setOpen(isOpen ? null : n.key) })} aria-expanded={isOpen}
                  sx={{ ...row, cursor: 'pointer', ...TAPPABLE, ...INSET_FOCUS_RING }}>{body}</Box>
              )
              : <Box sx={row}>{body}</Box>}
            {isOpen && (
              <Box component="ul" aria-label="Earlier" sx={{ m: 0, pl: '3.2rem', pr: 1.5, pb: 1, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                {[...n.before].reverse().map((b, j) => {
                  const p = proof(b)
                  return (
                    <Box component="li" key={`${b.game_id}|${b.sequence}|${j}`} sx={{ fontSize: TYPE_SCALE.meta, lineHeight: 1.4 }}>
                      <Box component="a" href={p.href} target="_blank" rel="noopener noreferrer" sx={{ color: 'var(--wpbl-accent-fg)', fontWeight: 700 }}>{shortDate(b.date)}</Box>
                      {' '}{p.text}
                    </Box>
                  )
                })}
                {more > 0 && <Box component="li" sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>{more} more</Box>}
              </Box>
            )}
          </Box>
        )
      })}
    </>
  )
}
