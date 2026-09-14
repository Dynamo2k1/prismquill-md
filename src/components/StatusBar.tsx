import { Circle, GitBranch, Rows3 } from 'lucide-react'
import type { MarkdownDocument } from '../types'

export function StatusBar({ document, content, dirty }: { document: MarkdownDocument; content: string; dirty: boolean }) {
  const lines = content.split('\n').length
  const words = content.trim() ? content.trim().split(/\s+/).length : 0
  return (
    <footer className="statusbar">
      <div><GitBranch size={13} /><span title={document.path}>{document.relativePath}</span></div>
      <div>
        <span>{words.toLocaleString()} words</span>
        <span>{content.length.toLocaleString()} chars</span>
        <span><Rows3 size={13} /> {lines.toLocaleString()} lines</span>
        <span className={dirty ? 'dirty-state' : 'saved-state'}><Circle size={8} fill="currentColor" /> {dirty ? 'Modified' : 'Saved'}</span>
      </div>
    </footer>
  )
}
