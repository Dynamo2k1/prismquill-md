const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, shell } = require('electron')
const fs = require('node:fs/promises')
const fsSync = require('node:fs')
const path = require('node:path')
const { pickEvictableRoot } = require('./library-utils.cjs')

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'prismquill',
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
])

const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown'])
const IMAGE_TYPES = new Map([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.svg', 'image/svg+xml'],
  ['.avif', 'image/avif'],
])
const IGNORED_DIRECTORIES = new Set(['.git', '.hg', '.svn', 'node_modules', 'dist', 'build', 'coverage', '.cache'])
const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024
const MAX_TREE_FILES = 5000

const MAX_ROOTS = 50
const SESSION_TABS_LIMIT = 100

let mainWindow = null
let roots = []
let pendingOpenPath = null
let initialOpen = null
let sessionTimer = null
let sessionState = { tabs: [], activePath: null }
const pendingExternalOpens = new Set()

function isMarkdown(filePath) {
  return MARKDOWN_EXTENSIONS.has(path.extname(filePath).toLowerCase())
}

function isInside(root, candidate) {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

function rootContaining(canonical) {
  return roots.find((root) => root.kind === 'file' ? canonical === root.rootPath : isInside(root.rootPath, canonical)) ?? null
}

async function assertAllowed(existingPath) {
  if (roots.length === 0) throw new Error('Open a Markdown file or folder first.')
  const canonical = await fs.realpath(existingPath)
  if (!rootContaining(canonical)) throw new Error('The requested path is outside the open files and folders.')
  return canonical
}

async function scanDirectory(rootPath) {
  let fileCount = 0
  const issues = []

  async function visit(directory) {
    let entries
    try {
      entries = await fs.readdir(directory, { withFileTypes: true })
    } catch (error) {
      issues.push(`${path.relative(rootPath, directory) || '.'}: ${error.message}`)
      return []
    }

    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    })

    const nodes = []
    for (const entry of entries) {
      if (fileCount >= MAX_TREE_FILES) break
      const absolutePath = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || IGNORED_DIRECTORIES.has(entry.name)) continue
        const children = await visit(absolutePath)
        if (children.length > 0) {
          nodes.push({
            kind: 'directory',
            name: entry.name,
            path: absolutePath,
            relativePath: path.relative(rootPath, absolutePath),
            children,
          })
        }
      } else if (entry.isFile() && isMarkdown(entry.name)) {
        fileCount += 1
        nodes.push({
          kind: 'file',
          name: entry.name,
          path: absolutePath,
          relativePath: path.relative(rootPath, absolutePath),
        })
      }
    }
    return nodes
  }

  const tree = await visit(rootPath)
  if (fileCount >= MAX_TREE_FILES) issues.push(`File list stopped at ${MAX_TREE_FILES} Markdown files.`)
  return { tree, fileCount, issues }
}

async function scanRoot(root) {
  if (root.kind === 'directory') return scanDirectory(root.rootPath)
  return {
    fileCount: 1,
    issues: [],
    tree: [{ kind: 'file', name: root.name, path: root.rootPath, relativePath: root.name }],
  }
}

function userDataFile(name) {
  return path.join(app.getPath('userData'), name)
}

async function readJson(name, fallback) {
  try {
    return JSON.parse(await fs.readFile(userDataFile(name), 'utf8'))
  } catch {
    return fallback
  }
}

async function writeJson(name, value) {
  await fs.mkdir(app.getPath('userData'), { recursive: true })
  await fs.writeFile(userDataFile(name), `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

async function readRecent() {
  const value = await readJson('recent.json', [])
  return Array.isArray(value) ? value.slice(0, 10) : []
}

async function writeRecent(items) {
  await writeJson('recent.json', items.slice(0, 10))
}

async function rememberRecent(item) {
  const recent = await readRecent()
  const next = [item, ...recent.filter((entry) => entry.path !== item.path)]
  await writeRecent(next)
}

async function readSettings() {
  const value = await readJson('settings.json', {})
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

async function updateSettings(patch) {
  await writeJson('settings.json', { ...(await readSettings()), ...patch })
}

async function isDirectory(candidate) {
  try {
    return (await fs.stat(candidate)).isDirectory()
  } catch {
    return false
  }
}

async function dialogStartDir() {
  const settings = await readSettings()
  if (typeof settings.lastDialogDir === 'string' && await isDirectory(settings.lastDialogDir)) return settings.lastDialogDir
  const [latest] = await readRecent()
  if (latest && typeof latest.path === 'string') {
    const directory = latest.kind === 'directory' ? latest.path : path.dirname(latest.path)
    if (await isDirectory(directory)) return directory
  }
  try { return app.getPath('documents') } catch { return app.getPath('home') }
}

function sessionSnapshot() {
  const tabs = sessionState.tabs.filter((tab) => rootContaining(tab.path))
  const activePath = sessionState.activePath && rootContaining(sessionState.activePath) ? sessionState.activePath : null
  return {
    roots: roots.map(({ kind, rootPath, lastUsed }) => ({ kind, rootPath, lastUsed })),
    tabs,
    activePath,
  }
}

async function flushSession() {
  clearTimeout(sessionTimer)
  sessionTimer = null
  await updateSettings({ session: sessionSnapshot() })
}

function scheduleSessionWrite() {
  clearTimeout(sessionTimer)
  sessionTimer = setTimeout(() => { flushSession().catch(() => {}) }, 300)
}

async function restoreSession() {
  const { session } = await readSettings()
  if (!session || !Array.isArray(session.roots)) return
  for (const saved of session.roots.slice(0, MAX_ROOTS)) {
    if (!saved || typeof saved.rootPath !== 'string') continue
    try {
      const { rootPath } = await addRoot(saved.rootPath)
      const root = roots.find((candidate) => candidate.rootPath === rootPath)
      if (root && Number.isFinite(saved.lastUsed)) root.lastUsed = saved.lastUsed
    } catch { /* Missing paths are skipped. */ }
  }
  const tabs = Array.isArray(session.tabs) ? session.tabs : []
  sessionState = {
    tabs: tabs
      .filter((tab) => tab && typeof tab.path === 'string' && rootContaining(tab.path))
      .slice(0, SESSION_TABS_LIMIT)
      .map((tab) => ({ path: tab.path, preview: Boolean(tab.preview) })),
    activePath: typeof session.activePath === 'string' && rootContaining(session.activePath) ? session.activePath : null,
  }
}

function serializeLibrary() {
  return { roots: roots.map(({ lastUsed: _lastUsed, ...root }) => root) }
}

async function addRoot(targetPath) {
  const canonical = await fs.realpath(path.resolve(targetPath))
  const stat = await fs.stat(canonical)
  if (!stat.isFile() && !stat.isDirectory()) throw new Error('Select a regular Markdown file or directory.')
  if (stat.isFile() && !isMarkdown(canonical)) throw new Error('Select a .md or .markdown file.')
  const kind = stat.isDirectory() ? 'directory' : 'file'

  const container = roots.find((root) => root.rootPath === canonical || (root.kind === 'directory' && isInside(root.rootPath, canonical)))
  if (container) {
    container.lastUsed = Date.now()
    return { kind, canonical, rootPath: container.rootPath }
  }

  const root = { kind, rootPath: canonical, name: path.basename(canonical) || canonical, lastUsed: Date.now() }
  Object.assign(root, await scanRoot(root))
  if (kind === 'directory') roots = roots.filter((existing) => !isInside(canonical, existing.rootPath))
  makeRoomForRoot()
  roots.push(root)
  return { kind, canonical, rootPath: canonical }
}

/** Single files opened over time pile up; drop the least recently used ones that have no open tab. */
function makeRoomForRoot() {
  while (roots.length >= MAX_ROOTS) {
    const evict = pickEvictableRoot(roots, sessionState.tabs.map((tab) => tab.path))
    if (!evict) throw new Error(`PrismQuill can keep up to ${MAX_ROOTS} folders and open files. Close a folder from the sidebar to open more.`)
    roots = roots.filter((root) => root !== evict)
  }
}

/** Removes every single-file entry that has no open tab. */
function closeUnusedFiles() {
  const open = new Set(sessionState.tabs.map((tab) => tab.path))
  roots = roots.filter((root) => root.kind !== 'file' || open.has(root.rootPath))
  scheduleSessionWrite()
  return serializeLibrary()
}

async function openRoot(targetPath) {
  const { kind, canonical, rootPath } = await addRoot(targetPath)
  const name = path.basename(canonical) || canonical
  await rememberRecent({ kind, path: canonical, name, lastOpened: Date.now() })
  await updateSettings({ lastDialogDir: path.dirname(canonical) })
  scheduleSessionWrite()
  return { library: serializeLibrary(), rootPath, targetPath: canonical, kind }
}

async function closeRoot(rootPath) {
  if (typeof rootPath !== 'string') throw new Error('Invalid library item.')
  roots = roots.filter((root) => root.rootPath !== rootPath)
  scheduleSessionWrite()
  return serializeLibrary()
}

async function refreshLibrary() {
  const next = []
  for (const root of roots) {
    let stat = null
    try { stat = await fs.stat(root.rootPath) } catch { /* Handled below. */ }
    if (root.kind === 'file') {
      if (stat?.isFile()) next.push(root)
      continue
    }
    if (!stat?.isDirectory()) {
      next.push({ ...root, tree: [], fileCount: 0, issues: ['This folder is no longer available.'] })
      continue
    }
    next.push({ ...root, ...(await scanDirectory(root.rootPath)) })
  }
  roots = next
  scheduleSessionWrite()
  return serializeLibrary()
}

function updateSession(state) {
  if (!state || !Array.isArray(state.tabs)) throw new Error('Invalid session state.')
  sessionState = {
    tabs: state.tabs
      .filter((tab) => tab && typeof tab.path === 'string' && rootContaining(tab.path))
      .slice(0, SESSION_TABS_LIMIT)
      .map((tab) => ({ path: tab.path, preview: Boolean(tab.preview) })),
    activePath: typeof state.activePath === 'string' && rootContaining(state.activePath) ? state.activePath : null,
  }
  scheduleSessionWrite()
}

function queueOpenRequest(targetPath) {
  const target = path.resolve(targetPath)
  pendingExternalOpens.add(target)
  if (mainWindow && !mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send('workspace:open-request', target)
  }
}

function relativeToRoot(canonical) {
  const root = rootContaining(canonical)
  return root?.kind === 'directory' ? path.relative(root.rootPath, canonical) : path.basename(canonical)
}

async function readDocument(filePath) {
  const canonical = await assertAllowed(filePath)
  if (!isMarkdown(canonical)) throw new Error('Only Markdown documents can be opened in the editor.')
  const stat = await fs.stat(canonical)
  if (!stat.isFile()) throw new Error('The selected item is not a regular file.')
  if (stat.size > MAX_DOCUMENT_BYTES) throw new Error('This document is larger than the 20 MiB editor limit.')
  return {
    path: canonical,
    name: path.basename(canonical),
    relativePath: relativeToRoot(canonical),
    content: await fs.readFile(canonical, 'utf8'),
    mtimeMs: stat.mtimeMs,
  }
}

async function handleSave(request) {
  if (!request || typeof request.path !== 'string' || typeof request.content !== 'string') {
    throw new Error('Invalid save request.')
  }
  if (Buffer.byteLength(request.content, 'utf8') > MAX_DOCUMENT_BYTES) {
    throw new Error('This document is larger than the 20 MiB editor limit.')
  }
  const canonical = await assertAllowed(request.path)
  if (!isMarkdown(canonical)) throw new Error('Only Markdown documents can be saved.')
  const stat = await fs.stat(canonical)
  if (!request.force && Number.isFinite(request.expectedMtimeMs) && Math.abs(stat.mtimeMs - request.expectedMtimeMs) > 1) {
    return { conflict: true, mtimeMs: stat.mtimeMs }
  }
  await fs.writeFile(canonical, request.content, 'utf8')
  const updated = await fs.stat(canonical)
  return { conflict: false, mtimeMs: updated.mtimeMs }
}

function stripLinkSuffix(href) {
  return href.split('#', 1)[0].split('?', 1)[0]
}

async function resolveRelativeDocument(currentFile, href) {
  const current = await assertAllowed(currentFile)
  let relative
  try {
    relative = decodeURIComponent(stripLinkSuffix(href))
  } catch {
    throw new Error('The document link has invalid percent encoding.')
  }
  if (!relative) return readDocument(current)
  const candidate = path.resolve(path.dirname(current), relative)
  return readDocument(candidate)
}

async function handleAssetRequest(request) {
  try {
    const url = new URL(request.url)
    if (url.hostname !== 'asset') return new Response('Not found', { status: 404 })
    const from = url.searchParams.get('from')
    const source = url.searchParams.get('src')
    if (!from || !source || /^[a-z][a-z0-9+.-]*:/i.test(source)) {
      return new Response('Bad request', { status: 400 })
    }
    const current = await assertAllowed(from)
    const candidate = path.resolve(path.dirname(current), stripLinkSuffix(source))
    const canonical = await assertAllowed(candidate)
    const contentType = IMAGE_TYPES.get(path.extname(canonical).toLowerCase())
    if (!contentType) return new Response('Unsupported image type', { status: 415 })
    const stat = await fs.stat(canonical)
    if (!stat.isFile() || stat.size > 25 * 1024 * 1024) return new Response('Image unavailable', { status: 413 })
    const data = await fs.readFile(canonical)
    return new Response(data, { headers: { 'Content-Type': contentType, 'Cache-Control': 'no-store' } })
  } catch {
    return new Response('Not found', { status: 404 })
  }
}

function findCliTarget(argv) {
  let args = argv.slice(1)
  if (!app.isPackaged) {
    // Unpackaged runs look like `electron [flags] <app path> [target]`; skip through the app path.
    const appPath = app.getAppPath()
    const index = args.findIndex((argument) => !argument.startsWith('-') && path.resolve(argument) === appPath)
    args = index >= 0 ? args.slice(index + 1) : args.slice(1)
  }
  for (const argument of args) {
    if (!argument.startsWith('-') && fsSync.existsSync(path.resolve(argument))) return path.resolve(argument)
  }
  return null
}

function sendMenuAction(action) {
  mainWindow?.webContents.send('menu:action', action)
}

function installMenu() {
  const item = (label, accelerator, action) => ({ label, accelerator, click: () => sendMenuAction(action) })
  const template = [
    {
      label: 'File',
      submenu: [
        item('Open Markdown…', 'CmdOrCtrl+O', 'open-file'),
        item('Open Folder…', 'CmdOrCtrl+Shift+O', 'open-folder'),
        item('Quick Open…', 'CmdOrCtrl+P', 'quick-open'),
        { type: 'separator' },
        item('Save', 'CmdOrCtrl+S', 'save'),
        item('Save All', 'CmdOrCtrl+Alt+S', 'save-all'),
        { type: 'separator' },
        item('Close Tab', 'CmdOrCtrl+W', 'close-tab'),
        item('Reopen Closed Tab', 'CmdOrCtrl+Shift+T', 'reopen-tab'),
        { type: 'separator' },
        item('Refresh Library', 'F5', 'refresh'),
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    {
      label: 'View',
      submenu: [
        item('Toggle Sidebar', 'CmdOrCtrl+B', 'toggle-sidebar'),
        item('Toggle Outline', 'CmdOrCtrl+Shift+L', 'toggle-outline'),
        item('Toggle Edit / Preview', 'CmdOrCtrl+E', 'toggle-edit'),
        { type: 'separator' },
        item('Next Tab', 'Ctrl+Tab', 'next-tab'),
        item('Previous Tab', 'Ctrl+Shift+Tab', 'prev-tab'),
        { type: 'separator' },
        { role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 620,
    show: false,
    backgroundColor: '#0d1117',
    title: 'PrismQuill MD',
    icon: path.join(__dirname, '..', 'build-resources', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  })
  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault())
  mainWindow.webContents.on('did-finish-load', () => {
    for (const target of pendingExternalOpens) {
      mainWindow?.webContents.send('workspace:open-request', target)
    }
  })
  if (process.env.VITE_DEV_SERVER_URL) mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  mainWindow.on('closed', () => { mainWindow = null })
}

ipcMain.handle('library:initial', async () => {
  const opened = initialOpen
  initialOpen = null
  return { library: serializeLibrary(), session: sessionSnapshot(), opened }
})
ipcMain.handle('library:refresh', () => refreshLibrary())
ipcMain.handle('library:close-root', (_event, rootPath) => closeRoot(rootPath))
ipcMain.handle('library:close-files', () => closeUnusedFiles())
ipcMain.handle('session:update', (_event, state) => updateSession(state))
ipcMain.handle('workspace:choose-file', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Open Markdown document',
    defaultPath: await dialogStartDir(),
    properties: ['openFile'],
    filters: [{ name: 'Markdown', extensions: ['md', 'markdown'] }],
  })
  return result.canceled ? null : openRoot(result.filePaths[0])
})
ipcMain.handle('workspace:choose-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Open Markdown folder',
    defaultPath: await dialogStartDir(),
    properties: ['openDirectory'],
  })
  return result.canceled ? null : openRoot(result.filePaths[0])
})
ipcMain.handle('workspace:accept-open', async (_event, targetPath) => {
  if (typeof targetPath !== 'string') throw new Error('Invalid open request.')
  const target = path.resolve(targetPath)
  if (!pendingExternalOpens.delete(target)) throw new Error('That open request has expired.')
  return openRoot(target)
})
ipcMain.handle('workspace:reject-open', (_event, targetPath) => {
  if (typeof targetPath === 'string') pendingExternalOpens.delete(path.resolve(targetPath))
})
ipcMain.handle('recent:list', () => readRecent())
ipcMain.handle('recent:clear', async () => { await writeRecent([]); return [] })
ipcMain.handle('recent:open', async (_event, targetPath) => {
  if (typeof targetPath !== 'string') throw new Error('Invalid recent item.')
  const recent = await readRecent()
  if (!recent.some((item) => item.path === targetPath)) throw new Error('That path is not in the recent list.')
  return openRoot(targetPath)
})
ipcMain.handle('document:read', (_event, filePath) => readDocument(filePath))
ipcMain.handle('document:save', (_event, request) => handleSave(request))
ipcMain.handle('document:open-relative', (_event, currentFile, href) => resolveRelativeDocument(currentFile, href))
ipcMain.handle('shell:open-external', async (_event, href) => {
  const url = new URL(href)
  if (!['https:', 'http:', 'mailto:'].includes(url.protocol)) throw new Error('Unsupported external link protocol.')
  await shell.openExternal(url.toString())
})

// Matches build.appId so Windows groups the window under the installed Start menu shortcut.
if (process.platform === 'win32') app.setAppUserModelId('io.prismquill.md')

const hasLock = app.requestSingleInstanceLock()
if (!hasLock) app.quit()
else {
  app.on('second-instance', async (_event, argv) => {
    const target = findCliTarget(argv)
    if (target) queueOpenRequest(target)
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(async () => {
    protocol.handle('prismquill', handleAssetRequest)
    installMenu()
    await restoreSession()
    pendingOpenPath = pendingOpenPath || findCliTarget(process.argv)
    if (pendingOpenPath) {
      try { initialOpen = await openRoot(pendingOpenPath) } catch (error) { dialog.showErrorBox('Could not open path', error.message) }
    }
    createWindow()
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
  })

  app.on('open-file', (event, filePath) => {
    event.preventDefault()
    if (!app.isReady()) pendingOpenPath = filePath
    else queueOpenRequest(filePath)
  })
}

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })

let sessionFlushed = false
app.on('before-quit', (event) => {
  if (sessionFlushed || !sessionTimer) return
  event.preventDefault()
  sessionFlushed = true
  flushSession().catch(() => {}).finally(() => app.quit())
})
