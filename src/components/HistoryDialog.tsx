import { useEffect, useMemo, useRef, useState } from 'react'
import { History, RotateCcw, X } from 'lucide-react'
import { diffRows, type DiffRow } from '../lib/changes'
import { errorMessage } from '../lib/errors'
import { chooseWithArrows, useDialogFocus } from '../lib/focus'
import type { Version } from '../types'

type Props = {
  path: string
  name: string
  current: string
  /** Text to compare with at once: what the document held before another program changed it. */
  before?: string
  onRestore: (content: string) => void
  onClose: () => void
}

const SOURCE: Record<Version['source'], string> = {
  saved: 'Saved here', before: 'Before a change', outside: 'Changed by another program', discarded: 'Unsaved edits you discarded',
}
const CONTEXT = 3
const MAX_ROWS = 4000
const time = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** Leaves out long stretches of equal lines. */
function shorten(rows: DiffRow[]): Array<DiffRow | { kind: 'gap'; count: number }> {
  const near = new Uint8Array(rows.length)
  rows.forEach((row, index) => {
    if (row.kind !== 'same') near.fill(1, Math.max(0, index - CONTEXT), index + CONTEXT + 1)
  })
  const result: Array<DiffRow | { kind: 'gap'; count: number }> = []
  rows.forEach((row, index) => {
    const last = result.at(-1)
    if (near[index]) result.push(row)
    else if (last?.kind === 'gap') last.count += 1
    else result.push({ kind: 'gap', count: 1 })
  })
  return result
}

export function HistoryDialog({ path, name, current, before, onRestore, onClose }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const [versions, setVersions] = useState<Version[] | null>(null)
  const [selected, setSelected] = useState<string | null>(before === undefined ? null : 'before')
  const [content, setContent] = useState<string | null>(before ?? null)
  const [error, setError] = useState<string | null>(null)
  useDialogFocus(panel)
  useEffect(() => { panel.current?.focus() }, [])

  useEffect(() => {
    window.prismquill.listVersions(path).then((list) => {
      setVersions(list)
      setSelected((chosen) => chosen ?? list[0]?.id ?? null)
    }, (caught) => setError(errorMessage(caught, 'The versions could not be read.')))
  }, [path])

  useEffect(() => {
    if (!selected) return
    if (selected === 'before') { setContent(before ?? null); return }
    let cancelled = false
    window.prismquill.readVersion(path, selected).then((text) => { if (!cancelled) { setContent(text); setError(null) } }, (caught) => {
      if (!cancelled) { setContent(null); setError(errorMessage(caught, 'That version could not be read.')) }
    })
    return () => { cancelled = true }
  }, [before, path, selected])

  const rows = useMemo(() => content === null ? [] : diffRows(content, current), [content, current])
  const added = rows.filter((row) => row.kind === 'added').length
  const removed = rows.filter((row) => row.kind === 'removed').length
  const shown = useMemo(() => shorten(rows), [rows])

  const entry = (id: string, title: string, detail: string) => (
    <button key={id} role="option" aria-selected={selected === id} tabIndex={selected === id ? 0 : -1} className={`version ${selected === id ? 'active' : ''}`} onClick={() => setSelected(id)}>
      <span>{title}</span><small>{detail}</small>
    </button>
  )

  return (
    <div className="palette-backdrop" onMouseDown={onClose}>
      <div className="shortcut-sheet history-sheet" role="dialog" aria-modal="true" aria-label={`Version history of ${name}`} tabIndex={-1} ref={panel}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); onClose() } }}>
        <header>
          <History size={17} />
          <h2>Version history <span>{name}</span></h2>
          <button className="icon-button small" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </header>
        <div className="history-body">
          <div className="version-list" role="listbox" aria-label="Versions" onKeyDown={(event) => chooseWithArrows(event, '[role="option"]')}>
            {before !== undefined && entry('before', 'Before the last change', 'Made by another program')}
            {versions?.map((version) => entry(version.id, time.format(version.time), SOURCE[version.source]))}
          </div>
          <div className="version-diff">
            {error ? <p className="history-note">{error}</p>
              : versions?.length === 0 && before === undefined ? <p className="history-note">No earlier versions yet. One is kept each time you save, and when another program changes the file.</p>
              : content !== null && (
                <>
                  <div className="version-summary">
                    <span>{added + removed === 0 ? 'Same as the current text' : <>Since then: <b className="added">+{added}</b> <b className="removed">−{removed}</b> lines</>}</span>
                    <button className="primary-button" disabled={added + removed === 0} onClick={() => onRestore(content)}><RotateCcw size={13} /> Restore this version</button>
                  </div>
                  <div className="diff-rows" role="region" aria-label="Differences from the current text" tabIndex={0}>
                    {shown.slice(0, MAX_ROWS).map((row, index) => row.kind === 'gap'
                      ? <div key={index} className="diff-gap">{row.count} unchanged line{row.count === 1 ? '' : 's'}</div>
                      : (
                        <div key={index} className={`diff-row ${row.kind}`}>
                          <span className="diff-number">{row.newLine ?? row.oldLine}</span>
                          <span className="diff-sign">{row.kind === 'added' ? '+' : row.kind === 'removed' ? '−' : ''}</span>
                          <span className="diff-text">{row.text || ' '}</span>
                        </div>
                      ))}
                    {shown.length > MAX_ROWS && <div className="diff-gap">{shown.length - MAX_ROWS} more lines are not shown</div>}
                  </div>
                </>
              )}
          </div>
        </div>
      </div>
    </div>
  )
}
