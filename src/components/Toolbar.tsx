import { Columns2, FileEdit, FilePlus2, FolderOpen, Menu, Moon, PanelLeftClose, PanelLeftOpen, RefreshCw, Save, Sun, View } from 'lucide-react'
import { PrismLogo } from './PrismLogo'
import type { ViewMode } from '../types'

type ToolbarProps = {
  workspaceName?: string
  activeName?: string
  dirty: boolean
  saving: boolean
  sidebarOpen: boolean
  dark: boolean
  mode: ViewMode
  onOpenFile: () => void
  onOpenFolder: () => void
  onRefresh: () => void
  onSave: () => void
  onToggleSidebar: () => void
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
        <button className="icon-button sidebar-toggle" onClick={props.onToggleSidebar} title={props.sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}>
          {props.sidebarOpen ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
        </button>
        <PrismLogo />
        <div className="workspace-title">
          <strong>{props.activeName ?? 'Library'}</strong>
          <span>{props.workspaceName ?? 'Open a Markdown file or folder'}</span>
        </div>
      </div>

      <div className="toolbar-actions">
        <button className="icon-button" onClick={props.onOpenFile} title="Open Markdown (Ctrl+O)"><FilePlus2 size={18} /></button>
        <button className="icon-button" onClick={props.onOpenFolder} title="Open folder (Ctrl+Shift+O)"><FolderOpen size={18} /></button>
        <button className="icon-button" onClick={props.onRefresh} title="Refresh library"><RefreshCw size={17} /></button>
        <span className="toolbar-divider" />
        <div className="mode-switch" aria-label="Document mode">
          {modes.map(({ value, label, icon: Icon }) => (
            <button key={value} className={props.mode === value ? 'active' : ''} onClick={() => props.onMode(value)} title={label} aria-label={label}>
              <Icon size={16} /><span>{label}</span>
            </button>
          ))}
        </div>
        <button className="icon-button" onClick={props.onToggleTheme} title="Toggle theme">
          {props.dark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <button className="save-button" onClick={props.onSave} disabled={!props.dirty || props.saving}>
          <Save size={16} /> {props.saving ? 'Saving…' : props.dirty ? 'Save' : 'Saved'}
        </button>
      </div>
      <button className="mobile-menu icon-button" aria-label="Menu"><Menu size={18} /></button>
    </header>
  )
}
