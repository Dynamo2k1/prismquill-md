import DOMPurify from 'dompurify'
import hljs from 'highlight.js/lib/common'
import MarkdownIt, { type MarkdownIt as MarkdownItInstance, type RendererRule } from 'markdown-it'
import markdownItAnchor from 'markdown-it-anchor'
import markdownItTaskLists from 'markdown-it-task-lists'
import markdownItFootnote from 'markdown-it-footnote'
import { full as markdownItEmoji } from 'markdown-it-emoji'
import markdownItKatexModule from '@vscode/markdown-it-katex'
import katex from 'katex'
import { parseFrontMatter } from './frontMatter'
import { hiddenComments, highlights, tags, wikiLinks } from './markdownSyntax'

type RenderEnv = { currentFile: string; remoteImages: boolean }

export type RenderOptions = {
  /** Remote images tell their server that the document was opened, so they stay off until allowed. */
  remoteImages?: boolean
}

// The KaTeX plugin is CommonJS with `exports.default`; bundlers disagree on whether the default import
// is the function or the module object, so accept both.
type KatexPlugin = typeof markdownItKatexModule
const markdownItKatex: KatexPlugin = (markdownItKatexModule as unknown as { default?: KatexPlugin }).default ?? markdownItKatexModule
type Token = ReturnType<MarkdownItInstance['parse']>[number]

export const CALLOUT_TYPES = ['note', 'tip', 'important', 'warning', 'caution'] as const
const CALLOUT_PATTERN = /^\[!(note|tip|important|warning|caution|info|danger|success|question|bug|example|quote|abstract|todo)\][+-]?[ \t]*(.*)$/i
const CALLOUT_ALIASES: Record<string, (typeof CALLOUT_TYPES)[number]> = {
  info: 'note', todo: 'note', abstract: 'note', quote: 'note', example: 'tip', success: 'tip', question: 'important',
  danger: 'caution', bug: 'caution',
}

function isRelativeAsset(source: string) {
  return !source.startsWith('#') && !source.startsWith('//') && !/^[a-z][a-z0-9+.-]*:/i.test(source)
}

/** Marks block tokens with the 1-based source line they start on, for scroll sync and task toggling. */
function sourceLines(markdown: MarkdownItInstance) {
  markdown.core.ruler.push('source_lines', (state) => {
    for (const token of state.tokens) {
      if (token.map && (token.nesting === 1 || token.type === 'fence' || token.type === 'code_block' || token.type === 'hr' || token.type === 'math_block')) {
        token.attrSet('data-line', String(token.map[0] + 1))
      }
    }
  })
}

/** GitHub / Obsidian style callouts: `> [!NOTE] Optional title`. */
function callouts(markdown: MarkdownItInstance) {
  markdown.core.ruler.after('block', 'callouts', (state) => {
    const tokens = state.tokens
    const stack: Token[] = []
    for (let index = 0; index < tokens.length; index += 1) {
      const token = tokens[index]
      if (token.type === 'blockquote_open') {
        stack.push(token)
        const paragraph = tokens[index + 1]
        const inline = tokens[index + 2]
        if (paragraph?.type !== 'paragraph_open' || inline?.type !== 'inline') continue
        const [firstLine, ...rest] = inline.content.split('\n')
        const match = CALLOUT_PATTERN.exec(firstLine)
        if (!match) continue
        const kind = match[1].toLowerCase()
        token.meta = { callout: CALLOUT_ALIASES[kind] ?? kind, title: match[2].trim() || kind[0].toUpperCase() + kind.slice(1) }
        inline.content = rest.join('\n')
        if (!inline.content.trim()) {
          paragraph.hidden = true
          tokens[index + 3].hidden = true
        }
      } else if (token.type === 'blockquote_close') {
        const open = stack.pop()
        if (open?.meta?.callout) token.meta = { callout: open.meta.callout }
      }
    }
  })

  markdown.renderer.rules.blockquote_open = (tokens, index, options, env, self) => {
    const token = tokens[index]
    if (!token.meta?.callout) return self.renderToken(tokens, index, options)
    const line = token.attrGet('data-line')
    return `<div class="callout callout-${token.meta.callout}"${line ? ` data-line="${line}"` : ''}><p class="callout-title">${markdown.renderInline(String(token.meta.title), env)}</p>\n`
  }
  markdown.renderer.rules.blockquote_close = (tokens, index, options, _env, self) => tokens[index].meta?.callout ? '</div>\n' : self.renderToken(tokens, index, options)
}

const highlightCache = new Map<string, string>()
const mathCache = new Map<string, string>()

/** Code and math rarely change between two keystrokes, but cost most of the rendering time. */
function cached(cache: Map<string, string>, key: string, create: () => string) {
  const known = cache.get(key)
  if (known !== undefined) return known
  const value = create()
  if (cache.size >= 1000) cache.clear()
  cache.set(key, value)
  return value
}

const cachedKatex = {
  ...katex,
  renderToString: (source: string, options?: Parameters<typeof katex.renderToString>[1]) =>
    cached(mathCache, `${options?.displayMode ? 'block' : 'inline'}\n${source}`, () => katex.renderToString(source, options)),
}

function createRenderer() {
  const markdown: MarkdownItInstance = new MarkdownIt({
    html: false,
    linkify: true,
    typographer: true,
    breaks: false,
    highlight(code: string, language: string): string {
      if (language && hljs.getLanguage(language)) {
        return cached(highlightCache, `${language}\n${code}`, () => hljs.highlight(code, { language, ignoreIllegals: true }).value)
      }
      return ''
    },
  })
    .use(markdownItAnchor, {
      slugify: (value: string) => slugify(value),
      permalink: markdownItAnchor.permalink.linkInsideHeader({ symbol: '#', placement: 'after', class: 'heading-anchor', ariaHidden: true }),
    })
    // label: true duplicates item text that contains inline markup (a bug in markdown-it-task-lists).
    .use(markdownItTaskLists, { enabled: true })
    .use(markdownItFootnote)
    .use(markdownItEmoji)
    // The plugin bundles its own older KaTeX typings; the runtime API is the same.
    .use(markdownItKatex, { katex: cachedKatex as unknown as NonNullable<Parameters<typeof markdownItKatex>[1]>['katex'], throwOnError: false, enableFencedBlocks: true })
    .use(hiddenComments)
    .use(highlights)
    .use(wikiLinks)
    .use(tags)
    .use(callouts)
    .use(sourceLines)

  const defaultImage = markdown.renderer.rules.image
  const renderImage: RendererRule = (tokens, index, options, env, self) => {
    const { currentFile, remoteImages } = env as RenderEnv
    const token = tokens[index]
    const sourceValue = String(token.attrGet('src') ?? '')
    applyImageSize(token)
    if (isRelativeAsset(sourceValue)) {
      token.attrSet('src', `prismquill://asset/load?from=${encodeURIComponent(currentFile)}&src=${encodeURIComponent(sourceValue)}`)
    } else if (/^https:/i.test(sourceValue) && !remoteImages) {
      const label = self.renderInlineAsText(token.children ?? [], options, env) || 'Image'
      return `<span class="remote-image" data-remote-image="${markdown.utils.escapeHtml(sourceValue)}" title="${markdown.utils.escapeHtml(sourceValue)}">${markdown.utils.escapeHtml(label)}</span>`
    } else if (!/^(?:https:|data:)/i.test(sourceValue)) {
      token.attrSet('src', '')
    }
    token.attrSet('loading', 'lazy')
    return defaultImage ? defaultImage(tokens, index, options, env, self) : self.renderToken(tokens, index, options)
  }
  markdown.renderer.rules.image = renderImage

  const defaultFence = markdown.renderer.rules.fence
  const renderFence: RendererRule = (tokens, index, options, env, self) => {
    const token = tokens[index]
    const language = token.info.trim().split(/\s+/, 1)[0] || 'text'
    const line = token.attrGet('data-line')
    const lineAttr = line ? ` data-line="${line}"` : ''
    if (language.toLowerCase() === 'math') {
      return defaultFence ? defaultFence(tokens, index, options, env, self) : self.renderToken(tokens, index, options)
    }
    if (language.toLowerCase() === 'mermaid') {
      return `<div class="mermaid-block"${lineAttr}><pre class="mermaid-src">${markdown.utils.escapeHtml(token.content)}</pre></div>`
    }
    token.attrs = (token.attrs ?? []).filter(([name]) => name !== 'data-line')
    const rendered = defaultFence
      ? defaultFence(tokens, index, options, env, self)
      : self.renderToken(tokens, index, options)
    return `<div class="code-frame"${lineAttr}><div class="code-toolbar"><span>${markdown.utils.escapeHtml(language)}</span><button type="button" class="copy-code" aria-label="Copy code block">Copy</button></div>${rendered.replace(/^<pre/, '<pre tabindex="0"')}</div>`
  }
  markdown.renderer.rules.fence = renderFence
  // Wide code scrolls sideways, which must also work from the keyboard.
  const defaultCode = markdown.renderer.rules.code_block
  if (defaultCode) markdown.renderer.rules.code_block = (...args) => defaultCode(...args).replace(/^<pre/, '<pre tabindex="0"')

  return markdown
}

/** Obsidian's image sizes: `![Alt|300](map.png)` or `![Alt|300x200](map.png)`. */
function applyImageSize(token: Token) {
  const last = token.children?.at(-1)
  const match = last?.type === 'text' ? /^(.*?)\|?(\d{1,4})(?:x(\d{1,4}))?$/.exec(last.content) : null
  if (!last || !match || !(last.content.includes('|') || token.content === last.content && /\|/.test(token.content))) return
  last.content = match[1]
  token.attrSet('width', match[2])
  if (match[3]) token.attrSet('height', match[3])
}

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.classList?.contains('task-list-item-checkbox')) node.setAttribute('aria-label', 'Task done')
  // Repeats the heading for a mouse only; screen readers list the headings themselves.
  if (node.classList?.contains('heading-anchor')) node.setAttribute('tabindex', '-1')
})

let renderer: MarkdownItInstance | null = null

function frontMatterCard(entries: Array<[string, string]>, escape: (value: string) => string) {
  if (entries.length === 0) return ''
  const rows = entries.map(([key, value]) => `<div><dt>${escape(key)}</dt><dd>${escape(value) || '—'}</dd></div>`).join('')
  return `<dl class="front-matter" data-line="1">${rows}</dl>`
}

export function renderMarkdown(source: string, currentFile: string, { remoteImages = false }: RenderOptions = {}): string {
  renderer ??= createRenderer()
  const frontMatter = parseFrontMatter(source)
  const body = frontMatter ? frontMatter.body : source
  const html = frontMatterCard(frontMatter?.entries ?? [], renderer.utils.escapeHtml) + renderer.render(body, { currentFile, remoteImages } satisfies RenderEnv)

  return DOMPurify.sanitize(html, {
    ADD_ATTR: ['loading', 'data-line', 'data-remote-image'],
    // The default drops ids that match document properties, so headings such as "Links" or "Title" could
    // not be linked. Raw HTML is off and ids come only from headings and footnotes, where that is harmless.
    SANITIZE_DOM: false,
    // Allowed schemes, or a scheme-less relative path such as `book/intro.md` (DOMPurify's default shape).
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|data|prismquill):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
  })
}

/** Toggles the GitHub task checkbox on a 1-based source line; returns null when the line has none. */
export function toggleTaskAtLine(source: string, line: number): string | null {
  let start = 0
  for (let current = 1; current < line; current += 1) {
    const next = source.indexOf('\n', start)
    if (next < 0) return null
    start = next + 1
  }
  const end = source.indexOf('\n', start)
  const match = /^(\s*(?:(?:>|[-*+]|\d+[.)])\s*)*?(?:[-*+]|\d+[.)])\s+\[)([ xX])\]/.exec(source.slice(start, end < 0 ? undefined : end))
  if (!match) return null
  const box = start + match[1].length
  return `${source.slice(0, box)}${match[2] === ' ' ? 'x' : ' '}${source.slice(box + 1)}`
}

/** GitHub's heading anchors, so links written for GitHub work here and the other way round. */
export function slugify(value: string) {
  return value.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replace(/ /g, '-') || 'section'
}
