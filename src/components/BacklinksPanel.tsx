import { useEffect, useState } from 'react'
import { ChevronRight, Link2 } from 'lucide-react'
import type { Backlink } from '../types'

type Props = {
  path: string
  /** Changes when files changed, so the list is read again. */
  refreshKey: string
  onOpen: (link: Backlink) => void
}

/** Lists the documents that link to the one on screen. */
export function BacklinksPanel({ path, refreshKey, onOpen }: Props) {
  const [links, setLinks] = useState<{ path: string; list: Backlink[] } | null>(null)
  const [open, setOpen] = useState(true)

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      window.prismquill.backlinks(path).then((list) => { if (!cancelled) setLinks({ path, list }) }, () => undefined)
    }, 150)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [path, refreshKey])

  const list = links?.path === path ? links.list : []
  return (
    <section className="backlinks" aria-label="Documents that link here">
      <button className="section-toggle panel-title" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Link2 size={14} /> Linked from <span className="count-badge">{list.length}</span>
        <ChevronRight size={12} className={`chevron ${open ? 'open' : ''}`} />
      </button>
      {open && (list.length === 0
        ? <p className="outline-empty">No other document links here.</p>
        : (
          <div className="backlink-list">
            {list.slice(0, 300).map((link) => (
              <button key={`${link.path}:${link.line}`} className="backlink" onClick={() => onOpen(link)} title={`${link.relativePath}, line ${link.line}`}>
                <span>{link.name.replace(/\.(?:md|markdown)$/i, '')}</span><small>{link.text}</small>
              </button>
            ))}
            {list.length > 300 && <p className="outline-empty">and {(list.length - 300).toLocaleString()} more</p>}
          </div>
        ))}
    </section>
  )
}
