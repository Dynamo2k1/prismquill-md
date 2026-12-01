import { describe, expect, it } from 'vitest'
import { renderMarkdown, slugify, toggleTaskAtLine } from './markdown'
import { parseFrontMatter } from './frontMatter'

describe('renderMarkdown', () => {
  it('renders GitHub-style tables and task lists', () => {
    const html = renderMarkdown('| A | B |\n|---|---|\n| 1 | 2 |\n\n- [x] done', '/docs/README.md')
    expect(html).toContain('<table data-line="1">')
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

  it('renders GitHub callouts with custom titles', () => {
    const html = renderMarkdown('> [!WARNING] Careful now\n> Hot surface.', '/docs/README.md')
    expect(html).toContain('class="callout callout-warning"')
    expect(html).toContain('<p class="callout-title">Careful now</p>')
    expect(html).toContain('Hot surface.')
    expect(html).not.toContain('[!WARNING]')
    expect(renderMarkdown('> [!note]\n> Hi', '/x.md')).toContain('<p class="callout-title">Note</p>')
  })

  it('renders KaTeX math, footnotes and emoji', () => {
    const html = renderMarkdown('Euler $e^{i\\pi}$ :rocket:[^1]\n\n$$\nx^2\n$$\n\n[^1]: Footnote.', '/docs/README.md')
    expect(html).toContain('class="katex"')
    expect(html).toContain('katex-display')
    expect(html).toContain('🚀')
    expect(html).toContain('footnotes')
  })

  it('leaves mermaid fences for the preview to draw', () => {
    const html = renderMarkdown('```mermaid\ngraph TD; A-->B\n```', '/docs/README.md')
    expect(html).toContain('class="mermaid-block"')
    expect(html).toContain('A--&gt;B')
    expect(html).not.toContain('code-frame')
  })

  it('tags blocks with their source line for scroll sync', () => {
    const html = renderMarkdown('# Title\n\nPara\n\n```js\nx\n```', '/docs/README.md')
    expect(html).toMatch(/<h1[^>]*data-line="1"/)
    expect(html).toMatch(/<p data-line="3"/)
    expect(html).toContain('<div class="code-frame" data-line="5"')
  })

  it('shows front matter as a card and keeps line numbers aligned', () => {
    const source = '---\ntitle: "Hello"\ntags: [a, b]\n---\n# Body'
    const html = renderMarkdown(source, '/docs/README.md')
    expect(html).toContain('class="front-matter"')
    expect(html).toContain('<dt>tags</dt><dd>a, b</dd>')
    expect(html).toMatch(/<h1[^>]*data-line="5"/)
    expect(parseFrontMatter('no front matter')).toBeNull()
  })

  it('renders task items with inline code once', () => {
    const html = renderMarkdown('- [ ] save to `assets/` folder', '/docs/README.md')
    expect(html.match(/save to/g)).toHaveLength(1)
  })

  it('toggles task checkboxes in the source', () => {
    const source = '- [ ] one\r\n  - [x] two\r\nplain'
    expect(toggleTaskAtLine(source, 1)).toBe('- [x] one\r\n  - [x] two\r\nplain')
    expect(toggleTaskAtLine(source, 2)).toBe('- [ ] one\r\n  - [ ] two\r\nplain')
    expect(toggleTaskAtLine(source, 3)).toBeNull()
  })
})
