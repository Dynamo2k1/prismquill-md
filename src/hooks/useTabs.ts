import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { changedLines } from '../lib/changes'
import { errorMessage } from '../lib/errors'
import type { Draft, MarkdownDocument, SessionState, Tab } from '../types'

type Notify = (kind: 'success' | 'error', text: string) => void

export function isDirty(tab: Tab) {
  return Boolean(tab.missing) || tab.draft !== tab.content
}

const DRAFT_BACKUP_MS = 1000

function isAtOrUnder(base: string, candidate: string) {
  return candidate === base || candidate.startsWith(`${base}/`) || candidate.startsWith(`${base}\\`)
}

function fileName(path: string) {
  return path.split(/[\\/]/).pop() ?? path
}

/** Keeps the text before and after an outside change, and finds what is different for the reader. */
function outsideChange(tab: Tab, content: string, discarded = false): Pick<Tab, 'changes'> {
  const previous = tab.missing ? '' : discarded ? tab.draft : tab.content
  if (previous === content) return { changes: tab.changes }
  void window.prismquill.recordVersion(tab.path, previous, discarded ? 'discarded' : 'before')
    .then(() => window.prismquill.recordVersion(tab.path, content, 'outside'))
    .catch(() => undefined)
  // Several changes in a row add up until the reader dismisses them.
  const before = discarded ? previous : tab.changes?.before ?? previous
  const lines = changedLines(before, content)
  return { changes: lines.length > 0 ? { before, lines } : undefined }
}

export function useTabs(notify: Notify) {
  const [tabs, setTabsState] = useState<Tab[]>([])
  const [activePath, setActiveState] = useState<string | null>(null)
  const [savingPath, setSavingPath] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const tabsRef = useRef(tabs)
  const activeRef = useRef(activePath)
  const closedRef = useRef<string[]>([])
  const recencyRef = useRef<string[]>([])
  const saves = useRef(new Map<string, Promise<boolean>>())
  /** The text that is being written to each file right now. */
  const writing = useRef(new Map<string, string>())
  const backedUp = useRef(new Map<string, string>())
  const backupTimer = useRef<number | null>(null)

  // The refs change together with the state, so code that runs between two renders (saves, reloads,
  // renames) always works with the latest tabs.
  const setTabs = useCallback((change: Tab[] | ((current: Tab[]) => Tab[])) => {
    const next = typeof change === 'function' ? change(tabsRef.current) : change
    if (next === tabsRef.current) return
    tabsRef.current = next
    setTabsState(next)
  }, [])
  /** Also true while a save is running that leaves other text in the file than the editor shows, as after an undo. */
  const isUnsaved = useCallback((tab: Tab) => isDirty(tab) || (writing.current.get(tab.path) ?? tab.draft) !== tab.draft, [])
  const unsavedPaths = useCallback(() => tabsRef.current.filter(isUnsaved).map((tab) => tab.path), [isUnsaved])
  const setActivePath = useCallback((path: string | null) => {
    activeRef.current = path
    setActiveState(path)
  }, [])
  const patchTab = useCallback((path: string, change: (tab: Tab) => Partial<Tab>) => {
    setTabs((current) => current.map((tab) => tab.path === path ? { ...tab, ...change(tab) } : tab))
  }, [setTabs])
  const forgetDraft = useCallback((path: string) => {
    if (backedUp.current.delete(path)) window.prismquill.removeDraft(path).catch(() => {})
  }, [])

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
      const replaceIndex = preview ? current.findIndex((candidate) => candidate.preview && !isUnsaved(candidate)) : -1
      if (replaceIndex >= 0) return current.map((candidate, index) => index === replaceIndex ? tab : candidate)
      const activeIndex = current.findIndex((candidate) => candidate.path === activeRef.current)
      const next = [...current]
      next.splice(activeIndex >= 0 ? activeIndex + 1 : next.length, 0, tab)
      return next
    })
    setActivePath(document.path)
  }, [isUnsaved, setActivePath, setTabs])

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
  }, [insertDocument, notify, setActivePath, setTabs])

  const pin = useCallback((path: string) => {
    setTabs((current) => current.map((tab) => tab.path === path && tab.preview ? { ...tab, preview: false } : tab))
  }, [setTabs])

  const updateDraft = useCallback((path: string, draft: string) => {
    setTabs((current) => current.map((tab) => tab.path === path ? { ...tab, draft, preview: false, changes: draft === tab.draft ? tab.changes : undefined } : tab))
  }, [setTabs])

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
    for (const path of paths) forgetDraft(path)
  }, [forgetDraft, setActivePath, setTabs])

  /** Closes the matching tabs after a single confirmation for any unsaved ones; returns false when canceled. */
  const closeTabs = useCallback((predicate: (tab: Tab) => boolean) => {
    const closing = tabsRef.current.filter(predicate)
    const dirty = closing.filter(isUnsaved)
    if (dirty.length === 1 && !window.confirm(`Discard unsaved changes to ${dirty[0].name}?`)) return false
    if (dirty.length > 1 && !window.confirm(`Discard unsaved changes in ${dirty.length} documents?`)) return false
    removeTabs(new Set(closing.map((tab) => tab.path)))
    return true
  }, [isUnsaved, removeTabs])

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
  }, [setActivePath])

  /** Quiet saves (autosave) never ask anything: a conflict shows the banner instead. */
  const saveOnce = useCallback(async (path: string, quiet: boolean): Promise<boolean> => {
    const tab = tabsRef.current.find((candidate) => candidate.path === path)
    if (!tab || !isDirty(tab)) return true
    if (quiet && tab.external) return false
    const content = tab.draft
    const request = { path, content, expectedMtimeMs: tab.mtimeMs, recreate: tab.missing, encoding: tab.encoding, eol: tab.eol }
    writing.current.set(path, content)
    setSavingPath(path)
    try {
      let result = await window.prismquill.saveDocument(request)
      if (result.missing) {
        patchTab(path, () => ({ external: 'deleted' }))
        if (!quiet) notify('error', `${tab.name} was deleted or moved. Choose what to do in the bar above the document.`)
        return false
      }
      if (result.conflict) {
        if (quiet) {
          patchTab(path, () => ({ external: 'changed' }))
          return false
        }
        if (!window.confirm(`${tab.name} changed outside PrismQuill. Overwrite the external version?`)) {
          notify('error', 'Save canceled; the external version was preserved.')
          return false
        }
        result = await window.prismquill.saveDocument({ ...request, force: true })
      }
      if (result.unencodable) {
        if (quiet) {
          notify('error', `${tab.name} uses the ${result.encoding} encoding, which cannot store some new characters. Save it to convert the file to UTF-8.`)
          return false
        }
        if (!window.confirm(`${tab.name} uses the ${result.encoding} encoding, which cannot store some of the characters you added. Convert the file to UTF-8 and save?`)) return false
        result = await window.prismquill.saveDocument({ ...request, force: true, convertToUtf8: true })
      }
      patchTab(path, (current) => ({
        content,
        mtimeMs: result.mtimeMs,
        encoding: result.encoding ?? current.encoding,
        eol: result.eol ?? current.eol,
        external: undefined,
        missing: undefined,
      }))
      const latest = tabsRef.current.find((candidate) => candidate.path === path)
      if (latest && !isDirty(latest)) forgetDraft(path)
      return true
    } catch (error) {
      notify('error', errorMessage(error, 'Could not save document.'))
      return false
    } finally {
      writing.current.delete(path)
      setSavingPath((current) => current === path ? null : current)
    }
  }, [forgetDraft, notify, patchTab])

  /** Saves of one document run one after another, each with the result of the previous one. */
  const save = useCallback((path: string, quiet = false): Promise<boolean> => {
    const run = (saves.current.get(path) ?? Promise.resolve(true)).then(() => saveOnce(path, quiet))
    saves.current.set(path, run)
    void run.then(() => { if (saves.current.get(path) === run) saves.current.delete(path) })
    return run
  }, [saveOnce])

  /** Resolves once no save is running for the path or anything under it. */
  const settle = useCallback(async (path: string) => {
    await Promise.all([...saves.current].filter(([saving]) => isAtOrUnder(path, saving)).map(([, run]) => run))
  }, [])

  /** Brings open tabs up to date after files changed on disk; tabs with unsaved edits are flagged instead. */
  const syncExternal = useCallback(async (paths: string[]) => {
    const affected = tabsRef.current.map((tab) => tab.path).filter((path) => paths.some((changed) => isAtOrUnder(changed, path)))
    for (const path of affected) {
      await saves.current.get(path)
      const find = () => tabsRef.current.find((candidate) => candidate.path === path)
      const stat = await window.prismquill.statDocument(path).catch(() => ({ exists: false, mtimeMs: 0 }))
      const tab = find()
      if (!tab) continue
      if (!stat.exists) {
        if (!tab.missing) patchTab(path, () => ({ external: 'deleted' }))
        continue
      }
      if (Math.abs(stat.mtimeMs - tab.mtimeMs) <= 1) {
        if (tab.external === 'deleted' || tab.missing) patchTab(path, () => ({ external: undefined, missing: undefined }))
        continue
      }
      try {
        const document = await window.prismquill.readDocument(path)
        const latest = find()
        // A save that finished meanwhile already knows a newer version.
        if (!latest || saves.current.has(path) || latest.mtimeMs > document.mtimeMs) continue
        if (!isDirty(latest) || latest.draft === document.content) {
          const change = outsideChange(latest, document.content)
          patchTab(path, () => ({ ...document, draft: document.content, external: undefined, missing: undefined, ...change }))
        } else if (latest.content === document.content && !latest.missing) {
          patchTab(path, () => ({ mtimeMs: document.mtimeMs, external: undefined }))
        } else {
          patchTab(path, () => ({ external: 'changed', missing: undefined }))
        }
      } catch { /* The next change event retries. */ }
    }
  }, [patchTab])

  /** Discards local edits and loads the version on disk. */
  const reloadFromDisk = useCallback(async (path: string) => {
    try {
      const document = await window.prismquill.readDocument(path)
      const tab = tabsRef.current.find((candidate) => candidate.path === path)
      const change = tab ? outsideChange(tab, document.content, isDirty(tab)) : {}
      patchTab(path, () => ({ ...document, draft: document.content, external: undefined, missing: undefined, ...change }))
      forgetDraft(path)
    } catch (error) {
      notify('error', errorMessage(error, 'Could not reload document.'))
    }
  }, [forgetDraft, notify, patchTab])

  const dismissChanges = useCallback((path: string) => patchTab(path, () => ({ changes: undefined })), [patchTab])

  /** Keeps local edits; the next save overwrites the disk version without another prompt. */
  const keepLocal = useCallback(async (path: string) => {
    const stat = await window.prismquill.statDocument(path).catch(() => ({ exists: false, mtimeMs: 0 }))
    patchTab(path, (tab) => stat.exists ? { external: undefined, mtimeMs: stat.mtimeMs } : { external: undefined, missing: true })
  }, [patchTab])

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
      return document ? { ...tab, path: document.path, name: document.name, relativePath: document.relativePath, mtimeMs: document.mtimeMs, external: undefined } : tab
    }))
    recencyRef.current = recencyRef.current.map((path) => remap(path) ?? path)
    closedRef.current = closedRef.current.map((path) => remap(path) ?? path)
    if (activeRef.current && updates.has(activeRef.current)) setActivePath(updates.get(activeRef.current)!.path)
    for (const path of updates.keys()) forgetDraft(path)
  }, [forgetDraft, setActivePath, setTabs])

  /** Loads files the app itself just changed, without marking the change. */
  const adopt = useCallback(async (paths: string[]) => {
    for (const path of paths) {
      if (!tabsRef.current.some((tab) => tab.path === path && !isUnsaved(tab))) continue
      const document = await window.prismquill.readDocument(path).catch(() => null)
      if (document) patchTab(path, (tab) => isUnsaved(tab) ? {} : { ...document, draft: document.content, external: undefined, changes: undefined })
    }
  }, [isUnsaved, patchTab])

  /** Closes tabs for files that no longer exist, without asking. */
  const dropPaths = useCallback((predicate: (path: string) => boolean) => {
    const paths = new Set(tabsRef.current.filter((tab) => predicate(tab.path)).map((tab) => tab.path))
    if (paths.size > 0) removeTabs(paths)
  }, [removeTabs])

  const saveActive = useCallback(async () => {
    const tab = tabsRef.current.find((candidate) => candidate.path === activeRef.current)
    if (tab && isUnsaved(tab) && await save(tab.path)) notify('success', `${tab.name} saved`)
  }, [isUnsaved, notify, save])

  const saveAll = useCallback(async (quiet = false) => {
    // Autosave skips tabs whose file changed on disk; the banner asks the user what to keep.
    const dirty = tabsRef.current.filter((tab) => isUnsaved(tab) && !(quiet && tab.external))
    let saved = 0
    for (const tab of dirty) if (await save(tab.path, quiet)) saved += 1
    if (saved > 0 && !quiet) notify('success', `${saved} document${saved === 1 ? '' : 's'} saved`)
    return !tabsRef.current.some(isUnsaved)
  }, [isUnsaved, notify, save])

  const restore = useCallback(async (session: SessionState, drafts: Draft[] = []) => {
    const restored: Tab[] = []
    const byPath = new Map(drafts.map((draft) => [draft.path, draft]))
    const extra = drafts.filter((draft) => !session.tabs.some((tab) => tab.path === draft.path)).map((draft) => ({ path: draft.path, preview: false }))
    let recovered = 0
    for (const saved of [...session.tabs, ...extra]) {
      const draft = byPath.get(saved.path)
      const document = await window.prismquill.readDocument(saved.path).catch(() => null)
      if (draft) backedUp.current.set(saved.path, draft.draft)
      if (document && (!draft || draft.draft === document.content)) {
        restored.push({ ...document, draft: document.content, preview: saved.preview })
        forgetDraft(saved.path)
      } else if (document && draft) {
        recovered += 1
        restored.push({ ...document, draft: draft.draft, preview: false, external: Math.abs(document.mtimeMs - draft.mtimeMs) > 1 ? 'changed' : undefined })
      } else if (draft) {
        // The file is gone, but its unsaved text is not.
        recovered += 1
        const name = fileName(draft.path)
        restored.push({
          path: draft.path, name, relativePath: name, content: '', encoding: draft.encoding ?? 'utf-8', eol: draft.eol ?? 'LF',
          mtimeMs: draft.mtimeMs, draft: draft.draft, preview: false, missing: true,
        })
      }
    }
    // A file opened from outside while this ran keeps its tab and stays in front.
    setTabs((current) => [...restored, ...current.filter((tab) => !restored.some((other) => other.path === tab.path))])
    if (!activeRef.current) setActivePath((restored.find((tab) => tab.path === session.activePath) ?? restored[0])?.path ?? null)
    setReady(true)
    if (recovered > 0) notify('success', `Recovered unsaved edits in ${recovered} document${recovered === 1 ? '' : 's'}`)
  }, [forgetDraft, notify, setActivePath, setTabs])

  // Back up unsaved edits at most once a second while typing.
  useEffect(() => {
    if (!ready || backupTimer.current !== null) return
    backupTimer.current = window.setTimeout(() => {
      backupTimer.current = null
      const dirty = new Map(tabsRef.current.filter(isUnsaved).map((tab) => [tab.path, tab]))
      for (const [path, tab] of dirty) {
        if (backedUp.current.get(path) === tab.draft) continue
        backedUp.current.set(path, tab.draft)
        window.prismquill.saveDraft({ path, draft: tab.draft, mtimeMs: tab.mtimeMs, encoding: tab.encoding, eol: tab.eol })
          .catch(() => { backedUp.current.delete(path) })
      }
      for (const path of [...backedUp.current.keys()]) if (!dirty.has(path)) forgetDraft(path)
    }, DRAFT_BACKUP_MS)
  }, [forgetDraft, isUnsaved, ready, tabs])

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
    isUnsaved,
    unsavedPaths,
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
    dismissChanges,
    renamePath,
    dropPaths,
    settle,
    adopt,
    save,
  }
}
