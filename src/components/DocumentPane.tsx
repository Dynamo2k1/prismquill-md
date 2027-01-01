import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { Check, Copy, ImageOff } from 'lucide-react'
import type { CursorPosition, Heading, Tab, ViewMode } from '../types'
import { toggleTaskAtLine } from '../lib/markdown'
import { patchPreview } from '../lib/patchPreview'
import { useRenderedMarkdown } from '../hooks/useRenderedMarkdown'
import { FindBar } from './FindBar'
import { renderMermaidBlocks } from '../lib/mermaid'
import { markChanges } from '../lib/changes'
import { noteName } from '../lib/noteCompletion'
import type { LibraryFile } from '../lib/tree'
import { permitRemoteImages } from '../lib/remoteImages'
import { Editor, type EditorHandle } from './Editor'
import { FormatBar } from './FormatBar'

export type PreviewHandle = {
  scrollToId: (id: string, smooth?: boolean) => void
  /** Scrolls so the given (fractional, 1-based) source line sits at the top of the preview. */
  scrollToLine: (line: number, smooth?: boolean) => void
  find: () => void
}

type PreviewProps = {
  tab: Tab
  dark: boolean
  onNavigate: (href: string) => void
  onHeadings: (headings: Heading[]) => void
  onActiveHeading: (index: number) => void
  onToggleTask: (line: number) => void
  onScrollLine?: (line: number) => void
  onCopied: (text: string) => void
  /** Scroll offsets by path; owned by the parent because the preview unmounts in edit mode. */
  positions: Map<string, number>
  remoteImages: boolean
  onAllowRemoteImages: (always: boolean) => void
  /** Lower-case names of all notes, to tell links that lead nowhere. */
  noteNames: ReadonlySet<string>
}

type Anchor = { line: number; top: number }

function headingText(element: HTMLElement) {
  const clone = element.cloneNode(true) as HTMLElement
  clone.querySelectorAll('.heading-anchor, .katex-mathml, .footnote-ref').forEach((anchor) => anchor.remove())
  return clone.textContent?.trim() ?? ''
}

const Preview = forwardRef<PreviewHandle, PreviewProps>(function Preview({ tab, dark, onNavigate, onHeadings, onActiveHeading, onToggleTask, onScrollLine, onCopied, positions, remoteImages, onAllowRemoteImages, noteNames }, ref) {
  const pane = useRef<HTMLElement>(null)
  const article = useRef<HTMLElement>(null)
  const headingElements = useRef<HTMLElement[]>([])
  const anchors = useRef<Anchor[] | null>(null)
  // The heading chosen from the outline stays highlighted until the user scrolls by hand,
  // even when the document is too short to bring it to the top.
  const pinnedHeading = useRef<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [findKey, setFindKey] = useState(0)
  // Images appear only after the main process allowed them for this document, and the permission ends with it.
  const [permitted, setPermitted] = useState<string | null>(null)
  const [diagramImages, setDiagramImages] = useState(0)
  useLayoutEffect(() => {
    let current = true
    void permitRemoteImages(remoteImages).then(() => { if (current) setPermitted(remoteImages ? tab.path : null) }, () => undefined)
    return () => { current = false; void permitRemoteImages(false).catch(() => undefined) }
  }, [remoteImages, tab.path])
  const showImages = remoteImages && permitted === tab.path
  const { html, upToDate } = useRenderedMarkdown(tab.draft, tab.path, showImages)
  const shownPath = useRef<string | null>(null)

  useLayoutEffect(() => {
    if (!article.current) return
    if (shownPath.current === tab.path) patchPreview(article.current, html)
    else article.current.innerHTML = html
    shownPath.current = tab.path
  }, [html, tab.path])

  useLayoutEffect(() => {
    for (const link of article.current?.querySelectorAll<HTMLElement>('.wikilink') ?? []) {
      const name = link.dataset.wiki?.split('#', 1)[0].split('/').pop()?.trim() ?? ''
      const missing = name !== '' && !noteNames.has(noteName(name).toLowerCase())
      link.classList.toggle('missing', missing)
      if (missing) link.title = 'This note does not exist yet. Click to create it.'
      else link.removeAttribute('title')
    }
  }, [html, noteNames, tab.path])

  const changedLines = tab.changes?.lines
  useLayoutEffect(() => {
    if (article.current) markChanges(article.current, upToDate ? changedLines ?? [] : [])
  }, [changedLines, html, tab.path, upToDate])

  /** Source-line anchors with their offsets inside the scroller, measured lazily and dropped on layout change. */
  function lineAnchors(): Anchor[] {
    if (anchors.current) return anchors.current
    const scroller = pane.current
    if (!scroller || !article.current) return []
    const base = scroller.getBoundingClientRect().top - scroller.scrollTop
    const list: Anchor[] = [{ line: 1, top: 0 }]
    for (const element of article.current.querySelectorAll<HTMLElement>('[data-line]')) {
      const line = Number(element.dataset.line)
      const top = element.getBoundingClientRect().top - base
      const last = list[list.length - 1]
      if (!Number.isFinite(line) || line <= last.line || top < last.top) continue
      list.push({ line, top })
    }
    anchors.current = list
    return list
  }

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
    anchors.current = null
    const elements = Array.from(article.current?.querySelectorAll<HTMLElement>('h1[id], h2[id], h3[id], h4[id]') ?? [])
    headingElements.current = elements
    onHeadings(elements.map((element) => ({ level: Number(element.tagName[1]), text: headingText(element), id: element.id })))
    updateActive()
    // Callbacks are stable setters from the parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html])

  useEffect(() => {
    const root = article.current
    if (!root) return
    let cancelled = false
    void renderMermaidBlocks(root, dark, showImages, () => cancelled).then((blocked) => {
      anchors.current = null
      if (!cancelled) setDiagramImages(blocked)
    })
    return () => { cancelled = true }
  }, [html, dark, showImages])

  useEffect(() => {
    const root = article.current
    if (!root) return
    // Images and diagrams change the layout after the first paint; re-measure lazily.
    const observer = new ResizeObserver(() => { anchors.current = null })
    observer.observe(root)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    pinnedHeading.current = null
    pane.current?.scrollTo({ top: positions.get(tab.path) ?? 0 })
  }, [positions, tab.path])

  useImperativeHandle(ref, () => ({
    scrollToId(id, smooth = true) {
      const target = article.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`)
      pinnedHeading.current = target ? id : null
      target?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' })
    },
    scrollToLine(line, smooth = false) {
      const scroller = pane.current
      if (!scroller) return
      const list = lineAnchors()
      let index = 0
      while (index + 1 < list.length && list[index + 1].line <= line) index += 1
      const current = list[index]
      const next = list[index + 1]
      const end = next ?? { line: current.line + 1, top: scroller.scrollHeight }
      const fraction = end.line > current.line ? Math.min(1, (line - current.line) / (end.line - current.line)) : 0
      const top = current.top + fraction * (end.top - current.top) - 16
      scroller.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' })
    },
    find() { setFindKey((current) => current + 1) },
    // lineAnchors only reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [])

  function reportLine() {
    const scroller = pane.current
    if (!scroller || !onScrollLine) return
    const list = lineAnchors()
    const position = scroller.scrollTop + 16
    let index = 0
    while (index + 1 < list.length && list[index + 1].top <= position) index += 1
    const current = list[index]
    const next = list[index + 1]
    if (!next || next.top <= current.top) {
      onScrollLine(current.line)
      return
    }
    onScrollLine(current.line + ((position - current.top) / (next.top - current.top)) * (next.line - current.line))
  }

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
    if (target instanceof HTMLInputElement && target.classList.contains('task-list-item-checkbox')) {
      event.preventDefault()
      const line = Number(target.closest<HTMLElement>('[data-line]')?.dataset.line)
      if (Number.isFinite(line)) onToggleTask(line)
      return
    }
    const anchor = target.closest<HTMLAnchorElement>('a[href]')
    if (!anchor) return
    event.preventDefault()
    if (anchor.dataset.wiki) { onNavigate(`wiki:${anchor.dataset.wiki}`); return }
    if (anchor.dataset.tag) { onNavigate(`tag:${anchor.dataset.tag}`); return }
    if (anchor.classList.contains('heading-anchor')) {
      const href = anchor.getAttribute('href') ?? ''
      await navigator.clipboard.writeText(href)
      onCopied(`Copied link ${href}`)
    }
    onNavigate(anchor.getAttribute('href') ?? '')
  }

  return (
    <section
      className="preview-pane"
      aria-label="Rendered Markdown preview"
      ref={pane}
      tabIndex={-1}
      onScroll={() => { if (pane.current) positions.set(tab.path, pane.current.scrollTop); updateActive(); reportLine() }}
      onWheel={() => { pinnedHeading.current = null }}
      onPointerDown={() => { pinnedHeading.current = null }}
      onKeyDown={() => { pinnedHeading.current = null }}
    >
      {findKey > 0 && <FindBar root={article} contentKey={html} focusKey={findKey} onClose={() => { setFindKey(0); pane.current?.focus() }} />}
      {!remoteImages && (diagramImages > 0 || html.includes('data-remote-image="')) && (
        <div className="image-notice" role="note">
          <ImageOff size={14} />
          <span>Images from the internet are blocked, because loading them tells their server you opened this file.</span>
          <button className="banner-button" onClick={() => onAllowRemoteImages(false)}>Show here</button>
          <button className="banner-button" onClick={() => onAllowRemoteImages(true)}>Always show</button>
        </div>
      )}
      <article className="markdown-body" ref={article} onClick={handleClick} />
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
  dark: boolean
  livePaths: string[]
  editorRef: React.RefObject<EditorHandle | null>
  previewRef: React.RefObject<PreviewHandle | null>
  onChange: (path: string, content: string) => void
  onCursor: (position: CursorPosition) => void
  onNavigate: (href: string) => void
  onHeadings: (headings: Heading[]) => void
  onActiveHeading: (index: number) => void
  onSaveImage: (data: Uint8Array, extension: string) => Promise<string | null>
  onCopied: (text: string) => void
  remoteImages: boolean
  onAllowRemoteImages: (always: boolean) => void
  /** Lower-case names of all notes, to tell links that lead nowhere. */
  noteNames: ReadonlySet<string>
  files: LibraryFile[]
  /** The source line at the top of the window for each open document. */
  topLines: Map<string, number>
}

/** How long a pane ignores its own scroll events after being scrolled by the other pane. */
const SYNC_QUIET_MS = 120

export function DocumentPane({ tab, mode, dark, livePaths, editorRef, previewRef, onChange, onCursor, onNavigate, onHeadings, onActiveHeading, onSaveImage, onCopied, remoteImages, onAllowRemoteImages, noteNames, files, topLines }: Props) {
  const quietUntil = useRef({ editor: 0, preview: 0 })
  const split = mode === 'split'
  const positions = useRef(new Map<string, number>()).current
  useEffect(() => {
    for (const path of positions.keys()) if (!livePaths.includes(path)) positions.delete(path)
  }, [livePaths, positions])

  // Switching between Edit, Split and Preview keeps the same line at the top.
  const previousMode = useRef(mode)
  useLayoutEffect(() => {
    if (previousMode.current === mode) return
    previousMode.current = mode
    const line = topLines.get(tab.path)
    if (!line || line <= 1) return
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => {
      quietUntil.current = { editor: performance.now() + SYNC_QUIET_MS, preview: performance.now() + SYNC_QUIET_MS }
      if (mode !== 'preview') editorRef.current?.showLine(line)
      if (mode !== 'edit') previewRef.current?.scrollToLine(line)
      topLines.set(tab.path, line)
    }))
    return () => cancelAnimationFrame(frame)
  }, [editorRef, mode, previewRef, tab.path, topLines])

  function fromEditor(line: number) {
    if (mode !== 'preview') topLines.set(tab.path, line)
    if (!split || performance.now() < quietUntil.current.editor) return
    quietUntil.current.preview = performance.now() + SYNC_QUIET_MS
    previewRef.current?.scrollToLine(line)
  }

  function fromPreview(line: number) {
    if (mode === 'preview') topLines.set(tab.path, line)
    if (!split || performance.now() < quietUntil.current.preview) return
    quietUntil.current.editor = performance.now() + SYNC_QUIET_MS
    editorRef.current?.scrollToLine(line)
  }

  return (
    <div className={`document-area ${mode}`}>
      {/* The editor stays mounted in preview mode so per-tab undo history survives mode switches. */}
      <div className="editor-column">
        {mode !== 'preview' && <FormatBar onFormat={(command) => editorRef.current?.format(command)} inTable={() => editorRef.current?.inTable() ?? false} onTable={(command) => editorRef.current?.table(command)} />}
        <Editor
          ref={editorRef}
          path={tab.path}
          value={tab.draft}
          livePaths={livePaths}
          changes={tab.changes?.lines}
          files={files}
          onChange={onChange}
          onCursor={onCursor}
          onScrollLine={fromEditor}
          onSaveImage={onSaveImage}
        />
      </div>
      {mode !== 'edit' && (
        <Preview
          ref={previewRef}
          tab={tab}
          dark={dark}
          onNavigate={onNavigate}
          onHeadings={onHeadings}
          onActiveHeading={onActiveHeading}
          onScrollLine={fromPreview}
          onCopied={onCopied}
          positions={positions}
          remoteImages={remoteImages}
          onAllowRemoteImages={onAllowRemoteImages}
          noteNames={noteNames}
          onToggleTask={(line) => {
            const next = toggleTaskAtLine(tab.draft, line)
            if (next !== null) onChange(tab.path, next)
          }}
        />
      )}
    </div>
  )
}
