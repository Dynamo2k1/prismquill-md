import { useCallback } from 'react'
import { renderMarkdown } from '../lib/markdown'
import { useSettled } from './useSettled'

/** Renders the document shortly after typing pauses. */
export function useRenderedMarkdown(source: string, path: string, remoteImages: boolean) {
  const render = useCallback((text: string) => renderMarkdown(text, path, { remoteImages }), [path, remoteImages])
  const { result: html, upToDate } = useSettled(source, path, render)
  return { html, upToDate }
}
