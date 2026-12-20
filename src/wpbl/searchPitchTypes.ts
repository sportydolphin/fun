// Pitch types in the search box: "Sato slider spin", "fastest curveball", "best changeup", "slider
// whiff rate leaders", "Sato arsenal". Until Dec 15, 2026 none of these reached anything: the Tracked
// board's pitch-type table built them from every pitch of the season, which a keystroke cannot read.
//
// FROM THE STORED ARSENALS (wpbl_tracked_seasons.arsenal, api/trackedArsenals.ts): each pitcher's
// feed-typed pitches by type, at the board's own floor, so every pitcher a row names is one the table
// lists. One read of about thirty rows. Feed types only, as the table: a type the radar did not name
// is an estimate fit to one pitcher, and a league answer sets one pitcher's slider against others'.
//
// ASKED BEFORE THE SEASON FIGURES (searchTracking.ts): "slider spin" is a slider's spin, not the
// season's spin with "slider" left over as a name. "Fastball velocity" stays the season figure, which
// is the same pitches gated the board's way; "fastball spin" is a fastball's.
//
// REGULAR SEASON unless the question names the playoffs.

import { fetchWpblArsenals } from './api/trackedArsenals'
import { currentSeason } from './season'
import { wpblPlayerPath } from './routes'
import { rosterMatches } from './searchMoreAnswers'
import { takeOwners } from './searchMore'
import { WPBL_FINDER_CLUBS } from './finderLink'
import { breakText, pitchTypeLabel } from './trackingReadings'
import { fmtSpeed, speedUnit } from '../lib/units'
import type { TrackedArsenalType } from './derive/trackedSeasonRow'
import type { UnitSystem } from '../UnitsContext'
import type { AnswerGroup, PlayAnswer } from '../mlb/state/SearchBridgeContext'
import type { WpblGame, WpblPlayer } from './types'

export type PitchMetric = 'velo' | 'spin' | 'hbreak' | 'vbreak' | 'whiff' | 'xWhiff' | 'usage'

export interface PitchTypeAsk {
  /** The feed's type key ("Slider", "ChangeUp"), or null for a pitcher's whole arsenal. */
  pitch: string | null
  /** What is asked of it; null for a pitcher's summary of the type. */
  metric: PitchMetric | null
  /** True for the low end: "slowest", "lowest", "least". */
  low: boolean
  who?: string
  season: number | null
  post: boolean
  /** Regular season and playoffs together: "incl playoffs". */
  all?: true
}

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’]s?(?=\s|$)/g, '').replace(/\s+/g, ' ').trim()
const W = (body: string) => new RegExp(String.raw`(?<![a-z])(?:${body})(?![a-z])`)

/** Each type's words, to the feed's key. The feed's names; "heater" and "hook" as fans say them. */
const PITCHES: { key: string; re: RegExp }[] = [
  { key: 'Fastball', re: W(String.raw`fast[\s-]?balls?|four[\s-]?seam(?:ers?)?|heaters?`) },
  { key: 'Slider', re: W('sliders?') },
  { key: 'Curveball', re: W(String.raw`curve[\s-]?balls?|curves?|hooks?`) },
  // Never a bare "change": "lineup changes" and "pitching changes" are other answers'.
  { key: 'ChangeUp', re: W(String.raw`change[\s-]?ups?`) },
  { key: 'Splitter', re: W(String.raw`splitters?|split[\s-]?fingers?(?:\s+fastballs?)?|splitty`) },
  { key: 'Cutter', re: W('cutters?') },
  { key: 'Sinker', re: W(String.raw`sinkers?|two[\s-]?seam(?:ers?)?`) },
  { key: 'Knuckleball', re: W(String.raw`knuckle[\s-]?balls?|knucklers?`) },
]
const ARSENAL = W(String.raw`arsenals?|pitch\s+mix|repertoires?|pitch\s+types?|pitches\s+(?:does|did)\s+\S+\s+throw`)

// Each metric before the words it contains: "expected whiff" before "whiff".
const METRICS: { metric: PitchMetric; re: RegExp; low?: true }[] = [
  { metric: 'xWhiff', re: W(String.raw`x[\s-]?whiff(?:\s*(?:rates?|%))?|expected\s+whiff(?:\s*(?:rates?|%))?|stuff|nastiest|best`) },
  { metric: 'whiff', re: W(String.raw`whiffs?(?:\s*(?:rates?|%))?|swing[\s-]and[\s-]miss(?:\s+rate)?|miss\s+rate`) },
  { metric: 'spin', re: W(String.raw`spin(?:\s+rates?)?|rpm`) },
  { metric: 'vbreak', re: W(String.raw`vertical\s+(?:break|movement)|drop|depth`), low: true },
  { metric: 'hbreak', re: W(String.raw`(?:horizontal\s+)?(?:break|movement)|sweep`) },
  { metric: 'usage', re: W(String.raw`usage|how\s+often|most\s+used|throws?\s+the\s+most`) },
  { metric: 'velo', re: W(String.raw`velo(?:city|cities)?|speed|mph|fastest|hardest`) },
  { metric: 'velo', re: W('slowest'), low: true },
]
const LOW = W(String.raw`lowest|least|slowest|softest|fewest`)
const POST = W(String.raw`playoffs?|postseason|post[\s-]season`)
/** Every game, the regular season and the playoffs: "incl playoffs", "including the postseason". Read
 *  before POST, whose word it contains, or it asks for the playoffs alone and leaves "incl" to be read
 *  as a player's name, which finds nobody. The stored rows carry this scope (`all`). */
export const WITH_POST = W(String.raw`(?:including|incl\.?|with|plus|and)\s+(?:the\s+)?(?:playoffs?|postseason|post[\s-]season)`)
/** Words a question carries around its own without naming anyone. */
const FILLER = /^(?:leaders?|leaderboards?|top|highest|most|who|whos|has|had|have|is|was|were|the|a|an|pitch|pitches|pitchers?|average|avg|rate|list|ranking|rankings|rank|players?|regular|season|on|at|to|did|does|do|throw|throws|threw|thrown|his|their|in|of|by|with|lowest|least|fewest|biggest|largest|wpbl|what|which)$/

/** The question, or null for text that names no pitch type and no arsenal. Words left over are a name. */
export function parsePitchTypeAsk(text: string): PitchTypeAsk | null {
  const t = fold(text.replace(/\?\s*$/, ''))
  // A pitch group's run value is a season figure (searchTracking.ts).
  if (/(?<![a-z])run\s+values?(?![a-z])/.test(t)) return null
  const pitch = PITCHES.find(p => p.re.test(t)) ?? null
  const arsenal = !pitch && ARSENAL.test(t)
  if (!pitch && !arsenal) return null
  const m = pitch ? METRICS.find(x => x.re.test(t)) ?? null : null
  // The season's fastball velocity is the Tracked view's own column (searchTracking.ts).
  if (pitch?.key === 'Fastball' && m?.metric === 'velo' && !/fastest|hardest|slowest/.test(t)) return null
  const all = WITH_POST.test(t)
  let rest = t.replace(WITH_POST, ' ').replace(POST, ' ')
  if (pitch) rest = rest.replace(pitch.re, ' ')
  if (arsenal) rest = rest.replace(ARSENAL, ' ')
  if (m) rest = rest.replace(m.re, ' ')
  const owners = takeOwners(rest, WPBL_FINDER_CLUBS)
  // A team's pitch types would mix its pitchers' arsenals; a matchup is Find's.
  if (!owners || owners.oppId || owners.teamId) return null
  const words = owners.words.filter(w => !FILLER.test(w))
  const who = words.length ? words.join(' ') : undefined
  // A whole arsenal belongs to one pitcher.
  if (arsenal && !who) return null
  return {
    pitch: pitch?.key ?? null, metric: m?.metric ?? null, low: !!m?.low || LOW.test(t),
    ...(who ? { who } : {}), season: owners.season, post: !all && POST.test(t), ...(all ? { all: true as const } : {}),
  }
}

export interface PitchTypeContext { games: WpblGame[]; players: WpblPlayer[]; units: UnitSystem }

const LABEL: Record<PitchMetric, string> = {
  velo: 'velocity', spin: 'spin', hbreak: 'horizontal break', vbreak: 'vertical break', whiff: 'Whiff%', xWhiff: 'xWhiff%', usage: 'usage',
}
const pct = (v: number) => `${(100 * v).toFixed(1)}%`

function figure(t: TrackedArsenalType, m: PitchMetric, throws: string | null | undefined, u: UnitSystem): string | null {
  switch (m) {
    case 'velo': return t.velo == null ? null : `${fmtSpeed(t.velo, u)} ${speedUnit(u)}`
    case 'spin': return t.spin == null ? null : `${Math.round(t.spin).toLocaleString('en-US')} rpm`
    case 'hbreak': return t.hbreak == null ? null : `${breakText(t.hbreak, throws)} in`
    case 'vbreak': return t.vbreak == null ? null : `${t.vbreak.toFixed(1)} in`
    case 'whiff': return t.whiff == null ? null : pct(t.whiff)
    case 'xWhiff': return t.xWhiff == null ? null : pct(t.xWhiff)
    case 'usage': return pct(t.usage)
  }
}
/** The value a list sorts by: break by its size, whichever way it goes. */
const sortValue = (t: TrackedArsenalType, m: PitchMetric) => (m === 'hbreak' ? (t.hbreak == null ? null : Math.abs(t.hbreak))
  : m === 'velo' ? t.velo : m === 'spin' ? t.spin : m === 'vbreak' ? t.vbreak : m === 'whiff' ? t.whiff : m === 'xWhiff' ? t.xWhiff : t.usage)

/** A type in a few figures, the table's first columns. */
const summary = (t: TrackedArsenalType, throws: string | null | undefined, u: UnitSystem) =>
  [figure(t, 'velo', throws, u), figure(t, 'spin', throws, u), `${pct(t.usage)} usage`, `${t.pitches} pitches`].filter(Boolean).join(' · ')

/** The answer groups for `text`, or none. Reads nothing for text that names no pitch type. */
export async function wpblPitchTypeAnswers(text: string, ctx: PitchTypeContext): Promise<AnswerGroup[]> {
  const ask = parsePitchTypeAsk(text)
  if (!ask) return []
  const season = ask.season ?? currentSeason(ctx.games)
  if (season == null) return []
  const who = ask.who ? rosterMatches(ask.who, ctx.players) : null
  if (who && who.length === 0) return []
  const arsenals = await fetchWpblArsenals(season, ask.all ? 'all' : ask.post ? 'postseason' : 'regular')
  if (!arsenals.length) return []
  const byId = new Map(ctx.players.map(p => [p.id, p]))
  const tail = [String(season), ask.all ? 'Incl. playoffs' : ask.post ? 'Playoffs' : null].filter(Boolean).join(' · ')
  const noop = () => {}

  // A pitcher's whole arsenal: one row a type, most thrown first.
  if (!ask.pitch) {
    const rows = who!.flatMap(p => (arsenals.find(a => a.pitcherId === p.id)?.types ?? []).map((t): PlayAnswer => ({
      key: `pitch-types-${p.id}-${t.type}`, title: pitchTypeLabel(t.type), detail: `${summary(t, p.throws, ctx.units)} · ${tail}`,
      href: wpblPlayerPath(p, ctx.players), open: noop,
    }))).slice(0, 8)
    return rows.length ? [{ label: who!.length === 1 ? `${who![0].name}: pitch types` : 'Pitch types', icon: 'tracked', rows, whole: true }] : []
  }

  const name = pitchTypeLabel(ask.pitch)
  // A named pitcher's one type: the figure asked for, or the type in a few figures.
  if (who) {
    const rows = who.flatMap((p): PlayAnswer[] => {
      const t = arsenals.find(a => a.pitcherId === p.id)?.types.find(x => x.type === ask.pitch)
      if (!t) return []
      const f = ask.metric ? figure(t, ask.metric, p.throws, ctx.units) : summary(t, p.throws, ctx.units)
      return f ? [{ key: `pitch-types-${p.id}-${t.type}`, title: p.name, detail: `${f}${ask.metric ? ` · ${t.pitches} pitches` : ''} · ${tail}`, href: wpblPlayerPath(p, ctx.players), open: noop }] : []
    })
    return rows.length ? [{ label: ask.metric ? `${name} ${LABEL[ask.metric]}` : name, icon: 'tracked', rows, whole: true }] : []
  }

  // The league's: every pitcher past the table's floor for the type, the stuff grade unless named.
  const metric = ask.metric ?? 'xWhiff'
  const rows = arsenals
    .flatMap(a => {
      const t = a.types.find(x => x.type === ask.pitch)
      const v = t ? sortValue(t, metric) : null
      const p = byId.get(a.pitcherId)
      return t && p && v != null ? [{ p, t, v }] : []
    })
    .sort((a, b) => (ask.low ? a.v - b.v : b.v - a.v))
    .slice(0, 3)
    .map(({ p, t }): PlayAnswer => ({
      key: `pitch-types-${p.id}-${t.type}`, title: p.name,
      detail: `${figure(t, metric, p.throws, ctx.units)} · ${t.pitches} pitches · ${tail}`, href: wpblPlayerPath(p, ctx.players), open: noop,
    }))
  return rows.length ? [{ label: `${name} ${LABEL[metric]}`, icon: 'tracked', rows, whole: true }] : []
}
