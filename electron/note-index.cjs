const fs = require('node:fs/promises')
const { createResolver, findLinks, findTags, planRename } = require('./links.cjs')

const MAX_BYTES = 2_000_000
const MAX_LINKS = 20_000
const BATCH = 32

/** Remembers the links and tags of every note, reading again only the files that changed. */
function createNoteIndex({ readText, rootOf }) {
  const entries = new Map()
  let running = Promise.resolve()

  async function refresh(files) {
    const wanted = new Set(files)
    for (const known of entries.keys()) if (!wanted.has(known)) entries.delete(known)
    for (let start = 0; start < files.length; start += BATCH) {
      await Promise.all(files.slice(start, start + BATCH).map(async (file) => {
        try {
          const stat = await fs.stat(file)
          const known = entries.get(file)
          if (known && known.mtimeMs === stat.mtimeMs && known.size === stat.size) return
          const entry = { mtimeMs: stat.mtimeMs, size: stat.size, links: [], tags: [] }
          if (stat.size <= MAX_BYTES) {
            const { content } = await readText(file)
            entry.tags = findTags(content)
            let line = 0
            let end = -1
            let text = ''
            for (const link of findLinks(content).slice(0, MAX_LINKS)) {
              // Links come in order, so every line is looked at once.
              while (end < link.from) {
                const start = end + 1
                end = content.indexOf('\n', start)
                if (end < 0) end = content.length
                line += 1
                if (end >= link.from) text = content.slice(start, Math.min(end, start + 2000)).trim().slice(0, 240)
              }
              entry.links.push({ kind: link.kind, target: link.target, line, text })
            }
          }
          entries.set(file, entry)
        } catch { entries.delete(file) }
      }))
    }
  }

  const fresh = (files, use) => {
    const run = running.then(() => refresh(files)).then(use)
    running = run.catch(() => {})
    return run
  }

  return {
    /** Every place that links to the note, one per line. */
    backlinks(files, target) {
      return fresh(files, () => {
        const resolver = createResolver(files, rootOf)
        const found = []
        for (const [file, { links }] of entries) {
          if (file === target) continue
          const lines = new Set()
          for (const link of links) {
            if (lines.has(link.line) || (link.kind === 'wiki' ? resolver.wiki(file, link.target) : resolver.path(file, link.target)) !== target) continue
            lines.add(link.line)
            found.push({ path: file, line: link.line, text: link.text })
          }
        }
        return found.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line)
      })
    },
    tags(files) {
      return fresh(files, () => {
        const counts = new Map()
        for (const { tags } of entries.values()) for (const tag of tags) {
          const known = counts.get(tag.toLowerCase())
          if (known) known.count += 1
          else counts.set(tag.toLowerCase(), { tag, count: 1 })
        }
        return [...counts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
      })
    },
    /** What must change so that links keep working when a file or folder moves. */
    planRename(files, from, to) {
      return fresh(files, async () => {
        const texts = new Map()
        for (const file of files) texts.set(file, entries.get(file)?.links.length ? (await readText(file)).content : '')
        return { plan: planRename(texts, rootOf, from, to), texts }
      })
    },
  }
}

module.exports = { createNoteIndex }
