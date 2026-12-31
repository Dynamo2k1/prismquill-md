const path = require('node:path')
const { Worker } = require('node:worker_threads')

const SNIPPET_LEAD = 60
const SNIPPET_LENGTH = 220

/** Builds the expression for a search request; returns null when there is nothing to search for. */
function buildMatcher(request) {
  const query = typeof request?.query === 'string' ? request.query : ''
  if (!query.trim() || query.length > 500) return null
  const flags = request.caseSensitive ? 'g' : 'gi'
  if (request.regex) {
    try { return new RegExp(query, flags) } catch (error) { throw new Error(`Invalid regular expression: ${error.message}`) }
  }
  const escaped = query.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
  // \b only knows ASCII letters, so whole words are bounded by Unicode letters and digits instead.
  if (request.wholeWord) return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, `${flags}u`)
  return new RegExp(escaped, flags)
}

/** Finds the first non-empty match in a line and the snippet to show around it. */
function matchLine(matcher, text) {
  matcher.lastIndex = 0
  let match = matcher.exec(text)
  while (match && match[0].length === 0) {
    matcher.lastIndex += 1
    match = matcher.exec(text)
  }
  if (!match) return null
  const start = Math.max(0, match.index - SNIPPET_LEAD)
  return {
    column: match.index + 1,
    text: text.slice(start, start + SNIPPET_LENGTH),
    matchStart: match.index - start,
    matchLength: Math.min(match[0].length, SNIPPET_LENGTH),
  }
}

/** Runs searches in a worker, so a slow expression can be stopped and never freezes the window. */
function createSearcher({ maxFileBytes, maxResults, timeoutMs = 10_000 }) {
  let cancelCurrent = null
  return function search(files, request) {
    cancelCurrent?.()
    const empty = { results: [], truncated: false, fileCount: 0 }
    if (!buildMatcher(request)) return Promise.resolve(empty)
    return new Promise((resolve, reject) => {
      const worker = new Worker(path.join(__dirname, 'search-worker.cjs'), { workerData: { files, request, maxFileBytes, maxResults } })
      const finish = (settle, value) => {
        clearTimeout(timer)
        if (cancelCurrent === cancel) cancelCurrent = null
        void worker.terminate()
        settle(value)
      }
      const cancel = () => finish(resolve, empty)
      const timer = setTimeout(() => finish(reject, new Error('This search took too long. Try a simpler expression.')), timeoutMs)
      cancelCurrent = cancel
      worker.once('message', ({ value, error }) => error ? finish(reject, new Error(error)) : finish(resolve, value))
      worker.once('error', (error) => finish(reject, error))
    })
  }
}

module.exports = { buildMatcher, matchLine, createSearcher }
