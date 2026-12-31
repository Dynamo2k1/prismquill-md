const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const { isUtf8 } = require('node:buffer')

/**
 * Reading and writing text without changing anything the user did not edit: the byte order mark, the
 * encoding and every line ending survive a round trip. The rest of the app only sees text with \n.
 */

// Bytes 0x80-0x9f of Windows-1252; every other byte equals its Unicode code point.
const CP1252_HIGH = '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178'
const CP1252_BYTES = new Map(Array.from(CP1252_HIGH, (character, index) => [character, 0x80 + index]))

function decodeBuffer(buffer) {
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf && isUtf8(buffer)) {
    return { text: buffer.toString('utf8', 3), encoding: 'utf-8-bom' }
  }
  if (buffer.length >= 2 && buffer.length % 2 === 0) {
    if (buffer[0] === 0xff && buffer[1] === 0xfe) return { text: buffer.toString('utf16le', 2), encoding: 'utf-16le' }
    if (buffer[0] === 0xfe && buffer[1] === 0xff) return { text: Buffer.from(buffer).swap16().toString('utf16le', 2), encoding: 'utf-16be' }
  }
  if (isUtf8(buffer)) return { text: buffer.toString('utf8'), encoding: 'utf-8' }
  const text = buffer.toString('latin1').replace(/[\u0080-\u009f]/g, (character) => CP1252_HIGH[character.charCodeAt(0) - 0x80])
  return { text, encoding: 'windows-1252' }
}

/** Returns null when the text has characters the encoding cannot store. */
function encodeText(text, encoding) {
  switch (encoding) {
    case 'utf-8-bom': return Buffer.from(`\ufeff${text}`, 'utf8')
    case 'utf-16le': return Buffer.from(`\ufeff${text}`, 'utf16le')
    case 'utf-16be': return Buffer.from(`\ufeff${text}`, 'utf16le').swap16()
    case 'windows-1252': {
      const bytes = Buffer.alloc(text.length)
      for (let index = 0; index < text.length; index += 1) {
        const code = text.charCodeAt(index)
        const byte = code < 0x80 || (code >= 0xa0 && code <= 0xff) ? code : CP1252_BYTES.get(text[index])
        if (byte === undefined) return null
        bytes[index] = byte
      }
      return bytes
    }
    default: return Buffer.from(text, 'utf8')
  }
}

const LINE_BREAK = /\r\n|\n|\r/g
const EOL_TEXT = { LF: '\n', CRLF: '\r\n', CR: '\r' }

function lineEndings(text) {
  return text.match(LINE_BREAK) ?? []
}

/** 'LF', 'CRLF', 'CR' or 'Mixed'. */
function describeEndings(endings) {
  const kinds = new Set(endings)
  if (kinds.size > 1) return 'Mixed'
  if (kinds.has('\r\n')) return 'CRLF'
  if (kinds.has('\r')) return 'CR'
  return 'LF'
}

function normalizeEndings(text) {
  return text.replace(LINE_BREAK, '\n')
}

/** Puts the original file's line endings back; in files that mix them, untouched lines keep their own. */
function restoreEndings(content, original) {
  const endings = lineEndings(original)
  const kind = describeEndings(endings)
  const normalized = normalizeEndings(content)
  if (kind === 'LF') return normalized
  if (kind !== 'Mixed') return normalized.replace(/\n/g, EOL_TEXT[kind])

  const counts = new Map()
  for (const ending of endings) counts.set(ending, (counts.get(ending) ?? 0) + 1)
  const common = [...counts].sort((a, b) => b[1] - a[1])[0][0]
  const before = original.split(LINE_BREAK)
  const after = normalized.split('\n')
  const shortest = Math.min(before.length, after.length)
  let head = 0
  while (head < shortest && before[head] === after[head]) head += 1
  let tail = 0
  while (tail < shortest - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1
  let output = ''
  after.forEach((line, index) => {
    output += line
    if (index === after.length - 1) return
    const source = index < head ? index : index >= after.length - tail ? before.length - (after.length - index) : -1
    output += endings[source] ?? common
  })
  return output
}

async function readText(filePath) {
  const { text, encoding } = decodeBuffer(await fs.readFile(filePath))
  return { content: normalizeEndings(text), encoding, eol: describeEndings(lineEndings(text)) }
}

/** Replaces a file in one step, so a crash leaves either the old or the new version, never half of one. */
async function writeFileAtomic(filePath, data) {
  const existing = await fs.stat(filePath).catch(() => null)
  // Replacing would break hard links and change the owner, so those files are written in place.
  const ownedByOther = existing && typeof process.getuid === 'function' && existing.uid !== process.getuid()
  if (existing && (existing.nlink > 1 || ownedByOther)) {
    await fs.writeFile(filePath, data)
    return
  }
  const temporary = path.join(path.dirname(filePath), `.${path.basename(filePath).slice(0, 80)}.${crypto.randomBytes(6).toString('hex')}.tmp`)
  let handle
  try {
    handle = await fs.open(temporary, 'wx', existing ? existing.mode & 0o777 : 0o666)
  } catch (error) {
    // A writable file can sit in a folder that does not allow new files.
    if (existing && ['EACCES', 'EPERM', 'EROFS'].includes(error.code)) { await fs.writeFile(filePath, data); return }
    throw error
  }
  try {
    await handle.writeFile(data)
    if (existing) await handle.chmod(existing.mode & 0o777).catch(() => {})
    await handle.sync()
    await handle.close()
    handle = null
    await renameWithRetry(temporary, filePath)
  } catch (error) {
    await handle?.close().catch(() => {})
    await fs.rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}

/** On Windows, antivirus and indexers hold files open for a moment after they change. */
async function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt += 1) {
    try { return await fs.rename(from, to) } catch (error) {
      if (process.platform !== 'win32' || attempt >= 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error
      await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)))
    }
  }
}

/** Runs tasks that share a key one after another. */
function createQueue() {
  const tails = new Map()
  return (key, task) => {
    const run = (tails.get(key) ?? Promise.resolve()).then(task, task)
    const tail = run.catch(() => {})
    tails.set(key, tail)
    tail.then(() => { if (tails.get(key) === tail) tails.delete(key) })
    return run
  }
}

/**
 * Saves editor text over a file, keeping the file's own encoding and line endings.
 * `fallback` describes the file for the case where it no longer exists.
 */
async function saveText(filePath, content, { fallback = {}, convertToUtf8 = false } = {}) {
  const buffer = await fs.readFile(filePath).catch((error) => { if (error.code === 'ENOENT') return null; throw error })
  const original = buffer ? decodeBuffer(buffer) : { text: EOL_TEXT[fallback.eol] ?? '\n', encoding: fallback.encoding ?? 'utf-8' }
  const text = restoreEndings(content, original.text)
  const encoding = convertToUtf8 ? 'utf-8' : original.encoding
  const data = encodeText(text, encoding)
  if (!data) return { unencodable: true, encoding }
  if (!buffer || !buffer.equals(data)) await writeFileAtomic(filePath, data)
  return { unencodable: false, encoding, eol: describeEndings(lineEndings(text)) }
}

module.exports = { decodeBuffer, encodeText, restoreEndings, readText, saveText, writeFileAtomic, createQueue }
