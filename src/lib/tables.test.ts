import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { moveCell, nextRow, tableAt, tableSpec, type TableCommand } from './tables'

declare const process: { cpuUsage(since?: { user: number; system: number }): { user: number; system: number } }

/** The cursor is written as ^; a selection comes back between ^ signs. */
function edit(text: string, change: (state: EditorState) => ReturnType<typeof tableSpec>) {
  const at = text.indexOf('^')
  const state = EditorState.create({ doc: text.replace('^', ''), selection: { anchor: at }, extensions: [markdown({ base: markdownLanguage })] })
  const spec = change(state)
  if (!spec) return null
  const next = state.update(spec).state
  const { from, to } = next.selection.main
  const doc = next.doc.toString()
  return from === to ? `${doc.slice(0, from)}^${doc.slice(from)}` : `${doc.slice(0, from)}^${doc.slice(from, to)}^${doc.slice(to)}`
}
const command = (text: string, name: TableCommand) => edit(text, (state) => tableSpec(state, name))
const tab = (text: string) => edit(text, (state) => moveCell(state, 1))
const SMALL = '| a | b |\n| --- | --- |\n| 1^ | 2 |'

describe('tables', () => {
  it('moves between cells, lines them up, and starts a new row at the end', () => {
    expect(tab('a|b\n-|:-:\nlong text^|x\n\nafter')).toBe('| a         |   b   |\n| --------- | :---: |\n| long text |   ^x^   |\n\nafter')
    expect(tab('| a | b |\n| --- | --- |\n| 1 | 2^ |')).toBe('| a   | b   |\n| --- | --- |\n| 1   | 2   |\n| ^    |     |')
    expect(tab('| a | b^ |\n| --- | --- |\n| 1 | 2 |')).toBe('| a   | b   |\n| --- | --- |\n| ^1^   | 2   |')
    expect(edit('| a | b |\n| --- | --- |\n| 1^ | 2 |', (state) => moveCell(state, -1))).toBe('| a   | ^b^   |\n| --- | --- |\n| 1   | 2   |')
  })

  it('Enter goes down, and leaves the table from an empty last row', () => {
    const added = edit('| a | b |\n| --- | --- |\n| 1 | 2 |^', nextRow)!
    expect(added).toBe('| a   | b   |\n| --- | --- |\n| 1   | 2   |\n|     | ^    |')
    expect(edit(added, nextRow)).toBe('| a   | b   |\n| --- | --- |\n| 1   | 2   |\n\n^')
    expect(edit('^| a |\n| --- |\n| 1 |', nextRow)).toBeNull()
  })

  it('leaves everything that is not a table alone', () => {
    expect(tab('a ^ | b')).toBeNull()
    expect(tab('```\n| a^ | b |\n| --- | --- |\n```')).toBeNull()
    expect(tab('| a | b |\n| --- | --- |\n| 1 | 2 |\n\ntext^')).toBeNull()
  })

  it('keeps escaped bars, extra cells, and quote or list markers', () => {
    expect(command('| a\\|b^ | `x\\|y` |\n| --- | --- |\n| 1 |\n| 1 | 2 | 3 |', 'tidy')).toBe('| a\\|b^ | `x\\|y` |\n| ---- | ------ |\n| 1    |        |\n| 1    | 2      | 3 |')
    expect(command('> | a |\n> | --- |\n> | 1^ |', 'row-below')).toBe('> | a   |\n> | --- |\n> | 1   |\n> | ^    |')
    expect(command('- | a |\n  | --- |\n  | 1^ |', 'row-below')).toBe('- | a   |\n  | --- |\n  | 1   |\n  | ^    |')
  })

  it('adds, deletes and aligns columns and rows', () => {
    expect(command(SMALL, 'column-right')).toBe('| a   |     | b   |\n| --- | --- | --- |\n| 1   | ^    | 2   |')
    expect(command(SMALL, 'column-left')).toBe('|     | a   | b   |\n| --- | --- | --- |\n| ^    | 1   | 2   |')
    expect(command(SMALL, 'delete-column')).toBe('| b   |\n| --- |\n| 2^   |')
    expect(command(SMALL, 'align-right')).toBe('|   a | b   |\n| --: | --- |\n|   1^ | 2   |')
    expect(command(SMALL, 'delete-row')).toBe('| a^   | b   |\n| --- | --- |')
    expect(command('| a^ |\n| --- |\n| 1 |', 'row-above')).toBe('| a   |\n| --- |\n| ^    |\n| 1   |')
    expect(command('| a^ |\n| --- |', 'delete-row')).toBeNull()
    expect(command('| a^ |\n| --- |', 'delete-column')).toBeNull()
  })

  it('sorts numbers as numbers and keeps empty cells last', () => {
    expect(command('| n |\n| --- |\n| 10^ |\n| |\n| 9 |', 'sort-up')).toBe('| n   |\n| --- |\n| 9   |\n| 10^  |\n|     |')
    expect(command('| n |\n| --- |\n| 10^ |\n| |\n| 9 |', 'sort-down')).toBe('| n   |\n| --- |\n| 10^  |\n| 9   |\n|     |')
  })

  it('lines up wide characters, and does not stretch rows for very long cells', () => {
    expect(command('| 日本 | b |\n| --- | --- |\n| abcde^ | 😀 |', 'tidy')).toBe('| 日本  | b   |\n| ----- | --- |\n| abcde^ | 😀  |')
    const long = 'x'.repeat(200)
    expect(command(`| a^ |\n| --- |\n| ${long} |`, 'tidy')!.split('\n')[0]).toHaveLength(65)
  })

  it('handles a table of 5,000 rows quickly', () => {
    const text = `| a^ | b |\n| --- | --- |\n${'| some text | 12 |\n'.repeat(5000)}`
    // Processor time, so that other busy programs do not matter.
    const started = process.cpuUsage()
    expect(command(text, 'sort-up')).toContain('some text')
    expect(process.cpuUsage(started).user / 1000).toBeLessThan(3000)
    expect(tableAt(EditorState.create({ doc: 'x' }))).toBeNull()
  })
})
