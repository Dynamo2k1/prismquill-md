import { ChevronRight, FilePlus2, FileText, Files, Folder, FolderOpen, FolderPlus, RefreshCw, Search, SquarePen, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Library, LibraryRoot, ReplaceResult, SearchRequest, SearchResult, TreeNode } from '../types'
import { filterTree } from '../lib/tree'
import { chooseWithArrows, treeKeyDown, useTreeTabStop } from '../lib/focus'
import { SearchPanel } from './SearchPanel'

export type SidebarView = 'explorer' | 'search'

/** What a right-click in the explorer points at. */
export type ExplorerTarget = {
  path: string
  kind: 'file' | 'directory'
  root: LibraryRoot
  isRoot: boolean
}

type ContextHandler = (target: ExplorerTarget, x: number, y: number) => void

type SidebarProps = {
  library: Library
  activePath?: string | null
  width: number
  onResize: (width: number) => void
  onSelect: (node: TreeNode, pin: boolean) => void
  onCloseRoot: (root: LibraryRoot) => void
  onOpenFile: () => void
  onOpenFolder: () => void
  onRefresh: () => void
  onClearFiles: () => void
  onNewFile: () => void
  onContextMenu: ContextHandler
  view: SidebarView
  onViewChange: (view: SidebarView) => void
  searchFocusKey: number
  searchPreset: string | null
  searchRefreshKey: string
  onOpenSearchResult: (result: SearchResult) => void
  onReplace: (request: SearchRequest, excluded: string[]) => Promise<ReplaceResult | null>
  onUndoReplace: () => Promise<ReplaceResult | null>
}

const INDENT = 14
const MIN_WIDTH = 200
const MAX_WIDTH = 480

function clampWidth(width: number) {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width))
}

function containsPath(directory: string, candidate?: string | null) {
  return Boolean(candidate && (candidate.startsWith(`${directory}/`) || candidate.startsWith(`${directory}\\`)))
}

function FileRow({ node, depth, activePath, onSelect, trailing, onContext }: {
  node: TreeNode
  depth: number
  activePath?: string | null
  onSelect: (node: TreeNode, pin: boolean) => void
  trailing?: React.ReactNode
  onContext?: (event: React.MouseEvent) => void
}) {
  return (
    <div
      role="treeitem"
      aria-selected={activePath === node.path}
      aria-level={depth + 1}
      data-name={node.name}
      tabIndex={-1}
      className={`tree-row tree-file ${activePath === node.path ? 'active' : ''}`}
      style={{ paddingLeft: 12 + depth * INDENT }}
      onClick={() => onSelect(node, false)}
      onDoubleClick={() => onSelect(node, true)}
      onKeyDown={(event) => { if (event.key === 'Enter' && event.target === event.currentTarget) onSelect(node, true) }}
      onContextMenu={onContext}
      title={node.path}
    >
      <FileText size={14} className="tree-icon" />
      <span className="tree-label">{node.name}</span>
      {trailing}
    </div>
  )
}

function TreeItem({ node, depth, activePath, onSelect, forceOpen, root, onContextMenu }: {
  node: TreeNode
  depth: number
  activePath?: string | null
  onSelect: (node: TreeNode, pin: boolean) => void
  forceOpen: boolean
  root: LibraryRoot
  onContextMenu: ContextHandler
}) {
  const holdsActive = containsPath(node.path, activePath)
  const [open, setOpen] = useState(depth <= 1 || holdsActive)
  useEffect(() => { if (holdsActive) setOpen(true) }, [holdsActive])
  const context = (event: React.MouseEvent) => {
    event.preventDefault()
    onContextMenu({ path: node.path, kind: node.kind, root, isRoot: false }, event.clientX, event.clientY)
  }
  if (node.kind === 'file') return <FileRow node={node} depth={depth} activePath={activePath} onSelect={onSelect} onContext={context} />
  const expanded = forceOpen || open
  return (
    <div role="group">
      <div
        role="treeitem"
        aria-expanded={expanded}
        aria-level={depth + 1}
        data-name={node.name}
        tabIndex={-1}
        className="tree-row tree-folder"
        style={{ paddingLeft: 12 + depth * INDENT - 4 }}
        onClick={() => setOpen(!expanded)}
        onKeyDown={(event) => { if (event.key === 'Enter' && event.target === event.currentTarget) setOpen(!expanded) }}
        onContextMenu={context}
        title={node.path}
      >
        <ChevronRight size={13} className={`chevron ${expanded ? 'open' : ''}`} />
        {expanded ? <FolderOpen size={14} className="tree-icon folder" /> : <Folder size={14} className="tree-icon folder" />}
        <span className="tree-label">{node.name}</span>
      </div>
      {expanded && (
        <div className="tree-children" style={{ '--guide': `${12 + depth * INDENT + 3}px` } as React.CSSProperties}>
          {node.children?.map((child) => (
            <TreeItem key={child.path} node={child} depth={depth + 1} activePath={activePath} onSelect={onSelect} forceOpen={forceOpen} root={root} onContextMenu={onContextMenu} />
          ))}
        </div>
      )}
    </div>
  )
}

function FolderRoot({ root, tree, activePath, onSelect, onClose, forceOpen, onContextMenu }: {
  root: LibraryRoot
  tree: TreeNode[]
  activePath?: string | null
  onSelect: (node: TreeNode, pin: boolean) => void
  onClose: () => void
  forceOpen: boolean
  onContextMenu: ContextHandler
}) {
  const [open, setOpen] = useState(true)
  const expanded = forceOpen || open
  return (
    <div className="root-group" role="group">
      <div className="tree-row root-row" role="treeitem" aria-expanded={expanded} aria-level={1} data-name={root.name} tabIndex={-1} title={root.rootPath}
        onClick={() => setOpen(!expanded)} onKeyDown={(event) => { if (event.key === 'Enter' && event.target === event.currentTarget) setOpen(!expanded) }}
        onContextMenu={(event) => { event.preventDefault(); onContextMenu({ path: root.rootPath, kind: 'directory', root, isRoot: true }, event.clientX, event.clientY) }}>
        <ChevronRight size={13} className={`chevron ${expanded ? 'open' : ''}`} />
        <span className="tree-label">{root.name}</span>
        <span className="count-badge">{root.fileCount}</span>
        <button className="row-action" aria-label={`Close ${root.name}`} title="Close folder" onClick={(event) => { event.stopPropagation(); onClose() }}>
          <X size={13} />
        </button>
      </div>
      {expanded && (
        tree.length > 0
          ? tree.map((node) => <TreeItem key={node.path} node={node} depth={1} activePath={activePath} onSelect={onSelect} forceOpen={forceOpen} root={root} onContextMenu={onContextMenu} />)
          : <p className="tree-note">{root.issues[0] ?? 'No Markdown files in this folder.'}</p>
      )}
      {root.issues.length > 0 && root.fileCount > 0 && (
        <div className="scan-warning" title={root.issues.join('\n')}>{root.issues.length} scan warning{root.issues.length === 1 ? '' : 's'}</div>
      )}
    </div>
  )
}

export function Sidebar(props: SidebarProps) {
  const { library, activePath, width, onResize, onSelect, onCloseRoot, onOpenFile, onOpenFolder, onRefresh, onClearFiles, onNewFile, onContextMenu, view, onViewChange } = props
  const [query, setQuery] = useState('')
  const tree = useRef<HTMLElement>(null)
  useTreeTabStop(tree, view === 'explorer')
  const [filesOpen, setFilesOpen] = useState(() => {
    try { return localStorage.getItem('prismquill.openFilesSection') !== 'collapsed' } catch { return true }
  })
  function toggleFiles() {
    setFilesOpen((current) => {
      try { localStorage.setItem('prismquill.openFilesSection', current ? 'collapsed' : 'open') } catch { /* Optional. */ }
      return !current
    })
  }
  const rootsKey = library.roots.map((root) => root.rootPath).join('\n')
  const previousRoots = useRef(rootsKey)
  useEffect(() => {
    if (previousRoots.current !== rootsKey) setQuery('')
    previousRoots.current = rootsKey
  }, [rootsKey])

  const filtered = useMemo(() => library.roots.map((root) => ({ root, tree: filterTree(root.tree, query) })), [library.roots, query])
  const files = filtered.filter(({ root, tree }) => root.kind === 'file' && tree.length > 0)
  const folders = filtered.filter(({ root, tree }) => root.kind === 'directory' && (!query || tree.length > 0))
  const total = library.roots.reduce((sum, root) => sum + root.fileCount, 0)

  function startResize(event: React.PointerEvent) {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = width
    const move = (moveEvent: PointerEvent) => onResize(clampWidth(startWidth + moveEvent.clientX - startX))
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      document.body.classList.remove('resizing')
    }
    document.body.classList.add('resizing')
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  }

  return (
    <aside className="sidebar" style={{ width, flexBasis: width }}>
      <div className="sidebar-header">
        <div className="sidebar-views" role="tablist" aria-label="Sidebar view" onKeyDown={(event) => chooseWithArrows(event, '[role="tab"]')}>
          <button role="tab" aria-selected={view === 'explorer'} tabIndex={view === 'explorer' ? 0 : -1} className={view === 'explorer' ? 'active' : ''} onClick={() => onViewChange('explorer')} title="Explorer" aria-label="Explorer">
            <Files size={15} />
          </button>
          <button role="tab" aria-selected={view === 'search'} tabIndex={view === 'search' ? 0 : -1} className={view === 'search' ? 'active' : ''} onClick={() => onViewChange('search')} title="Search in files (Ctrl+Shift+F)" aria-label="Search in files">
            <Search size={15} />
          </button>
          <span className="panel-title">
            {view === 'explorer' ? <>Explorer <span className="count-badge">{total}</span></> : 'Search'}
          </span>
        </div>
        {view === 'explorer' && (
          <div className="sidebar-actions">
            <button className="icon-button small" onClick={onNewFile} title="New Markdown file (Ctrl+N)" aria-label="New Markdown file"><SquarePen size={14} /></button>
            <button className="icon-button small" onClick={onOpenFile} title="Open Markdown file (Ctrl+O)" aria-label="Open Markdown file"><FilePlus2 size={15} /></button>
            <button className="icon-button small" onClick={onOpenFolder} title="Open folder (Ctrl+Shift+O)" aria-label="Open folder"><FolderPlus size={15} /></button>
            <button className="icon-button small" onClick={onRefresh} title="Refresh library (F5)" aria-label="Refresh library"><RefreshCw size={14} /></button>
          </div>
        )}
      </div>
      {view === 'search' ? (
        <SearchPanel focusKey={props.searchFocusKey} preset={props.searchPreset} refreshKey={props.searchRefreshKey} onOpenResult={props.onOpenSearchResult} onReplace={props.onReplace} onUndoReplace={props.onUndoReplace} />
      ) : (<>
      <label className="sidebar-search">
        <Search size={14} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter files" aria-label="Filter Markdown files" />
        {query && <button onClick={() => setQuery('')} aria-label="Clear filter"><X size={13} /></button>}
      </label>
      <nav className="file-tree" role="tree" aria-label="Markdown files" ref={tree} onKeyDown={treeKeyDown}>
        {files.length > 0 && (
          <section className="tree-section">
            <div className="section-title">
              <button className="section-toggle" onClick={toggleFiles} aria-expanded={filesOpen || Boolean(query)}>
                <ChevronRight size={11} className={`chevron ${filesOpen || query ? 'open' : ''}`} />
                Open files <span className="count-badge">{files.length}</span>
              </button>
              <button className="section-action" onClick={onClearFiles} title="Remove files that are not open in a tab">Clear</button>
            </div>
            {(filesOpen || Boolean(query)) && files.map(({ root, tree }) => (
              <FileRow
                key={root.rootPath}
                node={tree[0]}
                depth={0}
                activePath={activePath}
                onSelect={onSelect}
                onContext={(event) => { event.preventDefault(); onContextMenu({ path: root.rootPath, kind: 'file', root, isRoot: true }, event.clientX, event.clientY) }}
                trailing={(
                  <button className="row-action" aria-label={`Close ${root.name}`} title="Remove from sidebar" onClick={(event) => { event.stopPropagation(); onCloseRoot(root) }}>
                    <X size={13} />
                  </button>
                )}
              />
            ))}
          </section>
        )}
        {folders.length > 0 && (
          <section className="tree-section">
            <div className="section-title">Folders</div>
            {folders.map(({ root, tree }) => (
              <FolderRoot key={root.rootPath} root={root} tree={tree} activePath={activePath} onSelect={onSelect} onClose={() => onCloseRoot(root)} forceOpen={Boolean(query)} onContextMenu={onContextMenu} />
            ))}
          </section>
        )}
        {query && files.length === 0 && folders.length === 0 && <p className="tree-note">No Markdown files match.</p>}
      </nav>
      </>)}
      <div className="resize-handle" onPointerDown={startResize} role="separator" aria-orientation="vertical" aria-label="Resize sidebar"
        tabIndex={0} aria-valuemin={MIN_WIDTH} aria-valuemax={MAX_WIDTH} aria-valuenow={Math.round(width)}
        onKeyDown={(event) => {
          const step = { ArrowLeft: -16, ArrowRight: 16 }[event.key]
          if (!step) return
          event.preventDefault()
          onResize(clampWidth(width + step))
        }} />
    </aside>
  )
}
