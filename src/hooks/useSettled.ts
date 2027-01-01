import { useEffect, useMemo, useRef, useState } from 'react'
import { extractHeadings } from '../lib/outline'

const MIN_DELAY_MS = 40
const MAX_DELAY_MS = 800

/**
 * Computes something from a document shortly after typing pauses. The wait grows with the time the last run
 * took, so short notes update almost at once and long ones never hold up the keyboard. Another key, such as
 * another document, is computed at once.
 */
export function useSettled<Result>(source: string, key: string, compute: (source: string) => Result) {
  const [shown, setShown] = useState({ source, key })
  const cost = useRef(0)
  const current = shown.key === key ? shown.source : source

  const result = useMemo(() => {
    const started = performance.now()
    const value = compute(current)
    cost.current = performance.now() - started
    return value
  }, [compute, current])

  useEffect(() => {
    if (shown.key === key && shown.source === source) return
    if (shown.key !== key) { setShown({ source, key }); return }
    const timer = window.setTimeout(() => setShown({ source, key }), Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, cost.current * 3)))
    return () => window.clearTimeout(timer)
  }, [key, shown, source])

  return { result, upToDate: current === source }
}

const headingsOf = (source: string) => extractHeadings(source)

/** The headings of the text in the editor; none without a source. */
export function useSourceHeadings(source: string | null, path: string) {
  return useSettled(source ?? '', `${source === null}:${path}`, headingsOf).result
}
