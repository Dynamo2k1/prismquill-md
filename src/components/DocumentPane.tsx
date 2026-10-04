import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import type { CursorPosition, Heading, Tab, ViewMode } from '../types'
import { renderMarkdown } from '../lib/markdown'
import { Editor, type EditorHandle } from './Editor'

export type PreviewHandle = {
  scrollToId: (id: string, smooth?: boolean) => void
  scrollToFraction: (fraction: number) => void
}

type PreviewProps = {
  tab: Tab
  onNavigate: (href: string) => void
  onHeadings: (headings: Heading[]) => void
  onActiveHeading: (index: number) => void
}

const Preview = forwardRef<PreviewHandle, PreviewProps>(function Preview({ tab, onNavigate, onHeadings, onActiveHeading }, ref) {
  const pane = useRef<HTMLElement>(null)
  const article = useRef<HTMLElement>(null)
  const headingElements = useRef<HTMLElement[]>([])
  // The heading chosen from the outline stays highlighted until the user scrolls by hand,
  // even when the document is too short to bring it to the top.
  const pinnedHeading = useRef<string | null>(null)
  const [copied, setCopied] = useState(false)
  const html = useMemo(() => renderMarkdown(tab.draft, tab.path), [tab.draft, tab.path])

  function updateActive() {
    const scroller = pane.current
    if (!scroller) return
    const top = scroller.getBoundingClientRect().top + 96
    const pinned = pinnedHeading.current ? headingElements.current.findIndex((element) => element.id === pinnedHeading.current) : -1
    if (pinned >= 0) {
      onActiveHeading(pinned)
      return
    }
    let active = headingElements.current.length > 0 ? 0 : -1
    headingElements.current.forEach((element, index) => {
      if (element.getBoundingClientRect().top <= top) active = index
    })
    onActiveHeading(active)
  }

  useEffect(() => {
    const elements = Array.from(article.current?.querySelectorAll<HTMLElement>('h1[id], h2[id], h3[id], h4[id]') ?? [])
    headingElements.current = elements
    onHeadings(elements.map((element) => ({ level: Number(element.tagName[1]), text: element.textContent ?? '', id: element.id })))
    updateActive()
    // Callbacks are stable setters from the parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html])

  useEffect(() => {
    pinnedHeading.current = null
    pane.current?.scrollTo({ top: 0 })
  }, [tab.path])

  useImperativeHandle(ref, () => ({
    scrollToId(id, smooth = true) {
      const target = article.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`)
      pinnedHeading.current = target ? id : null
      target?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' })
    },
    scrollToFraction(fraction) {
      const scroller = pane.current
      if (!scroller) return
      scroller.scrollTop = fraction * (scroller.scrollHeight - scroller.clientHeight)
    },
  }), [])

  async function handleClick(event: React.MouseEvent<HTMLElement>) {
    const target = event.target as HTMLElement
    const copyButton = target.closest<HTMLButtonElement>('.copy-code')
    if (copyButton) {
      const code = copyButton.closest('.code-frame')?.querySelector('code')?.textContent ?? ''
      await navigator.clipboard.writeText(code)
      copyButton.textContent = 'Copied'
      copyButton.classList.add('copied')
      setTimeout(() => { copyButton.textContent = 'Copy'; copyButton.classList.remove('copied') }, 1200)
      return
    }
    const anchor = target.closest<HTMLAnchorElement>('a[href]')
    if (!anchor) return
    event.preventDefault()
    onNavigate(anchor.getAttribute('href') ?? '')
  }

  return (
    <section
      className="preview-pane"
      aria-label="Rendered Markdown preview"
      ref={pane}
      onScroll={updateActive}
      onWheel={() => { pinnedHeading.current = null }}
      onPointerDown={() => { pinnedHeading.current = null }}
      onKeyDown={() => { pinnedHeading.current = null }}
    >
      <article className="markdown-body" ref={article} onClick={handleClick} dangerouslySetInnerHTML={{ __html: html }} />
      <button className={`copy-document ${copied ? 'copied' : ''}`} onClick={async () => {
        await navigator.clipboard.writeText(tab.draft)
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      }} title="Copy Markdown source" aria-label="Copy Markdown source">
        {copied ? <Check size={15} /> : <Copy size={15} />}
      </button>
    </section>
  )
})

type Props = {
  tab: Tab
  mode: ViewMode
  livePaths: string[]
  editorRef: React.Ref<EditorHandle>
  previewRef: React.RefObject<PreviewHandle | null>
  onChange: (path: string, content: string) => void
  onCursor: (position: CursorPosition) => void
  onNavigate: (href: string) => void
  onHeadings: (headings: Heading[]) => void
  onActiveHeading: (index: number) => void
}

export function DocumentPane({ tab, mode, livePaths, editorRef, previewRef, onChange, onCursor, onNavigate, onHeadings, onActiveHeading }: Props) {
  return (
    <div className={`document-area ${mode}`}>
      {/* The editor stays mounted in preview mode so per-tab undo history survives mode switches. */}
      <Editor
        ref={editorRef}
        path={tab.path}
        value={tab.draft}
        livePaths={livePaths}
        onChange={onChange}
        onCursor={onCursor}
        onScrollFraction={mode === 'split' ? (fraction) => previewRef.current?.scrollToFraction(fraction) : undefined}
      />
      {mode !== 'edit' && <Preview ref={previewRef} tab={tab} onNavigate={onNavigate} onHeadings={onHeadings} onActiveHeading={onActiveHeading} />}
    </div>
  )
}
