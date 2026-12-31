import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, beforeEach, expect, it } from 'vitest'

const { createHistory } = createRequire(import.meta.url)('./history.cjs')
let directory
let time
beforeEach(async () => { directory = await fs.mkdtemp(path.join(os.tmpdir(), 'prismquill-history-')); time = 1_000_000 })
afterEach(() => fs.rm(directory, { recursive: true, force: true }))
const create = (options = {}) => createHistory(directory, { now: () => time, ...options })

it('keeps versions, merges quick saves, and ignores repeats', async () => {
  const history = create()
  await history.record('/a.md', 'original', 'opened')
  await history.record('/a.md', 'one', 'saved')
  time += 1000
  await history.record('/a.md', 'two', 'saved')
  await history.record('/a.md', 'two', 'outside')
  time += 200_000
  await history.record('/a.md', 'three', 'saved')
  const versions = await history.list('/a.md')
  expect(versions.map((version) => version.source)).toEqual(['saved', 'saved', 'opened'])
  expect(await Promise.all(versions.map((version) => history.read('/a.md', version.id)))).toEqual(['three', 'two', 'original'])
  await expect(history.read('/a.md', '../index')).rejects.toThrow('no longer kept')
  expect((await fs.readdir(path.join(directory, (await fs.readdir(directory))[0]))).length).toBe(4)
})

it('limits age, number and size', async () => {
  const history = create({ maxVersions: 3, maxAgeMs: 1000, maxFileBytes: 10 })
  for (const text of ['1', '2', '3', '4']) { time += 1; await history.record('/a.md', text, 'outside') }
  expect(await history.list('/a.md')).toHaveLength(3)
  time += 5000
  await history.record('/a.md', '5', 'outside')
  await history.record('/a.md', 'far too long to keep', 'outside')
  expect(await history.list('/a.md')).toHaveLength(1)
})

it('deletes old versions of files that are never opened again', async () => {
  const history = create({ maxAgeMs: 1000 })
  await history.record('/old.md', 'secret', 'saved')
  time += 900
  await history.record('/new.md', 'x', 'saved')
  time += 200
  expect(await history.list('/old.md')).toHaveLength(0)
  await history.prune()
  expect(await fs.readdir(directory)).toHaveLength(1)
  expect(await history.list('/new.md')).toHaveLength(1)
})

it('follows renamed folders', async () => {
  const history = create()
  await history.record(path.join('/lib', 'old', 'a.md'), 'x', 'saved')
  await history.record(path.join('/lib', 'older.md'), 'y', 'saved')
  await history.move(path.join('/lib', 'old'), path.join('/lib', 'new'))
  expect(await history.list(path.join('/lib', 'new', 'a.md'))).toHaveLength(1)
  expect(await history.list(path.join('/lib', 'old', 'a.md'))).toHaveLength(0)
  expect(await history.list(path.join('/lib', 'older.md'))).toHaveLength(1)
})

it('lists a version that is still being written, and tidying up leaves it alone', async () => {
  const history = create()
  void history.record('/a.md', 'first', 'before')
  void history.record('/a.md', 'second', 'discarded')
  void history.prune()
  expect((await history.list('/a.md')).map((version) => version.source)).toEqual(['discarded', 'before'])
  await history.prune()
  expect(await history.list('/a.md')).toHaveLength(2)
})

it('never replaces or deletes a history that cannot be read right now', async () => {
  const history = create()
  await history.record('/a.md', 'precious', 'saved')
  const folder = path.join(directory, (await fs.readdir(directory))[0])
  // A folder in its place makes reading fail, like a file that another program has locked.
  await fs.rename(path.join(folder, 'index.json'), path.join(folder, 'aside'))
  await fs.mkdir(path.join(folder, 'index.json'))
  await expect(history.record('/a.md', 'new', 'saved')).rejects.toThrow()
  await history.prune()
  await fs.rmdir(path.join(folder, 'index.json'))
  await fs.rename(path.join(folder, 'aside'), path.join(folder, 'index.json'))
  const [version] = await history.list('/a.md')
  expect(await history.read('/a.md', version.id)).toBe('precious')
})
