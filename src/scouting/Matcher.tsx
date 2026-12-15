import { useEffect, useMemo, useState } from 'react'
import { Box, Button, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { NameText } from '../ui/NameText'
import { TYPE_SCALE } from '../ui/card'
import { rowStripe } from '../ui/tableRows'
import { answerMatch, fetchMatches, type MatchData, type MatchQuestion } from './api'
import { lineSummary, type ScoutLine } from './lines'

// /scouting, Matches: for each player the hub holds under a romanized name, which of the Omyutech
// players born that day (WPBL) or that year (anyone else) is them, if any (docs/SCOUTING_HUB.md).
// Only members the owner gives matcher access see it; every read and answer is logged. An answer
// takes effect on the next read of the list: the hub's readers join through it, so it can be
// taken back the same way.

const FIRST = 8

const cellSx = {
  px: 1, py: 0.6, fontSize: TYPE_SCALE.body, whiteSpace: 'nowrap', textAlign: 'left',
  borderBottom: '1px solid', borderColor: 'outline',
} as const
const headSx = { ...cellSx, fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary' } as const

type Show = 'open' | 'answered' | 'all'

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '')

export default function Matcher({ me, onOpenPlayer }: { me: string; onOpenPlayer: (id: string) => void }) {
  const [data, setData] = useState<MatchData | null>(null)
  const [failed, setFailed] = useState(false)
  const [show, setShow] = useState<Show>('open')
  // Answered here, so kept in place under Open until the page reloads: a question that vanished on
  // its answer would take its Undo with it.
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    let live = true
    fetchMatches().then(d => { if (live) { setData(d); setFailed(d === null) } }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [])

  const linesOf = useMemo(() => {
    const m = new Map<string, ScoutLine[]>()
    for (const l of data?.lines ?? []) m.set(l.person_id, [...(m.get(l.person_id) ?? []), l])
    return m
  }, [data])
  const people = useMemo(() => new Map((data?.people ?? []).map(p => [p.id, p])), [data])

  const questions = data?.questions ?? []
  const open = questions.filter(q => q.answer === null).length
  // Same-birthday questions first: those players are held out of the hub until answered.
  const shown = questions
    .filter(q => show === 'all' || (show === 'open' && touched.has(q.hub_id)) || (show === 'open') === (q.answer === null))
    .sort((a, b) => Number(b.candidates[0]?.same_day ?? false) - Number(a.candidates[0]?.same_day ?? false))

  const saved = (q: MatchQuestion, answer: string | null) => {
    setTouched(t => new Set(t).add(q.hub_id))
    setData(d => d && {
    ...d,
      questions: d.questions.map(x => x.hub_id === q.hub_id && x.source === q.source
        ? { ...x, answer, answered_by: answer === null ? null : me, answered_at: answer === null ? null : new Date().toISOString() }
        : x),
    })
  }

  if (failed) return <Typography sx={{ fontSize: TYPE_SCALE.body }}>Could not load.</Typography>
  return (
    <Box>
      <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap', mb: 1.5 }}>
        <ToggleButtonGroup size="small" exclusive value={show} onChange={(_, v: Show | null) => v && setShow(v)} aria-label="Questions">
          <ToggleButton value="open">Open</ToggleButton>
          <ToggleButton value="answered">Answered</ToggleButton>
          <ToggleButton value="all">All</ToggleButton>
        </ToggleButtonGroup>
        <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>
          {data ? `${open} open of ${questions.length}` : ' '}
        </Typography>
      </Box>
      {!data && Array.from({ length: 3 }, (_, i) => (
        <Box key={i} sx={{ border: '1px solid', borderColor: 'outline', borderRadius: 2, bgcolor: 'background.paper', height: '14rem', mb: 2 }} />
      ))}
      {data && !shown.length && <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>No questions</Typography>}
      {shown.map(q => (
        <Question key={`${q.source}:${q.hub_id}`} q={q} hubLines={linesOf.get(q.hub_id) ?? []} linesOf={linesOf} people={people}
          onSaved={a => saved(q, a)} onOpenPlayer={onOpenPlayer} />
      ))}
    </Box>
  )
}

function Question({ q, hubLines, linesOf, people, onSaved, onOpenPlayer }: {
  q: MatchQuestion
  hubLines: ScoutLine[]
  linesOf: Map<string, ScoutLine[]>
  people: Map<string, MatchData['people'][number]>
  onSaved: (answer: string | null) => void
  onOpenPlayer: (id: string) => void
}) {
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const answer = async (a: string | null) => {
    setBusy(true)
    setErr(null)
    try {
      const e = await answerMatch(q.source, q.hub_id, a)
      if (e) setErr(e)
      else onSaved(a)
    } catch {
      setErr('Could not save.')
    } finally {
      setBusy(false)
    }
  }

  const hub = lineSummary(hubLines)
  const events = [...new Set([...hubLines].sort((a, b) => b.season - a.season).map(l => l.event))]
  // The matched player stays on top, and shown, whatever the cut.
  const ordered = [...q.candidates].sort((a, b) => Number(b.omyu_id === q.answer) - Number(a.omyu_id === q.answer))
  const cands = all ? ordered : ordered.slice(0, FIRST)
  const status = q.answer === null ? 'Open'
    : `${q.answer === 'none' ? 'None' : 'Matched'}${q.answered_by ? `, ${q.answered_by}` : ''}${q.answered_at ? `, ${day(q.answered_at)}` : ''}`

  return (
    <Box component="section" aria-label={q.hub_name} sx={{ border: '1px solid', borderColor: 'outline', borderRadius: 2, bgcolor: 'background.paper', mb: 2, overflow: 'hidden' }}>
      <Box sx={{ px: 1.5, pt: 1.25, pb: 1, display: 'flex', gap: 1, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <Box component="button" type="button" onClick={() => onOpenPlayer(q.hub_id)} sx={{
          all: 'unset', cursor: 'pointer', color: 'primary.main', fontWeight: 800, maxWidth: '100%',
          '&:hover': { textDecoration: 'underline' }, '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' },
        }}>
          <NameText name={q.hub_name} component="span" sx={{ fontSize: TYPE_SCALE.title, fontWeight: 800, display: 'block' }} />
        </Box>
        <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>
          {[q.hub_birth ? `Born ${q.hub_birth}` : null, q.hub_id.startsWith('wpbl:') ? 'WPBL' : null].filter(Boolean).join(' · ')}
        </Typography>
        <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, ml: 'auto', color: q.answer === null ? 'warning.main' : 'text.primary' }}>
          {status}
        </Typography>
      </Box>
      <Typography sx={{ px: 1.5, pb: 1, fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>
        {[events.slice(0, 4).join(', ') + (events.length > 4 ? ` and ${events.length - 4} more` : ''), hub.bat, hub.pit].filter(Boolean).join(' · ') || 'No lines'}
      </Typography>
      <Box sx={{ overflowX: 'auto', borderTop: '1px solid', borderColor: 'outline' }}>
        <Box component="table" sx={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead><tr>
            {['Player', 'Born', 'B/T', 'Pos', 'Teams', 'Batting', 'Pitching', ''].map((h, i) => <Box key={i} component="th" sx={headSx}>{h}</Box>)}
          </tr></thead>
          <tbody>
            {cands.map((c, i) => {
              const p = people.get(c.omyu_id)
              const s = lineSummary(linesOf.get(c.omyu_id) ?? [])
              const picked = q.answer === c.omyu_id
              return (
                <Box component="tr" key={c.omyu_id} sx={picked ? { bgcolor: 'action.selected' } : rowStripe(i)}>
                  <Box component="td" sx={{ ...cellSx, fontWeight: 700 }}>
                    {c.omyu_name}
                    {c.same_day && <Box component="span" sx={{ ml: 0.75, px: 0.6, borderRadius: 999, border: '1px solid', borderColor: 'warning.main', color: 'warning.main', fontSize: TYPE_SCALE.meta, fontWeight: 700 }}>Same birthday</Box>}
                  </Box>
                  <Box component="td" sx={cellSx}>{c.birth_date}</Box>
                  <Box component="td" sx={cellSx}>{p?.bats || p?.throws ? `${p.bats ?? '?'}/${p.throws ?? '?'}` : '—'}</Box>
                  <Box component="td" sx={cellSx}>{p?.position ?? '—'}</Box>
                  <Box component="td" sx={{ ...cellSx, whiteSpace: 'normal', minWidth: '10rem' }}>{c.teams.join(', ')}</Box>
                  <Box component="td" sx={cellSx}>{s.bat ?? '—'}</Box>
                  <Box component="td" sx={cellSx}>{s.pit ?? '—'}</Box>
                  <Box component="td" sx={{ ...cellSx, textAlign: 'right' }}>
                    {picked
                      ? <Button size="small" disabled={busy} onClick={() => void answer(null)}>Undo</Button>
                      : <Button size="small" variant="outlined" disabled={busy} onClick={() => void answer(c.omyu_id)}>Match</Button>}
                  </Box>
                </Box>
              )
            })}
          </tbody>
        </Box>
      </Box>
      <Box sx={{ px: 1.5, py: 1, display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        {q.candidates.length > FIRST && (
          <Button size="small" onClick={() => setAll(a => !a)}>{all ? 'Fewer' : `All ${q.candidates.length}`}</Button>
        )}
        {q.answer === 'none'
          ? <Button size="small" disabled={busy} onClick={() => void answer(null)}>Reopen</Button>
          : <Button size="small" variant="outlined" disabled={busy} onClick={() => void answer('none')}>None of these</Button>}
        {err && <Typography role="alert" sx={{ fontSize: TYPE_SCALE.body, color: 'error.main' }}>{err}</Typography>}
      </Box>
    </Box>
  )
}
