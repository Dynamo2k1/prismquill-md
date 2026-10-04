import { describe, expect, it } from 'vitest'
import { filterTree, findNode, findRootFor, flattenFiles, libraryFiles, preferredDocument } from './tree'
import type { LibraryRoot, TreeNode } from '../types'

const tree: TreeNode[] = [
  { kind: 'file', name: 'README.md', path: '/docs/README.md', relativePath: 'README.md' },
  {
    kind: 'directory', name: 'book', path: '/docs/book', relativePath: 'book', children: [
      { kind: 'file', name: 'memory.md', path: '/docs/book/memory.md', relativePath: 'book/memory.md' },
    ],
  },
]

describe('tree utilities', () => {
  it('flattens files and prefers a root README', () => {
    expect(flattenFiles(tree)).toHaveLength(2)
    expect(preferredDocument(tree)?.name).toBe('README.md')
  })

  it('preserves parent folders for matching descendants', () => {
    const filtered = filterTree(tree, 'memory')
    expect(filtered).toHaveLength(1)
    expect(filtered[0].children?.[0].name).toBe('memory.md')
  })
})

describe('library roots', () => {
  const roots: LibraryRoot[] = [
    { kind: 'directory', rootPath: '/docs', name: 'docs', tree, fileCount: 2, issues: [] },
    { kind: 'file', rootPath: '/notes/todo.md', name: 'todo.md', tree: [], fileCount: 1, issues: [] },
  ]

  it('finds the root that contains a path', () => {
    expect(findRootFor(roots, '/docs/book/memory.md')?.name).toBe('docs')
    expect(findRootFor(roots, '/notes/todo.md')?.name).toBe('todo.md')
    expect(findRootFor(roots, '/notes/other.md')).toBeNull()
    expect(findRootFor(roots, '/docs-old/README.md')).toBeNull()
  })

  it('locates nested nodes and lists files with their root', () => {
    expect(findNode(tree, '/docs/book')?.kind).toBe('directory')
    expect(libraryFiles(roots).map((file) => file.rootName)).toEqual(['docs', 'docs'])
  })
})
