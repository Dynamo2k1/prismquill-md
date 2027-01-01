import type { LineChange } from './lib/changes'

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
  /** Unsaved edits left over from a crash. */
  drafts: Draft[]
}

export type Draft = {
  path: string
  draft: string
  mtimeMs: number
  encoding?: string
  eol?: string
}

export type MarkdownDocument = {
  path: string
  name: string
  relativePath: string
  /** Always uses \n; the file's own line endings are restored when saving. */
  content: string
  encoding: string
  /** 'LF', 'CRLF', 'CR' or 'Mixed'. */
  eol: string
  mtimeMs: number
}

export type Tab = MarkdownDocument & {
  draft: string
  preview: boolean
  /** Set when the file changed (or was removed) on disk while this tab had unsaved edits. */
  external?: 'changed' | 'deleted'
  /** The file is gone and the user chose to keep editing; saving creates it again. */
  missing?: boolean
  /** What another program changed since the user last looked, until they dismiss it or edit the text. */
  changes?: { before: string; lines: LineChange[] }
}

export type Version = { id: string; time: number; size: number; source: 'saved' | 'before' | 'outside' | 'discarded' }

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
  /** Create the file again when it no longer exists. */
  recreate?: boolean
  convertToUtf8?: boolean
  encoding?: string
  eol?: string
}

export type SaveResult = {
  conflict: boolean
  mtimeMs: number
  missing?: boolean
  /** The text has characters the file's encoding cannot store. */
  unencodable?: boolean
  encoding?: string
  eol?: string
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
  | 'toggle-focus'
  | 'new-file'
  | 'daily-note'
  | 'export-html'
  | 'export-pdf'
  | 'export-docx'
  | 'search'
  | 'command-palette'
  | 'shortcuts'
  | 'find'
  | 'settings'
  | 'history'
  | 'go-back'
  | 'go-forward'
  | 'save-and-close'
  | 'save-and-reload'

export type ExportFormat = 'html' | 'pdf' | 'docx'

export type ExportRequest = {
  remoteImages: boolean
  path: string
  html: string
  css: string
  format: ExportFormat
}

export type SearchRequest = {
  query: string
  caseSensitive?: boolean
  wholeWord?: boolean
  regex?: boolean
  /** Text to put in place of each match; results then show it. */
  replacement?: string
}

export type SearchResult = {
  path: string
  name: string
  relativePath: string
  rootName: string
  line: number
  column: number
  text: string
  replacement?: string
  /** Further matches on the same line, counted for a replace. */
  more?: number
  matchStart: number
  matchLength: number
}

export type SearchResponse = {
  results: SearchResult[]
  truncated: boolean
  fileCount: number
}

export type ReplaceResult = { count: number; updated: string[]; skipped: string[] }

export type Backlink = { path: string; name: string; relativePath: string; line: number; text: string }

export type EntryResult = {
  library: Library
  path: string
}

export type LibraryChange = {
  /** The rescanned library when files were added or removed; null when only contents changed. */
  library: Library | null
  changedPaths: string[]
}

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
  saveDraft: (draft: Draft) => Promise<void>
  removeDraft: (path: string) => Promise<void>
  closeWindow: () => Promise<void>
  reloadWindow: () => Promise<void>
  openRelative: (currentFile: string, href: string) => Promise<MarkdownDocument>
  openExternal: (href: string) => Promise<void>
  /** Opens a file or folder dropped on the window. */
  openDropped: (file: File) => Promise<OpenResult>
  allowRemoteImages: (allowed: boolean) => Promise<void>
  spellcheckLanguages: () => Promise<string[]>
  /** Turns the spell checker on for a language, downloading its dictionary, or off with an empty string. */
  setSpellcheck: (language: string) => Promise<void>
  customStyles: () => Promise<string>
  openCustomStyles: () => Promise<void>
  enableHistory: (enabled: boolean) => Promise<void>
  recordVersion: (path: string, content: string, source: 'before' | 'outside' | 'discarded') => Promise<void>
  /** Newest first. */
  listVersions: (path: string) => Promise<Version[]>
  readVersion: (path: string, id: string) => Promise<string>
  clearHistory: () => Promise<void>
  openTour: () => Promise<OpenResult>
  exportDocument: (request: ExportRequest) => Promise<{ path: string } | null>
  saveAsset: (currentFile: string, bytes: Uint8Array, extension: string) => Promise<string>
  statDocument: (filePath: string) => Promise<{ exists: boolean; mtimeMs: number }>
  searchLibrary: (request: SearchRequest) => Promise<SearchResponse>
  /** Counts what a replace would change, without changing anything. */
  planReplace: (request: SearchRequest, excluded: string[]) => Promise<{ count: number; paths: string[] }>
  applyReplace: (request: SearchRequest, paths: string[]) => Promise<ReplaceResult>
  /** Takes back the last replace in every file that was not changed since. */
  undoReplace: () => Promise<ReplaceResult>
  createFile: (parentPath: string, name: string, content?: string) => Promise<EntryResult>
  /** Creates a note in a folder of the library unless it is already there. */
  openOrCreate: (rootPath: string, folder: string, name: string, content: string) => Promise<EntryResult & { created: boolean }>
  createFolder: (parentPath: string, name: string) => Promise<EntryResult>
  /** Renames a file or folder, and with updateLinks also the links to it in other documents. */
  renameEntry: (targetPath: string, name: string, updateLinks: boolean) => Promise<EntryResult & { updated: string[]; skipped: string[] }>
  linksToRename: (targetPath: string, name: string) => Promise<{ links: number; paths: string[] }>
  /** Opens the note a [[wikilink]] means; null when it does not exist yet. */
  openNote: (currentFile: string, name: string) => Promise<MarkdownDocument | null>
  backlinks: (path: string) => Promise<Backlink[]>
  noteTags: () => Promise<Array<{ tag: string; count: number }>>
  deleteEntry: (targetPath: string) => Promise<EntryResult>
  revealEntry: (targetPath: string) => Promise<void>
  onLibraryChanged: (callback: (change: LibraryChange) => void) => () => void
  onMenuAction: (callback: (action: MenuAction) => void) => () => void
  onOpenRequest: (callback: (targetPath: string) => void) => () => void
}
