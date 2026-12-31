import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { findRanges } from '../lib/findText'

type Props = {
  root: React.RefObject<HTMLElement | null>
  /** Changes when the content changes, so matches are found again. */
  contentKey: string
  /** Bumped by Ctrl+F to focus the field again. */
  focusKey: number
  onClose: () => void
}

function paint(ranges: Range[], active: number) {
  if (!('highlights' in CSS)) return
  CSS.highlights.set('find', new Highlight(...ranges))
  if (ranges[active]) CSS.highlights.set('find-active', new Highlight(ranges[active]))
  else CSS.highlights.delete('find-active')
}

export function FindBar({ root, contentKey, focusKey, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [ranges, setRanges] = useState<Range[]>([])
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => { input.current?.focus(); input.current?.select() }, [focusKey])
  useEffect(() => {
    setRanges(root.current ? findRanges(root.current, query) : [])
  }, [contentKey, query, root])
  useEffect(() => { setActive(0) }, [query])
  useEffect(() => {
    paint(ranges, active)
    ranges[active]?.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'auto' })
  }, [active, ranges])
  useEffect(() => () => { if ('highlights' in CSS) { CSS.highlights.delete('find'); CSS.highlights.delete('find-active') } }, [])

  const move = (delta: number) => { if (ranges.length > 0) setActive((active + delta + ranges.length) % ranges.length) }

  return (
    <div className="find-bar" role="search">
      <input
        ref={input}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); move(event.shiftKey ? -1 : 1) }
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() }
        }}
        placeholder="Find in document"
        aria-label="Find in document"
        spellCheck={false}
      />
      <span className="find-count" aria-live="polite">{query.trim() ? ranges.length > 0 ? `${active + 1} of ${ranges.length}` : 'No results' : ''}</span>
      <button className="icon-button small" onClick={() => move(-1)} disabled={ranges.length === 0} title="Previous match (Shift+Enter)" aria-label="Previous match"><ChevronUp size={15} /></button>
      <button className="icon-button small" onClick={() => move(1)} disabled={ranges.length === 0} title="Next match (Enter)" aria-label="Next match"><ChevronDown size={15} /></button>
      <button className="icon-button small" onClick={onClose} title="Close (Esc)" aria-label="Close find"><X size={15} /></button>
    </div>
  )
}
