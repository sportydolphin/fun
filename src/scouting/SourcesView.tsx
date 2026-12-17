import { Box, Typography } from '@mui/material'
import { TYPE_SCALE } from '../ui/card'
import { SCOUT_SOURCES, type ScoutSource } from './sources'

// /scouting → Sources: every source the hub reads, what it takes and how, and what each publisher's
// terms say (src/scouting/sources.ts). Behind the same membership check as the rest of the page,
// because the event lists and the terms are a map of what the hub holds. Static: no read, nothing
// logged.

const linkSx = { color: 'primary.main', '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' } } as const

function Ext({ href, children }: { href: string; children: React.ReactNode }) {
  return <Box component="a" href={href} target="_blank" rel="noopener noreferrer" sx={linkSx}>{children}</Box>
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <Box component="dt" sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary', pt: 0.25 }}>{label}</Box>
      <Box component="dd" sx={{ m: 0, fontSize: TYPE_SCALE.body, lineHeight: 1.5 }}>{children}</Box>
    </>
  )
}

function SourceCard({ s }: { s: ScoutSource }) {
  return (
    <Box component="section" aria-labelledby={`src-${s.keys[0]}`}
      sx={{ border: '1px solid', borderColor: 'outline', borderRadius: 2, p: 2, bgcolor: 'background.paper' }}>
      <Typography id={`src-${s.keys[0]}`} component="h2" sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 800 }}>
        <Ext href={s.url}>{s.name}</Ext>
      </Typography>
      <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', mb: 1.5 }}>{s.publisher}</Typography>
      <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '9rem 1fr' }, columnGap: 2, rowGap: { xs: 0.25, sm: 1 }, m: 0,
        '& dd': { mb: { xs: 1, sm: 0 } } }}>
        <Row label="Data">{s.data}</Row>
        <Row label="How read">{s.method}</Row>
        <Row label="Terms">
          {s.terms.url ? <Ext href={s.terms.url}>{s.terms.updated ? `Updated ${s.terms.updated}` : 'Terms page'}</Ext> : 'None'}
          {'. '}{s.terms.says}
        </Row>
        <Row label="robots.txt">{s.robots}</Row>
        <Row label="Contact">{s.contact}</Row>
        <Row label="Public on site">{s.publicOnSite}</Row>
        <Row label="Permission">{s.permission}</Row>
        <Row label={`Events (${s.events.length})`}>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {s.events.map(e => (
              <li key={e.url}><Ext href={e.url}>{e.name}</Ext></li>
            ))}
          </Box>
        </Row>
      </Box>
    </Box>
  )
}

export default function Sources() {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {SCOUT_SOURCES.map(s => <SourceCard key={s.keys[0]} s={s} />)}
    </Box>
  )
}
