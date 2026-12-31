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
  // One queue per folder, so nothing reads or tidies up a history that is half written.
  const run = createQueue()
  const enqueue = (documentPath, task) => run(sha(documentPath), task)
  const folderFor = (documentPath) => path.join(directory, sha(documentPath))
  const contentFile = (folder, id) => path.join(folder, `${id}.md`)

  /** The stored index, or null when there is none or it is damaged. A file that is only busy throws, so it is never taken for empty. */
  async function loadIndex(folder) {
    let text
    try { text = await fs.readFile(path.join(folder, 'index.json'), 'utf8') } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null
      throw error
    }
    try {
      const index = JSON.parse(text)
      if (typeof index?.path !== 'string' || !Array.isArray(index.versions)) return null
      return { path: index.path, versions: index.versions.filter((version) => /^\d+-[0-9a-f]{8}$/.test(version?.id)) }
    } catch { return null }
  }

  const readIndex = async (documentPath) => (await loadIndex(folderFor(documentPath)))?.versions ?? []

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
    list(documentPath) {
      return enqueue(documentPath, async () => (await readIndex(documentPath)).filter(fresh).reverse().map(({ id, time, source, size }) => ({ id, time, source, size })))
    },
    read(documentPath, id) {
      return enqueue(documentPath, async () => {
        if (!(await readIndex(documentPath)).some((version) => version.id === id && fresh(version))) throw new Error('That version is no longer kept.')
        return fs.readFile(contentFile(folderFor(documentPath), id), 'utf8')
      })
    },
    /** Follows a renamed file, or every file below a renamed folder. */
    async move(from, to) {
      for (const name of await fs.readdir(directory).catch(() => [])) {
        await run(name, async () => {
          const index = await loadIndex(path.join(directory, name))
          if (!index || (index.path !== from && !index.path.startsWith(from + path.sep))) return
          const target = to + index.path.slice(from.length)
          if (folderFor(target) === path.join(directory, name)) return
          // A file that used to have the new name keeps its own history only until now.
          await fs.rm(folderFor(target), { recursive: true, force: true })
          await fs.rename(path.join(directory, name), folderFor(target))
          await writeIndex(target, index.versions)
        }).catch((error) => console.error('Could not move a history:', error.message))
      }
    },
    /** Deletes versions that are too old, also of documents that are never opened again. */
    async prune() {
      for (const name of await fs.readdir(directory).catch(() => [])) {
        const folder = path.join(directory, name)
        await run(name, async () => {
          const index = await loadIndex(folder)
          const kept = index?.versions.filter(fresh) ?? []
          if (kept.length === 0) { await fs.rm(folder, { recursive: true, force: true }); return }
          if (kept.length === index.versions.length) return
          await writeIndex(index.path, kept)
          for (const version of index.versions) if (!kept.includes(version)) await fs.rm(contentFile(folder, version.id), { force: true })
        }).catch((error) => console.error('Could not tidy up a history:', error.message))
      }
    },
    clear() {
      return fs.rm(directory, { recursive: true, force: true })
    },
  }
}

module.exports = { createHistory }
