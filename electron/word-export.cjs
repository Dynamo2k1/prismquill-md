const { spawn } = require('node:child_process')

/** Tells an installed Pandoc from a missing one. */
class PandocMissing extends Error {}

const MAX_OUTPUT = 300_000_000

/** Runs Pandoc with text as its input and returns what it prints. */
function runPandoc(args, input, { directory, program = 'pandoc', timeoutMs = 60_000 }) {
  return new Promise((resolve, reject) => {
    // Windows looks for programs in this folder first, so it must not be the user's library.
    const child = spawn(program, args, { cwd: directory, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    const output = []
    let size = 0
    let messages = ''
    let stopped = null
    const stop = (reason) => { stopped = reason; child.kill('SIGKILL') }
    const timer = setTimeout(() => stop('Pandoc took too long.'), timeoutMs)
    child.stdout.on('data', (data) => {
      size += data.length
      if (size > MAX_OUTPUT) stop('This document is too large for Word export.')
      else output.push(data)
    })
    child.stderr.on('data', (data) => { if (messages.length < 4000) messages += data })
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error.code === 'ENOENT' ? new PandocMissing('Word export needs the free program Pandoc.') : error)
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      if (stopped) reject(new Error(stopped))
      else if (code === 0) resolve(Buffer.concat(output).toString('utf8'))
      else if (/option.*--sandbox/i.test(messages)) reject(new Error('This Pandoc is too old. Word export needs version 2.15 or newer.'))
      else reject(new Error(`Pandoc could not write the document: ${messages.trim().split('\n')[0] || `code ${code}`}`))
    })
    // Pandoc may end before it has read everything; its exit code tells what happened.
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}

/**
 * Returns the address of an embedded picture, built again from its decoded data, or null for any other
 * address. Whatever Pandoc does with an address it cannot read, such as taking it for a file, the result
 * is always one that it can read.
 */
function embeddedPicture(address) {
  const comma = address.indexOf(',')
  const type = /^data:image\/(png|jpeg|gif|webp|avif|svg\+xml);base64$/i.exec(comma < 0 ? '' : address.slice(0, comma))
  const data = type && Buffer.from(address.slice(comma + 1), 'base64').toString('base64')
  return data ? `data:image/${type[1].toLowerCase()};base64,${data}` : null
}

/** Removes everything that could make Pandoc open a file or an address: pictures that are not embedded, and raw code. */
function onlyEmbedded(document) {
  const waiting = [document.blocks]
  while (waiting.length > 0) {
    const value = waiting.pop()
    if (!value || typeof value !== 'object') continue
    if (value.t === 'Image') {
      const picture = embeddedPicture(value.c[2][0])
      if (picture) value.c[2][0] = picture
      else { value.t = 'Span'; value.c = [['', [], []], value.c[1]] }
    }
    else if (value.t === 'RawInline') { value.t = 'Str'; value.c = '' }
    else if (value.t === 'RawBlock') { value.t = 'Plain'; value.c = [] }
    for (const child of Object.values(value)) if (child && typeof child === 'object') waiting.push(child)
  }
  return { ...document, meta: {} }
}

/**
 * Turns a page into a Word document with Pandoc. The page comes from a document that may be hostile, so
 * Pandoc reads it in its sandbox, without access to files or the internet. The packages of some Linux
 * systems cannot write Word files in the sandbox. Only then does the second step run outside of it. Either
 * way it gets nothing but text and embedded pictures.
 */
async function writeWord(html, outputPath, options) {
  const document = JSON.parse(await runPandoc(['--sandbox', '-f', 'html', '-t', 'json'], html, options))
  const input = JSON.stringify(onlyEmbedded(document))
  const write = ['-f', 'json', '-t', 'docx', '-o', outputPath]
  try {
    await runPandoc(['--sandbox', ...write], input, options)
  } catch (error) {
    if (!/Could not find data file/i.test(error.message)) throw error
    await runPandoc(write, input, options)
  }
}

module.exports = { writeWord, onlyEmbedded, PandocMissing }
