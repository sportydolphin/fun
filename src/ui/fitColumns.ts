import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'

/**
 * The order a row table gives up its stat columns when it is wider than its box.
 *
 * A wide table used to scroll sideways, which on a phone and in the desktop side panel (a 525px
 * column drawn at the phone layout) put OPS, the column most readers came for, off the right edge
 * of an eighteen-column career (530px against 375). A reader who never swipes never learns it is
 * there. So the columns that matter least give way and the slash line stays in view.
 *
 * THREE TIERS. Any column this file does not name goes first, rightmost first: the tail of a full
 * line is where the rarities are (HBP, SH, pLI), and a list of the rare ones cannot keep up with
 * every table. Then DROP_ORDER, least used first. KEEP never goes. Until v1.263.1 an unnamed column
 * was the one that never went, so the Standard line kept HBP and SH and dropped H.
 *
 * MEASURED, NOT PICKED BY BREAKPOINT, for the reason names shorten by measure (src/ui/names.ts): a
 * fixed list per width cannot know the reader's text size or the panel's width, so it would either
 * still overflow at Large text or drop columns a desktop had room for.
 */
export const DROP_ORDER = [
  'SH', 'SF', 'IBB', 'GDP', 'HBP', 'CS', 'TB', '3B', 'AB', '2B', 'SB', 'GS', 'SV', 'HLD', 'ER', 'R',
  'BB', 'RBI', 'G', 'P', 'SO', 'H',
]
/** Never dropped: the lead's companions a line is read by, and the figures it is judged on. */
const KEEP = new Set([
  'PA', 'BF', 'HR', 'AVG', 'OBP', 'SLG', 'OPS', 'IP', 'W-L', 'ERA', 'WHIP', 'FIP', 'wOBA', 'wRC+', 'OPS+', 'ERA+',
  'WAR', 'Pos WAR', 'Pit WAR', 'POS', 'DEC', 'Pos',
])

/**
 * What a table that repeats a fuller one may give up after DROP_ORDER, least needed first: the
 * season summary, whose every column is also in the tables under All stats. At readable cell
 * padding its nine KEEP columns are wider than a phone, so without these the last one (the WAR)
 * was cut at the edge. wOBA and FIP go first because wRC+ and ERA sit beside them.
 */
export const SUMMARY_DROP_ORDER = ['wOBA', 'FIP', 'PA', 'BF', 'OBP', 'WHIP']

/** `headers` in the order they leave: unnamed ones from the right, then DROP_ORDER, then `extra`. */
export function dropSequence(headers: string[], extra: readonly string[] = []): string[] {
  const named = new Set([...DROP_ORDER, ...extra])
  const unnamed = headers.filter(h => !named.has(h) && !KEEP.has(h)).reverse()
  return [...unnamed, ...DROP_ORDER.filter(h => headers.includes(h)), ...extra.filter(h => headers.includes(h))]
}

/**
 * Which of `headers` to draw so the table inside `scrollerRef` fits it, plus the reader's way back
 * to every column (`showAll`), which brings the sideways scroll back on purpose.
 *
 * `shape` is anything else that changes how wide the table draws (the row count, loading or not):
 * when it or the box's width changes, the drop is measured again from every column.
 * Each step is a layout effect, so the columns settle before the browser paints.
 */
export function useFitColumns(scrollerRef: RefObject<HTMLElement | null>, headers: string[], shape: string, extra?: readonly string[]) {
  // BY THE NAMES, NOT THE ARRAYS. Callers build `headers` afresh on every render, so keyed on the
  // array the measuring effect below ran again on each render of the card, and its reads forced a
  // layout every time. Under a search pick's morph the card's first renders after it mounts fall in
  // the flight, and those layouts cost the phone frames there (Dec 18, 2026).
  const headerKey = headers.join('\n')
  const extraKey = extra?.join('\n') ?? ''
  const droppable = useMemo(
    () => dropSequence(headerKey ? headerKey.split('\n') : [], extraKey ? extraKey.split('\n') : []),
    [headerKey, extraKey],
  )
  const [drop, setDrop] = useState(0)
  const [showAll, setShowAll] = useState(false)
  const [width, setWidth] = useState(0)
  const sig = `${width}|${headers.join(',')}|${shape}`
  const [seen, setSeen] = useState(sig)
  // showAll goes too: the drop can only be measured with the columns out of the way, and a count
  // measured for the old width would label the control wrongly.
  if (seen !== sig) { setSeen(sig); setDrop(0); setShowAll(false) }

  // The table also widens on its own as its figures land (a rate replacing a dash, a font
  // arriving), with nothing in `shape` to say so. That only ever asks for MORE to go, so it bumps a
  // re-check rather than starting over, which would loop: each drop narrows the table again.
  const [grown, setGrown] = useState(0)
  // THE SIZES THE COLUMNS WERE LAST MEASURED AT, and an observer that reports the same size changes
  // nothing. Every observer reports once just after it starts, with the size it found. Under a
  // search pick's morph that report comes after the browser captures the new page, in the first
  // frames of the flight. When it always set state, every table on a player sheet re-rendered there
  // (`width` began at 0, so the first report reset the drop and measured it all over again), and the
  // phone's growth lost about 100ms of frames mid-flight at 4x CPU (`npm run sweep -- --pick-motion`,
  // Dec 18, 2026).
  const measured = useRef<{ box: number; table: number } | null>(null)
  useLayoutEffect(() => {
    const el = scrollerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const box = new ResizeObserver(() => {
      const w = el.clientWidth
      if (w !== measured.current?.box) setWidth(w)
    })
    box.observe(el)
    const table = new ResizeObserver(([entry]) => {
      const w = entry.borderBoxSize?.[0]?.inlineSize ?? entry.target.getBoundingClientRect().width
      if (measured.current == null || Math.abs(w - measured.current.table) > 0.5) setGrown(n => n + 1)
    })
    if (el.firstElementChild) table.observe(el.firstElementChild)
    return () => { box.disconnect(); table.disconnect() }
  }, [scrollerRef])

  useLayoutEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    // On every pass, the drop's own included: the table it leaves is the size the observer then reports.
    measured.current = { box: el.clientWidth, table: el.firstElementChild?.getBoundingClientRect().width ?? 0 }
    if (showAll) return
    const over = el.scrollWidth - el.clientWidth
    if (over <= 0 || drop >= droppable.length) return
    // MEASURED ONCE, NOT A COLUMN A RENDER. Dropping one column per pass took a phone-width card
    // through a render for every column it gave up, and every table starts over each time its data
    // lands (the line, then the league row, then the ranks): under CI's CPU, MLB and WPBL player
    // cards ran past the layout sweep's 10s and failed it at random (Nov 30, 2026). So the columns
    // still to go are read off their header cells and dropped together. A column with no header
    // cell of its own name falls back to one at a time, and this effect checks again either way.
    const widths = new Map([...el.querySelectorAll('thead th')].map(th => [th.textContent?.trim() ?? '', th.getBoundingClientRect().width]))
    let next = drop, freed = 0
    while (next < droppable.length && freed < over) {
      const w = widths.get(droppable[next])
      if (w == null) { if (next === drop) next++; break }
      freed += w
      next++
    }
    setDrop(next)
  }, [scrollerRef, drop, droppable, showAll, sig, grown])

  const gone = droppable.slice(0, drop)
  const keep = headers.map(h => showAll || !gone.includes(h))
  // `hidden` stays the count the box cannot fit while every column is out, so the control that put
  // them back is still there to take them away.
  return { keep, hidden: gone.length, showAll, toggle: () => setShowAll(v => !v) }
}
