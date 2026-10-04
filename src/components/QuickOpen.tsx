import { useEffect, useMemo, useRef, useState } from 'react'
import { CornerDownLeft, FileText, Search } from 'lucide-react'
import { rankFuzzy } from '../lib/fuzzy'
import type { LibraryFile } from '../lib/tree'

type Props = {
  files: LibraryFile[]
  recentPaths: string[]
  onOpen: (path: string) => void
  onClose: () => void
}

function Highlighted({ text, indices, offset }: { text: string; indices: Set<number>; offset: number }) {
  return (
    <>
      {Array.from(text, (character, index) => indices.has(index + offset)
        ? <mark key={index}>{character}</mark>
        : <span key={index}>{character}</span>)}
    </>
  )
}

export function QuickOpen({ files, recentPaths, onOpen, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)

  const results = useMemo(() => {
    if (!query.trim()) {
      const byPath = new Map(files.map((file) => [file.path, file]))
      const recent = recentPaths.map((path) => byPath.get(path)).filter((file): file is LibraryFile => Boolean(file))
      const rest = files.filter((file) => !recentPaths.includes(file.path))
      return [...recent, ...rest].slice(0, 50).map((item) => ({ item, indices: new Set<number>() }))
    }
    return rankFuzzy(files, query, (file) => file.relativePath).map(({ item, match }) => ({ item, indices: new Set(match.indices) }))
  }, [files, query, recentPaths])

  useEffect(() => { input.current?.focus() }, [])
  useEffect(() => setSelected(0), [query])
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'Escape') { event.preventDefault(); onClose() }
    if (event.key === 'ArrowDown') { event.preventDefault(); setSelected((current) => Math.min(current + 1, results.length - 1)) }
    if (event.key === 'ArrowUp') { event.preventDefault(); setSelected((current) => Math.max(current - 1, 0)) }
    if (event.key === 'Enter' && results[selected]) { event.preventDefault(); onOpen(results[selected].item.path) }
    if (event.key === 'Tab') event.preventDefault()
  }

  return (
    <div className="palette-backdrop" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Quick Open" onMouseDown={(event) => event.stopPropagation()} onKeyDown={onKeyDown}>
        <label className="palette-input">
          <Search size={16} />
          <input
            ref={input}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search files by name or path…"
            aria-label="Search files"
            aria-controls="quick-open-results"
            aria-activedescendant={results[selected] ? `quick-open-${selected}` : undefined}
          />
          <kbd>Esc</kbd>
        </label>
        <div className="palette-results" id="quick-open-results" role="listbox" ref={list}>
          {!query.trim() && results.length > 0 && <div className="palette-group">{recentPaths.length > 0 ? 'Recently opened' : 'Files'}</div>}
          {results.map(({ item, indices }, index) => {
            const nameOffset = item.relativePath.length - item.name.length
            const folder = item.relativePath.slice(0, Math.max(nameOffset - 1, 0))
            return (
              <div
                key={item.path}
                id={`quick-open-${index}`}
                role="option"
                aria-selected={index === selected}
                className="palette-item"
                onMouseMove={() => setSelected(index)}
                onClick={() => onOpen(item.path)}
              >
                <FileText size={15} />
                <span className="palette-name"><Highlighted text={item.name} indices={indices} offset={nameOffset} /></span>
                <span className="palette-path">
                  {item.rootName}{folder && ' / '}<Highlighted text={folder} indices={indices} offset={0} />
                </span>
                {index === selected && <CornerDownLeft size={13} className="palette-enter" />}
              </div>
            )
          })}
          {results.length === 0 && <div className="palette-empty">No files match “{query}”</div>}
        </div>
        <div className="palette-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
          <span><kbd>Enter</kbd> open</span>
          <span>{files.length.toLocaleString()} files</span>
        </div>
      </div>
    </div>
  )
}
