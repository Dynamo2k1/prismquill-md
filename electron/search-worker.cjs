const { parentPort, workerData } = require('node:worker_threads')
const fs = require('node:fs/promises')
const { buildMatcher, matchLine } = require('./search.cjs')
const { decodeBuffer } = require('./document-io.cjs')

const { files, request, maxFileBytes, maxResults } = workerData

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
      const hit = matchLine(matcher, lines[index])
      if (!hit) continue
      if (!matched) { matched = true; fileCount += 1 }
      results.push({ ...file, line: index + 1, ...hit })
      if (results.length >= maxResults) return { results, truncated: true, fileCount }
    }
  }
  return { results, truncated: false, fileCount }
}

run().then((value) => parentPort.postMessage({ value }), (error) => parentPort.postMessage({ error: error.message }))
