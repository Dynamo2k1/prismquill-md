import type { TreeNode } from '../types'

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
