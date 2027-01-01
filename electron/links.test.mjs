import path from 'node:path'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const { createResolver, findLinks, findTags, planRename } = createRequire(import.meta.url)('./links.cjs')
// Tests write paths the Linux way; on Windows they become C:\\lib\\… here and are turned back afterwards.
const native = (file) => path.resolve(file)
const plain = (file) => file && `/${path.relative(path.resolve('/'), file).replaceAll('\\', '/')}`
const rootOf = (file) => ['/lib', '/other'].map(native).find((root) => file.startsWith(root + path.sep)) ?? null
const rename = (texts, from, to) => {
  const files = new Map(Object.entries(texts).map(([file, text]) => [native(file), text]))
  return Object.fromEntries([...planRename(files, rootOf, native(from), native(to))].map(([file, { content }]) => [plain(file), content]))
}

describe('links', () => {
  it('finds links outside code only', () => {
    const text = '[[A]] `[[no]]` ![[B|x]] [c](c.md "t") [d](<d e.md#x>) [e](f%20g.md) [web](https://x.y) [here](#x)\n\n```\n[[no]] [no](no.md)\n```\n<!-- [[no]] -->\n\n[ref]: r.md\n\\`[[yes]]`'
    expect(findLinks(text).map((link) => link.target)).toEqual(['A', 'B', 'c.md', 'd e.md', 'f g.md', 'r.md', 'yes'])
    for (const link of findLinks(text)) expect(text.slice(link.from, link.to).length).toBeGreaterThan(0)
  })

  it('finds tags in text and front matter', () => {
    expect(findTags('---\ntags: [one, "two"]\n---\n# Heading\n#three and #a/b, not a#c, #123, `#code`\n(#Three)')).toEqual(['one', 'two', 'three', 'a/b'])
    expect(findTags('---\ntags:\n  - x\n  - y\ntitle: t\n---\n')).toEqual(['x', 'y'])
  })

  it('stays fast on hostile text', () => {
    // Processor time, so that other busy programs do not matter.
    const started = process.cpuUsage()
    for (const text of ['['.repeat(200_000), '`'.repeat(100_000), '` `` '.repeat(40_000), '](('.repeat(60_000), '<!--'.repeat(40_000), '<!-- a -->\n'.repeat(20_000), `---\n${'\n'.repeat(100_000)}\n---\n`, `---\n${' '.repeat(60_000)}x\n---\n`, `---\na: b\ntags: ${'"'.repeat(60_000)}x\n---\n`]) { findLinks(text); findTags(text) }
    expect(process.cpuUsage(started).user / 1000).toBeLessThan(8000)
  })

  it('resolves names like Obsidian', () => {
    const found = createResolver(['/lib/Note.md', '/lib/a/Note.md', '/lib/a/x.md', '/lib/b/deep/Only.md', '/other/Far.md'].map(native), rootOf)
    const resolver = { wiki: (from, name) => plain(found.wiki(native(from), name)), path: (from, name) => plain(found.path(native(from), name)) }
    expect(resolver.wiki('/lib/a/x.md', 'note')).toBe('/lib/a/Note.md')
    expect(resolver.wiki('/lib/b/deep/Only.md', 'Note')).toBe('/lib/Note.md')
    expect(resolver.wiki('/lib/a/x.md', 'deep/Only')).toBe('/lib/b/deep/Only.md')
    expect(resolver.wiki('/lib/a/x.md', 'Far')).toBeNull()
    expect(resolver.path('/lib/a/x.md', '/Note')).toBe('/lib/Note.md')
  })
})

describe('renaming', () => {
  it('updates every form of link and nothing else', () => {
    const texts = {
      '/lib/Old.md': 'self [[Old]] [me](Old.md#top)',
      '/lib/sub/x.md': '[[Old]] [[old#Part|text]] ![[Old]] [a](../Old.md) [b](../Old.md#part "Old.md") [c](/Old) `[[Old]]` Old [[Older]]\n\n[r]: <../Old.md>',
      '/lib/Older.md': 'no links',
    }
    expect(rename(texts, '/lib/Old.md', '/lib/New name.md')).toEqual({
      '/lib/Old.md': 'self [[New name]] [me](New%20name.md#top)',
      '/lib/sub/x.md': '[[New name]] [[New name#Part|text]] ![[New name]] [a](../New%20name.md) [b](../New%20name.md#part "Old.md") [c](/New%20name) `[[Old]]` Old [[Older]]\n\n[r]: <../New name.md>',
    })
  })

  it('handles folders, images in them, and links that leave them', () => {
    const texts = {
      '/lib/index.md': '[a](docs/a.md) ![p](docs/img/p%20q.png) [[docs/a]] [[a]] [dir](docs/)',
      '/lib/docs/a.md': '[up](../index.md) [b](b.md) ![p](img/p.png)',
      '/lib/docs/b.md': '',
    }
    expect(rename(texts, '/lib/docs', '/lib/guide')).toEqual({
      '/lib/index.md': '[a](guide/a.md) ![p](guide/img/p%20q.png) [[guide/a]] [[a]] [dir](guide/)',
    })
  })

  it('does not hijack a note with the same name', () => {
    const texts = { '/lib/a/Note.md': '', '/lib/b/Note.md': '', '/lib/a/x.md': '[[Note]]', '/lib/b/y.md': '[[Note]]' }
    expect(rename(texts, '/lib/a/Note.md', '/lib/a/Plan.md')).toEqual({ '/lib/a/x.md': '[[Plan]]' })
    // The new name is taken next to the linking file, so the link needs the folder.
    const clash = { '/lib/a/Note.md': '', '/lib/b/Plan.md': '', '/lib/b/y.md': '[[Note]]' }
    expect(rename(clash, '/lib/a/Note.md', '/lib/a/Plan.md')).toEqual({ '/lib/b/y.md': '[[a/Plan]]' })
  })
})
