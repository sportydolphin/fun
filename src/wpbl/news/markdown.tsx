import React from 'react'
import { Box } from '@mui/material'
import { TYPE_SCALE } from '../ui'
import type { Mention } from './mentions'
import { parseBlocks, parseInline, type Inline } from './blocks'

// A story's body, drawn from Markdown into React elements. NEVER into HTML: a writer's text is
// user content even from a trusted writer, and this page shares an origin with sign-in. So no
// `dangerouslySetInnerHTML` and no Markdown library that emits HTML; only the handful of forms a
// news story needs, each built as an element.
// The forms are read in blocks.ts.

export { parseBlocks, parseInline, plainText, type Block, type Inline } from './blocks'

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
