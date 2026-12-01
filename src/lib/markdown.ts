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

type RenderEnv = { currentFile: string }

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

  markdown.renderer.rules.blockquote_open = (tokens, index, options, _env, self) => {
    const token = tokens[index]
    if (!token.meta?.callout) return self.renderToken(tokens, index, options)
    const line = token.attrGet('data-line')
    return `<div class="callout callout-${token.meta.callout}"${line ? ` data-line="${line}"` : ''}><p class="callout-title">${markdown.utils.escapeHtml(String(token.meta.title))}</p>\n`
  }
  markdown.renderer.rules.blockquote_close = (tokens, index, options, _env, self) => tokens[index].meta?.callout ? '</div>\n' : self.renderToken(tokens, index, options)
}

function createRenderer() {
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
    .use(markdownItAnchor, {
      slugify: (value: string) => slugify(value),
      permalink: markdownItAnchor.permalink.linkInsideHeader({ symbol: '#', placement: 'after', class: 'heading-anchor', ariaHidden: true }),
    })
    // label: true duplicates item text that contains inline markup (a bug in markdown-it-task-lists).
    .use(markdownItTaskLists, { enabled: true })
    .use(markdownItFootnote)
    .use(markdownItEmoji)
    // The plugin bundles its own older KaTeX typings; the runtime API is the same.
    .use(markdownItKatex, { katex: katex as unknown as NonNullable<Parameters<typeof markdownItKatex>[1]>['katex'], throwOnError: false, enableFencedBlocks: true })
    .use(callouts)
    .use(sourceLines)

  const defaultImage = markdown.renderer.rules.image
  const renderImage: RendererRule = (tokens, index, options, env, self) => {
    const { currentFile } = env as RenderEnv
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
    return `<div class="code-frame"${lineAttr}><div class="code-toolbar"><span>${markdown.utils.escapeHtml(language)}</span><button type="button" class="copy-code" aria-label="Copy code block">Copy</button></div>${rendered}</div>`
  }
  markdown.renderer.rules.fence = renderFence

  return markdown
}

let renderer: MarkdownItInstance | null = null

function frontMatterCard(entries: Array<[string, string]>, escape: (value: string) => string) {
  if (entries.length === 0) return ''
  const rows = entries.map(([key, value]) => `<div><dt>${escape(key)}</dt><dd>${escape(value) || '—'}</dd></div>`).join('')
  return `<dl class="front-matter" data-line="1">${rows}</dl>`
}

export function renderMarkdown(source: string, currentFile: string): string {
  renderer ??= createRenderer()
  const frontMatter = parseFrontMatter(source)
  const body = frontMatter ? frontMatter.body : source
  const html = frontMatterCard(frontMatter?.entries ?? [], renderer.utils.escapeHtml) + renderer.render(body, { currentFile } satisfies RenderEnv)

  return DOMPurify.sanitize(html, {
    ADD_ATTR: ['loading', 'data-line'],
    // Allowed schemes, or a scheme-less relative path such as `book/intro.md` (DOMPurify's default shape).
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|data|prismquill):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
  })
}

/** Toggles the GitHub task checkbox on a 1-based source line; returns null when the line has none. */
export function toggleTaskAtLine(source: string, line: number): string | null {
  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  const lines = source.split(/\r?\n/)
  const target = lines[line - 1]
  if (target === undefined) return null
  const match = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\])/.exec(target)
  if (!match) return null
  lines[line - 1] = `${match[1]}${match[2] === ' ' ? 'x' : ' '}${match[3]}${target.slice(match[0].length)}`
  return lines.join(newline)
}

export function slugify(value: string) {
  return value
    .toLocaleLowerCase()
    .trim()
    .replace(/[^\p{Letter}\p{Number}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
}
