import { describe, expect, it } from 'vitest'
import { EditorSelection, EditorState } from '@codemirror/state'
import { formatSpec, linkPaste } from './editorCommands'

function apply(doc: string, from: number, to: number, run: (state: EditorState) => ReturnType<typeof formatSpec> | null) {
  const state = EditorState.create({ doc, selection: EditorSelection.range(from, to) })
  const spec = run(state)
  return spec ? state.update(spec).state : state
}

describe('editor format commands', () => {
  it('toggles bold around the selection', () => {
    const bolded = apply('hello world', 6, 11, (state) => formatSpec(state, 'bold'))
    expect(bolded.doc.toString()).toBe('hello **world**')
    expect(bolded.sliceDoc(bolded.selection.main.from, bolded.selection.main.to)).toBe('world')
    const restored = bolded.update(formatSpec(bolded, 'bold')).state
    expect(restored.doc.toString()).toBe('hello world')
  })

  it('italic does not unwrap bold markers', () => {
    const state = apply('**word**', 2, 6, (current) => formatSpec(current, 'italic'))
    expect(state.doc.toString()).toBe('***word***')
  })

  it('keeps markers next to the text they wrap', () => {
    expect(apply('hello world', 0, 6, (state) => formatSpec(state, 'bold')).doc.toString()).toBe('**hello** world')
    const lines = apply('- one\n\ntwo ', 0, 11, (state) => formatSpec(state, 'bold'))
    expect(lines.doc.toString()).toBe('- **one**\n\n**two** ')
    expect(lines.update(formatSpec(lines, 'bold')).state.doc.toString()).toBe('- one\n\ntwo ')
  })

  it('uses a longer fence around backticks', () => {
    expect(apply('a`b', 0, 3, (state) => formatSpec(state, 'code')).doc.toString()).toBe('`` a`b ``')
    expect(apply('```\nx\n```', 0, 9, (state) => formatSpec(state, 'code-block')).doc.toString()).toBe('````\n```\nx\n```\n````')
  })

  it('sets and clears heading prefixes', () => {
    const heading = apply('Title', 0, 0, (state) => formatSpec(state, 'heading-2'))
    expect(heading.doc.toString()).toBe('## Title')
    expect(heading.update(formatSpec(heading, 'heading-2')).state.doc.toString()).toBe('Title')
    expect(heading.update(formatSpec(heading, 'heading-1')).state.doc.toString()).toBe('# Title')
  })

  it('numbers every selected line', () => {
    const state = apply('a\nb\nc', 0, 5, (current) => formatSpec(current, 'number-list'))
    expect(state.doc.toString()).toBe('1. a\n2. b\n3. c')
  })

  it('converts a bullet into a task item', () => {
    const state = apply('- milk', 0, 0, (current) => formatSpec(current, 'task-list'))
    expect(state.doc.toString()).toBe('- [ ] milk')
  })

  it('turns a URL pasted over a selection into a link', () => {
    const state = apply('see docs', 4, 8, (current) => linkPaste(current, 'https://example.com'))
    expect(state.doc.toString()).toBe('see [docs](https://example.com)')
    const untouched = apply('see docs', 4, 4, (current) => linkPaste(current, 'https://example.com'))
    expect(untouched.doc.toString()).toBe('see docs')
  })
})
