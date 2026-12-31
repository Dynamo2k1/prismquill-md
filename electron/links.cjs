const path = require('node:path')

const isMarkdown = (name) => /\.(?:md|markdown)$/i.test(name)
const stem = (file) => path.basename(file).replace(/\.(?:md|markdown)$/i, '')
const slashes = (value) => value.replaceAll('\\', '/')

/** Replaces code and comments with spaces of the same length, so nothing inside them counts as a link or tag. */
function maskCode(text) {
  const blank = (value) => value.replace(/[^\n]/g, ' ')
  const lines = text.split('\n')
  let fence = null
  for (let index = 0; index < lines.length; index += 1) {
    const match = /^[\s>]*(?:(?:[-*+]|\d{1,9}[.)])\s+)*(`{3,}|~{3,})(.*)$/.exec(lines[index])
    if (fence) {
      const closes = match && match[1][0] === fence[0] && match[1].length >= fence.length && !match[2].trim()
      lines[index] = blank(lines[index])
      if (closes) fence = null
    } else if (match && !(match[1][0] === '`' && match[2].includes('`'))) {
      fence = match[1]
      lines[index] = blank(lines[index])
    }
  }
  const joined = lines.join('\n')
  const pieces = []
  let position = 0
  for (let start = joined.indexOf('<!--'); start >= 0; start = joined.indexOf('<!--', position)) {
    const end = joined.indexOf('-->', start + 4)
    if (end < 0) break
    pieces.push(joined.slice(position, start), blank(joined.slice(start, end + 3)))
    position = end + 3
  }
  const masked = pieces.join('') + joined.slice(position)
  // Inline code: a run of backticks up to the next run of the same length in the same paragraph.
  const runs = [...masked.matchAll(/`+/g)]
  const parts = []
  let done = 0
  for (let index = 0; index < runs.length; index += 1) {
    const open = runs[index]
    if (masked[open.index - 1] === '\\') continue
    for (let next = index + 1; next < runs.length && next < index + 200; next += 1) {
      const close = runs[next]
      if (close[0].length !== open[0].length) continue
      const end = close.index + close[0].length
      if (/\n[ \t]*\n/.test(masked.slice(open.index, end))) break
      parts.push(masked.slice(done, open.index), blank(masked.slice(open.index, end)))
      done = end
      index = next
      break
    }
  }
  parts.push(masked.slice(done))
  return parts.join('')
}

const WIKI = /(!?)\[\[([^[\]\n|]{1,400})(?:\|([^[\]\n]{0,400}))?\]\](?!\()/g
const INLINE = /\]\([ \t]*(<[^>\n]{1,2000}>|[^\s()<>]{1,2000}(?:\([^\s()]{0,400}\)[^\s()]{0,400}){0,8})/g
const REFERENCE = /^ {0,3}\[[^\]\n]{1,400}\]:[ \t]*(<[^>\n]{1,2000}>|\S{1,2000})/gm

/** Every link to a local file, with the exact place of its target in the text. */
function findLinks(text) {
  const masked = maskCode(text)
  const links = []
  for (const match of masked.matchAll(WIKI)) {
    // Inside tables the bar before the shown text is written as \\|.
    const [target, ...heading] = match[2].replace(/\\$/, '').split('#')
    const start = match.index + match[1].length + 2
    links.push({ kind: 'wiki', target: target.trim(), heading: heading.join('#').trim(), from: start, to: start + target.length })
  }
  for (const pattern of [INLINE, REFERENCE]) {
    for (const match of masked.matchAll(pattern)) {
      const raw = match[1]
      const angle = raw.startsWith('<')
      const href = angle ? raw.slice(1, -1) : raw
      const file = href.split(/[#?]/, 1)[0]
      if (!file || /^[a-z][a-z\d+.-]*:|^\/\//i.test(file)) continue
      const from = match.index + match[0].length - raw.length + (angle ? 1 : 0)
      let target
      try { target = decodeURIComponent(file) } catch { target = file }
      links.push({ kind: 'path', target, angle, encoded: target !== file, from, to: from + file.length })
    }
  }
  return links.sort((a, b) => a.from - b.from)
}

/** #tags in the text and in the front matter's `tags`, without the # and without repeats. */
function findTags(text) {
  const tags = new Map()
  const add = (tag) => { if (/[^\d/_-]/.test(tag) && !tags.has(tag.toLowerCase())) tags.set(tag.toLowerCase(), tag) }
  let body = text
  const front = /^---\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text)
  if (front && front[1].length <= 65_536 && /^[ \t]{0,20}[\w"'-]{1,100}[ \t]{0,20}:/m.test(front[1])) {
    body = text.slice(front[0].length)
    const field = /^tags?:[ \t]*(.*)((?:\n[ \t]*-[ \t]+.*)*)/im.exec(front[1])
    if (field) {
      for (const value of [...field[1].replace(/^\[|\]\s*$/g, '').split(/[,\s]+/), ...field[2].split('\n').map((line) => line.replace(/^\s*-\s*/, ''))]) add(value.trim().slice(0, 110).replace(/^["'#]+|["']+$/g, ''))
    }
  }
  for (const match of maskCode(body).matchAll(/(?:^|[\s(])#([\p{L}\p{N}_][\p{L}\p{M}\p{N}_/-]{0,100})/gmu)) add(match[1].replace(/[/-]+$/, ''))
  return [...tags.values()]
}

/**
 * Finds the file a link means. `[[Name]]` looks for a note with that name anywhere: next to the current
 * file first, then the one nearest the top. `[[folder/Name]]` must match the end of the path.
 */
function createResolver(files, rootOf) {
  const byStem = new Map()
  const known = new Set(files)
  for (const file of files) {
    const key = stem(file).toLowerCase()
    if (!byStem.has(key)) byStem.set(key, [])
    byStem.get(key).push(file)
  }
  const resolvePath = (source, target) => {
    const root = rootOf(source)
    const base = target.startsWith('/') && root ? path.join(root, target) : path.resolve(path.dirname(source), target)
    return [base, `${base}.md`, `${base}.markdown`, path.join(base, 'README.md'), path.join(base, 'index.md')].find((file) => known.has(file)) ?? null
  }
  return {
    path: resolvePath,
    wiki(source, target) {
      if (!target) return source
      const wanted = slashes(target).replace(/^\/+/, '')
      const root = rootOf(source)
      const matches = (byStem.get(stem(wanted).toLowerCase()) ?? []).filter((file) => {
        if (rootOf(file) !== root) return false
        if (!wanted.includes('/')) return true
        if (/^\.\.?\//.test(wanted)) return false
        return slashes(file).replace(/\.(?:md|markdown)$/i, '').toLowerCase().endsWith(`/${wanted.replace(/\.(?:md|markdown)$/i, '').toLowerCase()}`)
      })
      if (matches.length === 0) return /^\.\.?\//.test(wanted) ? resolvePath(source, wanted) : null
      const here = path.dirname(source)
      return matches.sort((a, b) => (path.dirname(b) === here) - (path.dirname(a) === here) || slashes(a).split('/').length - slashes(b).split('/').length || a.localeCompare(b))[0]
    },
  }
}

const encodeHref = (href, { angle, encoded }) => {
  if (angle) return href.replace(/[<>]/g, encodeURIComponent)
  // Keep readable names readable; encode only what would end or change the link.
  const minimal = href.replace(/[\s()<>#?%]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
  return encoded ? href.split('/').map(encodeURIComponent).join('/') : minimal
}

/**
 * Plans the edits that keep links working when `from` (a file or folder) becomes `to`. `texts` maps every
 * Markdown file to its content before the move. Returns the new content of each file that must change,
 * by its path before the move.
 */
function planRename(texts, rootOf, from, to) {
  const files = [...texts.keys()]
  const moved = (file) => file === from ? to : file.startsWith(from + path.sep) ? to + file.slice(from.length) : file
  const before = createResolver(files, rootOf)
  const after = createResolver(files.map(moved), rootOf)
  const plan = new Map()
  for (const [file, text] of texts) {
    const edits = []
    for (const link of findLinks(text)) {
      let next
      if (link.kind === 'wiki') {
        const target = link.target ? before.wiki(file, link.target) : null
        if (!target) continue
        const goal = moved(target)
        // Leave a link alone while it still leads to the same note.
        if (after.wiki(moved(file), link.target) === goal) continue
        const extension = isMarkdown(link.target) ? path.extname(goal) : ''
        const root = rootOf(goal)
        const short = stem(goal)
        const full = slashes(path.relative(root ?? path.dirname(goal), goal)).replace(/\.(?:md|markdown)$/i, '')
        next = (!link.target.includes('/') && after.wiki(moved(file), short) === goal ? short : full) + extension
      } else {
        const root = link.target.startsWith('/') ? rootOf(file) : null
        if (link.target.startsWith('/') && !root) continue
        const target = root ? path.join(root, link.target) : path.resolve(path.dirname(file), link.target)
        // The link may leave out the extension.
        const real = before.path(file, link.target)
        const written = real && moved(real) !== real && !isMarkdown(target) && isMarkdown(real) && real.startsWith(`${target}.`)
          ? moved(real).slice(0, -path.extname(real).length)
          : moved(target)
        const base = root ?? path.dirname(moved(file))
        if (written === target && base === (root ?? path.dirname(file))) continue
        let href = slashes(path.relative(base, written)) || '.'
        if (root) href = `/${href}`
        else if (link.target.startsWith('./') && !href.startsWith('.')) href = `./${href}`
        if (link.target.endsWith('/')) href += '/'
        if (href === link.target) continue
        next = encodeHref(href, link)
      }
      if (next !== text.slice(link.from, link.to)) edits.push({ from: link.from, to: link.to, next })
    }
    if (edits.length === 0) continue
    let result = ''
    let position = 0
    for (const edit of edits) { result += text.slice(position, edit.from) + edit.next; position = edit.to }
    plan.set(file, { content: result + text.slice(position), links: edits.length })
  }
  return plan
}

module.exports = { maskCode, findLinks, findTags, createResolver, planRename, isMarkdown }
