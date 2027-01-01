const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('prismquill', {
  platform: process.platform,
  getInitialState: () => ipcRenderer.invoke('library:initial'),
  chooseFile: () => ipcRenderer.invoke('workspace:choose-file'),
  chooseFolder: () => ipcRenderer.invoke('workspace:choose-folder'),
  acceptOpenRequest: (targetPath) => ipcRenderer.invoke('workspace:accept-open', targetPath),
  rejectOpenRequest: (targetPath) => ipcRenderer.invoke('workspace:reject-open', targetPath),
  refreshLibrary: () => ipcRenderer.invoke('library:refresh'),
  closeRoot: (rootPath) => ipcRenderer.invoke('library:close-root', rootPath),
  closeUnusedFiles: () => ipcRenderer.invoke('library:close-files'),
  updateSession: (state) => ipcRenderer.invoke('session:update', state),
  getRecent: () => ipcRenderer.invoke('recent:list'),
  openRecent: (targetPath) => ipcRenderer.invoke('recent:open', targetPath),
  clearRecent: () => ipcRenderer.invoke('recent:clear'),
  readDocument: (filePath) => ipcRenderer.invoke('document:read', filePath),
  saveDocument: (request) => ipcRenderer.invoke('document:save', request),
  saveDraft: (draft) => ipcRenderer.invoke('draft:save', draft),
  removeDraft: (documentPath) => ipcRenderer.invoke('draft:remove', documentPath),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  reloadWindow: () => ipcRenderer.invoke('window:reload'),
  openRelative: (currentFile, href) => ipcRenderer.invoke('document:open-relative', currentFile, href),
  openExternal: (href) => ipcRenderer.invoke('shell:open-external', href),
  openDropped: (file) => ipcRenderer.invoke('workspace:open-dropped', webUtils.getPathForFile(file)),
  allowRemoteImages: (allowed) => ipcRenderer.invoke('images:allow-remote', allowed),
  spellcheckLanguages: () => ipcRenderer.invoke('spellcheck:languages'),
  setSpellcheck: (language) => ipcRenderer.invoke('spellcheck:set', language),
  customStyles: () => ipcRenderer.invoke('styles:read'),
  openCustomStyles: () => ipcRenderer.invoke('styles:open'),
  enableHistory: (enabled) => ipcRenderer.invoke('history:enable', enabled),
  recordVersion: (path, content, source) => ipcRenderer.invoke('history:record', path, content, source),
  listVersions: (path) => ipcRenderer.invoke('history:list', path),
  readVersion: (path, id) => ipcRenderer.invoke('history:read', path, id),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  openTour: () => ipcRenderer.invoke('tour:open'),
  exportDocument: (request) => ipcRenderer.invoke('document:export', request),
  saveAsset: (currentFile, bytes, extension) => ipcRenderer.invoke('asset:save', currentFile, bytes, extension),
  statDocument: (filePath) => ipcRenderer.invoke('document:stat', filePath),
  searchLibrary: (request) => ipcRenderer.invoke('library:search', request),
  planReplace: (request, excluded) => ipcRenderer.invoke('replace:plan', request, excluded),
  applyReplace: (request, paths) => ipcRenderer.invoke('replace:apply', request, paths),
  undoReplace: () => ipcRenderer.invoke('replace:undo'),
  createFile: (parentPath, name, content) => ipcRenderer.invoke('file:create', parentPath, name, content),
  openOrCreate: (rootPath, folder, name, content) => ipcRenderer.invoke('file:open-or-create', rootPath, folder, name, content),
  createFolder: (parentPath, name) => ipcRenderer.invoke('folder:create', parentPath, name),
  renameEntry: (targetPath, name, updateLinks) => ipcRenderer.invoke('file:rename', targetPath, name, updateLinks),
  linksToRename: (targetPath, name) => ipcRenderer.invoke('file:rename-links', targetPath, name),
  openNote: (currentFile, name) => ipcRenderer.invoke('note:open', currentFile, name),
  backlinks: (path) => ipcRenderer.invoke('note:backlinks', path),
  noteTags: () => ipcRenderer.invoke('note:tags'),
  deleteEntry: (targetPath) => ipcRenderer.invoke('file:delete', targetPath),
  revealEntry: (targetPath) => ipcRenderer.invoke('file:reveal', targetPath),
  onLibraryChanged: (callback) => {
    const handler = (_event, change) => callback(change)
    ipcRenderer.on('library:changed', handler)
    return () => ipcRenderer.removeListener('library:changed', handler)
  },
  onMenuAction: (callback) => {
    const handler = (_event, action) => callback(action)
    ipcRenderer.on('menu:action', handler)
    return () => ipcRenderer.removeListener('menu:action', handler)
  },
  onOpenRequest: (callback) => {
    const handler = (_event, targetPath) => callback(targetPath)
    ipcRenderer.on('workspace:open-request', handler)
    return () => ipcRenderer.removeListener('workspace:open-request', handler)
  },
})
