const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, screen, session, shell } = require('electron')
const fs = require('node:fs/promises')
const fsSync = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL, fileURLToPath } = require('node:url')
const { pickEvictableRoot, validateEntryName, withMarkdownExtension, assetFileName } = require('./library-utils.cjs')
const { readText, saveText, writeFileAtomic, createQueue } = require('./document-io.cjs')
const { createNoteIndex } = require('./note-index.cjs')
const { createResolver } = require('./links.cjs')
const { writeWord, PandocMissing } = require('./word-export.cjs')
const { createHistory } = require('./history.cjs')
const { createDraftStore } = require('./drafts.cjs')
const { createSearcher } = require('./search.cjs')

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
const MAX_ASSET_BYTES = 25 * 1024 * 1024
const MAX_SEARCH_FILE_BYTES = 2 * 1024 * 1024
const MAX_SEARCH_RESULTS = 1000
const WATCH_DEBOUNCE_MS = 300
const WATCH_MAX_DELAY_MS = 1000
const MAX_WATCHED_DIRECTORIES = 4000

let mainWindow = null
let roots = []
let pendingOpenPath = null
let initialOpen = null
let sessionTimer = null
let sessionState = { tabs: [], activePath: null }
const pendingExternalOpens = new Set()
const enqueueWrite = createQueue()
const planChanges = createSearcher({ maxFileBytes: MAX_SEARCH_FILE_BYTES, maxResults: MAX_SEARCH_RESULTS, timeoutMs: 30_000 })
const runSearch = createSearcher({ maxFileBytes: MAX_SEARCH_FILE_BYTES, maxResults: MAX_SEARCH_RESULTS })
let draftStore = null
let discardingDrafts = false
let windowClosing = false
/** Pages now showing a document whose internet images the user allowed. */
const remoteImagePages = new Set()
let startup = Promise.resolve()
let spellcheckOn = false

/** Registers a request handler that answers only the app's own page. */
function handle(channel, listener) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame?.parent !== null) throw new Error('Request refused.')
    return listener(event, ...args)
  })
}

/** Documents are untrusted: they get no permissions and no network, except images the user allowed. */
function restrictSession() {
  const allowed = new Set(['clipboard-sanitized-write'])
  // Off until a language is chosen, because Chromium downloads the dictionary by itself.
  session.defaultSession.setSpellCheckerEnabled(false)
  session.defaultSession.setPermissionRequestHandler((_contents, permission, respond) => respond(allowed.has(permission)))
  session.defaultSession.setPermissionCheckHandler((_contents, permission) => allowed.has(permission))
  const developmentHost = process.env.VITE_DEV_SERVER_URL ? new URL(process.env.VITE_DEV_SERVER_URL).host : null
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, respond) => {
    const dictionary = spellcheckOn && details.webContentsId === undefined && /^https:\/\/(?:[\w-]+\.gvt1\.com|dl\.google\.com)\//.test(details.url)
    const image = details.resourceType === 'image' && details.url.startsWith('https:') && remoteImagePages.has(details.webContentsId)
    respond({ cancel: !dictionary && !image && new URL(details.url).host !== developmentHost })
  })
}

/** Earlier versions of documents; a problem here never stops the user's work. */
let historyStore = null
let historyEnabled = true
function documentHistory() {
  historyStore ??= createHistory(path.join(app.getPath('userData'), 'history'))
  return historyStore
}
async function recordVersion(documentPath, content, source) {
  if (!historyEnabled || typeof content !== 'string') return
  await documentHistory().record(documentPath, content, source).catch((error) => console.error('Could not keep a version:', error.message))
}

const folderOf = (filePath) => {
  const root = rootContaining(filePath)
  return root?.kind === 'directory' ? root.rootPath : null
}
const noteIndex = createNoteIndex({ readText, rootOf: folderOf })

function drafts() {
  draftStore ??= createDraftStore(path.join(app.getPath('userData'), 'drafts'))
  return draftStore
}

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
  const directories = []

  async function visit(directory) {
    let entries
    try {
      entries = await fs.readdir(directory, { withFileTypes: true })
    } catch (error) {
      issues.push(`${path.relative(rootPath, directory) || '.'}: ${error.message}`)
      return []
    }
    directories.push(directory)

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
        // Folders without Markdown are left out, but a brand-new empty folder has to be visible.
        if (children.length > 0 || await isEmptyDirectory(absolutePath)) {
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
  return { tree, fileCount, issues, directories }
}

async function isEmptyDirectory(directory) {
  try { return (await fs.readdir(directory)).length === 0 } catch { return false }
}

async function scanRoot(root) {
  if (root.kind === 'directory') return scanDirectory(root.rootPath)
  return {
    fileCount: 1,
    issues: [],
    directories: [],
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
  await writeFileAtomic(userDataFile(name), `${JSON.stringify(value, null, 2)}\n`)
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

function updateSettings(patch) {
  return enqueueWrite('settings.json', async () => writeJson('settings.json', { ...(await readSettings()), ...patch }))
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
  return { roots: roots.map(({ lastUsed: _lastUsed, directories: _directories, ...root }) => root) }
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
  syncWatchers()
  return { kind, canonical, rootPath: canonical }
}

/** Single files opened over time pile up; drop the least recently used ones that have no open tab. */
function makeRoomForRoot() {
  while (roots.length >= MAX_ROOTS) {
    const evict = pickEvictableRoot(roots, sessionState.tabs.map((tab) => tab.path))
    if (!evict) throw new Error(`PrismQuill can keep up to ${MAX_ROOTS} folders and open files. Close a folder from the sidebar to open more.`)
    roots = roots.filter((root) => root !== evict)
  }
  syncWatchers()
}

/** Removes every single-file entry that has no open tab. */
function closeUnusedFiles() {
  const open = new Set(sessionState.tabs.map((tab) => tab.path))
  roots = roots.filter((root) => root.kind !== 'file' || open.has(root.rootPath))
  syncWatchers()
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
  syncWatchers()
  scheduleSessionWrite()
  return serializeLibrary()
}

async function refreshLibrary() {
  const scanned = new Map()
  for (const root of roots) {
    let stat = null
    try { stat = await fs.stat(root.rootPath) } catch { /* Handled below. */ }
    if (root.kind === 'file') {
      if (!stat?.isFile()) scanned.set(root.rootPath, null)
      continue
    }
    scanned.set(root.rootPath, stat?.isDirectory()
      ? await scanDirectory(root.rootPath)
      : { tree: [], fileCount: 0, directories: [], issues: ['This folder is no longer available.'] })
  }
  // Folders can be opened or closed while the scan runs, so the current list is updated, not replaced.
  roots = roots.filter((root) => scanned.get(root.rootPath) !== null)
  for (const root of roots) Object.assign(root, scanned.get(root.rootPath))
  syncWatchers()
  scheduleSessionWrite()
  return serializeLibrary()
}

/* ───────────────────────── Live file watching ───────────────────────── */

const watchers = new Map()
const pendingChanges = new Map()

/**
 * Lists what to watch. Recursive watching on Linux costs one kernel watch per file, node_modules
 * included, so only the folders shown in the library are watched there. Files are watched through their
 * folder because most editors save by replacing the file, which ends a watch on the file itself.
 */
function watchTargets() {
  const targets = new Map()
  const add = (rootPath, directory, recursive) => {
    const key = `${rootPath}\n${directory}`
    if (!targets.has(key) && targets.size < MAX_WATCHED_DIRECTORIES) targets.set(key, { rootPath, directory, recursive })
  }
  for (const root of roots) {
    if (root.kind === 'file') add(root.rootPath, path.dirname(root.rootPath), false)
    else if (process.platform === 'linux') for (const directory of root.directories) add(root.rootPath, directory, false)
    else add(root.rootPath, root.rootPath, true)
  }
  if (process.platform === 'linux') {
    // Open documents can live in folders the library hides, such as .github or build.
    for (const tab of sessionState.tabs) {
      const root = rootContaining(tab.path)
      if (root?.kind === 'directory') add(root.rootPath, path.dirname(tab.path), false)
    }
  }
  return targets
}

function stopWatching(key) {
  watchers.get(key)?.watcher.close()
  watchers.delete(key)
}

function isHiddenFromLibrary(rootPath, candidate) {
  return path.relative(rootPath, candidate).split(path.sep).some((part) => part.startsWith('.') || IGNORED_DIRECTORIES.has(part))
}

function handleWatchEvent(rootPath, directory, event, name) {
  const root = roots.find((candidate) => candidate.rootPath === rootPath)
  if (!root) return
  const changed = name ? path.join(directory, String(name)) : directory
  const open = sessionState.tabs.some((tab) => tab.path === changed)
  if (root.kind === 'file' ? changed !== rootPath : !open && isHiddenFromLibrary(rootPath, changed)) return
  if (event === 'rename') {
    // A folder that was moved or replaced needs a new watch; the rescan adds it back.
    for (const [key, watched] of watchers) if (watched.directory !== directory && isInside(changed, watched.directory)) stopWatching(key)
  }
  queueChange(rootPath, changed)
}

function syncWatchers() {
  const targets = watchTargets()
  for (const key of [...watchers.keys()]) if (!targets.has(key)) stopWatching(key)
  for (const [key, { rootPath, directory, recursive }] of targets) {
    if (watchers.has(key)) continue
    try {
      const watcher = fsSync.watch(directory, { recursive, persistent: false }, (event, name) => handleWatchEvent(rootPath, directory, event, name))
      watcher.on('error', () => stopWatching(key))
      watchers.set(key, { watcher, directory })
    } catch { /* Watching is best effort; F5 still refreshes. */ }
  }
}

function queueChange(rootPath, changedPath) {
  const entry = pendingChanges.get(rootPath) ?? { paths: new Set(), timer: null, since: Date.now() }
  entry.paths.add(changedPath)
  clearTimeout(entry.timer)
  // Wait for a quiet moment, but not forever: something may be writing to the folder all the time.
  const delay = Math.max(0, Math.min(WATCH_DEBOUNCE_MS, entry.since + WATCH_MAX_DELAY_MS - Date.now()))
  entry.timer = setTimeout(() => { flushChanges(rootPath).catch(() => {}) }, delay)
  pendingChanges.set(rootPath, entry)
}

async function changesTree(root, changed) {
  if (isHiddenFromLibrary(root.rootPath, changed)) return false
  const stat = await fs.stat(changed).catch(() => null)
  const listed = Boolean(findTreeNode(root.tree, changed))
  if (!stat) return listed || root.directories.includes(changed)
  if (stat.isDirectory()) return true
  return isMarkdown(changed) && !listed
}

async function flushChanges(rootPath) {
  const entry = pendingChanges.get(rootPath)
  pendingChanges.delete(rootPath)
  const root = roots.find((candidate) => candidate.rootPath === rootPath)
  if (!entry || !root) return
  const changedPaths = [...entry.paths]
  let structural = false
  if (root.kind === 'directory') {
    for (const changed of changedPaths) if (await changesTree(root, changed)) { structural = true; break }
  }
  if (structural) {
    try { Object.assign(root, await scanDirectory(root.rootPath)) } catch { /* Keep the previous tree. */ }
    syncWatchers()
  }
  mainWindow?.webContents.send('library:changed', { library: structural ? serializeLibrary() : null, changedPaths })
}

function findTreeNode(nodes, target) {
  for (const node of nodes) {
    if (node.path === target) return node
    if (node.children && isInside(node.path, target)) {
      const found = findTreeNode(node.children, target)
      if (found) return found
    }
  }
  return null
}

async function rescanRootFor(canonical) {
  const root = rootContaining(canonical)
  if (root?.kind === 'directory') {
    Object.assign(root, await scanDirectory(root.rootPath))
    syncWatchers()
  }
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
  syncWatchers()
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
    ...(await readText(canonical)),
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
  return enqueueWrite(path.resolve(request.path), () => saveDocument(request))
}

async function saveDocument(request) {
  let canonical
  let missing = false
  try {
    canonical = await assertAllowed(request.path)
  } catch (error) {
    if (fsSync.existsSync(request.path) || roots.length === 0) throw error
    // Deleted or moved while open. Only recreate it when the user asked for that.
    if (!request.recreate) return { missing: true, conflict: false, mtimeMs: 0 }
    const directory = await fs.realpath(path.dirname(path.resolve(request.path))).catch(() => null)
    if (!directory) throw new Error('The folder that held this file was moved or deleted. Put the folder back, or copy your text into a new file.')
    canonical = path.join(directory, path.basename(request.path))
    if (!rootContaining(canonical)) throw error
    missing = true
  }
  if (!isMarkdown(canonical)) throw new Error('Only Markdown documents can be saved.')
  if (!missing) {
    const stat = await fs.stat(canonical)
    if (!request.force && Number.isFinite(request.expectedMtimeMs) && Math.abs(stat.mtimeMs - request.expectedMtimeMs) > 1) {
      return { conflict: true, mtimeMs: stat.mtimeMs }
    }
  }
  const before = missing || !historyEnabled ? null : await readText(canonical).then((current) => current.content, () => null)
  const saved = await saveText(canonical, request.content, {
    fallback: { encoding: request.encoding, eol: request.eol },
    convertToUtf8: request.convertToUtf8 === true,
  })
  if (saved.unencodable) return { unencodable: true, encoding: saved.encoding, conflict: false, mtimeMs: request.expectedMtimeMs }
  const updated = await fs.stat(canonical)
  if (before !== request.content) await recordVersion(canonical, before, 'before')
  await recordVersion(canonical, request.content, 'saved')
  return { conflict: false, mtimeMs: updated.mtimeMs, encoding: saved.encoding, eol: saved.eol }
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
  // `/guide/intro.md` means "from the top of the library folder", as on documentation sites.
  const root = rootContaining(current)
  const base = relative.startsWith('/') && root?.kind === 'directory' ? path.join(root.rootPath, relative) : path.resolve(path.dirname(current), relative)
  const candidates = [base, `${base}.md`, `${base}.markdown`, path.join(base, 'README.md'), path.join(base, 'index.md')]
  for (const candidate of candidates) {
    const stat = await fs.stat(candidate).catch(() => null)
    if (stat?.isFile() && isMarkdown(candidate)) return readDocument(candidate)
  }
  const target = await fs.stat(base).catch(() => null)
  if (target?.isFile()) throw new Error(`${path.basename(base)} is not a Markdown document.`)
  throw new Error(target ? `The folder “${relative}” has no README.` : `“${relative}” was not found.`)
}

/** Reads an image referenced from a document, enforcing the same root and type checks as the preview. */
async function loadAsset(assetUrl) {
  const url = new URL(assetUrl)
  if (url.protocol !== 'prismquill:' || url.hostname !== 'asset') throw new Error('Not found')
  const from = url.searchParams.get('from')
  const source = url.searchParams.get('src')
  if (!from || !source || /^[a-z][a-z0-9+.-]*:/i.test(source)) throw new Error('Bad request')
  const current = await assertAllowed(from)
  let relative = stripLinkSuffix(source)
  try { relative = decodeURIComponent(relative) } catch { /* Use the raw path. */ }
  const candidate = path.resolve(path.dirname(current), relative)
  const canonical = await fs.realpath(candidate)
  // A document opened on its own may show images from its own folder, but nothing above it.
  if (!rootContaining(canonical) && !isInside(path.dirname(current), canonical)) throw new Error('Not found')
  const contentType = IMAGE_TYPES.get(path.extname(canonical).toLowerCase())
  if (!contentType) throw new Error('Unsupported image type')
  const stat = await fs.stat(canonical)
  if (!stat.isFile() || stat.size > MAX_ASSET_BYTES) throw new Error('Image unavailable')
  return { data: await fs.readFile(canonical), contentType }
}

async function handleAssetRequest(request) {
  try {
    const { data, contentType } = await loadAsset(request.url)
    return new Response(data, { headers: { 'Content-Type': contentType, 'Cache-Control': 'no-store' } })
  } catch {
    return new Response('Not found', { status: 404 })
  }
}

/* ───────────────────────── Images pasted into the editor ───────────────────────── */

async function saveAsset(currentFile, bytes, extension) {
  const current = await assertAllowed(currentFile)
  const ext = String(extension ?? '').toLowerCase()
  if (!IMAGE_TYPES.has(ext)) throw new Error('Only PNG, JPEG, GIF, WebP, SVG and AVIF images can be pasted.')
  const data = Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes ?? []))
  if (data.length === 0) throw new Error('The pasted image is empty.')
  if (data.length > MAX_ASSET_BYTES) throw new Error('Images larger than 25 MiB cannot be pasted.')
  const directory = path.join(path.dirname(current), 'assets')
  await fs.mkdir(directory, { recursive: true })
  const original = assetFileName(current, ext)
  let name = original
  for (let attempt = 2; fsSync.existsSync(path.join(directory, name)); attempt += 1) {
    name = original.replace(/(\.[a-z0-9]+)$/i, `-${attempt}$1`)
  }
  await fs.writeFile(path.join(directory, name), data, { flag: 'wx' })
  return `assets/${name}`
}

/* ───────────────────────── File management ───────────────────────── */

async function directoryFor(targetPath) {
  const canonical = await assertAllowed(targetPath)
  const stat = await fs.stat(canonical)
  const directory = stat.isDirectory() ? canonical : path.dirname(canonical)
  // A single opened file has no folder in the library; creating siblings would escape it.
  if (!rootContaining(directory) || rootContaining(directory).kind !== 'directory') {
    throw new Error('New files can only be created inside an open folder.')
  }
  return directory
}

async function createEntry(parentPath, name, kind, content) {
  if (content !== undefined && typeof content !== 'string') throw new Error('Invalid text.')
  const directory = await directoryFor(parentPath)
  const valid = validateEntryName(name)
  const target = path.join(directory, kind === 'file' ? withMarkdownExtension(valid) : valid)
  if (fsSync.existsSync(target)) throw new Error(`${path.basename(target)} already exists.`)
  if (kind === 'file') {
    const title = path.basename(target, path.extname(target))
    await fs.writeFile(target, content ?? `# ${title}\n\n`, { encoding: 'utf8', flag: 'wx' })
  } else {
    await fs.mkdir(target)
  }
  return { library: await rescanRootFor(target), path: target }
}

/** Opens a note in a folder directly below a library folder, and creates both when they are missing. */
async function openOrCreate(rootPath, folder, name, content) {
  if (typeof content !== 'string') throw new Error('Invalid text.')
  const wanted = path.join(await directoryFor(rootPath), validateEntryName(folder))
  await fs.mkdir(wanted, { recursive: true })
  const target = path.join(await directoryFor(wanted), withMarkdownExtension(validateEntryName(name)))
  let created = true
  try { await fs.writeFile(target, content, { encoding: 'utf8', flag: 'wx' }) } catch (error) {
    if (error.code !== 'EEXIST') throw error
    created = false
  }
  return { library: await rescanRootFor(target), path: target, created }
}

/** Checks a new name and returns where the entry would go. */
async function renameTarget(targetPath, name) {
  const canonical = await assertAllowed(targetPath)
  const root = rootContaining(canonical)
  if (root.rootPath === canonical) throw new Error('Rename library folders and files from your file manager.')
  const stat = await fs.stat(canonical)
  let next = validateEntryName(name)
  if (stat.isFile()) {
    if (!isMarkdown(canonical)) throw new Error('Only Markdown files can be renamed here.')
    next = withMarkdownExtension(next)
  }
  const target = path.join(path.dirname(canonical), next)
  // On a case-insensitive disk, changing only the case finds the same file; anything else is taken.
  const taken = await fs.lstat(target).catch(() => null)
  if (taken && !(taken.ino === stat.ino && taken.dev === stat.dev && target.toLowerCase() === canonical.toLowerCase())) throw new Error(`${next} already exists.`)
  return { canonical, target }
}

/** Tells how many links in which files a rename would break. */
async function linksToRename(targetPath, name) {
  const { canonical, target } = await renameTarget(targetPath, name)
  if (target === canonical) return { links: 0, paths: [] }
  const { plan } = await noteIndex.planRename(libraryFilePaths(), canonical, target)
  return { links: [...plan.values()].reduce((sum, { links }) => sum + links, 0), paths: [...plan.keys()] }
}

/** Changes a file for the user, unless someone else wrote to it since it was read. */
function rewriteFile(file, expected, content) {
  return enqueueWrite(file, async () => {
    const current = await readText(file)
    if (current.content !== expected) throw new Error('changed')
    const saved = await saveText(file, content, { fallback: { encoding: current.encoding, eol: current.eol }, convertToUtf8: false })
    if (saved.unencodable) throw new Error('unencodable')
    await recordVersion(file, current.content, 'before')
    await recordVersion(file, content, 'saved')
  })
}

async function renameEntry(targetPath, name, updateLinks) {
  const { canonical, target } = await renameTarget(targetPath, name)
  if (target === canonical) return { library: serializeLibrary(), path: canonical, updated: [], skipped: [] }
  const { plan, texts } = updateLinks ? await noteIndex.planRename(libraryFilePaths(), canonical, target) : { plan: new Map(), texts: new Map() }
  await fs.rename(canonical, target)
  await documentHistory().move(canonical, target).catch(() => {})
  const updated = []
  const skipped = []
  for (const [oldPath, { content }] of plan) {
    const file = oldPath === canonical || oldPath.startsWith(canonical + path.sep) ? target + oldPath.slice(canonical.length) : oldPath
    try {
      await rewriteFile(file, texts.get(oldPath), content)
      updated.push(file)
    } catch { skipped.push(path.basename(file)) }
  }
  return { library: await rescanRootFor(target), path: target, updated, skipped }
}

/** Opens the note a [[wikilink]] means, or tells that there is none yet. */
async function openNote(currentFile, name) {
  const current = await assertAllowed(currentFile)
  if (typeof name !== 'string') throw new Error('Invalid link.')
  const found = createResolver(libraryFilePaths(), folderOf).wiki(current, name.trim())
  return found ? readDocument(found) : null
}

async function listBacklinks(filePath) {
  const target = await assertAllowed(filePath)
  const links = await noteIndex.backlinks(libraryFilePaths(), target)
  return links.map((link) => ({ ...link, name: path.basename(link.path), relativePath: relativeToRoot(link.path) }))
}

async function deleteEntry(targetPath) {
  const canonical = await assertAllowed(targetPath)
  const root = rootContaining(canonical)
  if (root.rootPath === canonical) throw new Error('Use Close to remove a library folder; it will not be deleted.')
  const stat = await fs.stat(canonical)
  if (stat.isFile() && !isMarkdown(canonical)) throw new Error('Only Markdown files can be deleted here.')
  await shell.trashItem(canonical)
  return { library: await rescanRootFor(path.dirname(canonical)), path: canonical }
}

/* ───────────────────────── Full-text search ───────────────────────── */

function libraryFilePaths() {
  const files = []
  const walk = (nodes) => {
    for (const node of nodes) {
      if (node.kind === 'file') files.push(node.path)
      else if (node.children) walk(node.children)
    }
  }
  for (const root of roots) walk(root.tree)
  return [...new Set(files)]
}

function searchLibrary(request) {
  const files = libraryFilePaths().map((filePath) => ({
    path: filePath,
    name: path.basename(filePath),
    relativePath: relativeToRoot(filePath),
    rootName: rootContaining(filePath)?.name ?? '',
  }))
  return runSearch(files, request)
}

/* ───────────────────────── Replace in files ───────────────────────── */

/** The files changed by the last replace, so it can be undone. */
let lastReplace = []

async function changesFor(request, include) {
  if (typeof request?.replacement !== 'string') throw new Error('Invalid replacement.')
  const files = libraryFilePaths().filter(include).map((filePath) => ({ path: filePath }))
  return (await planChanges(files, request, true)).changes
}

async function planReplace(request, excluded) {
  const left = new Set(Array.isArray(excluded) ? excluded : [])
  const changes = await changesFor(request, (filePath) => !left.has(filePath))
  return { count: changes.reduce((sum, { count }) => sum + count, 0), paths: changes.map((change) => change.path) }
}

async function applyChanges(changes) {
  const result = { count: 0, updated: [], skipped: [] }
  const written = []
  for (const change of changes) {
    try {
      if (!rootContaining(change.path)) throw new Error('closed')
      await rewriteFile(change.path, change.before, change.after)
      written.push(change)
      result.updated.push(change.path)
      result.count += change.count
    } catch { result.skipped.push(path.basename(change.path)) }
  }
  return { result, written }
}

/** Replaces in the files the user agreed to, and nowhere else. */
async function applyReplace(request, paths) {
  const agreed = new Set(Array.isArray(paths) ? paths : [])
  const { result, written } = await applyChanges(await changesFor(request, (filePath) => agreed.has(filePath)))
  if (written.length > 0) lastReplace = written
  return result
}

async function undoReplace() {
  const changes = lastReplace.map((change) => ({ ...change, before: change.after, after: change.before }))
  lastReplace = []
  return (await applyChanges(changes)).result
}

/* ───────────────────────── Export ───────────────────────── */

const appDistDirectory = path.join(__dirname, '..', 'dist')

/** Inlines fonts referenced by the app's stylesheet so exported files render the same anywhere. */
async function inlineFontUrls(css) {
  const pattern = /url\((["']?)([^"')]+\.(?:woff2))\1\)/g
  const urls = [...new Set([...css.matchAll(pattern)].map((match) => match[2]))]
  const replacements = new Map()
  let total = 0
  for (const url of urls) {
    try {
      let data = null
      if (url.startsWith('file:')) {
        const filePath = fileURLToPath(url)
        if (!isInside(appDistDirectory, path.resolve(filePath))) continue
        data = await fs.readFile(filePath)
      } else if (process.env.VITE_DEV_SERVER_URL && url.startsWith(process.env.VITE_DEV_SERVER_URL)) {
        const response = await fetch(url)
        if (response.ok) data = Buffer.from(await response.arrayBuffer())
      }
      if (!data || total + data.length > 12 * 1024 * 1024) continue
      total += data.length
      replacements.set(url, `data:font/woff2;base64,${data.toString('base64')}`)
    } catch { /* Fall back to system fonts. */ }
  }
  return css.replace(pattern, (whole, _quote, url) => replacements.has(url) ? `url("${replacements.get(url)}")` : whole)
}

async function inlineImages(html) {
  const pattern = /src="(prismquill:\/\/asset\/[^"]+)"/g
  const sources = [...new Set([...html.matchAll(pattern)].map((match) => match[1]))]
  const replacements = new Map()
  for (const source of sources) {
    try {
      const { data, contentType } = await loadAsset(source.replace(/&amp;/g, '&'))
      replacements.set(source, `data:${contentType};base64,${data.toString('base64')}`)
    } catch { replacements.set(source, '') }
  }
  return html.replace(pattern, (_whole, source) => `src="${replacements.get(source) ?? ''}"`)
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
}

/** A PDF is read far from the library, where links to neighbouring files lead nowhere. */
function dropRelativeLinks(html) {
  return html.replace(/ href="(?!https?:|mailto:|#)[^"]*"/gi, '')
}

async function buildExportPage(request, canonical) {
  const css = await inlineFontUrls(typeof request.css === 'string' ? request.css : '')
  const body = await inlineImages(request.html)
  const title = path.basename(canonical, path.extname(canonical))
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="PrismQuill MD">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: https:; style-src 'unsafe-inline'; font-src data:">
<title>${escapeHtml(title)}</title>
<style>${css}
html, body { background: #fff !important; }
html, body { width: auto; height: auto; overflow: visible; min-width: 0; background: var(--preview-bg, #fff); }
body { margin: 0; }
.markdown-body { margin: 0 auto; }
.heading-anchor, .copy-code { display: none !important; }
@media print { .markdown-body { padding: 0 3px !important; max-width: none !important; } .preview-pane, .markdown-body { overflow: visible !important; } tr, img, .mermaid-block, .katex-display { break-inside: avoid; } h1, h2, h3, h4, h5, h6, .code-toolbar, .callout-title { break-after: avoid; } .code-frame { overflow: visible; } pre { white-space: pre-wrap; overflow-wrap: anywhere; } thead { display: table-header-group; } .markdown-body table { display: table; width: 100%; } }
</style>
</head>
<body>
<article class="markdown-body">${body}</article>
</body>
</html>
`
}

const EXPORT_FORMATS = { pdf: { name: 'PDF', extensions: ['pdf'] }, html: { name: 'HTML', extensions: ['html', 'htm'] }, docx: { name: 'Word', extensions: ['docx'] } }

async function exportWord(html, target) {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'prismquill-export-'))
  try {
    const written = path.join(temporary, 'export.docx')
    const work = path.join(temporary, 'work')
    await fs.mkdir(work)
    await writeWord(`<!doctype html><meta charset="utf-8">${await inlineImages(dropRelativeLinks(html))}`, written, { directory: work })
    await fs.copyFile(written, target)
    return { path: target }
  } catch (error) {
    if (!(error instanceof PandocMissing)) throw error
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'info',
      message: 'Word export needs Pandoc',
      detail: 'Pandoc is a free program that writes Word documents. Install it, then export again.',
      buttons: ['Open pandoc.org', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
    })
    if (response === 0) await shell.openExternal('https://pandoc.org/installing.html')
    return null
  } finally {
    await fs.rm(temporary, { recursive: true, force: true }).catch(() => {})
  }
}

async function exportDocument(request) {
  if (!request || typeof request.path !== 'string' || typeof request.html !== 'string') throw new Error('Invalid export request.')
  const format = Object.hasOwn(EXPORT_FORMATS, request.format) ? request.format : 'html'
  const { name, extensions } = EXPORT_FORMATS[format]
  const canonical = await assertAllowed(request.path)
  const base = path.basename(canonical, path.extname(canonical))
  const result = await dialog.showSaveDialog(mainWindow, {
    title: `Export as ${name}`,
    defaultPath: path.join(path.dirname(canonical), `${base}.${format}`),
    filters: [{ name, extensions }],
  })
  if (result.canceled || !result.filePath) return null
  if (format === 'docx') return exportWord(request.html, result.filePath)
  const page = await buildExportPage(format === 'pdf' ? { ...request, html: dropRelativeLinks(request.html) } : request, canonical)
  if (format === 'html') {
    await fs.writeFile(result.filePath, page, 'utf8')
    return { path: result.filePath }
  }

  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'prismquill-export-'))
  const htmlPath = path.join(temporary, 'export.html')
  const printer = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
  })
  const pageId = printer.webContents.id
  if (request.remoteImages === true) remoteImagePages.add(pageId)
  try {
    await fs.writeFile(htmlPath, page, 'utf8')
    await printer.loadURL(pathToFileURL(htmlPath).toString())
    const pdf = await printer.webContents.printToPDF({
      printBackground: true,
      // Bookmarks for the headings need the tagged structure.
      generateTaggedPDF: true,
      generateDocumentOutline: true,
      pageSize: 'A4',
      margins: { top: 0.6, bottom: 0.6, left: 0.6, right: 0.6 },
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;font-size:8px;color:#888;text-align:center;font-family:sans-serif"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    })
    await fs.writeFile(result.filePath, pdf)
    return { path: result.filePath }
  } finally {
    printer.destroy()
    remoteImagePages.delete(pageId)
    await fs.rm(temporary, { recursive: true, force: true }).catch(() => {})
  }
}

/** Paths named on the command line. Desktop launchers may pass several, as paths or file:// URLs. */
function findCliTargets(argv, workingDirectory = process.cwd()) {
  let args = argv.slice(1)
  if (!app.isPackaged) {
    // Unpackaged runs look like `electron [flags] <app path> [target]`; skip through the app path.
    const appPath = app.getAppPath()
    const index = args.findIndex((argument) => !argument.startsWith('-') && path.resolve(argument) === appPath)
    args = index >= 0 ? args.slice(index + 1) : args.slice(1)
  }
  const targets = []
  for (const argument of args) {
    if (argument.startsWith('-')) continue
    let target = argument
    if (/^file:/i.test(argument)) {
      try { target = fileURLToPath(argument) } catch { continue }
    }
    target = path.resolve(workingDirectory, target)
    if (fsSync.existsSync(target)) targets.push(target)
  }
  return targets.slice(0, MAX_ROOTS)
}

function sendMenuAction(action) {
  mainWindow?.webContents.send('menu:action', action)
}

function installMenu() {
  const item = (label, accelerator, action) => ({ label, ...(accelerator ? { accelerator } : {}), click: () => sendMenuAction(action) })
  const template = [
    {
      label: 'File',
      submenu: [
        item('Open Markdown…', 'CmdOrCtrl+O', 'open-file'),
        item('Open Folder…', 'CmdOrCtrl+Shift+O', 'open-folder'),
        item('Quick Open…', 'CmdOrCtrl+P', 'quick-open'),
        item('New Markdown File…', 'CmdOrCtrl+N', 'new-file'),
        item('Today’s Note', 'CmdOrCtrl+Shift+D', 'daily-note'),
        { type: 'separator' },
        item('Save', 'CmdOrCtrl+S', 'save'),
        item('Save All', 'CmdOrCtrl+Alt+S', 'save-all'),
        { type: 'separator' },
        item('Export as HTML…', null, 'export-html'),
        item('Export as PDF…', null, 'export-pdf'),
        item('Export as Word…', null, 'export-docx'),
        { type: 'separator' },
        item('Close Tab', 'CmdOrCtrl+W', 'close-tab'),
        item('Reopen Closed Tab', 'CmdOrCtrl+Shift+T', 'reopen-tab'),
        { type: 'separator' },
        item('Version History…', null, 'history'),
        item('Refresh Library', 'F5', 'refresh'),
        { type: 'separator' },
        item('Settings…', 'Ctrl+,', 'settings'),
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
        { type: 'separator' },
        item('Find…', null, 'find'),
        item('Find in Library…', 'CmdOrCtrl+Shift+F', 'search'),
        item('Command Palette…', 'CmdOrCtrl+Shift+P', 'command-palette'),
      ],
    },
    {
      label: 'View',
      submenu: [
        item('Toggle Sidebar', 'CmdOrCtrl+\\', 'toggle-sidebar'),
        item('Toggle Outline', 'CmdOrCtrl+Shift+L', 'toggle-outline'),
        item('Toggle Edit / Preview', 'CmdOrCtrl+E', 'toggle-edit'),
        item('Focus Mode', 'CmdOrCtrl+Shift+Enter', 'toggle-focus'),
        item('Keyboard Shortcuts', 'CmdOrCtrl+/', 'shortcuts'),
        { type: 'separator' },
        item('Back', null, 'go-back'),
        item('Forward', null, 'go-forward'),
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

/** Turns the spell checker on for one language and waits until its dictionary is ready. */
async function setSpellcheck(language) {
  const target = session.defaultSession
  spellcheckOn = Boolean(language)
  if (!language) { target.setSpellCheckerEnabled(false); return }
  if (!target.availableSpellCheckerLanguages.includes(language)) throw new Error('That language has no dictionary.')
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error('The dictionary took too long to download. Check the connection and try again.')), 60_000)
    const ready = (_event, code) => { if (code === language || language.startsWith(code) || code.startsWith(language)) finish() }
    const failed = () => finish(new Error('The dictionary could not be downloaded. Check the connection and try again.'))
    function finish(error) {
      clearTimeout(timer)
      target.off('spellcheck-dictionary-initialized', ready)
      target.off('spellcheck-dictionary-download-failure', failed)
      if (error) { spellcheckOn = false; target.setSpellCheckerEnabled(false); reject(error) } else resolve()
    }
    target.on('spellcheck-dictionary-initialized', ready)
    target.on('spellcheck-dictionary-download-failure', failed)
    target.setSpellCheckerEnabled(true)
    // Choosing the current language again would not load it a second time.
    target.setSpellCheckerLanguages([])
    target.setSpellCheckerLanguages([language])
  })
}

/** The right-click menu for text; the explorer shows its own. */
function showTextMenu(params) {
  const contents = mainWindow.webContents
  const items = []
  if (params.misspelledWord) {
    for (const word of params.dictionarySuggestions) items.push({ label: word, click: () => contents.replaceMisspelling(word) })
    if (params.dictionarySuggestions.length === 0) items.push({ label: 'No suggestions', enabled: false })
    items.push({ label: 'Add to Dictionary', click: () => session.defaultSession.addWordToSpellCheckerDictionary(params.misspelledWord) }, { type: 'separator' })
  }
  if (params.isEditable) items.push({ role: 'cut', enabled: params.editFlags.canCut }, { role: 'copy', enabled: params.editFlags.canCopy }, { role: 'paste' }, { type: 'separator' }, { role: 'selectAll' })
  else if (params.selectionText.trim()) items.push({ role: 'copy' })
  if (items.length > 0) Menu.buildFromTemplate(items).popup({ window: mainWindow })
}

const windowFile = () => path.join(app.getPath('userData'), 'window.json')

/** The window's last place, unless the screen it was on is gone. */
function savedWindow() {
  try {
    const { x, y, width, height, maximized } = JSON.parse(require('node:fs').readFileSync(windowFile(), 'utf8'))
    if (![x, y, width, height].every(Number.isInteger)) return {}
    const visible = screen.getAllDisplays().some(({ workArea }) => x < workArea.x + workArea.width - 80 && x + width > workArea.x + 80 && y >= workArea.y - 20 && y < workArea.y + workArea.height - 80)
    return { width, height, ...(visible ? { x, y } : {}), maximized: maximized === true }
  } catch { return {} }
}

function rememberWindow() {
  const bounds = { ...mainWindow.getNormalBounds(), maximized: mainWindow.isMaximized() }
  try { require('node:fs').writeFileSync(windowFile(), JSON.stringify(bounds)) } catch { /* The next start uses the default size. */ }
}

function createWindow() {
  const { maximized, ...bounds } = savedWindow()
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    ...bounds,
    minWidth: 640,
    minHeight: 480,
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
  mainWindow.once('ready-to-show', () => { if (maximized) mainWindow.maximize(); mainWindow.show() })
  mainWindow.on('close', () => { windowClosing = true; rememberWindow() })
  mainWindow.webContents.on('context-menu', (_event, params) => showTextMenu(params))
  // Electron cancels the close without a word when the page has unsaved edits, so ask here.
  mainWindow.webContents.on('will-prevent-unload', (event) => {
    const closing = windowClosing
    windowClosing = false
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'warning',
      message: 'You have unsaved changes.',
      detail: closing ? 'Save them before closing?' : 'Save them before reloading?',
      buttons: ['Save all', 'Don’t save', 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    })
    if (choice === 0) sendMenuAction(closing ? 'save-and-close' : 'save-and-reload')
    if (choice !== 1) return
    discardingDrafts = true
    event.preventDefault()
  })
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

handle('library:initial', async () => {
  await startup
  const opened = initialOpen
  initialOpen = null
  const saved = await drafts().list()
  if (discardingDrafts) for (const draft of saved) await drafts().remove(draft.path)
  const recovered = discardingDrafts ? [] : saved.filter((draft) => rootContaining(draft.path))
  discardingDrafts = false
  return { library: serializeLibrary(), session: sessionSnapshot(), opened, drafts: recovered }
})
handle('history:enable', (_event, enabled) => { historyEnabled = enabled !== false })
handle('history:record', async (_event, documentPath, content, source) => {
  if (!['before', 'outside', 'discarded'].includes(source)) throw new Error('Invalid version.')
  await recordVersion(await assertAllowed(documentPath), content, source)
})
handle('history:list', async (_event, documentPath) => documentHistory().list(await assertAllowed(documentPath)))
handle('history:read', async (_event, documentPath, id) => documentHistory().read(await assertAllowed(documentPath), id))
handle('history:clear', () => documentHistory().clear())
handle('draft:save', (_event, draft) => {
  if (!draft || typeof draft.path !== 'string' || typeof draft.draft !== 'string') throw new Error('Invalid draft.')
  if (discardingDrafts || !rootContaining(draft.path)) return undefined
  const { path: documentPath, draft: text, mtimeMs, encoding, eol } = draft
  return drafts().save({ path: documentPath, draft: text, mtimeMs, encoding, eol })
})
handle('draft:remove', (_event, documentPath) => {
  if (typeof documentPath !== 'string') throw new Error('Invalid draft.')
  return drafts().remove(documentPath)
})
handle('window:close', () => { mainWindow?.close() })
handle('window:reload', () => { mainWindow?.webContents.reload() })
handle('library:refresh', () => refreshLibrary())
handle('library:close-root', (_event, rootPath) => closeRoot(rootPath))
handle('library:close-files', () => closeUnusedFiles())
handle('session:update', (_event, state) => updateSession(state))
handle('workspace:choose-file', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Open Markdown document',
    defaultPath: await dialogStartDir(),
    properties: ['openFile'],
    filters: [{ name: 'Markdown', extensions: ['md', 'markdown'] }],
  })
  return result.canceled ? null : openRoot(result.filePaths[0])
})
handle('workspace:choose-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Open Markdown folder',
    defaultPath: await dialogStartDir(),
    properties: ['openDirectory'],
  })
  return result.canceled ? null : openRoot(result.filePaths[0])
})
handle('workspace:accept-open', async (_event, targetPath) => {
  if (typeof targetPath !== 'string') throw new Error('Invalid open request.')
  const target = path.resolve(targetPath)
  if (!pendingExternalOpens.delete(target)) throw new Error('That open request has expired.')
  await startup
  return openRoot(target)
})
handle('workspace:reject-open', (_event, targetPath) => {
  if (typeof targetPath === 'string') pendingExternalOpens.delete(path.resolve(targetPath))
})
handle('workspace:open-dropped', (_event, targetPath) => {
  if (typeof targetPath !== 'string' || !targetPath) throw new Error('That item is not a file on this computer.')
  return openRoot(targetPath)
})
handle('images:allow-remote', (event, allowed) => {
  if (allowed === true) remoteImagePages.add(event.sender.id)
  else remoteImagePages.delete(event.sender.id)
})
handle('spellcheck:languages', () => session.defaultSession.availableSpellCheckerLanguages)
handle('spellcheck:set', (_event, language) => setSpellcheck(typeof language === 'string' ? language : ''))
handle('styles:read', () => fs.readFile(path.join(app.getPath('userData'), 'custom.css'), 'utf8').catch(() => ''))
handle('styles:open', async () => {
  const file = path.join(app.getPath('userData'), 'custom.css')
  await fs.writeFile(file, '/* Your own styles for PrismQuill MD. For example:\n\n.markdown-body { max-width: 720px; }\n.markdown-body h1 { color: teal; }\n*/\n', { flag: 'wx' }).catch((error) => { if (error.code !== 'EEXIST') throw error })
  const problem = await shell.openPath(file)
  if (problem) shell.showItemInFolder(file)
})
handle('recent:list', () => readRecent())
handle('recent:clear', async () => { await writeRecent([]); return [] })
handle('recent:open', async (_event, targetPath) => {
  if (typeof targetPath !== 'string') throw new Error('Invalid recent item.')
  const recent = await readRecent()
  if (!recent.some((item) => item.path === targetPath)) throw new Error('That path is not in the recent list.')
  return openRoot(targetPath)
})
handle('document:read', (_event, filePath) => readDocument(filePath))
handle('document:save', (_event, request) => handleSave(request))
handle('tour:open', async () => {
  const directory = path.join(app.getPath('userData'), 'tour')
  const target = path.join(directory, 'Welcome to PrismQuill.md')
  await fs.mkdir(directory, { recursive: true })
  if (!fsSync.existsSync(target)) await fs.writeFile(target, await fs.readFile(path.join(__dirname, 'tour.md'), 'utf8'), 'utf8')
  return openRoot(target)
})
handle('document:export', (_event, request) => exportDocument(request))
handle('asset:save', (_event, currentFile, bytes, extension) => saveAsset(currentFile, bytes, extension))
handle('library:search', (_event, request) => searchLibrary(request))
handle('replace:plan', (_event, request, excluded) => planReplace(request, excluded))
handle('replace:apply', (_event, request, paths) => applyReplace(request, paths))
handle('replace:undo', () => undoReplace())
handle('file:create', (_event, parentPath, name, content) => createEntry(parentPath, name, 'file', content))
handle('file:open-or-create', (_event, rootPath, folder, name, content) => openOrCreate(rootPath, folder, name, content))
handle('folder:create', (_event, parentPath, name) => createEntry(parentPath, name, 'directory'))
handle('file:rename', (_event, targetPath, name, updateLinks) => renameEntry(targetPath, name, updateLinks === true))
handle('file:rename-links', (_event, targetPath, name) => linksToRename(targetPath, name))
handle('note:open', (_event, currentFile, name) => openNote(currentFile, name))
handle('note:backlinks', (_event, filePath) => listBacklinks(filePath))
handle('note:tags', () => noteIndex.tags(libraryFilePaths()))
handle('file:delete', (_event, targetPath) => deleteEntry(targetPath))
handle('file:reveal', async (_event, targetPath) => { shell.showItemInFolder(await assertAllowed(targetPath)) })
handle('document:stat', async (_event, filePath) => {
  try {
    const stat = await fs.stat(await assertAllowed(filePath))
    return { exists: true, mtimeMs: stat.mtimeMs }
  } catch {
    return { exists: false, mtimeMs: 0 }
  }
})
handle('document:open-relative', (_event, currentFile, href) => resolveRelativeDocument(currentFile, href))
handle('shell:open-external', async (_event, href) => {
  const url = new URL(href)
  if (!['https:', 'http:', 'mailto:'].includes(url.protocol)) throw new Error('Unsupported external link protocol.')
  await shell.openExternal(url.toString())
})

// Matches build.appId so Windows groups the window under the installed Start menu shortcut.
if (process.platform === 'win32') app.setAppUserModelId('io.prismquill.md')

const hasLock = app.requestSingleInstanceLock()
if (!hasLock) app.quit()
else {
  app.on('second-instance', async (_event, argv, workingDirectory) => {
    for (const target of findCliTargets(argv, workingDirectory)) queueOpenRequest(target)
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(async () => {
    protocol.handle('prismquill', handleAssetRequest)
    installMenu()
    restrictSession()
    const pruneHistory = () => documentHistory().prune().catch(() => {})
    void pruneHistory()
    setInterval(pruneHistory, 86_400_000).unref()
    const [first, ...others] = findCliTargets(process.argv)
    pendingOpenPath = pendingOpenPath || first
    for (const target of others) pendingExternalOpens.add(target)
    // The window opens at once and shows its placeholder while large folders are read.
    startup = (async () => {
      await restoreSession()
      if (!pendingOpenPath) return
      try { initialOpen = await openRoot(pendingOpenPath) } catch (error) { dialog.showErrorBox('Could not open path', error.message) }
    })()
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

let shutdownDone = false
async function finishBeforeQuit() {
  // Always: this also waits for a write that is still under way.
  await flushSession()
  if (discardingDrafts) for (const draft of await drafts().list()) await drafts().remove(draft.path)
}
// Runs after every window has agreed to close.
app.on('will-quit', (event) => {
  if (shutdownDone) return
  event.preventDefault()
  shutdownDone = true
  // Electron ignores a quit requested while it still handles this one, so wait for the next turn.
  finishBeforeQuit().catch(() => {}).finally(() => setImmediate(() => app.quit()))
})
