import { describe, expect, it } from 'vitest'
import { extractHeadings, headingIndexAtLine } from './outline'

const source = [
  '# Title',
  '',
  'Intro with a # hash.',
  '```bash',
  '# not a heading',
  '```',
  '## Setup **tools** ##',
  '##### Too deep',
  '### [Linked](other.md) step',
].join('\n')

describe('extractHeadings', () => {
  it('collects ATX headings outside code fences with plain text', () => {
    expect(extractHeadings(source)).toEqual([
      { level: 1, text: 'Title', line: 1 },
      { level: 2, text: 'Setup tools', line: 7 },
      { level: 3, text: 'Linked step', line: 9 },
    ])
  })

  it('finds the heading that owns a line', () => {
    const headings = extractHeadings(source)
    expect(headingIndexAtLine(headings, 8)).toBe(1)
    expect(headingIndexAtLine(headings, 1)).toBe(0)
  })
})
