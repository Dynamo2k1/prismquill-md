import { describe, expect, it } from 'vitest'
import { fuzzyMatch, rankFuzzy } from './fuzzy'

const paths = [
  'book/05-assembly-and-abi.md',
  'book/08-memory-corruption.md',
  'assessment/weekly-rubrics.md',
  'capstone/memo/core.md',
  'README.md',
]

describe('fuzzyMatch', () => {
  it('rejects queries whose characters are not all present in order', () => {
    expect(fuzzyMatch('xyz', 'README.md')).toBeNull()
    expect(fuzzyMatch('dmr', 'README.md')).toBeNull()
  })

  it('ranks word-boundary matches in the file name first', () => {
    const ranked = rankFuzzy(paths, 'mem cor', (path) => path)
    expect(ranked[0].item).toBe('book/08-memory-corruption.md')
  })

  it('prefers a direct file name over a scattered path match', () => {
    const ranked = rankFuzzy(paths, 'readme', (path) => path)
    expect(ranked[0].item).toBe('README.md')
  })

  it('returns highlight indices for the matched characters', () => {
    const match = fuzzyMatch('rub', 'assessment/weekly-rubrics.md')
    expect(match?.indices).toEqual([18, 19, 20])
  })
})
