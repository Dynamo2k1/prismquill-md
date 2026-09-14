import { describe, expect, it } from 'vitest'
import { filterTree, flattenFiles, preferredDocument } from './tree'
import type { TreeNode } from '../types'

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
