import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Copy, FilePlus2, FileQuestion, FolderPlus, FolderSearch, Pencil, Search, Trash2, X } from 'lucide-react'
import { DocumentPane, type PreviewHandle } from './components/DocumentPane'
import type { EditorHandle } from './components/Editor'
import { EmptyState } from './components/EmptyState'
import { BacklinksPanel } from './components/BacklinksPanel'
import { OutlinePanel } from './components/OutlinePanel'
import { QuickOpen, type PaletteCommand } from './components/QuickOpen'
import { Sidebar, type ExplorerTarget, type SidebarView } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { TabBar } from './components/TabBar'
import { SettingsDialog } from './components/SettingsDialog'
import { Toast, type ToastMessage } from './components/Toast'
import { Toolbar } from './components/Toolbar'
import { ContextMenu, type MenuItem } from './components/ContextMenu'
import { ErrorBoundary } from './components/ErrorBoundary'
import { ChangesBar } from './components/ChangesBar'
import { HistoryDialog } from './components/HistoryDialog'
import { ChangedBanner, InputDialog, ShortcutSheet, type ShortcutGroup } from './components/Dialogs'
import { usePreferences } from './hooks/usePreferences'
import { isDirty, useTabs } from './hooks/useTabs'
import { useLibrary } from './hooks/useLibrary'
import { errorMessage } from './lib/errors'
import { collectCss, renderForExport } from './lib/exportDocument'
import { slugify } from './lib/markdown'
import { noteName } from './lib/noteCompletion'
import { TABLE_COMMANDS } from './lib/tables'
import { dailyFolder, dailyTemplate, dayName, fillTemplate, findTemplates } from './lib/templates'
import { extractHeadings, headingIndexAtLine } from './lib/outline'
import { findNode, findRootFor, isWithinRoot, libraryFiles, preferredDocument } from './lib/tree'
import type { CursorPosition, ExportFormat, Heading, LibraryRoot, MenuAction, OpenResult, SearchRequest, SearchResult, TreeNode, ViewMode } from './types'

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

function storedScale() {
  const value = Number(stored('prismquill.readingScale'))
  return Number.isFinite(value) && value >= 0.8 && value <= 1.5 ? value : 1
}

function sameHeadings(a: Heading[], b: Heading[]) {
  return a.length === b.length && a.every((heading, index) => heading.id === b[index].id && heading.text === b[index].text && heading.level === b[index].level)
}

function parentDirectory(filePath: string) {
  return filePath.replace(/[\\/][^\\/]*$/, '')
}

function isWithinPath(base: string, candidate: string) {
  return candidate === base || candidate.startsWith(`${base}/`) || candidate.startsWith(`${base}\\`)
}

type Place = { path: string; line: number }

type DialogState = {
  title: string
  label: string
  initialValue?: string
  confirmLabel: string
  selectStem?: boolean
  choice?: { label: string; options: Array<[string, string]> }
  submit: (value: string, chosen: string) => Promise<void>
}

const AUTOSAVE_DELAY_MS = 1000

export default function App() {
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const notify = useCallback((kind: ToastMessage['kind'], text: string) => {
    const message = { id: Date.now(), kind, text }
    setToast(message)
    window.setTimeout(() => setToast((current) => current?.id === message.id ? null : current), 3600)
  }, [])

  const lib = useLibrary(notify)
  const tabs = useTabs(notify)
  const { library, setLibrary, chooseFile, chooseFolder, acceptOpen, closeRoot: closeLibraryRoot } = lib
  const { activeTab, openPath, insertDocument, closeTabs } = tabs

  const [mode, setModeState] = useState<ViewMode>(storedMode)
  const [sidebarOpen, setSidebarOpen] = useState(() => storedBoolean('prismquill.sidebar', true))
  const [outlineOpen, setOutlineOpen] = useState(() => storedBoolean('prismquill.outline', true))
  const [sidebarWidth, setSidebarWidth] = useState(storedWidth)
  const { preferences, change: changePreferences, dark } = usePreferences()
  const [autosave, setAutosave] = useState(() => storedBoolean('prismquill.autosave', false))
  const [readingScale, setReadingScale] = useState(storedScale)
  const [palette, setPalette] = useState<string | null>(null)
  const [sidebarView, setSidebarView] = useState<SidebarView>('explorer')
  const [searchFocusKey, setSearchFocusKey] = useState(0)
  const [searchPreset, setSearchPreset] = useState<string | null>(null)
  const [libraryVersion, setLibraryVersion] = useState(0)
  const [focusMode, setFocusMode] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [historyFor, setHistoryFor] = useState<{ path: string; before?: string } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)
  const [dialog, setDialog] = useState<DialogState | null>(null)
  /** Where the cursor goes as soon as the editor shows that document. */
  const [writeAt, setWriteAt] = useState<{ path: string; line: number; column: number } | null>(null)
  const [exporting, setExporting] = useState(false)
  const [loading, setLoading] = useState(true)
  const [cursor, setCursor] = useState<CursorPosition | null>(null)
  const [previewHeadings, setPreviewHeadings] = useState<Heading[]>([])
  const [previewActive, setPreviewActive] = useState(-1)
  const editorRef = useRef<EditorHandle>(null)
  const previewRef = useRef<PreviewHandle>(null)
  const pendingJump = useRef<{ path: string; line: number } | null>(null)
  const topLines = useRef(new Map<string, number>()).current
  const places = useRef<{ back: Place[]; forward: Place[] }>({ back: [], forward: [] })
  const [remoteImages, setRemoteImages] = useState(() => storedBoolean('prismquill.remoteImages', false))
  const [remoteImagePaths, setRemoteImagePaths] = useState<ReadonlySet<string>>(new Set())

  const anyDirty = tabs.tabs.some(isDirty)
  const activeRoot = activeTab ? findRootFor(library.roots, activeTab.path) : null
  const files = useMemo(() => libraryFiles(library.roots), [library.roots])
  const noteNames = useMemo(() => new Set(files.map((file) => noteName(file.name).toLowerCase())), [files])
  const livePaths = useMemo(() => tabs.tabs.map((tab) => tab.path), [tabs.tabs])
  const savedKey = useMemo(() => tabs.tabs.map((tab) => tab.mtimeMs).join(','), [tabs.tabs])

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  }, [dark])

  useEffect(() => {
    document.documentElement.style.setProperty('--reading-scale', String(readingScale))
    store('prismquill.readingScale', String(readingScale))
  }, [readingScale])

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
        await tabs.restore(initial.session, initial.drafts)
        if (initial.opened) await showOpened(initial.opened)
        else if (initial.session.tabs.length === 0 && initial.drafts.length === 0 && initial.library.roots[0]) {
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

  // Files changed on disk: refresh the tree when needed and bring clean tabs up to date.
  const { syncExternal } = tabs
  useEffect(() => window.prismquill.onLibraryChanged((change) => {
    if (change.library) setLibrary(change.library)
    setLibraryVersion((current) => current + 1)
    void syncExternal(change.changedPaths)
  }), [setLibrary, syncExternal])

  // Autosave: shortly after typing stops, and whenever the window loses focus.
  const { saveAll } = tabs
  useEffect(() => {
    if (!autosave || !anyDirty) return
    const timer = window.setTimeout(() => void saveAll(true), AUTOSAVE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [autosave, anyDirty, tabs.tabs, saveAll])

  useEffect(() => {
    if (!autosave) return
    const onBlur = () => void saveAll(true)
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [autosave, saveAll])

  const openFile = useCallback(async () => showOpened(await chooseFile()), [chooseFile, showOpened])
  const openFolder = useCallback(async () => showOpened(await chooseFolder()), [chooseFolder, showOpened])
  const openTour = useCallback(async () => {
    try {
      const result = await window.prismquill.openTour()
      setLibrary(result.library)
      await showOpened(result)
    } catch (error) {
      notify('error', errorMessage(error, 'Could not open the feature tour.'))
    }
  }, [notify, setLibrary, showOpened])

  const selectNode = useCallback((node: TreeNode, pin: boolean) => {
    if (node.kind === 'file') void openPath(node.path, { preview: !pin })
  }, [openPath])

  const closeRoot = useCallback(async (root: LibraryRoot) => {
    if (!closeTabs((tab) => isWithinRoot(root, tab.path))) return
    await closeLibraryRoot(root.rootPath)
  }, [closeLibraryRoot, closeTabs])

  /** Remembers where the reader was before a jump, for Back. */
  const rememberPlace = useCallback(() => {
    if (!activeTab) return
    const place = { path: activeTab.path, line: topLines.get(activeTab.path) ?? 1 }
    places.current = { back: [...places.current.back, place].slice(-100), forward: [] }
  }, [activeTab, topLines])

  const setRemoteImagesAlways = useCallback((allowed: boolean) => {
    setRemoteImages(allowed)
    if (!allowed) setRemoteImagePaths(new Set())
    store('prismquill.remoteImages', String(allowed))
  }, [])

  const allowRemoteImages = useCallback((always: boolean) => {
    if (!activeTab) return
    if (always) setRemoteImagesAlways(true)
    else setRemoteImagePaths((current) => new Set([...current, activeTab.path]))
  }, [activeTab, setRemoteImagesAlways])

  // The saved spell check language, and the user's own styles, which are read again when they come back from editing them.
  useEffect(() => {
    void window.prismquill.enableHistory(preferences.history)
    if (preferences.spellcheck) void window.prismquill.setSpellcheck(preferences.spellcheck).catch(() => undefined)
    const style = document.createElement('style')
    document.head.append(style)
    const load = () => void window.prismquill.customStyles().then((css) => { if (style.textContent !== css) style.textContent = css })
    load()
    window.addEventListener('focus', load)
    return () => { window.removeEventListener('focus', load); style.remove() }
    // Only at start; the settings dialog applies later changes itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Files and folders dropped anywhere on the window open; images keep going to the editor.
  useEffect(() => {
    const isDocument = (file: File) => /\.(?:md|markdown)$/i.test(file.name) || (file.type === '' && !/\.[^.]+$/.test(file.name))
    const onDragOver = (event: DragEvent) => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault() }
    const onDrop = (event: DragEvent) => {
      const dropped = Array.from(event.dataTransfer?.files ?? [])
      const documents = dropped.filter(isDocument)
      if (dropped.length === 0) return
      if (documents.length === 0) { if (!(event.target instanceof Element && event.target.closest('.cm-editor'))) event.preventDefault(); return }
      event.preventDefault()
      event.stopPropagation()
      void (async () => {
        for (const file of documents) {
          try {
            const result = await window.prismquill.openDropped(file)
            setLibrary(result.library)
            await showOpened(result)
          } catch (error) { notify('error', errorMessage(error, `Could not open ${file.name}.`)) }
        }
      })()
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop, true)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop, true)
    }
  }, [notify, setLibrary, showOpened])

  const navigate = useCallback(async (href: string) => {
    if (!activeTab || !href) return
    if (href.startsWith('#')) {
      rememberPlace()
      previewRef.current?.scrollToId(decodeHash(href))
      return
    }
    if (/^(?:https?:|mailto:)/i.test(href)) {
      try { await window.prismquill.openExternal(href) } catch (error) { notify('error', errorMessage(error, 'Could not open link.')) }
      return
    }
    if (href.startsWith('tag:')) {
      setSidebarOpen(true)
      setSidebarView('search')
      setSearchPreset(`#${href.slice(4)}`)
      setSearchFocusKey((current) => current + 1)
      return
    }
    if (href.startsWith('wiki:')) {
      const [name, ...heading] = href.slice(5).split('#')
      const scroll = () => { if (heading.length > 0) window.setTimeout(() => previewRef.current?.scrollToId(slugify(heading.at(-1)!), false), 80) }
      try {
        rememberPlace()
        if (!name.trim()) { scroll(); return }
        const document = await window.prismquill.openNote(activeTab.path, name)
        if (document) { insertDocument(document, true); scroll(); return }
        const title = name.trim().split('/').pop()!
        if (!window.confirm(`“${title}” does not exist yet. Create it next to this document?`)) return
        const created = await window.prismquill.createFile(parentDirectory(activeTab.path), noteName(title))
        setLibrary(created.library)
        await openPath(created.path, { preview: false })
      } catch (error) { notify('error', errorMessage(error, 'Could not open the note.')) }
      return
    }
    try {
      rememberPlace()
      insertDocument(await window.prismquill.openRelative(activeTab.path, href), true)
      const hash = href.includes('#') ? href.slice(href.indexOf('#')) : ''
      if (hash) window.setTimeout(() => previewRef.current?.scrollToId(decodeHash(hash), false), 60)
    } catch (error) {
      notify('error', errorMessage(error, 'Could not open linked document.'))
    }
  }, [activeTab, insertDocument, notify, openPath, rememberPlace, setLibrary])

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

  const toggleAutosave = useCallback(() => {
    const next = !autosave
    setAutosave(next)
    store('prismquill.autosave', String(next))
    notify('success', next ? 'Autosave on — edits save a second after you stop typing' : 'Autosave off')
  }, [autosave, notify])

  const resizeSidebar = useCallback((width: number) => {
    setSidebarWidth(width)
    store('prismquill.sidebarWidth', String(width))
  }, [])

  const showSearch = useCallback(() => {
    setFocusMode(false)
    setSidebarOpen(true)
    setSidebarView('search')
    setSearchPreset(null)
    setSearchFocusKey((current) => current + 1)
  }, [])

  /* ───────────── Jumping to a line (search results, go to line) ───────────── */

  const jumpToLine = useCallback((line: number) => {
    if (mode === 'preview') previewRef.current?.scrollToLine(line)
    else editorRef.current?.goToLine(line)
    if (mode === 'split') previewRef.current?.scrollToLine(line)
  }, [mode])

  useEffect(() => {
    const jump = pendingJump.current
    if (!jump || activeTab?.path !== jump.path) return
    pendingJump.current = null
    // Let the editor and preview render the new document first.
    requestAnimationFrame(() => requestAnimationFrame(() => jumpToLine(jump.line)))
  }, [activeTab?.path, jumpToLine])

  /** Moves through the places visited by following links and search results. */
  const travel = useCallback(async (direction: 'back' | 'forward') => {
    const target = places.current[direction].pop()
    if (!target) return
    if (activeTab) places.current[direction === 'back' ? 'forward' : 'back'].push({ path: activeTab.path, line: topLines.get(activeTab.path) ?? 1 })
    if (activeTab?.path === target.path) { jumpToLine(target.line); return }
    pendingJump.current = target
    await openPath(target.path, { preview: true })
  }, [activeTab, jumpToLine, openPath, topLines])

  const openSearchResult = useCallback(async (result: Pick<SearchResult, 'path' | 'line'>) => {
    rememberPlace()
    if (activeTab?.path === result.path) {
      jumpToLine(result.line)
      return
    }
    pendingJump.current = { path: result.path, line: result.line }
    await openPath(result.path, { preview: true })
  }, [activeTab?.path, jumpToLine, openPath, rememberPlace])

  /* ───────────── File management ───────────── */

  const defaultFolder = useCallback(() => {
    if (activeRoot?.kind === 'directory' && activeTab) return parentDirectory(activeTab.path)
    return library.roots.find((root) => root.kind === 'directory')?.rootPath ?? null
  }, [activeRoot, activeTab, library.roots])

  /** Shows a new note with the cursor where writing starts. */
  const startWriting = useCallback(async (path: string, line: number, column = 0) => {
    if (!await openPath(path, { preview: false })) return
    if (mode === 'preview') setMode('split')
    setWriteAt({ path, line, column })
  }, [mode, openPath, setMode])
  useEffect(() => {
    // Effects of the editor run before this one, so it already shows the document by then.
    if (!writeAt || activeTab?.path !== writeAt.path || mode === 'preview') return
    editorRef.current?.goToLine(writeAt.line, writeAt.column)
    setWriteAt(null)
  }, [activeTab?.path, mode, writeAt])

  const newEntry = useCallback((kind: 'file' | 'folder', parent: string | null = defaultFolder()) => {
    if (!parent) {
      notify('error', 'Open a folder first — new files are created inside library folders.')
      return
    }
    const templates = kind === 'file' ? findTemplates(findRootFor(library.roots, parent)) : []
    setDialog({
      title: kind === 'file' ? 'New Markdown file' : 'New folder',
      label: kind === 'file' ? 'File name' : 'Folder name',
      initialValue: kind === 'file' ? 'Untitled.md' : 'New folder',
      selectStem: kind === 'file',
      confirmLabel: 'Create',
      choice: templates.length > 0 ? { label: 'Start from', options: [['', 'Empty note'], ...templates.map(({ path, label }): [string, string] => [path, label])] } : undefined,
      submit: async (name, template) => {
        try {
          const filled = template ? fillTemplate((await window.prismquill.readDocument(template)).content, { title: noteName(name), now: new Date() }) : null
          const result = kind === 'file' ? await window.prismquill.createFile(parent, name, filled?.content) : await window.prismquill.createFolder(parent, name)
          setLibrary(result.library)
          setDialog(null)
          if (kind === 'file') await startWriting(result.path, filled?.line ?? 3, filled?.column)
        } catch (error) {
          notify('error', errorMessage(error, 'Could not create it.'))
        }
      },
    })
  }, [defaultFolder, library.roots, notify, setLibrary, startWriting])

  const openDailyNote = useCallback(async () => {
    const root = activeRoot?.kind === 'directory' ? activeRoot : library.roots.find((candidate) => candidate.kind === 'directory')
    if (!root) { notify('error', 'Open a folder first — daily notes are kept inside a library folder.'); return }
    try {
      const now = new Date()
      const title = dayName(now)
      const template = dailyTemplate(findTemplates(root))
      const text = template ? (await window.prismquill.readDocument(template.path)).content : '# {{date:dddd, D MMMM YYYY}}\n\n'
      const { content, line, column } = fillTemplate(text, { title, now })
      const result = await window.prismquill.openOrCreate(root.rootPath, dailyFolder(root.tree), title, content)
      setLibrary(result.library)
      if (result.created) await startWriting(result.path, line, column)
      else await openPath(result.path, { preview: false })
    } catch (error) { notify('error', errorMessage(error, 'Could not open today’s note.')) }
  }, [activeRoot, library.roots, notify, openPath, setLibrary, startWriting])

  const { renamePath, dropPaths, settle, adopt, save: saveTab, tabs: openTabs } = tabs
  const renameEntry = useCallback((target: string) => {
    const name = target.split(/[\\/]/).pop() ?? ''
    setDialog({
      title: 'Rename',
      label: 'New name',
      initialValue: name,
      selectStem: true,
      confirmLabel: 'Rename',
      submit: async (next) => {
        try {
          await settle(target)
          const { links, paths } = await window.prismquill.linksToRename(target, next)
          const unsaved = paths.filter((path) => openTabs.some((tab) => tab.path === path && isDirty(tab)))
          const update = links > 0 && window.confirm(`Update ${links} link${links === 1 ? '' : 's'} in ${paths.length} document${paths.length === 1 ? '' : 's'} so ${links === 1 ? 'it keeps' : 'they keep'} working?${unsaved.length > 0 ? ' Your unsaved edits in those documents will be saved first.' : ''}`)
          if (update) for (const path of unsaved) if (!await saveTab(path)) return
          const result = await window.prismquill.renameEntry(target, next, update)
          setLibrary(result.library)
          setDialog(null)
          await renamePath(target, result.path)
          await adopt(result.updated)
          if (result.skipped.length > 0) notify('error', `Links could not be updated in ${result.skipped.join(', ')}.`)
          else if (update) notify('success', `Updated ${links} link${links === 1 ? '' : 's'}`)
        } catch (error) {
          notify('error', errorMessage(error, 'Could not rename it.'))
        }
      },
    })
  }, [adopt, notify, openTabs, renamePath, saveTab, setLibrary, settle])


  const replaceInFiles = useCallback(async (request: SearchRequest, excluded: string[]) => {
    try {
      const { count, paths } = await window.prismquill.planReplace(request, excluded)
      if (count === 0) { notify('error', 'There is nothing to replace.'); return null }
      const unsaved = paths.filter((path) => openTabs.some((tab) => tab.path === path && isDirty(tab)))
      const target = request.replacement ? `with “${request.replacement}”` : 'with nothing'
      if (!window.confirm(`Replace ${count.toLocaleString()} match${count === 1 ? '' : 'es'} in ${paths.length} file${paths.length === 1 ? '' : 's'} ${target}?${unsaved.length > 0 ? ' Your unsaved edits in those files will be saved first.' : ''}`)) return null
      for (const path of unsaved) if (!await saveTab(path)) return null
      const result = await window.prismquill.applyReplace(request, paths)
      await adopt(result.updated)
      return result
    } catch (error) { notify('error', errorMessage(error, 'Could not replace.')); return null }
  }, [adopt, notify, openTabs, saveTab])

  const undoReplace = useCallback(async () => {
    try {
      const result = await window.prismquill.undoReplace()
      await adopt(result.updated)
      return result
    } catch (error) { notify('error', errorMessage(error, 'Could not undo.')); return null }
  }, [adopt, notify])

  const deleteEntry = useCallback(async (target: string, kind: 'file' | 'directory') => {
    const name = target.split(/[\\/]/).pop() ?? target
    const unsaved = tabs.tabs.filter((tab) => isDirty(tab) && isWithinPath(target, tab.path)).length
    const warning = unsaved === 0 ? '' : kind === 'file' ? ' Your unsaved edits will be lost.' : ` Unsaved edits in ${unsaved} open document${unsaved === 1 ? '' : 's'} will be lost.`
    const message = `${kind === 'directory' ? `Move the folder “${name}” and everything in it to the trash?` : `Move “${name}” to the trash?`}${warning}`
    if (!window.confirm(message)) return
    try {
      await settle(target)
      const result = await window.prismquill.deleteEntry(target)
      setLibrary(result.library)
      dropPaths((path) => isWithinPath(target, path))
      notify('success', `Moved ${name} to the trash`)
    } catch (error) {
      notify('error', errorMessage(error, 'Could not delete it.'))
    }
  }, [dropPaths, notify, setLibrary, settle, tabs.tabs])

  const openExplorerMenu = useCallback((target: ExplorerTarget, x: number, y: number) => {
    const folder = target.kind === 'directory' ? target.path : parentDirectory(target.path)
    const inFolder = target.root.kind === 'directory'
    const items: MenuItem[] = []
    if (inFolder) {
      items.push(
        { label: 'New file…', icon: <FilePlus2 size={14} />, onSelect: () => newEntry('file', folder) },
        { label: 'New folder…', icon: <FolderPlus size={14} />, onSelect: () => newEntry('folder', folder) },
        { kind: 'separator' },
      )
    }
    if (!target.isRoot) {
      items.push(
        { label: 'Rename…', icon: <Pencil size={14} />, onSelect: () => renameEntry(target.path) },
        { label: 'Move to trash', icon: <Trash2 size={14} />, danger: true, onSelect: () => void deleteEntry(target.path, target.kind) },
        { kind: 'separator' },
      )
    }
    items.push(
      { label: 'Reveal in file manager', icon: <FolderSearch size={14} />, onSelect: () => void window.prismquill.revealEntry(target.path).catch((error) => notify('error', errorMessage(error, 'Could not reveal it.'))) },
      { label: 'Copy path', icon: <Copy size={14} />, onSelect: () => void navigator.clipboard.writeText(target.path).then(() => notify('success', 'Path copied')) },
    )
    if (target.isRoot) {
      items.push({ kind: 'separator' }, { label: target.kind === 'file' ? 'Remove from sidebar' : 'Close folder', icon: <X size={14} />, onSelect: () => void closeRoot(target.root) })
    }
    setMenu({ x, y, items })
  }, [closeRoot, deleteEntry, newEntry, notify, renameEntry])

  const saveImage = useCallback(async (data: Uint8Array, extension: string) => {
    if (!activeTab) return null
    try {
      const relative = await window.prismquill.saveAsset(activeTab.path, data, extension)
      notify('success', `Image saved to ${relative}`)
      return relative
    } catch (error) {
      notify('error', errorMessage(error, 'Could not save the image.'))
      return null
    }
  }, [activeTab, notify])

  /* ───────────── Export ───────────── */

  const exportAs = useCallback(async (format: ExportFormat) => {
    if (!activeTab || exporting) return
    setExporting(true)
    try {
      const showImages = remoteImages || remoteImagePaths.has(activeTab.path)
      const html = await renderForExport(activeTab.draft, activeTab.path, showImages, format === 'docx')
      const result = await window.prismquill.exportDocument({ path: activeTab.path, html, css: collectCss(), format, remoteImages: showImages })
      if (result) notify('success', `Exported ${result.path.split(/[\\/]/).pop()}`)
    } catch (error) {
      notify('error', errorMessage(error, 'Export failed.'))
    } finally {
      setExporting(false)
    }
  }, [activeTab, exporting, notify, remoteImagePaths, remoteImages])

  /* ───────────── Outline ───────────── */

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

  /* ───────────── Commands and shortcuts ───────────── */

  const hasDocument = Boolean(activeTab)
  const menuHandlers = useRef<Partial<Record<MenuAction, () => void>>>({})
  menuHandlers.current = {
    'open-file': () => void openFile(),
    'open-folder': () => void openFolder(),
    'quick-open': () => { if (library.roots.length > 0) setPalette('') },
    'command-palette': () => setPalette('>'),
    'new-file': () => newEntry('file'),
    'daily-note': () => void openDailyNote(),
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
    'toggle-focus': () => setFocusMode((current) => !current),
    'export-html': () => void exportAs('html'),
    'export-pdf': () => void exportAs('pdf'),
    'export-docx': () => void exportAs('docx'),
    search: () => { if (library.roots.length > 0) showSearch() },
    shortcuts: () => setShortcutsOpen(true),
    settings: () => setSettingsOpen(true),
    history: () => { if (activeTab) setHistoryFor({ path: activeTab.path }) },
    find: () => { if (mode !== 'edit') previewRef.current?.find() },
    'go-back': () => void travel('back'),
    'go-forward': () => void travel('forward'),
    'save-and-close': () => void tabs.saveAll().then((clean) => { if (clean) void window.prismquill.closeWindow() }),
    'save-and-reload': () => void tabs.saveAll().then((clean) => { if (clean) void window.prismquill.reloadWindow() }),
  }

  // Shortcuts are handled here (and also listed in the app menu for discoverability). preventDefault stops
  // Electron from firing the matching menu accelerator; the timestamp guard covers any duplicate delivery.
  const lastAction = useRef({ action: '', source: '', at: 0 })
  const runAction = useCallback((action: MenuAction, source: 'app' | 'menu' = 'app') => {
    const now = performance.now()
    const last = lastAction.current
    if (last.action === action && last.source !== source && now - last.at < 150) return
    lastAction.current = { action, source, at: now }
    menuHandlers.current[action]?.()
  }, [])

  useEffect(() => window.prismquill.onMenuAction((action) => runAction(action, 'menu')), [runAction])

  const modalOpen = shortcutsOpen || menu !== null || dialog !== null || settingsOpen || historyFor !== null
  const overlayOpen = palette !== null || modalOpen
  useEffect(() => {
    function handleKeyboard(event: KeyboardEvent) {
      if (event.key === 'Escape' && focusMode && !overlayOpen) {
        event.preventDefault()
        setFocusMode(false)
        return
      }
      const action = shortcutFor(event)
      if (!action) return
      event.preventDefault()
      event.stopPropagation()
      if (!modalOpen) runAction(action)
    }
    window.addEventListener('keydown', handleKeyboard, true)
    return () => window.removeEventListener('keydown', handleKeyboard, true)
  }, [focusMode, modalOpen, overlayOpen, runAction])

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

  const { closeUnusedFiles } = lib
  const commands = useMemo<PaletteCommand[]>(() => {
    const run = (action: MenuAction) => () => runAction(action)
    const list: Array<PaletteCommand | false> = [
      { id: 'quick-open', group: 'Go', label: 'Go to file…', shortcut: 'Ctrl+P', run: () => setPalette('') },
      hasDocument && { id: 'go-line', group: 'Go', label: 'Go to line…', run: () => setPalette(':') },
      { id: 'search', group: 'Go', label: 'Search in all files', shortcut: 'Ctrl+Shift+F', run: run('search') },
      hasDocument && { id: 'find', group: 'Go', label: 'Find in this document', shortcut: 'Ctrl+F', run: run('find') },
      { id: 'go-back', group: 'Go', label: 'Go back', shortcut: 'Alt+Left', run: run('go-back') },
      { id: 'go-forward', group: 'Go', label: 'Go forward', shortcut: 'Alt+Right', run: run('go-forward') },
      { id: 'new-file', group: 'File', label: 'New Markdown file…', shortcut: 'Ctrl+N', run: run('new-file') },
      { id: 'daily-note', group: 'File', label: 'Open today’s note', shortcut: 'Ctrl+Shift+D', run: run('daily-note') },
      { id: 'new-folder', group: 'File', label: 'New folder…', run: () => newEntry('folder') },
      { id: 'open-file', group: 'File', label: 'Open Markdown file…', shortcut: 'Ctrl+O', run: run('open-file') },
      { id: 'open-folder', group: 'File', label: 'Open folder…', shortcut: 'Ctrl+Shift+O', run: run('open-folder') },
      hasDocument && { id: 'save', group: 'File', label: 'Save', shortcut: 'Ctrl+S', run: run('save') },
      { id: 'save-all', group: 'File', label: 'Save all', shortcut: 'Ctrl+Alt+S', run: run('save-all') },
      { id: 'autosave', group: 'File', label: autosave ? 'Turn autosave off' : 'Turn autosave on', run: toggleAutosave },
      hasDocument && { id: 'export-html', group: 'File', label: 'Export as HTML…', run: run('export-html') },
      hasDocument && { id: 'export-pdf', group: 'File', label: 'Export as PDF…', run: run('export-pdf') },
      hasDocument && { id: 'export-docx', group: 'File', label: 'Export as Word…', run: run('export-docx') },
      hasDocument && { id: 'rename', group: 'File', label: 'Rename current file…', run: () => activeTab && renameEntry(activeTab.path) },
      hasDocument && { id: 'reveal', group: 'File', label: 'Reveal current file in file manager', run: () => activeTab && void window.prismquill.revealEntry(activeTab.path) },
      { id: 'clear-files', group: 'File', label: 'Remove single files without open tabs from the sidebar', run: () => void closeUnusedFiles() },
      { id: 'refresh', group: 'File', label: 'Refresh library', shortcut: 'F5', run: run('refresh') },
      ...TABLE_COMMANDS.map((entry) => entry !== null && hasDocument && mode !== 'preview' && {
        id: `table-${entry[0]}`,
        group: 'Table',
        label: `Table: ${entry[1].toLowerCase().replace('a to z', 'A to Z').replace('z to a', 'Z to A')}`,
        run: () => {
          if (editorRef.current?.inTable()) editorRef.current.table(entry[0])
          else notify('error', 'Put the cursor in a table first.')
        },
      }),
      hasDocument && { id: 'close-tab', group: 'Tabs', label: 'Close tab', shortcut: 'Ctrl+W', run: run('close-tab') },
      { id: 'reopen-tab', group: 'Tabs', label: 'Reopen closed tab', shortcut: 'Ctrl+Shift+T', run: run('reopen-tab') },
      { id: 'mode-preview', group: 'View', label: 'Preview mode', run: () => setMode('preview') },
      { id: 'mode-split', group: 'View', label: 'Split mode (edit + preview)', run: () => setMode('split') },
      { id: 'mode-edit', group: 'View', label: 'Edit mode', shortcut: 'Ctrl+E', run: () => setMode('edit') },
      { id: 'focus', group: 'View', label: focusMode ? 'Leave focus mode' : 'Focus mode', shortcut: 'Ctrl+Shift+Enter', run: run('toggle-focus') },
      { id: 'sidebar', group: 'View', label: 'Toggle sidebar', shortcut: 'Ctrl+\\', run: run('toggle-sidebar') },
      { id: 'outline', group: 'View', label: 'Toggle outline', shortcut: 'Ctrl+Shift+L', run: run('toggle-outline') },
      hasDocument && { id: 'history', group: 'File', label: 'Version history…', run: run('history') },
      { id: 'settings', group: 'App', label: 'Settings', shortcut: 'Ctrl+,', run: run('settings') },
      { id: 'theme', group: 'View', label: dark ? 'Switch to light theme' : 'Switch to dark theme', run: () => changePreferences({ theme: dark ? 'light' : 'dark' }) },
      { id: 'bigger', group: 'View', label: 'Larger reading text', run: () => setReadingScale((current) => Math.min(1.5, Math.round((current + 0.1) * 10) / 10)) },
      { id: 'smaller', group: 'View', label: 'Smaller reading text', run: () => setReadingScale((current) => Math.max(0.8, Math.round((current - 0.1) * 10) / 10)) },
      { id: 'reset-size', group: 'View', label: 'Reset reading text size', run: () => setReadingScale(1) },
      { id: 'shortcuts', group: 'Help', label: 'Keyboard shortcuts', shortcut: 'Ctrl+/', run: run('shortcuts') },
      { id: 'tour', group: 'Help', label: 'Open the feature tour', run: () => void openTour() },
    ]
    return list.filter((command): command is PaletteCommand => Boolean(command))
  }, [activeTab, autosave, changePreferences, closeUnusedFiles, dark, focusMode, hasDocument, mode, newEntry, notify, openTour, renameEntry, runAction, setMode, toggleAutosave])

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
  const showOutline = outlineOpen && Boolean(activeTab) && !focusMode

  return (
    <div className={`app-shell ${focusMode ? 'focus-mode' : ''}`}>
      {!focusMode && (
        <Toolbar
          breadcrumb={breadcrumb}
          hasDocument={Boolean(activeTab)}
          dirty={Boolean(activeTab && isDirty(activeTab))}
          saving={Boolean(activeTab && tabs.savingPath === activeTab.path)}
          sidebarOpen={sidebarOpen}
          outlineOpen={outlineOpen}
          dark={dark}
          mode={mode}
          exporting={exporting}
          onQuickOpen={() => runAction('quick-open')}
          onCommandPalette={() => runAction('command-palette')}
          onSave={() => void tabs.saveActive()}
          onToggleSidebar={toggleSidebar}
          onToggleOutline={toggleOutline}
          onToggleTheme={() => changePreferences({ theme: dark ? 'light' : 'dark' })}
          onToggleFocus={() => setFocusMode(true)}
          onExport={(format) => void exportAs(format)}
          onMode={setMode}
        />
      )}

      {library.roots.length === 0 ? (
        <EmptyState recent={lib.recent} onOpenFile={openFile} onOpenFolder={openFolder} onOpenTour={openTour} onOpenRecent={async (item) => showOpened(await lib.openRecent(item))} onClearRecent={lib.clearRecent} />
      ) : (
        <div className="workspace-shell">
          {sidebarOpen && !focusMode && (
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
              onClearFiles={() => void closeUnusedFiles()}
              onNewFile={() => newEntry('file')}
              onContextMenu={openExplorerMenu}
              view={sidebarView}
              onViewChange={(view) => { setSidebarView(view); if (view === 'search') setSearchFocusKey((current) => current + 1) }}
              searchFocusKey={searchFocusKey}
              searchPreset={searchPreset}
              searchRefreshKey={`${libraryVersion}:${savedKey}`}
              onOpenSearchResult={(result) => void openSearchResult(result)}
              onReplace={replaceInFiles}
              onUndoReplace={undoReplace}
            />
          )}
          <div className="document-shell">
            {!focusMode && <TabBar tabs={tabs.tabs} activePath={tabs.activePath} onSelect={tabs.setActivePath} onClose={(path) => { tabs.closeTab(path) }} onPin={tabs.pin} />}
            {activeTab ? (
              <>
                {activeTab.external && (
                  <ChangedBanner
                    kind={activeTab.external}
                    name={activeTab.name}
                    onReload={() => void tabs.reloadFromDisk(activeTab.path)}
                    onKeep={() => void tabs.keepLocal(activeTab.path)}
                    onClose={() => { tabs.closeTab(activeTab.path) }}
                  />
                )}
                {activeTab.changes && !activeTab.external && (
                  <ChangesBar
                    changes={activeTab.changes.lines}
                    onShow={(line) => {
                      if (mode !== 'edit') previewRef.current?.scrollToLine(Math.max(1, line - 2), true)
                      if (mode !== 'preview') editorRef.current?.showLine(Math.max(1, line - 2))
                    }}
                    onCompare={() => setHistoryFor({ path: activeTab.path, before: activeTab.changes?.before })}
                    onDismiss={() => tabs.dismissChanges(activeTab.path)}
                  />
                )}
                <div className="document-body">
                  <ErrorBoundary resetKey={activeTab.path}>
                  <DocumentPane
                    tab={activeTab}
                    mode={mode}
                    dark={dark}
                    livePaths={livePaths}
                    editorRef={editorRef}
                    previewRef={previewRef}
                    onChange={tabs.updateDraft}
                    onCursor={setCursor}
                    onNavigate={navigate}
                    onHeadings={updatePreviewHeadings}
                    onActiveHeading={setPreviewActive}
                    onSaveImage={saveImage}
                    onCopied={(text) => notify('success', text)}
                    remoteImages={remoteImages || remoteImagePaths.has(activeTab.path)}
                    onAllowRemoteImages={allowRemoteImages}
                    topLines={topLines}
                    noteNames={noteNames}
                    files={files}
                  />
                  </ErrorBoundary>
                  {showOutline && <OutlinePanel headings={headings} activeIndex={activeHeading} onSelect={selectHeading}>
                    <BacklinksPanel path={activeTab.path} refreshKey={`${libraryVersion}:${savedKey}`} onOpen={(link) => void openSearchResult(link)} />
                  </OutlinePanel>}
                </div>
                {!focusMode && (
                  <StatusBar
                    tab={activeTab}
                    rootName={activeRoot?.name}
                    dirty={isDirty(activeTab)}
                    mode={mode}
                    cursor={cursor}
                    autosave={autosave}
                    onToggleAutosave={toggleAutosave}
                  />
                )}
              </>
            ) : (
              <main className="no-document">
                <FileQuestion size={36} strokeWidth={1.5} />
                <h2>No document open</h2>
                <p>Pick a file from the explorer, or jump straight to one.</p>
                <div className="no-document-actions">
                  <button className="ghost-button" onClick={() => setPalette('')}><Search size={14} /> Quick Open <kbd>Ctrl</kbd><kbd>P</kbd></button>
                  <button className="ghost-button" onClick={() => newEntry('file')}><FilePlus2 size={14} /> New file <kbd>Ctrl</kbd><kbd>N</kbd></button>
                </div>
              </main>
            )}
          </div>
        </div>
      )}
      {focusMode && (
        <button className="focus-exit" onClick={() => setFocusMode(false)} title="Leave focus mode (Esc)">Esc · Leave focus mode</button>
      )}
      {palette !== null && (
        <QuickOpen
          key={palette}
          initialQuery={palette}
          files={files}
          commands={commands}
          recentPaths={tabs.recentPaths}
          onClose={() => { setPalette(null); editorRef.current?.focus() }}
          onOpen={(path) => { setPalette(null); void tabs.openPath(path, { preview: false }) }}
          onGoToLine={hasDocument ? jumpToLine : undefined}
        />
      )}
      {historyFor && activeTab?.path === historyFor.path && (
        <HistoryDialog
          path={activeTab.path}
          name={activeTab.name}
          current={activeTab.draft}
          before={historyFor.before}
          onRestore={(content) => {
            tabs.updateDraft(activeTab.path, content)
            setHistoryFor(null)
            notify('success', 'Restored. Save to keep it, or undo in the editor.')
          }}
          onClose={() => setHistoryFor(null)}
        />
      )}
      {settingsOpen && (
        <SettingsDialog
          preferences={preferences}
          onChange={changePreferences}
          autosave={autosave}
          onToggleAutosave={toggleAutosave}
          remoteImages={remoteImages}
          onRemoteImages={setRemoteImagesAlways}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {shortcutsOpen && <ShortcutSheet groups={SHORTCUT_GROUPS} onClose={() => setShortcutsOpen(false)} />}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
      {dialog && (
        <InputDialog
          title={dialog.title}
          label={dialog.label}
          initialValue={dialog.initialValue}
          confirmLabel={dialog.confirmLabel}
          selectStem={dialog.selectStem}
          choice={dialog.choice}
          onSubmit={dialog.submit}
          onClose={() => setDialog(null)}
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
  ['ctrl+shift+p', 'command-palette'],
  ['ctrl+n', 'new-file'],
  ['ctrl+shift+d', 'daily-note'],
  ['ctrl+s', 'save'],
  ['ctrl+alt+s', 'save-all'],
  ['ctrl+w', 'close-tab'],
  ['ctrl+shift+t', 'reopen-tab'],
  ['ctrl+tab', 'next-tab'],
  ['ctrl+shift+tab', 'prev-tab'],
  ['ctrl+b', 'toggle-sidebar'],
  ['ctrl+\\', 'toggle-sidebar'],
  ['ctrl+shift+l', 'toggle-outline'],
  ['ctrl+e', 'toggle-edit'],
  ['ctrl+shift+enter', 'toggle-focus'],
  ['ctrl+shift+f', 'search'],
  ['ctrl+/', 'shortcuts'],
  // Layouts where / needs Shift and \ needs AltGr, such as German.
  ['ctrl+shift+/', 'shortcuts'],
  ['ctrl+alt+\\', 'toggle-sidebar'],
  ['f5', 'refresh'],
  ['ctrl+f', 'find'],
  ['ctrl+,', 'settings'],
  ['alt+arrowleft', 'go-back'],
  ['alt+arrowright', 'go-forward'],
]

/** Inside the editor these keys format text instead of running the app-wide action. */
const EDITOR_OWNED = new Set(['ctrl+b', 'ctrl+f', 'alt+arrowleft', 'alt+arrowright'])

function shortcutFor(event: KeyboardEvent): MenuAction | null {
  // On non-Latin layouts (Cyrillic, Greek, Arabic…) use the letter printed on the physical key.
  const letter = /^Key([A-Z])$/.exec(event.code)
  const key = letter && !/^[\x20-\x7e]$/.test(event.key) && event.key.length === 1 ? letter[1] : event.key
  const combo = [event.ctrlKey || event.metaKey ? 'ctrl' : '', event.shiftKey ? 'shift' : '', event.altKey ? 'alt' : '', key.toLowerCase()]
    .filter(Boolean)
    .join('+')
  if (EDITOR_OWNED.has(combo) && event.target instanceof Element && event.target.closest('.cm-editor')) return null
  return SHORTCUTS.find(([shortcut]) => shortcut === combo)?.[1] ?? null
}

function decodeHash(hash: string) {
  try { return decodeURIComponent(hash.slice(1)) } catch { return hash.slice(1) }
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Files',
    items: [
      ['Quick open', 'Ctrl+P'], ['Command palette', 'Ctrl+Shift+P'], ['Search in all files', 'Ctrl+Shift+F'],
      ['New file', 'Ctrl+N'], ['Today’s note', 'Ctrl+Shift+D'], ['Open file', 'Ctrl+O'], ['Open folder', 'Ctrl+Shift+O'],
      ['Save', 'Ctrl+S'], ['Save all', 'Ctrl+Alt+S'], ['Refresh library', 'F5'],
    ],
  },
  {
    title: 'Tabs & view',
    items: [
      ['Close tab', 'Ctrl+W'], ['Reopen closed tab', 'Ctrl+Shift+T'], ['Next / previous tab', 'Ctrl+Tab Ctrl+Shift+Tab'],
      ['Edit ↔ preview', 'Ctrl+E'], ['Back / forward', 'Alt+← Alt+→'], ['Focus mode', 'Ctrl+Shift+Enter'], ['Toggle sidebar', 'Ctrl+\\'],
      ['Toggle outline', 'Ctrl+Shift+L'], ['Settings', 'Ctrl+,'], ['This sheet', 'Ctrl+/'],
    ],
  },
  {
    title: 'Formatting (in the editor)',
    items: [
      ['Bold / italic', 'Ctrl+B Ctrl+I'], ['Link', 'Ctrl+K'], ['Strikethrough', 'Ctrl+Shift+X'], ['Inline code', 'Ctrl+`'],
      ['Heading 1–6', 'Ctrl+1 Ctrl+6'], ['Numbered / bulleted list', 'Ctrl+Shift+7 Ctrl+Shift+8'], ['Task list', 'Ctrl+Shift+9'],
      ['Next / previous table cell', 'Tab Shift+Tab'], ['Find / replace', 'Ctrl+F'], ['Select next match', 'Ctrl+D'],
    ],
  },
  {
    title: 'Tips',
    items: [
      ['Paste a URL over selected text', 'makes a link'], ['Paste or drop an image', 'saves to assets/'],
      ['Click a task checkbox in the preview', 'ticks it in the source'], ['Type > in Quick Open', 'runs commands'], ['Type : in Quick Open', 'goes to a line'],
    ],
  },
]
