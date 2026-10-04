import type { LibraryRoot, TreeNode } from '../types'

export function flattenFiles(nodes: TreeNode[]): TreeNode[] {
  return nodes.flatMap((node) => node.kind === 'file' ? [node] : flattenFiles(node.children ?? []))
}

export function filterTree(nodes: TreeNode[], query: string): TreeNode[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return nodes
  const output: TreeNode[] = []
  for (const node of nodes) {
    if (node.kind === 'file') {
      if (node.relativePath.toLocaleLowerCase().includes(needle)) output.push(node)
      continue
    }
    const children = filterTree(node.children ?? [], query)
    if (children.length > 0 || node.name.toLocaleLowerCase().includes(needle)) {
      output.push({ ...node, children })
    }
  }
  return output
}

export function preferredDocument(nodes: TreeNode[]): TreeNode | null {
  const files = flattenFiles(nodes)
  return files.find((file) => file.relativePath.toLocaleLowerCase() === 'readme.md') ?? files[0] ?? null
}

export function isWithinRoot(root: Pick<LibraryRoot, 'kind' | 'rootPath'>, candidate: string): boolean {
  if (root.kind === 'file') return candidate === root.rootPath
  if (candidate === root.rootPath) return true
  const prefix = /[\\/]$/.test(root.rootPath) ? root.rootPath : `${root.rootPath}${root.rootPath.includes('\\') ? '\\' : '/'}`
  return candidate.startsWith(prefix)
}

export function findRootFor(roots: LibraryRoot[], candidate: string): LibraryRoot | null {
  return roots.find((root) => isWithinRoot(root, candidate)) ?? null
}

export function findNode(nodes: TreeNode[], target: string): TreeNode | null {
  for (const node of nodes) {
    if (node.path === target) return node
    const child = node.children ? findNode(node.children, target) : null
    if (child) return child
  }
  return null
}

export type LibraryFile = TreeNode & { rootName: string }

export function libraryFiles(roots: LibraryRoot[]): LibraryFile[] {
  return roots.flatMap((root) => flattenFiles(root.tree).map((file) => ({ ...file, rootName: root.name })))
}
