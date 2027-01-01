import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Keyboard, RotateCcw, X } from 'lucide-react'
import { useDialogFocus } from '../lib/focus'

/** A small modal with one text field; Electron has no window.prompt. */
export function InputDialog({ title, label, initialValue = '', confirmLabel, selectStem = false, choice, onSubmit, onClose }: {
  title: string
  label: string
  initialValue?: string
  confirmLabel: string
  /** Select only the part before the extension, like file managers do when renaming. */
  selectStem?: boolean
  /** A list to pick from below the text field; the first entry is the default. */
  choice?: { label: string; options: Array<[string, string]> }
  onSubmit: (value: string, chosen: string) => Promise<void> | void
  onClose: () => void
}) {
  const [value, setValue] = useState(initialValue)
  const [chosen, setChosen] = useState(choice?.options[0]?.[0] ?? '')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const form = useRef<HTMLFormElement>(null)
  useDialogFocus(form)

  useEffect(() => {
    const element = input.current
    if (!element) return
    element.focus()
    const dot = initialValue.lastIndexOf('.')
    if (selectStem && dot > 0) element.setSelectionRange(0, dot)
    else element.select()
  }, [initialValue, selectStem])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!value.trim() || busy) return
    setBusy(true)
    try { await onSubmit(value.trim(), chosen) } finally { setBusy(false) }
  }

  return (
    <div className="palette-backdrop" onMouseDown={onClose}>
      <form className="dialog" ref={form} role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => event.stopPropagation()} onSubmit={submit}
        onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); onClose() } }}>
        <h2>{title}</h2>
        <label>
          <span>{label}</span>
          <input ref={input} value={value} onChange={(event) => setValue(event.target.value)} spellCheck={false} />
        </label>
        {choice && (
          <label>
            <span>{choice.label}</span>
            <select value={chosen} onChange={(event) => setChosen(event.target.value)}>
              {choice.options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
            </select>
          </label>
        )}
        <div className="dialog-actions">
          <button type="button" className="ghost-button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary-button" disabled={!value.trim() || busy}>{confirmLabel}</button>
        </div>
      </form>
    </div>
  )
}

/** Shown above a document whose file changed or vanished on disk while it had unsaved edits. */
export function ChangedBanner({ kind, name, onReload, onKeep, onClose }: {
  kind: 'changed' | 'deleted'
  name: string
  onReload: () => void
  onKeep: () => void
  onClose: () => void
}) {
  return (
    <div className="changed-banner" role="alert">
      <AlertTriangle size={15} />
      <span>
        {kind === 'changed'
          ? <><strong>{name}</strong> changed on disk while you were editing.</>
          : <><strong>{name}</strong> was deleted or moved on disk.</>}
      </span>
      {kind === 'changed'
        ? <button className="banner-button" onClick={onReload}><RotateCcw size={13} /> Load disk version</button>
        : <button className="banner-button" onClick={onClose}><X size={13} /> Close tab</button>}
      <button className="banner-button primary" onClick={onKeep}>{kind === 'changed' ? 'Keep my edits' : 'Keep editing (save recreates it)'}</button>
    </div>
  )
}

export type ShortcutGroup = { title: string; items: Array<[string, string]> }

export function ShortcutSheet({ groups, onClose }: { groups: ShortcutGroup[]; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null)
  useDialogFocus(panel)
  useEffect(() => { panel.current?.focus() }, [])
  return (
    <div className="palette-backdrop" onMouseDown={onClose}>
      <div className="shortcut-sheet" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" tabIndex={-1} ref={panel}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); onClose() } }}>
        <header>
          <Keyboard size={17} />
          <h2>Keyboard shortcuts</h2>
          <button className="icon-button small" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </header>
        <div className="shortcut-grid">
          {groups.map((group) => (
            <section key={group.title}>
              <h3>{group.title}</h3>
              {group.items.map(([label, keys]) => (
                <div className="shortcut-row" key={label}>
                  <span>{label}</span>
                  {/^[a-z]/.test(keys)
                    ? <span className="shortcut-note">{keys}</span>
                    : <span className="shortcut-keys">{keys.split(' ').map((combo, index) => (
                      <span key={index}>{combo.split('+').map((key) => <kbd key={key}>{key}</kbd>)}</span>
                    ))}</span>}
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
