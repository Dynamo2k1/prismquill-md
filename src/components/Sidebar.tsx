import { ChevronDown, ChevronRight, FileText, Folder, FolderOpen, Search, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { TreeNode, Workspace } from '../types'
import { filterTree } from '../lib/tree'

type SidebarProps = {
  workspace: Workspace
  activePath?: string
  onSelect: (node: TreeNode) => void
}

function TreeItem({ node, activePath, onSelect, depth, forceOpen }: {
  node: TreeNode
  activePath?: string
  onSelect: (node: TreeNode) => void
  depth: number
  forceOpen: boolean
}) {
  const [open, setOpen] = useState(depth < 1)
  const expanded = forceOpen || open
  if (node.kind === 'file') {
    return (
      <button
        className={`tree-file ${activePath === node.path ? 'active' : ''}`}
        style={{ paddingLeft: 14 + depth * 16 }}
        onClick={() => onSelect(node)}
        title={node.relativePath}
      >
        <FileText size={15} /><span>{node.name}</span>
      </button>
    )
  }
  return (
    <div className="tree-folder">
      <button className="tree-folder-label" style={{ paddingLeft: 10 + depth * 16 }} onClick={() => setOpen(!expanded)}>
        {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        {expanded ? <FolderOpen size={15} /> : <Folder size={15} />}
        <span>{node.name}</span>
      </button>
      {expanded && node.children?.map((child) => (
        <TreeItem key={child.path} node={child} activePath={activePath} onSelect={onSelect} depth={depth + 1} forceOpen={forceOpen} />
      ))}
    </div>
  )
}

export function Sidebar({ workspace, activePath, onSelect }: SidebarProps) {
  const [query, setQuery] = useState('')
  useEffect(() => setQuery(''), [workspace.rootPath])
  const tree = useMemo(() => filterTree(workspace.tree, query), [workspace.tree, query])

  return (
    <aside className="sidebar">
      <div className="library-heading">
        <div><span>Library</span><strong>{workspace.fileCount}</strong></div>
        <p title={workspace.rootPath}>{workspace.rootPath}</p>
      </div>
      <label className="sidebar-search">
        <Search size={15} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter Markdown files" aria-label="Filter Markdown files" />
        {query && <button onClick={() => setQuery('')} aria-label="Clear filter"><X size={14} /></button>}
      </label>
      <nav className="file-tree" aria-label="Markdown files">
        {tree.length > 0 ? tree.map((node) => (
          <TreeItem key={node.path} node={node} activePath={activePath} onSelect={onSelect} depth={0} forceOpen={Boolean(query)} />
        )) : <p className="empty-filter">No Markdown files match.</p>}
      </nav>
      {workspace.issues.length > 0 && (
        <div className="scan-warning" title={workspace.issues.join('\n')}>{workspace.issues.length} scan warning{workspace.issues.length === 1 ? '' : 's'}</div>
      )}
    </aside>
  )
}
