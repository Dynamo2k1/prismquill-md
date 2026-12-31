const { parentPort, workerData } = require('node:worker_threads')
const fs = require('node:fs/promises')
const { buildMatcher, matchLine, replaceText } = require('./search.cjs')
const { decodeBuffer, readText } = require('./document-io.cjs')

const { files, request, maxFileBytes, maxResults, change } = workerData
const MAX_CHANGED_TEXT = 64_000_000

async function replace() {
  const matcher = buildMatcher(request)
  const changes = []
  let left = MAX_CHANGED_TEXT
  for (const file of files) {
    let before
    try {
      if ((await fs.stat(file.path)).size > maxFileBytes) continue
      before = (await readText(file.path)).content
    } catch { continue }
    const { count, content } = replaceText(matcher, before, request, left)
    if (count === 0 || content === before) continue
    left -= before.length + content.length
    if (left < 0) throw new Error('This would change too much text at once. Leave out some files.')
    changes.push({ path: file.path, count, before, after: content })
  }
  return { changes }
}

async function run() {
  const matcher = buildMatcher(request)
  const results = []
  let fileCount = 0
  for (const file of files) {
    let text
    try {
      if ((await fs.stat(file.path)).size > maxFileBytes) continue
      text = decodeBuffer(await fs.readFile(file.path)).text
    } catch { continue }
    let matched = false
    const lines = text.split(/\r\n|\n|\r/)
    for (let index = 0; index < lines.length; index += 1) {
      const hit = matchLine(matcher, lines[index], request)
      if (!hit) continue
      if (!matched) { matched = true; fileCount += 1 }
      results.push({ ...file, line: index + 1, ...hit })
      if (results.length >= maxResults) return { results, truncated: true, fileCount }
    }
  }
  return { results, truncated: false, fileCount }
}

;(change ? replace() : run()).then((value) => parentPort.postMessage({ value }), (error) => parentPort.postMessage({ error: error.message }))
