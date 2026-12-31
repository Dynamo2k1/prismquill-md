import { useEffect, useMemo, useRef, useState } from 'react'
import { renderMarkdown } from '../lib/markdown'

const MIN_DELAY_MS = 40
const MAX_DELAY_MS = 800

/**
 * Renders the document shortly after typing pauses. The wait grows with the time the last render took, so
 * short notes update almost at once and long ones never hold up the keyboard.
 */
export function useRenderedMarkdown(source: string, path: string, remoteImages: boolean) {
  const [shown, setShown] = useState({ source, path })
  const cost = useRef(0)
  const current = shown.path === path ? shown.source : source

  const html = useMemo(() => {
    const started = performance.now()
    const rendered = renderMarkdown(current, path, { remoteImages })
    cost.current = performance.now() - started
    return rendered
  }, [current, path, remoteImages])

  useEffect(() => {
    if (shown.path === path && shown.source === source) return
    if (shown.path !== path) { setShown({ source, path }); return }
    const timer = window.setTimeout(() => setShown({ source, path }), Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, cost.current * 3)))
    return () => window.clearTimeout(timer)
  }, [path, shown, source])

  return { html, upToDate: current === source }
}
