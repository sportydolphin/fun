// The branded frame around a chart: the team-color strip, the title, the chart, the site's mark.
//
// DRAWN ON A CANVAS, NOT CAPTURED FROM THE PAGE. The awards cards go through html2canvas because
// they are laid out as HTML; a chart is already a canvas, and drawing the frame around it here
// keeps the export exactly the pixels the preview shows, at the platform's exact size, with no
// dependence on the reader's text scale or theme. The preview IS this canvas, shrunk by CSS.
import { FORMATS, THEME_COLORS, type FrameFormat, type VisualTheme } from './spec'

/** The four team hues in the site's own order (BOS, LA, NY, SF): the strip across the top. */
const STRIP = ['#3bb270', '#d9ad4a', '#5bb2ec', '#b48af0']

export interface FrameText {
  title: string
  subtitle: string
  /** Bottom right, beside the site's mark: the size key on a scatter ("Size: PA"). */
  note: string
}

export interface FrameLayout {
  w: number
  h: number
  /** The type unit, 1 at 1080 wide; a link card's short height pulls it down a little. */
  u: number
  pad: number
  titleLines: string[]
  titleSize: number
  subtitleSize: number
  /** Where the chart goes. */
  chart: { x: number; y: number; w: number; h: number }
  footerY: number
  footerSize: number
}

const FONT = 'Inter, system-ui, sans-serif'

/** Words into at most `max` lines of `width`, the last ending in an ellipsis if it must. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const w of words) {
    const next = line ? `${line} ${w}` : w
    if (ctx.measureText(next).width <= width || !line) line = next
    else { lines.push(line); line = w }
  }
  if (line) lines.push(line)
  if (lines.length <= max) return lines
  const kept = lines.slice(0, max)
  let last = kept[max - 1]
  while (last && ctx.measureText(`${last}…`).width > width) last = last.slice(0, -1).trimEnd()
  kept[max - 1] = `${last}…`
  return kept
}

export function frameLayout(format: FrameFormat, text: FrameText): FrameLayout {
  const { w, h } = FORMATS[format]
  const u = Math.min(w, h * 1.6) / 1080
  const pad = Math.round(56 * u)
  const titleSize = Math.round(56 * u)
  const subtitleSize = Math.round(30 * u)
  const footerSize = Math.round(24 * u)
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.font = `800 ${titleSize}px ${FONT}`
  const titleLines = text.title ? wrap(ctx, text.title, w - pad * 2, 2) : []
  let y = pad + Math.round(10 * u)            // under the strip
  y += titleLines.length * Math.round(titleSize * 1.12)
  if (text.subtitle) y += Math.round(10 * u) + subtitleSize
  y += Math.round(32 * u)
  const footerH = Math.round(40 * u)
  const footerY = h - pad - footerH
  const chart = { x: pad, y, w: w - pad * 2, h: Math.max(80, footerY - Math.round(28 * u) - y) }
  return { w, h, u, pad, titleLines, titleSize, subtitleSize, chart, footerY, footerSize }
}

/** The site's mark, read once: the same file the browser tab shows. */
let icon: Promise<HTMLImageElement | null> | null = null
function siteIcon(): Promise<HTMLImageElement | null> {
  icon ??= new Promise(resolve => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = '/icon.svg'
  })
  return icon
}

/** Inter is self-hosted and loads on first use; a canvas draws in whatever is ready, so ask first. */
export async function framesReady(): Promise<void> {
  if (!('fonts' in document)) return
  await Promise.all(['500', '700', '800'].map(wt => document.fonts.load(`${wt} 24px Inter`).catch(() => [])))
}

export async function composeFrame(chart: HTMLCanvasElement, layout: FrameLayout, theme: VisualTheme, text: FrameText): Promise<HTMLCanvasElement> {
  const col = THEME_COLORS[theme]
  const { w, h, u, pad } = layout
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  const ctx = out.getContext('2d')!
  ctx.fillStyle = col.bg
  ctx.fillRect(0, 0, w, h)

  const strip = Math.max(6, Math.round(10 * u))
  STRIP.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect((w / STRIP.length) * i, 0, w / STRIP.length + 1, strip) })

  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'
  let y = pad + Math.round(10 * u)
  ctx.fillStyle = col.ink
  ctx.font = `800 ${layout.titleSize}px ${FONT}`
  for (const line of layout.titleLines) { ctx.fillText(line, pad, y); y += Math.round(layout.titleSize * 1.12) }
  if (text.subtitle) {
    y += Math.round(10 * u)
    ctx.fillStyle = col.ink2
    ctx.font = `500 ${layout.subtitleSize}px ${FONT}`
    ctx.fillText(text.subtitle, pad, y, w - pad * 2)
  }

  ctx.drawImage(chart, layout.chart.x, layout.chart.y)

  // The footer: the mark and the address on the left, the note on the right.
  const fy = layout.footerY
  const iconSize = Math.round(40 * u)
  const img = await siteIcon()
  let fx = pad
  if (img) { ctx.drawImage(img, fx, fy, iconSize, iconSize); fx += iconSize + Math.round(12 * u) }
  ctx.textBaseline = 'middle'
  ctx.fillStyle = col.ink
  ctx.font = `700 ${layout.footerSize}px ${FONT}`
  ctx.fillText('sportydolphin.fun', fx, fy + iconSize / 2)
  if (text.note) {
    ctx.textAlign = 'right'
    ctx.fillStyle = col.ink2
    ctx.font = `500 ${layout.footerSize}px ${FONT}`
    ctx.fillText(text.note, w - pad, fy + iconSize / 2)
  }
  return out
}
