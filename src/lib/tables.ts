import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { EditorSelection, type EditorState, type TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'

type Align = '' | 'left' | 'center' | 'right'
type Row = { prefix: string; cells: string[] }
type Table = {
  from: number
  to: number
  /** What stands before the table on the line under the header, such as "> ". */
  delimiterPrefix: string
  align: Align[]
  /** The header is row 0. */
  rows: Row[]
  /** The cell with the cursor. */
  row: number
  column: number
}

export type TableCommand =
  | 'row-above' | 'row-below' | 'delete-row'
  | 'column-left' | 'column-right' | 'delete-column'
  | 'align-left' | 'align-center' | 'align-right'
  | 'sort-up' | 'sort-down' | 'tidy'

export const TABLE_COMMANDS: Array<[TableCommand, string] | null> = [
  ['row-above', 'Add row above'], ['row-below', 'Add row below'], ['delete-row', 'Delete row'], null,
  ['column-left', 'Add column to the left'], ['column-right', 'Add column to the right'], ['delete-column', 'Delete column'], null,
  ['align-left', 'Align column left'], ['align-center', 'Center column'], ['align-right', 'Align column right'], null,
  ['sort-up', 'Sort rows A to Z'], ['sort-down', 'Sort rows Z to A'], ['tidy', 'Tidy up table'],
]

/** Columns are padded up to this width; longer cells just stick out instead of stretching every row. */
const MAX_PADDING = 60
const WIDE = /\p{Extended_Pictographic}|[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/u
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

function textWidth(text: string) {
  if (/^[\x20-\x7e]*$/.test(text)) return text.length
  let width = 0
  for (const { segment } of segmenter.segment(text)) width += WIDE.test(segment) ? 2 : 1
  return width
}

/** Positions of the bars that separate cells; \| belongs to the text of a cell. */
function bars(text: string) {
  const found: number[] = []
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\\') index += 1
    else if (text[index] === '|') found.push(index)
  }
  return found
}

/** Splits a line into cells and tells which one holds the given position. */
function readCells(text: string, position: number) {
  const cells: string[] = []
  let start = 0
  let column = 0
  const separators = bars(text)
  separators.forEach((bar, index) => {
    if (index === 0 && !text.slice(0, bar).trim()) { start = bar + 1; return }
    cells.push(text.slice(start, bar).trim())
    if (position > bar) column = cells.length
    start = bar + 1
  })
  if (text.slice(start).trim() || cells.length === 0) cells.push(text.slice(start).trim())
  return { cells, column: Math.min(column, cells.length - 1) }
}

/** Finds the table around a position. Text that only looks like one, such as in a code block, does not count. */
export function tableAt(state: EditorState, position = state.selection.main.head): Table | null {
  const tree = ensureSyntaxTree(state, Math.min(state.doc.length, position + 1), 100) ?? syntaxTree(state)
  for (const side of [-1, 1] as const) {
    let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(position, side)
    while (node && node.name !== 'Table') node = node.parent
    if (!node) continue
    const first = state.doc.lineAt(node.from)
    const last = state.doc.lineAt(node.to)
    if (last.number <= first.number) continue
    const table: Table = { from: first.from, to: last.to, delimiterPrefix: '', align: [], rows: [], row: 0, column: 0 }
    for (let number = first.number; number <= last.number; number += 1) {
      const line = state.doc.line(number)
      const prefix = number === first.number ? line.text.slice(0, node.from - line.from) : /^[\s>]*/.exec(line.text)![0]
      const { cells, column } = readCells(line.text.slice(prefix.length), position - line.from - prefix.length)
      const current = position >= line.from && position <= line.to
      if (number === first.number + 1) {
        table.delimiterPrefix = prefix
        table.align = cells.map((cell) => cell.startsWith(':') ? cell.endsWith(':') && cell.length > 1 ? 'center' : 'left' : cell.endsWith(':') ? 'right' : '')
        if (current) table.column = column
        continue
      }
      if (current) { table.row = table.rows.length; table.column = column }
      table.rows.push({ prefix, cells })
    }
    for (const row of table.rows) while (row.cells.length < table.align.length) row.cells.push('')
    return table
  }
  return null
}

/** Writes the table with even columns. Returns where each cell's text starts and ends. */
function writeTable({ align, rows, delimiterPrefix }: Pick<Table, 'align' | 'rows' | 'delimiterPrefix'>) {
  const widths = align.map((side, column) => Math.min(MAX_PADDING, rows.reduce((width, row) => Math.max(width, textWidth(row.cells[column] ?? '')), side === 'center' ? 5 : 3)))
  const cells: Array<Array<{ from: number; to: number }>> = []
  let text = ''
  rows.forEach((row, index) => {
    if (index > 0) text += '\n'
    text += `${row.prefix}|`
    cells.push(row.cells.map((cell, column) => {
      const space = Math.max(0, (widths[column] ?? 0) - textWidth(cell))
      const before = align[column] === 'right' ? space : align[column] === 'center' ? Math.floor(space / 2) : 0
      text += ` ${' '.repeat(before)}`
      const from = text.length
      text += `${cell}${' '.repeat(space - before)} |`
      return { from, to: from + cell.length }
    }))
    if (index > 0) return
    text += `\n${delimiterPrefix}|${align.map((side, column) => {
      const left = side === 'left' || side === 'center' ? ':' : ''
      const right = side === 'right' || side === 'center' ? ':' : ''
      return ` ${left}${'-'.repeat(widths[column] - left.length - right.length)}${right} |`
    }).join('')}`
  })
  return { text, cells }
}

/** Replaces the table and puts the cursor in a cell, with its text selected when asked. */
function put(state: EditorState, table: Table, row: number, column: number, select: boolean): TransactionSpec {
  const { text, cells } = writeTable(table)
  const target = cells[row][Math.min(column, cells[row].length - 1)]
  const same = state.sliceDoc(table.from, table.to) === text
  return {
    changes: same ? undefined : { from: table.from, to: table.to, insert: text },
    selection: select ? EditorSelection.range(table.from + target.from, table.from + target.to) : EditorSelection.cursor(table.from + target.to),
    scrollIntoView: true,
    userEvent: 'input.table',
  }
}

const linePrefix = (table: Table) => table.rows.length > 1 ? table.rows.at(-1)!.prefix : table.delimiterPrefix
const emptyRow = (table: Table): Row => ({ prefix: linePrefix(table), cells: table.align.map(() => '') })

const onlyCursor = (state: EditorState) => state.selection.ranges.length === 1

/** Tab and Shift+Tab: the next or previous cell. After the last cell a new row starts. */
export function moveCell(state: EditorState, step: 1 | -1): TransactionSpec | null {
  const table = onlyCursor(state) ? tableAt(state) : null
  if (!table) return null
  let { row, column } = table
  column += step
  if (column >= table.rows[row].cells.length) { row += 1; column = 0 }
  if (column < 0) { row -= 1; if (row >= 0) column = table.rows[row].cells.length - 1 }
  if (row < 0) return put(state, table, 0, 0, true)
  if (row >= table.rows.length) table.rows.push(emptyRow(table))
  return put(state, table, row, column, true)
}

/** Enter: the cell below. In an empty last row it ends the table instead. */
export function nextRow(state: EditorState): TransactionSpec | null {
  const { main } = state.selection
  if (!onlyCursor(state) || !main.empty) return null
  const line = state.doc.lineAt(main.head)
  const table = main.head === line.from ? null : tableAt(state)
  if (!table) return null
  const last = table.row === table.rows.length - 1
  if (last && table.row > 0 && table.rows[table.row].cells.every((cell) => !cell)) {
    const { prefix } = table.rows.pop()!
    const { text } = writeTable(table)
    const insert = `${text}\n${prefix.trimEnd()}\n${prefix}`
    return { changes: { from: table.from, to: table.to, insert }, selection: EditorSelection.cursor(table.from + insert.length), scrollIntoView: true, userEvent: 'input.table' }
  }
  if (last) table.rows.push(emptyRow(table))
  return put(state, table, table.row + 1, table.column, true)
}

export function tableSpec(state: EditorState, command: TableCommand): TransactionSpec | null {
  const table = tableAt(state)
  if (!table) return null
  let { row, column } = table
  const insertColumn = (at: number) => {
    table.align.splice(at, 0, '')
    for (const { cells } of table.rows) cells.splice(at, 0, '')
    column = at
  }
  // Cells beyond the header are not part of any column that can be changed.
  column = Math.min(column, table.align.length - 1)
  switch (command) {
    case 'row-above': row = Math.max(1, row); table.rows.splice(row, 0, emptyRow(table)); break
    case 'row-below': row += 1; table.rows.splice(row, 0, emptyRow(table)); break
    case 'delete-row':
      if (row === 0) return null
      table.rows.splice(row, 1)
      row = Math.min(row, table.rows.length - 1)
      break
    case 'column-left': insertColumn(column); break
    case 'column-right': insertColumn(column + 1); break
    case 'delete-column':
      if (table.align.length < 2) return null
      table.align.splice(column, 1)
      for (const { cells } of table.rows) cells.splice(column, 1)
      column = Math.min(column, table.align.length - 1)
      break
    case 'align-left': case 'align-center': case 'align-right': table.align[column] = command.slice(6) as Align; break
    case 'sort-up': case 'sort-down': {
      const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
      const [header, ...body] = table.rows
      const current = table.rows[row]
      const direction = command === 'sort-up' ? 1 : -1
      // Empty cells stay at the end either way.
      body.sort((a, b) => Number(!a.cells[column]) - Number(!b.cells[column]) || direction * collator.compare(a.cells[column], b.cells[column]))
      table.rows = [header, ...body]
      row = table.rows.indexOf(current)
      break
    }
    case 'tidy': break
  }
  return put(state, table, row, column, false)
}

const run = (make: (state: EditorState) => TransactionSpec | null) => (view: EditorView) => {
  const spec = make(view.state)
  if (spec) view.dispatch(view.state.update(spec))
  return spec !== null
}

export const tableKeys = [
  { key: 'Tab', run: run((state) => moveCell(state, 1)), shift: run((state) => moveCell(state, -1)) },
  { key: 'Enter', run: run(nextRow) },
]

export function runTable(view: EditorView, command: TableCommand) {
  run((state) => tableSpec(state, command))(view)
  view.focus()
}
