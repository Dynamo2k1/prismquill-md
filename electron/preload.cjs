const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('prismquill', {
  platform: process.platform,
  getWorkspace: () => ipcRenderer.invoke('workspace:get'),
  chooseFile: () => ipcRenderer.invoke('workspace:choose-file'),
  chooseFolder: () => ipcRenderer.invoke('workspace:choose-folder'),
  acceptOpenRequest: (targetPath) => ipcRenderer.invoke('workspace:accept-open', targetPath),
  rejectOpenRequest: (targetPath) => ipcRenderer.invoke('workspace:reject-open', targetPath),
  refreshWorkspace: () => ipcRenderer.invoke('workspace:refresh'),
  getRecent: () => ipcRenderer.invoke('recent:list'),
  openRecent: (targetPath) => ipcRenderer.invoke('recent:open', targetPath),
  clearRecent: () => ipcRenderer.invoke('recent:clear'),
  readDocument: (filePath) => ipcRenderer.invoke('document:read', filePath),
  saveDocument: (request) => ipcRenderer.invoke('document:save', request),
  openRelative: (currentFile, href) => ipcRenderer.invoke('document:open-relative', currentFile, href),
  openExternal: (href) => ipcRenderer.invoke('shell:open-external', href),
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
