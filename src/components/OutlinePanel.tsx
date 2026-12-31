import { ListTree } from 'lucide-react'
import type { Heading } from '../types'

type Props = {
  headings: Heading[]
  activeIndex: number
  onSelect: (heading: Heading) => void
  children?: React.ReactNode
}

export function OutlinePanel({ headings, activeIndex, onSelect, children }: Props) {
  const minLevel = headings.reduce((min, heading) => Math.min(min, heading.level), 6)
  return (
    <aside className="outline" aria-label="Document outline">
      <div className="panel-title"><ListTree size={14} /> Outline</div>
      {headings.length === 0 ? (
        <p className="outline-empty">No headings in this document.</p>
      ) : (
        <nav className="outline-list">
          {headings.map((heading, index) => (
            <button
              key={`${heading.id ?? heading.line}-${index}`}
              className={`outline-item ${index === activeIndex ? 'active' : ''}`}
              style={{ paddingLeft: 12 + (heading.level - minLevel) * 12 }}
              onClick={() => onSelect(heading)}
              title={heading.text}
            >
              {heading.text}
            </button>
          ))}
        </nav>
      )}
      {children}
    </aside>
  )
}
