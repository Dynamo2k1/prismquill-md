// @vitest-environment node
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import io from './document-io.cjs'
import drafts from './drafts.cjs'
import search from './search.cjs'

const { createQueue, decodeBuffer, readText, restoreEndings, saveText, writeFileAtomic } = io
let directory

beforeEach(async () => { directory = await fs.mkdtemp(path.join(os.tmpdir(), 'prismquill-test-')) })
afterEach(async () => { await fs.rm(directory, { recursive: true, force: true }) })

async function roundTrip(bytes, edit = (text) => text) {
  const file = path.join(directory, 'doc.md')
  await fs.writeFile(file, bytes)
  const read = await readText(file)
  const result = await saveText(file, edit(read.content))
  return { read, result, bytes: await fs.readFile(file) }
}

describe('keeping files intact', () => {
  const samples = {
    'UTF-8': Buffer.from('# Héllo\nПривет 🚀\n'),
    'UTF-8 with BOM': Buffer.from('\ufeff# Title\r\nText\r\n'),
    'CRLF': Buffer.from('a\r\nb\r\n\r\nc'),
    'old Mac line endings': Buffer.from('a\rb\rc\r'),
    'mixed line endings': Buffer.from('a\r\nb\nc\r\nd\n'),
    'UTF-16 LE': Buffer.from('\ufeffHi\r\nthere', 'utf16le'),
    'UTF-16 BE': Buffer.from('\ufeffHi\r\nthere', 'utf16le').swap16(),
    'every Windows-1252 byte': Buffer.from([0x63, ...Array.from({ length: 128 }, (_, index) => 128 + index)]),
    'an empty file': Buffer.alloc(0),
  }
  for (const [name, bytes] of Object.entries(samples)) {
    it(`round-trips ${name} byte for byte`, async () => {
      const saved = await roundTrip(bytes)
      expect(saved.read.content).not.toContain('\r')
      expect(saved.bytes.equals(bytes)).toBe(true)
    })
  }

  it('changes only the edited part of a CRLF file', async () => {
    const saved = await roundTrip(Buffer.from('one\r\ntwo\r\nthree'), (text) => text.replace('two', 'two\nand a half'))
    expect(saved.bytes.toString()).toBe('one\r\ntwo\r\nand a half\r\nthree')
  })

  it('leaves untouched lines alone when endings are mixed', () => {
    expect(restoreEndings('a\nB\nnew\nc\nd', 'a\r\nb\nc\nd')).toBe('a\r\nB\nnew\nc\nd')
  })

  it('keeps Windows-1252 text and refuses characters it cannot store', async () => {
    const saved = await roundTrip(Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x80]), (text) => `${text}!`)
    expect(saved.read.content).toBe('café€')
    expect([...saved.bytes]).toEqual([0x63, 0x61, 0x66, 0xe9, 0x80, 0x21])
    const file = path.join(directory, 'doc.md')
    expect(await saveText(file, '日本')).toMatchObject({ unencodable: true })
    expect((await fs.readFile(file)).equals(saved.bytes)).toBe(true)
    await saveText(file, '日本', { convertToUtf8: true })
    expect(decodeBuffer(await fs.readFile(file))).toEqual({ text: '日本', encoding: 'utf-8' })
  })

  it('recreates a deleted file with the encoding it had', async () => {
    const file = path.join(directory, 'gone.md')
    await saveText(file, 'a\nb', { fallback: { encoding: 'utf-8-bom', eol: 'CRLF' } })
    expect(await fs.readFile(file, 'utf8')).toBe('\ufeffa\r\nb')
  })
})

describe('writeFileAtomic', () => {
  it.skipIf(process.platform === 'win32')('keeps permissions and leaves no temporary files', async () => {
    const file = path.join(directory, 'script.md')
    await fs.writeFile(file, 'old')
    await fs.chmod(file, 0o640)
    await writeFileAtomic(file, 'new')
    expect((await fs.stat(file)).mode & 0o777).toBe(0o640)
    expect(await fs.readdir(directory)).toEqual(['script.md'])
  })

  it('keeps hard links connected', async () => {
    const file = path.join(directory, 'a.md')
    await fs.writeFile(file, 'old')
    await fs.link(file, path.join(directory, 'b.md'))
    await writeFileAtomic(file, 'new')
    expect(await fs.readFile(path.join(directory, 'b.md'), 'utf8')).toBe('new')
  })

  it('never mixes overlapping writes', async () => {
    const enqueue = createQueue()
    const file = path.join(directory, 'big.md')
    const texts = ['a', 'b', 'c'].map((letter) => letter.repeat(2_000_000))
    await Promise.all(texts.map((text) => enqueue(file, () => saveText(file, text))))
    expect(await fs.readFile(file, 'utf8')).toBe(texts[2])
  })
})

describe('draft store', () => {
  it('saves, lists and removes drafts', async () => {
    const store = drafts.createDraftStore(path.join(directory, 'drafts'))
    expect(await store.list()).toEqual([])
    await store.save({ path: '/a.md', draft: 'unsaved', mtimeMs: 1 })
    await store.save({ path: '/b.md', draft: 'other', mtimeMs: 1 })
    await store.remove('/b.md')
    expect(await store.list()).toEqual([{ path: '/a.md', draft: 'unsaved', mtimeMs: 1 }])
  })
})

describe('library search', () => {
  const limits = { maxFileBytes: 1e6, maxResults: 100 }
  const write = async (text) => {
    const file = path.join(directory, 'note.md')
    await fs.writeFile(file, text)
    return [{ path: file, name: 'note.md', relativePath: 'note.md', rootName: 'notes' }]
  }

  it('finds whole words in any alphabet', async () => {
    const found = await search.createSearcher(limits)(await write('приветик\r\nскажи привет миру'), { query: 'привет', wholeWord: true })
    expect(found.results.map((result) => [result.line, result.column])).toEqual([[2, 7]])
  })

  it('looks past empty matches', async () => {
    const found = await search.createSearcher(limits)(await write('abc 123'), { query: '\\d*', regex: true })
    expect(found.results[0]).toMatchObject({ column: 5, matchLength: 3 })
  })

  it('stops an expression that never finishes', async () => {
    const files = await write(`${'a'.repeat(60)}!`)
    await expect(search.createSearcher({ ...limits, timeoutMs: 400 })(files, { query: '(a+)+$', regex: true })).rejects.toThrow('took too long')
  })

  it('reports invalid expressions', async () => {
    const files = await write('x')
    expect(() => search.createSearcher(limits)(files, { query: '(', regex: true })).toThrow('Invalid regular expression')
  })
})
