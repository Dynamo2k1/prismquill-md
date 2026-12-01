import { ChevronRight, FilePlus2, FileText, Folder, FolderOpen, FolderPlus, RefreshCw, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Library, LibraryRoot, TreeNode } from '../types'
import { filterTree } from '../lib/tree'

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
}

const INDENT = 14

function containsPath(directory: string, candidate?: string | null) {
  return Boolean(candidate && (candidate.startsWith(`${directory}/`) || candidate.startsWith(`${directory}\\`)))
}

function FileRow({ node, depth, activePath, onSelect, trailing }: {
  node: TreeNode
  depth: number
  activePath?: string | null
  onSelect: (node: TreeNode, pin: boolean) => void
  trailing?: React.ReactNode
}) {
  return (
    <div
      role="treeitem"
      aria-selected={activePath === node.path}
      tabIndex={0}
      className={`tree-row tree-file ${activePath === node.path ? 'active' : ''}`}
      style={{ paddingLeft: 12 + depth * INDENT }}
      onClick={() => onSelect(node, false)}
      onDoubleClick={() => onSelect(node, true)}
      onKeyDown={(event) => { if (event.key === 'Enter') onSelect(node, true) }}
      title={node.path}
    >
      <FileText size={14} className="tree-icon" />
      <span className="tree-label">{node.name}</span>
      {trailing}
    </div>
  )
}

function TreeItem({ node, depth, activePath, onSelect, forceOpen }: {
  node: TreeNode
  depth: number
  activePath?: string | null
  onSelect: (node: TreeNode, pin: boolean) => void
  forceOpen: boolean
}) {
  const holdsActive = containsPath(node.path, activePath)
  const [open, setOpen] = useState(depth <= 1 || holdsActive)
  useEffect(() => { if (holdsActive) setOpen(true) }, [holdsActive])
  if (node.kind === 'file') return <FileRow node={node} depth={depth} activePath={activePath} onSelect={onSelect} />
  const expanded = forceOpen || open
  return (
    <div role="group">
      <div
        role="treeitem"
        aria-expanded={expanded}
        tabIndex={0}
        className="tree-row tree-folder"
        style={{ paddingLeft: 12 + depth * INDENT - 4 }}
        onClick={() => setOpen(!expanded)}
        onKeyDown={(event) => { if (event.key === 'Enter') setOpen(!expanded) }}
        title={node.path}
      >
        <ChevronRight size={13} className={`chevron ${expanded ? 'open' : ''}`} />
        {expanded ? <FolderOpen size={14} className="tree-icon folder" /> : <Folder size={14} className="tree-icon folder" />}
        <span className="tree-label">{node.name}</span>
      </div>
      {expanded && (
        <div className="tree-children" style={{ '--guide': `${12 + depth * INDENT + 3}px` } as React.CSSProperties}>
          {node.children?.map((child) => (
            <TreeItem key={child.path} node={child} depth={depth + 1} activePath={activePath} onSelect={onSelect} forceOpen={forceOpen} />
          ))}
        </div>
      )}
    </div>
  )
}

function FolderRoot({ root, tree, activePath, onSelect, onClose, forceOpen }: {
  root: LibraryRoot
  tree: TreeNode[]
  activePath?: string | null
  onSelect: (node: TreeNode, pin: boolean) => void
  onClose: () => void
  forceOpen: boolean
}) {
  const [open, setOpen] = useState(true)
  const expanded = forceOpen || open
  return (
    <div className="root-group" role="group">
      <div className="tree-row root-row" role="treeitem" aria-expanded={expanded} tabIndex={0} title={root.rootPath}
        onClick={() => setOpen(!expanded)} onKeyDown={(event) => { if (event.key === 'Enter') setOpen(!expanded) }}>
        <ChevronRight size={13} className={`chevron ${expanded ? 'open' : ''}`} />
        <span className="tree-label">{root.name}</span>
        <span className="count-badge">{root.fileCount}</span>
        <button className="row-action" aria-label={`Close ${root.name}`} title="Close folder" onClick={(event) => { event.stopPropagation(); onClose() }}>
          <X size={13} />
        </button>
      </div>
      {expanded && (
        tree.length > 0
          ? tree.map((node) => <TreeItem key={node.path} node={node} depth={1} activePath={activePath} onSelect={onSelect} forceOpen={forceOpen} />)
          : <p className="tree-note">{root.issues[0] ?? 'No Markdown files in this folder.'}</p>
      )}
      {root.issues.length > 0 && root.fileCount > 0 && (
        <div className="scan-warning" title={root.issues.join('\n')}>{root.issues.length} scan warning{root.issues.length === 1 ? '' : 's'}</div>
      )}
    </div>
  )
}

export function Sidebar({ library, activePath, width, onResize, onSelect, onCloseRoot, onOpenFile, onOpenFolder, onRefresh, onClearFiles }: SidebarProps) {
  const [query, setQuery] = useState('')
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
    const move = (moveEvent: PointerEvent) => onResize(Math.min(480, Math.max(200, startWidth + moveEvent.clientX - startX)))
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
        <span className="panel-title">Explorer <span className="count-badge">{total}</span></span>
        <div className="sidebar-actions">
          <button className="icon-button small" onClick={onOpenFile} title="Open Markdown file (Ctrl+O)" aria-label="Open Markdown file"><FilePlus2 size={15} /></button>
          <button className="icon-button small" onClick={onOpenFolder} title="Open folder (Ctrl+Shift+O)" aria-label="Open folder"><FolderPlus size={15} /></button>
          <button className="icon-button small" onClick={onRefresh} title="Refresh library (F5)" aria-label="Refresh library"><RefreshCw size={14} /></button>
        </div>
      </div>
      <label className="sidebar-search">
        <Search size={14} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter files" aria-label="Filter Markdown files" />
        {query && <button onClick={() => setQuery('')} aria-label="Clear filter"><X size={13} /></button>}
      </label>
      <nav className="file-tree" role="tree" aria-label="Markdown files">
        {files.length > 0 && (
          <section className="tree-section">
            <div className="section-title">
              Open files
              <button className="section-action" onClick={onClearFiles} title="Remove files that are not open in a tab">Clear</button>
            </div>
            {files.map(({ root, tree }) => (
              <FileRow
                key={root.rootPath}
                node={tree[0]}
                depth={0}
                activePath={activePath}
                onSelect={onSelect}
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
              <FolderRoot key={root.rootPath} root={root} tree={tree} activePath={activePath} onSelect={onSelect} onClose={() => onCloseRoot(root)} forceOpen={Boolean(query)} />
            ))}
          </section>
        )}
        {query && files.length === 0 && folders.length === 0 && <p className="tree-note">No Markdown files match.</p>}
      </nav>
      <div className="resize-handle" onPointerDown={startResize} role="separator" aria-orientation="vertical" aria-label="Resize sidebar" />
    </aside>
  )
}
