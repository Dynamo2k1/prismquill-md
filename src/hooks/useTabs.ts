import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { errorMessage } from '../lib/errors'
import type { MarkdownDocument, SessionState, Tab } from '../types'

type Notify = (kind: 'success' | 'error', text: string) => void

export function isDirty(tab: Tab) {
  return tab.draft !== tab.content
}

export function useTabs(notify: Notify) {
  const [tabs, setTabs] = useState<Tab[]>([])
  const [activePath, setActivePath] = useState<string | null>(null)
  const [savingPath, setSavingPath] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const tabsRef = useRef(tabs)
  const activeRef = useRef(activePath)
  const closedRef = useRef<string[]>([])
  const recencyRef = useRef<string[]>([])
  tabsRef.current = tabs
  activeRef.current = activePath

  useEffect(() => {
    if (!activePath) return
    recencyRef.current = [activePath, ...recencyRef.current.filter((path) => path !== activePath)].slice(0, 50)
  }, [activePath])

  const activeTab = useMemo(() => tabs.find((tab) => tab.path === activePath) ?? null, [tabs, activePath])

  const insertDocument = useCallback((document: MarkdownDocument, preview: boolean) => {
    setTabs((current) => {
      const existing = current.find((tab) => tab.path === document.path)
      if (existing) {
        return preview || !existing.preview ? current : current.map((tab) => tab.path === document.path ? { ...tab, preview: false } : tab)
      }
      const tab: Tab = { ...document, draft: document.content, preview }
      const replaceIndex = preview ? current.findIndex((candidate) => candidate.preview && !isDirty(candidate)) : -1
      if (replaceIndex >= 0) return current.map((candidate, index) => index === replaceIndex ? tab : candidate)
      const activeIndex = current.findIndex((candidate) => candidate.path === activeRef.current)
      const next = [...current]
      next.splice(activeIndex >= 0 ? activeIndex + 1 : next.length, 0, tab)
      return next
    })
    setActivePath(document.path)
  }, [])

  const openPath = useCallback(async (path: string, options: { preview?: boolean } = {}) => {
    const preview = options.preview ?? true
    const existing = tabsRef.current.find((tab) => tab.path === path)
    if (existing) {
      if (!preview && existing.preview) setTabs((current) => current.map((tab) => tab.path === path ? { ...tab, preview: false } : tab))
      setActivePath(path)
      return true
    }
    try {
      insertDocument(await window.prismquill.readDocument(path), preview)
      return true
    } catch (error) {
      notify('error', errorMessage(error, 'Could not open document.'))
      return false
    }
  }, [insertDocument, notify])

  const pin = useCallback((path: string) => {
    setTabs((current) => current.map((tab) => tab.path === path && tab.preview ? { ...tab, preview: false } : tab))
  }, [])

  const updateDraft = useCallback((path: string, draft: string) => {
    setTabs((current) => current.map((tab) => tab.path === path ? { ...tab, draft, preview: false } : tab))
  }, [])

  const removeTabs = useCallback((paths: Set<string>) => {
    const current = tabsRef.current
    const remaining = current.filter((tab) => !paths.has(tab.path))
    closedRef.current = [...closedRef.current.filter((path) => !paths.has(path)), ...current.filter((tab) => paths.has(tab.path)).map((tab) => tab.path)].slice(-30)
    if (activeRef.current && paths.has(activeRef.current)) {
      const fallback = recencyRef.current.find((path) => remaining.some((tab) => tab.path === path))
      const index = current.findIndex((tab) => tab.path === activeRef.current)
      setActivePath(fallback ?? remaining[Math.min(index, remaining.length - 1)]?.path ?? null)
    }
    setTabs(remaining)
  }, [])

  /** Closes the matching tabs after a single confirmation for any unsaved ones; returns false when canceled. */
  const closeTabs = useCallback((predicate: (tab: Tab) => boolean) => {
    const closing = tabsRef.current.filter(predicate)
    const dirty = closing.filter(isDirty)
    if (dirty.length === 1 && !window.confirm(`Discard unsaved changes to ${dirty[0].name}?`)) return false
    if (dirty.length > 1 && !window.confirm(`Discard unsaved changes in ${dirty.length} documents?`)) return false
    removeTabs(new Set(closing.map((tab) => tab.path)))
    return true
  }, [removeTabs])

  const closeTab = useCallback((path: string | null = activeRef.current) => {
    if (!path) return false
    return closeTabs((tab) => tab.path === path)
  }, [closeTabs])

  const reopenClosed = useCallback(async () => {
    while (closedRef.current.length > 0) {
      const path = closedRef.current.pop()!
      if (tabsRef.current.some((tab) => tab.path === path)) continue
      if (await openPath(path, { preview: false })) return
    }
  }, [openPath])

  const cycle = useCallback((delta: number) => {
    const current = tabsRef.current
    if (current.length < 2) return
    const index = current.findIndex((tab) => tab.path === activeRef.current)
    setActivePath(current[(index + delta + current.length) % current.length].path)
  }, [])

  const save = useCallback(async (path: string | null = activeRef.current) => {
    const tab = tabsRef.current.find((candidate) => candidate.path === path)
    if (!tab || !isDirty(tab)) return true
    const content = tab.draft
    setSavingPath(tab.path)
    try {
      let result = await window.prismquill.saveDocument({ path: tab.path, content, expectedMtimeMs: tab.mtimeMs })
      if (result.conflict) {
        if (!window.confirm(`${tab.name} changed outside PrismQuill. Overwrite the external version?`)) {
          notify('error', 'Save canceled; the external version was preserved.')
          return false
        }
        result = await window.prismquill.saveDocument({ path: tab.path, content, expectedMtimeMs: result.mtimeMs, force: true })
      }
      setTabs((current) => current.map((candidate) => candidate.path === tab.path ? { ...candidate, content, mtimeMs: result.mtimeMs, external: undefined } : candidate))
      return true
    } catch (error) {
      notify('error', errorMessage(error, 'Could not save document.'))
      return false
    } finally {
      setSavingPath(null)
    }
  }, [notify])

  /** Brings open tabs up to date after files changed on disk; tabs with unsaved edits are flagged instead. */
  const syncExternal = useCallback(async (paths: string[]) => {
    const changed = new Set(paths)
    for (const tab of tabsRef.current.filter((candidate) => changed.has(candidate.path))) {
      const stat = await window.prismquill.statDocument(tab.path).catch(() => ({ exists: false, mtimeMs: 0 }))
      if (!stat.exists) {
        setTabs((current) => current.map((candidate) => candidate.path === tab.path ? { ...candidate, external: 'deleted' } : candidate))
        continue
      }
      if (Math.abs(stat.mtimeMs - tab.mtimeMs) <= 1) continue
      const latest = tabsRef.current.find((candidate) => candidate.path === tab.path)
      if (!latest) continue
      if (isDirty(latest)) {
        setTabs((current) => current.map((candidate) => candidate.path === tab.path ? { ...candidate, external: 'changed' } : candidate))
        continue
      }
      try {
        const document = await window.prismquill.readDocument(tab.path)
        setTabs((current) => current.map((candidate) => candidate.path === tab.path && !isDirty(candidate)
          ? { ...candidate, ...document, draft: document.content, external: undefined }
          : candidate))
      } catch { /* The next change event retries. */ }
    }
  }, [])

  /** Discards local edits and loads the version on disk. */
  const reloadFromDisk = useCallback(async (path: string) => {
    try {
      const document = await window.prismquill.readDocument(path)
      setTabs((current) => current.map((tab) => tab.path === path ? { ...tab, ...document, draft: document.content, external: undefined } : tab))
    } catch (error) {
      notify('error', errorMessage(error, 'Could not reload document.'))
    }
  }, [notify])

  /** Keeps local edits; the next save overwrites the disk version without another prompt. */
  const keepLocal = useCallback(async (path: string) => {
    const stat = await window.prismquill.statDocument(path).catch(() => ({ exists: false, mtimeMs: 0 }))
    setTabs((current) => current.map((tab) => tab.path === path
      ? { ...tab, external: undefined, mtimeMs: stat.exists ? stat.mtimeMs : tab.mtimeMs, content: stat.exists ? tab.content : '' }
      : tab))
  }, [])

  /** Follows a rename or move: every tab at or under oldPath is re-pointed at newPath, keeping drafts. */
  const renamePath = useCallback(async (oldPath: string, newPath: string) => {
    const separator = oldPath.includes('\\') ? '\\' : '/'
    const remap = (path: string) => path === oldPath ? newPath : path.startsWith(oldPath + separator) ? newPath + path.slice(oldPath.length) : null
    const updates = new Map<string, MarkdownDocument>()
    for (const tab of tabsRef.current) {
      const target = remap(tab.path)
      if (!target) continue
      try { updates.set(tab.path, await window.prismquill.readDocument(target)) } catch { /* Left as is. */ }
    }
    if (updates.size === 0) return
    setTabs((current) => current.map((tab) => {
      const document = updates.get(tab.path)
      return document ? { ...tab, path: document.path, name: document.name, relativePath: document.relativePath, mtimeMs: document.mtimeMs } : tab
    }))
    recencyRef.current = recencyRef.current.map((path) => remap(path) ?? path)
    closedRef.current = closedRef.current.map((path) => remap(path) ?? path)
    if (activeRef.current && updates.has(activeRef.current)) setActivePath(updates.get(activeRef.current)!.path)
  }, [])

  /** Closes tabs for files that no longer exist, without asking. */
  const dropPaths = useCallback((predicate: (path: string) => boolean) => {
    const paths = new Set(tabsRef.current.filter((tab) => predicate(tab.path)).map((tab) => tab.path))
    if (paths.size > 0) removeTabs(paths)
  }, [removeTabs])

  const saveActive = useCallback(async () => {
    const tab = tabsRef.current.find((candidate) => candidate.path === activeRef.current)
    if (tab && isDirty(tab) && await save(tab.path)) notify('success', `${tab.name} saved`)
  }, [notify, save])

  const saveAll = useCallback(async (quiet = false) => {
    // Autosave skips tabs whose file changed on disk; the banner asks the user what to keep.
    const dirty = tabsRef.current.filter((tab) => isDirty(tab) && !(quiet && tab.external))
    let saved = 0
    for (const tab of dirty) if (await save(tab.path)) saved += 1
    if (saved > 0 && !quiet) notify('success', `${saved} document${saved === 1 ? '' : 's'} saved`)
  }, [notify, save])

  const restore = useCallback(async (session: SessionState) => {
    const restored: Tab[] = []
    for (const saved of session.tabs) {
      try {
        const document = await window.prismquill.readDocument(saved.path)
        restored.push({ ...document, draft: document.content, preview: saved.preview })
      } catch { /* Files that disappeared are skipped. */ }
    }
    setTabs(restored)
    const active = restored.find((tab) => tab.path === session.activePath) ?? restored[0]
    setActivePath(active?.path ?? null)
    setReady(true)
  }, [])

  const sessionKey = JSON.stringify([tabs.map((tab) => [tab.path, tab.preview]), activePath])
  useEffect(() => {
    if (!ready) return
    const [entries, active] = JSON.parse(sessionKey) as [[string, boolean][], string | null]
    window.prismquill.updateSession({ tabs: entries.map(([path, preview]) => ({ path, preview })), activePath: active }).catch(() => {})
  }, [ready, sessionKey])

  return {
    tabs,
    activeTab,
    activePath,
    setActivePath,
    savingPath,
    recentPaths: recencyRef.current,
    insertDocument,
    openPath,
    pin,
    updateDraft,
    closeTab,
    closeTabs,
    reopenClosed,
    cycle,
    saveActive,
    saveAll,
    restore,
    syncExternal,
    reloadFromDisk,
    keepLocal,
    renamePath,
    dropPaths,
  }
}
