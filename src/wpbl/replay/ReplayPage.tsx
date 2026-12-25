import { useMemo, useState } from 'react'
import { Box, Typography } from '@mui/material'
import { TYPE_SCALE } from '../../ui/card'
import { FOCUS_RING } from '../../ui/interaction'
import { BOTTOM_NAV_SPACE } from '../BottomNav'
import { storedWinProb, type StoredReplay } from '../derive/storedReplay'
import { isModified } from '../../nav'
import { WPBL_GAMES_BASE, wpblReplayFromPath } from '../routes'
import type { WpblRunValuePlay } from '../types'
import WpblPage from '../WpblPage'
import { ReplayScreen, query, type Built } from './ReplayScreen'
import { replayOf, useReplayLeague, useReplayRows } from './replayRows'

// /wpbl/replay/<game>: one finished game played back, for anyone with the link (WPBL_REPLAYS in routes.ts).
//
// NO NOTES, the live ones or the scorers' (owner, Dec 24, 2026). They are not read here either, and the
// stored row that holds the live ones stays closed to everyone but the owner. The odds beside them are in
// odds/<game id>.json instead, written by `npm run replays -- --odds-files`.
// Odds that no longer match the plays are left off, where the admin tab would download every season.
const ODDS = import.meta.glob<Pick<StoredReplay, 'odds' | 'plays_key'>>('./odds/*.json', { import: 'default' })
const readOdds = async (gameId: string) => ODDS[`./odds/${gameId}.json`]?.().catch(() => null) ?? null

/** The page. */
export default function ReplayPage({ path, onNavigate }: { path: string; onNavigate: (to: string) => void }) {
  const { slug, gameId, title, date } = wpblReplayFromPath(path)!
  const boxScore = `${WPBL_GAMES_BASE}/${slug}`
  // The game opens over this page, which stops behind it.
  const [stopped, setStopped] = useState(0)
  const [moment] = useState(() => query('at'))
  const league = useReplayLeague()
  const rows = useReplayRows(gameId, readOdds)
  const game = league?.games.find(g => g.id === gameId) ?? null
  const built = useMemo((): Built | null => {
    if (!league || !game || !rows) return null
    const winProb = rows.more && storedWinProb(rows.more, rows.plays as unknown as WpblRunValuePlay[], game)
    return { points: winProb?.points ?? [], said: () => null, replay: replayOf({ league, game, rows, winProb, notes: [], scorerNotes: [] }) }
  }, [league, game, rows])

  return (
    <WpblPage title={title} measure="none" lede={(
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, mb: 1.5, fontSize: TYPE_SCALE.body }}>
        <Box component="span" sx={{ color: 'text.secondary' }}>{date}</Box>
        <Box component="a" href={boxScore}
          onClick={(e: React.MouseEvent) => { if (!isModified(e)) { e.preventDefault(); setStopped(n => n + 1); onNavigate(boxScore) } }} sx={{ color: 'var(--wpbl-accent-fg)', fontWeight: 700, ...FOCUS_RING }}>Box score</Box>
      </Box>
    )}>
      {/* The player's bar sticks above the section's, which floats over the foot of a phone's screen. */}
      <Box sx={{ '@media (max-width:600px)': { '--replay-foot': `calc(${BOTTOM_NAV_SPACE} + env(safe-area-inset-bottom, 0px))` } }}>
      {(league && !game) || built?.replay.frames.length === 0
        ? <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>No data</Typography>
        : <ReplayScreen key={built ? gameId : 'loading'} gameId={gameId} game={game} built={built} league={league} moment={moment} stopped={stopped} noNotes />}
      </Box>
    </WpblPage>
  )
}
