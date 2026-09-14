import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, FileQuestion } from 'lucide-react'
import { DocumentPane } from './components/DocumentPane'
import { EmptyState } from './components/EmptyState'
import { Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { Toast, type ToastMessage } from './components/Toast'
import { Toolbar } from './components/Toolbar'
import { flattenFiles, preferredDocument } from './lib/tree'
import type { MarkdownDocument, RecentItem, TreeNode, ViewMode, Workspace } from './types'

function storedBoolean(key: string, fallback: boolean) {
  const value = localStorage.getItem(key)
  return value === null ? fallback : value === 'true'
}

function storedMode(): ViewMode {
  const value = localStorage.getItem('prismquill.mode')
  return value === 'edit' || value === 'split' || value === 'preview' ? value : 'preview'
}

export default function App() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [activeDocument, setActiveDocument] = useState<MarkdownDocument | null>(null)
  const [content, setContent] = useState('')
  const [savedContent, setSavedContent] = useState('')
  const [recent, setRecent] = useState<RecentItem[]>([])
  const [mode, setModeState] = useState<ViewMode>(storedMode)
  const [sidebarOpen, setSidebarOpen] = useState(() => storedBoolean('prismquill.sidebar', true))
  const [dark, setDark] = useState(() => storedBoolean('prismquill.dark', true))
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const dirty = Boolean(activeDocument) && content !== savedContent

  const notify = useCallback((kind: ToastMessage['kind'], text: string) => {
    const message = { id: Date.now(), kind, text }
    setToast(message)
    window.setTimeout(() => setToast((current) => current?.id === message.id ? null : current), 3200)
  }, [])

  const adoptDocument = useCallback((next: MarkdownDocument) => {
    setActiveDocument(next)
    setContent(next.content)
    setSavedContent(next.content)
    documentTitle(next.name)
  }, [])

  const loadDocument = useCallback(async (filePath: string) => {
    try {
      const next = await window.prismquill.readDocument(filePath)
      adoptDocument(next)
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Could not open document.')
    }
  }, [adoptDocument, notify])

  const adoptWorkspace = useCallback(async (next: Workspace) => {
    setWorkspace(next)
    const preferred = preferredDocument(next.tree)
    if (preferred) await loadDocument(preferred.path)
    else {
      setActiveDocument(null)
      setContent('')
      setSavedContent('')
    }
    setRecent(await window.prismquill.getRecent())
  }, [loadDocument])

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.setItem('prismquill.dark', String(dark))
  }, [dark])

  useEffect(() => {
    Promise.all([window.prismquill.getWorkspace(), window.prismquill.getRecent()])
      .then(async ([initialWorkspace, initialRecent]) => {
        setRecent(initialRecent)
        if (initialWorkspace) await adoptWorkspace(initialWorkspace)
      })
      .catch((error) => notify('error', error instanceof Error ? error.message : 'Could not initialize PrismQuill.'))
      .finally(() => setLoading(false))
  }, [adoptWorkspace, notify])

  const confirmDiscard = useCallback(() => !dirty || window.confirm(`Discard unsaved changes to ${activeDocument?.name ?? 'this document'}?`), [dirty, activeDocument?.name])

  const openFile = useCallback(async () => {
    if (!confirmDiscard()) return
    try {
      const next = await window.prismquill.chooseFile()
      if (next) await adoptWorkspace(next)
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Could not open file.')
    }
  }, [adoptWorkspace, confirmDiscard, notify])

  const openFolder = useCallback(async () => {
    if (!confirmDiscard()) return
    try {
      const next = await window.prismquill.chooseFolder()
      if (next) await adoptWorkspace(next)
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Could not open folder.')
    }
  }, [adoptWorkspace, confirmDiscard, notify])

  const save = useCallback(async () => {
    if (!activeDocument || !dirty || saving) return
    setSaving(true)
    try {
      let result = await window.prismquill.saveDocument({
        path: activeDocument.path,
        content,
        expectedMtimeMs: activeDocument.mtimeMs,
      })
      if (result.conflict) {
        const overwrite = window.confirm(`${activeDocument.name} changed outside PrismQuill. Overwrite the external version?`)
        if (!overwrite) {
          notify('error', 'Save canceled; the external version was preserved.')
          return
        }
        result = await window.prismquill.saveDocument({
          path: activeDocument.path,
          content,
          expectedMtimeMs: result.mtimeMs,
          force: true,
        })
      }
      setActiveDocument({ ...activeDocument, content, mtimeMs: result.mtimeMs })
      setSavedContent(content)
      notify('success', 'Document saved')
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Could not save document.')
    } finally {
      setSaving(false)
    }
  }, [activeDocument, content, dirty, notify, saving])

  const selectFile = useCallback(async (node: TreeNode) => {
    if (node.kind !== 'file' || node.path === activeDocument?.path) return
    if (!confirmDiscard()) return
    await loadDocument(node.path)
  }, [activeDocument?.path, confirmDiscard, loadDocument])

  const refresh = useCallback(async () => {
    try {
      const next = await window.prismquill.refreshWorkspace()
      if (next) setWorkspace(next)
      notify('success', 'Library refreshed')
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Could not refresh library.')
    }
  }, [notify])

  const openRecent = useCallback(async (item: RecentItem) => {
    if (!confirmDiscard()) return
    try {
      await adoptWorkspace(await window.prismquill.openRecent(item.path))
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Recent path is unavailable.')
      setRecent(await window.prismquill.getRecent())
    }
  }, [adoptWorkspace, confirmDiscard, notify])

  const navigate = useCallback(async (href: string) => {
    if (!activeDocument || !href) return
    if (href.startsWith('#')) {
      documentElement(href)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      return
    }
    if (/^(?:https?:|mailto:)/i.test(href)) {
      try { await window.prismquill.openExternal(href) } catch (error) { notify('error', error instanceof Error ? error.message : 'Could not open link.') }
      return
    }
    if (!confirmDiscard()) return
    try {
      const next = await window.prismquill.openRelative(activeDocument.path, href)
      adoptDocument(next)
      const hash = href.includes('#') ? href.slice(href.indexOf('#')) : ''
      if (hash) requestAnimationFrame(() => documentElement(hash)?.scrollIntoView({ block: 'start' }))
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Could not open linked document.')
    }
  }, [activeDocument, adoptDocument, confirmDiscard, notify])

  function setMode(next: ViewMode) {
    setModeState(next)
    localStorage.setItem('prismquill.mode', next)
  }

  function toggleSidebar() {
    setSidebarOpen((current) => {
      localStorage.setItem('prismquill.sidebar', String(!current))
      return !current
    })
  }

  useEffect(() => {
    const removeMenu = window.prismquill.onMenuAction((action) => {
      if (action === 'open-file') void openFile()
      if (action === 'open-folder') void openFolder()
      if (action === 'save') void save()
    })
    return removeMenu
  }, [openFile, openFolder, save])

  useEffect(() => {
    return window.prismquill.onOpenRequest((targetPath) => {
      if (!confirmDiscard()) {
        void window.prismquill.rejectOpenRequest(targetPath)
        return
      }
      window.prismquill.acceptOpenRequest(targetPath)
        .then(adoptWorkspace)
        .catch((error) => notify('error', error instanceof Error ? error.message : 'Could not open the requested path.'))
    })
  }, [adoptWorkspace, confirmDiscard, notify])

  useEffect(() => {
    function handleKeyboard(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey)) return
      const key = event.key.toLocaleLowerCase()
      if (key === 's') { event.preventDefault(); void save() }
      if (key === 'b') { event.preventDefault(); toggleSidebar() }
      if (key === 'e') { event.preventDefault(); setMode(mode === 'edit' ? 'preview' : 'edit') }
    }
    window.addEventListener('keydown', handleKeyboard)
    return () => window.removeEventListener('keydown', handleKeyboard)
  }, [mode, save])

  useEffect(() => {
    function protectUnsaved(event: BeforeUnloadEvent) {
      if (!dirty) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', protectUnsaved)
    return () => window.removeEventListener('beforeunload', protectUnsaved)
  }, [dirty])

  const emptyMessage = useMemo(() => workspace && workspace.fileCount === 0, [workspace])

  if (loading) return <div className="splash"><div className="splash-prism" /><span>Opening PrismQuill…</span></div>

  return (
    <div className="app-shell">
      <Toolbar
        workspaceName={workspace?.name}
        activeName={activeDocument?.name}
        dirty={dirty}
        saving={saving}
        sidebarOpen={sidebarOpen}
        dark={dark}
        mode={mode}
        onOpenFile={openFile}
        onOpenFolder={openFolder}
        onRefresh={refresh}
        onSave={save}
        onToggleSidebar={toggleSidebar}
        onToggleTheme={() => setDark((current) => !current)}
        onMode={setMode}
      />

      {!workspace ? (
        <EmptyState recent={recent} onOpenFile={openFile} onOpenFolder={openFolder} onOpenRecent={openRecent} onClearRecent={async () => setRecent(await window.prismquill.clearRecent())} />
      ) : (
        <div className="workspace-shell">
          {sidebarOpen && <Sidebar workspace={workspace} activePath={activeDocument?.path} onSelect={selectFile} />}
          {activeDocument ? (
            <div className="document-shell">
              <DocumentPane document={activeDocument} content={content} mode={mode} onChange={setContent} onNavigate={navigate} />
              <StatusBar document={activeDocument} content={content} dirty={dirty} />
            </div>
          ) : (
            <main className="no-document">
              {emptyMessage ? <FileQuestion size={42} /> : <AlertTriangle size={42} />}
              <h2>{emptyMessage ? 'No Markdown files here' : 'No document selected'}</h2>
              <p>{emptyMessage ? 'Add a .md or .markdown file, then refresh the library.' : 'Choose a document from the sidebar.'}</p>
            </main>
          )}
        </div>
      )}
      {toast && <Toast toast={toast} onClose={() => setToast(null)} />}
    </div>
  )
}

function documentElement(hash: string) {
  try { return document.getElementById(decodeURIComponent(hash.slice(1))) } catch { return null }
}

function documentTitle(name: string) {
  document.title = `${name} — PrismQuill MD`
}
