import { describe, expect, it } from 'vitest'
import utils from './library-utils.cjs'

const { pickEvictableRoot, sanitizeFileName, validateEntryName, withMarkdownExtension, assetFileName } = utils

describe('pickEvictableRoot', () => {
  const roots = [
    { kind: 'directory', rootPath: '/notes', lastUsed: 1 },
    { kind: 'file', rootPath: '/a.md', lastUsed: 5 },
    { kind: 'file', rootPath: '/b.md', lastUsed: 2 },
    { kind: 'file', rootPath: '/c.md', lastUsed: 3 },
  ]

  it('picks the least recently used file without an open tab', () => {
    expect(pickEvictableRoot(roots, [])?.rootPath).toBe('/b.md')
    expect(pickEvictableRoot(roots, ['/b.md'])?.rootPath).toBe('/c.md')
  })

  it('never evicts folders or files that are open', () => {
    expect(pickEvictableRoot(roots, ['/a.md', '/b.md', '/c.md'])).toBeNull()
  })
})

describe('names', () => {
  it('validates entry names', () => {
    expect(validateEntryName('  Plan  ')).toBe('Plan')
    expect(() => validateEntryName('../x')).toThrow()
    expect(() => validateEntryName('a/b')).toThrow()
    expect(() => validateEntryName('  ')).toThrow()
  })

  it('adds a Markdown extension only when missing', () => {
    expect(withMarkdownExtension('notes')).toBe('notes.md')
    expect(withMarkdownExtension('notes.MD')).toBe('notes.MD')
    expect(withMarkdownExtension('notes.markdown')).toBe('notes.markdown')
  })

  it('sanitizes asset names', () => {
    expect(sanitizeFileName('a/b:c*?.png')).toBe('a-b-c-.png')
    expect(assetFileName('/docs/My Notes.md', '.png', new Date('2026-12-01T10:20:30.000Z'))).toBe('My-Notes-20261201-102030.png')
  })
})
