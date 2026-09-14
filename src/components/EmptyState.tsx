import { Clock3, FileText, FolderOpen, Sparkles, Trash2 } from 'lucide-react'
import { PrismLogo } from './PrismLogo'
import type { RecentItem } from '../types'

type Props = {
  recent: RecentItem[]
  onOpenFile: () => void
  onOpenFolder: () => void
  onOpenRecent: (item: RecentItem) => void
  onClearRecent: () => void
}

export function EmptyState({ recent, onOpenFile, onOpenFolder, onOpenRecent, onClearRecent }: Props) {
  return (
    <main className="welcome">
      <div className="welcome-glow" />
      <div className="welcome-content">
        <PrismLogo compact />
        <span className="eyebrow"><Sparkles size={14} /> Local-first Markdown workspace</span>
        <h1>Read the structure.<br />Edit the source.</h1>
        <p>Open one Markdown document or an entire folder. PrismQuill keeps the library beside a polished GitHub-style preview.</p>
        <div className="open-cards">
          <button onClick={onOpenFolder}><FolderOpen size={24} /><span><strong>Open a folder</strong><small>Browse every Markdown file</small></span></button>
          <button onClick={onOpenFile}><FileText size={24} /><span><strong>Open a file</strong><small>Focus on one document</small></span></button>
        </div>
        <div className="shortcut-row"><kbd>Ctrl</kbd><span>+</span><kbd>O</kbd><span>file</span><kbd>Ctrl</kbd><span>+</span><kbd>Shift</kbd><span>+</span><kbd>O</kbd><span>folder</span></div>

        {recent.length > 0 && (
          <section className="recent-section">
            <div className="recent-heading"><span><Clock3 size={15} /> Recent</span><button onClick={onClearRecent}><Trash2 size={14} /> Clear</button></div>
            <div className="recent-list">
              {recent.map((item) => (
                <button key={item.path} onClick={() => onOpenRecent(item)}>
                  {item.kind === 'directory' ? <FolderOpen size={17} /> : <FileText size={17} />}
                  <span><strong>{item.name}</strong><small>{item.path}</small></span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  )
}
