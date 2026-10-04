import DOMPurify from 'dompurify'
import hljs from 'highlight.js/lib/common'
import MarkdownIt, { type MarkdownIt as MarkdownItInstance, type RendererRule } from 'markdown-it'
import markdownItAnchor from 'markdown-it-anchor'
import markdownItTaskLists from 'markdown-it-task-lists'

function isRelativeAsset(source: string) {
  return !source.startsWith('#') && !source.startsWith('//') && !/^[a-z][a-z0-9+.-]*:/i.test(source)
}

export function renderMarkdown(source: string, currentFile: string): string {
  const markdown: MarkdownItInstance = new MarkdownIt({
    html: false,
    linkify: true,
    typographer: true,
    breaks: false,
    highlight(code: string, language: string): string {
      if (language && hljs.getLanguage(language)) {
        return hljs.highlight(code, { language, ignoreIllegals: true }).value
      }
      return ''
    },
  })
    .use(markdownItAnchor, { slugify: (value: string) => slugify(value) })
    .use(markdownItTaskLists, { enabled: false, label: true, labelAfter: true })

  const defaultImage = markdown.renderer.rules.image
  const renderImage: RendererRule = (tokens, index, options, env, self) => {
    const token = tokens[index]
    const sourceValue = String(token.attrGet('src') ?? '')
    if (isRelativeAsset(sourceValue)) {
      token.attrSet('src', `prismquill://asset/load?from=${encodeURIComponent(currentFile)}&src=${encodeURIComponent(sourceValue)}`)
    } else if (!/^(?:https:|data:)/i.test(sourceValue)) {
      token.attrSet('src', '')
    }
    token.attrSet('loading', 'lazy')
    return defaultImage ? defaultImage(tokens, index, options, env, self) : self.renderToken(tokens, index, options)
  }
  markdown.renderer.rules.image = renderImage

  const defaultFence = markdown.renderer.rules.fence
  const renderFence: RendererRule = (tokens, index, options, env, self) => {
    const language = tokens[index].info.trim().split(/\s+/, 1)[0] || 'text'
    const rendered = defaultFence
      ? defaultFence(tokens, index, options, env, self)
      : self.renderToken(tokens, index, options)
    return `<div class="code-frame"><div class="code-toolbar"><span>${markdown.utils.escapeHtml(language)}</span><button type="button" class="copy-code" aria-label="Copy code block">Copy</button></div>${rendered}</div>`
  }
  markdown.renderer.rules.fence = renderFence

  return DOMPurify.sanitize(markdown.render(source), {
    ADD_ATTR: ['loading'],
    // Allowed schemes, or a scheme-less relative path such as `book/intro.md` (DOMPurify's default shape).
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|data|prismquill):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
  })
}

export function slugify(value: string) {
  return value
    .toLocaleLowerCase()
    .trim()
    .replace(/[^\p{Letter}\p{Number}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
}
