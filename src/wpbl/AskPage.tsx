// /wpbl/ask/<the question in words>: one search answer as a page of its own (Dec 7, 2026). Why
// answers have pages, and how an address is written and read, is in routes.ts (WPBL_ASK_BASE) and
// ask.ts.
//
// THE SAME ANSWER AS THE SEARCH BOX, FROM THE SAME CODE. The ranking is `wpblLeaderTop` over
// `loadWpblBoard`, which the box's ranking rows and their preview card read, so a page can never
// name a different leader than the row that links to it.
// The board is the stored seasons when they are current and the lines otherwise, as in search.
//
// INDEXED ONLY IN THE CURATED SET (`askIndexed` in ask.ts): the current season's league-wide
// rankings at their canonical address, which are also the sitemap's answer pages and the ones the
// edge fills a preview for. Everything else works and shares, and says noindex.
import { useEffect, useMemo, useState } from 'react'
import { Typography } from '@mui/material'
import {
  fetchWpblAllPlayers, getCachedWpblAllPlayers, fetchWpblSchedule, getCachedWpblSchedule,
  fetchWpblTeams, getCachedWpblTeams,
} from './api'
import { askClubs, askDescription, askIndexed, askLeaderAsk, askSlugFor, askTitle, readAskSlug, type WpblAskLeader } from './ask'
import { boardNeeds, boardTeamOf, loadWpblBoard, wpblLeaderTop, type WpblBoard } from './searchAnswers'
import { leaderHref } from '../finderSearch'
import { countsInStandings, currentSeason, seasonsOnRecord, seasonOf } from './season'
import { useEraBasis } from './EraBasisContext'
import { WpblLinkProvider, useWpblPlayerLink } from './LinkContext'
import { wpblAskPath, wpblAskSlugFromPath, wpblPlayerPath } from './routes'
import { PlayerPortrait, TYPE_SCALE } from './ui'
import { WPBL_TEAMS } from './constants'
import { SECTION_CAPTION_SX } from './cardParts'
import { LeaderCard, LeaderCardSkeleton, PORTRAIT_PX } from '../ui/leaders'
import { TextGhost } from '../ui/card'
import WpblPage from './WpblPage'
import { setDynamicSeo } from '../seo'
import { outsToIp } from '../league/innings'
import { shortDate } from '../lib/format'
import type { WpblGame, WpblPlayer, WpblTeam } from './types'

/** Rows on the page: twice the search card's five, and still a list rather than the Stats table. */
const SHOWN = 10

const teamNameOf = (teams: readonly { id: string; name: string }[]) => (id: string) =>
  teams.find(t => t.id === id)?.name ?? null

export default function AskPage({ path, onNavigate }: { path: string; onNavigate: (to: string) => void }) {
  const [games, setGames] = useState<WpblGame[]>(() => getCachedWpblSchedule() ?? [])
  const [teams, setTeams] = useState<WpblTeam[]>(() => getCachedWpblTeams() ?? [])
  const [players, setPlayers] = useState<WpblPlayer[]>(() => getCachedWpblAllPlayers() ?? [])
  const [loaded, setLoaded] = useState(() => !!(getCachedWpblSchedule() && getCachedWpblTeams() && getCachedWpblAllPlayers()))

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchWpblSchedule(), fetchWpblTeams(), fetchWpblAllPlayers()])
      .then(([g, t, p]) => { if (!cancelled) { setGames(g); setTeams(t); setPlayers(p) } })
      .catch(() => { /* the "No data" state below is the error path */ })
      .finally(() => { if (!cancelled) setLoaded(true) })
    return () => { cancelled = true }
  }, [])

  // The bundled teams until the read lands: the four are fixed for a season, so the heading can be
  // drawn on the first frame rather than growing a team name when the read arrives.
  const teamList = teams.length > 0 ? teams : Object.values(WPBL_TEAMS)
  const clubs = useMemo(() => askClubs(teamList), [teamList])
  const slug = wpblAskSlugFromPath(path) ?? ''
  const ask = useMemo(() => readAskSlug(slug, clubs), [slug, clubs])
  const onRecord = loaded && ask != null && seasonsOnRecord(games).includes(ask.season)
  const missing = ask == null || (loaded && !onRecord)

  return (
    <WpblLinkProvider roster={players} schedule={games} teams={teams}>
      {missing || !ask
        ? <WpblPage title="No answer"><Typography sx={{ color: 'text.secondary', fontSize: TYPE_SCALE.body }}>No data</Typography></WpblPage>
        : <Answer ask={ask} slug={slug} clubs={clubs} games={games} teams={teams} teamList={teamList} players={players} ready={onRecord} onNavigate={onNavigate} />}
    </WpblLinkProvider>
  )
}

function Answer({ ask, slug, clubs, games, teams, teamList, players, ready, onNavigate }: {
  ask: WpblAskLeader
  slug: string
  clubs: ReturnType<typeof askClubs>
  games: WpblGame[]
  teams: WpblTeam[]
  teamList: readonly { id: string; name: string }[]
  players: WpblPlayer[]
  /** The schedule, teams and players have landed and the season is one on record. */
  ready: boolean
  onNavigate: (to: string) => void
}) {
  const title = askTitle(ask, teamNameOf(teamList))
  const canonical = useMemo(() => askSlugFor(ask, clubs), [ask, clubs])
  const { fmtEra, basis: eraBasis } = useEraBasis()
  const [board, setBoard] = useState<WpblBoard | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!ready) return
    let cancelled = false
    setBoard(null); setFailed(false)
    loadWpblBoard(
      { season: ask.season, schedule: games, players, teams, fmtEra, eraBasis, scope: ask.post ? 'postseason' : 'regular' },
      boardNeeds({ [ask.side]: ask.sort }),
    ).then(b => { if (!cancelled) setBoard(b) }, () => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true }
  }, [ready, ask, games, players, teams, fmtEra, eraBasis])

  const leaderAsk = useMemo(() => askLeaderAsk(ask), [ask])
  const top = board ? wpblLeaderTop(leaderAsk, players, board, SHOWN) : null

  // The tags, once the question is read: its own title, the canonical spelling of the address so
  // every phrasing that reads as this ranking is one page to a search engine, and the top three in
  // the description, worded as the edge words them (`askDescription`).
  const base = wpblAskPath(slug)
  // A variant spelling of an indexed ranking is not noindex: its canonical already names the page to
  // index, and Google reads noindex beside a canonical as a conflict it may resolve against both.
  const indexed = ready && askIndexed(ask, currentSeason(games))
  const description = askDescription(title, top?.rows ?? [])
  useEffect(() => {
    setDynamicSeo({ path: base, seo: {
      title: `${title} | WPBL | sportydolphin.fun`, description,
      ...(canonical ? { canonical: wpblAskPath(canonical) } : {}), noindex: !indexed,
    } })
    return () => setDynamicSeo(null)
  }, [base, title, description, canonical, indexed])
  const col = board?.columns[ask.side].find(c => c.key === ask.sort) ?? null
  const qualified = !!(col?.rate && board?.qual.active)
  const floor = board && ask.side === 'pitching' ? `${outsToIp(board.qual.minOuts)} IP` : board ? `${board.qual.minPa} PA` : ''
  const through = useMemo(() => {
    const finals = games.filter(g => g.status === 'final' && seasonOf(g) === ask.season)
      .filter(g => countsInStandings(g) !== ask.post)
    const last = finals.reduce<string | null>((m, g) => (m == null || g.game_date > m ? g.game_date : m), null)
    return last ? shortDate(last) : null
  }, [games, ask])

  // The Stats board this ranking is, for "See all": the same link the search row opens.
  const statsHref = useMemo(() => {
    const href = leaderHref('wpbl', { side: ask.side, field: ask.field, dir: ask.dir, season: ask.season, career: false, ...(ask.post ? { post: true } : {}) })
    if (!href || !ask.teamId) return href
    const url = new URL(href, 'https://x')
    url.searchParams.set('team', ask.teamId.toLowerCase())
    return `${url.pathname}?${url.searchParams}`
  }, [ask])

  const playerLink = useWpblPlayerLink()
  const openPlayer = (p: WpblPlayer) => onNavigate(wpblPlayerPath(p, players))
  const byId = useMemo(() => new Map(players.map(p => [p.id, p])), [players])
  const loading = !board && !failed

  return (
    <WpblPage title={title} maxWidth="36rem">
      {loading
        ? <LeaderCardSkeleton title={col?.label ?? ask.sort.toUpperCase()} rows={SHOWN} seeAll={!!statsHref} />
        : <LeaderCard
            title={top?.column ?? col?.label ?? ''}
            empty="No data"
            seeAll={statsHref ? { href: statsHref, onClick: () => onNavigate(statsHref) } : undefined}
            items={(top?.rows ?? []).map(r => {
              const p = byId.get(r.id) ?? null
              const rank = Number(r.place.replace('T-', ''))
              return {
                key: r.id, rank, tied: r.place.startsWith('T-'), name: r.name, value: r.value,
                // The ring is the team that season, which an offseason move does not change.
                portrait: <PlayerPortrait name={r.name} teamId={p && board ? boardTeamOf(board, p) : null} size={PORTRAIT_PX} />,
                linkProps: p ? playerLink(p, openPlayer) : undefined,
              }
            })} />}
      <Typography sx={{ ...SECTION_CAPTION_SX, mt: 1 }}>
        {loading
          ? <TextGhost>Qualified: 00 PA · Through Sep 00</TextGhost>
          : [qualified ? `Qualified: ${floor}` : null, through ? `Through ${through}` : null].filter(Boolean).join(' · ') || ' '}
      </Typography>
    </WpblPage>
  )
}
