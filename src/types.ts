export type TreeNode = {
  kind: 'file' | 'directory'
  name: string
  path: string
  relativePath: string
  children?: TreeNode[]
}

export type LibraryRoot = {
  kind: 'file' | 'directory'
  rootPath: string
  name: string
  tree: TreeNode[]
  fileCount: number
  issues: string[]
}

export type Library = {
  roots: LibraryRoot[]
}

export type OpenResult = {
  library: Library
  rootPath: string
  targetPath: string
  kind: 'file' | 'directory'
}

export type SessionTab = {
  path: string
  preview: boolean
}

export type SessionState = {
  tabs: SessionTab[]
  activePath: string | null
}

export type InitialState = {
  library: Library
  session: SessionState
  opened: OpenResult | null
}

export type MarkdownDocument = {
  path: string
  name: string
  relativePath: string
  content: string
  mtimeMs: number
}

export type Tab = MarkdownDocument & {
  draft: string
  preview: boolean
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

export type Heading = {
  level: number
  text: string
  id?: string
  line?: number
}

export type CursorPosition = {
  line: number
  column: number
}

export type ViewMode = 'preview' | 'split' | 'edit'
export type MenuAction =
  | 'open-file'
  | 'open-folder'
  | 'quick-open'
  | 'save'
  | 'save-all'
  | 'close-tab'
  | 'reopen-tab'
  | 'next-tab'
  | 'prev-tab'
  | 'refresh'
  | 'toggle-sidebar'
  | 'toggle-outline'
  | 'toggle-edit'

export type PrismQuillApi = {
  platform: string
  getInitialState: () => Promise<InitialState>
  chooseFile: () => Promise<OpenResult | null>
  chooseFolder: () => Promise<OpenResult | null>
  acceptOpenRequest: (targetPath: string) => Promise<OpenResult>
  rejectOpenRequest: (targetPath: string) => Promise<void>
  refreshLibrary: () => Promise<Library>
  closeRoot: (rootPath: string) => Promise<Library>
  closeUnusedFiles: () => Promise<Library>
  updateSession: (state: SessionState) => Promise<void>
  getRecent: () => Promise<RecentItem[]>
  openRecent: (targetPath: string) => Promise<OpenResult>
  clearRecent: () => Promise<RecentItem[]>
  readDocument: (filePath: string) => Promise<MarkdownDocument>
  saveDocument: (request: SaveRequest) => Promise<SaveResult>
  openRelative: (currentFile: string, href: string) => Promise<MarkdownDocument>
  openExternal: (href: string) => Promise<void>
  onMenuAction: (callback: (action: MenuAction) => void) => () => void
  onOpenRequest: (callback: (targetPath: string) => void) => () => void
}
