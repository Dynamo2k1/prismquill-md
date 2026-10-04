import { useEffect, useMemo, useRef } from 'react'
import { FileText, X } from 'lucide-react'
import type { Tab } from '../types'
import { isDirty } from '../hooks/useTabs'

type Props = {
  tabs: Tab[]
  activePath: string | null
  onSelect: (path: string) => void
  onClose: (path: string) => void
  onPin: (path: string) => void
}

function parentName(path: string) {
  const parts = path.split(/[\\/]/)
  return parts.at(-2) ?? ''
}

export function TabBar({ tabs, activePath, onSelect, onClose, onPin }: Props) {
  const strip = useRef<HTMLDivElement>(null)
  const duplicates = useMemo(() => {
    const counts = new Map<string, number>()
    for (const tab of tabs) counts.set(tab.name, (counts.get(tab.name) ?? 0) + 1)
    return counts
  }, [tabs])

  useEffect(() => {
    strip.current?.querySelector<HTMLElement>('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activePath, tabs.length])

  if (tabs.length === 0) return null

  return (
    <div className="tab-bar" ref={strip} role="tablist" aria-label="Open documents" onWheel={(event) => {
      if (strip.current && event.deltaY !== 0) strip.current.scrollLeft += event.deltaY
    }}>
      {tabs.map((tab) => {
        const dirty = isDirty(tab)
        const active = tab.path === activePath
        return (
          <div
            key={tab.path}
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            className={`tab ${active ? 'active' : ''} ${tab.preview ? 'preview' : ''} ${dirty ? 'dirty' : ''}`}
            title={tab.path}
            onClick={() => onSelect(tab.path)}
            onDoubleClick={() => onPin(tab.path)}
            onAuxClick={(event) => { if (event.button === 1) { event.preventDefault(); onClose(tab.path) } }}
            onKeyDown={(event) => { if (event.key === 'Enter') onSelect(tab.path) }}
          >
            <FileText size={14} className="tab-icon" />
            <span className="tab-name">{tab.name}</span>
            {(duplicates.get(tab.name) ?? 0) > 1 && <span className="tab-hint">{parentName(tab.path)}</span>}
            <button
              className="tab-close"
              aria-label={`Close ${tab.name}`}
              onClick={(event) => { event.stopPropagation(); onClose(tab.path) }}
            >
              <span className="tab-dot" aria-hidden="true" />
              <X size={13} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
