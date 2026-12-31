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
    expect(slugify('  ABI & Memory  ')).toBe('abi--memory')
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
    const source = '- [ ] one\n  - [x] two\nplain\n- - [ ] nested\n> 1. [ ] quoted'
    expect(toggleTaskAtLine(source, 1)).toBe(source.replace('[ ] one', '[x] one'))
    expect(toggleTaskAtLine(source, 2)).toBe(source.replace('[x] two', '[ ] two'))
    expect(toggleTaskAtLine(source, 3)).toBeNull()
    expect(toggleTaskAtLine(source, 4)).toBe(source.replace('[ ] nested', '[x] nested'))
    expect(toggleTaskAtLine(source, 5)).toBe(source.replace('[ ] quoted', '[x] quoted'))
    expect(toggleTaskAtLine(source, 99)).toBeNull()
  })

  it('uses the same heading anchors as GitHub', () => {
    expect(slugify('A & B')).toBe('a--b')
    expect(slugify('my_func_name()')).toBe('my_func_name')
    expect(slugify('हिन्दी')).toBe('हिन्दी')
    expect(slugify('🚀')).toBe('section')
    for (const name of ['Links', 'Images', 'Title', 'Location', 'Forms', 'Name']) {
      expect(renderMarkdown(`# ${name}`, '/x.md')).toContain(`id="${name.toLowerCase()}"`)
    }
  })

  it('keeps the text of a document that starts with a horizontal rule', () => {
    const html = renderMarkdown('---\n\n# Title\n\nImportant: paragraph\n\n---\nrest', '/x.md')
    expect(html).toContain('Important: paragraph')
    expect(html).not.toContain('front-matter')
    expect(parseFrontMatter('---\n# comment\ntitle: x\ntags:\n  - a\n- b\n---\n')?.entries[0]).toEqual(['title', 'x'])
  })

  it('hides comments and renders highlights', () => {
    const html = renderMarkdown('a <!-- hidden --> b %%secret%% ==**key** idea== 1 == 2\n\n<!--\n\nmany\n\nlines\n-->\n\nend', '/x.md')
    expect(html).not.toMatch(/hidden|secret|many|lines/)
    expect(html).toContain('<mark><strong>key</strong> idea</mark> 1 == 2')
    expect(html).toContain('end')
    expect(renderMarkdown('`<!-- shown -->`', '/x.md')).toContain('shown')
  })

  it('does not contact remote servers unless allowed', () => {
    const source = '![Badge](https://example.com/a.png "t")'
    expect(renderMarkdown(source, '/x.md')).not.toContain('src=')
    expect(renderMarkdown(source, '/x.md')).toContain('data-remote-image="https://example.com/a.png"')
    expect(renderMarkdown(source, '/x.md', { remoteImages: true })).toContain('src="https://example.com/a.png"')
  })

  it('supports image sizes', () => {
    const html = renderMarkdown('![Map|300x200](a.png) ![Plan 9](b.png)', '/x.md')
    expect(html).toMatch(/alt="Map"[^>]*width="300"[^>]*height="200"/)
    expect(html).toMatch(/alt="Plan 9"/)
  })

  it('renders wikilinks and tags, but not in code or numbers', () => {
    const html = renderMarkdown('[[My Note#Part|shown]] [[Other]] #tag/sub #12 a#b `[[x]] #y`\n\n[[1]](https://a.b) ![[pic.png|200]]\n\n| [[A\\|b]] |\n|---|\n', '/x.md')
    expect(html).toContain('<a href="My%20Note.md#Part" class="wikilink" data-wiki="My Note#Part">shown</a>')
    expect(html).toContain('data-wiki="Other">Other</a>')
    expect(html).toContain('data-tag="tag/sub">#tag/sub</a>')
    expect(html).toContain('#12 a#b <code>[[x]] #y</code>')
    expect(html).toContain('href="https://a.b"')
    expect(html).toMatch(/<img[^>]*src="prismquill:[^>]*width="200"/)
    expect(html).toContain('data-wiki="A">b</a>')
  })
})
