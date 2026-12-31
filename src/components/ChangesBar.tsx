import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, FileDiff, X } from 'lucide-react'
import type { LineChange } from '../lib/changes'

/** Tells that another program changed the open document, and leads through the changes. */
export function ChangesBar({ changes, onShow, onCompare, onDismiss }: {
  changes: LineChange[]
  onShow: (line: number) => void
  onCompare: () => void
  onDismiss: () => void
}) {
  const [index, setIndex] = useState(-1)
  useEffect(() => setIndex(-1), [changes])
  const move = (delta: number) => {
    const next = index < 0 ? (delta > 0 ? 0 : changes.length - 1) : (index + delta + changes.length) % changes.length
    setIndex(next)
    onShow(changes[next].from)
  }
  return (
    <div className="changes-bar" role="status">
      <FileDiff size={15} />
      <span>Another program made {changes.length === 1 ? '1 change' : `${changes.length} changes`} to this file{index >= 0 && ` · showing ${index + 1} of ${changes.length}`}</span>
      <button className="icon-button small" onClick={() => move(-1)} title="Previous change" aria-label="Previous change"><ChevronUp size={15} /></button>
      <button className="icon-button small" onClick={() => move(1)} title="Next change" aria-label="Next change"><ChevronDown size={15} /></button>
      <button className="banner-button" onClick={onCompare}>Compare</button>
      <button className="icon-button small" onClick={onDismiss} title="Hide the marks" aria-label="Hide the marks"><X size={15} /></button>
    </div>
  )
}
