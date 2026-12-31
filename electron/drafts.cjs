const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const { writeFileAtomic, createQueue } = require('./document-io.cjs')

/** Keeps a copy of unsaved edits outside the user's folders, so a crash or power cut does not lose them. */
function createDraftStore(directory) {
  const enqueue = createQueue()
  const fileFor = (documentPath) => path.join(directory, `${crypto.createHash('sha256').update(documentPath).digest('hex')}.json`)

  return {
    save(draft) {
      return enqueue(draft.path, async () => {
        await fs.mkdir(directory, { recursive: true, mode: 0o700 })
        await writeFileAtomic(fileFor(draft.path), JSON.stringify(draft))
      })
    },
    remove(documentPath) {
      return enqueue(documentPath, () => fs.rm(fileFor(documentPath), { force: true }))
    },
    async list() {
      const names = await fs.readdir(directory).catch(() => [])
      const drafts = []
      for (const name of names.filter((entry) => /^[0-9a-f]{64}\.json$/.test(entry))) {
        try {
          const draft = JSON.parse(await fs.readFile(path.join(directory, name), 'utf8'))
          if (typeof draft?.path === 'string' && typeof draft.draft === 'string') drafts.push(draft)
        } catch { /* An unreadable draft cannot be recovered. */ }
      }
      return drafts
    },
  }
}

module.exports = { createDraftStore }
