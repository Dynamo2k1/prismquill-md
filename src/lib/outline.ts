import type { Heading } from '../types'

const FENCE = /^ {0,3}(`{3,}|~{3,})/
const ATX_HEADING = /^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/

function plainText(markdown: string) {
  return markdown
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .trim()
}

/** Extracts ATX headings with their 1-based line numbers, skipping fenced code blocks. */
export function extractHeadings(source: string, maxLevel = 4): Heading[] {
  const headings: Heading[] = []
  let fence: string | null = null
  source.split('\n').forEach((line, index) => {
    const fenceMatch = FENCE.exec(line)
    if (fenceMatch) {
      const marker = fenceMatch[1]
      if (!fence) fence = marker
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null
      return
    }
    if (fence) return
    const heading = ATX_HEADING.exec(line)
    if (!heading || heading[1].length > maxLevel) return
    headings.push({ level: heading[1].length, text: plainText(heading[2]), line: index + 1 })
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
