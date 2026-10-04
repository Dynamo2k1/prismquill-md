import { describe, expect, it } from 'vitest'
import { renderMarkdown, slugify } from './markdown'

describe('renderMarkdown', () => {
  it('renders GitHub-style tables and task lists', () => {
    const html = renderMarkdown('| A | B |\n|---|---|\n| 1 | 2 |\n\n- [x] done', '/docs/README.md')
    expect(html).toContain('<table>')
    expect(html).toContain('task-list-item-checkbox')
  })

  it('does not execute raw HTML or javascript image URLs', () => {
    const html = renderMarkdown('<script>alert(1)</script>\n\n![bad](javascript:alert(1))', '/docs/README.md')
    expect(html).not.toContain('<script>')
    expect(html).not.toMatch(/(?:src|href)="javascript:/i)
  })

  it('routes relative images through the workspace protocol', () => {
    const html = renderMarkdown('![diagram](images/map.png)', '/docs/README.md')
    expect(html).toContain('prismquill://asset/load?')
    expect(html).toContain('images%2Fmap.png')
  })

  it('adds stable heading anchors', () => {
    expect(renderMarkdown('# Hello, World!', '/docs/README.md')).toContain('id="hello-world"')
    expect(slugify('  ABI & Memory  ')).toBe('abi-memory')
  })

  it('keeps plain relative document links and drops script URLs', () => {
    const html = renderMarkdown('[next](book/intro.md#start) [bad](javascript:alert(1)) [up](../README.md)', '/docs/README.md')
    expect(html).toContain('href="book/intro.md#start"')
    expect(html).toContain('href="../README.md"')
    expect(html).not.toMatch(/href="javascript:/i)
  })
})
