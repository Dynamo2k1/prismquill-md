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

/** The text that takes the place of a match. Expressions may use $1, $<name>, $& and $$. */
function replacementFor(match, request) {
  if (!request.regex) return request.replacement
  return request.replacement.replace(/\$(?:([$&])|(\d{1,2})|<([^>]*)>)/g, (whole, sign, digits, name) => {
    if (sign) return sign === '$' ? '$' : match[0]
    if (name !== undefined) return match.groups ? match.groups[name] ?? '' : whole
    // $12 means group 12 if there is one, otherwise group 1 followed by a 2.
    for (let length = digits.length; length > 0; length -= 1) {
      const group = Number(digits.slice(0, length))
      if (group > 0 && group < match.length) return (match[group] ?? '') + digits.slice(length)
    }
    return whole
  })
}

/** Replaces every match, line by line as the search finds them. Throws when the result grows past maxLength. */
function replaceText(matcher, text, request, maxLength = Infinity) {
  let count = 0
  let length = 0
  const lines = text.split('\n').map((line) => {
    let result = ''
    let position = 0
    for (const match of line.matchAll(matcher)) {
      if (!match[0]) continue
      const piece = line.slice(position, match.index) + replacementFor(match, request)
      result += piece
      length += piece.length
      position = match.index + match[0].length
      count += 1
      if (length > maxLength) throw new Error('This would change too much text at once. Leave out some files.')
    }
    return position === 0 ? line : result + line.slice(position)
  })
  return { count, content: count > 0 ? lines.join('\n') : text }
}

/** Finds the first non-empty match in a line and the snippet to show around it. */
function matchLine(matcher, text, request = {}) {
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
    ...(typeof request.replacement === 'string' ? {
      replacement: replacementFor(match, request).slice(0, SNIPPET_LENGTH),
      // Counts on from the end of the first match.
      more: [...text.matchAll(matcher)].filter((other) => other[0]).length,
    } : {}),
  }
}

/** Runs searches in a worker, so a slow expression can be stopped and never freezes the window. */
function createSearcher({ maxFileBytes, maxResults, timeoutMs = 10_000 }) {
  let cancelCurrent = null
  /** With `change`, returns the new text of every matching file instead of the matching lines. */
  return function search(files, request, change = false) {
    cancelCurrent?.()
    const empty = change ? { changes: [] } : { results: [], truncated: false, fileCount: 0 }
    if (request?.replacement !== undefined && (typeof request.replacement !== 'string' || request.replacement.length > 10_000 || /[\r\n]/.test(request.replacement))) return Promise.reject(new Error('Invalid replacement.'))
    if (!buildMatcher(request)) return Promise.resolve(empty)
    return new Promise((resolve, reject) => {
      const worker = new Worker(path.join(__dirname, 'search-worker.cjs'), { workerData: { files, request, maxFileBytes, maxResults, change } })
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

module.exports = { buildMatcher, matchLine, replaceText, createSearcher }
