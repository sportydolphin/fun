// The percentile panel as a picture: a branded card, the capture that turns it into a PNG, and the
// sheet that shows it with Share, Copy and Save. A chunk of its own, loaded on the first press, so
// the card and html2canvas never ride into the player page for the readers who never share.
//
// TWO TAPS, ON PURPOSE. The press renders the image into a preview; the Share button under it opens
// the OS sheet. iOS Safari opens the sheet only while the tap's user activation lasts, and a capture
// takes longer than that, so a one-tap Share that captures first is refused there (NotAllowedError)
// and falls to a download nobody asked for. With the file already made, the second tap shares at
// once on every browser. The preview also lets the reader see what they are posting, and on iOS a
// long press on it saves to Photos.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Box, Button, Dialog, DialogContent, DialogTitle, Skeleton, Typography, useTheme } from '@mui/material'
import { ContentCopy, Download, IosShare } from '@mui/icons-material'
import { useShellZ } from '../../ui/ModalShell'
import { FOCUS_RING, hoverOnly } from '../../ui/interaction'
import { TYPE_SCALE } from '../../ui/card'
import { EVENTS, track } from '../../lib/analytics'
import { canCopyImage, canNativeShareFiles, captureNode, downloadBlob, preloadCapture } from '../awardShareCard'
import { PORTRAIT_GROUND, wpblColor, wpblLogo, wpblLogoFill } from '../constants'
import { wpblPortrait } from '../portraits'
import { ERA_BASIS_CANONICAL } from '../stats'
import type { TrackedRole, TrackedStat } from '../derive/trackedSeasonRow'
import type { PanelSection } from './panelSections'
import { percentileTone } from './percentileTone'
import { defFor, faded, fmtFigure, type PanelCredit } from './Tracked'

/** What the card draws: the panel's own groups and rows, already filtered the way the page drew them. */
export interface PercentileShareData {
  sections: readonly PanelSection[]
  rows: Partial<Record<TrackedRole, readonly TrackedStat[] | null>>
  credit: PanelCredit
  isDark: boolean
}

/** Fetch the capture library ahead of the press that will need it. */
export function preload(): void { preloadCapture() }

// EXPLICIT px, NOT THE SECTION'S SCALE, as on the award card: the type and structure on the page move
// with the reader's text size and the desktop scale, and a picture must come out the same for every
// reader of a theme. Captured at 2x: 1080 by 1350, 4:5, the tallest shape Instagram takes and one
// X shows uncropped. A pitcher's and a hitter's panel fit it exactly at these sizes; a catcher's,
// with a third group, runs taller rather than shrinking its type.
const CARD_W = 540
const CARD_H = 675
const PAD = 28
const LABEL_W = 172
const VALUE_W = 74
const DOT = 26
const ROW_H = 30
const PHOTO = 120

/** One stat's bar: filled to a circle at the percentile, a faded bar short of the minimum, or the
 *  empty track. The same three states as the panel (Tracked.tsx). */
function ShareTrack({ stat, isDark, track: trackColor, tick }: { stat: TrackedStat; isDark: boolean; track: string; tick: string }) {
  const base = (
    <>
      <Box sx={{ position: 'absolute', left: 0, right: 0, top: '50%', height: 6, mt: '-3px', borderRadius: 999, bgcolor: trackColor }} />
      <Box sx={{ position: 'absolute', left: '50%', top: 7, bottom: 7, width: '1px', bgcolor: tick }} />
    </>
  )
  // Positions in px against the track's own width, which html2canvas reads off the layout.
  const at = (p: number) => `calc((100% - ${DOT}px) * ${p.toFixed(3)})`
  if (stat.pct != null) {
    const shown = Math.max(1, Math.round(stat.pct * 100))
    const { fill, ink } = percentileTone(shown, isDark)
    return (
      <Box sx={{ position: 'relative', height: DOT }}>
        {base}
        <Box sx={{ position: 'absolute', left: 0, top: '50%', height: 6, mt: '-3px', borderRadius: 999, bgcolor: fill, width: `calc(${at(stat.pct)} + ${DOT / 2}px)` }} />
        <Box sx={{
          position: 'absolute', top: 0, left: at(stat.pct), width: DOT, height: DOT, borderRadius: '50%', bgcolor: fill, color: ink,
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800, lineHeight: 1,
        }}>
          {shown}
        </Box>
      </Box>
    )
  }
  const p = stat.provisional
  const fill = p != null ? faded(percentileTone(Math.max(1, Math.round(p * 100)), isDark).fill, isDark) : null
  return (
    <Box sx={{ position: 'relative', height: DOT }}>
      {base}
      {p != null && fill && (
        <Box sx={{ position: 'absolute', left: 0, top: '50%', height: 10, mt: '-5px', borderRadius: 999, bgcolor: fill, width: `calc(${at(p)} + ${DOT / 2}px)` }} />
      )}
    </Box>
  )
}

/**
 * The picture. The reader's own theme, light or dark, so it looks like the panel they chose to share
 * (owner's call, Dec 15, 2026); either way it is the same size and type for everyone. Every color is
 * the theme's own, read once here and passed down as plain values, because html2canvas reads
 * computed styles and a fixed node outside the page's providers would otherwise lose them.
 */
function ShareCard({ data }: { data: PercentileShareData }) {
  const theme = useTheme()
  const { sections, rows, credit, isDark } = data
  const ink = theme.palette.text.primary
  const soft = theme.palette.text.secondary
  const rule = theme.palette.divider
  // The empty track is one step darker on white than the page's, where it barely showed its end.
  const track = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.11)'
  const tick = isDark ? 'rgba(255,255,255,0.38)' : 'rgba(0,0,0,0.38)'
  const logo = wpblLogo(credit.teamId)
  const portrait = wpblPortrait(credit.name)
  const face = portrait ?? logo
  // A face on the neutral studio gray, the site's PORTRAIT_GROUND: every team's main color is dark,
  // and so are most caps, so on it the outline of the head was lost (Dec 15, 2026). A team with no
  // face keeps its color behind the logo.
  const ground = portrait ? PORTRAIT_GROUND : wpblColor(credit.teamId)
  const anyFaded = sections.some(s => (rows[s.role] ?? []).some(st => s.keys.includes(st.key) && st.pct == null))
  return (
    <Box sx={{
      width: CARD_W, minHeight: CARD_H, boxSizing: 'border-box', p: `${PAD}px`, pt: `${PAD - 4}px`, bgcolor: theme.palette.background.paper, color: ink,
      fontFamily: 'Inter, system-ui, sans-serif', display: 'flex', flexDirection: 'column',
    }}>
      {/* Who and when, at the top: the first thing a feed shows of a tall picture. The face large and
          square (rounded corners, never a circle: owner's call, Dec 15, 2026), the words beside it
          filling its height rather than leaving the right of the card empty. */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
        <Box sx={{ width: PHOTO, height: PHOTO, borderRadius: '10px', overflow: 'hidden', flexShrink: 0, bgcolor: ground }}>
          {face && <img src={face} alt="" width={PHOTO} height={PHOTO} style={{ width: PHOTO, height: PHOTO, display: 'block' }} />}
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <Box sx={{ fontSize: 32, fontWeight: 800, lineHeight: 1.1 }}>{credit.name}</Box>
          {credit.teamName && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px', mt: '12px' }}>
              {/* On a badge in the team's color, as TeamBadge draws it: some marks are light and
                  vanished on the light card. A logo with its own ground fills the badge. */}
              {logo && (
                <Box sx={{ width: 26, height: 26, borderRadius: '6px', overflow: 'hidden', flexShrink: 0, bgcolor: wpblColor(credit.teamId), display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <img src={logo} alt="" width={26} height={26} style={wpblLogoFill(credit.teamId)
                    ? { width: 26, height: 26, display: 'block' }
                    : { width: 20, height: 20, objectFit: 'contain', display: 'block' }} />
                </Box>
              )}
              <Box sx={{ fontSize: 17, fontWeight: 700 }}>{credit.teamName}</Box>
            </Box>
          )}
          <Box sx={{ fontSize: 15, color: soft, mt: '6px' }}>
            {[credit.position, `${credit.season} WPBL${credit.postseason ? ' playoffs' : ''}${credit.through ? ` through ${credit.through}` : ''}`].filter(Boolean).join(' · ')}
          </Box>
          {/* Set apart by space, not a middle dot: a dot between two figures read as noise (owner's
              call, Dec 15, 2026). */}
          <Box sx={{ display: 'flex', gap: '14px', fontSize: 15, fontWeight: 700, mt: '4px' }}>
            {credit.sample.map(part => <span key={part}>{part}</span>)}
          </Box>
        </Box>
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mt: '20px' }}>
        {/* Capitals in the text, not by text-transform: captureNode repaints a data-caption line
            from its textContent, which a transform does not change. */}
        <Box data-caption sx={{ fontSize: 13, fontWeight: 800, letterSpacing: '0.08em', color: soft }}>PERCENTILES</Box>
        {anyFaded && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Box sx={{ width: 22, height: 10, borderRadius: 999, bgcolor: faded(percentileTone(75, isDark).fill, isDark) }} />
            <Box sx={{ fontSize: 12, color: soft }}>Faded: not qualified</Box>
          </Box>
        )}
      </Box>

      {sections.map((s, i) => (
        <Box key={s.title}>
          <Box sx={{ display: 'flex', alignItems: 'baseline', gap: '8px', mt: '10px', pb: '4px', borderBottom: `1px solid ${rule}` }}>
            <Box sx={{ width: LABEL_W, flexShrink: 0, fontSize: 15, fontWeight: 800 }}>{s.title}</Box>
            <Box sx={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr auto 1fr', fontSize: 12, color: soft, visibility: i === 0 ? 'visible' : 'hidden' }}>
              <span>Poor</span><span>Average</span><span style={{ textAlign: 'right' }}>Great</span>
            </Box>
            <Box sx={{ width: VALUE_W, flexShrink: 0 }} />
          </Box>
          {s.keys.map(key => {
            const def = defFor(s.role, key)
            const stat = rows[s.role]?.find(st => st.key === key) ?? null
            return (
              <Box key={key} sx={{ display: 'flex', alignItems: 'center', gap: '8px', height: ROW_H }}>
                <Box sx={{ width: LABEL_W, flexShrink: 0, fontSize: 15, fontWeight: 700, color: soft }}>{def.label}</Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  {stat ? <ShareTrack stat={stat} isDark={isDark} track={track} tick={tick} />
                    : <Box sx={{ fontSize: 12, color: soft }}>No data</Box>}
                </Box>
                <Box sx={{ width: VALUE_W, flexShrink: 0, textAlign: 'right', fontSize: 17, fontWeight: 800 }}>
                  {stat ? fmtFigure(def, stat.value, ERA_BASIS_CANONICAL) : '—'}
                </Box>
              </Box>
            )
          })}
        </Box>
      ))}

      {/* The credit, at the foot of the frame however few rows are above it. The dark logo has no CSS
          filter to whiten it (html2canvas draws none), so on a dark card it sits on a white tag, as
          the award card's does. */}
      <Box sx={{ flex: 1, minHeight: '14px' }} />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px', pt: '12px', borderTop: `1px solid ${rule}` }}>
        <Box sx={{ display: 'flex', bgcolor: isDark ? '#fff' : 'transparent', borderRadius: '3px', p: isDark ? '1px' : 0 }}>
          <img src="/logo-mark.png" alt="" width={33} height={18} style={{ height: 18, width: 'auto', display: 'block' }} />
        </Box>
        <Box sx={{ fontSize: 14, fontWeight: 800 }}>sportydolphin.fun</Box>
        <Box sx={{ ml: 'auto', fontSize: 12, color: soft }}>Percentile among qualified players</Box>
      </Box>
    </Box>
  )
}

type Picture = { blob: Blob; url: string } | 'failed' | null

const fileName = (c: PanelCredit) =>
  `${c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}-${c.season}-percentiles.png`

/**
 * The sheet: the picture once it is made, and what to do with it. Share where the browser can share
 * a file (phones, the installed app); Copy where it cannot but the clipboard takes an image (most
 * desktops); Save everywhere, the one action that cannot fail. A share the browser refuses falls back
 * to Save; one the reader cancels is left alone.
 */
export default function PercentileShareDialog({ data, onClose }: { data: PercentileShareData; onClose: () => void }) {
  const shellZ = useShellZ()
  const cardRef = useRef<HTMLDivElement>(null)
  const [picture, setPicture] = useState<Picture>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [copied, setCopied] = useState(false)
  const native = canNativeShareFiles()
  const copyable = !native && canCopyImage()

  // The card's own size, read before the capture, so the preview's box is the picture's shape from
  // the first frame and the buttons under it do not move when it lands.
  useLayoutEffect(() => {
    const r = cardRef.current?.getBoundingClientRect()
    if (r) setSize({ w: r.width, h: r.height })
  }, [])

  useEffect(() => {
    let alive = true
    let url: string | null = null
    ;(async () => {
      const node = cardRef.current
      const blob = node ? await captureNode(node, 2) : null
      if (!alive) return
      if (!blob) { setPicture('failed'); return }
      url = URL.createObjectURL(blob)
      setPicture({ blob, url })
    })().catch(err => {
      console.warn('[percentiles] capture failed:', err)
      if (alive) setPicture('failed')
    })
    return () => { alive = false; if (url) URL.revokeObjectURL(url) }
  }, [])

  const ready = picture && picture !== 'failed' ? picture : null
  const name = fileName(data.credit)
  const done = (action: 'share' | 'copy' | 'save') => track(EVENTS.WPBL_IMAGE_SHARED, { kind: 'percentiles', action })

  const share = async () => {
    if (!ready) return
    const file = new File([ready.blob], name, { type: 'image/png' })
    try {
      // The link rides in the text: Messages, WhatsApp and X keep it beside the picture, and a target
      // that takes only the file (Instagram) drops it harmlessly. Never `url` beside `files`: some
      // iOS targets then share the link alone and lose the picture.
      const text = `${data.credit.name}'s ${data.credit.season} WPBL percentiles ${data.credit.url}`
      await navigator.share({ files: [file], title: `${data.credit.name}: percentiles`, text })
      done('share')
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return
      downloadBlob(ready.blob, name)
      done('save')
    }
  }
  const copy = async () => {
    if (!ready) return
    try {
      await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': ready.blob })])
      setCopied(true)
      done('copy')
    } catch {
      downloadBlob(ready.blob, name)
      done('save')
    }
  }
  const save = () => { if (ready) { downloadBlob(ready.blob, name); done('save') } }

  return (
    <>
      {/* The card, where html2canvas can reach it and the eye cannot. Its own theme provider is the
          page's, since this portal renders under the same tree. */}
      {createPortal(
        <div ref={cardRef} aria-hidden style={{ position: 'fixed', left: -99999, top: 0, pointerEvents: 'none', zIndex: -1 }}>
          <ShareCard data={data} />
        </div>,
        document.body,
      )}
      <Dialog open onClose={onClose} maxWidth="xs" fullWidth
        // Above the side panel or sheet the panel sits in, whose z-index rises each time one opens.
        sx={{ zIndex: (shellZ ?? 1500) + 10 }}>
        <DialogTitle sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 800, pb: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
          Share percentiles
          <Box component="button" type="button" aria-label="Close" onClick={onClose} sx={{
            border: 'none', bgcolor: 'transparent', color: 'text.secondary', cursor: 'pointer', font: 'inherit',
            fontSize: TYPE_SCALE.title, lineHeight: 1, p: 0.75, borderRadius: 999, ...FOCUS_RING, ...hoverOnly({ color: 'text.primary' }),
          }}>✕</Box>
        </DialogTitle>
        <DialogContent>
          <Box sx={{
            width: '100%', aspectRatio: size ? `${size.w} / ${size.h}` : '540 / 760', maxHeight: '60vh',
            display: 'flex', justifyContent: 'center', mx: 'auto',
          }}>
            {ready ? (
              <Box component="img" src={ready.url} alt={`${data.credit.name}'s ${data.credit.season} percentiles`}
                sx={{ maxWidth: '100%', maxHeight: '60vh', height: '100%', objectFit: 'contain', display: 'block', borderRadius: 1, border: 1, borderColor: 'outline' }} />
            ) : picture === 'failed' ? (
              <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', alignSelf: 'center' }}>Image failed</Typography>
            ) : (
              <Skeleton variant="rounded" sx={{ width: '100%', height: '100%' }} />
            )}
          </Box>
          <Box sx={{ display: 'flex', gap: 1, mt: 2, flexWrap: 'wrap' }}>
            {native && (
              <Button variant="contained" disableElevation startIcon={<IosShare />} disabled={!ready} onClick={() => { void share() }} sx={{ flex: 1, fontWeight: 800, whiteSpace: 'nowrap' }}>
                Share
              </Button>
            )}
            {copyable && (
              <Button variant="contained" disableElevation startIcon={<ContentCopy />} disabled={!ready} onClick={() => { void copy() }} sx={{ flex: 1, fontWeight: 800, whiteSpace: 'nowrap' }}>
                {copied ? 'Copied' : 'Copy'}
              </Button>
            )}
            <Button variant="outlined" startIcon={<Download />} disabled={!ready} onClick={save} sx={{ flex: 1, fontWeight: 800, whiteSpace: 'nowrap' }}>
              Save
            </Button>
          </Box>
        </DialogContent>
      </Dialog>
    </>
  )
}
