const LIMIT = 2000
const BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, pre, td, th, dt, dd, blockquote, div'

/** Finds text in rendered content, also where a match runs across bold, links or code. */
export function findRanges(root: HTMLElement, query: string): Range[] {
  const needle = query.toLocaleLowerCase()
  if (!needle.trim()) return []
  const nodes: Array<{ node: Text; start: number }> = []
  let text = ''
  let block: Element | null = null
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, (node) => {
    const parent = node.parentElement
    return parent?.closest('.katex-mathml, .code-toolbar, .heading-anchor, style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  })
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    const owner = node.parentElement?.closest(BLOCKS) ?? root
    // Matches never run from one paragraph into the next.
    if (block && owner !== block) text += '\n'
    block = owner
    nodes.push({ node, start: text.length })
    text += node.data
  }
  const haystack = text.toLocaleLowerCase()
  // A few characters change length in lower case, which would shift every position after them.
  if (haystack.length !== text.length) return []

  const locate = (offset: number, end: boolean): [Text, number] => {
    let low = 0
    let high = nodes.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (end ? nodes[middle].start < offset : nodes[middle].start <= offset) low = middle
      else high = middle - 1
    }
    return [nodes[low].node, Math.min(offset - nodes[low].start, nodes[low].node.length)]
  }
  const ranges: Range[] = []
  for (let at = haystack.indexOf(needle); at >= 0 && ranges.length < LIMIT; at = haystack.indexOf(needle, at + needle.length)) {
    const range = document.createRange()
    range.setStart(...locate(at, false))
    range.setEnd(...locate(at + needle.length, true))
    ranges.push(range)
  }
  return ranges
}
