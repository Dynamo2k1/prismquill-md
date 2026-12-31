import { createRequire } from 'node:module'
import { expect, it } from 'vitest'

const { buildMatcher, replaceText } = createRequire(import.meta.url)('./search.cjs')
const run = (text, request) => replaceText(buildMatcher(request), text, request)

it('puts plain text in as it is', () => {
  expect(run('a.b axb A.B', { query: 'a.b', replacement: '$& $1 $$' })).toEqual({ count: 2, content: '$& $1 $$ axb $& $1 $$' })
  expect(run('cat category', { query: 'cat', wholeWord: true, replacement: 'dog' })).toEqual({ count: 1, content: 'dog category' })
  expect(run('one\n\ntwo\n', { query: 'x', replacement: 'y' })).toEqual({ count: 0, content: 'one\n\ntwo\n' })
})

it('fills groups for expressions, line by line', () => {
  expect(run('2026-12-31\n2027-01-01', { query: '^(\\d+)-(\\d+)-(?<day>\\d+)$', regex: true, replacement: '$<day>.$2.$1 $& $$ $9' }).content)
    .toBe('31.12.2026 2026-12-31 $ $9\n01.01.2027 2027-01-01 $ $9')
  expect(run('ab', { query: '(a)', regex: true, replacement: '$12' }).content).toBe('a2b')
  expect(run('abc 12 3', { query: '\\d*', regex: true, replacement: 'n' })).toEqual({ count: 2, content: 'abc n n' })
})

it('stops before the result grows without limit', () => {
  const request = { query: 'a', replacement: 'b'.repeat(1000) }
  expect(() => replaceText(buildMatcher(request), 'a'.repeat(10_000), request, 1_000_000)).toThrow('too much text')
})
