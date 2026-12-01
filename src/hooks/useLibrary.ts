import { useCallback, useState } from 'react'
import { errorMessage } from '../lib/errors'
import type { Library, OpenResult, RecentItem } from '../types'

type Notify = (kind: 'success' | 'error', text: string) => void

export function useLibrary(notify: Notify) {
  const [library, setLibrary] = useState<Library>({ roots: [] })
  const [recent, setRecent] = useState<RecentItem[]>([])

  const adopt = useCallback((result: OpenResult) => {
    setLibrary(result.library)
    window.prismquill.getRecent().then(setRecent).catch(() => {})
    return result
  }, [])

  const run = useCallback(async (action: () => Promise<OpenResult | null>, fallback: string) => {
    try {
      const result = await action()
      return result ? adopt(result) : null
    } catch (error) {
      notify('error', errorMessage(error, fallback))
      return null
    }
  }, [adopt, notify])

  const chooseFile = useCallback(() => run(() => window.prismquill.chooseFile(), 'Could not open file.'), [run])
  const chooseFolder = useCallback(() => run(() => window.prismquill.chooseFolder(), 'Could not open folder.'), [run])
  const acceptOpen = useCallback((targetPath: string) => run(() => window.prismquill.acceptOpenRequest(targetPath), 'Could not open the requested path.'), [run])

  const openRecent = useCallback(async (item: RecentItem) => {
    const result = await run(() => window.prismquill.openRecent(item.path), 'Recent path is unavailable.')
    if (!result) setRecent(await window.prismquill.getRecent())
    return result
  }, [run])

  const refresh = useCallback(async () => {
    try {
      setLibrary(await window.prismquill.refreshLibrary())
      notify('success', 'Library refreshed')
    } catch (error) {
      notify('error', errorMessage(error, 'Could not refresh library.'))
    }
  }, [notify])

  const closeRoot = useCallback(async (rootPath: string) => {
    try {
      setLibrary(await window.prismquill.closeRoot(rootPath))
    } catch (error) {
      notify('error', errorMessage(error, 'Could not close that item.'))
    }
  }, [notify])

  const closeUnusedFiles = useCallback(async () => {
    try {
      setLibrary(await window.prismquill.closeUnusedFiles())
    } catch (error) {
      notify('error', errorMessage(error, 'Could not clear open files.'))
    }
  }, [notify])

  const clearRecent = useCallback(async () => setRecent(await window.prismquill.clearRecent()), [])

  return { library, setLibrary, recent, setRecent, chooseFile, chooseFolder, acceptOpen, openRecent, refresh, closeRoot, closeUnusedFiles, clearRecent }
}
