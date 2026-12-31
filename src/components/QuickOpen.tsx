import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, CornerDownLeft, FileText, Hash, Search, Terminal } from 'lucide-react'
import { rankFuzzy } from '../lib/fuzzy'
import type { LibraryFile } from '../lib/tree'

export type PaletteCommand = {
  id: string
  label: string
  group: string
  shortcut?: string
  run: () => void
}

type Props = {
  files: LibraryFile[]
  recentPaths: string[]
  commands: PaletteCommand[]
  /** Start with this text, e.g. '>' to open straight into commands. */
  initialQuery?: string
  onOpen: (path: string) => void
  onGoToLine?: (line: number) => void
  onClose: () => void
}

type Row =
  | { kind: 'file'; key: string; item: LibraryFile; indices: Set<number> }
  | { kind: 'command'; key: string; item: PaletteCommand; indices: Set<number> }
  | { kind: 'line'; key: string; line: number }

function Highlighted({ text, indices, offset }: { text: string; indices: Set<number>; offset: number }) {
  return (
    <>
      {Array.from(text, (character, index) => indices.has(index + offset)
        ? <mark key={index}>{character}</mark>
        : <span key={index}>{character}</span>)}
    </>
  )
}

export function QuickOpen({ files, recentPaths, commands, initialQuery = '', onOpen, onGoToLine, onClose }: Props) {
  const [query, setQuery] = useState(initialQuery)
  const [selected, setSelected] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)

  const commandMode = query.startsWith('>')
  const lineMode = query.startsWith(':')

  const results = useMemo<Row[]>(() => {
    if (commandMode) {
      const needle = query.slice(1).trim()
      if (!needle) return commands.map((item) => ({ kind: 'command', key: item.id, item, indices: new Set<number>() }))
      return rankFuzzy(commands, needle, (command) => command.label, 100)
        .map(({ item, match }) => ({ kind: 'command', key: item.id, item, indices: new Set(match.indices) }))
    }
    if (lineMode) {
      const line = Number.parseInt(query.slice(1), 10)
      return Number.isFinite(line) && line > 0 && onGoToLine ? [{ kind: 'line', key: 'line', line }] : []
    }
    if (!query.trim()) {
      const byPath = new Map(files.map((file) => [file.path, file]))
      const recent = recentPaths.map((path) => byPath.get(path)).filter((file): file is LibraryFile => Boolean(file))
      const rest = files.filter((file) => !recentPaths.includes(file.path))
      return [...recent, ...rest].slice(0, 50).map((item) => ({ kind: 'file', key: item.path, item, indices: new Set<number>() }))
    }
    return rankFuzzy(files, query, (file) => file.relativePath).map(({ item, match }) => ({ kind: 'file', key: item.path, item, indices: new Set(match.indices) }))
  }, [commandMode, commands, files, lineMode, onGoToLine, query, recentPaths])

  function choose(row: Row | undefined) {
    if (!row) return
    if (row.kind === 'file') onOpen(row.item.path)
    else if (row.kind === 'line') { onGoToLine?.(row.line); onClose() }
    else { onClose(); row.item.run() }
  }

  useEffect(() => { input.current?.focus() }, [])
  useEffect(() => setSelected(0), [query])
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'Escape') { event.preventDefault(); onClose() }
    if (event.key === 'ArrowDown') { event.preventDefault(); setSelected((current) => Math.min(current + 1, results.length - 1)) }
    if (event.key === 'ArrowUp') { event.preventDefault(); setSelected((current) => Math.max(current - 1, 0)) }
    if (event.key === 'Enter' && results[selected]) { event.preventDefault(); choose(results[selected]) }
    if (event.key === 'Tab') event.preventDefault()
  }

  return (
    <div className="palette-backdrop" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-modal="true" aria-label={commandMode ? 'Command palette' : 'Quick Open'} onMouseDown={(event) => event.stopPropagation()} onKeyDown={onKeyDown}>
        <label className="palette-input">
          {commandMode ? <ChevronRight size={16} /> : <Search size={16} />}
          <input
            ref={input}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={commandMode ? 'Run a command…' : 'Search files…  (> commands, : go to line)'}
            aria-label={commandMode ? 'Search commands' : 'Search files'}
            aria-controls="quick-open-results"
            aria-activedescendant={results[selected] ? `quick-open-${selected}` : undefined}
          />
          <kbd>Esc</kbd>
        </label>
        <div className="palette-results" id="quick-open-results" role="listbox" aria-label="Results" ref={list}>
          {!query.trim() && results.length > 0 && <div className="palette-group">{recentPaths.length > 0 ? 'Recently opened' : 'Files'}</div>}
          {results.map((row, index) => {
            const common = {
              id: `quick-open-${index}`,
              role: 'option',
              'aria-selected': index === selected,
              className: 'palette-item',
              onMouseMove: () => setSelected(index),
              onClick: () => choose(row),
            } as const
            if (row.kind === 'line') {
              return (
                <div key={row.key} {...common}>
                  <Hash size={15} />
                  <span className="palette-name">Go to line {row.line}</span>
                  <CornerDownLeft size={13} className="palette-enter" />
                </div>
              )
            }
            if (row.kind === 'command') {
              return (
                <div key={row.key} {...common}>
                  <Terminal size={15} />
                  <span className="palette-name"><Highlighted text={row.item.label} indices={row.indices} offset={0} /></span>
                  <span className="palette-path">{row.item.group}</span>
                  {row.item.shortcut && <span className="palette-shortcut">{row.item.shortcut.split('+').map((key) => <kbd key={key}>{key}</kbd>)}</span>}
                </div>
              )
            }
            const { item, indices } = row
            const nameOffset = item.relativePath.length - item.name.length
            const folder = item.relativePath.slice(0, Math.max(nameOffset - 1, 0))
            return (
              <div key={row.key} {...common}>
                <FileText size={15} />
                <span className="palette-name"><Highlighted text={item.name} indices={indices} offset={nameOffset} /></span>
                <span className="palette-path">
                  {item.rootName}{folder && ' / '}<Highlighted text={folder} indices={indices} offset={0} />
                </span>
                {index === selected && <CornerDownLeft size={13} className="palette-enter" />}
              </div>
            )
          })}
          {results.length === 0 && (
            <div className="palette-empty">
              {commandMode ? `No commands match “${query.slice(1).trim()}”` : lineMode ? 'Type a line number, then press Enter' : `No files match “${query}”`}
            </div>
          )}
        </div>
        <div className="palette-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
          <span><kbd>Enter</kbd> {commandMode ? 'run' : 'open'}</span>
          <span>{commandMode ? `${commands.length} commands` : `${files.length.toLocaleString()} files`}</span>
        </div>
      </div>
    </div>
  )
}
