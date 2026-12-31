import { EditorSelection, type ChangeSpec, type EditorState, type SelectionRange, type TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'

export type FormatCommand =
  | 'bold'
  | 'italic'
  | 'strike'
  | 'code'
  | 'link'
  | 'heading-1'
  | 'heading-2'
  | 'heading-3'
  | 'heading-4'
  | 'heading-5'
  | 'heading-6'
  | 'bullet-list'
  | 'number-list'
  | 'task-list'
  | 'quote'
  | 'code-block'
  | 'table'
  | 'rule'

const WRAPPERS: Partial<Record<FormatCommand, string>> = { bold: '**', italic: '*', strike: '~~', code: '`' }

function longestRun(text: string) {
  return Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length))
}

/** Markers must touch the text they wrap, so spaces at the ends of the selection stay outside. */
function trimmed(state: EditorState, range: SelectionRange) {
  const text = state.sliceDoc(range.from, range.to)
  if (!text.trim()) return range
  return EditorSelection.range(range.from + text.length - text.trimStart().length, range.to - (text.length - text.trimEnd().length))
}

/** Emphasis cannot cross paragraphs or list items, so every line gets its own markers. */
function wrapLines(state: EditorState, range: SelectionRange, marker: string) {
  const parts: Array<{ from: number; to: number; text: string }> = []
  for (let position = range.from; position <= range.to;) {
    const line = state.doc.lineAt(position)
    const start = Math.max(line.from + LINE_PREFIX.exec(line.text)![0].length, range.from)
    const end = Math.min(line.to, range.to)
    if (start < end) {
      const part = trimmed(state, EditorSelection.range(start, end))
      const text = state.sliceDoc(part.from, part.to)
      if (text.trim()) parts.push({ from: part.from, to: part.to, text })
    }
    position = line.to + 1
  }
  const size = marker.length
  const wrapped = parts.every(({ text }) => text.length > size * 2 && text.startsWith(marker) && text.endsWith(marker))
  const changes = state.changes(parts.flatMap(({ from, to }): Array<{ from: number; to?: number; insert?: string }> => wrapped
    ? [{ from, to: from + size }, { from: to - size, to }]
    : [{ from, insert: marker }, { from: to, insert: marker }]))
  return { changes, range: EditorSelection.range(changes.mapPos(range.from, -1), changes.mapPos(range.to, 1)) }
}

/** Wraps each selection in a marker, or removes the marker when the selection is already wrapped. */
export function toggleWrap(state: EditorState, marker: string): TransactionSpec {
  return state.changeByRange((selected) => {
    const range = trimmed(state, selected)
    if (!range.empty && state.doc.lineAt(range.from).number !== state.doc.lineAt(range.to).number) return wrapLines(state, range, marker)
    const text = state.sliceDoc(range.from, range.to)
    // Code that contains backticks needs a longer fence.
    if (marker === '`' && text.includes('`') && !(text.startsWith('`') && text.endsWith('`'))) {
      const fence = '`'.repeat(longestRun(text) + 1)
      return {
        changes: [{ from: range.from, insert: `${fence} ` }, { from: range.to, insert: ` ${fence}` }],
        range: EditorSelection.range(range.from + fence.length + 1, range.to + fence.length + 1),
      }
    }
    const size = marker.length
    const before = state.sliceDoc(range.from - size, range.from)
    const after = state.sliceDoc(range.to, range.to + size)
    const inner = state.sliceDoc(range.from, range.to)
    // Wrapped outside the selection: **|text|**
    if (before === marker && after === marker && !(marker === '*' && state.sliceDoc(range.from - 2, range.from) === '**' && state.sliceDoc(range.to, range.to + 2) === '**')) {
      return {
        changes: [{ from: range.from - size, to: range.from }, { from: range.to, to: range.to + size }],
        range: EditorSelection.range(range.from - size, range.to - size),
      }
    }
    // Wrapped inside the selection: |**text**|
    if (inner.length >= size * 2 && inner.startsWith(marker) && inner.endsWith(marker)) {
      return {
        changes: { from: range.from, to: range.to, insert: inner.slice(size, inner.length - size) },
        range: EditorSelection.range(range.from, range.to - size * 2),
      }
    }
    return {
      changes: [{ from: range.from, insert: marker }, { from: range.to, insert: marker }],
      range: EditorSelection.range(range.from + size, range.to + size),
    }
  })
}

/** Turns the selection into a Markdown link, using a pasted or selected URL when there is one. */
export function insertLink(state: EditorState, url = ''): TransactionSpec {
  return state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to)
    if (!url && isUrl(text)) {
      const insert = `[](${text})`
      return { changes: { from: range.from, to: range.to, insert }, range: EditorSelection.cursor(range.from + 1) }
    }
    const label = text || 'link text'
    const insert = `[${label}](${url})`
    const anchor = url ? range.from + insert.length : range.from + label.length + 3
    return {
      changes: { from: range.from, to: range.to, insert },
      range: url ? EditorSelection.cursor(anchor) : text ? EditorSelection.cursor(anchor) : EditorSelection.range(range.from + 1, range.from + 1 + label.length),
    }
  })
}

const LINE_PREFIX = /^(\s*)(#{1,6}\s+|>\s?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)?/

function selectedLines(state: EditorState) {
  const seen = new Set<number>()
  const lines = []
  for (const range of state.selection.ranges) {
    for (let position = range.from; position <= range.to;) {
      const line = state.doc.lineAt(position)
      if (!seen.has(line.number)) { seen.add(line.number); lines.push(line) }
      position = line.to + 1
    }
  }
  return lines
}

/** Sets (or clears, when already set) a block prefix such as `## `, `> `, `- ` or `1. ` on each selected line. */
export function toggleLinePrefix(state: EditorState, kind: 'heading' | 'quote' | 'bullet' | 'number' | 'task', level = 1): TransactionSpec {
  const lines = selectedLines(state)
  const prefixFor = (index: number) => {
    switch (kind) {
      case 'heading': return `${'#'.repeat(level)} `
      case 'quote': return '> '
      case 'bullet': return '- '
      case 'number': return `${index + 1}. `
      case 'task': return '- [ ] '
    }
  }
  const matches = (existing: string) => {
    switch (kind) {
      case 'heading': return existing.trim() === '#'.repeat(level)
      case 'quote': return existing.startsWith('>')
      case 'bullet': return /^[-*+]\s+$/.test(existing)
      case 'number': return /^\d+[.)]\s+$/.test(existing)
      case 'task': return /\[[ xX]\]/.test(existing)
    }
  }
  const allSet = lines.every((line) => matches(LINE_PREFIX.exec(line.text)?.[2] ?? ''))
  const changes: ChangeSpec[] = lines.map((line, index) => {
    const match = LINE_PREFIX.exec(line.text)!
    const from = line.from + match[1].length
    const to = from + (match[2]?.length ?? 0)
    return { from, to, insert: allSet ? '' : prefixFor(index) }
  })
  return { changes }
}

/** Puts text in a code block on lines of its own, with a fence longer than any inside it. */
function fenced(state: EditorState, text: string) {
  const { from, to } = state.selection.main
  const fence = '`'.repeat(Math.max(3, longestRun(text) + 1))
  const before = from > state.doc.lineAt(from).from ? '\n' : ''
  const after = to < state.doc.lineAt(to).to ? '\n' : ''
  return `${before}${fence}\n${text.replace(/\n$/, '')}\n${fence}${text.endsWith('\n') ? '\n' : ''}${after}`
}

function insertBlock(state: EditorState, block: string, cursorOffset: number): TransactionSpec {
  const range = state.selection.main
  const line = state.doc.lineAt(range.from)
  const needsGap = line.text.trim().length > 0
  const prefix = needsGap ? '\n\n' : ''
  const at = needsGap ? line.to : line.from
  return {
    changes: { from: at, to: needsGap ? at : line.to, insert: `${prefix}${block}` },
    selection: EditorSelection.cursor(at + prefix.length + cursorOffset),
  }
}

export function formatSpec(state: EditorState, command: FormatCommand): TransactionSpec {
  const marker = WRAPPERS[command]
  if (marker) return toggleWrap(state, marker)
  if (command === 'link') return insertLink(state)
  if (command.startsWith('heading-')) return toggleLinePrefix(state, 'heading', Number(command.slice(8)))
  if (command === 'bullet-list') return toggleLinePrefix(state, 'bullet')
  if (command === 'number-list') return toggleLinePrefix(state, 'number')
  if (command === 'task-list') return toggleLinePrefix(state, 'task')
  if (command === 'quote') return toggleLinePrefix(state, 'quote')
  if (command === 'code-block') {
    const selected = state.sliceDoc(state.selection.main.from, state.selection.main.to)
    if (selected) {
      return { changes: { from: state.selection.main.from, to: state.selection.main.to, insert: fenced(state, selected) } }
    }
    return insertBlock(state, '```\n\n```\n', 4)
  }
  if (command === 'table') return insertBlock(state, '| Column | Column |\n| ------ | ------ |\n| Cell   | Cell   |\n', 2)
  return insertBlock(state, '---\n', 4)
}

export function runFormat(view: EditorView, command: FormatCommand) {
  view.dispatch(view.state.update(formatSpec(view.state, command), { scrollIntoView: true, userEvent: 'input.format' }))
  view.focus()
  return true
}

export function isUrl(text: string) {
  return /^(?:https?:\/\/|mailto:)[^\s<>]+$/i.test(text.trim())
}

/** Pasting a URL over selected text turns the selection into a link. */
export function linkPaste(state: EditorState, pasted: string): TransactionSpec | null {
  if (!isUrl(pasted) || state.selection.ranges.every((range: SelectionRange) => range.empty)) return null
  return insertLink(state, pasted.trim())
}
