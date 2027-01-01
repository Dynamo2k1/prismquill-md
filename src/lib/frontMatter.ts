export type FrontMatter = {
  /** Simple `key: value` pairs in source order; nested YAML is shown as raw text. */
  entries: Array<[string, string]>
  /** Number of source lines the block occupies, including both fences. */
  lineCount: number
  /** The document with the front matter replaced by blank lines, so line numbers stay aligned. */
  body: string
}

const FENCE = /^---[ \t]*$/

/** Tells metadata from a document that merely starts with a horizontal rule, whose text must stay visible. */
function looksLikeYaml(lines: string[]) {
  if (lines.length === 0) return true
  if (!lines[0].trim()) return false
  return lines.every((line) => /^(?:\s|#|-\s|-$|$|["']?[\p{L}\p{N}_][^:#]*["']?\s*:(?:\s|$))/u.test(line)) && lines.some((line) => /^[^\s#-][^:]*:(?:\s|$)/.test(line))
}

/** Splits a leading YAML front matter block off a Markdown document. */
export function parseFrontMatter(source: string): FrontMatter | null {
  // Most documents have none, and this runs while typing.
  if (!source.startsWith('---')) return null
  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  const lines = source.split(/\r?\n/)
  if (lines.length < 2 || !FENCE.test(lines[0])) return null
  const end = lines.findIndex((line, index) => index > 0 && (FENCE.test(line) || /^\.\.\.[ \t]*$/.test(line)))
  if (end < 0 || !looksLikeYaml(lines.slice(1, end))) return null

  const entries: Array<[string, string]> = []
  for (const line of lines.slice(1, end)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    const match = /^([A-Za-z0-9_][\w .-]*?)\s*:\s*(.*)$/.exec(line)
    if (match && !/^\s/.test(line)) entries.push([match[1], unquote(match[2])])
    else if (entries.length > 0) {
      const last = entries[entries.length - 1]
      const item = line.trim().replace(/^-\s*/, '')
      last[1] = last[1] ? `${last[1]}, ${unquote(item)}` : unquote(item)
    }
  }

  const lineCount = end + 1
  const body = [...Array.from({ length: lineCount }, () => ''), ...lines.slice(lineCount)].join(newline)
  return { entries, lineCount, body }
}

function unquote(value: string): string {
  const trimmed = value.trim()
  if (/^\[.*\]$/.test(trimmed)) return trimmed.slice(1, -1).split(',').map((item): string => unquote(item)).filter(Boolean).join(', ')
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) return trimmed.slice(1, -1)
  return trimmed
}
