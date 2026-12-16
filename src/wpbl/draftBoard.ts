// The 2027 draft board's arithmetic, apart from the page so it can be pinned by tests.
import { DRAFT_ORDER_2027, DRAFT_ROUNDS, ROSTER_SEASON, tradedPicks } from './offseason2027'
import { battingFromCounts, pitchingFromCounts, plateAppearances, fmtRate, fmtTwo, type WpblBattingCounts, type WpblPitchingCounts } from './stats'
import { outsToIp } from './innings'
import type { WpblPlayer, WpblRosterMove } from './types'
import type { InternationalEvent } from '../intl/wbsc/international'

export interface MadePick { playerId: string | null; name: string; teamId: string }

/** One of the 40 picks: `pick` is its place within the round. */
export interface BoardCell {
  round: number
  pick: number
  /** Its place in the whole draft, 1 to 40: the number a draft is read by. */
  overall: number
  /** The team the draft order gave the pick to. */
  original: string
  /** Who holds it now, after trades. */
  holder: string
  /** Who was taken with it, once the league announces it. */
  taken?: MadePick
}

export interface DraftBoard {
  cells: BoardCell[]
  /** A drafted player's pick, by player id. */
  pickOf: Map<string, { round: number; pick: number; teamId: string }>
  /** The first pick not yet made; null once the draft is over. */
  next: BoardCell | null
}

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()

/**
 * Every pick in draft order, each with its holder and, once made, the player. A 'drafted' move
 * names its round and pick; a pool addition is not in wpbl_players, so its move carries a name and
 * no id, and the name is matched back to the addition (accents ignored) so its line links.
 */
export function draftBoard(moves: readonly WpblRosterMove[], players: readonly WpblPlayer[]): DraftBoard {
  const holder = new Map<string, string>()
  for (const t of tradedPicks(moves)) holder.set(`${t.round}:${t.original}`, t.holder)
  const byName = new Map(players.map(p => [norm(p.name), p.id]))
  const made = new Map<string, MadePick>()
  for (const m of moves) {
    if (m.season !== ROSTER_SEASON || m.kind !== 'drafted' || m.draft_round == null || m.draft_pick == null) continue
    const name = (m.player_name ?? '').trim()
    const playerId = m.player_id ?? (name ? byName.get(norm(name)) ?? null : null)
    const shown = playerId ? players.find(p => p.id === playerId)?.name ?? name : name
    made.set(`${m.draft_round}:${m.draft_pick}`, { playerId, name: shown, teamId: m.team_id })
  }
  const cells: DraftBoard['cells'] = []
  const pickOf: DraftBoard['pickOf'] = new Map()
  for (let round = 1; round <= DRAFT_ROUNDS; round++) {
    DRAFT_ORDER_2027.forEach((original, i) => {
      const pick = made.get(`${round}:${i + 1}`)
      cells.push({ round, pick: i + 1, overall: (round - 1) * DRAFT_ORDER_2027.length + i + 1, original, holder: holder.get(`${round}:${original}`) ?? original, ...(pick ? { taken: pick } : {}) })
      if (pick?.playerId) pickOf.set(pick.playerId, { round, pick: i + 1, teamId: pick.teamId })
    })
  }
  // The first open slot, not the one after the last made: the league can announce a later pick
  // before an earlier one, and the earlier one is still the pick on the clock.
  return { cells, pickOf, next: cells.find(c => !c.taken) ?? null }
}

const PITCHER = /^(P|[RL]HP)$/i
/** The least work on a player's other side worth a line: about three games' worth. */
const OFF_SIDE_PA = 10
const OFF_SIDE_OUTS = 9

/**
 * One line of numbers for a prospect. A returning player gets their 2026 regular season, pitching
 * first when the league lists them as a pitcher; a new player gets their latest national-team
 * event. Null when there is nothing to show.
 */
export function poolStatLine(
  p: Pick<WpblPlayer, 'pool'>,
  batting: WpblBattingCounts | undefined,
  pitching: WpblPitchingCounts | undefined,
  pos: string,
): string | null {
  if (p.pool) {
    const events: InternationalEvent[] = [...(p.pool.world_cup ?? []), ...(p.pool.regional ?? [])]
    const latest = events.sort((a, b) => b.year - a.year)[0]
    if (!latest) return null
    const line = intlLine(latest, pos)
    // Most WBSC event names carry their year; the rest get it in front.
    const name = latest.event.includes(String(latest.year)) ? latest.event : `${latest.year} ${latest.event}`
    return line ? `${name} (${latest.team_id}): ${line}` : null
  }
  const pitcherFirst = PITCHER.test(pos.split('/')[0])
  // A two-way label ("RHP/OF") shows both sides; otherwise the off side only when it is real work,
  // so a pitcher's one plate appearance does not read as a .000 hitter.
  const twoWay = pos.includes('/')
  const bat = batting && (!pitcherFirst || twoWay || plateAppearances(battingFromCounts(batting)) >= OFF_SIDE_PA) ? batLine(batting) : null
  const pit = pitching && (pitcherFirst || twoWay || pitching.outs >= OFF_SIDE_OUTS) ? pitLine(pitching) : null
  const parts = (pitcherFirst ? [pit, bat] : [bat, pit]).filter(Boolean)
  return parts.length ? `2026: ${parts.join('; ')}` : null
}

function batLine(c: WpblBattingCounts): string | null {
  const t = battingFromCounts(c)
  const pa = plateAppearances(t)
  if (!pa) return null
  return `${pa} PA, ${fmtRate(t.avg)}/${fmtRate(t.obp)}/${fmtRate(t.slg)}`
}

function pitLine(c: WpblPitchingCounts): string | null {
  if (!c.outs && !c.bf) return null
  const t = pitchingFromCounts(c)
  return `${outsToIp(c.outs)} IP, ${fmtTwo(t.era)} ERA, ${c.so} K`
}

function intlLine(e: InternationalEvent, pos: string): string | null {
  const pitcherFirst = PITCHER.test(pos.split('/')[0])
  const b = e.batting && e.batting.pa > 0 ? e.batting : null
  const pt = e.pitching && e.pitching.outs > 0 ? e.pitching : null
  const bat = b && (() => {
    const avg = b.ab ? b.h / b.ab : null
    const obpDen = b.ab + b.bb + b.hbp + b.sf
    const obp = obpDen ? (b.h + b.bb + b.hbp) / obpDen : null
    const slg = b.ab ? b.tb / b.ab : null
    return `${b.pa} PA, ${fmtRate(avg)}/${fmtRate(obp)}/${fmtRate(slg)}`
  })()
  const pit = pt && `${outsToIp(pt.outs)} IP, ${pt.er} ER, ${pt.so} K`
  const parts = (pitcherFirst ? [pit, bat] : [bat, pit]).filter(Boolean)
  return parts.length ? parts.join('; ') : null
}
