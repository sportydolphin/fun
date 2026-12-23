import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { houseRuleFindings } from '../test/houseRules'

// CLAUDE.md's house rules that can be read off the text: no em dash as punctuation, American
// spelling, and team rather than club. Every tracked file, the ones the lint never opens included
// (scripts/, supabase/, the docs, the workflows). A failure lists each line; rewrite the sentence
// rather than swapping the character, and fix the spelling or the word in prose only (an
// identifier or a feed value stays as it is).

const findings = houseRuleFindings()
const list = (rule: string) => findings.filter(f => f.rule === rule).map(f => `${f.file}:${f.line}  ${f.text}`)

describe('house rules', () => {
  it('uses no em dash as punctuation', () => {
    expect(list('em-dash')).toEqual([])
  })

  it('spells American, never British', () => {
    expect(list('spelling')).toEqual([])
  })

  it('says team, never club', () => {
    expect(list('club')).toEqual([])
  })
})

const C = 'cl' + 'ub'
const dir = mkdtempSync(join(tmpdir(), 'house-rules-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const lines = (name: string, text: string) => {
  const file = join(dir, name)
  writeFileSync(file, text)
  return houseRuleFindings([file]).filter(f => f.rule === 'club').map(f => f.line)
}

describe(`the ${C} rule`, () => {
  it('fails the word in prose: comments, sentences, template text, JSX comments, labels', () => {
    expect(lines('a.tsx', [
      `// the ${C}'s logo`,
      `const a = 'pick a ${C}'`,
      'const b = `${n} ' + C + 's`',
      `const c = <p>{/* the ${C}-colored ring */}</p>`,
      `const d = '${C[0].toUpperCase()}${C.slice(1)}s'`,
    ].join('\n'))).toEqual([1, 2, 3, 4, 5])
  })

  it('passes identifiers, keys and selectors, and code quoted in a comment', () => {
    expect(lines('b.tsx', [
      `const ${C}Row = row.${C}`,
      `const per = '${C}'`,
      `const css = { '.cmdk-strip-${C}, .x': {} }`,
      `const key = 'board ${C}:sf'`,
      `// \`${C}\` is the grain token`,
    ].join('\n'))).toEqual([])
  })

  it('reads a doc whole, less its inline code', () => {
    expect(lines('c.md', `A ${C} page.\nThe \`${C}\` token.\n`)).toEqual([1])
  })

  it('passes a stored value quoted whole in SQL, and nothing else there', () => {
    expect(lines('d.sql', [
      `select props->>'${C}s' as n,`,
      `  -- named a ${C}`,
      `  '${C[0].toUpperCase()}${C.slice(1)}s'`,
    ].join('\n'))).toEqual([2, 3])
  })
})

describe('the em dash rule', () => {
  const dashLines = (name: string, text: string) => {
    const file = join(dir, name)
    writeFileSync(file, text)
    return houseRuleFindings([file]).filter(f => f.rule === 'em-dash').map(f => f.line)
  }

  it('reads the HTML entity as the character it spells', () => {
    expect(dashLines('dash.tsx', [
      'const a = <p>',
      '  the starter and their hand &mdash; relievers are not shown',
      '</p>',
      'const b = <span>',
      '  &mdash;',
      '</span>',
    ].join('\n'))).toEqual([2])
  })
})
