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
