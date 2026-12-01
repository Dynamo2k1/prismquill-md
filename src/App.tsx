import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FileQuestion, Search } from 'lucide-react'
import { DocumentPane, type PreviewHandle } from './components/DocumentPane'
import type { EditorHandle } from './components/Editor'
import { EmptyState } from './components/EmptyState'
import { OutlinePanel } from './components/OutlinePanel'
import { QuickOpen } from './components/QuickOpen'
import { Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { TabBar } from './components/TabBar'
import { Toast, type ToastMessage } from './components/Toast'
import { Toolbar } from './components/Toolbar'
import { isDirty, useTabs } from './hooks/useTabs'
import { useLibrary } from './hooks/useLibrary'
import { errorMessage } from './lib/errors'
import { extractHeadings, headingIndexAtLine } from './lib/outline'
import { findNode, findRootFor, isWithinRoot, libraryFiles, preferredDocument } from './lib/tree'
import type { CursorPosition, Heading, LibraryRoot, MenuAction, OpenResult, TreeNode, ViewMode } from './types'

function stored(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}

function store(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* Preferences are optional. */ }
}

function storedBoolean(key: string, fallback: boolean) {
  const value = stored(key)
  return value === null ? fallback : value === 'true'
}

function storedMode(): ViewMode {
  const value = stored('prismquill.mode')
  return value === 'edit' || value === 'split' || value === 'preview' ? value : 'preview'
}

function storedWidth() {
  const value = Number(stored('prismquill.sidebarWidth'))
  return Number.isFinite(value) && value >= 200 && value <= 480 ? value : 280
}

function sameHeadings(a: Heading[], b: Heading[]) {
  return a.length === b.length && a.every((heading, index) => heading.id === b[index].id && heading.text === b[index].text && heading.level === b[index].level)
}

export default function App() {
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const notify = useCallback((kind: ToastMessage['kind'], text: string) => {
    const message = { id: Date.now(), kind, text }
    setToast(message)
    window.setTimeout(() => setToast((current) => current?.id === message.id ? null : current), 3600)
  }, [])

  const lib = useLibrary(notify)
  const tabs = useTabs(notify)
  const { library, chooseFile, chooseFolder, acceptOpen, closeRoot: closeLibraryRoot } = lib
  const { activeTab, openPath, insertDocument, closeTabs } = tabs

  const [mode, setModeState] = useState<ViewMode>(storedMode)
  const [sidebarOpen, setSidebarOpen] = useState(() => storedBoolean('prismquill.sidebar', true))
  const [outlineOpen, setOutlineOpen] = useState(() => storedBoolean('prismquill.outline', true))
  const [sidebarWidth, setSidebarWidth] = useState(storedWidth)
  const [dark, setDark] = useState(() => storedBoolean('prismquill.dark', true))
  const [quickOpen, setQuickOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [cursor, setCursor] = useState<CursorPosition | null>(null)
  const [previewHeadings, setPreviewHeadings] = useState<Heading[]>([])
  const [previewActive, setPreviewActive] = useState(-1)
  const editorRef = useRef<EditorHandle>(null)
  const previewRef = useRef<PreviewHandle>(null)

  const anyDirty = tabs.tabs.some(isDirty)
  const activeRoot = activeTab ? findRootFor(library.roots, activeTab.path) : null
  const files = useMemo(() => libraryFiles(library.roots), [library.roots])
  const livePaths = useMemo(() => tabs.tabs.map((tab) => tab.path), [tabs.tabs])

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    store('prismquill.dark', String(dark))
  }, [dark])

  useEffect(() => {
    document.title = activeTab ? `${isDirty(activeTab) ? '● ' : ''}${activeTab.name} — PrismQuill MD` : 'PrismQuill MD'
  }, [activeTab])

  /** Opens the document an open/recent/CLI request points at: the file itself, or a folder's README. */
  const showOpened = useCallback(async (result: OpenResult | null) => {
    if (!result) return
    if (result.kind === 'file') {
      await openPath(result.targetPath, { preview: false })
      return
    }
    const root = result.library.roots.find((candidate) => candidate.rootPath === result.rootPath)
    if (!root) return
    const nodes = result.targetPath === root.rootPath ? root.tree : findNode(root.tree, result.targetPath)?.children ?? []
    const preferred = preferredDocument(nodes)
    if (preferred) await openPath(preferred.path, { preview: true })
  }, [openPath])

  useEffect(() => {
    let cancelled = false
    Promise.all([window.prismquill.getInitialState(), window.prismquill.getRecent()])
      .then(async ([initial, recent]) => {
        if (cancelled) return
        lib.setLibrary(initial.library)
        lib.setRecent(recent)
        await tabs.restore(initial.session)
        if (initial.opened) await showOpened(initial.opened)
        else if (initial.session.tabs.length === 0 && initial.library.roots[0]) {
          const preferred = preferredDocument(initial.library.roots[0].tree)
          if (preferred) await openPath(preferred.path, { preview: true })
        }
      })
      .catch((error) => notify('error', errorMessage(error, 'Could not initialize PrismQuill.')))
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
    // Runs once on startup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const openFile = useCallback(async () => showOpened(await chooseFile()), [chooseFile, showOpened])
  const openFolder = useCallback(async () => showOpened(await chooseFolder()), [chooseFolder, showOpened])

  const selectNode = useCallback((node: TreeNode, pin: boolean) => {
    if (node.kind === 'file') void openPath(node.path, { preview: !pin })
  }, [openPath])

  const closeRoot = useCallback(async (root: LibraryRoot) => {
    if (!closeTabs((tab) => isWithinRoot(root, tab.path))) return
    await closeLibraryRoot(root.rootPath)
  }, [closeLibraryRoot, closeTabs])

  const navigate = useCallback(async (href: string) => {
    if (!activeTab || !href) return
    if (href.startsWith('#')) {
      previewRef.current?.scrollToId(decodeHash(href))
      return
    }
    if (/^(?:https?:|mailto:)/i.test(href)) {
      try { await window.prismquill.openExternal(href) } catch (error) { notify('error', errorMessage(error, 'Could not open link.')) }
      return
    }
    try {
      insertDocument(await window.prismquill.openRelative(activeTab.path, href), true)
      const hash = href.includes('#') ? href.slice(href.indexOf('#')) : ''
      if (hash) window.setTimeout(() => previewRef.current?.scrollToId(decodeHash(hash), false), 60)
    } catch (error) {
      notify('error', errorMessage(error, 'Could not open linked document.'))
    }
  }, [activeTab, insertDocument, notify])

  const setMode = useCallback((next: ViewMode) => {
    setModeState(next)
    store('prismquill.mode', next)
  }, [])

  const toggleSidebar = useCallback(() => {
    setSidebarOpen((current) => { store('prismquill.sidebar', String(!current)); return !current })
  }, [])

  const toggleOutline = useCallback(() => {
    setOutlineOpen((current) => { store('prismquill.outline', String(!current)); return !current })
  }, [])

  const resizeSidebar = useCallback((width: number) => {
    setSidebarWidth(width)
    store('prismquill.sidebarWidth', String(width))
  }, [])

  const sourceHeadings = useMemo(() => mode === 'edit' && activeTab ? extractHeadings(activeTab.draft) : [], [mode, activeTab])
  const headings = mode === 'edit' ? sourceHeadings : previewHeadings
  const activeHeading = mode === 'edit' ? headingIndexAtLine(sourceHeadings, cursor?.line ?? 1) : previewActive

  const updatePreviewHeadings = useCallback((next: Heading[]) => {
    setPreviewHeadings((current) => sameHeadings(current, next) ? current : next)
  }, [])

  const selectHeading = useCallback((heading: Heading) => {
    if (mode === 'edit' && heading.line) editorRef.current?.goToLine(heading.line)
    else if (heading.id) previewRef.current?.scrollToId(heading.id)
  }, [mode])

  const menuHandlers = useRef<Partial<Record<MenuAction, () => void>>>({})
  menuHandlers.current = {
    'open-file': () => void openFile(),
    'open-folder': () => void openFolder(),
    'quick-open': () => { if (library.roots.length > 0) setQuickOpen(true) },
    save: () => void tabs.saveActive(),
    'save-all': () => void tabs.saveAll(),
    'close-tab': () => { tabs.closeTab() },
    'reopen-tab': () => void tabs.reopenClosed(),
    'next-tab': () => tabs.cycle(1),
    'prev-tab': () => tabs.cycle(-1),
    refresh: () => void lib.refresh(),
    'toggle-sidebar': toggleSidebar,
    'toggle-outline': toggleOutline,
    'toggle-edit': () => setMode(mode === 'edit' ? 'preview' : 'edit'),
  }

  // Shortcuts are handled here (and also listed in the app menu for discoverability). preventDefault stops
  // Electron from firing the matching menu accelerator; the timestamp guard covers any duplicate delivery.
  const lastAction = useRef({ action: '', at: 0 })
  const runAction = useCallback((action: MenuAction) => {
    const now = performance.now()
    if (lastAction.current.action === action && now - lastAction.current.at < 150) return
    lastAction.current = { action, at: now }
    menuHandlers.current[action]?.()
  }, [])

  useEffect(() => window.prismquill.onMenuAction(runAction), [runAction])

  useEffect(() => {
    function handleKeyboard(event: KeyboardEvent) {
      const action = shortcutFor(event)
      if (!action) return
      event.preventDefault()
      event.stopPropagation()
      runAction(action)
    }
    window.addEventListener('keydown', handleKeyboard, true)
    return () => window.removeEventListener('keydown', handleKeyboard, true)
  }, [runAction])

  useEffect(() => window.prismquill.onOpenRequest((targetPath) => {
    void acceptOpen(targetPath).then(showOpened)
  }), [acceptOpen, showOpened])

  useEffect(() => {
    function protectUnsaved(event: BeforeUnloadEvent) {
      if (!anyDirty) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', protectUnsaved)
    return () => window.removeEventListener('beforeunload', protectUnsaved)
  }, [anyDirty])

  if (loading) {
    return (
      <div className="splash" aria-busy="true">
        <div className="splash-sidebar">{Array.from({ length: 9 }, (_, index) => <span key={index} style={{ width: `${45 + ((index * 37) % 45)}%` }} />)}</div>
        <div className="splash-document"><span className="wide" /><span /><span /><span className="short" /></div>
      </div>
    )
  }

  const breadcrumb = activeTab
    ? [...(activeRoot?.kind === 'directory' ? [activeRoot.name] : []), ...activeTab.relativePath.split(/[\\/]/)]
    : []
  const showOutline = outlineOpen && Boolean(activeTab)

  return (
    <div className="app-shell">
      <Toolbar
        breadcrumb={breadcrumb}
        hasDocument={Boolean(activeTab)}
        dirty={Boolean(activeTab && isDirty(activeTab))}
        saving={Boolean(activeTab && tabs.savingPath === activeTab.path)}
        sidebarOpen={sidebarOpen}
        outlineOpen={outlineOpen}
        dark={dark}
        mode={mode}
        onQuickOpen={() => runAction('quick-open')}
        onSave={() => void tabs.saveActive()}
        onToggleSidebar={toggleSidebar}
        onToggleOutline={toggleOutline}
        onToggleTheme={() => setDark((current) => !current)}
        onMode={setMode}
      />

      {library.roots.length === 0 ? (
        <EmptyState recent={lib.recent} onOpenFile={openFile} onOpenFolder={openFolder} onOpenRecent={async (item) => showOpened(await lib.openRecent(item))} onClearRecent={lib.clearRecent} />
      ) : (
        <div className="workspace-shell">
          {sidebarOpen && (
            <Sidebar
              library={library}
              activePath={tabs.activePath}
              width={sidebarWidth}
              onResize={resizeSidebar}
              onSelect={selectNode}
              onCloseRoot={closeRoot}
              onOpenFile={openFile}
              onOpenFolder={openFolder}
              onRefresh={() => void lib.refresh()}
              onClearFiles={() => void lib.closeUnusedFiles()}
            />
          )}
          <div className="document-shell">
            <TabBar tabs={tabs.tabs} activePath={tabs.activePath} onSelect={tabs.setActivePath} onClose={(path) => { tabs.closeTab(path) }} onPin={tabs.pin} />
            {activeTab ? (
              <>
                <div className="document-body">
                  <DocumentPane
                    tab={activeTab}
                    mode={mode}
                    livePaths={livePaths}
                    editorRef={editorRef}
                    previewRef={previewRef}
                    onChange={tabs.updateDraft}
                    onCursor={setCursor}
                    onNavigate={navigate}
                    onHeadings={updatePreviewHeadings}
                    onActiveHeading={setPreviewActive}
                  />
                  {showOutline && <OutlinePanel headings={headings} activeIndex={activeHeading} onSelect={selectHeading} />}
                </div>
                <StatusBar tab={activeTab} rootName={activeRoot?.name} dirty={isDirty(activeTab)} mode={mode} cursor={cursor} />
              </>
            ) : (
              <main className="no-document">
                <FileQuestion size={36} strokeWidth={1.5} />
                <h2>No document open</h2>
                <p>Pick a file from the explorer, or jump straight to one.</p>
                <button className="ghost-button" onClick={() => setQuickOpen(true)}><Search size={14} /> Quick Open <kbd>Ctrl</kbd><kbd>P</kbd></button>
              </main>
            )}
          </div>
        </div>
      )}
      {quickOpen && (
        <QuickOpen
          files={files}
          recentPaths={tabs.recentPaths}
          onClose={() => { setQuickOpen(false); editorRef.current?.focus() }}
          onOpen={(path) => { setQuickOpen(false); void tabs.openPath(path, { preview: false }) }}
        />
      )}
      {toast && <Toast key={toast.id} toast={toast} onClose={() => setToast(null)} />}
    </div>
  )
}

const SHORTCUTS: Array<[string, MenuAction]> = [
  ['ctrl+o', 'open-file'],
  ['ctrl+shift+o', 'open-folder'],
  ['ctrl+p', 'quick-open'],
  ['ctrl+s', 'save'],
  ['ctrl+alt+s', 'save-all'],
  ['ctrl+w', 'close-tab'],
  ['ctrl+shift+t', 'reopen-tab'],
  ['ctrl+tab', 'next-tab'],
  ['ctrl+shift+tab', 'prev-tab'],
  ['ctrl+b', 'toggle-sidebar'],
  ['ctrl+shift+l', 'toggle-outline'],
  ['ctrl+e', 'toggle-edit'],
  ['f5', 'refresh'],
]

function shortcutFor(event: KeyboardEvent): MenuAction | null {
  const combo = [event.ctrlKey || event.metaKey ? 'ctrl' : '', event.shiftKey ? 'shift' : '', event.altKey ? 'alt' : '', event.key.toLocaleLowerCase()]
    .filter(Boolean)
    .join('+')
  return SHORTCUTS.find(([shortcut]) => shortcut === combo)?.[1] ?? null
}

function decodeHash(hash: string) {
  try { return decodeURIComponent(hash.slice(1)) } catch { return hash.slice(1) }
}
