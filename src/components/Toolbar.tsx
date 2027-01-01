import { useEffect, useRef, useState } from 'react'
import { ChevronRight, Columns2, Command, Download, FileCode2, FileEdit, FileText, FileType2, ListTree, Maximize2, Moon, PanelLeftClose, PanelLeftOpen, Save, Search, Sun, View } from 'lucide-react'
import { PrismLogo } from './PrismLogo'
import { chooseWithArrows } from '../lib/focus'
import type { ExportFormat, ViewMode } from '../types'

type ToolbarProps = {
  breadcrumb: string[]
  hasDocument: boolean
  dirty: boolean
  saving: boolean
  sidebarOpen: boolean
  outlineOpen: boolean
  dark: boolean
  mode: ViewMode
  exporting: boolean
  onQuickOpen: () => void
  onCommandPalette: () => void
  onToggleFocus: () => void
  onExport: (format: ExportFormat) => void
  onSave: () => void
  onToggleSidebar: () => void
  onToggleOutline: () => void
  onToggleTheme: () => void
  onMode: (mode: ViewMode) => void
}

const modes: Array<{ value: ViewMode; label: string; icon: typeof View }> = [
  { value: 'preview', label: 'Preview', icon: View },
  { value: 'split', label: 'Split', icon: Columns2 },
  { value: 'edit', label: 'Edit', icon: FileEdit },
]

function ExportMenu({ disabled, busy, onExport }: { disabled: boolean; busy: boolean; onExport: (format: ExportFormat) => void }) {
  const [open, setOpen] = useState(false)
  const wrapper = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => { if (!wrapper.current?.contains(event.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])
  return (
    <div className="export-menu" ref={wrapper}>
      <button className={`icon-button ${busy ? 'busy' : ''}`} onClick={() => setOpen(!open)} disabled={disabled || busy} title="Export" aria-label="Export" aria-expanded={open}>
        <Download size={17} />
      </button>
      {open && (
        <div className="dropdown" role="menu">
          <button role="menuitem" onClick={() => { setOpen(false); onExport('pdf') }}><FileText size={14} /> Export as PDF…</button>
          <button role="menuitem" onClick={() => { setOpen(false); onExport('docx') }}><FileType2 size={14} /> Export as Word…</button>
          <button role="menuitem" onClick={() => { setOpen(false); onExport('html') }}><FileCode2 size={14} /> Export as HTML…</button>
        </div>
      )}
    </div>
  )
}

export function Toolbar(props: ToolbarProps) {
  return (
    <header className="toolbar">
      <div className="toolbar-leading">
        <button className="icon-button" onClick={props.onToggleSidebar} title={`${props.sidebarOpen ? 'Hide' : 'Show'} sidebar (Ctrl+\\)`} aria-label="Toggle sidebar">
          {props.sidebarOpen ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
        </button>
        <PrismLogo />
        {props.breadcrumb.length > 0 && (
          <nav className="breadcrumb" aria-label="Document path">
            {props.breadcrumb.map((part, index) => (
              <span key={`${part}-${index}`} className={index === props.breadcrumb.length - 1 ? 'current' : ''}>
                {index > 0 && <ChevronRight size={12} className="breadcrumb-separator" />}
                {part}
              </span>
            ))}
          </nav>
        )}
      </div>

      <div className="toolbar-center">
      <button className="search-pill" onClick={props.onQuickOpen}>
        <Search size={14} />
        <span>Search files…</span>
        <kbd>Ctrl</kbd><kbd>P</kbd>
      </button>
      <button className="icon-button command-button" onClick={props.onCommandPalette} title="Command palette (Ctrl+Shift+P)" aria-label="Command palette">
        <Command size={15} />
      </button>
      </div>

      <div className="toolbar-actions">
        <div className="mode-switch" role="radiogroup" aria-label="Document mode" onKeyDown={(event) => chooseWithArrows(event, '[role="radio"]')}>
          {modes.map(({ value, label, icon: Icon }) => (
            <button key={value} role="radio" aria-checked={props.mode === value} tabIndex={props.mode === value ? 0 : -1} className={props.mode === value ? 'active' : ''} onClick={() => props.onMode(value)} title={label} aria-label={label}>
              <Icon size={14} /><span>{label}</span>
            </button>
          ))}
        </div>
        <button className={`icon-button ${props.outlineOpen ? 'toggled' : ''}`} onClick={props.onToggleOutline} title="Toggle outline (Ctrl+Shift+L)" aria-label="Toggle outline" aria-pressed={props.outlineOpen}>
          <ListTree size={17} />
        </button>
        <ExportMenu disabled={!props.hasDocument} busy={props.exporting} onExport={props.onExport} />
        <button className="icon-button focus-button" onClick={props.onToggleFocus} disabled={!props.hasDocument} title="Focus mode (Ctrl+Shift+Enter)" aria-label="Focus mode">
          <Maximize2 size={16} />
        </button>
        <button className="icon-button" onClick={props.onToggleTheme} title="Toggle theme" aria-label="Toggle theme">
          {props.dark ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <button className={`save-button ${props.dirty ? 'primary' : ''}`} onClick={props.onSave} disabled={!props.hasDocument || !props.dirty || props.saving} aria-label={props.saving ? 'Saving…' : props.dirty ? 'Save' : 'Saved'}>
          <Save size={14} /> <span className="save-label">{props.saving ? 'Saving…' : props.dirty ? 'Save' : 'Saved'}</span>
        </button>
      </div>
    </header>
  )
}
