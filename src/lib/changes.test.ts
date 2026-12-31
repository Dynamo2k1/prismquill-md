import { describe, expect, it } from 'vitest'
import { changedLines, diffRows, markChanges } from './changes'
import { renderMarkdown } from './markdown'

describe('changes', () => {
  it('finds changed, added and removed lines', () => {
    expect(changedLines('a\nb\nc', 'a\nB\nc')).toEqual([{ from: 2, to: 2, removed: 1 }])
    expect(changedLines('a\nb', 'a\nb\nc\nd\n')).toEqual([{ from: 3, to: 4, removed: 0 }])
    expect(changedLines('a\nb\nc\n', 'a\nc\n')).toEqual([{ from: 2, to: 1, removed: 1 }])
    expect(changedLines('same\n', 'same')).toEqual([])
    expect(changedLines('', 'new')).toEqual([{ from: 1, to: 1, removed: 0 }])
  })

  it('numbers the lines of a comparison', () => {
    expect(diffRows('a\nb\n', 'a\nc\n')).toEqual([
      { kind: 'same', text: 'a', oldLine: 1, newLine: 1 },
      { kind: 'removed', text: 'b', oldLine: 2 },
      { kind: 'added', text: 'c', newLine: 2 },
    ])
  })

  it('marks only the smallest changed block', () => {
    const before = '# Title\n\nText\n\n- one\n- two\n- three\n\nLast\n'
    const after = before.replace('two', 'TWO').replace('Text\n\n', '')
    const article = document.createElement('article')
    article.innerHTML = renderMarkdown(after, '/x.md')
    const marks = markChanges(article, changedLines(before, after))
    expect(marks).toHaveLength(2)
    const changed = [...article.querySelectorAll('.changed-block')].map((element) => element.textContent?.trim())
    expect(changed).toEqual(['TWO'])
    expect(article.querySelectorAll('.removed-block')).toHaveLength(1)
    markChanges(article, [])
    expect(article.querySelectorAll('.changed-block, .removed-block')).toHaveLength(0)
  })
})
