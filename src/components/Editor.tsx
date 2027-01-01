import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { autocompletion, completionKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from '@codemirror/commands'
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { yamlFrontmatter } from '@codemirror/lang-yaml'
import { bracketMatching, foldGutter, foldKeymap, HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { highlightSelectionMatches, search, openSearchPanel, searchKeymap } from '@codemirror/search'
import { Annotation, EditorSelection, EditorState, StateEffect, StateField, type Extension } from '@codemirror/state'
import { Decoration, drawSelection, EditorView, type DecorationSet, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, placeholder } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import type { CursorPosition } from '../types'
import type { LineChange } from '../lib/changes'
import { completeNotes } from '../lib/noteCompletion'
import { runTable, tableAt, tableKeys, type TableCommand } from '../lib/tables'
import type { LibraryFile } from '../lib/tree'
import { linkPaste, runFormat, type FormatCommand } from '../lib/editorCommands'

export type EditorHandle = {
  goToLine: (line: number, column?: number) => void
  /** Scrolls so the given (fractional, 1-based) source line sits at the top, without moving the cursor. */
  /** Like scrollToLine, but also exact where lines have not been measured yet. */
  showLine: (line: number) => void
  scrollToLine: (line: number) => void
  format: (command: FormatCommand) => void
  /** Whether the cursor is in a table. */
  inTable: () => boolean
  table: (command: TableCommand) => void
  focus: () => void
}

type Props = {
  path: string
  value: string
  livePaths: string[]
  /** Lines another program changed. */
  changes?: LineChange[]
  /** Notes to suggest while a link is typed. */
  files: LibraryFile[]
  onChange: (path: string, value: string) => void
  onCursor: (position: CursorPosition) => void
  /** Reports the fractional 1-based source line at the top of the viewport while scrolling. */
  onScrollLine?: (line: number) => void
  /** Saves pasted or dropped image bytes next to the document and returns the Markdown-relative path. */
  onSaveImage?: (data: Uint8Array, extension: string) => Promise<string | null>
}

const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg', 'image/avif': '.avif',
}

function imageFiles(list: FileList | null | undefined) {
  return Array.from(list ?? []).filter((file) => IMAGE_EXTENSIONS[file.type])
}

const showChanges = StateEffect.define<LineChange[]>()
const changedLine = Decoration.line({ class: 'cm-changed-line' })
const removedLine = Decoration.line({ class: 'cm-removed-line' })
const changeMarks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, transaction) {
    let next = marks.map(transaction.changes)
    for (const effect of transaction.effects) {
      if (!effect.is(showChanges)) continue
      const { doc } = transaction.state
      const ranges = effect.value.flatMap(({ from, to }) => to < from
        ? [removedLine.range(doc.line(Math.min(from, doc.lines)).from)]
        : Array.from({ length: Math.min(to, doc.lines) - from + 1 }, (_, index) => changedLine.range(doc.line(from + index).from)))
      next = Decoration.set(ranges, true)
    }
    return next
  },
  provide: (field) => EditorView.decorations.from(field),
})

function topLine(view: EditorView) {
  const scroller = view.scrollDOM
  const height = scroller.getBoundingClientRect().top - view.documentTop
  if (height <= 0) return 1
  const block = view.lineBlockAtHeight(height)
  const line = view.state.doc.lineAt(block.from).number
  return line + (block.height > 0 ? Math.min(1, Math.max(0, (height - block.top) / block.height)) : 0)
}

const externalSync = Annotation.define<boolean>()

const prismTheme = EditorView.theme({
  '&': { height: '100%', color: 'var(--text-1)', backgroundColor: 'var(--editor-bg)', fontSize: 'var(--editor-font-size, 13.5px)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.75', overflow: 'auto' },
  '.cm-content': { padding: '28px 0 50vh', caretColor: 'var(--accent)', maxWidth: '920px' },
  '.cm-line': { padding: '0 32px 0 18px' },
  '.cm-cursor, .cm-dropCursor': { borderLeft: '2px solid var(--accent)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'var(--selection) !important' },
  '.cm-gutters': { color: 'var(--text-3)', backgroundColor: 'var(--editor-bg)', border: 'none', paddingLeft: '10px' },
  '.cm-foldGutter .cm-gutterElement': { width: '14px', textAlign: 'center', cursor: 'pointer', color: 'var(--text-3)', opacity: '0', transition: 'opacity .15s' },
  '.cm-gutters:hover .cm-foldGutter .cm-gutterElement, .cm-foldGutter .cm-gutterElement:has([title="Unfold line"])': { opacity: '1' },
  '.cm-foldPlaceholder': { margin: '0 4px', padding: '0 6px', border: 'none', borderRadius: '4px', color: 'var(--text-2)', backgroundColor: 'var(--surface-hover)' },
  '.cm-lineNumbers .cm-gutterElement': { minWidth: '36px', padding: '0 4px 0 0', fontSize: '12px' },
  '.cm-activeLine': { backgroundColor: 'var(--active-line)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text-1)' },
  '.cm-selectionMatch': { backgroundColor: 'var(--match)' },
  '.cm-matchingBracket': { backgroundColor: 'var(--match)', outline: '1px solid var(--border-strong)' },
  '.cm-searchMatch': { backgroundColor: 'var(--match)', outline: '1px solid var(--warning)' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, var(--warning) 35%, transparent)' },
  '.cm-panels': { color: 'var(--text-1)', backgroundColor: 'var(--surface-2)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border)' },
  '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--border)' },
  '.cm-search': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', padding: '8px 12px', fontFamily: 'var(--font-ui)', fontSize: '12px' },
  '.cm-search label': { display: 'inline-flex', alignItems: 'center', gap: '4px', color: 'var(--text-2)' },
  '.cm-textfield': { height: '26px', padding: '0 8px', border: '1px solid var(--border)', borderRadius: '6px', color: 'var(--text-1)', backgroundColor: 'var(--surface-0)', fontSize: '12px', outline: 'none' },
  '.cm-textfield:focus': { borderColor: 'var(--accent)', boxShadow: '0 0 0 3px var(--accent-soft)' },
  '.cm-button': { height: '26px', padding: '0 10px', border: '1px solid var(--border)', borderRadius: '6px', color: 'var(--text-1)', backgroundImage: 'none', backgroundColor: 'var(--surface-3)', fontSize: '12px', cursor: 'pointer' },
  '.cm-button:hover': { borderColor: 'var(--border-strong)' },
  '.cm-search button[name=close]': { marginLeft: 'auto', color: 'var(--text-2)', fontSize: '16px', cursor: 'pointer' },
  '.cm-placeholder': { color: 'var(--text-3)' },
})

const prismHighlight = HighlightStyle.define([
  { tag: tags.heading1, color: 'var(--md-heading)', fontWeight: '750', fontSize: '1.18em' },
  { tag: tags.heading2, color: 'var(--md-heading)', fontWeight: '700', fontSize: '1.1em' },
  { tag: [tags.heading3, tags.heading4, tags.heading5, tags.heading6], color: 'var(--md-heading)', fontWeight: '650' },
  { tag: tags.strong, color: 'var(--text-1)', fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic', color: 'var(--md-emphasis)' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: [tags.link, tags.url], color: 'var(--md-link)' },
  { tag: tags.monospace, color: 'var(--md-code)' },
  { tag: tags.quote, color: 'var(--text-2)', fontStyle: 'italic' },
  { tag: [tags.processingInstruction, tags.meta, tags.contentSeparator], color: 'var(--md-mark)' },
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: 'var(--hl-keyword)' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: 'var(--hl-string)' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--hl-number)' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: 'var(--hl-comment)', fontStyle: 'italic' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: 'var(--hl-function)' },
  { tag: [tags.typeName, tags.className, tags.tagName], color: 'var(--hl-type)' },
  { tag: [tags.propertyName, tags.attributeName], color: 'var(--hl-attr)' },
])

function insertSpaces(view: EditorView) {
  if (view.state.selection.ranges.some((range) => !range.empty)) return indentMore(view)
  view.dispatch(view.state.replaceSelection('  '), { scrollIntoView: true, userEvent: 'input' })
  return true
}

/** The smallest single replacement that turns one text into the other. */
export function changedRange(before: string, after: string) {
  const shortest = Math.min(before.length, after.length)
  let from = 0
  while (from < shortest && before[from] === after[from]) from += 1
  let tail = 0
  while (tail < shortest - from && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1
  return { from, to: before.length - tail, insert: after.slice(from, after.length - tail) }
}

function cursorOf(state: EditorState): CursorPosition {
  const head = state.selection.main.head
  const line = state.doc.lineAt(head)
  return { line: line.number, column: head - line.from + 1 }
}

export const Editor = forwardRef<EditorHandle, Props>(function Editor({ path, value, livePaths, changes, files, onChange, onCursor, onScrollLine, onSaveImage }, ref) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const states = useRef(new Map<string, { state: EditorState; scrollTop: number }>())
  const currentPath = useRef(path)
  const lastEmitted = useRef(value)
  const callbacks = useRef({ onChange, onCursor, onScrollLine, onSaveImage, files })
  callbacks.current = { onChange, onCursor, onScrollLine, onSaveImage, files }

  async function insertImages(editor: EditorView, files: File[], at?: number) {
    const save = callbacks.current.onSaveImage
    if (!save) return
    const links: string[] = []
    for (const file of files) {
      const relative = await save(new Uint8Array(await file.arrayBuffer()), IMAGE_EXTENSIONS[file.type])
      if (relative) links.push(`![${file.name.replace(/\.[^.]+$/, '').replace(/[[\]]/g, '') || 'image'}](${encodeURI(relative)})`)
    }
    if (links.length === 0) return
    const position = at ?? editor.state.selection.main.from
    const insert = links.join('\n')
    editor.dispatch({
      changes: { from: position, to: at === undefined ? editor.state.selection.main.to : position, insert },
      selection: EditorSelection.cursor(position + insert.length),
      userEvent: 'input.paste',
    })
  }

  function createState(doc: string) {
    const extensions: Extension[] = [
      lineNumbers(),
      foldGutter({ openText: '⌄', closedText: '›' }),
      highlightActiveLineGutter(),
      highlightActiveLine(),
      history(),
      drawSelection(),
      EditorState.allowMultipleSelections.of(true),
      bracketMatching(),
      highlightSelectionMatches(),
      search({ top: true }),
      EditorView.lineWrapping,
      // Marks mistakes only when a spell check language is chosen in the settings.
      EditorView.contentAttributes.of({ 'aria-label': 'Markdown source', spellcheck: 'true', tabindex: '0' }),
      yamlFrontmatter({ content: markdown({ base: markdownLanguage, codeLanguages: languages }) }),
      syntaxHighlighting(prismHighlight),
      prismTheme,
      changeMarks,
      autocompletion({
        icons: false,
        override: [completeNotes(() => currentPath.current, () => callbacks.current.files, () => window.prismquill.noteTags().then((list) => list.map(({ tag }) => tag), () => []))],
      }),
      placeholder('Start writing Markdown…'),
      EditorView.domEventHandlers({
        paste(event, editor) {
          const images = imageFiles(event.clipboardData?.files)
          if (images.length > 0 && callbacks.current.onSaveImage) {
            event.preventDefault()
            void insertImages(editor, images)
            return true
          }
          const text = event.clipboardData?.getData('text/plain') ?? ''
          const spec = linkPaste(editor.state, text)
          if (!spec) return false
          event.preventDefault()
          editor.dispatch(editor.state.update(spec, { userEvent: 'input.paste' }))
          return true
        },
        drop(event, editor) {
          const images = imageFiles(event.dataTransfer?.files)
          if (images.length === 0 || !callbacks.current.onSaveImage) return false
          event.preventDefault()
          const at = editor.posAtCoords({ x: event.clientX, y: event.clientY }) ?? editor.state.selection.main.from
          void insertImages(editor, images, at)
          return true
        },
      }),
      keymap.of([
        ...completionKeymap,
        ...tableKeys,
        ...foldKeymap,
        { key: 'Mod-b', run: (editor) => runFormat(editor, 'bold') },
        { key: 'Mod-i', run: (editor) => runFormat(editor, 'italic') },
        { key: 'Mod-k', run: (editor) => runFormat(editor, 'link') },
        { key: 'Mod-Shift-x', run: (editor) => runFormat(editor, 'strike') },
        { key: 'Mod-`', run: (editor) => runFormat(editor, 'code') },
        { key: 'Mod-Shift-7', run: (editor) => runFormat(editor, 'number-list') },
        { key: 'Mod-Shift-8', run: (editor) => runFormat(editor, 'bullet-list') },
        { key: 'Mod-Shift-9', run: (editor) => runFormat(editor, 'task-list') },
        ...[1, 2, 3, 4, 5, 6].map((level) => ({ key: `Mod-${level}`, run: (editor: EditorView) => runFormat(editor, `heading-${level}` as FormatCommand) })),
        { key: 'Mod-h', run: openSearchPanel },
        ...markdownKeymap,
        { key: 'Tab', run: insertSpaces },
        { key: 'Shift-Tab', run: indentLess },
        ...defaultKeymap,
        ...historyKeymap,
        ...searchKeymap.filter((binding) => binding.key !== 'Mod-Shift-l'),
      ]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !update.transactions.some((transaction) => transaction.annotation(externalSync))) {
          lastEmitted.current = update.state.doc.toString()
          callbacks.current.onChange(currentPath.current, lastEmitted.current)
        }
        if (update.docChanged || update.selectionSet) callbacks.current.onCursor(cursorOf(update.state))
      }),
    ]
    return EditorState.create({ doc, extensions })
  }

  useEffect(() => {
    const editor = new EditorView({ state: createState(value), parent: host.current! })
    view.current = editor
    callbacks.current.onCursor(cursorOf(editor.state))
    const scroller = editor.scrollDOM
    const onScroll = () => callbacks.current.onScrollLine?.(topLine(editor))
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      scroller.removeEventListener('scroll', onScroll)
      editor.destroy()
      view.current = null
    }
    // The editor is created once; later prop changes are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const editor = view.current
    if (!editor || currentPath.current === path) return
    states.current.set(currentPath.current, { state: editor.state, scrollTop: editor.scrollDOM.scrollTop })
    currentPath.current = path
    const saved = states.current.get(path)
    const reuse = saved && saved.state.doc.toString() === value
    lastEmitted.current = value
    editor.setState(reuse ? saved.state : createState(value))
    editor.scrollDOM.scrollTop = reuse ? saved.scrollTop : 0
    callbacks.current.onCursor(cursorOf(editor.state))
    // createState only depends on refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, value])

  useEffect(() => {
    const editor = view.current
    if (!editor || currentPath.current !== path || value === lastEmitted.current) return
    const current = editor.state.doc.toString()
    if (current === value) return
    lastEmitted.current = value
    // Replace only what differs, so the cursor and the scroll position stay where they are.
    editor.dispatch({ changes: changedRange(current, value), annotations: externalSync.of(true) })
  }, [path, value])

  useEffect(() => {
    const editor = view.current
    if (!editor || currentPath.current !== path) return
    if (changes?.length || editor.state.field(changeMarks).size > 0) editor.dispatch({ effects: showChanges.of(changes ?? []) })
  }, [changes, path])

  useEffect(() => {
    const live = new Set(livePaths)
    for (const key of states.current.keys()) if (!live.has(key)) states.current.delete(key)
  }, [livePaths])

  useImperativeHandle(ref, () => ({
    goToLine(line: number, column = 0) {
      const editor = view.current
      if (!editor) return
      const target = editor.state.doc.line(Math.min(Math.max(line, 1), editor.state.doc.lines))
      editor.dispatch({
        selection: EditorSelection.cursor(Math.min(target.from + column, target.to)),
        effects: EditorView.scrollIntoView(target.from, { y: 'start', yMargin: 24 }),
      })
      editor.focus()
    },
    scrollToLine(line: number) {
      const editor = view.current
      if (!editor) return
      const lines = editor.state.doc.lines
      const whole = Math.min(Math.max(Math.floor(line), 1), lines)
      const block = editor.lineBlockAt(editor.state.doc.line(whole).from)
      const scroller = editor.scrollDOM
      const offset = editor.documentTop - scroller.getBoundingClientRect().top + scroller.scrollTop
      scroller.scrollTop = offset + block.top + (line - whole) * block.height
    },
    showLine(line: number) {
      const editor = view.current
      if (!editor) return
      const target = editor.state.doc.line(Math.min(Math.max(Math.floor(line), 1), editor.state.doc.lines))
      editor.dispatch({ effects: EditorView.scrollIntoView(target.from, { y: 'start', yMargin: 0 }) })
    },
    format(command: FormatCommand) {
      if (view.current) runFormat(view.current, command)
    },
    inTable() {
      return Boolean(view.current && tableAt(view.current.state))
    },
    table(command: TableCommand) {
      if (view.current) runTable(view.current, command)
    },
    focus() {
      view.current?.focus()
    },
  }), [])

  return <section className="editor-pane" aria-label="Markdown source editor" ref={host} />
})
