import { diffLines } from 'diff'

/** Lines `from`–`to` (1-based) of the new text differ. When text was only removed, `to` is `from - 1`. */
export type LineChange = { from: number; to: number; removed: number }

export type DiffRow = { kind: 'same' | 'added' | 'removed'; text: string; oldLine?: number; newLine?: number }

const LIMITS = { timeout: 400 }

const splitLines = (value: string) => {
  const lines = value.split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines
}

// The last line is compared as a full line, so adding text after it does not mark it as changed.
const complete = (value: string) => value === '' || value.endsWith('\n') ? value : `${value}\n`

/** Null when the texts are too different to compare in reasonable time. */
function compare(before: string, after: string) {
  return diffLines(complete(before), complete(after), LIMITS) ?? null
}

export function changedLines(before: string, after: string): LineChange[] {
  const parts = compare(before, after)
  if (!parts) return [{ from: 1, to: splitLines(after).length, removed: splitLines(before).length }]
  const changes: LineChange[] = []
  let line = 1
  let open: LineChange | null = null
  for (const part of parts) {
    const count = splitLines(part.value).length
    if (!part.added && !part.removed) { open = null; line += count; continue }
    if (!open) { open = { from: line, to: line - 1, removed: 0 }; changes.push(open) }
    if (part.added) { line += count; open.to = line - 1 } else open.removed += count
  }
  return changes
}

export function diffRows(before: string, after: string): DiffRow[] {
  const parts = compare(before, after) ?? [{ removed: true, added: false, value: complete(before) }, { added: true, removed: false, value: complete(after) }]
  let oldLine = 1
  let newLine = 1
  return parts.flatMap((part) => splitLines(part.value).map((text): DiffRow => {
    if (part.added) return { kind: 'added', text, newLine: newLine++ }
    if (part.removed) return { kind: 'removed', text, oldLine: oldLine++ }
    return { kind: 'same', text, oldLine: oldLine++, newLine: newLine++ }
  }))
}

/** Marks the smallest rendered blocks that hold changed lines, and returns the first block of each change. */
export function markChanges(article: HTMLElement, changes: LineChange[]): HTMLElement[] {
  for (const element of article.querySelectorAll('.changed-block, .removed-block')) element.classList.remove('changed-block', 'removed-block')
  if (changes.length === 0) return []
  const byLine = new Map<number, HTMLElement>()
  // Later elements are nested deeper, so each line ends up with its smallest block.
  for (const element of article.querySelectorAll<HTMLElement>('[data-line]')) byLine.set(Number(element.dataset.line), element)
  const lines = [...byLine.keys()].sort((a, b) => a - b)
  if (lines.length === 0) return []
  const holding = (line: number) => byLine.get(lines.findLast((start) => start <= line) ?? lines[0])!
  return changes.map(({ from, to }) => {
    if (to < from) {
      const element = holding(from)
      element.classList.add('removed-block')
      return element
    }
    const blocks = new Set([holding(from), ...lines.filter((line) => line >= from && line <= to).map((line) => byLine.get(line)!)])
    for (const block of blocks) block.classList.add('changed-block')
    return [...blocks][0]
  })
}
