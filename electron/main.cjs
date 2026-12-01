const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, shell } = require('electron')
const fs = require('node:fs/promises')
const fsSync = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL, fileURLToPath } = require('node:url')
const { pickEvictableRoot, validateEntryName, withMarkdownExtension, assetFileName } = require('./library-utils.cjs')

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
  syncWatchers()
  scheduleSessionWrite()
  return serializeLibrary()
}

/* ───────────────────────── Live file watching ───────────────────────── */

const watchers = new Map()
const pendingChanges = new Map()

function syncWatchers() {
  const wanted = new Set(roots.map((root) => root.rootPath))
  for (const [rootPath, watcher] of watchers) {
    if (!wanted.has(rootPath)) {
      watcher.close()
      watchers.delete(rootPath)
    }
  }
  for (const root of roots) {
    if (watchers.has(root.rootPath)) continue
    try {
      const watcher = fsSync.watch(root.rootPath, { recursive: root.kind === 'directory', persistent: false }, (_event, name) => {
        if (name && String(name).split(/[\\/]/).some((part) => part.startsWith('.') || IGNORED_DIRECTORIES.has(part))) return
        const changed = root.kind === 'file' ? root.rootPath : name ? path.join(root.rootPath, String(name)) : root.rootPath
        queueChange(root.rootPath, changed)
      })
      watcher.on('error', () => { watcher.close(); watchers.delete(root.rootPath) })
      watchers.set(root.rootPath, watcher)
    } catch { /* Watching is best effort; F5 still refreshes. */ }
  }
}

function queueChange(rootPath, changedPath) {
  const entry = pendingChanges.get(rootPath) ?? { paths: new Set(), timer: null }
  entry.paths.add(changedPath)
  clearTimeout(entry.timer)
  entry.timer = setTimeout(() => { flushChanges(rootPath).catch(() => {}) }, WATCH_DEBOUNCE_MS)
  pendingChanges.set(rootPath, entry)
}

async function flushChanges(rootPath) {
  const entry = pendingChanges.get(rootPath)
  pendingChanges.delete(rootPath)
  const root = roots.find((candidate) => candidate.rootPath === rootPath)
  if (!entry || !root) return
  const changedPaths = [...entry.paths]
  const structural = root.kind === 'directory' && changedPaths.some((changed) => !isMarkdown(changed) || !fsSync.existsSync(changed) || !findTreeNode(root.tree, changed))
  if (structural) {
    try { Object.assign(root, await scanDirectory(root.rootPath)) } catch { /* Keep the previous tree. */ }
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
  if (root?.kind === 'directory') Object.assign(root, await scanDirectory(root.rootPath))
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
  let canonical
  let missing = false
  try {
    canonical = await assertAllowed(request.path)
  } catch (error) {
    // The file was deleted while open: saving recreates it, as long as it still belongs to the library.
    if (fsSync.existsSync(request.path) || roots.length === 0) throw error
    canonical = path.join(await fs.realpath(path.dirname(path.resolve(request.path))), path.basename(request.path))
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
  const canonical = await assertAllowed(candidate)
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

async function createEntry(parentPath, name, kind) {
  const directory = await directoryFor(parentPath)
  const valid = validateEntryName(name)
  const target = path.join(directory, kind === 'file' ? withMarkdownExtension(valid) : valid)
  if (fsSync.existsSync(target)) throw new Error(`${path.basename(target)} already exists.`)
  if (kind === 'file') {
    const title = path.basename(target, path.extname(target))
    await fs.writeFile(target, `# ${title}\n\n`, { encoding: 'utf8', flag: 'wx' })
  } else {
    await fs.mkdir(target)
  }
  return { library: await rescanRootFor(target), path: target }
}

async function renameEntry(targetPath, name) {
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
  if (target === canonical) return { library: serializeLibrary(), path: canonical }
  const caseOnly = target.toLowerCase() === canonical.toLowerCase()
  if (!caseOnly && fsSync.existsSync(target)) throw new Error(`${next} already exists.`)
  await fs.rename(canonical, target)
  return { library: await rescanRootFor(target), path: target }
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

function buildMatcher(request) {
  const query = typeof request?.query === 'string' ? request.query : ''
  if (!query.trim() || query.length > 500) return null
  const flags = request.caseSensitive ? 'g' : 'gi'
  if (request.regex) {
    try { return new RegExp(query, flags) } catch (error) { throw new Error(`Invalid regular expression: ${error.message}`) }
  }
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(request.wholeWord ? `\\b${escaped}\\b` : escaped, flags)
}

async function searchLibrary(request) {
  const matcher = buildMatcher(request)
  if (!matcher) return { results: [], truncated: false, fileCount: 0 }
  const results = []
  let fileCount = 0
  for (const filePath of libraryFilePaths()) {
    let content
    try {
      const stat = await fs.stat(filePath)
      if (stat.size > MAX_SEARCH_FILE_BYTES) continue
      content = await fs.readFile(filePath, 'utf8')
    } catch { continue }
    const root = rootContaining(filePath)
    const lines = content.split(/\r?\n/)
    let matchedFile = false
    for (let index = 0; index < lines.length; index += 1) {
      const text = lines[index]
      matcher.lastIndex = 0
      const match = matcher.exec(text)
      if (!match) continue
      if (match[0].length === 0) { matcher.lastIndex += 1; continue }
      matchedFile = true
      const start = Math.max(0, match.index - 60)
      results.push({
        path: filePath,
        name: path.basename(filePath),
        relativePath: root?.kind === 'directory' ? path.relative(root.rootPath, filePath) : path.basename(filePath),
        rootName: root?.name ?? '',
        line: index + 1,
        column: match.index + 1,
        text: text.slice(start, start + 220),
        matchStart: match.index - start,
        matchLength: Math.min(match[0].length, 220),
      })
      if (results.length >= MAX_SEARCH_RESULTS) return { results, truncated: true, fileCount: fileCount + 1 }
    }
    if (matchedFile) fileCount += 1
  }
  return { results, truncated: false, fileCount }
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
html, body { width: auto; height: auto; overflow: visible; min-width: 0; background: var(--preview-bg, #fff); }
body { margin: 0; }
.markdown-body { margin: 0 auto; }
.heading-anchor, .copy-code { display: none !important; }
@media print { .markdown-body { padding: 0 3px !important; max-width: none !important; } .preview-pane, .markdown-body { overflow: visible !important; } .code-frame, pre, table, .callout, .mermaid-block, img { break-inside: avoid; } }
</style>
</head>
<body>
<article class="markdown-body">${body}</article>
</body>
</html>
`
}

async function exportDocument(request) {
  if (!request || typeof request.path !== 'string' || typeof request.html !== 'string') throw new Error('Invalid export request.')
  const format = request.format === 'pdf' ? 'pdf' : 'html'
  const canonical = await assertAllowed(request.path)
  const base = path.basename(canonical, path.extname(canonical))
  const result = await dialog.showSaveDialog(mainWindow, {
    title: format === 'pdf' ? 'Export as PDF' : 'Export as HTML',
    defaultPath: path.join(path.dirname(canonical), `${base}.${format}`),
    filters: format === 'pdf' ? [{ name: 'PDF', extensions: ['pdf'] }] : [{ name: 'HTML', extensions: ['html', 'htm'] }],
  })
  if (result.canceled || !result.filePath) return null
  const page = await buildExportPage(request, canonical)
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
  try {
    await fs.writeFile(htmlPath, page, 'utf8')
    await printer.loadURL(pathToFileURL(htmlPath).toString())
    const pdf = await printer.webContents.printToPDF({
      printBackground: true,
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
    fs.rm(temporary, { recursive: true, force: true }).catch(() => {})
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
  const item = (label, accelerator, action) => ({ label, ...(accelerator ? { accelerator } : {}), click: () => sendMenuAction(action) })
  const template = [
    {
      label: 'File',
      submenu: [
        item('Open Markdown…', 'CmdOrCtrl+O', 'open-file'),
        item('Open Folder…', 'CmdOrCtrl+Shift+O', 'open-folder'),
        item('Quick Open…', 'CmdOrCtrl+P', 'quick-open'),
        item('New Markdown File…', 'CmdOrCtrl+N', 'new-file'),
        { type: 'separator' },
        item('Save', 'CmdOrCtrl+S', 'save'),
        item('Save All', 'CmdOrCtrl+Alt+S', 'save-all'),
        { type: 'separator' },
        item('Export as HTML…', null, 'export-html'),
        item('Export as PDF…', null, 'export-pdf'),
        { type: 'separator' },
        item('Close Tab', 'CmdOrCtrl+W', 'close-tab'),
        item('Reopen Closed Tab', 'CmdOrCtrl+Shift+T', 'reopen-tab'),
        { type: 'separator' },
        item('Refresh Library', 'F5', 'refresh'),
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
        { type: 'separator' },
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
ipcMain.handle('tour:open', async () => {
  const directory = path.join(app.getPath('userData'), 'tour')
  const target = path.join(directory, 'Welcome to PrismQuill.md')
  await fs.mkdir(directory, { recursive: true })
  if (!fsSync.existsSync(target)) await fs.writeFile(target, await fs.readFile(path.join(__dirname, 'tour.md'), 'utf8'), 'utf8')
  return openRoot(target)
})
ipcMain.handle('document:export', (_event, request) => exportDocument(request))
ipcMain.handle('asset:save', (_event, currentFile, bytes, extension) => saveAsset(currentFile, bytes, extension))
ipcMain.handle('library:search', (_event, request) => searchLibrary(request))
ipcMain.handle('file:create', (_event, parentPath, name) => createEntry(parentPath, name, 'file'))
ipcMain.handle('folder:create', (_event, parentPath, name) => createEntry(parentPath, name, 'directory'))
ipcMain.handle('file:rename', (_event, targetPath, name) => renameEntry(targetPath, name))
ipcMain.handle('file:delete', (_event, targetPath) => deleteEntry(targetPath))
ipcMain.handle('file:reveal', async (_event, targetPath) => { shell.showItemInFolder(await assertAllowed(targetPath)) })
ipcMain.handle('document:stat', async (_event, filePath) => {
  try {
    const stat = await fs.stat(await assertAllowed(filePath))
    return { exists: true, mtimeMs: stat.mtimeMs }
  } catch {
    return { exists: false, mtimeMs: 0 }
  }
})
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
