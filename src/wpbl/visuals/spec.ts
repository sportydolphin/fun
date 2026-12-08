// THE VISUAL MAKER'S CHOICES, and the Vega-Lite spec they make.
//
// The choices are the whole state of a graphic: they ride in the address (`?tab=visuals&v=`), so
// a reload or a copied link redraws the same picture, and `normalizeChoices` is what keeps an old
// or hand-edited link from drawing a field the dataset no longer has.
//
// Vega-Lite is imported here for its TYPES only, which the compiler erases: this module stays
// light enough for a test and for the admin tab's first paint. The runtime that draws the spec is
// `vegaRuntime.ts`, loaded on demand.
import type { TopLevelSpec } from 'vega-lite'
import { datasetFields, isCounting, isRace, type FieldFormat, type VisualDataset, type VisualField, type VisualRow, type VisualTable } from './dataset'
import type { EraBasis } from '../stats'

export type ChartKind = 'scatter' | 'bar' | 'line'
export type FrameFormat = 'wide' | 'square' | 'portrait' | 'story'
export type VisualTheme = 'dark' | 'light'

/** The four sizes a post asks for: a link card (`og:image`'s 1200x630), and Instagram's square,
 *  portrait and story. Exact pixels, since a platform crops anything else. */
export const FORMATS: Record<FrameFormat, { label: string; w: number; h: number }> = {
  wide: { label: 'Link card 1200×630', w: 1200, h: 630 },
  square: { label: 'Square 1080×1080', w: 1080, h: 1080 },
  portrait: { label: 'Portrait 1080×1350', w: 1080, h: 1350 },
  story: { label: 'Story 1080×1920', w: 1080, h: 1920 },
}

export interface VisualChoices {
  dataset: VisualDataset
  /** Null until the schedule says which year is current. */
  season: number | null
  qualified: boolean
  chart: ChartKind
  /** Scatter only. */
  x: string
  /** The scatter's vertical axis, and the one stat a bar or race ranks. */
  y: string
  /** Scatter only: what a dot's area counts, or none. */
  size: string | null
  /** How many dots or race lines get a name, leaders first. */
  labels: number
  /** How many bars, or how many race lines. */
  count: number
  /** Players drawn in full color and always named; the rest fade. A race draws only these. */
  highlight: string[]
  avgLines: boolean
  /** Empty means the automatic one. */
  title: string
  subtitle: string
  format: FrameFormat
  theme: VisualTheme
}

const DATASET_DEFAULTS: Record<VisualDataset, Pick<VisualChoices, 'chart' | 'x' | 'y' | 'size'>> = {
  hitting: { chart: 'scatter', x: 'obp', y: 'slg', size: 'pa' },
  pitching: { chart: 'scatter', x: 'kPct', y: 'era', size: 'ip' },
  teams: { chart: 'scatter', x: 'rs', y: 'ra', size: null },
  'race-hitting': { chart: 'line', x: 'hr', y: 'hr', size: null },
  'race-pitching': { chart: 'line', x: 'so', y: 'so', size: null },
}

export const DEFAULT_CHOICES: VisualChoices = {
  dataset: 'hitting', season: null, qualified: true, ...DATASET_DEFAULTS.hitting,
  labels: 8, count: 10, highlight: [], avgLines: true, title: '', subtitle: '', format: 'wide', theme: 'dark',
}

/** The charts a dataset can draw: a race is a line through time, the rest a scatter or a bar. */
export const chartsFor = (d: VisualDataset): ChartKind[] => (isRace(d) ? ['line'] : ['scatter', 'bar'])

/** A new dataset starts from its own defaults; everything about the frame carries over. */
export function switchDataset(c: VisualChoices, dataset: VisualDataset): VisualChoices {
  return { ...c, dataset, ...DATASET_DEFAULTS[dataset], highlight: dataset === 'teams' ? [] : c.highlight }
}

const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  (typeof v === 'string' && (allowed as readonly string[]).includes(v) ? v as T : fallback)
const int = (v: unknown, lo: number, hi: number, fallback: number): number =>
  (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : fallback)

/** Any value (an address, an old link) made into choices this build can draw. */
export function normalizeChoices(raw: unknown, basis: EraBasis): VisualChoices {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const dataset = oneOf(r.dataset, Object.keys(DATASET_DEFAULTS) as VisualDataset[], DEFAULT_CHOICES.dataset)
  const keys = datasetFields(dataset, basis).map(f => f.key)
  const d = DATASET_DEFAULTS[dataset]
  return {
    dataset,
    season: int(r.season, 2000, 2100, -1) === -1 ? null : r.season as number,
    qualified: typeof r.qualified === 'boolean' ? r.qualified : DEFAULT_CHOICES.qualified,
    chart: oneOf(r.chart, chartsFor(dataset), d.chart),
    x: oneOf(r.x, keys, d.x),
    y: oneOf(r.y, keys, d.y),
    size: r.size === null ? null : oneOf(r.size, keys, d.size ?? '') || null,
    labels: int(r.labels, 0, 30, DEFAULT_CHOICES.labels),
    count: int(r.count, 1, 30, DEFAULT_CHOICES.count),
    highlight: Array.isArray(r.highlight) ? r.highlight.filter((x): x is string => typeof x === 'string').slice(0, 12) : [],
    avgLines: typeof r.avgLines === 'boolean' ? r.avgLines : DEFAULT_CHOICES.avgLines,
    title: typeof r.title === 'string' ? r.title.slice(0, 120) : '',
    subtitle: typeof r.subtitle === 'string' ? r.subtitle.slice(0, 160) : '',
    format: oneOf(r.format, Object.keys(FORMATS) as FrameFormat[], DEFAULT_CHOICES.format),
    theme: oneOf(r.theme, ['dark', 'light'] as const, DEFAULT_CHOICES.theme),
  }
}

/** A value as the boards print it: ".312", "24.1%", "3.47". */
export function formatValue(format: FieldFormat, v: number | null): string {
  if (v == null || !Number.isFinite(v)) return '—'
  const neg = v < 0 ? '−' : ''
  const a = Math.abs(v)
  switch (format) {
    case 'int': return neg + Math.round(a).toLocaleString('en-US')
    case 'rate': return neg + a.toFixed(3).replace(/^0(?=\.)/, '')
    case 'pct': return `${neg}${(a * 100).toFixed(1)}%`
    case 'two': return neg + a.toFixed(2)
    case 'one': return neg + a.toFixed(1)
  }
}

/** The same, as a Vega expression for an axis's tick labels. */
function axisLabelExpr(format: FieldFormat): string {
  switch (format) {
    case 'int': return "format(datum.value, ',d')"
    case 'rate': return "replace(format(datum.value, '.3f'), regexp('^(-?)0[.]'), '$1.')"
    case 'pct': return "format(datum.value, '.0%')"
    case 'two': return "format(datum.value, '.2f')"
    case 'one': return "format(datum.value, '.1f')"
  }
}

const fieldOf = (t: VisualTable, key: string): VisualField =>
  t.fields.find(f => f.key === key) ?? { key, label: key, format: 'two' }

export function autoTitle(c: VisualChoices, t: VisualTable): string {
  const y = fieldOf(t, c.y).label
  if (c.chart === 'scatter') return `${fieldOf(t, c.x).label} vs ${y}`
  if (c.chart === 'line') return `${y} race`
  return `${y} leaders`
}

export function autoSubtitle(c: VisualChoices): string {
  const year = c.season ?? ''
  const who = c.dataset === 'teams' ? 'Teams'
    : isRace(c.dataset) ? 'Regular season'
    : `${c.qualified ? 'Qualified' : 'All'} ${c.dataset === 'hitting' ? 'hitters' : 'pitchers'}`
  return `WPBL ${year} · ${who}`
}

/** The colors a theme draws with. The frame (frame.ts) paints the same background. */
export const THEME_COLORS: Record<VisualTheme, { bg: string; ink: string; ink2: string; grid: string; axis: string }> = {
  dark: { bg: '#0f1115', ink: '#f3f4f6', ink2: '#a1a7b3', grid: '#262a33', axis: '#5b6270' },
  light: { bg: '#ffffff', ink: '#111827', ink2: '#4b5563', grid: '#e5e7eb', axis: '#9ca3af' },
}

export interface SpecContext {
  /** Each team's foreground color in this theme, and its short name for the legend. */
  teams: { id: string; label: string; color: string }[]
  /** The chart's own box, in the frame's pixels. */
  width: number
  height: number
  /** The type unit: 1 at 1080 wide. */
  u: number
}

/** The rows a chart draws, in the order it draws them, with nothing it cannot place. */
export function chartRows(c: VisualChoices, t: VisualTable): VisualRow[] {
  if (isRace(c.dataset)) return t.rows
  const y = fieldOf(t, c.y)
  const usable = t.rows.filter(r => (c.qualified ? r.qualified : true) && r.values[c.y] != null
    && (c.chart !== 'scatter' || r.values[c.x] != null))
  if (c.chart === 'bar') {
    const dir = y.lowerBetter ? 1 : -1
    return [...usable].sort((a, b) => dir * ((a.values[c.y] ?? 0) - (b.values[c.y] ?? 0)) || a.name.localeCompare(b.name)).slice(0, c.count)
  }
  return usable
}

/** Which rows a scatter names: the highlighted ones, then the leaders on the vertical axis. */
export function labeledIds(c: VisualChoices, t: VisualTable, rows: VisualRow[]): Set<string> {
  const y = fieldOf(t, c.y)
  const dir = y.lowerBetter ? 1 : -1
  const leaders = [...rows].sort((a, b) => dir * ((a.values[c.y] ?? 0) - (b.values[c.y] ?? 0))).slice(0, c.labels).map(r => r.id)
  return new Set([...c.highlight.filter(id => rows.some(r => r.id === id)), ...leaders])
}

/** The dashed guide's value for `key`: the league's rate, or for a counting stat the mean of the
 *  rows drawn (`isCounting` says why). Null when there is nothing to average. */
export function guideValue(t: VisualTable, rows: readonly VisualRow[], key: string): number | null {
  if (!isCounting(fieldOf(t, key))) return t.league[key] ?? null
  const vs = rows.map(r => r.values[key]).filter((v): v is number => v != null)
  return vs.length ? vs.reduce((a, v) => a + v, 0) / vs.length : null
}

/** Local noon, so a date never slips a day across a time zone on the axis. */
const dayMs = (iso: string): number => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d, 12).getTime() }

export function buildSpec(c: VisualChoices, t: VisualTable, ctx: SpecContext): TopLevelSpec {
  const col = THEME_COLORS[c.theme]
  const { u } = ctx
  const px = (n: number) => Math.round(n * u * 10) / 10
  const rows = chartRows(c, t)
  const y = fieldOf(t, c.y)
  const teamLabel = new Map(ctx.teams.map(x => [x.id, x.label]))
  const present = ctx.teams.filter(x => rows.some(r => r.team === x.id))
  const color = {
    field: 'teamName', type: 'nominal' as const, title: null,
    scale: { domain: present.map(x => x.label), range: present.map(x => x.color) },
  }
  const hi = new Set(c.highlight)
  const faded = hi.size > 0 && c.chart !== 'line'
  const labeled = c.chart === 'scatter' ? labeledIds(c, t, rows) : new Set<string>()
  // Two players can share an "F. Last"; a bar's row needs a name of its own, so they keep the full one.
  const shortCount = new Map<string, number>()
  for (const r of rows) shortCount.set(r.short, (shortCount.get(r.short) ?? 0) + (r.date ? 0 : 1))

  const lastDate = new Map<string, string>()
  for (const r of rows) if (r.date && (lastDate.get(r.id) ?? '') < r.date) lastDate.set(r.id, r.date)

  // A race's names sit at the lines' ends, and two players level at the finish would print one name
  // over the other. Each end gets a label height of its own, in the axis's units, pushed down from
  // the one above it by a line of type; the scale is the chart's height over the top value, which is
  // what a zero-based axis draws to within its rounding.
  const labelAt = new Map<string, number>()
  if (c.chart === 'line') {
    const ends = rows.filter(r => r.date === lastDate.get(r.id)).map(r => ({ id: r.id, v: r.values[c.y] ?? 0 }))
      .sort((a, b) => b.v - a.v)
    const top = Math.max(1, ...ends.map(e => e.v))
    const perPx = top / (ctx.height * 0.8)
    const gap = px(24) * perPx
    let prev = Infinity
    for (const e of ends) {
      const at = Math.min(e.v, prev - gap)
      labelAt.set(e.id, at)
      prev = at
    }
  }

  const values = rows.map(r => ({
    ...r.values,
    id: r.id, name: r.name,
    short: (shortCount.get(r.short) ?? 0) > 1 ? r.name : r.short,
    teamName: teamLabel.get(r.team ?? '') ?? 'Other',
    lit: !faded || hi.has(r.id),
    named: labeled.has(r.id),
    yText: formatValue(y.format, r.values[c.y] ?? null),
    ...(r.date ? { t: dayMs(r.date), last: lastDate.get(r.id) === r.date, labelY: labelAt.get(r.id) ?? null } : {}),
  }))

  const config = {
    font: 'Inter',
    view: { stroke: null },
    axis: {
      labelColor: col.ink2, titleColor: col.ink2, labelFont: 'Inter', titleFont: 'Inter',
      labelFontSize: px(22), titleFontSize: px(24), titleFontWeight: 700, labelFontWeight: 500,
      gridColor: col.grid, domainColor: col.axis, tickColor: col.axis,
      titlePadding: px(14), labelPadding: px(8), tickSize: px(6), labelOverlap: true,
    },
    legend: {
      orient: 'top' as const, direction: 'horizontal' as const, title: null,
      labelColor: col.ink, labelFontSize: px(22), labelFontWeight: 700, labelFont: 'Inter',
      symbolType: 'circle', symbolSize: px(18) ** 2, symbolStrokeWidth: 0, columnPadding: px(28), offset: px(18),
      padding: 0,
    },
    text: { font: 'Inter' },
  }
  const base = {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    width: ctx.width, height: ctx.height,
    autosize: { type: 'fit' as const, contains: 'padding' as const },
    background: null,
    padding: { top: 0, left: 0, right: px(8), bottom: 0 },
    config,
    data: { values },
  }
  const axis = (f: VisualField) => ({ title: f.label, labelExpr: axisLabelExpr(f.format), ...(f.format === 'int' ? { tickMinStep: 1 } : {}) })
  const fade = { condition: { test: 'datum.lit', value: 1 }, value: 0.22 }

  if (c.chart === 'bar') {
    const yEnc = { field: 'short', type: 'nominal' as const, sort: null, title: null, axis: { labelFontSize: px(24), labelFontWeight: 700, labelColor: col.ink, ticks: false, domain: false, labelPadding: px(12) } }
    const xEnc = { field: c.y, type: 'quantitative' as const, axis: { ...axis(y), grid: true, domain: false, ticks: false }, scale: { nice: true } }
    return {
      ...base,
      layer: [
        { mark: { type: 'bar', cornerRadiusEnd: px(6), height: { band: 0.72 } }, encoding: { y: yEnc, x: xEnc, color, opacity: fade } },
        {
          mark: { type: 'text', align: 'left', baseline: 'middle', dx: px(10), fontSize: px(22), fontWeight: 800, color: col.ink },
          encoding: { y: yEnc, x: xEnc, text: { field: 'yText' }, opacity: fade },
        },
      ],
    } as TopLevelSpec
  }

  if (c.chart === 'line') {
    const times = values.map(v => v.t as number)
    const lo = Math.min(...times), hi2 = Math.max(...times)
    // Room on the right for the names at the lines' ends.
    const span = Math.max(hi2 - lo, 86_400_000)
    const xEnc = {
      field: 't', type: 'temporal' as const, title: null,
      scale: { domain: [lo, hi2 + span * 0.22] },
      axis: { format: '%b %-d', grid: false, tickCount: 6 },
    }
    const yEnc = { field: c.y, type: 'quantitative' as const, axis: { ...axis(y), grid: true, domain: false, ticks: false } }
    return {
      ...base,
      layer: [
        { mark: { type: 'line', interpolate: 'step-after', strokeWidth: px(4), strokeCap: 'round' }, encoding: { x: xEnc, y: yEnc, color, detail: { field: 'id' } } },
        {
          transform: [{ filter: 'datum.last' }],
          mark: { type: 'circle', size: px(12) ** 2, opacity: 1 }, encoding: { x: xEnc, y: yEnc, color },
        },
        {
          transform: [{ filter: 'datum.last' }],
          mark: { type: 'text', align: 'left', baseline: 'middle', dx: px(12), fontSize: px(20), fontWeight: 700, color: col.ink },
          encoding: { x: xEnc, y: { ...yEnc, field: 'labelY' }, text: { field: 'short' } },
        },
      ],
    } as TopLevelSpec
  }

  // Scatter.
  const x = fieldOf(t, c.x)
  const size = c.size ? fieldOf(t, c.size) : null
  const xEnc = { field: c.x, type: 'quantitative' as const, axis: { ...axis(x), grid: true }, scale: { zero: false, nice: true } }
  const yEnc = { field: c.y, type: 'quantitative' as const, axis: { ...axis(y), grid: true }, scale: { zero: false, nice: true, reverse: !!y.lowerBetter } }
  const avg = (key: string) => guideValue(t, rows, key)
  const layers: object[] = []
  if (c.avgLines) {
    const rule = { type: 'rule', color: col.ink2, strokeWidth: px(2), strokeDash: [px(8), px(8)], opacity: 0.8 }
    if (avg(c.x) != null) layers.push({ data: { values: [{ v: avg(c.x) }] }, mark: rule, encoding: { x: { field: 'v', type: 'quantitative' } } })
    if (avg(c.y) != null) layers.push({ data: { values: [{ v: avg(c.y) }] }, mark: rule, encoding: { y: { field: 'v', type: 'quantitative' } } })
  }
  layers.push({
    mark: { type: 'circle', stroke: col.bg, strokeWidth: px(2) },
    encoding: {
      x: xEnc, y: yEnc, color, opacity: fade,
      // Without a size field, a handful of dots (the four teams) draws larger than a league of them.
      ...(size ? { size: { field: size.key, type: 'quantitative', legend: null, scale: { range: [px(8) ** 2, px(30) ** 2] } } }
        : { size: { value: px(rows.length <= 8 ? 26 : 16) ** 2 } }),
      // The lit dots draw over the faded ones.
      order: { field: 'lit', type: 'ordinal', sort: 'ascending' },
    },
  })
  layers.push({
    transform: [{ filter: 'datum.named' }],
    mark: { type: 'text', align: 'left', baseline: 'bottom', dx: px(10), dy: -px(6), fontSize: px(20), fontWeight: 700, color: col.ink },
    encoding: { x: xEnc, y: yEnc, text: { field: 'short' } },
  })
  return { ...base, layer: layers } as TopLevelSpec
}
