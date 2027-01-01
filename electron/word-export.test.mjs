import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { afterEach, beforeEach, expect, it } from 'vitest'

const { writeWord, onlyEmbedded, PandocMissing } = createRequire(import.meta.url)('./word-export.cjs')
let directory
beforeEach(async () => { directory = await fs.mkdtemp(path.join(os.tmpdir(), 'prismquill-word-')) })
afterEach(() => fs.rm(directory, { recursive: true, force: true }))

it('tells when Pandoc is not installed', async () => {
  await expect(writeWord('<p>x</p>', path.join(directory, 'a.docx'), { directory, program: 'no-such-program-here' })).rejects.toBeInstanceOf(PandocMissing)
})

it.skipIf(process.platform === 'win32')('reports an old version, other errors, and endless work', async () => {
  const script = async (name, body) => {
    const file = path.join(directory, name)
    await fs.writeFile(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 })
    return { program: file }
  }
  const run = (options) => writeWord('<p>x</p>'.repeat(50_000), path.join(directory, 'a.docx'), { directory, ...options })
  await expect(run(await script('old', 'echo "Unknown option --sandbox." >&2; exit 6'))).rejects.toThrow('2.15 or newer')
  await expect(run(await script('bad', 'echo "disk full" >&2; exit 1'))).rejects.toThrow('disk full')
  await expect(run({ ...await script('slow', 'exec sleep 30'), timeoutMs: 200 })).rejects.toThrow('too long')
})

it('lets Pandoc see nothing but embedded pictures', () => {
  const image = (url) => ({ t: 'Image', c: [['', [], []], [{ t: 'Str', c: 'alt' }], [url, '']] })
  const document = { meta: { title: 1 }, blocks: [
    { t: 'Para', c: [image('/etc/passwd'), image('https://example.com/a.png'), image('data:image/png;base64,AA=='), image('data:image/../../../etc/passwd'), image('data:image/png;base64,../../etc/%00passwd?'), image('data:image/png,/etc/passwd'), image('data:text/html;base64,AA=='), { t: 'RawInline', c: ['openxml', '<x/>'] }] },
    { t: 'BulletList', c: [[{ t: 'RawBlock', c: ['openxml', '<x/>'] }, { t: 'Plain', c: [{ t: 'Link', c: [['', [], []], [image('file:///x')], ['https://a.b', '']] }] }]] },
  ] }
  const text = JSON.stringify(onlyEmbedded(document))
  expect(text).not.toMatch(/passwd|example\.com|file:|openxml|title/)
  const addresses = [...text.matchAll(/"(data:[^"]*)"/g)].map((match) => match[1])
  expect(addresses).toHaveLength(2)
  for (const address of addresses) expect(address).toMatch(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/)
  expect(text).toContain('https://a.b')
})

it.skipIf(spawnSync('pandoc', ['--version']).status !== 0)('never puts files of this computer into the document', async () => {
  const secret = path.join(directory, 'secret.png')
  await fs.writeFile(secret, 'SECRET')
  const target = path.join(directory, 'a.docx')
  await writeWord(`<h1>Hi</h1><p><img src="${secret}" alt="picture"><iframe src="${secret}"></iframe></p>`, target, { directory })
  const { stdout } = spawnSync('pandoc', ['-f', 'docx', '-t', 'json', target], { encoding: 'utf8' })
  expect(stdout).toContain('Hi')
  expect(stdout).not.toMatch(/Image|SECRET/)
})
