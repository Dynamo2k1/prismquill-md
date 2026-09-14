import { useMemo, useRef, useState } from 'react'
import { Check, Copy, FileText } from 'lucide-react'
import type { MarkdownDocument, ViewMode } from '../types'
import { renderMarkdown } from '../lib/markdown'

type Props = {
  document: MarkdownDocument
  content: string
  mode: ViewMode
  onChange: (content: string) => void
  onNavigate: (href: string) => void
}

function Editor({ content, onChange }: Pick<Props, 'content' | 'onChange'>) {
  const gutter = useRef<HTMLPreElement>(null)
  const lines = Math.max(1, content.split('\n').length)

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Tab') return
    event.preventDefault()
    const target = event.currentTarget
    const start = target.selectionStart
    const end = target.selectionEnd
    const next = `${content.slice(0, start)}  ${content.slice(end)}`
    onChange(next)
    requestAnimationFrame(() => {
      target.selectionStart = target.selectionEnd = start + 2
    })
  }

  return (
    <section className="editor-pane" aria-label="Markdown source editor">
      <pre className="line-numbers" ref={gutter}>{Array.from({ length: lines }, (_, index) => index + 1).join('\n')}</pre>
      <textarea
        value={content}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        onScroll={(event) => { if (gutter.current) gutter.current.scrollTop = event.currentTarget.scrollTop }}
        spellCheck
        aria-label="Markdown source"
      />
    </section>
  )
}

function Preview({ document, content, onNavigate }: Omit<Props, 'mode' | 'onChange'>) {
  const [copied, setCopied] = useState(false)
  const html = useMemo(() => renderMarkdown(content, document.path), [content, document.path])

  async function handleClick(event: React.MouseEvent<HTMLElement>) {
    const target = event.target as HTMLElement
    const copyButton = target.closest<HTMLButtonElement>('.copy-code')
    if (copyButton) {
      const code = copyButton.closest('.code-frame')?.querySelector('code')?.textContent ?? ''
      await navigator.clipboard.writeText(code)
      copyButton.textContent = 'Copied'
      setTimeout(() => { copyButton.textContent = 'Copy' }, 1200)
      return
    }
    const anchor = target.closest<HTMLAnchorElement>('a[href]')
    if (!anchor) return
    event.preventDefault()
    onNavigate(anchor.getAttribute('href') ?? '')
  }

  return (
    <section className="preview-pane" aria-label="Rendered Markdown preview">
      <article className="markdown-body" onClick={handleClick} dangerouslySetInnerHTML={{ __html: html }} />
      <button className={`copy-document ${copied ? 'copied' : ''}`} onClick={async () => {
        await navigator.clipboard.writeText(content)
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      }} title="Copy Markdown source">
        {copied ? <Check size={15} /> : <Copy size={15} />}
      </button>
    </section>
  )
}

export function DocumentPane(props: Props) {
  if (props.mode === 'split') {
    return <main className="document-area split"><Editor content={props.content} onChange={props.onChange} /><Preview document={props.document} content={props.content} onNavigate={props.onNavigate} /></main>
  }
  if (props.mode === 'edit') {
    return <main className="document-area"><Editor content={props.content} onChange={props.onChange} /></main>
  }
  return <main className="document-area"><Preview document={props.document} content={props.content} onNavigate={props.onNavigate} /></main>
}
