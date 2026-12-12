// /wpbl/pitches' address bar: every choice on the page, so a view can be sent to someone and Back
// returns to it. Pure, so the tests can pin the round trip.
//
// PLAYERS BY SLUG, the same slug as their page (`wpblPlayerSlug`), so a shared link reads as names.
// `?pitchers=` or `?batters=` says the view as well as who is in it. A bare page shows the season's
// busiest pitcher (`?role=batter`, the busiest batter); an EMPTY list (`?pitchers=`) is a reader who
// took everyone off, which must stay empty on a reload rather than putting the default back.
//
// Only what differs from the default is written, so the plain page keeps a bare /wpbl/pitches, and
// any parameter this page does not own (`?season=`) is kept.

import { COUNT_FILTERS, RESULT_FILTERS, type CountFilter, type ResultFilter, type Hand } from './derive/pitchExplorer'
import { TYPE_ORDER } from './pitchPalette'
import type { SeasonScope } from './season'

export type ExplorerRole = 'pitcher' | 'batter'
export type ColorBy = 'type' | 'result' | 'player'
export type SplitBy = 'none' | 'player' | 'type'
export type ExplorerView = 'dots' | 'zones'
export type ZoneMetric = 'pitches' | 'swing' | 'whiff' | 'avg' | 'ev' | 'hard'

/** The most players a view compares. Past four, a color per player stops being told apart, and the
 *  small multiples stop fitting a phone two across. */
export const MAX_PLAYERS = 4

export interface ExplorerUrlState {
  role: ExplorerRole
  /** Player slugs in the order picked; null when the address names nobody (the default applies). */
  players: string[] | null
  types: string[] | null
  hand: 'all' | Hand
  count: CountFilter
  result: ResultFilter
  speed: [number, number] | null
  scope: SeasonScope
  color: ColorBy
  split: SplitBy
  view: ExplorerView
  metric: ZoneMetric
  /** One opponent's slug: only the pitches against that batter (or from that pitcher). */
  vs: string | null
  /** One game, by the last part of its path (`2026-08-01-queens-at-heights`). */
  game: string | null
  /** A team's abbreviation, lowercased: every pitcher (or batter) of that team, in place of players. */
  team: string | null
  /** The league's figures beside the view's, under the same filters. */
  league: boolean
}

export const DEFAULT_STATE: ExplorerUrlState = {
  role: 'pitcher', players: null, types: null, hand: 'all', count: 'all', result: 'all', speed: null,
  scope: 'regular', color: 'type', split: 'none', view: 'dots', metric: 'pitches',
  vs: null, game: null, team: null, league: false,
}

const COLORS: readonly ColorBy[] = ['type', 'result', 'player']
const SPLITS: readonly SplitBy[] = ['none', 'player', 'type']
const VIEWS: readonly ExplorerView[] = ['dots', 'zones']
const METRICS: readonly ZoneMetric[] = ['pitches', 'swing', 'whiff', 'avg', 'ev', 'hard']

const oneOf = <T extends string>(v: string | null, list: readonly T[], fallback: T): T =>
  v != null && (list as readonly string[]).includes(v) ? v as T : fallback

/** A pitch type as the address spells it: lowercased ("changeup"). */
const typeSlug = (t: string) => t.toLowerCase()
const typeFromSlug = (s: string) => TYPE_ORDER.find(t => typeSlug(t) === s.toLowerCase()) ?? null

export function readExplorerUrl(search: string): ExplorerUrlState {
  const q = new URLSearchParams(search)
  const list = (k: string) => {
    const v = q.get(k)
    return v == null ? null : v.split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  }
  const one = (k: string) => q.get(k)?.trim().toLowerCase() || null
  const batters = list('batters'), pitchers = list('pitchers')
  const role: ExplorerRole = pitchers == null && (batters != null || q.get('role') === 'batter') ? 'batter' : 'pitcher'
  const players = (role === 'batter' ? batters : pitchers)
  const types = list('types')?.map(typeFromSlug).filter((t): t is string => t != null) ?? null
  const speed = /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(q.get('speed') ?? '')
  const lo = speed ? Number(speed[1]) : NaN, hi = speed ? Number(speed[2]) : NaN
  const hand = q.get('hand')?.toUpperCase()
  const s = q.get('scope')
  return {
    role,
    players: players ? [...new Set(players)].slice(0, MAX_PLAYERS) : null,
    types: types && types.length > 0 ? types : null,
    hand: hand === 'L' || hand === 'R' ? hand : 'all',
    count: oneOf(q.get('count'), COUNT_FILTERS.map(c => c.value), 'all'),
    result: oneOf(q.get('result'), RESULT_FILTERS.map(r => r.value), 'all'),
    speed: Number.isFinite(lo) && Number.isFinite(hi) && lo <= hi ? [lo, hi] : null,
    scope: s === 'postseason' || s === 'all' ? s : 'regular',
    color: oneOf(q.get('color'), COLORS, 'type'),
    split: oneOf(q.get('split'), SPLITS, 'none'),
    view: oneOf(q.get('view'), VIEWS, 'dots'),
    metric: oneOf(q.get('metric'), METRICS, 'pitches'),
    vs: one('vs'),
    game: one('game'),
    team: one('team'),
    league: q.get('league') === '1',
  }
}

export function explorerSearch(search: string, st: ExplorerUrlState): string {
  const q = new URLSearchParams(search)
  const set = (k: string, v: string | null) => { if (v == null) q.delete(k); else q.set(k, v) }
  const names = st.players == null ? null : st.players.join(',')
  set('pitchers', st.role === 'pitcher' ? names : null)
  set('batters', st.role === 'batter' ? names : null)
  // The batter view's default (the busiest batter) names nobody, and `?batters=` is "nobody", so it
  // says which view it is on its own.
  set('role', st.role === 'batter' && names == null ? 'batter' : null)
  set('types', st.types && st.types.length > 0 ? st.types.map(typeSlug).join(',') : null)
  set('hand', st.hand === 'all' ? null : st.hand.toLowerCase())
  set('count', st.count === 'all' ? null : st.count)
  set('result', st.result === 'all' ? null : st.result)
  set('speed', st.speed ? `${st.speed[0]}-${st.speed[1]}` : null)
  set('scope', st.scope === 'regular' ? null : st.scope)
  set('color', st.color === 'type' ? null : st.color)
  set('split', st.split === 'none' ? null : st.split)
  set('view', st.view === 'dots' ? null : st.view)
  set('metric', st.metric === 'pitches' ? null : st.metric)
  set('vs', st.vs)
  set('game', st.game)
  set('team', st.team)
  set('league', st.league ? '1' : null)
  // URLSearchParams escapes the commas; a list of names reads better with them bare.
  const str = q.toString().replace(/%2C/gi, ',')
  return str ? `?${str}` : ''
}

/** The explorer opened on one player, from that player's page. The slug is the caller's
 *  (`wpblPlayerSlug` against the whole roster), so it is the canonical spelling. */
export function explorerPathFor(role: ExplorerRole, slug: string): string {
  return `/wpbl/pitches?${role === 'pitcher' ? 'pitchers' : 'batters'}=${encodeURIComponent(slug)}`
}
