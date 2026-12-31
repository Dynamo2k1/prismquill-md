import morphdom from 'morphdom'

/**
 * Updates the rendered document in place. Replacing everything would drop the selection, reload images,
 * redraw diagrams and make long documents slow to type in.
 */
export function patchPreview(article: HTMLElement, html: string) {
  const next = document.createElement('article')
  next.innerHTML = html
  morphdom(article, next, {
    childrenOnly: true,
    onBeforeElUpdated(from, to) {
      if (from.isEqualNode(to)) return false
      if (from.classList.contains('mermaid-block') && to.classList.contains('mermaid-block')) {
        // Keep showing the current diagram; the diagram renderer replaces it when its code changed.
        const code = to.querySelector('.mermaid-src')?.textContent ?? ''
        const line = to.getAttribute('data-line')
        if (line) from.setAttribute('data-line', line)
        if (from.dataset.code !== code) {
          from.dataset.code = code
          delete from.dataset.rendered
        }
        return false
      }
      return true
    },
  })
}
