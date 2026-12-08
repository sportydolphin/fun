// THE FIND BOARD'S QUESTION TYPED AS WORDS, for both sections (src/ui/finderBoard.tsx owns the board).
//
// Three places draw it, one model (owner's notes, Dec 8, 2026):
// - A PHONE gets a tap target shaped like the box, which opens a full-height panel with the box pinned
//   at its top: the reading, the names it may mean, then the answer's top three, redrawn as the words
//   change. The box sat mid-page and nothing read `visualViewport`, so the browser parked it just over
//   the keyboard and drew the reading, the names and the results below it, out of sight.
// - A DESKTOP keeps the box in the card, with the same list as a dropdown under it. `/` focuses it and
//   the arrows walk the list, as the site search's own box does.
// - "+ Add" holds it at the top of its picker once a question is asked, so there is one way to add a
//   piece rather than a box above the chips and a menu beside them.
// The top three are the search's own phone card (SearchPreviewStrip), fed by the same reader, so the
// panel and the search box show one answer the same way.

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Box, Modal, Popper, Typography } from '@mui/material'
import SearchIcon from '@mui/icons-material/Search'
import { describeFinderConditions, describeFinderCuts, describeFinderQuery, finderFields, finderPitcherApplies, finderPlayerApplies,
  type FinderBoardSide, type FinderPer, type FinderQuery } from '../league/finder'
import type { SearchPreview } from '../mlb/state/SearchBridgeContext'
import { SearchPreviewStrip, STRIP_SX } from '../SearchPreviewPane'
import { ACCENT_EDGE, CARD_BORDER, TYPE_SCALE } from './card'
import { FOCUS_RING, TAPPABLE, hoverOnly, pressable } from './interaction'
import { NameText } from './NameText'
import { chromePx } from './scale'
import { usePhoneLayout } from './ModalShell'
import type { FinderReading } from './finderBoard'

/** A reading's grain, said before it where the words alone would not say it. */
const GRAIN_LEAD: Record<FinderPer, string> = { game: '', club: 'Club: ', inning: 'Inning: ', pa: 'PA: ', season: 'Season: ' }

// A FIELD IS SQUARE-CORNERED AND ONLY A FIELD IS. The grain switch is a pill toggle and the examples
// are links; when all three were the same rounded outline, the form read as a heap of identical
// chips with no telling which one was the question.
export const fieldSx = {
  ...FOCUS_RING,
  minHeight: chromePx(34), py: 0.4,
  borderRadius: 1.5, border: '1px solid', borderColor: CARD_BORDER,
  bgcolor: 'background.paper', color: 'text.primary',
  fontSize: TYPE_SCALE.meta, fontWeight: 700, fontFamily: 'inherit',
  ...hoverOnly({ borderColor: 'text.disabled' }),
} as const

/** A quiet text button the height of a field, for Add, Clear and Done. */
export const textButtonSx = {
  ...FOCUS_RING,
  display: 'inline-flex', alignItems: 'center', flexShrink: 0,
  minHeight: chromePx(34), px: 1.25, borderRadius: 999, cursor: 'pointer', userSelect: 'none',
  color: 'text.secondary', fontSize: TYPE_SCALE.meta, fontWeight: 700,
  ...hoverOnly({ color: 'text.primary' }),
} as const

/** The team, opponent, venue and players in words: "for NY, vs LA, at home, by K. Whitmore". */
export function scopeWords(side: FinderBoardSide, q: Pick<FinderQuery, 'teamId' | 'oppId' | 'venue' | 'per' | 'batterId' | 'pitcherId' | 'playerId' | 'byClub' | 'from' | 'to' | 'last' | 'hand' | 'extra' | 'dh' | 'stretch'>,
  clubAbbr: (id: string) => string, name: (id: string) => string = id => id): string {
  const pa = q.per === 'pa'
  const against = finderPitcherApplies(side, q.per)
  return [
    !pa && q.playerId && finderPlayerApplies(side, q.per, q.byClub) && `by ${name(q.playerId)}`,
    q.teamId && `for ${clubAbbr(q.teamId)}`,
    q.oppId && `vs ${clubAbbr(q.oppId)}`,
    q.venue === 'home' ? 'at home' : q.venue === 'away' ? 'on the road' : null,
    pa && q.batterId && `by ${name(q.batterId)}`,
    against && q.pitcherId && `against ${name(q.pitcherId)}`,
    // The span, the last N games and the arm, mid-sentence: "since Aug 1", "vs LHP". A month keeps its capital.
    // A kind of game and a stretch: "in extra innings", "in a 5-game stretch".
    ...describeFinderCuts(side, q).map(c => (c.key === 'stretch' ? `in a ${c.text}`
      : c.key === 'extra' || c.key === 'dh' ? `in ${c.text.toLowerCase()}`
      : c.text.replace(/^(Since|Through|Last|Vs)\b/, w => w.toLowerCase()))),
  ].filter(Boolean).join(', ')
}

// THE EXAMPLE IN THE BOX IS ONE THE SIDE AND GRAIN ON SCREEN CAN ASK. It said "2+ RBI" over a
// pitcher's plate appearances and "5 HR" over Fielding (Dec 5, 2026 audit).
const START_EXAMPLE: Record<FinderBoardSide, string> = { hitting: '3 hits at home, 5 HR', pitching: '8 strikeouts, 0 walks', fielding: '2 errors at home' }
const ADD_EXAMPLE: Record<FinderBoardSide, string> = { hitting: 'vs LA, 2+ RBI', pitching: 'vs LA, at home', fielding: 'vs LA, at home' }
function askExample(side: FinderBoardSide, per: FinderPer, asking: boolean): string {
  if (per === 'pa' && side !== 'fielding') {
    return asking ? '2 outs, at home' : side === 'pitching' ? 'Strikeouts on 3-2' : 'Home runs on 0-2'
  }
  return asking ? ADD_EXAMPLE[side] : START_EXAMPLE[side]
}

/** A ranking in words, the way the search titles it: "Highest batting average", "Most walks in a game",
 *  then what cuts it ("Most home runs, bases loaded"). Without the cut, "most grand slams" and "most hr
 *  with risp" both previewed as the plain leaderboard they are not. The bar a rate brings (`pa`, `ip`)
 *  is the board's business, not the question's. */
export function rankWords(side: FinderBoardSide, per: FinderPer, rank: { lead: string; field: string }, byClub: boolean,
  conditions: FinderQuery['conditions'] = []): string {
  const label = finderFields(side, per, true, byClub).find(f => f.key === rank.field)?.label ?? rank.field
  // An initialism keeps its capitals: "Highest OPS", "Lowest ERA".
  const stat = /^[A-Z]{2}/.test(label) ? label : label.toLowerCase()
  const at = per === 'game' ? ' in a game' : per === 'inning' ? ' in an inning' : per === 'pa' ? ' in a plate appearance' : ''
  const cuts = conditions.filter(c => c.field !== rank.field && c.field !== 'pa' && c.field !== 'ip')
  // Mid-sentence, so lower case, except an initialism ("RISP").
  const cut = cuts.length ? describeFinderConditions(side, { per, conditions: cuts })
    .map(p => (/^[A-Z]{2}/.test(p.text) ? p.text : p.text.charAt(0).toLowerCase() + p.text.slice(1))) : []
  return [`${rank.lead} ${stat}${at}${byClub ? ' by a team' : ''}`, ...cut].join(', ')
}

/** The parser's ignored words as the reader typed them: it lowercases, and "Ignored: cleveland" read
 *  as a typo the reader had not made. */
export function asTyped(words: string[], text: string): string[] {
  const escape = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return words.map(w => text.match(new RegExp(`(?<![\\p{L}\\p{N}])${escape(w)}(?![\\p{L}\\p{N}])`, 'iu'))?.[0] ?? w)
}

/**
 * Something read for the reading on screen once the typing pauses, and kept by question so going back
 * over a word does not ask again. Undefined while it is being read.
 */
function useReadingRead<T>(r: FinderReading | null, read: ((r: FinderReading) => Promise<T | null>) | undefined): T | null | undefined {
  const key = r ? JSON.stringify(r) : ''
  const done = useRef(new Map<string, T | null>())
  const [, bump] = useState(0)
  const latest = useRef(r)
  latest.current = r
  useEffect(() => {
    if (!key || !read || done.current.has(key)) return
    let live = true
    const t = setTimeout(() => {
      const asked = latest.current
      if (!asked) return
      read(asked).catch(() => null).then(a => { done.current.set(key, a); if (live) bump(n => n + 1) })
    }, 300)
    return () => { live = false; clearTimeout(t) }
  }, [key, read])
  return key ? done.current.get(key) : undefined
}

/**
 * THE KEYBOARD'S TOP, as the visible part of the page: `visualViewport` is what the screen shows once a
 * phone keyboard is up, which `100dvh` and `position: fixed` do not see in every browser. Null where
 * the browser has none, which keeps the panel at the full screen.
 */
function useVisibleViewport(on: boolean): { top: number; height: number } | null {
  const [box, setBox] = useState<{ top: number; height: number } | null>(null)
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    if (!on || !vv) { setBox(null); return }
    const update = () => setBox({ top: vv.offsetTop, height: vv.height })
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => { vv.removeEventListener('resize', update); vv.removeEventListener('scroll', update) }
  }, [on])
  return box
}

export interface AskProps {
  side: FinderBoardSide
  /** The grain on screen, for the example the empty box shows. */
  per: FinderPer
  /** A question is already set, so the box adds to it rather than starting one. */
  asking: boolean
  parse: (text: string) => FinderReading[]
  onAsk: (r: FinderReading) => void
  clubAbbr: (id: string) => string
  /** A player id to the name the reading says back ("by Amira Hondras"). */
  name?: (id: string) => string
  /** The reading's answer before it is asked ("Leader .412 · Amira Hondras"), or null for none. */
  answer?: (r: FinderReading) => Promise<string | null>
  /** The reading's top three, in the search's own phone card, or null for none. */
  preview?: (r: FinderReading) => Promise<SearchPreview | null>
  /** The players the words may mean, with the words rewritten to name them (`nameSuggestions`). */
  names?: (text: string) => { id: string; name: string; text: string }[]
}

/** One way the words read, as its row says it: "Ask › Season: Highest batting average, for NY". */
function readingWords(r: FinderReading, side: FinderBoardSide, text: string, clubAbbr: (id: string) => string, name?: (id: string) => string): string {
  // A question that is only a player and a cut ("Hondras vs RHP") has no stat to describe, so the
  // reading is the scope alone: "every season line, by Amira Hondras" buried the player.
  const scope = scopeWords(r.side, r, clubAbbr, name)
  // A RANKING IS SAID AS ONE: "Highest batting average, vs LHP", where the board's statement of the same
  // question ("AVG at least .001, PA at least 10") reads as a filter nobody asked for.
  const ranked = r.rank ? rankWords(r.side, r.per, r.rank, !!r.byClub, r.conditions) : ''
  const stated = ranked || (r.conditions.length || !scope ? describeFinderQuery(r.side, r) : '')
  const lead = ranked ? '' : GRAIN_LEAD[r.per]
  return `${lead}${[stated, scope].filter(Boolean).join(', ')}${r.side !== side ? ` (${r.side})` : ''}${r.ignored.length ? `. Ignored: ${asTyped(r.ignored, text).join(' ')}` : ''}`
}

/** The box's state: the words, the readings (best first, three at most), the names, and which row
 *  the arrows have lit. */
function useAsk({ side, parse, onAsk, names, clubAbbr, name }: AskProps, done?: () => void) {
  const [text, setText] = useState('')
  // WHAT THE LAST QUESTION DROPPED, kept past the Ask. Said only in the preview, it vanished with the
  // text the moment the chips appeared, and "2 hits at home vs Cleveland" became a list of every
  // home game with nothing to say the team had been left out (Nov 10, 2026 audit).
  const [dropped, setDropped] = useState<string[]>([])
  const [lit, setLit] = useState(0)
  const all = text.trim() ? parse(text) : []
  const first = all.find(r => r.side === side) ?? all[0] ?? null
  // A READING THAT USES EVERY WORD outranks the ones that drop some: "most hr 10+ g" offered "games
  // played at least 10, Ignored: hr" under the ranking it asked for.
  const whole = !!first && first.ignored.length === 0
  const readings = first ? [first, ...all.filter(r => r !== first && (!whole || r.ignored.length === 0))].slice(0, 3) : []
  const offered = names && text.trim() ? names(text) : []
  const count = readings.length + offered.length
  const at = count ? Math.min(lit, count - 1) : 0
  const reading = readings[at < readings.length ? at : 0] ?? null
  const ask = (r: FinderReading | null) => {
    if (!r) return
    onAsk(r); setDropped(asTyped(r.ignored, text)); setText(''); setLit(0); done?.()
  }
  const take = (t: string) => { setText(`${t} `); setDropped([]); setLit(0) }
  const change = (t: string) => { setText(t); setDropped([]); setLit(0) }
  // ENTER TAKES THE LIT ROW, the arrows move it, as the site search's box does.
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && count) { e.preventDefault(); setLit((at + 1) % count) }
    else if (e.key === 'ArrowUp' && count) { e.preventDefault(); setLit((at - 1 + count) % count) }
    else if (e.key === 'Enter') {
      e.preventDefault()
      if (at >= readings.length && offered[at - readings.length]) take(offered[at - readings.length].text)
      else ask(reading)
    }
  }
  const words = (r: FinderReading) => readingWords(r, side, text, clubAbbr, name)
  return { text, change, dropped, readings, offered, reading, at, ask, take, onKeyDown, words }
}

type AskState = ReturnType<typeof useAsk>

/** The box itself: the mark, the words, and Ask. */
function AskField({ state, props, inputRef, autoFocus = false, onFocus, label = 'Ask in words', listId }: {
  state: AskState; props: AskProps; inputRef?: React.Ref<HTMLInputElement>; autoFocus?: boolean
  onFocus?: () => void; label?: string; listId?: string
}) {
  const open = !!listId && !!state.text.trim()
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
      <Box sx={{ position: 'relative', flex: 1, minWidth: 0 }}>
        <SearchIcon aria-hidden sx={{
          position: 'absolute', left: chromePx(10), top: '50%', transform: 'translateY(-50%)',
          fontSize: chromePx(18), color: 'text.secondary', pointerEvents: 'none',
        }} />
        <Box component="input" ref={inputRef} type="search" aria-label={label} autoFocus={autoFocus}
          role="combobox" aria-expanded={open} aria-controls={open ? listId : undefined} aria-autocomplete="list"
          aria-activedescendant={open && listId ? `${listId}-${state.at}` : undefined}
          placeholder={askExample(props.side, props.per, props.asking)}
          value={state.text} enterKeyHint="search" onFocus={onFocus}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => state.change(e.target.value)}
          onKeyDown={state.onKeyDown}
          sx={{ ...fieldSx, boxSizing: 'border-box', width: '100%', pl: `calc(${chromePx(10)} + ${chromePx(18)} + 0.5rem)`, pr: 1.5, fontWeight: 600, textOverflow: 'ellipsis', '&::placeholder': { color: 'text.secondary', opacity: 1 } }} />
      </Box>
      <Box {...pressable(() => state.ask(state.reading))} aria-disabled={!state.reading || undefined} sx={{
        ...textButtonSx, border: '1px solid', borderColor: state.reading ? ACCENT_EDGE : CARD_BORDER,
        color: state.reading ? ACCENT_EDGE : 'text.secondary', cursor: state.reading ? 'pointer' : 'default',
      }}>{props.asking ? 'Add' : 'Ask'}</Box>
    </Box>
  )
}

/** What the words read as, then the answer and its top three, then the names: one list the arrows walk. */
function AskSuggestions({ state, props, listId, idle }: { state: AskState; props: AskProps; listId: string; idle?: React.ReactNode }) {
  const answered = useReadingRead(state.reading, props.answer)
  const previewed = useReadingRead(state.reading, props.preview)
  if (!state.text.trim()) {
    if (state.dropped.length) {
      return <Typography sx={{ px: 0.5, fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>Ignored: {state.dropped.join(' ')}</Typography>
    }
    return idle ? <>{idle}</> : null
  }
  const rowSx = (on: boolean) => ({
    ...FOCUS_RING, ...TAPPABLE, display: 'block', minWidth: 0, cursor: 'pointer', borderRadius: 1, px: 0.75, py: 0.6,
    fontSize: TYPE_SCALE.meta, color: 'text.secondary', overflowWrap: 'anywhere',
    bgcolor: on ? 'action.selected' : 'transparent',
  }) as const
  return (
    <Box id={listId} role="listbox" aria-label="Readings" sx={{ display: 'flex', flexDirection: 'column', gap: 0.25 }}>
      {state.readings.length === 0 && (
        <Typography sx={{ px: 0.75, py: 0.6, fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>
          Name a stat and a number: 3 hits, 0 walks, .300 on the season.
        </Typography>
      )}
      {state.readings.map((r, i) => (
        <Box key={i} id={`${listId}-${i}`} role="option" aria-selected={i === state.at} {...pressable(() => state.ask(r))} sx={rowSx(i === state.at)}>
          <Box component="span" sx={{ fontWeight: 800, color: ACCENT_EDGE }}>{props.asking ? 'Add ›' : 'Ask ›'}</Box>{' '}
          {state.words(r)}
        </Box>
      ))}
      {/* THE ANSWER ON A LINE OF ITS OWN, so a long one wraps rather than cutting a name, held at its
          height while it is read so the list does not jump under the reader's typing. */}
      {state.reading && props.answer && (
        <Typography aria-live="polite" sx={{ minHeight: '1.5rem', px: 0.75, fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.primary' }}>
          {answered ?? ''}
        </Typography>
      )}
      {state.reading && props.preview && (
        <Box sx={{ px: 0.75, ...STRIP_SX }}>
          <SearchPreviewStrip preview={previewed ?? null} loading={previewed === undefined} shape="table" />
        </Box>
      )}
      {state.offered.length > 0 && (
        <Box role="group" aria-label="Players" sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, px: 0.5, pt: 0.75 }}>
          {state.offered.map((o, j) => {
            const i = state.readings.length + j
            return (
              <Box key={o.id} id={`${listId}-${i}`} role="option" aria-selected={i === state.at} {...pressable(() => state.take(o.text))} sx={{
                ...FOCUS_RING, ...TAPPABLE, display: 'inline-flex', alignItems: 'center', minWidth: 0, maxWidth: '100%',
                minHeight: chromePx(30), px: 1.25, borderRadius: 999, border: '1px solid', borderColor: ACCENT_EDGE,
                color: ACCENT_EDGE, fontSize: TYPE_SCALE.meta, fontWeight: 700, cursor: 'pointer',
                bgcolor: i === state.at ? 'action.selected' : 'transparent',
              }}>
                <NameText name={o.name} component="span" sx={{ fontSize: 'inherit', fontWeight: 'inherit', color: 'inherit' }} />
              </Box>
            )
          })}
        </Box>
      )}
    </Box>
  )
}

/**
 * THE PHONE'S QUESTION MODE: the box at the top of the screen and everything it says under it, sized to
 * what the keyboard leaves (`useVisibleViewport`). Ask, Enter or a reading commits and closes.
 */
function AskPanel({ open, onClose, props, asking }: { open: boolean; onClose: () => void; props: AskProps; asking: boolean }) {
  const state = useAsk(props, onClose)
  const box = useVisibleViewport(open)
  const listId = asking ? 'find-add-panel' : 'find-ask-panel'
  return (
    <Modal open={open} onClose={onClose} aria-label={asking ? 'Add to the question' : 'Ask a question'}>
      <Box sx={{
        position: 'fixed', left: 0, right: 0, top: box ? `${box.top}px` : 0, height: box ? `${box.height}px` : '100dvh',
        display: 'flex', flexDirection: 'column', bgcolor: 'background.default', outline: 'none',
        pt: 'env(safe-area-inset-top, 0px)',
      }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1.5, pt: 1.25, pb: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <AskField state={state} props={props} autoFocus listId={listId} label={asking ? 'Add in words' : 'Ask in words'} />
          </Box>
          <Box {...pressable(onClose)} sx={{ ...textButtonSx, color: ACCENT_EDGE, mr: -0.5 }}>Cancel</Box>
        </Box>
        <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', px: 1, py: 1 }}>
          <AskSuggestions state={state} props={props} listId={listId} />
        </Box>
      </Box>
    </Modal>
  )
}

/** On a phone, what the box looks like until it is tapped: a button, so the keyboard never opens mid-page. */
function AskTrigger({ props, onOpen, dropped }: { props: AskProps; onOpen: () => void; dropped?: string[] }) {
  return (
    <Box>
      <Box component="button" type="button" onClick={onOpen} aria-haspopup="dialog" sx={{
        all: 'unset', ...fieldSx, boxSizing: 'border-box', width: '100%', display: 'flex', alignItems: 'center', gap: 1,
        px: 1.25, cursor: 'text', color: 'text.secondary', fontWeight: 600,
      }}>
        <SearchIcon aria-hidden sx={{ fontSize: chromePx(18), color: 'text.secondary' }} />
        <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {askExample(props.side, props.per, props.asking)}
        </Box>
      </Box>
      {!!dropped?.length && (
        <Typography sx={{ px: 0.5, pt: 0.5, fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>Ignored: {dropped.join(' ')}</Typography>
      )}
    </Box>
  )
}

/**
 * The board's box: on a phone a tap target that opens the question panel, on a desktop the box with
 * its list as a dropdown under it. `/` anywhere on the page focuses it (`shortcut`).
 */
export function AskBox(props: AskProps & { shortcut?: boolean }) {
  const phone = usePhoneLayout()
  const [panel, setPanel] = useState(false)
  const [focused, setFocused] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const drop = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const state = useAsk(props, () => inputRef.current?.blur())
  // The phone's panel keeps its own words, so what it dropped is said here once it closes.
  const [panelDropped, setPanelDropped] = useState<string[]>([])
  const onPanelAsk = useCallback((r: FinderReading) => { setPanelDropped(r.ignored); props.onAsk(r) }, [props])
  useSlashFocus(!!props.shortcut && !phone, inputRef)
  if (phone) {
    return (
      <>
        <AskTrigger props={props} onOpen={() => setPanel(true)} dropped={panelDropped} />
        {panel && <AskPanel open onClose={() => setPanel(false)} props={{ ...props, onAsk: onPanelAsk }} asking={props.asking} />}
      </>
    )
  }
  const open = focused && !!state.text.trim()
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- not a control: it closes the dropdown when focus or Escape leaves the input and its rows, which are the controls
    <Box ref={wrap} sx={{ position: 'relative' }}
      onBlur={(e: React.FocusEvent) => {
        const to = e.relatedTarget as Node | null
        if (!wrap.current?.contains(to) && !drop.current?.contains(to)) setFocused(false)
      }}
      onKeyDown={(e: React.KeyboardEvent) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setFocused(false) } }}>
      <AskField state={state} props={props} inputRef={inputRef} onFocus={() => setFocused(true)} listId="find-ask-list" />
      {!state.text.trim() && state.dropped.length > 0 && (
        <Typography sx={{ px: 0.5, pt: 0.5, fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>Ignored: {state.dropped.join(' ')}</Typography>
      )}
      {/* THE DROPDOWN, over the chips and the answer rather than pushing them down while the reader
          types, as the site search's own list sits over the page. In a portal (Popper): drawn inside
          the Question card, the card's `overflow: hidden` cut it off after its first row. React still
          bubbles its focus and keys to this box, which is how blur and Escape reach it. */}
      <Popper open={open} anchorEl={wrap.current} placement="bottom-start" style={{ zIndex: 1200 }} modifiers={[{
        // As wide as the box, measured after layout.
        name: 'matchWidth', enabled: true, phase: 'beforeWrite', requires: ['computeStyles'],
        fn: ({ state: s }) => { s.styles.popper.width = `${s.rects.reference.width}px` },
      }]}>
        <Box ref={drop} sx={{
          mt: 0.5, p: 0.75, bgcolor: 'background.raised', border: '1px solid', borderColor: 'outline', borderRadius: 2,
          boxShadow: 6, maxHeight: '70vh', overflowY: 'auto',
        }}>
          <AskSuggestions state={state} props={props} listId="find-ask-list" />
        </Box>
      </Popper>
    </Box>
  )
}

/** Inside "+ Add": the box at the top of the picker, its list inline (the picker is already a layer).
 *  On a phone the same tap target and panel as the board's. */
export function AddAskBox(props: AskProps & { onDone: () => void }) {
  const phone = usePhoneLayout()
  const [panel, setPanel] = useState(false)
  const state = useAsk(props, props.onDone)
  if (phone) {
    return (
      <>
        <AskTrigger props={props} onOpen={() => setPanel(true)} />
        {panel && <AskPanel open onClose={() => setPanel(false)} props={{ ...props, onAsk: r => { props.onAsk(r); props.onDone() } }} asking={props.asking} />}
      </>
    )
  }
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      <AskField state={state} props={props} autoFocus listId="find-add-list" label="Add in words" />
      <AskSuggestions state={state} props={props} listId="find-add-list" />
    </Box>
  )
}

/** `/` focuses the box, as it does the site search's elsewhere; not while typing in another field. */
function useSlashFocus(on: boolean, ref: React.RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    if (!on) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      if (!ref.current) return
      if (document.documentElement.hasAttribute('data-modal-open')) return
      e.preventDefault()
      e.stopPropagation()
      ref.current.focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [on, ref])
}
