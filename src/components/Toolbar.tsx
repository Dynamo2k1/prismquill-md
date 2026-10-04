import { ChevronRight, Columns2, FileEdit, ListTree, Moon, PanelLeftClose, PanelLeftOpen, Save, Search, Sun, View } from 'lucide-react'
import { PrismLogo } from './PrismLogo'
import type { ViewMode } from '../types'

type ToolbarProps = {
  breadcrumb: string[]
  hasDocument: boolean
  dirty: boolean
  saving: boolean
  sidebarOpen: boolean
  outlineOpen: boolean
  dark: boolean
  mode: ViewMode
  onQuickOpen: () => void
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

export function Toolbar(props: ToolbarProps) {
  return (
    <header className="toolbar">
      <div className="toolbar-leading">
        <button className="icon-button" onClick={props.onToggleSidebar} title={`${props.sidebarOpen ? 'Hide' : 'Show'} sidebar (Ctrl+B)`} aria-label="Toggle sidebar">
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

      <button className="search-pill" onClick={props.onQuickOpen} aria-label="Quick Open">
        <Search size={14} />
        <span>Search files…</span>
        <kbd>Ctrl</kbd><kbd>P</kbd>
      </button>

      <div className="toolbar-actions">
        <div className="mode-switch" role="radiogroup" aria-label="Document mode">
          {modes.map(({ value, label, icon: Icon }) => (
            <button key={value} role="radio" aria-checked={props.mode === value} className={props.mode === value ? 'active' : ''} onClick={() => props.onMode(value)} title={label} aria-label={label}>
              <Icon size={14} /><span>{label}</span>
            </button>
          ))}
        </div>
        <button className={`icon-button ${props.outlineOpen ? 'toggled' : ''}`} onClick={props.onToggleOutline} title="Toggle outline (Ctrl+Shift+L)" aria-label="Toggle outline" aria-pressed={props.outlineOpen}>
          <ListTree size={17} />
        </button>
        <button className="icon-button" onClick={props.onToggleTheme} title="Toggle theme" aria-label="Toggle theme">
          {props.dark ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <button className={`save-button ${props.dirty ? 'primary' : ''}`} onClick={props.onSave} disabled={!props.hasDocument || !props.dirty || props.saving}>
          <Save size={14} /> {props.saving ? 'Saving…' : props.dirty ? 'Save' : 'Saved'}
        </button>
      </div>
    </header>
  )
}
