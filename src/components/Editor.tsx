import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { defaultKeymap, history, historyKeymap, indentLess } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { bracketMatching, HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { Annotation, EditorSelection, EditorState, type Extension } from '@codemirror/state'
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, placeholder } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import type { CursorPosition } from '../types'

export type EditorHandle = {
  goToLine: (line: number) => void
  focus: () => void
}

type Props = {
  path: string
  value: string
  livePaths: string[]
  onChange: (path: string, value: string) => void
  onCursor: (position: CursorPosition) => void
  onScrollFraction?: (fraction: number) => void
}

const externalSync = Annotation.define<boolean>()

const prismTheme = EditorView.theme({
  '&': { height: '100%', color: 'var(--text-1)', backgroundColor: 'var(--editor-bg)', fontSize: '13.5px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.75', overflow: 'auto' },
  '.cm-content': { padding: '28px 0 50vh', caretColor: 'var(--accent)', maxWidth: '920px' },
  '.cm-line': { padding: '0 32px 0 18px' },
  '.cm-cursor, .cm-dropCursor': { borderLeft: '2px solid var(--accent)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'var(--selection) !important' },
  '.cm-gutters': { color: 'var(--text-3)', backgroundColor: 'var(--editor-bg)', border: 'none', paddingLeft: '10px' },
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
  view.dispatch(view.state.replaceSelection('  '), { scrollIntoView: true, userEvent: 'input' })
  return true
}

function cursorOf(state: EditorState): CursorPosition {
  const head = state.selection.main.head
  const line = state.doc.lineAt(head)
  return { line: line.number, column: head - line.from + 1 }
}

export const Editor = forwardRef<EditorHandle, Props>(function Editor({ path, value, livePaths, onChange, onCursor, onScrollFraction }, ref) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const states = useRef(new Map<string, { state: EditorState; scrollTop: number }>())
  const currentPath = useRef(path)
  const lastEmitted = useRef(value)
  const callbacks = useRef({ onChange, onCursor, onScrollFraction })
  callbacks.current = { onChange, onCursor, onScrollFraction }

  function createState(doc: string) {
    const extensions: Extension[] = [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightActiveLine(),
      history(),
      drawSelection(),
      bracketMatching(),
      highlightSelectionMatches(),
      search({ top: true }),
      EditorView.lineWrapping,
      markdown({ base: markdownLanguage, codeLanguages: languages }),
      syntaxHighlighting(prismHighlight),
      prismTheme,
      placeholder('Start writing Markdown…'),
      keymap.of([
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
    // Keep the file's own line endings (CRLF is common on Windows) instead of normalizing to LF.
    extensions.push(EditorState.lineSeparator.of(doc.includes('\r\n') ? '\r\n' : '\n'))
    return EditorState.create({ doc, extensions })
  }

  useEffect(() => {
    const editor = new EditorView({ state: createState(value), parent: host.current! })
    view.current = editor
    callbacks.current.onCursor(cursorOf(editor.state))
    const scroller = editor.scrollDOM
    const onScroll = () => {
      const range = scroller.scrollHeight - scroller.clientHeight
      callbacks.current.onScrollFraction?.(range > 0 ? scroller.scrollTop / range : 0)
    }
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
    editor.dispatch({ changes: { from: 0, to: current.length, insert: value }, annotations: externalSync.of(true) })
  }, [path, value])

  useEffect(() => {
    const live = new Set(livePaths)
    for (const key of states.current.keys()) if (!live.has(key)) states.current.delete(key)
  }, [livePaths])

  useImperativeHandle(ref, () => ({
    goToLine(line: number) {
      const editor = view.current
      if (!editor) return
      const target = editor.state.doc.line(Math.min(Math.max(line, 1), editor.state.doc.lines))
      editor.dispatch({
        selection: EditorSelection.cursor(target.from),
        effects: EditorView.scrollIntoView(target.from, { y: 'start', yMargin: 24 }),
      })
      editor.focus()
    },
    focus() {
      view.current?.focus()
    },
  }), [])

  return <section className="editor-pane" aria-label="Markdown source editor" ref={host} />
})
