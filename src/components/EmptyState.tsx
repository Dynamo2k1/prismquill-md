import { ArrowRight, Clock3, FileText, FolderOpen, Sparkles, Trash2 } from 'lucide-react'
import { PrismLogo } from './PrismLogo'
import type { RecentItem } from '../types'

type Props = {
  recent: RecentItem[]
  onOpenFile: () => void
  onOpenFolder: () => void
  onOpenTour: () => void
  onOpenRecent: (item: RecentItem) => void
  onClearRecent: () => void
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })

export function timeAgo(timestamp: number, now = Date.now()) {
  const seconds = Math.round((timestamp - now) / 1000)
  const steps: Array<[Intl.RelativeTimeFormatUnit, number]> = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]]
  for (const [unit, size] of steps) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit)
  }
  return 'just now'
}

export function EmptyState({ recent, onOpenFile, onOpenFolder, onOpenTour, onOpenRecent, onClearRecent }: Props) {
  return (
    <main className="welcome">
      <div className="welcome-content">
        <div className="welcome-mark"><PrismLogo compact /></div>
        <h1>PrismQuill <span>MD</span></h1>
        <p>A focused, local-first Markdown library. Open files and folders side by side, read them beautifully, and edit the source.</p>
        <div className="open-cards">
          <button onClick={onOpenFolder}>
            <span className="card-icon"><FolderOpen size={20} /></span>
            <span className="card-text"><strong>Open folder</strong><small>Browse a whole library</small></span>
            <kbd>Ctrl ⇧ O</kbd>
          </button>
          <button onClick={onOpenFile}>
            <span className="card-icon"><FileText size={20} /></span>
            <span className="card-text"><strong>Open file</strong><small>Read a single document</small></span>
            <kbd>Ctrl O</kbd>
          </button>
        </div>
        <button className="tour-link" onClick={onOpenTour}>
          <Sparkles size={14} /> New here? Take the feature tour — diagrams, math, callouts and more
        </button>

        {recent.length > 0 && (
          <section className="recent-section">
            <div className="recent-heading">
              <span><Clock3 size={13} /> Recent</span>
              <button onClick={onClearRecent}><Trash2 size={12} /> Clear</button>
            </div>
            <div className="recent-list">
              {recent.map((item) => (
                <button key={item.path} onClick={() => onOpenRecent(item)}>
                  {item.kind === 'directory' ? <FolderOpen size={16} className="folder" /> : <FileText size={16} />}
                  <span className="recent-text"><strong>{item.name}</strong><small>{item.path}</small></span>
                  <time>{timeAgo(item.lastOpened)}</time>
                  <ArrowRight size={14} className="recent-arrow" />
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  )
}
