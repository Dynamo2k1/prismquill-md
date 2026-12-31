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

/** Renders a document for export in a detached, light-themed container, including Mermaid diagrams. */
export async function renderForExport(source: string, path: string, remoteImages: boolean): Promise<string> {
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
    return article.innerHTML
  } finally {
    host.remove()
  }
}
