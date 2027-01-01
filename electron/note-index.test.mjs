import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, beforeEach, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { createNoteIndex } = require('./note-index.cjs')
const { readText } = require('./document-io.cjs')
let directory
let index
const file = (name) => path.join(directory, name)
beforeEach(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'prismquill-index-'))
  index = createNoteIndex({ readText, rootOf: () => directory })
})
afterEach(() => fs.rm(directory, { recursive: true, force: true }))

it('finds linking lines once each, and notices changed files', async () => {
  await fs.writeFile(file('a.md'), '# A\n')
  await fs.writeFile(file('b.md'), 'one\n[[a]] twice [[a]]\r\n\n  - see [x](a.md) #tag')
  const files = [file('a.md'), file('b.md')]
  expect(await index.backlinks(files, file('a.md'))).toEqual([
    { path: file('b.md'), line: 2, text: '[[a]] twice [[a]]' },
    { path: file('b.md'), line: 4, text: '- see [x](a.md) #tag' },
  ])
  expect(await index.tags(files)).toEqual([{ tag: 'tag', count: 1 }])
  await fs.writeFile(file('b.md'), 'nothing')
  expect(await index.backlinks(files, file('a.md'))).toEqual([])
})

it('stays fast with very many links on one line', async () => {
  await fs.writeFile(file('a.md'), '[[a]] '.repeat(300_000))
  await fs.writeFile(file('b.md'), `${'[[a]] '.repeat(300_000)}\n[[a]]`)
  // Processor time, so that other busy programs do not matter.
  const started = process.cpuUsage()
  expect(await index.backlinks([file('a.md'), file('b.md')], file('a.md'))).toHaveLength(1)
  expect(process.cpuUsage(started).user / 1000).toBeLessThan(8000)
})
