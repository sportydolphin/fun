import { splitMentions, type Mention } from './mentions'

// A story's Markdown read into blocks and inline runs. No React and no MUI: the page draws these as
// elements (markdown.tsx), and the Pages Function writes them as text for crawlers and RSS
// (src/wpbl/newsEdge.ts).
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
// before this pass cut `**@[name](...)**` into a stray `**` on each side. An address may hold a pair of
// parentheses, which Wikipedia puts in half its players' pages.
const INLINE = /(@\[[^\]\n]{1,80}\]\((?:player|team):[A-Za-z0-9-]{1,40}\))|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|\[([^\]\n]+)\]\(((?:\([^()\s]*\)|[^)\s])+)\)/g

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
