import { Circle, Zap } from 'lucide-react'
import type { CursorPosition, Tab, ViewMode } from '../types'

type Props = {
  tab: Tab
  rootName?: string
  dirty: boolean
  mode: ViewMode
  cursor: CursorPosition | null
  autosave: boolean
  onToggleAutosave: () => void
}

const MODE_LABEL: Record<ViewMode, string> = { preview: 'Preview', split: 'Split', edit: 'Edit' }

export function StatusBar({ tab, rootName, dirty, mode, cursor, autosave, onToggleAutosave }: Props) {
  const content = tab.draft
  const lines = content.split('\n').length
  const words = content.trim() ? content.trim().split(/\s+/).length : 0
  const minutes = Math.max(1, Math.round(words / 230))
  return (
    <footer className="statusbar">
      <div className="status-group">
        <span className={dirty ? 'dirty-state' : 'saved-state'}><Circle size={7} fill="currentColor" /> {dirty ? 'Modified' : 'Saved'}</span>
        <span className="status-path" title={tab.path}>{rootName && rootName !== tab.name ? `${rootName} / ` : ''}{tab.relativePath}</span>
      </div>
      <div className="status-group">
        <button className={`status-toggle ${autosave ? 'on' : ''}`} onClick={onToggleAutosave} title={autosave ? 'Autosave is on — click to turn it off' : 'Autosave is off — click to turn it on'}>
          <Zap size={11} /> Autosave {autosave ? 'on' : 'off'}
        </button>
        {mode !== 'preview' && cursor && <span className="numeric">Ln {cursor.line}, Col {cursor.column}</span>}
        <span className="numeric">{words.toLocaleString()} words</span>
        <span className="numeric">{lines.toLocaleString()} lines</span>
        <span>{minutes} min read</span>
        <span>{MODE_LABEL[mode]}</span>
        <span>Markdown · UTF-8 · {content.includes('\r\n') ? 'CRLF' : 'LF'}</span>
      </div>
    </footer>
  )
}
