import type { MarkdownIt } from 'markdown-it'

const COMMENTS: Array<[string, string]> = [['<!--', '-->'], ['%%', '%%']]

/** Hides HTML comments and Obsidian's %%comments%% instead of showing them as text. */
export function hiddenComments(markdown: MarkdownIt) {
  markdown.inline.ruler.before('emphasis', 'comment', (state, silent) => {
    for (const [open, close] of COMMENTS) {
      if (!state.src.startsWith(open, state.pos)) continue
      const end = state.src.indexOf(close, state.pos + open.length)
      if (end < 0 || end + close.length > state.posMax) return false
      if (!silent) state.pending += ''
      state.pos = end + close.length
      return true
    }
    return false
  })

  // Comments that fill whole lines may contain blank lines, which end a paragraph.
  markdown.block.ruler.before('fence', 'comment', (state, startLine, endLine, silent) => {
    if (state.sCount[startLine] - state.blkIndent >= 4) return false
    const first = state.src.slice(state.bMarks[startLine] + state.tShift[startLine], state.eMarks[startLine])
    const pair = COMMENTS.find(([open]) => first.startsWith(open))
    if (!pair) return false
    const [open, close] = pair
    for (let line = startLine; line < endLine; line += 1) {
      const text = line === startLine ? first.slice(open.length) : state.src.slice(state.bMarks[line], state.eMarks[line])
      const end = text.indexOf(close)
      if (end < 0) continue
      if (text.slice(end + close.length).trim()) return false
      if (!silent) state.line = line + 1
      return true
    }
    return false
  }, { alt: ['paragraph', 'blockquote', 'list'] })
}

/** ==Highlighted text==, as in Obsidian and Typora. */
export function highlights(markdown: MarkdownIt) {
  markdown.inline.ruler.before('emphasis', 'highlight', (state, silent) => {
    const { src, pos, posMax } = state
    if (!src.startsWith('==', pos) || /[\s=]/.test(src[pos + 2] ?? ' ')) return false
    let end = src.indexOf('==', pos + 3)
    while (end >= 0 && /\s/.test(src[end - 1])) end = src.indexOf('==', end + 1)
    if (end < 0 || end + 2 > posMax || src[end + 2] === '=') return false
    if (!silent) {
      state.push('mark_open', 'mark', 1)
      state.pos = pos + 2
      state.posMax = end
      state.md.inline.tokenize(state)
      state.push('mark_close', 'mark', -1)
    }
    state.pos = end + 2
    state.posMax = posMax
    return true
  })
}

const IMAGE = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i

/** [[Note]], [[Note#Heading|shown text]] and ![[picture.png|300]], as in Obsidian. */
export function wikiLinks(markdown: MarkdownIt) {
  markdown.inline.ruler.before('link', 'wikilink', (state, silent) => {
    const embed = state.src[state.pos] === '!'
    const start = state.pos + (embed ? 1 : 0)
    if (!state.src.startsWith('[[', start)) return false
    const match = /^\[\[([^[\]\n|]{1,400})(?:\|([^[\]\n]{0,400}))?\]\](?!\()/.exec(state.src.slice(start, Math.min(state.posMax, start + 810)))
    if (!match || state.linkLevel > 0) return false
    const target = match[1].replace(/\\$/, '').trim()
    if (!target) return false
    if (!silent) {
      if (embed && IMAGE.test(target)) {
        const token = state.push('image', 'img', 0)
        const label = match[2] ? `${target}|${match[2]}` : target
        token.attrs = [['src', encodeURI(target)], ['alt', '']]
        token.content = label
        const text = new state.Token('text', '', 0)
        text.content = label
        token.children = [text]
      } else {
        const [note, ...heading] = target.split('#')
        const open = state.push('link_open', 'a', 1)
        // The address also works in exported files that sit next to each other.
        open.attrs = [['href', `${note ? `${encodeURI(note.replace(/\.(?:md|markdown)$/i, ''))}.md` : ''}${heading.length ? `#${encodeURIComponent(heading.join('#'))}` : ''}`], ['class', 'wikilink'], ['data-wiki', target]]
        state.push('text', '', 0).content = match[2]?.trim() || (note ? target.replaceAll('#', ' › ') : heading.join(' › '))
        state.push('link_close', 'a', -1)
      }
    }
    state.pos = start + match[0].length
    return true
  })
}

/** #tags, which open a search for the tag. Numbers such as #12 stay text. */
export function tags(markdown: MarkdownIt) {
  markdown.inline.ruler.before('emphasis', 'tag', (state, silent) => {
    if (state.src[state.pos] !== '#' || state.linkLevel > 0 || (state.pos > 0 && !/[\s(]/.test(state.src[state.pos - 1]))) return false
    const match = /^#([\p{L}\p{N}_][\p{L}\p{M}\p{N}_/-]{0,100})/u.exec(state.src.slice(state.pos, Math.min(state.posMax, state.pos + 120)))
    const tag = match?.[1].replace(/[/-]+$/, '')
    if (!tag || !/[^\d/_-]/.test(tag)) return false
    if (!silent) {
      state.push('link_open', 'a', 1).attrs = [['href', '#'], ['class', 'tag'], ['data-tag', tag]]
      state.push('text', '', 0).content = `#${tag}`
      state.push('link_close', 'a', -1)
    }
    state.pos += tag.length + 1
    return true
  })
}
