const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, shell } = require('electron')
const fs = require('node:fs/promises')
const fsSync = require('node:fs')
const path = require('node:path')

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

let mainWindow = null
let workspace = null
let pendingOpenPath = null
const pendingExternalOpens = new Set()

function isMarkdown(filePath) {
  return MARKDOWN_EXTENSIONS.has(path.extname(filePath).toLowerCase())
}

function isInside(root, candidate) {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

async function assertAllowed(existingPath) {
  if (!workspace) throw new Error('Open a Markdown file or folder first.')
  const canonical = await fs.realpath(existingPath)
  const allowed = workspace.kind === 'file'
    ? canonical === workspace.rootPath
    : isInside(workspace.rootPath, canonical)
  if (!allowed) throw new Error('The requested path is outside the open workspace.')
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

function settingsPath() {
  return path.join(app.getPath('userData'), 'recent.json')
}

async function readRecent() {
  try {
    const value = JSON.parse(await fs.readFile(settingsPath(), 'utf8'))
    return Array.isArray(value) ? value.slice(0, 10) : []
  } catch {
    return []
  }
}

async function writeRecent(items) {
  await fs.mkdir(path.dirname(settingsPath()), { recursive: true })
  await fs.writeFile(settingsPath(), `${JSON.stringify(items.slice(0, 10), null, 2)}\n`, 'utf8')
}

async function rememberRecent(item) {
  const recent = await readRecent()
  const next = [item, ...recent.filter((entry) => entry.path !== item.path)]
  await writeRecent(next)
}

async function serializeWorkspace() {
  if (!workspace) return null
  if (workspace.kind === 'file') {
    return {
      ...workspace,
      fileCount: 1,
      issues: [],
      tree: [{
        kind: 'file',
        name: path.basename(workspace.rootPath),
        path: workspace.rootPath,
        relativePath: path.basename(workspace.rootPath),
      }],
    }
  }
  const scan = await scanDirectory(workspace.rootPath)
  return { ...workspace, ...scan }
}

async function openWorkspace(targetPath) {
  const canonical = await fs.realpath(path.resolve(targetPath))
  const stat = await fs.stat(canonical)
  if (!stat.isFile() && !stat.isDirectory()) throw new Error('Select a regular Markdown file or directory.')
  if (stat.isFile() && !isMarkdown(canonical)) throw new Error('Select a .md or .markdown file.')

  workspace = {
    kind: stat.isDirectory() ? 'directory' : 'file',
    rootPath: canonical,
    name: path.basename(canonical) || canonical,
  }
  await rememberRecent({ ...workspace, lastOpened: Date.now() })
  const serialized = await serializeWorkspace()
  if (mainWindow) {
    mainWindow.setTitle(`${workspace.name} — PrismQuill MD`)
  }
  return serialized
}

function queueOpenRequest(targetPath) {
  const target = path.resolve(targetPath)
  pendingExternalOpens.add(target)
  if (mainWindow && !mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send('workspace:open-request', target)
  }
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
    relativePath: workspace.kind === 'directory' ? path.relative(workspace.rootPath, canonical) : path.basename(canonical),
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
  const start = app.isPackaged ? 1 : 2
  for (const argument of argv.slice(start)) {
    if (!argument.startsWith('-') && fsSync.existsSync(path.resolve(argument))) return path.resolve(argument)
  }
  return null
}

function sendMenuAction(action) {
  mainWindow?.webContents.send('menu:action', action)
}

function installMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'Open Markdown…', accelerator: 'CmdOrCtrl+O', click: () => sendMenuAction('open-file') },
        { label: 'Open Folder…', accelerator: 'CmdOrCtrl+Shift+O', click: () => sendMenuAction('open-folder') },
        { type: 'separator' },
        { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => sendMenuAction('save') },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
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

ipcMain.handle('workspace:get', () => serializeWorkspace())
ipcMain.handle('workspace:refresh', () => serializeWorkspace())
ipcMain.handle('workspace:choose-file', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Open Markdown document',
    properties: ['openFile'],
    filters: [{ name: 'Markdown', extensions: ['md', 'markdown'] }],
  })
  return result.canceled ? null : openWorkspace(result.filePaths[0])
})
ipcMain.handle('workspace:choose-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Open Markdown folder',
    properties: ['openDirectory'],
  })
  return result.canceled ? null : openWorkspace(result.filePaths[0])
})
ipcMain.handle('workspace:accept-open', async (_event, targetPath) => {
  if (typeof targetPath !== 'string') throw new Error('Invalid open request.')
  const target = path.resolve(targetPath)
  if (!pendingExternalOpens.delete(target)) throw new Error('That open request has expired.')
  return openWorkspace(target)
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
  return openWorkspace(targetPath)
})
ipcMain.handle('document:read', (_event, filePath) => readDocument(filePath))
ipcMain.handle('document:save', (_event, request) => handleSave(request))
ipcMain.handle('document:open-relative', (_event, currentFile, href) => resolveRelativeDocument(currentFile, href))
ipcMain.handle('shell:open-external', async (_event, href) => {
  const url = new URL(href)
  if (!['https:', 'http:', 'mailto:'].includes(url.protocol)) throw new Error('Unsupported external link protocol.')
  await shell.openExternal(url.toString())
})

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
    pendingOpenPath = pendingOpenPath || findCliTarget(process.argv)
    if (pendingOpenPath) {
      try { await openWorkspace(pendingOpenPath) } catch (error) { dialog.showErrorBox('Could not open path', error.message) }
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
