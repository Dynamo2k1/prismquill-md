import { useEffect, useMemo, useRef, useState } from 'react'
import { CaseSensitive, ChevronRight, FileText, Regex, Replace, WholeWord, X } from 'lucide-react'
import { errorMessage } from '../lib/errors'
import { treeKeyDown, useTreeTabStop } from '../lib/focus'
import type { ReplaceResult, SearchRequest, SearchResponse, SearchResult } from '../types'

type Props = {
  /** Bumped by Ctrl+Shift+F so the input regains focus even when the panel is already open. */
  focusKey: number
  /** Search text given with the last focusKey, such as a tag that was clicked. */
  preset: string | null
  /** Changes whenever the library or saved files change, so results refresh. */
  refreshKey: string
  onOpenResult: (result: SearchResult) => void
  /** Asks, then replaces in all files but the excluded ones; null when nothing was done. */
  onReplace: (request: SearchRequest, excluded: string[]) => Promise<ReplaceResult | null>
  onUndoReplace: () => Promise<ReplaceResult | null>
}

type Options = { caseSensitive: boolean; wholeWord: boolean; regex: boolean }

function Snippet({ result }: { result: SearchResult }) {
  const before = result.text.slice(0, result.matchStart)
  const match = result.text.slice(result.matchStart, result.matchStart + result.matchLength)
  const after = result.text.slice(result.matchStart + result.matchLength)
  return <span className="search-snippet">{before.trimStart()}{result.replacement === undefined ? <mark>{match}</mark> : <><del>{match}</del><ins>{result.replacement}</ins></>}{after}</span>
}

export function SearchPanel({ focusKey, preset, refreshKey, onOpenResult, onReplace, onUndoReplace }: Props) {
  const [query, setQuery] = useState('')
  const [options, setOptions] = useState<Options>({ caseSensitive: false, wholeWord: false, regex: false })
  const [response, setResponse] = useState<SearchResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [replacing, setReplacing] = useState(false)
  const [replacement, setReplacement] = useState('')
  const [excluded, setExcluded] = useState<Set<string>>(new Set())
  const [working, setWorking] = useState(false)
  const [done, setDone] = useState<{ text: string; undo: boolean } | null>(null)
  const [round, setRound] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const tree = useRef<HTMLDivElement>(null)
  useTreeTabStop(tree)

  const [tags, setTags] = useState<Array<{ tag: string; count: number }>>([])
  useEffect(() => {
    if (preset !== null) { setQuery(preset); setOptions({ caseSensitive: false, wholeWord: false, regex: false }) }
    input.current?.focus()
    input.current?.select()
  }, [focusKey, preset])
  const idle = !query.trim()
  useEffect(() => {
    if (!idle) return
    let cancelled = false
    window.prismquill.noteTags().then((list) => { if (!cancelled) setTags(list) }, () => undefined)
    return () => { cancelled = true }
  }, [idle, refreshKey])

  useEffect(() => {
    if (!query.trim()) {
      setResponse(null)
      setError(null)
      return
    }
    let cancelled = false
    const timer = window.setTimeout(async () => {
      setBusy(true)
      try {
        const next = await window.prismquill.searchLibrary({ query, ...options, ...(replacing ? { replacement } : {}) })
        if (!cancelled) { setResponse(next); setError(null) }
      } catch (caught) {
        if (!cancelled) { setResponse(null); setError(errorMessage(caught, 'Search failed.')) }
      } finally {
        if (!cancelled) setBusy(false)
      }
    }, 180)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [query, options, refreshKey, replacing, replacement, round])
  useEffect(() => { setExcluded(new Set()) }, [query, options])

  async function change(run: () => Promise<ReplaceResult | null>, undo: boolean) {
    setWorking(true)
    try {
      const result = await run()
      if (!result) return
      const files = result.updated.length
      const skipped = result.skipped.length > 0 ? ` Left alone because they changed: ${result.skipped.join(', ')}.` : ''
      setDone({ text: `${undo ? 'Undid' : 'Replaced'} ${result.count.toLocaleString()} in ${files} file${files === 1 ? '' : 's'}.${skipped}`, undo: !undo && files > 0 })
      setRound((current) => current + 1)
    } finally { setWorking(false) }
  }

  const groups = useMemo(() => {
    const map = new Map<string, SearchResult[]>()
    for (const result of response?.results ?? []) {
      const list = map.get(result.path) ?? []
      list.push(result)
      map.set(result.path, list)
    }
    return [...map.entries()].filter(([path]) => !replacing || !excluded.has(path))
  }, [response, replacing, excluded])

  const shown = groups.reduce((sum, [, results]) => sum + results.length, 0)

  function toggle(option: keyof Options) {
    setOptions((current) => ({ ...current, [option]: !current[option] }))
  }

  return (
    <div className="search-panel">
      <div className="search-box">
        <input
          ref={input}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Escape') setQuery('') }}
          placeholder="Search in all files"
          aria-label="Search text in all files"
          spellCheck={false}
        />
        {query && <button className="search-clear" onClick={() => setQuery('')} aria-label="Clear search"><X size={13} /></button>}
        <div className="search-options">
          <button className={options.caseSensitive ? 'on' : ''} onClick={() => toggle('caseSensitive')} title="Match case" aria-label="Match case" aria-pressed={options.caseSensitive}><CaseSensitive size={15} /></button>
          <button className={options.wholeWord ? 'on' : ''} onClick={() => toggle('wholeWord')} title="Match whole word" aria-label="Match whole word" aria-pressed={options.wholeWord} disabled={options.regex}><WholeWord size={15} /></button>
          <button className={options.regex ? 'on' : ''} onClick={() => toggle('regex')} title="Use regular expression" aria-label="Use regular expression" aria-pressed={options.regex}><Regex size={15} /></button>
          <button className={replacing ? 'on' : ''} onClick={() => setReplacing(!replacing)} title="Replace in files" aria-label="Replace in files" aria-expanded={replacing}><Replace size={14} /></button>
        </div>
      </div>
      {replacing && (
        <form className="replace-box" onSubmit={(event) => { event.preventDefault(); void change(() => onReplace({ query, ...options, replacement }, [...excluded]), false) }}>
          <input value={replacement} onChange={(event) => setReplacement(event.target.value)} placeholder="Replace with" aria-label="Replace with" title={options.regex ? 'Use $1 for the first group and $& for the whole match' : undefined} spellCheck={false} maxLength={10_000} />
          <button className="ghost-button" type="submit" disabled={working || busy || groups.length === 0}>Replace all…</button>
        </form>
      )}
      {done && (
        <div className="replace-done" role="status">
          <span>{done.text}</span>
          {done.undo && <button className="ghost-button" disabled={working} onClick={() => void change(onUndoReplace, true)}>Undo</button>}
          <button className="search-clear" onClick={() => setDone(null)} aria-label="Dismiss"><X size={13} /></button>
        </div>
      )}
      <div className="search-summary" aria-live="polite">
        {error ? <span className="search-error">{error}</span>
          : busy && !response ? 'Searching…'
          : response ? `${shown.toLocaleString()}${response.truncated ? '+' : ''} result${shown === 1 ? '' : 's'} in ${groups.length} file${groups.length === 1 ? '' : 's'}`
          : 'Search the text of every Markdown file in the library.'}
      </div>
      {idle && tags.length > 0 && (
        <section className="tag-list" aria-label="Tags">
          <h3>Tags</h3>
          {tags.slice(0, 200).map(({ tag, count }) => <button key={tag} onClick={() => setQuery(`#${tag}`)}>#{tag} <span>{count}</span></button>)}
        </section>
      )}
      <div className="search-results" role="tree" aria-label="Search results" ref={tree} onKeyDown={treeKeyDown}>
        {groups.map(([path, results]) => {
          const open = !collapsed.has(path)
          const first = results[0]
          return (
            <div key={path} role="group">
              <div
                className="search-file"
                role="treeitem"
                aria-expanded={open}
                aria-level={1}
                data-name={first.name}
                tabIndex={-1}
                title={path}
                onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.click(); if (event.key === 'Delete' && replacing) setExcluded((current) => new Set(current).add(path)) }}
                onClick={() => setCollapsed((current) => { const next = new Set(current); if (open) next.add(path); else next.delete(path); return next })}
              >
                <ChevronRight size={13} className={`chevron ${open ? 'open' : ''}`} />
                <FileText size={14} className="tree-icon" />
                <span className="search-file-name">{first.name}</span>
                <span className="search-file-path">{first.rootName}{first.relativePath !== first.name ? ` / ${first.relativePath.slice(0, -first.name.length - 1)}` : ''}</span>
                <span className="count-badge">{results.length}</span>
                {replacing && <button className="search-exclude" tabIndex={-1} onClick={(event) => { event.stopPropagation(); setExcluded((current) => new Set(current).add(path)) }} title="Leave this file out" aria-label={`Leave ${first.name} out`}><X size={13} /></button>}
              </div>
              {open && results.map((result) => (
                <div
                  key={`${result.line}:${result.column}`}
                  className="search-hit"
                  role="treeitem"
                  aria-level={2}
                  tabIndex={-1}
                  onClick={() => onOpenResult(result)}
                  onKeyDown={(event) => { if (event.key === 'Enter') onOpenResult(result) }}
                >
                  <span className="search-line">{result.line}</span>
                  <Snippet result={result} />
                  {Boolean(result.more) && <span className="count-badge" title={`${result.more} more on this line`}>+{result.more}</span>}
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}
