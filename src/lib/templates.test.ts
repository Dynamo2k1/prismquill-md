import { describe, expect, it } from 'vitest'
import type { LibraryRoot, TreeNode } from '../types'
import { dailyFolder, dailyTemplate, fillTemplate, findTemplates, formatDate } from './templates'

const now = new Date(2026, 11, 31, 9, 5, 7)
const fill = (text: string) => fillTemplate(text, { title: 'My $& note', now, locale: 'en-US' })
const file = (relativePath: string) => ({ kind: 'file', name: relativePath.split('/').pop()!, path: `/lib/${relativePath}`, relativePath }) as TreeNode
const folder = (name: string, children: TreeNode[]) => ({ kind: 'directory', name, path: `/lib/${name}`, relativePath: name, children }) as TreeNode

describe('templates', () => {
  it('fills in the title and dates, across the end of a year', () => {
    expect(fill('{{title}} {{date}} {{ time }} {{yesterday}} {{Tomorrow}}').content).toBe('My $& note 2026-12-31 09:05 2026-12-30 2027-01-01')
    expect(fill('{{date:dddd, D MMMM YYYY}} {{tomorrow:YYYY/MM}}').content).toBe('Thursday, 31 December 2026 2027/01')
    expect(formatDate(now, '[Day] D [of] MMM YY H:mm:ss', 'en-US')).toBe('Day 31 of Dec 26 9:05:07')
  })

  it('leaves unknown placeholders alone', () => {
    expect(fill('{{other}} {{date:}} {title}').content).toBe('{{other}} {{date:}} {title}')
  })

  it('finds where the cursor goes', () => {
    expect(fill('# {{title}}\n\n- {{cursor}} end')).toEqual({ content: '# My $& note\n\n-  end', line: 3, column: 2 })
    expect(fill('a\nbc')).toMatchObject({ line: 2, column: 2 })
  })

  it('finds templates and the folder for daily notes', () => {
    const root = { tree: [folder('templates', [file('templates/Daily note.md'), file('templates/work/Meeting.md')]), folder('Journal', []), file('a.md')] } as LibraryRoot
    const templates = findTemplates(root)
    expect(templates.map(({ label }) => label)).toEqual(['Daily note', 'work / Meeting'])
    expect(dailyTemplate(templates)?.label).toBe('Daily note')
    expect(dailyFolder(root.tree)).toBe('Journal')
    expect(dailyFolder([])).toBe('Daily')
    expect(findTemplates(null)).toEqual([])
  })
})
