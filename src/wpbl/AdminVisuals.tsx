// /admin's Visuals tab: a chart maker over the section's own numbers, for graphics to post.
//
// Pick a table (hitters, pitchers, teams, a race), the chart and its fields, and the frame; the
// preview is the exported PNG itself, shrunk to fit. Every figure comes from the functions the Stats
// boards use (visuals/dataset.ts), so a graphic cannot disagree with the site it points to.
//
// OWNER ONLY, AND HEAVY ON PURPOSE. Vega and Vega-Lite are about the size of everything a reader
// downloads; they load from `visuals/vegaRuntime.ts` on this tab's first draw and nowhere else.
// The choices ride in the address (`?tab=visuals&v=`), so a reload or a copied link redraws the
// same picture.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Autocomplete, Box, Button, TextField, Typography } from '@mui/material'
import { FilterChip, FilterSelect } from '../ui/FilterChip'
import { InfoDot } from '../ui/InfoDot'
import { TYPE_SCALE } from './ui'
import { fetchWpblAllLines, fetchWpblAllPlayers, fetchWpblAllRunValuePlays, fetchWpblPlayerSeasons, fetchWpblSchedule, fetchWpblTeams } from './api'
import { buildPlayerSeasonRows, viewPlayerSeasons, type PlayerSeasonsView } from './derive/playerSeasons'
import { currentSeason, seasonsOnRecord } from './season'
import { useEraBasis } from './EraBasisContext'
import { wpblAccent } from './constants'
import type { WpblLinesResult } from './api/lines'
import type { WpblPlayerSeasonsRead } from './api/players'
import type { WpblGame, WpblPlayer, WpblRunValuePlay, WpblTeam } from './types'
import { DATASETS, datasetFields, isRace, playerTable, raceTable, teamTable, type VisualDataset, type VisualTable } from './visuals/dataset'
import {
  autoSubtitle, autoTitle, buildSpec, chartRows, chartsFor, DEFAULT_CHOICES, FORMATS, normalizeChoices, switchDataset,
  type ChartKind, type FrameFormat, type VisualChoices,
} from './visuals/spec'
import { composeFrame, frameLayout, framesReady } from './visuals/frame'

const CHART_LABELS: Record<ChartKind, string> = { scatter: 'Scatter', bar: 'Bar', line: 'Line' }
const COUNTS = [0, 3, 5, 8, 10, 12, 15, 20, 25, 30]

function readChoices(basis: 7 | 9): VisualChoices {
  try {
    const v = new URLSearchParams(window.location.search).get('v')
    return v ? normalizeChoices(JSON.parse(v), basis) : DEFAULT_CHOICES
  } catch {
    return DEFAULT_CHOICES
  }
}

interface Base { schedule: WpblGame[]; teams: WpblTeam[]; players: WpblPlayer[] }

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, minWidth: 0 }}>
      <Typography component="span" sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary' }}>{label}</Typography>
      {children}
    </Box>
  )
}

export default function AdminVisuals() {
  const { basis } = useEraBasis()
  const [choices, setChoices] = useState<VisualChoices>(() => readChoices(basis))
  const set = (patch: Partial<VisualChoices>) => setChoices(c => ({ ...c, ...patch }))

  // The address carries the choices. AdminPage owns `tab` and keeps `v` while this tab is open.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    q.set('v', JSON.stringify(choices))
    const next = `${window.location.pathname}?${q}${window.location.hash}`
    if (next !== window.location.pathname + window.location.search + window.location.hash) {
      window.history.replaceState(window.history.state, '', next)
    }
  }, [choices])

  // The reads: the schedule, teams and players once; the year's stored seasons per year; the lines
  // only when a team table or a race needs them.
  const [base, setBase] = useState<Base | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    Promise.all([fetchWpblSchedule(), fetchWpblTeams(), fetchWpblAllPlayers()])
      .then(([schedule, teams, players]) => { if (alive) setBase({ schedule, teams, players }) })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [])
  const seasons = useMemo(() => (base ? seasonsOnRecord(base.schedule) : []), [base])
  const season = choices.season ?? (base ? currentSeason(base.schedule) : null)

  const [stored, setStored] = useState<{ season: number; read: WpblPlayerSeasonsRead } | null>(null)
  const wantsPlayers = choices.dataset === 'hitting' || choices.dataset === 'pitching'
  useEffect(() => {
    if (!wantsPlayers || season == null) return
    let alive = true
    fetchWpblPlayerSeasons(season).then(read => { if (alive) setStored({ season, read }) }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [wantsPlayers, season])

  // Stored rows that no longer describe the inputs (a correction or a resolver run since the job
  // last wrote them) are not read, exactly as the Stats boards do not: the same rows are built here
  // from the lines and the corrected play log, by the job's own function.
  const storedHere = wantsPlayers && stored?.season === season ? stored.read : null
  const rebuild = storedHere != null && !storedHere.current
  const [lines, setLines] = useState<WpblLinesResult | null>(null)
  useEffect(() => {
    if ((wantsPlayers && !rebuild) || lines) return
    let alive = true
    fetchWpblAllLines().then(l => { if (alive) setLines(l) }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [wantsPlayers, rebuild, lines])
  const [plays, setPlays] = useState<{ season: number; plays: WpblRunValuePlay[] } | null>(null)
  useEffect(() => {
    if (!rebuild || season == null) return
    let alive = true
    fetchWpblAllRunValuePlays(season).then(p => { if (alive) setPlays({ season, plays: p }) }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [rebuild, season])

  const view = useMemo<PlayerSeasonsView | null>(() => {
    if (!base || season == null || !storedHere) return null
    if (storedHere.current) return viewPlayerSeasons(storedHere.rows, base.players)
    if (!lines || plays?.season !== season) return null
    const built = buildPlayerSeasonRows({ season, schedule: base.schedule, lines, plays: plays.plays, players: base.players, stamp: '' })
    return viewPlayerSeasons(built.map(r => ({ ...r, season_rows: built.length })), base.players)
  }, [base, season, storedHere, lines, plays])

  const table = useMemo<VisualTable | null>(() => {
    if (!base || season == null) return null
    if (wantsPlayers) {
      if (!view) return null
      return playerTable(choices.dataset as 'hitting' | 'pitching', { view, teams: base.teams, schedule: base.schedule, season, basis })
    }
    if (!lines) return null
    const input = { lines, teams: base.teams, players: base.players, schedule: base.schedule, season, basis }
    if (choices.dataset === 'teams') return teamTable(input)
    return raceTable(choices.dataset === 'race-hitting' ? 'hitting' : 'pitching',
      { ...input, field: choices.y, count: choices.count, ids: choices.highlight })
  }, [base, season, wantsPlayers, view, lines, choices.dataset, choices.y, choices.count, choices.highlight, basis])

  // The dataset's fields, known before its rows land, so the pickers are drawn filled from the start.
  const fields = useMemo(() => datasetFields(choices.dataset, basis), [choices.dataset, basis])
  const fieldOptions = fields.map(f => ({ value: f.key, label: f.label }))
  const rows = useMemo(() => (table ? chartRows(choices, table) : []), [table, choices])
  const title = choices.title || (table ? autoTitle(choices, table) : '')
  const subtitle = choices.subtitle || autoSubtitle({ ...choices, season })
  const sizeLabel = choices.chart === 'scatter' && choices.size ? fields.find(f => f.key === choices.size)?.label : null
  const note = sizeLabel ? `Size: ${sizeLabel}` : ''

  // The players a highlight can pick: everyone in the table, by name.
  const pickable = useMemo(() => {
    if (!base || choices.dataset === 'teams') return []
    if (isRace(choices.dataset)) return base.players
    const ids = new Set(table?.rows.map(r => r.id) ?? [])
    return base.players.filter(p => ids.has(p.id))
  }, [base, table, choices.dataset])

  // The drawing: a canvas rebuilt whenever the choices or the table change, a beat after the last
  // change so typing a title does not redraw on every key.
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const [drawError, setDrawError] = useState<string | null>(null)
  useEffect(() => {
    if (!table || !base) return
    let alive = true
    const timer = window.setTimeout(async () => {
      try {
        const [{ renderChart }] = await Promise.all([import('./visuals/vegaRuntime'), framesReady()])
        const layout = frameLayout(choices.format, { title, subtitle, note })
        const dark = choices.theme === 'dark'
        const teams = [...base.teams].sort((a, b) => a.sort_order - b.sort_order)
          .map(t => ({ id: t.id, label: t.city, color: wpblAccent(t.id, dark) }))
        const spec = buildSpec({ ...choices, season }, table, { teams, width: layout.chart.w, height: layout.chart.h, u: layout.u })
        const chart = await renderChart(spec)
        const framed = await composeFrame(chart, layout, choices.theme, { title, subtitle, note })
        if (alive) { setCanvas(framed); setDrawError(null) }
      } catch (e) {
        if (alive) setDrawError(e instanceof Error ? e.message : String(e))
      }
    }, 150)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [table, base, choices, season, title, subtitle, note])

  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = host.current
    if (!el || !canvas) return
    canvas.style.width = '100%'
    canvas.style.height = '100%'
    canvas.style.display = 'block'
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', `${title}. ${subtitle}`)
    el.replaceChildren(canvas)
  }, [canvas, title, subtitle])

  const fmt = FORMATS[choices.format]
  const fileName = `${title || 'wpbl-chart'}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + `-${fmt.w}x${fmt.h}.png`
  const [copied, setCopied] = useState<string | null>(null)
  const flash = (what: string) => { setCopied(what); window.setTimeout(() => setCopied(null), 1500) }
  const blob = () => new Promise<Blob | null>(resolve => (canvas ? canvas.toBlob(resolve, 'image/png') : resolve(null)))
  const download = async () => {
    const b = await blob()
    if (!b) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(b)
    a.download = fileName
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const copyImage = async () => {
    const b = await blob()
    if (!b) return
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })])
    flash('image')
  }
  const copySpec = async () => {
    if (!table || !base) return
    const layout = frameLayout(choices.format, { title, subtitle, note })
    const teams = base.teams.map(t => ({ id: t.id, label: t.city, color: wpblAccent(t.id, choices.theme === 'dark') }))
    const spec = buildSpec({ ...choices, season }, table, { teams, width: layout.chart.w, height: layout.chart.h, u: layout.u })
    await navigator.clipboard.writeText(JSON.stringify(spec, null, 2))
    flash('spec')
  }

  const charts = chartsFor(choices.dataset)
  const scatter = choices.chart === 'scatter'
  const race = isRace(choices.dataset)
  const status = failed ? 'Read failed'
    : !table ? 'Loading'
    : `${rows.length} ${choices.dataset === 'teams' ? 'teams' : race ? 'rows' : choices.dataset === 'hitting' ? 'hitters' : 'pitchers'}`

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(18rem, 22rem) 1fr' }, gap: 3, alignItems: 'start' }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.75, minWidth: 0, order: { xs: 2, md: 1 } }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
          <Field label="Data">
            <FilterSelect ariaLabel="Data" active value={choices.dataset} options={DATASETS}
              onChange={v => setChoices(c => switchDataset(c, v as VisualDataset))} />
          </Field>
          <Field label="Season">
            <FilterSelect ariaLabel="Season" active value={String(season ?? '')}
              options={seasons.length ? seasons.map(s => ({ value: String(s), label: String(s) })) : [{ value: '', label: '—' }]}
              onChange={v => set({ season: Number(v) })} />
          </Field>
          <Field label="Chart">
            <FilterSelect ariaLabel="Chart" active value={choices.chart} options={charts.map(k => ({ value: k, label: CHART_LABELS[k] }))}
              onChange={v => set({ chart: v as ChartKind })} disabled={charts.length < 2} hint="A race is a line" />
          </Field>
          {scatter ? (
            <Field label="X">
              <FilterSelect ariaLabel="X" active value={choices.x} options={fieldOptions} onChange={v => set({ x: v })} />
            </Field>
          ) : <Box />}
          <Field label={scatter ? 'Y' : 'Stat'}>
            <FilterSelect ariaLabel={scatter ? 'Y' : 'Stat'} active value={choices.y} options={fieldOptions} onChange={v => set({ y: v })} />
          </Field>
          {scatter ? (
            <Field label="Size">
              <FilterSelect ariaLabel="Size" active value={choices.size ?? ''} options={[{ value: '', label: 'None' }, ...fieldOptions]}
                onChange={v => set({ size: v || null })} />
            </Field>
          ) : (
            <Field label={race ? 'Lines' : 'Bars'}>
              <FilterSelect ariaLabel={race ? 'Lines' : 'Bars'} active value={String(choices.count)}
                options={COUNTS.filter(n => n > 0).map(n => ({ value: String(n), label: String(n) }))}
                onChange={v => set({ count: Number(v) })} disabled={race && choices.highlight.length > 0} hint="Drawing the highlighted players" />
            </Field>
          )}
          {scatter && (
            <Field label="Names">
              <FilterSelect ariaLabel="Names" active value={String(choices.labels)}
                options={COUNTS.map(n => ({ value: String(n), label: n === 0 ? 'None' : `Top ${n}` }))}
                onChange={v => set({ labels: Number(v) })} />
            </Field>
          )}
        </Box>

        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
          {!race && choices.dataset !== 'teams' && (
            <FilterChip active={choices.qualified} onClick={() => set({ qualified: !choices.qualified })}>Qualified</FilterChip>
          )}
          {scatter && <FilterChip active={choices.avgLines} onClick={() => set({ avgLines: !choices.avgLines })}>League avg</FilterChip>}
        </Box>

        {choices.dataset !== 'teams' && (
          <Field label="Highlight">
            <Autocomplete multiple size="small" options={pickable} value={pickable.filter(p => choices.highlight.includes(p.id))}
              getOptionLabel={p => p.name} isOptionEqualToValue={(a, b) => a.id === b.id}
              onChange={(_, v) => set({ highlight: v.map(p => p.id).slice(0, 12) })}
              renderInput={params => <TextField {...params} placeholder="Players"
                slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, 'aria-label': 'Highlight players' } }} />} />
          </Field>
        )}

        <Field label="Title">
          <TextField size="small" value={choices.title} placeholder={table ? autoTitle(choices, table) : ''}
            onChange={e => set({ title: e.target.value.slice(0, 120) })} slotProps={{ htmlInput: { 'aria-label': 'Title' } }} />
        </Field>
        <Field label="Subtitle">
          <TextField size="small" value={choices.subtitle} placeholder={autoSubtitle({ ...choices, season })}
            onChange={e => set({ subtitle: e.target.value.slice(0, 160) })} slotProps={{ htmlInput: { 'aria-label': 'Subtitle' } }} />
        </Field>

        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
          <Field label="Format">
            <FilterSelect ariaLabel="Format" active value={choices.format}
              options={(Object.keys(FORMATS) as FrameFormat[]).map(k => ({ value: k, label: FORMATS[k].label }))}
              onChange={v => set({ format: v as FrameFormat })} />
          </Field>
          <Field label="Theme">
            <FilterSelect ariaLabel="Theme" active value={choices.theme}
              options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]}
              onChange={v => set({ theme: v as VisualChoices['theme'] })} />
          </Field>
        </Box>

        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, '& .MuiButton-root': { textTransform: 'none', fontWeight: 700 } }}>
          <Button variant="contained" disableElevation onClick={download} disabled={!canvas}>Download PNG</Button>
          <Button variant="outlined" onClick={copyImage} disabled={!canvas}>{copied === 'image' ? 'Copied' : 'Copy image'}</Button>
          <Button variant="outlined" onClick={copySpec} disabled={!table}>{copied === 'spec' ? 'Copied' : 'Copy spec'}</Button>
        </Box>
        <Button variant="text" size="small" sx={{ alignSelf: 'flex-start', textTransform: 'none', fontWeight: 700 }} onClick={() => setChoices({ ...DEFAULT_CHOICES })}>Reset</Button>
      </Box>

      {/* First on a phone, where the controls stack under it and a change is seen without a scroll. */}
      <Box sx={{ minWidth: 0, order: { xs: 1, md: 2 } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 1 }}>
          <Typography component="h2" sx={{ fontSize: TYPE_SCALE.title, fontWeight: 800 }}>Preview</Typography>
          <InfoDot label="About the preview" text="The exported PNG at its full size, shrunk to fit. Copy spec: the Vega-Lite spec with its data, for the Vega editor." />
          <Typography sx={{ ml: 'auto', fontSize: TYPE_SCALE.meta, color: 'text.secondary', fontWeight: 700 }}>
            {status}
          </Typography>
        </Box>
        {/* The frame's own shape before the first draw, so nothing moves when it lands. A tall
            story is held to the window's height rather than the column's width. */}
        <Box ref={host} sx={{
          aspectRatio: `${fmt.w} / ${fmt.h}`, width: '100%', maxWidth: `calc(78vh * ${fmt.w / fmt.h})`,
          border: 1, borderColor: 'outline', borderRadius: 1.5, overflow: 'hidden', bgcolor: choices.theme === 'dark' ? '#0f1115' : '#ffffff',
        }} />
        {drawError && (
          <Typography sx={{ mt: 1, fontSize: TYPE_SCALE.meta, color: 'error.main' }}>{drawError}</Typography>
        )}
      </Box>
    </Box>
  )
}
