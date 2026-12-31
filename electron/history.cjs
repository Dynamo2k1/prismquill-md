const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const { writeFileAtomic, createQueue } = require('./document-io.cjs')

const sha = (value) => crypto.createHash('sha256').update(value).digest('hex')

/**
 * Earlier versions of documents, kept outside the user's folders. Each document has a folder with an
 * index and one file per version.
 */
function createHistory(directory, { maxVersions = 60, maxAgeMs = 60 * 86_400_000, maxFileBytes = 2_000_000, mergeMs = 120_000, now = Date.now } = {}) {
  const enqueue = createQueue()
  const folderFor = (documentPath) => path.join(directory, sha(documentPath))
  const contentFile = (folder, id) => path.join(folder, `${id}.md`)

  async function readIndex(documentPath) {
    try {
      const index = JSON.parse(await fs.readFile(path.join(folderFor(documentPath), 'index.json'), 'utf8'))
      return Array.isArray(index.versions) ? index.versions.filter((version) => /^\d+-[0-9a-f]{8}$/.test(version?.id)) : []
    } catch { return [] }
  }

  async function writeIndex(documentPath, versions) {
    await writeFileAtomic(path.join(folderFor(documentPath), 'index.json'), JSON.stringify({ path: documentPath, versions }))
  }

  const fresh = (version) => now() - version.time <= maxAgeMs

  return {
    /** Keeps a version unless it equals the newest one. Saves shortly after each other become one version. */
    record(documentPath, content, source) {
      return enqueue(documentPath, async () => {
        const size = Buffer.byteLength(content)
        if (size > maxFileBytes) return
        const folder = folderFor(documentPath)
        const versions = await readIndex(documentPath)
        const newest = versions.at(-1)
        const hash = sha(content)
        if (newest?.hash === hash) return
        const time = now()
        const id = `${time}-${hash.slice(0, 8)}`
        await fs.mkdir(folder, { recursive: true, mode: 0o700 })
        await writeFileAtomic(contentFile(folder, id), content)
        const merged = newest && source === 'saved' && newest.source === 'saved' && time - newest.since < mergeMs
        const kept = merged ? versions.slice(0, -1) : versions
        const next = [...kept, { id, time, since: merged ? newest.since : time, source, size, hash }]
          .filter((version, index, all) => index === all.length - 1 || fresh(version))
          .slice(-maxVersions)
        await writeIndex(documentPath, next)
        const keep = new Set(next.map((version) => version.id))
        for (const version of versions) if (!keep.has(version.id)) await fs.rm(contentFile(folder, version.id), { force: true })
      })
    },
    /** Newest first. */
    async list(documentPath) {
      return (await readIndex(documentPath)).filter(fresh).reverse().map(({ id, time, source, size }) => ({ id, time, source, size }))
    },
    async read(documentPath, id) {
      if (!(await readIndex(documentPath)).some((version) => version.id === id && fresh(version))) throw new Error('That version is no longer kept.')
      return fs.readFile(contentFile(folderFor(documentPath), id), 'utf8')
    },
    /** Follows a renamed file, or every file below a renamed folder. */
    async move(from, to) {
      for (const name of await fs.readdir(directory).catch(() => [])) {
        const index = await fs.readFile(path.join(directory, name, 'index.json'), 'utf8').then(JSON.parse).catch(() => null)
        if (typeof index?.path !== 'string' || (index.path !== from && !index.path.startsWith(from + path.sep))) continue
        const target = to + index.path.slice(from.length)
        await enqueue(index.path, async () => {
          // A file that used to have the new name keeps its own history only until now.
          await fs.rm(folderFor(target), { recursive: true, force: true })
          await fs.rename(path.join(directory, name), folderFor(target))
          await writeIndex(target, index.versions)
        })
      }
    },
    /** Deletes versions that are too old, also of documents that are never opened again. */
    async prune() {
      for (const name of await fs.readdir(directory).catch(() => [])) {
        const folder = path.join(directory, name)
        const index = await fs.readFile(path.join(folder, 'index.json'), 'utf8').then(JSON.parse).catch(() => null)
        if (typeof index?.path !== 'string') { await fs.rm(folder, { recursive: true, force: true }); continue }
        await enqueue(index.path, async () => {
          const versions = await readIndex(index.path)
          const kept = versions.filter(fresh)
          if (kept.length === versions.length && kept.length > 0) return
          if (kept.length === 0) { await fs.rm(folder, { recursive: true, force: true }); return }
          await writeIndex(index.path, kept)
          for (const version of versions) if (!kept.includes(version)) await fs.rm(contentFile(folder, version.id), { force: true })
        })
      }
    },
    clear() {
      return fs.rm(directory, { recursive: true, force: true })
    },
  }
}

module.exports = { createHistory }
