import MarkdownIt from 'markdown-it'
import type { Heading } from '../types'
import { parseFrontMatter } from './frontMatter'

// Uses the preview's parser, so both outlines agree on what a heading is. Only block structure is parsed
// for the whole document; inline text is parsed just for the headings, which keeps long files fast.
const blocks = new MarkdownIt()
blocks.core.ruler.enableOnly(['normalize', 'block'])
const inline = new MarkdownIt()

function plainText(markdown: string) {
  const read = (tokens: ReturnType<typeof inline.parseInline>): string => tokens.map((token) => {
    if (token.type === 'softbreak' || token.type === 'hardbreak') return ' '
    return token.children?.length ? read(token.children) : token.content
  }).join('')
  return read(inline.parseInline(markdown, {})).trim()
}

/** Extracts headings with their 1-based line numbers. */
export function extractHeadings(source: string, maxLevel = 4): Heading[] {
  const tokens = blocks.parse(parseFrontMatter(source)?.body ?? source, {})
  const headings: Heading[] = []
  tokens.forEach((token, index) => {
    const level = Number(token.tag[1])
    if (token.type !== 'heading_open' || level > maxLevel) return
    headings.push({ level, text: plainText(tokens[index + 1].content), line: (token.map?.[0] ?? 0) + 1 })
  })
  return headings
}

/** Returns the index of the last heading at or above the given line. */
export function headingIndexAtLine(headings: Heading[], line: number): number {
  let active = -1
  headings.forEach((heading, index) => {
    if ((heading.line ?? Infinity) <= line) active = index
  })
  return active
}
