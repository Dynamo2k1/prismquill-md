import { renderMarkdown } from './markdown'
import { renderMermaidBlocks } from './mermaid'

/** Collects the app's stylesheet rules, with url()s made absolute so the main process can inline fonts. */
export function collectCss(): string {
  const rules: string[] = []
  for (const sheet of Array.from(document.styleSheets)) {
    let cssRules: CSSRuleList
    try { cssRules = sheet.cssRules } catch { continue }
    const base = sheet.href ?? document.baseURI
    for (const rule of Array.from(cssRules)) {
      let text = rule.cssText
      if (rule instanceof CSSFontFaceRule) {
        // Keep only woff2 sources; every target browser supports them and it halves the payload.
        text = text.replace(/url\((["']?)([^"')]+)\1\)\s*format\((["'])woff\3\)\s*,?/g, '')
      }
      rules.push(text.replace(/url\((["']?)([^"')]+)\1\)/g, (whole, _quote, url: string) => {
        if (/^(?:data|https?|file):/i.test(url) || url.startsWith('#')) return whole
        try { return `url("${new URL(url, base).href}")` } catch { return whole }
      }))
    }
  }
  return rules.join('\n')
}

/** Draws a diagram as a picture, twice as large as shown so that it prints sharply. */
async function drawDiagram(svg: SVGSVGElement) {
  const box = svg.viewBox.baseVal
  const width = Math.max(1, box?.width || svg.clientWidth || 600)
  const height = Math.max(1, box?.height || svg.clientHeight || 400)
  const copy = svg.cloneNode(true) as SVGSVGElement
  copy.setAttribute('width', String(width))
  copy.setAttribute('height', String(height))
  const picture = new Image()
  picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`
  await picture.decode()
  const scale = Math.min(2, 8000 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')!
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(picture, 0, 0, canvas.width, canvas.height)
  const result = document.createElement('img')
  result.src = canvas.toDataURL('image/png')
  result.alt = 'Diagram'
  // Text on a page is about 620 pixels wide.
  result.width = Math.round(Math.min(width, 620))
  return result
}

/** Leaves only what a Word document can hold: real formulas, pictures instead of drawings, no buttons. */
async function simplifyForWord(article: HTMLElement) {
  for (const element of article.querySelectorAll('.heading-anchor, .code-toolbar, .katex-html, annotation')) element.remove()
  for (const formula of article.querySelectorAll('.katex')) {
    const math = formula.querySelector('math')
    if (!math) continue
    const display = formula.closest('.katex-display')
    if (display) math.setAttribute('display', 'block')
    ;(display ?? formula).replaceWith(math)
  }
  for (const box of article.querySelectorAll('input[type="checkbox"]')) box.replaceWith(box.hasAttribute('checked') ? '☑ ' : '☐ ')
  for (const callout of article.querySelectorAll('.callout')) {
    const quote = document.createElement('blockquote')
    const title = callout.querySelector(':scope > .callout-title')
    if (title) {
      const strong = document.createElement('strong')
      strong.textContent = title.textContent?.trim() ?? ''
      title.replaceChildren(strong)
    }
    quote.append(...callout.childNodes)
    callout.replaceWith(quote)
  }
  for (const svg of article.querySelectorAll<SVGSVGElement>('.mermaid-block svg')) {
    try { svg.closest('.mermaid-block')!.replaceChildren(await drawDiagram(svg)) } catch { /* The text of the diagram then stays. */ }
  }
  // Word export cannot load pictures from the internet, so a link takes their place.
  for (const image of article.querySelectorAll<HTMLImageElement>('img[src^="http"]')) {
    const link = document.createElement('a')
    link.href = image.src
    link.textContent = image.alt || image.src
    image.replaceWith(link)
  }
}

/** Renders a document for export in a detached, light-themed container, including Mermaid diagrams. */
export async function renderForExport(source: string, path: string, remoteImages: boolean, forWord = false): Promise<string> {
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = 'position:fixed;left:-20000px;top:0;width:900px;visibility:hidden;pointer-events:none'
  const article = document.createElement('article')
  article.className = 'markdown-body'
  article.innerHTML = renderMarkdown(source, path, { remoteImages })
  host.append(article)
  document.body.append(host)
  try {
    await renderMermaidBlocks(article, false, remoteImages, () => false)
    if (forWord) await simplifyForWord(article)
    return article.innerHTML
  } finally {
    host.remove()
  }
}
