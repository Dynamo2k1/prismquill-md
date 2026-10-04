import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MarkdownDocument, SessionState, Tab } from '../types'

type Notify = (kind: 'success' | 'error', text: string) => void

export function isDirty(tab: Tab) {
  return tab.draft !== tab.content
}

function message(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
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
      notify('error', message(error, 'Could not open document.'))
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
      setTabs((current) => current.map((candidate) => candidate.path === tab.path ? { ...candidate, content, mtimeMs: result.mtimeMs } : candidate))
      return true
    } catch (error) {
      notify('error', message(error, 'Could not save document.'))
      return false
    } finally {
      setSavingPath(null)
    }
  }, [notify])

  const saveActive = useCallback(async () => {
    const tab = tabsRef.current.find((candidate) => candidate.path === activeRef.current)
    if (tab && isDirty(tab) && await save(tab.path)) notify('success', `${tab.name} saved`)
  }, [notify, save])

  const saveAll = useCallback(async () => {
    const dirty = tabsRef.current.filter(isDirty)
    let saved = 0
    for (const tab of dirty) if (await save(tab.path)) saved += 1
    if (saved > 0) notify('success', `${saved} document${saved === 1 ? '' : 's'} saved`)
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
  }
}
