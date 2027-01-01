import { Circle, Zap } from 'lucide-react'
import { useSettled } from '../hooks/useSettled'
import { countText } from '../lib/countText'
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

const ENCODING_LABEL: Record<string, string> = {
  'utf-8': 'UTF-8', 'utf-8-bom': 'UTF-8 with BOM', 'utf-16le': 'UTF-16 LE', 'utf-16be': 'UTF-16 BE', 'windows-1252': 'Windows-1252',
}

export function StatusBar({ tab, rootName, dirty, mode, cursor, autosave, onToggleAutosave }: Props) {
  const content = tab.draft
  const { lines, words } = useSettled(content, tab.path, countText).result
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
        <span title="Encoding and line endings are kept exactly as they are in the file">{ENCODING_LABEL[tab.encoding] ?? tab.encoding} · {tab.eol}</span>
      </div>
    </footer>
  )
}
