export type TreeNode = {
  kind: 'file' | 'directory'
  name: string
  path: string
  relativePath: string
  children?: TreeNode[]
}

export type Workspace = {
  kind: 'file' | 'directory'
  rootPath: string
  name: string
  tree: TreeNode[]
  fileCount: number
  issues: string[]
}

export type MarkdownDocument = {
  path: string
  name: string
  relativePath: string
  content: string
  mtimeMs: number
}

export type RecentItem = {
  kind: 'file' | 'directory'
  path: string
  name: string
  lastOpened: number
}

export type SaveRequest = {
  path: string
  content: string
  expectedMtimeMs: number
  force?: boolean
}

export type SaveResult = {
  conflict: boolean
  mtimeMs: number
}

export type ViewMode = 'preview' | 'split' | 'edit'
export type MenuAction = 'open-file' | 'open-folder' | 'save'

export type PrismQuillApi = {
  platform: string
  getWorkspace: () => Promise<Workspace | null>
  chooseFile: () => Promise<Workspace | null>
  chooseFolder: () => Promise<Workspace | null>
  acceptOpenRequest: (targetPath: string) => Promise<Workspace>
  rejectOpenRequest: (targetPath: string) => Promise<void>
  refreshWorkspace: () => Promise<Workspace | null>
  getRecent: () => Promise<RecentItem[]>
  openRecent: (targetPath: string) => Promise<Workspace>
  clearRecent: () => Promise<RecentItem[]>
  readDocument: (filePath: string) => Promise<MarkdownDocument>
  saveDocument: (request: SaveRequest) => Promise<SaveResult>
  openRelative: (currentFile: string, href: string) => Promise<MarkdownDocument>
  openExternal: (href: string) => Promise<void>
  onMenuAction: (callback: (action: MenuAction) => void) => () => void
  onOpenRequest: (callback: (targetPath: string) => void) => () => void
}
