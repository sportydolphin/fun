import React from 'react'
import { Box } from '@mui/material'
import { TYPE_SCALE } from '../ui'
import { splitMentions, type Mention } from './mentions'

// A story's body, drawn from Markdown into React elements. NEVER into HTML: a writer's text is
// user content even from a trusted writer, and this page shares an origin with sign-in. So no
// `dangerouslySetInnerHTML` and no Markdown library that emits HTML; only the handful of forms a
// news story needs, each built as an element.
//
// Blocks: paragraphs (a blank line between), `## ` and `### ` headings, `- ` lists, `> ` quotes.
// Inline: **bold**, *italic*, [a link](https://...) and @-mentions (mentions.ts). A link that is
// not http(s) stays text, so `javascript:` can never reach an href.

export type Block =
  | { type: 'p'; text: string }
  | { type: 'h2' | 'h3'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'quote'; text: string }

export function parseBlocks(body: string): Block[] {
  const out: Block[] = []
  let para: string[] = []
  let list: string[] | null = null
  let quote: string[] | null = null
  const flush = () => {
    if (para.length) out.push({ type: 'p', text: para.join(' ') })
    if (list) out.push({ type: 'ul', items: list })
    if (quote) out.push({ type: 'quote', text: quote.join(' ') })
    para = []; list = null; quote = null
  }
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) { flush(); continue }
    const h = /^(#{2,3})\s+(.*)$/.exec(line)
    if (h) { flush(); out.push({ type: h[1].length === 2 ? 'h2' : 'h3', text: h[2] }); continue }
    const li = /^[-*]\s+(.*)$/.exec(line)
    if (li) {
      if (!list) { flush(); list = [] }
      list.push(li[1]); continue
    }
    const q = /^>\s?(.*)$/.exec(line)
    if (q) {
      if (!quote) { flush(); quote = [] }
      quote.push(q[1]); continue
    }
    if (list || quote) flush()
    para.push(line)
  }
  flush()
  return out
}

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'strong' | 'em'; children: Inline[] }
  | { type: 'link'; href: string; children: Inline[] }
  | ({ type: 'mention' } & Mention)

const SAFE_HREF = /^https?:\/\/[^\s]+$/i
// One pass, leftmost match wins: a mention token first (so its `[name](player:id)` is never read as
// a link), then bold before italic (so `**x**` is not two empty italics), then a link. Bold and
// italic recurse, so a mention inside `**...**` is still one mention. Splitting out the mentions
// before this pass cut `**@[name](...)**` into a stray `**` on each side.
const INLINE = /(@\[[^\]\n]{1,80}\]\((?:player|team):[A-Za-z0-9-]{1,40}\))|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|\[([^\]\n]+)\]\(([^)\s]+)\)/g

export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  let last = 0
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0
    if (at > last) out.push({ type: 'text', text: text.slice(last, at) })
    const mention = m[1] != null ? splitMentions(m[1])[0] : null
    if (mention?.type === 'mention') out.push({ type: 'mention', kind: mention.kind, id: mention.id, text: mention.text })
    else if (m[2] != null) out.push({ type: 'strong', children: parseInline(m[2]) })
    else if (m[3] != null) out.push({ type: 'em', children: parseInline(m[3]) })
    else if (m[5] != null && SAFE_HREF.test(m[5])) out.push({ type: 'link', href: m[5], children: parseInline(m[4]) })
    else out.push({ type: 'text', text: m[0] })
    last = at + m[0].length
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) })
  return out
}

/** The body with tokens and marks gone: a dek's fallback and a row's preview line. */
export function plainText(body: string): string {
  const flat = (xs: Inline[]): string => xs.map(x =>
    x.type === 'text' ? x.text : x.type === 'mention' ? x.text : flat(x.children)).join('')
  return parseBlocks(body).map(b => b.type === 'ul' ? b.items.map(i => flat(parseInline(i))).join(' ') : flat(parseInline(b.text))).join(' ')
}

export type RenderMention = (m: Mention, key: string) => React.ReactNode

function renderInline(xs: Inline[], renderMention: RenderMention, prefix: string): React.ReactNode[] {
  return xs.map((x, i) => {
    const key = `${prefix}${i}`
    switch (x.type) {
      case 'text': return <React.Fragment key={key}>{x.text}</React.Fragment>
      case 'strong': return <strong key={key}>{renderInline(x.children, renderMention, `${key}.`)}</strong>
      case 'em': return <em key={key}>{renderInline(x.children, renderMention, `${key}.`)}</em>
      case 'link': return (
        <Box key={key} component="a" href={x.href} target="_blank" rel="noopener noreferrer nofollow"
          sx={{ color: 'var(--wpbl-accent-fg)', textUnderlineOffset: '0.15em' }}>
          {renderInline(x.children, renderMention, `${key}.`)}
        </Box>
      )
      case 'mention': return renderMention(x, key)
    }
  })
}

/** The body as elements. `renderMention` draws a mention: a link to the player or team. */
export function NewsBody({ body, renderMention }: { body: string; renderMention: RenderMention }) {
  const blocks = parseBlocks(body)
  return (
    <Box sx={{
      fontSize: TYPE_SCALE.title, lineHeight: 1.65,
      '& > :last-child': { mb: 0 }, '& p': { m: 0, mb: 2 }, '& h2': { fontSize: TYPE_SCALE.heading, fontWeight: 800, mt: 3, mb: 1 },
      '& h3': { fontSize: TYPE_SCALE.title, fontWeight: 800, mt: 2.5, mb: 1 },
      '& ul': { m: 0, mb: 2, pl: 3 }, '& li': { mb: 0.5 },
      '& blockquote': { m: 0, mb: 2, pl: 2, borderLeft: '3px solid', borderColor: 'outline', color: 'text.secondary' },
    }}>
      {blocks.map((b, i) => {
        const k = `b${i}.`
        switch (b.type) {
          case 'p': return <p key={i}>{renderInline(parseInline(b.text), renderMention, k)}</p>
          case 'h2': return <h2 key={i}>{renderInline(parseInline(b.text), renderMention, k)}</h2>
          case 'h3': return <h3 key={i}>{renderInline(parseInline(b.text), renderMention, k)}</h3>
          case 'quote': return <blockquote key={i}>{renderInline(parseInline(b.text), renderMention, k)}</blockquote>
          case 'ul': return <ul key={i}>{b.items.map((it, j) => <li key={j}>{renderInline(parseInline(it), renderMention, `${k}${j}.`)}</li>)}</ul>
        }
      })}
    </Box>
  )
}
